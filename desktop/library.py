"""Local media organizer. Each invocation handles a single desktop IPC request."""
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
from contextlib import closing, contextmanager, ExitStack
from functools import partial
from pathlib import Path

if __name__ == '__main__':
    # -I excludes the deployed helper directory from the Python search path.
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import music
from catalog import DEFAULT, METHODS, absolute, destination, file_stamp, fingerprint
from catalog import require, scan, subtitles, validate
from library_db import DB, database


def check_target(root, relative):
    path = root / relative
    require(not os.path.lexists(path), f'Already exists · {relative}')
    for parent in path.parents:
        if parent == root:
            break
        require(not parent.is_symlink() and (not parent.exists() or parent.is_dir()),
                f'Invalid destination folder · {parent}')
    return path


def preview(settings, db, request):
    root = validate(settings)
    method = request['method']
    require(method in METHODS, 'Invalid method.')
    groups = scan(settings, db)['groups']
    available = {f['path']: f for g in groups for f in g['files']}
    plan, targets, sources = [], set(), set()
    episodes = set()
    needed = 0

    def add(src, dest, item):
        nonlocal needed
        relative = str(dest)
        target = root / relative
        # An interrupted batch may have published a subtitle or cover already.
        if str(src) != item['path'] and target.is_file() and not target.is_symlink() and db.execute(
                'SELECT 1 FROM imports WHERE source=? AND fingerprint=? AND destination=? AND output=?',
                (str(src), fingerprint(src), relative, fingerprint(target))).fetchone():
            return
        check_target(root, relative)
        require(relative.casefold() not in targets and (src not in sources or music.ART.fullmatch(src.name)),
                f'Duplicate mapping · {relative}')
        targets.add(relative.casefold())
        sources.add(src)
        same = src.stat().st_dev == root.stat().st_dev
        require(same or method != 'Hardlink', 'Different filesystems. Choose Copy.')
        if method != 'Hardlink':
            needed += src.stat().st_size
        plan.append(dict(source=str(src), dest=relative, stamp=fingerprint(src), metadata=item))

    if request.get('music'):
        require(not request['tv'], 'Choose music or video.')
        albums = {tuple(f['path'] for f in variant['files']): (variant, Path(group['source']))
                  for group in groups for album in group['albums'] for variant in music.variants(album)}
        for edit in request['items']:
            key = tuple(f['path'] for f in edit['tracks'])
            require(key in albums, 'Album changed. Refresh the library.')
            album, source = albums[key]
            tracks = {f['path']: f['stamp'] for f in album['files']}
            require(edit['tracks'] == [dict(path=k, stamp=v) for k, v in tracks.items()],
                    'Album tracks changed. Refresh the library.')
            for src, dest in music.destinations(album, edit, source):
                item = dict(artist=edit['artist'], album=edit['album'], year=edit['year'],
                            path=str(src) if str(src) in tracks else key[0])
                add(src, dest, item)
    else:
        for item in request['items']:
            path = Path(item['path'])
            require(str(path) in available and available[str(path)]['stamp'] == item['stamp'],
                    f'Source changed or already organized · {path.name}')
            base = destination(item, request['tv'])
            if request['tv']:
                require(base not in episodes, f'Duplicate episode · {base.name}')
                episodes.add(base)
            for src, suffix in [(path, path.suffix), *subtitles(path)]:
                add(src, str(base) + suffix, item)
    require(plan, 'Select at least one file.')
    require(needed <= shutil.disk_usage(root).free, 'Not enough free space in the library.')
    gaps = []
    if request['tv']:
        for season in sorted({int(item['season']) for item in request['items']}):
            numbers = sorted(int(item['episode']) for item in request['items'] if int(item['season']) == season)
            if any(b - a > 1 for a, b in zip(numbers, numbers[1:])):
                gaps.append(season)
    return dict(files=plan, needed=needed, method=method, library=settings['id'], gaps=gaps)


