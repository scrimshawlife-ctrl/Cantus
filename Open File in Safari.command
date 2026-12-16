#!/bin/sh
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
source_file=$(/usr/bin/osascript -e 'POSIX path of (choose file with prompt "Select a score, recording or saved Cantus design")')
exec python3 -I -B "$here/start_live.py" "$source_file"
