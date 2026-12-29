#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
base="$HOME/.local/share"
target="$base/couchkit-fetch"
mkdir -p "$base/applications"
if [[ "$(pwd -P)" != "$target" ]]; then
  mkdir -p "$target"
  cp -a . "$target/"
fi
chmod +x "$target/couchkit-fetch"
cat > "$base/applications/couchkit-fetch.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=CouchKit Fetch
Comment=Search and manage downloads with a controller
Exec="$target/couchkit-fetch"
Icon=$target/resources/app/couchkit-fetch.png
Terminal=false
Categories=Network;FileTransfer;
ENTRY
echo "Installed $target/couchkit-fetch"
