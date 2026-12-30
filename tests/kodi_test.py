import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'desktop'))
import kodi
import library


class KodiSetup(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.root = self.home / 'Films & TV'
        self.source = self.home / '.var/app' / kodi.APP / 'data/userdata/sources.xml'
        self.source.parent.mkdir(parents=True)
        self.config = self.home / 'library.json'
        library.handle(self.config, dict(action='save', settings=dict(root=str(self.root), sources=[])))
        self.access = 'hidden'
        self.running = False
        self.grants = []
        for mock in (patch.dict(os.environ, XDG_DATA_HOME=str(self.home / 'data')),
                     patch.object(Path, 'home', return_value=self.home),
                     patch.object(kodi, 'flatpak', side_effect=self.command)):
            mock.start()
            self.addCleanup(mock.stop)

    def command(self, *args):
        if args[0] == 'ps':
            return kodi.APP if self.running else ''
        if args[0] == 'override':
            self.grants.append(args)
            self.access = 'read-only'
            path = kodi.override_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(f'[Context]\nfilesystems={self.root}:ro;\n')
        return self.access

    def preview(self):
        return library.handle(self.config, dict(action='kodiPreview'))

    def confirm(self, plan):
        return library.handle(self.config, dict(action='kodiSetup', plan=plan))

    def test_preview_and_repeat(self):
        plan = self.preview()
        self.assertFalse(self.source.exists())
        self.assertFalse((self.root / 'Movies').exists())
        self.assertFalse(self.grants)
        result = self.confirm(plan)
        self.assertTrue(all(f['registered'] and f['created'] for f in result['folders']))
        data = self.source.read_bytes()
        self.confirm(result)
        self.assertEqual(self.grants, [('override', '--user', f'--filesystem={self.root}:ro', kodi.APP)])
        self.assertEqual(data, self.source.read_bytes())
        self.assertEqual(len(ET.parse(self.source).findall('video/source')), 2)
        self.assertEqual(ET.parse(self.source).findtext('music/source/path'), str(self.root / 'Music') + '/')
        self.assertFalse(list(self.source.parent.glob('*.bak')))

    def test_preserve_existing(self):
        self.access = 'read-write'
        path = str(self.root / 'Movies').replace('&','&amp;')
        raw = f"""<sources><music><default>Rock</default></music><!-- keep -->
          <video><source><name>Existing</name><path>{path}</path></source>
          <source><name>CouchKit TV Shows</name><path>/other/</path></source></video></sources>"""
        self.source.write_text(raw)
        self.confirm(self.preview())
        self.assertFalse(self.grants)
        self.assertEqual(next(self.source.parent.glob('*.bak')).read_text(), raw)
        xml = ET.parse(self.source)
        self.assertEqual(xml.findtext('music/default'), 'Rock')
        self.assertEqual([n.text for n in xml.findall('video/source/name')],
                         ['Existing','CouchKit TV Shows','CouchKit TV Shows (2)'])
        self.assertIn('<!-- keep -->',self.source.read_text())

    def test_running_or_changed(self):
        plan = self.preview()
        self.running = True
        with self.assertRaisesRegex(ValueError, 'Close Kodi'):
            self.confirm(plan)
        self.running = False
        self.source.write_text('<sources/>')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.confirm(plan)
        self.assertFalse(self.grants)

    def test_invalid_xml_and_links(self):
        self.source.write_text('<broken>')
        with self.assertRaisesRegex(ValueError, 'XML'):
            self.preview()
        self.source.unlink()
        (self.root / 'Movies').symlink_to(self.home)
        with self.assertRaisesRegex(ValueError, 'regular directory'):
            self.preview()

    def test_failed_override(self):
        plan = self.preview()
        def deny(*args):
            if args[0]=='override':
                raise ValueError('Permission denied')
            return self.command(*args)
        with patch.object(kodi, 'flatpak', side_effect=deny), self.assertRaisesRegex(ValueError, 'denied'):
            self.confirm(plan)
        self.assertFalse(self.source.exists())

    def undo_preview(self):
        return library.handle(self.config, dict(action='kodiUndoPreview'))

    def undo(self, plan):
        return library.handle(self.config, dict(action='kodiUndo', plan=plan))

    def test_selective_undo(self):
        self.confirm(self.preview())
        self.confirm(self.preview())
        tree = ET.parse(self.source)
        tree.find('video').append(ET.fromstring('<source><name>Other</name><path>/elsewhere</path></source>'))
        tree.write(self.source)
        original = self.source.read_bytes()
        movie = self.root / 'Movies/Movie.mkv'
        movie.write_bytes(b'video')
        override = kodi.override_path()
        override.write_text(override.read_text().replace(':ro;', ':ro;/other:ro;')+'[Environment]\nA=B\n')
        plan = self.undo_preview()
        self.assertEqual(plan['remove'], ['CouchKit Movies', 'CouchKit TV Shows', 'CouchKit Music'])
        self.assertTrue(plan['revoke'])
        self.assertEqual(self.source.read_bytes(), original)
        self.undo(plan)
        self.assertEqual(next(self.source.parent.glob('*.bak')).read_bytes(), original)
        self.assertEqual(override.read_text(), '[Context]\nfilesystems=/other:ro;\n[Environment]\nA=B\n')
        self.assertEqual([n.text for n in ET.parse(self.source).findall('video/source/name')], ['Other'])
        self.assertFalse(ET.parse(self.source).findall('music/source'))
        self.assertEqual(movie.read_bytes(), b'video')
        self.assertFalse(self.undo_preview()['remove'])
        self.assertFalse(self.undo_preview()['revoke'])

    def test_undo_requires_explicit_source_kind(self):
        self.confirm(self.preview())
        record, = self.home.glob('kodi-*.json')
        state = json.loads(record.read_text())
        entries = state['sources']
        self.assertEqual(entries['CouchKit Music']['kind'], 'music')
        self.assertEqual(entries['CouchKit Movies']['kind'], 'video')
        self.assertEqual(entries['CouchKit Music']['signature'],
                         kodi.source_signature(ET.parse(self.source).find('music/source')))
        del entries['CouchKit Movies']['kind']
        record.write_text(json.dumps(state))
        plan = self.undo_preview()
        self.assertEqual(plan['keep'], ['CouchKit Movies'])
        self.assertFalse(plan['revoke'])
        self.undo(plan)
        self.assertEqual(ET.parse(self.source).findtext('video/source/name'), 'CouchKit Movies')
        self.assertFalse(ET.parse(self.source).findall('music/source'))
        self.assertIn(':ro;', kodi.override_path().read_text())

    def test_preexisting_video_source_survives_undo(self):
        self.access = 'read-only'
        self.source.write_text('<sources><video><source><name>CouchKit Movies</name><path>' +
                               str(self.root / 'Movies').replace('&','&amp;') +
                               '/</path></source></video></sources>')
        self.assertFalse(self.undo_preview()['remove'])
        self.confirm(self.preview())
        plan = self.undo_preview()
        self.assertEqual(plan['remove'], ['CouchKit TV Shows', 'CouchKit Music'])
        self.assertFalse(plan['revoke'])
        self.undo(plan)
        self.assertEqual(ET.parse(self.source).findtext('video/source/name'), 'CouchKit Movies')

    def test_existing_music_source_survives_setup_and_undo(self):
        self.access = 'read-only'
        path = str(self.root / 'Music').replace('&', '&amp;')
        self.source.write_text(f'<sources><music><source><name>Personal</name><path>{path}/</path>'
                               '</source></music></sources>')
        self.confirm(self.preview())
        self.undo(self.undo_preview())
        self.assertEqual([n.text for n in ET.parse(self.source).findall('music/source/name')], ['Personal'])

    def test_changed_source_and_stale_preview(self):
        self.confirm(self.preview())
        stale = self.undo_preview()
        self.source.write_text(self.source.read_text().replace('CouchKit Movies', 'Personal'))
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.undo(stale)
        plan = self.undo_preview()
        self.assertEqual(plan['keep'], ['CouchKit Movies'])
        self.assertFalse(plan['revoke'])
        self.undo(plan)
        self.assertEqual(ET.parse(self.source).findtext('video/source/name'), 'Personal')

    def test_missing_sources(self):
        self.confirm(self.preview())
        self.source.unlink()
        self.assertEqual(self.undo_preview()['remove'], [])
        self.assertFalse(self.source.exists())

    def test_changed_grant_and_running(self):
        self.confirm(self.preview())
        stale = self.undo_preview()
        kodi.override_path().write_text(f'[Context]\nfilesystems={self.root};\n')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.undo(stale)
        plan = self.undo_preview()
        self.assertFalse(plan['revoke'])
        self.running = True
        with self.assertRaisesRegex(ValueError, 'Close Kodi'):
            self.undo(plan)

    def test_restore_explicit_deny(self):
        override = kodi.override_path()
        override.parent.mkdir(parents=True)
        previous = f'[Context]\nfilesystems=!{self.root};\n'
        override.write_text(previous)
        self.confirm(self.preview())
        self.undo(self.undo_preview())
        self.assertEqual(override.read_text(), previous)

    def test_unavailable(self):
        with patch.object(kodi.subprocess,'run',side_effect=FileNotFoundError()), patch.object(kodi,'flatpak',original):
            with self.assertRaisesRegex(ValueError, 'Flatpak is unavailable'):
                self.preview()


original = kodi.flatpak
if __name__ == '__main__':
    unittest.main()
