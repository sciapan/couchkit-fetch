import json
import subprocess
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'desktop'))
import library


class LibraryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.config = self.base / 'settings.json'
        self.source = self.base / 'Incoming'
        self.folder = self.source / 'Collection'
        self.folder.mkdir(parents=True)
        self.root = self.source / 'Library'
        self.settings = dict(root=str(self.root), sources=[dict(path=str(self.source), method='Copy')])
        self.call('save', settings=self.settings)

    def call(self, action, **args):
        return library.handle(self.config, dict(action=action, **args))

    def video(self, name):
        path = self.folder / name
        path.write_bytes(b'video')
        return path

    def items(self):
        return self.call('scan')['groups'][0]['files']

    def organize(self, items, method='Copy', tv=False):
        args = dict(items=items, method=method, tv=tv)
        plan = self.call('preview', **args)
        self.call('commit', plan=plan, **args)
        return self.root / plan['files'][0]['dest']

    def interrupt_after_first_file(self, method):
        args = dict(items=self.items(), method=method, tv=False)
        plan = self.call('preview', **args)
        # Exit without Python cleanup once the first destination is visible.
        script = """
import json, os, sys, library
from pathlib import Path
request = json.load(sys.stdin)
check = library.check_target
def stop(root, relative):
    if any((root / item['dest']).exists() for item in request['plan']['files']):
        os._exit(71)
    return check(root, relative)
library.check_target = stop
library.handle(Path(sys.argv[1]), request)
"""
        result = subprocess.run([sys.executable, '-B', '-c', script, self.config],
                                cwd=Path(library.__file__).parent, text=True,
                                input=json.dumps(dict(action='commit', plan=plan, **args)))
        self.assertEqual(result.returncode, 71)

    def test_interrupted_move(self):
        originals = [self.video(name) for name in ('One.mkv', 'Two.mkv')]
        self.interrupt_after_first_file('Move')
        inventory = self.call('scan')
        self.assertIn('recovered', inventory['recovery'])
        self.assertEqual(len(list(self.root.rglob('*.mkv'))), 1)
        self.assertTrue(all(path.exists() for path in originals))
        self.assertEqual(len(self.items()), 1)
        self.organize(self.items())
        self.assertFalse(self.call('scan')['groups'])
        self.assertFalse(self.call('scan')['recovery'])

    def test_interrupted_subtitle(self):
        self.video('Film.mkv')
        self.video('Film.en.srt')
        self.interrupt_after_first_file('Copy')
        target = self.organize(self.items())
        self.assertTrue(target.with_suffix('.en.srt').exists())

    def test_private_settings_and_current_schema(self):
        db = sqlite3.connect(self.root / library.DB)
        self.addCleanup(db.close)
        self.assertEqual(db.execute('PRAGMA user_version').fetchone(), (1,))
        self.assertEqual(db.execute('SELECT count(*) FROM pending').fetchone(), (0,))
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
        self.config.chmod(0o664)
        self.call('scan')
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
        db.execute('CREATE TABLE other(id)')
        with self.assertRaisesRegex(ValueError, 'Unexpected library database'):
            self.call('scan')

    def test_unsupported_schemas_are_unchanged(self):
        self.video('One.mkv')
        target = self.organize(self.items())
        path = self.root / library.DB
        db = sqlite3.connect(path)
        self.addCleanup(db.close)
        db.execute('DROP TABLE pending')
        for version in (0, 99):
            with self.subTest(version=version):
                db.execute(f'PRAGMA user_version={version}')
                before = path.read_bytes()
                with self.assertRaisesRegex(ValueError, 'Unsupported library version'):
                    self.call('scan')
                with self.assertRaisesRegex(ValueError, 'Unsupported library version'):
                    self.call('save', settings=self.settings)
                self.assertEqual(path.read_bytes(), before)
                self.assertEqual(target.read_bytes(), b'video')

    def test_partial_copy_and_move(self):
        original = self.video('Arrival.2016.mkv')
        self.video('Arrival.2016.en.srt')
        other = self.video('Dune.2021.mp4')
        copied = self.organize(self.items()[:1])
        self.assertEqual(copied.name, 'Arrival (2016).mkv')
        self.assertTrue(copied.with_suffix('.en.srt').exists())
        self.assertFalse(copied.samefile(original))
        self.assertEqual(len(self.items()), 1)
        moved = self.organize(self.items(), 'Move')
        self.assertFalse(other.exists())
        self.assertTrue(moved.exists())
        self.assertEqual(self.call('scan')['groups'], [])
        copied.unlink()
        self.assertEqual(self.items()[0]['path'], str(original))

    def test_seasons(self):
        one = self.video('Show.S01E01.mkv')
        self.video('Show.S02E03.mkv')
        self.video('Sample.mp4')
        files = [f for f in self.items() if f['selected']]
        self.assertEqual(len(files), 2)
        dest = self.organize(files, 'Hardlink', True)
        self.assertTrue(one.samefile(dest))
        one.unlink()
        self.assertTrue(dest.exists())
        self.assertTrue((self.root / 'TV Shows/Show/Season 02/Show S02E03.mkv').is_file())

    def test_stale_and_conflicting_preview(self):
        original = self.video('First.mkv')
        self.video('Second.mkv')
        args = dict(method='Move', items=self.items(), tv=False)
        plan = self.call('preview', **args)
        self.assertFalse((self.root / 'Movies').exists())
        original.write_bytes(b'change')
        with self.assertRaises(ValueError):
            self.call('commit', plan=plan, **args)
        self.assertTrue(original.exists())
        for title in ('First', '../escape'):
            args['items'] = self.items()
            args['items'][1]['title'] = title
            with self.assertRaises(ValueError):
                self.call('preview', **args)

    def test_no_overwrite_or_symlink_escape(self):
        self.video('First.mkv')
        (self.root / 'Movies').symlink_to(self.base)
        with self.assertRaises(ValueError):
            self.organize(self.items())
        (self.root / 'Movies').unlink()
        dest = self.root / 'Movies/First/First.mkv'
        dest.parent.mkdir(parents=True)
        dest.write_bytes(b'existing')
        with self.assertRaises(ValueError):
            self.organize(self.items())
        self.assertEqual(dest.read_bytes(), b'existing')

    def test_failed_batch(self):
        self.video('First.mkv')
        self.video('Second.mkv')
        transfer = library.transfer

        def fail(src, writer, progress):
            if src.name.startswith('Second'):
                raise OSError('full')
            return transfer(src, writer, progress)

        with patch.object(library, 'transfer', fail), self.assertRaises(OSError):
            self.organize(self.items(), 'Move')
        self.assertEqual(len(self.items()), 2)
        self.assertFalse(list(self.root.rglob('*.mkv')))
        with sqlite3.connect(self.root / library.DB) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM imports').fetchone()[0], 0)

    def test_subtitle_ownership(self):
        self.video('Movie.mkv')
        self.video('Movie.2.mkv')
        self.video('Movie.2.ru.srt')
        files = self.items()
        plan = self.call('preview', items=files, method='Copy', tv=False)
        self.assertEqual(len(plan['files']), 3)
        self.assertTrue(any(f['dest'].endswith('Movie 2.ru.srt') for f in plan['files']))

    def test_duplicate_episode_and_gap(self):
        self.video('Show.S01E01.mkv')
        self.video('Show.S01E03.mp4')
        items = self.items()
        self.assertEqual(self.call('preview', items=items, method='Copy', tv=True)['gaps'], [1])
        items[1]['episode'] = '1'
        with self.assertRaises(ValueError):
            self.call('preview', items=items, method='Copy', tv=True)

    def test_move_preserves_originals_if_earlier_destination_changes(self):
        first = self.video('First.mkv')
        second = self.video('Second.mkv')
        dst = self.root / 'Movies/First/First.mkv'
        check = library.check_target
        for case in ('missing', 'replacement', 'truncated'):
            def interfere(root, relative):
                if 'Second' in relative and dst.exists():
                    if case == 'truncated':
                        dst.write_bytes(b'')
                    else:
                        dst.unlink()
                        if case == 'replacement':
                            dst.write_bytes(b'other')
                return check(root, relative)

            with self.subTest(case=case), patch.object(library, 'check_target', interfere):
                with self.assertRaisesRegex(ValueError, 'Destination changed.*First'):
                    self.organize(self.items(), 'Move')
                self.assertEqual(first.read_bytes(), b'video')
                self.assertEqual(second.read_bytes(), b'video')
                if case != 'missing':
                    self.assertTrue(dst.exists())
                    dst.unlink()

    def test_move_requires_full_space_and_handles_no_hardlinks(self):
        file = self.video('First.mkv')
        self.video('Second.mkv')
        args = dict(method='Move', tv=False, items=self.items())
        with patch.object(library.shutil, 'disk_usage') as usage:
            usage.return_value.free = file.stat().st_size
            with self.assertRaisesRegex(ValueError, 'Not enough free space'):
                self.call('preview', **args)
        plan = self.call('preview', **args)
        self.assertEqual(plan['needed'], 2 * file.stat().st_size)
        stage = library.stage_copy
        with patch.object(library, 'stage_copy', lambda dst, flag: stage(dst, False)), \
                patch.object(library.os, 'link', side_effect=OSError('unsupported')):
            result = self.call('commit', plan=plan, **args)
        self.assertFalse(result['retained'])
        self.assertFalse(file.exists())
        self.assertEqual(len(list(self.root.rglob('*.mkv'))), 2)

    def test_move_rechecks_after_commit(self):
        original = self.video('Film.mkv')
        verify = library.verify_move
        calls = 0

        def interfere(src, stamp, dst, output):
            nonlocal calls
            calls += 1
            if calls == 2:
                dst.unlink()
            verify(src, stamp, dst, output)

        args = dict(method='Move', tv=False, items=self.items())
        with patch.object(library, 'verify_move', interfere):
            result = self.call('commit', plan=self.call('preview', **args), **args)
        self.assertEqual(result['retained'], [str(original)])
        self.assertTrue(original.exists())

    def test_interrupted_copy_and_retry(self):
        original = self.video('Film.mkv')
        original.write_bytes(b'x' * 2300000)
        second = self.video('Second.mkv')
        transfer = library.transfer
        for method in ('Copy', 'Move'):
            def interrupt(src, writer, progress):
                if src == second:
                    self.assertEqual(list(self.root.rglob('*.mkv')), [])
                    writer.write(b'part')
                    raise KeyboardInterrupt
                return transfer(src, writer, progress)

            with self.subTest(method=method), patch.object(library, 'transfer', interrupt):
                with self.assertRaises(KeyboardInterrupt):
                    self.organize(self.items(), method)
                self.assertTrue(original.exists() and second.exists())
                self.assertFalse(list(self.root.rglob('*.mkv')))
                self.assertFalse(list(self.root.rglob('*.part')))
        events = []
        with patch.object(library, 'report_progress', events.append):
            dest = self.organize(self.items()[:1])
        self.assertEqual(dest.read_bytes(), original.read_bytes())
        self.assertEqual(events[-1]['done'], original.stat().st_size)
        self.assertEqual(events[-1]['total'], events[-1]['done'])

    def test_no_clobber_during_copy(self):
        original = self.video('Film.mkv')
        dest = self.root / 'Film.mkv'
        with library.stage_copy(dest, False) as (writer, finish):
            library.transfer(original, writer, lambda _: dest.write_bytes(b'other'))
            with self.assertRaises(FileExistsError):
                finish()
        self.assertEqual(dest.read_bytes(), b'other')

    def test_remaining_trailer_and_missing_source(self):
        self.video('Film.mkv')
        self.video('Trailer.mp4')
        self.organize([f for f in self.items() if f['selected']])
        remaining, = self.items()
        self.assertTrue(remaining['extra'])
        self.assertFalse(remaining['selected'])
        self.settings['sources'].append(dict(path=str(self.base / 'Absent'), method='Copy'))
        self.call('save', settings=self.settings)
        self.assertEqual(self.call('scan')['missing'][0]['index'], 1)

    def test_missing_library(self):
        self.root.rename(self.base / 'offline')
        for action in ('scan','save'):
            with self.assertRaises(ValueError):
                self.call(action, settings=self.settings)
        self.assertFalse(self.root.exists())

    def test_overlapping_sources(self):
        self.settings['sources'].append(dict(path=str(self.folder), method='Move'))
        with self.assertRaises(ValueError):
            self.call('save', settings=self.settings)


if __name__ == '__main__':
    unittest.main()
