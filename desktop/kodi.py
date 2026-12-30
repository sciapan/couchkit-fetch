"""Register a saved Fetch library in the main Kodi Flatpak profile."""
import hashlib
import json
import re
import os
from pathlib import Path
import subprocess
import tempfile
import xml.etree.ElementTree as ET

APP = 'tv.kodi.Kodi'
FOLDERS = {'Movies': 'video', 'TV Shows': 'video', 'Music': 'music'}


def flatpak(*args):
    try:
        result = subprocess.run(['flatpak', *args], capture_output=True, text=True,
                                timeout=10, env={**os.environ, 'LC_ALL': 'C'})
    except FileNotFoundError:
        raise ValueError('Flatpak is unavailable. Install Flatpak and Kodi to use this feature.')
    except subprocess.TimeoutExpired:
        raise ValueError('Flatpak timed out. Check Kodi and try again.')
    if result.returncode:
        if args[0] == 'info' and len(args) == 2:
            raise ValueError('Kodi Flatpak was not found. Install Kodi and launch it once.')
        raise ValueError('Flatpak failed. ' + result.stderr.strip()[:240])
    return result.stdout.strip()


def check_closed():
    if APP in flatpak('ps', '--columns=application').split():
        raise ValueError('Close Kodi completely, then select Set up Kodi again.')


def read_sources(path):
    if path.is_symlink():
        raise ValueError('Kodi sources.xml is a symbolic link. Set up the sources manually.')
    if not path.exists():
        return None, ET.Element('sources')
    raw = path.read_bytes()
    try:
        parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True, insert_pis=True))
        tree = ET.fromstring(raw, parser=parser)
    except ET.ParseError:
        raise ValueError('Cannot read Kodi sources.xml. Check the XML before trying again.')
    if tree.tag != 'sources' or any(len(tree.findall(kind)) > 1 for kind in set(FOLDERS.values())):
        raise ValueError('Unexpected Kodi sources.xml structure. Check your Kodi configuration.')
    return raw, tree


def local_path(text):
    if not text or not text.startswith('/'):
        return None
    return Path(text).resolve()


def prepare(root, adding=True):
    flatpak('info', APP)
    check_closed()
    if root == Path.home().resolve() or root == root.parent or any(c in str(root) for c in ':\n\r'):
        raise ValueError('Choose a dedicated library folder without colons or line breaks.')
    path = Path.home() / '.var/app' / APP / 'data/userdata/sources.xml'
    if not path.parent.is_dir():
        raise ValueError('Launch Kodi once, close it, then select Set up Kodi again.')
    raw, tree = read_sources(path)
    folders = []
    for folder, kind in FOLDERS.items():
        section = tree.find(kind)
        if section is None:
            section = ET.SubElement(tree, kind)
            ET.SubElement(section, 'default', pathversion='1')
        paths = {local_path(node.text) for node in section.findall('source/path')}
        names = {(node.text or '').casefold() for node in section.findall('source/name')}
        target = root / folder
        if target.is_symlink() or (target.exists() and not target.is_dir()):
            raise ValueError(f'Expected a regular directory at {target}.')
        exists = target in paths
        folders.append(dict(folder=folder, kind=kind, registered=exists, created=target.is_dir()))
        if exists or not adding:
            continue
        name = 'CouchKit ' + folder
        number = 2
        while name.casefold() in names:
            name = f'CouchKit {folder} ({number})'
            number += 1
        source = ET.SubElement(section, 'source')
        ET.SubElement(source, 'name').text = name
        ET.SubElement(source, 'path', pathversion='1').text = str(target) + '/'
        ET.SubElement(source, 'allowsharing').text = 'false'
    access = flatpak('info', f'--file-access={root}', APP)
    if access not in ('read-only', 'read-write', 'hidden'):
        raise ValueError('Could not determine Kodi library permissions.')
    plan = dict(root=str(root), access=access, folders=folders,
                revision=hashlib.sha256(raw).hexdigest() if raw is not None else None)
    return plan, path, raw, tree


def write_sources(path, raw, tree):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temp = Path(file.name)
    try:
        ET.ElementTree(tree).write(temp, encoding='utf-8', xml_declaration=True)
        check_closed()
        if read_sources(path)[0] != raw:
            raise ValueError('Kodi sources changed. Review setup again.')
        if raw is not None:
            with tempfile.NamedTemporaryFile(dir=path.parent, prefix='sources.xml.couchkit-',
                                             suffix='.bak', delete=False) as backup:
                backup.write(raw)
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def override_path():
    data = os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share'
    return Path(data) / 'flatpak/overrides' / APP


def override_text():
    path = override_path()
    if path.is_symlink():
        raise ValueError('Kodi overrides are linked. Manage the permission manually.')
    return path.read_bytes().decode('utf-8') if path.exists() else ''


