"""Read album tags locally. Never write to an audio file."""
import re
from pathlib import Path

AUDIO = {'.mp3', '.flac', '.ogg', '.oga', '.m4a', '.wav', '.opus'}
DISC = re.compile(r'(?i)(?:cd|disc|disk)[ ._-]*(\d+)(?:\b.*)?')
ART = re.compile(r'(?i)(cover|front|folder|albumart)\.(jpe?g|png|webp)')
RESERVED = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def clean(text):
    return RESERVED.sub('-', text or '').strip(' .')


def song(path):
    from tinytag import TinyTag, TinyTagException
    try:
        tag = TinyTag.get(path, duration=False)
    except (TinyTagException, ValueError, OSError, EOFError):
        tag = TinyTag()
    disc = DISC.fullmatch(path.parent.name)
    folder = path.parent.parent if disc else path.parent
    number = re.match(r'^(\d{1,3})[ ._-]+(.+)$', path.stem)
    year = re.search(r'\b(?:19|20)\d{2}\b', tag.year or folder.name)
    return dict(folder=str(folder), album=(tag.album or '').strip(), artist=clean(tag.albumartist),
                performer=clean(tag.artist), year=year[0] if year else '',
                title=clean(tag.title) or clean(number[2] if number else path.stem) or 'Untitled',
                disc=tag.disc or (int(disc[1]) if disc else 1), discs=tag.disc_total or 1,
                track=tag.track or (int(number[1]) if number else 0),
                incomplete=not (tag.album and (tag.albumartist or tag.artist) and tag.title and tag.track))


def album_details(files, title, fallback_artist):
    def common(field):
        values = {f[field] for f in files if f[field]}
        return next(iter(values)) if len(values) == 1 else ''

    artist = common('artist') or common('performer')
    if not artist:
        artist = 'Various Artists' if any(f['performer'] for f in files) else fallback_artist
    multi = any(max(f['disc'], f['discs']) > 1 or DISC.fullmatch(Path(f['path']).parent.name)
                for f in files)
    return dict(album=title, artist=artist, year=common('year'), multi=multi)


def albums(tracks):
    """One album per folder, with optional tag groups inside that folder only."""
    folders = {}
    for song in tracks:
        folders.setdefault(song['folder'], []).append(song)
    result = []
    for directory, files in folders.items():
        folder = Path(directory)
        name = re.sub(r'^[\[(]?(?:19|20)\d{2}[\])]?[ ._-]+', '', folder.name)
        parts = re.split(r'\s+-\s+', name, maxsplit=1)
        fallback = re.sub(r'(^[\[(]?(?:19|20)\d\d[\])]?[ ._-]+|\s*[\[(](?:19|20)\d\d[\])]$)', '', parts[-1])
        artist = clean(parts[0] if len(parts) == 2 else folder.parent.name)
        files.sort(key=lambda f: (f['disc'], f['track']))
        by_tag = {}
        for index, track in enumerate(files):
            by_tag.setdefault(track['album'], []).append(index)
        titles = [tag for tag in by_tag if tag]
        title = clean(titles[0]) if len(titles) == 1 else clean(fallback)
        album = album_details(files, title, artist)
        splits = []
        if len(titles) > 1:
            for tag, indices in by_tag.items():
                subset = [files[i] for i in indices]
                label = clean(tag) or 'Untagged tracks'
                splits.append(dict(indices=indices, tag=tag, **album_details(subset, label, artist)))
        result.append(dict(folder=directory, files=files, splits=splits, **album))
    return result


def variants(album):
    """Reconstruct only whole folders and exact tag subsets from the fresh scan."""
    yield album
    for split in album['splits']:
        yield dict(folder=album['folder'], multi=split['multi'],
                   files=[album['files'][i] for i in split['indices']])


def destinations(album, edits, source):
    """Use only scanned paths and track fields. Folder edits never affect tags."""
    artist, title, year = (edits[k].strip() for k in ('artist', 'album', 'year'))
    for value in artist, title:
        if not value or value.startswith('.') or RESERVED.search(value):
            raise ValueError('Enter an album artist and title without reserved filename characters.')
    if year and not re.fullmatch('[0-9]{4}', year):
        raise ValueError('Year must be blank or four digits.')
    base = Path('Music', artist, title + (f' ({year})' if year else ''))
    folder = Path(album['folder'])
    artwork = {}
    if folder == source or source in folder.parents:
        artwork[folder] = base
    for song in album['files']:
        path = Path(song['path'])
        parent = base / f"Disc {song['disc']:02}" if album['multi'] else base
        if path.parent != folder and path.parent != source:
            artwork[path.parent] = parent
        prefix = f"{song['track']:02} - " if song['track'] else ''
        yield path, parent / (prefix + song['title'] + path.suffix)
    for directory, target in artwork.items():
        for cover in sorted(directory.iterdir()):
            if ART.fullmatch(cover.name) and not cover.is_symlink() and cover.is_file():
                yield cover, target / cover.name
