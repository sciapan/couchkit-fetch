"""Exercise the packaged tag reader using synthetic metadata, without media downloads."""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'desktop'), str(ROOT/'work/tinytag.whl')]
import library


def tagged(**tags):
    # ID3v2.3, Latin-1 text frames and syncsafe tag size.
    frames = b''
    for key, value in tags.items():
        data = b'\0' + value.encode('latin1')
        frames += key.encode() + len(data).to_bytes(4, 'big') + b'\0\0' + data
    size = bytes((len(frames) >> n) & 127 for n in (21, 14, 7, 0))
    return b'ID3\x03\0\0' + size + frames


class Albums(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.source = base / 'Downloads'
        self.folder = self.source / 'Collection'
        self.folder.mkdir(parents=True)
        self.root = base / 'Library'
        self.config = base / 'settings'
        self.call('save', settings=dict(root=str(self.root), sources=[
            dict(path=str(self.source), method='Copy')]))

    def call(self, action, **args):
        return library.handle(self.config, dict(action=action, **args))

    def create(self, path, data=b''):
        file = self.folder / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        return file

    def request(self, method='Copy', index=0):
        album = self.call('scan')['groups'][0]['albums'][index]
        item = {k:album[k] for k in ('artist','album','year')}
        item['tracks'] = [dict(path=f['path'], stamp=f['stamp']) for f in album['files']]
        return dict(items=[item], tv=False, music=True, method=method)

    def commit(self, args):
        plan = self.call('preview', **args)
        return self.call('commit', plan=plan, **args)

    def test_discography(self):
        self.create('Movie.mkv')
        cover = self.create('First/cover.jpg', b'image')
        for n in (1, 2):
            self.create(f'First/CD {n}/song.mp3', tagged(TALB='First', TPE1='Guest',
                TPE2='Band', TIT2='Song', TYER='2001', TRCK='1/2', TPOS=f'{n}/2'))
        self.create('Second/02 - More.flac')
        group = self.call('scan')['groups'][0]
        self.assertEqual(len(group['albums']), 2)
        self.assertEqual(len(group['files']), 1)
        album = group['albums'][0]
        self.assertEqual(album['artist'], 'Band')
        self.assertFalse(album['files'][0]['incomplete'])
        self.assertTrue(group['albums'][1]['files'][0]['incomplete'])
        self.commit(self.request('Hardlink'))
        dest = self.root / 'Music/Band/First (2001)'
        self.assertTrue((dest / 'cover.jpg').samefile(cover))
        for n in (1, 2):
            self.assertTrue((dest / f'Disc {n:02}/01 - Song.mp3').samefile(self.folder / f'First/CD {n}/song.mp3'))
        remaining = self.call('scan')['groups'][0]
        self.assertEqual([a['album'] for a in remaining['albums']], ['Second'])
        self.assertEqual(len(remaining['files']), 1)

    def test_copy_keeps_tags_and_move_keeps_shared_cover(self):
        raw = tagged(TALB='Test', TPE1='Artist', TIT2='One', TRCK='1')
        src = self.create('Test/a.mp3', raw)
        args = self.request()
        args['items'][0]['album'] = 'Edited'
        self.commit(args)
        dest = self.root / 'Music/Artist/Edited/01 - One.mp3'
        self.assertFalse(dest.samefile(src))
        self.assertEqual(src.read_bytes(), raw)
        self.assertEqual(dest.read_bytes(), raw)
        track = self.create('Other/01 - File.wav', b'no tags')
        cover = self.create('Other/Folder.PNG', b'cover')
        self.commit(self.request('Move'))
        self.assertFalse(track.exists())
        self.assertTrue(cover.exists())
        self.assertEqual((self.root / 'Music/Collection/Other/Folder.PNG').read_bytes(), b'cover')
        self.assertFalse(self.call('scan')['groups'])

    def test_direct_source_and_year_first_folder(self):
        for n in (1, 2):
            (self.source / f'{n}.mp3').write_bytes(tagged(TALB='Direct', TPE1='Artist', TIT2=str(n), TRCK=str(n)))
        (self.source / 'front.jpg').write_bytes(b'cover')
        self.assertEqual(len(self.call('scan')['groups']), 1)
        self.commit(self.request())
        self.assertTrue((self.root / 'Music/Artist/Direct/front.jpg').exists())
        self.create('2003 - Record/01 - Music.m4a')
        album = self.request()['items'][0]
        self.assertEqual((album['artist'], album['year'], album['album']), ('Collection', '2003', 'Record'))

    def test_folder_default_and_tag_split(self):
        self.folder = self.source / 'Band - Essentials (2025)'
        originals = {}
        for n in range(1, 33):
            data = tagged(TALB='Essentials' if n <= 30 else 'Other', TPE1='Band',
                          TIT2=f'Title {n}', TRCK=str(n))
            originals[self.create(f'{n:02}.mp3', data)] = data
        self.create('cover.jpg', b'art')
        album, = self.call('scan')['groups'][0]['albums']
        self.assertEqual(album['album'], 'Essentials')
        self.assertEqual([len(s['indices']) for s in album['splits']], [30, 2])
        args = self.request()
        files = self.call('preview', **args)['files']
        self.assertEqual(len(files), 33)
        self.assertTrue(all(f['dest'].startswith('Music/Band/Essentials (2025)/') for f in files))
        item, = args['items']
        args['items'] = [dict(item, tracks=item['tracks'][:31])]
        with self.assertRaisesRegex(ValueError, 'Album changed'):
            self.call('preview', **args)
        args['items'] = [dict(item, album=s['album'], tracks=[item['tracks'][i] for i in s['indices']])
                         for s in album['splits']]
        self.commit(args)
        self.assertEqual(len(list(self.root.rglob('*.mp3'))), 32)
        self.assertFalse(self.call('scan')['groups'])
        self.assertEqual((self.root / 'Music/Band/Other (2025)/32 - Title 32.mp3').read_bytes(),
                         originals[self.folder / '32.mp3'])
        for path, data in originals.items():
            self.assertEqual(path.read_bytes(), data)

    def test_conflicts_across_discs_and_missing_tags(self):
        self.create('First/CD1/01.mp3', tagged(TALB='One'))
        self.create('First/CD2/02.mp3', tagged(TALB='Two'))
        self.create('First/CD2/03.mp3')
        self.create('Second/01.mp3', tagged(TALB='One'))
        self.create('Second/02.mp3')
        first, second = self.call('scan')['groups'][0]['albums']
        self.assertEqual((first['album'], first['multi']), ('First', True))
        self.assertEqual({s['tag'] for s in first['splits']}, {'One', 'Two', ''})
        self.assertEqual(sorted(i for s in first['splits'] for i in s['indices']), [0, 1, 2])
        self.assertEqual(second['splits'], [])

    def test_invalid_and_stale(self):
        self.create('A/01 file.ogg')
        args = self.request()
        args['items'][0]['artist'] = '../outside'
        with self.assertRaisesRegex(ValueError, 'album artist'):
            self.call('preview', **args)
        args = self.request()
        self.create('A/02 more.opus')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.commit(args)
        self.create('A/02 more.OPUS')
        with self.assertRaisesRegex(ValueError, 'Duplicate mapping'):
            self.commit(self.request())
        self.assertFalse((self.root / 'Music').exists())


if __name__ == '__main__':
    unittest.main()
