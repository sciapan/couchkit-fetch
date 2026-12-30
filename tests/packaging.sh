#!/bin/bash
# Run after building once to populate the checksum-verified Electron cache.
set -eu
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d "$PWD/work/packaging.XXXXXXXX")
trap 'rm -rf -- "$sandbox"' EXIT
cp -R app desktop "$sandbox/"
mkdir -p "$sandbox/work/couchkit-fetch/resources/app"
ln -s "$PWD/work/electron.zip" "$sandbox/work/electron.zip"
ln -s "$PWD/work/tinytag.whl" "$sandbox/work/tinytag.whl"
cd "$sandbox"
touch work/couchkit-fetch/resources/app/obsolete.txt
bash desktop/build.sh
tar tzf dist/couchkit-fetch-linux-x64.tar.gz > contents
if grep -q 'obsolete.txt' contents; then
  echo 'Stale file packaged' >&2
  exit 1
fi
for file in app/{index.html,styles.css,keyboard.js,controls.js,kodi.js,library-settings.js,organizer.js,music.js,sofa.webp,couchkit-fetch.png,ui.js,library.js,connections.js,server.py} desktop/{main.cjs,preload.cjs,catalog.py,music.py,library_db.py,credentials.cjs,requests.cjs,library.py,kodi.py,bridge.py,package.json}; do
  grep -Fxq "couchkit-fetch/resources/app/${file##*/}" contents
done
grep -Fxq "couchkit-fetch/resources/app/tinytag/tinytag.py" contents
echo 'PASS: clean release package'

python3 -B - <<'PY'
import os, tarfile
with tarfile.open('dist/couchkit-fetch-linux-x64.tar.gz') as archive:
    for item in archive:
        assert not (item.uid or item.gid or item.uname or item.gname), item.name
        assert item.mtime == int(os.environ.get('SOURCE_DATE_EPOCH', 0)), item.name
        assert not item.mode & 0o022, item.name
    for file in ['install.sh', 'couchkit-fetch']:
        assert archive.getmember('couchkit-fetch/' + file).mode & 0o111
PY
cmp ../../dist/couchkit-fetch-linux-x64.tar.gz dist/couchkit-fetch-linux-x64.tar.gz
echo 'PASS: reproducible archive with normalized ownership and permissions'

# Exercise upgrades on a miniature installation, including a failed launcher swap.
export HOME="$sandbox/test home"
target="$HOME/.local/share/couchkit-fetch"
mkdir -p fixture/resources/app bin
cp desktop/install.sh fixture/
cp desktop/package.json fixture/resources/app/
echo old > fixture/couchkit-fetch
bash fixture/install.sh
echo new > fixture/couchkit-fetch
cat > bin/mv <<'MOCK'
#!/bin/bash
if [[ $2 == */launcher ]]; then exit 1; fi
exec /usr/bin/mv "$@"
MOCK
chmod +x bin/mv
if PATH="$sandbox/bin:$PATH" bash fixture/install.sh; then exit 1; fi
grep -Fxq old "$target/couchkit-fetch"
bash fixture/install.sh
grep -Fxq new "$target/couchkit-fetch"
echo '{}' > "$target/resources/app/package.json"
if bash fixture/install.sh 2>/dev/null; then exit 1; fi
grep -Fxq new "$target/couchkit-fetch"
echo 'PASS: installer upgrade, rollback and unknown installation refusal'
