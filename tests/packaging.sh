#!/bin/bash
# Run after building once to populate the checksum-verified Electron cache.
set -eu
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d "$PWD/work/packaging.XXXXXXXX")
trap 'rm -rf -- "$sandbox"' EXIT
cp -R app desktop "$sandbox/"
mkdir -p "$sandbox/work/couchkit-fetch/resources/app"
ln -s "$PWD/work/electron.zip" "$sandbox/work/electron.zip"
cd "$sandbox"
touch work/couchkit-fetch/resources/app/obsolete.txt
bash desktop/build.sh
tar tzf dist/couchkit-fetch-linux-x64.tar.gz > contents
if grep -q 'obsolete.txt' contents; then
  echo 'Stale file packaged' >&2
  exit 1
fi
for file in app/{index.html,sofa.webp,couchkit-fetch.png,ui.js,connections.js,server.py} desktop/{main.cjs,preload.cjs,bridge.py,package.json}; do
  grep -Fxq "couchkit-fetch/resources/app/${file##*/}" contents
done
echo 'PASS: clean release package'
