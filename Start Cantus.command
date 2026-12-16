#!/bin/sh
# The same launcher works in macOS Terminal and Linux desktop sessions.
set -eu
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
# Homebrew's python3 usually lacks Tk, so a python.org or versioned install
# with Tk may sit behind it. Use the first interpreter that can import Tk.
for candidate in python3 python3.15 python3.14 python3.13 python3.12 python3.11 python3.10 \
    /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import tkinter' 2>/dev/null; then
        exec "$candidate" -B "$here/Cantus.pyw"
    fi
done
printf '%s\n' 'The classic desktop app needs Python 3 with Tk.' \
    'On a Mac, install Python from python.org or run: brew install python-tk' \
    'See Guide.html for setup, or open Cantus Live.html directly in a browser.' >&2
exit 1
