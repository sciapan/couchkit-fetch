#!/bin/bash
# Run from a clean checkout or the working tree intended for distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
for file in desktop/*.sh tests/*.sh; do bash -n "$file"; done
for file in app/*.js desktop/*.cjs; do node --check "$file"; done
bash desktop/tag-reader.sh
for file in tests/*.py; do python3 -B "$file"; done
node --test tests/*.cjs
bash desktop/build.sh
bash tests/packaging.sh
sha256sum dist/couchkit-fetch-linux-x64.tar.gz
echo 'Run bash tests/desktop-smoke.sh in a graphical session to check the packaged UI.'
