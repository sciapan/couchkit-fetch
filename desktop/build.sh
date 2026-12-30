#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p work dist
bash desktop/tag-reader.sh
if [[ ! -f work/electron.zip ]]; then
  curl -fLsS -o work/electron.zip https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-linux-x64.zip
fi
echo 'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3  work/electron.zip' | sha256sum -c -
# Reuse the verified download only. Never package a previous staging tree.
stage=$(mktemp -d work/build.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
bundle="$stage/couchkit-fetch"
unzip -q work/electron.zip -d "$bundle"
mv "$bundle/electron" "$bundle/couchkit-fetch"
mkdir -p "$bundle/resources/app"
unzip -q work/tinytag.whl "tinytag/*.py" "*/licenses/LICENSE" -d "$bundle/resources/app"
cp desktop/{catalog.py,music.py,library_db.py,credentials.cjs,requests.cjs,library.py,kodi.py,bridge.py,package.json,main.cjs,preload.cjs} \
   app/{index.html,styles.css,keyboard.js,controls.js,kodi.js,library-settings.js,organizer.js,music.js,sofa.webp,couchkit-fetch.png,library.js,connections.js,ui.js,server.py} "$bundle/resources/app/"
cp desktop/install.sh "$bundle/"
chmod +x "$bundle/install.sh"
if [[ -f "$bundle/resources/default_app.asar" ]]; then
  mv "$bundle/resources/default_app.asar" "$stage/"
fi
tar --sort=name --mtime="@${SOURCE_DATE_EPOCH:-0}" --owner=0 --group=0 --numeric-owner --mode="u+rwX,go+rX,go-w" -C "$stage" -czf "$stage/release.tar.gz" couchkit-fetch
mv "$stage/release.tar.gz" dist/couchkit-fetch-linux-x64.tar.gz
