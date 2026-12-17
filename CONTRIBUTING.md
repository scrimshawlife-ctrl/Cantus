# Contributing to Cantus

Use a short branch from the target branch and open a pull request. Confirm the target contains the application version you plan to change. Explain what changed and how to reproduce it. For changes to the design rules, compare both styles with the same input, bay count and scale. Include the smallest visual or numeric evidence that shows the difference.

Cantus is released under the [MIT License](LICENSE). By opening a pull request you agree that your change is distributed under it.

## Offline application

From a checkout with Node 22.13 or later, run `npm ci --ignore-scripts`, `npm test` and `npm run build`. The [developer guide](docs/Developer.md) covers the browser and coverage checks. Before changing a reader, controller or exporter, capture its current behavior with a small example. Put regression tests with their fix and keep structural changes in separate commits.

## Development setup

The desktop application uses Python with Tk. Blender 5.3 runs the worker in its own Python interpreter. The test lock covers standard CPython 3.13 on x64 Windows and on x64 or ARM64 Linux and macOS. The Linux pins target glibc systems.

Create and activate a virtual environment. Run these commands from the repository root.

```sh
python -m pip install --only-binary=:all: --require-hashes -r requirements-dev.txt
python -m ruff format --check .
python -m ruff check .
python -m unittest discover -s tests -v
```

Use `python -m ruff format .` to format changed code. When updating the lock, verify the PyPI SHA-256 values for every supported operating system and CPU. Keep GitHub Actions pinned to full commit IDs.

After building the HTML, use a Python with Tk to run `python tests/smoke_desktop.py`. On a headless Linux machine use `xvfb-run -a python tests/smoke_desktop.py`. The test loads both previews and exercises the Blender picker and Live link. It replaces the file dialog and external viewer. Run `npm run verify:imports` and `npm run verify:architecture` to exercise actual browser interactions.

## Full render test

With Blender installed, run `python tests/smoke_blender.py`. It renders both styles with the bundled spectrum and checks the output in temporary folders. To inspect a project manually, use `python cantus.py --quality draft --views 1`. Open the scene and compare the entrance, pier locations, tower and roof with the drawings. Test a local audio file for changes to the decoder. The CI tests use arrays to isolate frequency analysis from decoding.

## Working boundaries

- Keep recordings, private paths, credentials, local logs and generated projects out of Git. Use synthetic test signals and temporary folders in tests.
- Retain the documented units. Model coordinates are base metres, the scale applies to exported geometry, and DXFs store millimetres.
- Update the illustrated guide when the design rules or their historical rationale change. Distinguish documented precedents from choices in the software.
- Give example visuals meaningful descriptions. Check the desktop controls and file selection on Windows for interface changes.
