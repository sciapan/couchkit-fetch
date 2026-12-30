"""Library-local SQLite storage and recovery of interrupted publication."""
import sqlite3
import uuid

DB = '.couchkit.db'
VERSION = 1
COLUMNS = ('source', 'fingerprint', 'destination', 'output', 'method', 'metadata', 'created')


def check_schema(db):
    version = db.execute('PRAGMA user_version').fetchone()[0]
    if version not in (0, VERSION):
        raise ValueError('Unsupported library version. Check for a newer Fetch release.')
    expected = {'library': ('id',), 'imports': COLUMNS}
    if version:
        expected['pending'] = COLUMNS
    tables = dict(db.execute("SELECT name, type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"))
    if tables != dict.fromkeys(expected, 'table'):
        raise ValueError('Unexpected library database. Check the destination folder.')
    for table, columns in expected.items():
        if tuple(row[1] for row in db.execute(f'PRAGMA table_info({table})')) != columns:
            raise ValueError('Unexpected library columns. Check the database version.')
    return version


def database(root, identity=None, initialize=False, check=False):
    path = root / DB
    if path.is_symlink():
        raise ValueError('The library database cannot be a symbolic link.')
    create = initialize and not path.exists()
    if create:
        root.mkdir(parents=True, exist_ok=True)
        path.touch(mode=0o600, exist_ok=False)
    if not path.is_file():
        raise ValueError('Library unavailable. Check the drive and library settings.')
    db = sqlite3.connect(path.as_uri() + '?mode=rw', uri=True)
    try:
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('BEGIN')
        if create:
            db.execute('CREATE TABLE library (id TEXT PRIMARY KEY)')
            db.execute('INSERT INTO library VALUES (?)', (uuid.uuid4().hex,))
            db.execute("""CREATE TABLE imports (
                source TEXT, fingerprint TEXT, destination TEXT, output TEXT,
                method TEXT, metadata TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP)""")
        version = check_schema(db)
        ids = db.execute('SELECT id FROM library LIMIT 2').fetchall()
        if len(ids) != 1 or not isinstance(ids[0][0], str) or not ids[0][0]:
            raise ValueError('Invalid library identity. Check the database.')
        found = ids[0][0]
        if identity and found != identity:
            raise ValueError('Different library detected. Check settings.')
        if check or initialize or not version:
            if db.execute('PRAGMA quick_check(1)').fetchone() != ('ok',):
                raise ValueError('Library database check failed. Restore a known good backup.')
        if not version:
            db.execute('CREATE TABLE pending AS SELECT * FROM imports WHERE 0')
            db.execute(f'PRAGMA user_version={VERSION}')
        db.commit()
        return db, found
    except Exception:
        db.close()
        raise


def recover_publication(db, root, fingerprint):
    """Reconcile only complete outputs. Never change files during recovery."""
    rows = db.execute('SELECT rowid, destination, output FROM pending').fetchall()
    if not rows:
        return ''
    found = 0
    with db:
        for rowid, relative, output in rows:
            path = root / relative
            if root not in path.resolve().parents or path.is_symlink():
                continue
            try:
                if path.is_file() and fingerprint(path) == output:
                    db.execute('INSERT INTO imports SELECT * FROM pending WHERE rowid=?', (rowid,))
                    found += 1
            except OSError as error:
                raise ValueError('Reconnect the library drive before retrying.') from error
        db.execute('DELETE FROM pending')
    return f'Interrupted import · {found} files recovered. Originals kept. Review remaining files.'