def publish(temp, dst):
    """Publish a finished file without replacing a competing destination."""
    try:
        os.link(temp, dst)
    except FileExistsError:
        raise
    except OSError:
        # On Linux filesystems without hardlinks use RENAME_NOREPLACE.
        import ctypes
        libc = ctypes.CDLL(None, use_errno=True)
        if not hasattr(libc, 'renameat2'):
            raise
        if libc.renameat2(-100, os.fsencode(temp), -100, os.fsencode(dst), 1):
            err = ctypes.get_errno()
            raise OSError(err, os.strerror(err), str(dst))


@contextmanager
def stage_copy(dst, anonymous):
    # Anonymous files disappear on process death. Limit the number of open
    # descriptors, and support drives without O_TMPFILE using hidden parts.
    fd = None
    if anonymous and hasattr(os, 'O_TMPFILE') and Path('/proc/self/fd').is_dir():
        try:
            fd = os.open(dst.parent, os.O_TMPFILE | os.O_WRONLY, 0o600)
        except OSError:
            pass
    if fd is not None:
        with os.fdopen(fd, 'wb') as writer:
            def finish():
                directory = os.open(dst.parent, os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.link(f'/proc/self/fd/{fd}', dst.name, dst_dir_fd=directory, follow_symlinks=True)
                finally:
                    os.close(directory)
            yield writer, finish
    else:
        with tempfile.NamedTemporaryFile(dir=dst.parent, prefix='.couchkit-', suffix='.part',
                                         delete=False) as writer:
            temp = Path(writer.name)
            try:
                yield writer, lambda: publish(temp, dst)
            finally:
                temp.unlink(missing_ok=True)


def transfer(src, writer, progress):
    with src.open('rb') as reader:
        size = os.fstat(reader.fileno()).st_size
        while chunk := reader.read(1024 * 1024):
            writer.write(chunk)
            progress(writer.tell())
        writer.flush()
        os.fsync(writer.fileno())
        stat = os.fstat(writer.fileno())
        require(stat.st_size == size, f'Incomplete copy · {src.name}')
        return file_stamp(stat)


def publish_link(src, dst):
    try:
        os.link(src, dst, follow_symlinks=False)
    except FileExistsError:
        raise
    except OSError as error:
        raise ValueError(f'Hardlink unavailable. Choose Copy. {error}') from error


def unchanged(path, stamp):
    try:
        return not path.is_symlink() and fingerprint(path) == stamp
    except OSError:
        return False


def verify_move(src, original, dst, output):
    require(unchanged(src, original), f'Source changed · {src}')
    require(unchanged(dst, output), f'Destination changed · {dst}. Kept original · {src}')


def report_progress(event):
    if __name__ == '__main__':
        print(json.dumps(event), file=sys.stderr, flush=True)


def commit(settings, db, request):
    plan = preview(settings, db, request)
    require(plan == request['plan'], 'Preview changed. Review the files again.')
    root = validate(settings)
    method = plan['method']
    made = []
    completed = 0
    staged = []
    with db, ExitStack() as stack:
        try:
            for index, entry in enumerate(plan['files'], 1):
                src = Path(entry['source'])
                dst = check_target(root, entry['dest'])
                dst.parent.mkdir(parents=True, exist_ok=True)
                require(unchanged(src, entry['stamp']), f'Source changed · {src}')
                last = 0

                def progress(copied, force=False):
                    nonlocal last
                    now = time.monotonic()
                    if force or now - last >= .2:
                        report_progress(dict(file=src.name, index=index, count=len(plan['files']),
                                             done=completed + copied, total=plan['needed']))
                        last = now

                progress(0, True)
                if method == 'Hardlink':
                    output = entry['stamp']
                    finish = partial(publish_link, src, dst)
                else:
                    try:
                        writer, finish = stack.enter_context(stage_copy(dst, index <= 128))
                        output = transfer(src, writer, progress)
                        completed += writer.tell()
                        if isinstance(writer.name, str):
                            writer.close()
                    except OSError as error:
                        raise OSError(f'Could not copy {src.name} · {error}') from error
                    progress(0, True)
                staged.append((entry, src, dst, output, finish))

            # Record the expected identities durably before any file becomes
            # visible. Publish sidecars first so interrupted imports are retryable.
            staged.sort(key=lambda part: part[0]['source'] == part[0]['metadata']['path'])
            db.executemany('INSERT INTO pending VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)', [
                (str(src), entry['stamp'], entry['dest'], output, method, json.dumps(entry['metadata']))
                for entry, src, _, output, _ in staged])
            db.commit()
            for entry, src, dst, output, finish in staged:
                require(unchanged(src, entry['stamp']), f'Source changed · {src}')
                check_target(root, entry['dest'])
                try:
                    finish()
                except OSError as error:
                    raise OSError(f'Could not publish {src.name} · {error}') from error
                require(unchanged(dst, output), f'Destination changed · {dst}. Kept original · {src}')
                made.append((src, entry['stamp'], dst, output))
            db.execute('INSERT INTO imports SELECT * FROM pending')
            db.execute('DELETE FROM pending')
            if method == 'Move':
                for directory in {dst.parent for _, _, dst, _ in made}:
                    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
                    try:
                        os.fsync(fd)
                    finally:
                        os.close(fd)
                for pair in made:
                    verify_move(*pair)
            db.commit()
        except Exception:
            db.rollback()
            for _, _, path, stamp in reversed(made):
                if unchanged(path, stamp):
                    path.unlink(missing_ok=True)
            db.execute("DELETE FROM pending")
            db.commit()
            raise

    # Recheck immediately before each unlink, even after batch verification.
    retained = []
    if method == 'Move':
        for src, original, dst, output in made:
            # A cover may also belong to other albums in the source folder.
            if music.ART.fullmatch(src.name):
                continue
            try:
                verify_move(src, original, dst, output)
                src.unlink()
            except (ValueError, OSError):
                retained.append(str(src))
    return dict(retained=retained)


def handle(config, request):
    action = request['action']
    if config.is_symlink():
        raise ValueError('Library settings must be a regular file.')
    if config.exists() and config.stat().st_mode & 0o077:
        config.chmod(0o600)
    saved = json.loads(config.read_text()) if config.exists() else None
    if action == 'settings':
        return saved or DEFAULT
    if action == 'save':
        settings = request['settings']
        settings = dict(root=settings['root'], sources=[
            dict(path=source['path'], method=source['method']) for source in settings['sources']])
        root = validate(settings)
        current = saved and (saved['root'] == settings['root'] or absolute(saved['root']) == root)
        db, identity = database(root, saved['id'] if current else None, not current, check=True)
        db.close()
        settings['id'] = identity
        with tempfile.NamedTemporaryFile(dir=config.parent, delete=False) as output:
            temp = Path(output.name)
            try:
                output.write(json.dumps(settings).encode())
                output.close()
                temp.replace(config)
            finally:
                temp.unlink(missing_ok=True)
        return settings
    require(saved, 'Set up your library first.')
    db, _ = database(validate(saved), saved['id'])
    with closing(db):
        if action in ('kodiPreview', 'kodiSetup', 'kodiUndoPreview', 'kodiUndo'):
            import kodi
            return kodi.setup(validate(saved), request, config.parent, saved['id'])
        if action == 'scan':
            return scan(saved, db)
        if action == 'preview':
            return preview(saved, db, request)
        if action == 'commit':
            return commit(saved, db, request)
        raise ValueError('Unknown library action.')


if __name__ == '__main__':
    try:
        print(json.dumps(handle(Path(sys.argv[1]), json.load(sys.stdin))))
    except sqlite3.Error:
        print(json.dumps(dict(error='Cannot open or update the library database. Check the drive, permissions and backup.')))
    except (OSError, ValueError) as error:
        print(json.dumps(dict(error=str(error))))
    except Exception:
        print(json.dumps(dict(error='Library operation failed. Check settings and refresh the library.')))
