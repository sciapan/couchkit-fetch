"""Source discovery, metadata inference and path validation."""
import os
import re
from pathlib import Path

import music
from library_db import recover_publication

VIDEO = {'.mkv', '.mp4', '.m4v', '.avi', '.mov', '.webm', '.mpg', '.mpeg', '.ts', '.m2ts', '.wmv'}
MEDIA = VIDEO | music.AUDIO
SUB = {'.srt', '.ass', '.ssa', '.vtt', '.sub', '.idx'}
METHODS = ('Hardlink', 'Copy', 'Move')
DEFAULT = dict(root='~/Media/Library', sources=[
    dict(path='~/Downloads/CouchKit/complete', method='Hardlink'),
    dict(path='~/Videos', method='Copy'),
    dict(path='~/Music', method='Copy')])


def require(condition, message):
    if not condition:
        raise ValueError(message)


def absolute(value):
    path = Path(value.strip()).expanduser()
    require(path.is_absolute(), 'Use an absolute path or ~/…')
    return path.resolve()


def validate(settings):
    root = absolute(settings['root'])
    paths = []
    for source in settings['sources']:
        path = absolute(source['path'])
        require(source['method'] in METHODS, 'Choose a valid method.')
        require(root != path and root not in path.parents, 'A source cannot be inside the library.')
        require(not any(p == path or p in path.parents or path in p.parents for p in paths),
                'Source folders cannot overlap.')
        paths.append(path)
    return root


def fingerprint(path):
    return file_stamp(path.stat())


def file_stamp(stat):
    return f'{stat.st_dev}:{stat.st_ino}:{stat.st_size}:{stat.st_mtime_ns}'


def infer(path):
    text = re.sub(r'[._]+', ' ', path.stem).strip()
    match = re.search(r'(?i)\b(?:s(\d{1,3})\s*e|(\d{1,3})x)(\d{1,4})', text)
    prefix = text[:match.start()] if match else text
    if match and not prefix.strip():
        parent = path.parent
        if re.fullmatch(r'(?i)(season|s)[ ._-]*\d+', parent.name):
            parent = parent.parent
        prefix = re.sub(r'[._]+', ' ', parent.name)
    year = re.search(r'\b(?:19|20)\d{2}\b', prefix)
    title = prefix[:year.start()] if year else re.split(
        r'(?i)\b(?:\d{3,4}[pi]|bluray|bdrip|web[ -]?dl|x26[45])\b', prefix)[0]
    return dict(title=title.strip(' -([ '), year=year[0] if year else '',
                season=str(int(match[1] or match[2])) if match else '1',
                episode=str(int(match[3])) if match else '')


def media_files(folder, exclude, warnings):
    def failed(error):
        warnings.append(str(error))
    for base, dirs, files in os.walk(folder, onerror=failed):
        parent = Path(base)
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and
                         not (parent / d).is_symlink() and parent / d != exclude)
        for name in sorted(files):
            path = parent / name
            if name.startswith('.') or path.suffix.lower() not in MEDIA or path.is_symlink():
                continue
            try:
                if path.is_file():
                    yield path, fingerprint(path)
            except OSError as error:
                failed(error)


def scan(settings, db):
    root = validate(settings)
    warnings, linked, imported = [], set(), set()
    outputs = {}
    for path, stamp in media_files(root, None, warnings):
        relative = str(path.relative_to(root))
        outputs[relative] = stamp
        linked.add(stamp)
    recovered = recover_publication(db, root, fingerprint)
    for src, stamp, dest, output in db.execute('SELECT source,fingerprint,destination,output FROM imports'):
        if outputs.get(dest) == output:
            imported.add((src, stamp))
    groups = {}
    missing = []
    for index, source in enumerate(settings['sources']):
        folder = absolute(source['path'])
        if not folder.is_dir():
            missing.append(dict(index=index, path=str(folder)))
            continue
        for path, stamp in media_files(folder, root, warnings):
            # Keep one row per download, including albums placed directly in a source.
            audio_file = path.suffix.lower() in music.AUDIO
            at_root = path.parent == folder or (path.parent.parent == folder and
                                                  music.DISC.fullmatch(path.parent.name))
            key = str(folder if audio_file and at_root else folder / path.relative_to(folder).parts[0])
            group = groups.setdefault(key, dict(path=key, method=source['method'], total=0, files=[], tracks=[], source=str(folder)))
            group['total'] += 1
            if stamp in linked or (str(path), stamp) in imported:
                continue
            if audio_file:
                group['tracks'].append(dict(path=str(path), stamp=stamp, size=path.stat().st_size,
                                            **music.song(path)))
                continue
            sample = bool(re.search(r'(?i)\b(sample|trailer|extras?)\b', str(path.relative_to(folder)).replace('_',' ')))
            group['files'].append(dict(path=str(path), stamp=stamp, size=path.stat().st_size,
                                       extra=sample, selected=not sample, **infer(path)))
    for group in groups.values():
        def natural(file):
            return [int(s) if s.isdigit() else s.lower() for s in re.split(r'(\d+)', file['path'])]
        group['files'].sort(key=natural)
        tracks = group.pop('tracks')
        tracks.sort(key=natural)
        group['albums'] = music.albums(tracks)
        group['linkable'] = all(Path(f['path']).stat().st_dev == root.stat().st_dev
                                for f in group['files'] + tracks)
    return dict(groups=[g for g in groups.values() if g['files'] or g['albums']],
                warnings=warnings, missing=missing, recovery=recovered)


def subtitles(video):
    siblings = list(video.parent.iterdir())
    stems = [p.stem for p in siblings if p.suffix.lower() in VIDEO]
    for path in sorted(siblings):
        if path.is_symlink() or not path.is_file() or path.suffix.lower() not in SUB:
            continue
        if path.name.startswith(video.stem + '.'):
            # Prefer the longest exact stem, e.g. Film.2.en.srt belongs to Film.2.
            if any(len(stem) > len(video.stem) and path.name.startswith(stem + '.') for stem in stems):
                continue
            tail = path.name[len(video.stem):]
            if re.fullmatch(r'(?:\.[\w-]+)+', tail):
                yield path, tail


def destination(item, tv):
    title = item['title'].strip()
    year = item['year'].strip()
    require(title and title not in ('.','..') and not re.search(r'[\\/:*?"<>|\x00-\x1f]', title),
            'Enter a title without reserved filename characters.')
    require(not year or re.fullmatch('[0-9]{4}', year), 'Year must be blank or four digits.')
    name = title + (f' ({year})' if year else '')
    if not tv:
        return Path('Movies', name, name)
    require(re.fullmatch('[0-9]{1,3}', item['season']) and re.fullmatch('[0-9]{1,4}', item['episode']),
            'Assign a season and episode to every selected video.')
    season, episode = int(item['season']), int(item['episode'])
    return Path('TV Shows', name, f'Season {season:02}', f'{title} S{season:02}E{episode:02}')