def change_grant(text, root, replacement):
    # Flatpak --nofilesystem creates an explicit denial. Edit only an exact,
    # unescaped Context entry instead, leaving other sections and grants alone.
    if any(c in str(root) for c in ';\\'):
        return None
    section = ''
    lines = text.splitlines(keepends=True)
    matches = []
    for index, line in enumerate(lines):
        if line.startswith('['):
            section = line.strip()
        if section != '[Context]' or not line.startswith('filesystems='):
            continue
        entries = re.split(r'(?<!\\);', line[len('filesystems='):].rstrip('\r\n'))
        for i, entry in enumerate(entries):
            if entry in (str(root), str(root)+':rw', str(root)+':create',
                         str(root)+':ro', '!'+str(root)):
                matches.append((index, entries, i))
    if len(matches) != 1:
        return None
    index, entries, i = matches[0]
    if entries[i] != str(root)+':ro':
        return None
    if replacement:
        entries[i] = replacement
    else:
        entries.pop(i)
    ending = lines[index][len(lines[index].rstrip('\r\n')):]
    lines[index] = 'filesystems=' + ';'.join(entries) + ending if any(entries) else ''
    return ''.join(lines)


def atomic_write(path, data, expected=None):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temp = Path(file.name)
    try:
        temp.write_bytes(data)
        if expected is not None and override_text() != expected:
            raise ValueError('Kodi permissions changed. Review Undo again.')
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def source_signature(node):
    # Ignore indentation Kodi may rewrite, but preserve the user's edits.
    return [node.tag if isinstance(node.tag, str) else 'comment', node.attrib,
            (node.text or '').strip(), [source_signature(child) for child in node]]


def undo(root, request, record, state, plan, path, raw, tree):
    remove, keep = [], []
    for name, entry in state['sources'].items():
        if not isinstance(entry, dict) or entry.get('kind') not in FOLDERS.values():
            keep.append(name)
            continue
        section = tree.find(entry['kind'])
        matches = [node for node in section.findall('source') if source_signature(node) == entry.get('signature')]
        if len(matches) == 1:
            section.remove(matches[0])
            remove.append(name)
        else:
            keep.append(name)
    current = override_text() if 'grant' in state else ''
    updated = None
    if 'grant' in state and plan['access'] == 'read-only' and not keep:
        updated = change_grant(current, root, state['grant'])
    preview = dict(root=str(root), remove=remove, keep=keep, revoke=updated is not None,
                   tracked='grant' in state, revision=plan['revision'],
                   permissions=hashlib.sha256(current.encode()).hexdigest())
    if request['action'] == 'kodiUndoPreview':
        return preview
    if request.get('plan') != preview or not (remove or updated is not None):
        raise ValueError('Kodi setup changed. Review Undo again.')
    check_closed()
    if remove:
        write_sources(path, raw, tree)
        for name in remove:
            del state['sources'][name]
        atomic_write(record, json.dumps(state).encode())
    if updated is not None:
        check_closed()
        atomic_write(override_path(), updated.encode(), current)
        del state['grant']
        atomic_write(record, json.dumps(state).encode())
    return prepare(root)[0]


def setup(root, request, profile, library_id):
    plan, path, raw, tree = prepare(root, adding=request['action'] in ('kodiSetup', 'kodiPreview'))
    # Keep ownership local to this desktop, even when a library is portable.
    key = hashlib.sha256(json.dumps([library_id, str(root)]).encode()).hexdigest()
    record = profile / f'kodi-{key}.json'
    state = json.loads(record.read_text()) if record.exists() else {'sources': {}}
    if request['action'] in ('kodiUndoPreview', 'kodiUndo'):
        return undo(root, request, record, state, plan, path, raw, tree)
    if request['action'] == 'kodiPreview':
        return plan
    if request.get('plan') != plan:
        raise ValueError('Kodi or the library changed. Review setup again.')
    for folder in FOLDERS:
        (root / folder).mkdir(exist_ok=True)
    if plan['access'] == 'hidden':
        before = override_text()
        flatpak('override', '--user', f'--filesystem={root}:ro', APP)
        after = override_text()
        if change_grant(before, root, '') is None and change_grant(after, root, '') is not None:
            deny = '!' + str(root)
            state['grant'] = deny if deny in re.split(r'[=;\n]', before) else ''
            atomic_write(record, json.dumps(state).encode())
    for folder in FOLDERS:
        if flatpak('info', f'--file-access={root / folder}', APP) not in ('read-only', 'read-write'):
            raise ValueError(f'Kodi cannot read {folder}. Check Flatpak permissions and retry.')
    added = [f for f in plan['folders'] if not f['registered']]
    if added:
        write_sources(path, raw, tree)
        for item in added:
            kind = item['kind']
            target = root / item['folder']
            node = next(n for n in tree.findall(kind + '/source') if local_path(n.findtext('path')) == target)
            name = node.findtext('name')
            state['sources'][name] = dict(kind=kind, signature=source_signature(node))
        atomic_write(record, json.dumps(state).encode())
    return prepare(root)[0]
