#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
if [[ ! -f work/tinytag.whl ]]; then
  curl -fLsS -o work/tinytag.whl https://files.pythonhosted.org/packages/1d/6d/00a93651897fb2a5ca093fa6acff5d10412db5419b513a454485e4dd62f1/tinytag-2.3.4-py3-none-any.whl
fi
echo '6add1a1966c7fdc9b787d6aa5df975d7e9c26802a2afda57e12e3ae2f2ed224f  work/tinytag.whl' | sha256sum -c -
