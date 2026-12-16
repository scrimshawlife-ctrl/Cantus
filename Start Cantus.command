#!/bin/sh
# The same launcher works in macOS Terminal and Linux desktop sessions.
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'import tkinter' 2>/dev/null; then
    printf '%s\n' 'The classic desktop app needs Python 3 with Tk.' \
        'See Guide.html for setup, or open Cantus Live.html directly in a browser.' >&2
    exit 1
fi
exec python3 -B "$here/Cantus.pyw"
