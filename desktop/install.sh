#!/bin/bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
base="$HOME/.local/share"
target="$base/couchkit-fetch"
launcher="$base/applications/couchkit-fetch.desktop"
mkdir -p "$base/applications"
if [[ -L "$target" || -L "$launcher" ]]; then
  echo "Refusing to replace a linked installation or launcher." >&2
  exit 1
fi
if [[ -e $target ]]; then
  python3 -I -B - "$target/resources/app/package.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    if json.load(f).get('name') != 'couchkit-fetch':
        sys.exit('Unrecognized installation. Check the target folder.')
PY
fi
if [[ -e $launcher ]] && ! grep -Fxq "Exec=\"$target/couchkit-fetch\"" "$launcher"; then
  echo "Existing launcher belongs to another installation." >&2
  exit 1
fi
stage=$(mktemp -d "$base/.fetch-install.XXXXXXXX")
cleanup(){
  if [[ -d "$stage/previous" ]]; then
    if [[ ! -e $target ]]; then
      mv -T "$stage/previous" "$target" || return
    else
      echo "Previous installation retained in $stage/previous" >&2
      return
    fi
  fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
cat > "$stage/launcher" <<ENTRY
[Desktop Entry]
Type=Application
Name=CouchKit Fetch
Comment=Search, download and organize media with a controller
Exec="$target/couchkit-fetch"
Icon=$target/resources/app/couchkit-fetch.png
Terminal=false
Categories=Network;FileTransfer;
ENTRY
if [[ ! . -ef "$target" ]]; then
  mkdir "$stage/new"
  cp -a . "$stage/new/"
  chmod +x "$stage/new/couchkit-fetch"
  test -s "$stage/new/resources/app/package.json"
  if [[ -e $target ]]; then mv -T "$target" "$stage/previous"; fi
  mv -T "$stage/new" "$target"
fi
if ! mv -T "$stage/launcher" "$launcher"; then
  if [[ -d "$stage/previous" ]]; then mv -T "$target" "$stage/new"; fi
  exit 1
fi
if [[ -d "$stage/previous" ]]; then mv -T "$stage/previous" "$stage/retired"; fi
echo "Installed $target/couchkit-fetch"
