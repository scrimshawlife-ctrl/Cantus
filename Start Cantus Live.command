#!/bin/sh
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
exec python3 -I -B "$here/start_live.py"
