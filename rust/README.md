# Cantus Rust kernels

This workspace contains the first production Rust/WebAssembly kernel for
Cantus. It replaces the pure-JavaScript deflate stage used when building the
downloadable **Project.zip**; it does not replace PDF.js, Three.js, Web Audio,
or the application shell.

## What is here

| Path | Role |
| --- | --- |
| `cantus-core/` | Safe Rust kernel: IEEE CRC-32, deterministic ZIP container writer, raw DEFLATE through `miniz_oxide`. Native unit tests live beside the code. |
| `cantus-wasm/` | Thin `cdylib` ABI: allocator/free functions, packed-input validation, one result buffer. All `unsafe` is confined to the allocator and input-slice adapter. |
| `artifacts/cantus_zip.wasm` | Checked-in release module consumed by ordinary site builds. No Cargo installation is needed to build Cantus. |
| `artifacts/cantus_zip.wasm.sha256` | Checksum checked by the Node test suite. |
| `vendor/` | Offline copies of `miniz_oxide 0.8.9` and `adler2 2.0.1`; their upstream licence texts are retained. |

The Rust toolchain is pinned to `1.100.1` with the
`wasm32-unknown-unknown` target in `rust-toolchain.toml`. `Cargo.lock` is
committed. `.cargo/config.toml` selects Wasm by default and disables network
access.

### Vendored dependency notes

The upstream crates were fetched from crates.io and unpacked under `vendor/`.
Only their auto-generated manifest metadata was adjusted for this build:
registry references were replaced by relative paths, and optional
`rustc-std-workspace`, `serde`, and SIMD feature entries that are not used were
removed. Kernel source files were not modified. The chosen licence terms are
MIT for both crates (the available alternatives remain in their directories),
and the MIT texts are embedded in the offline document's credits when the Rust
backend is included.

## Rebuild the module

Install Rust 1.100.1 and the `wasm32-unknown-unknown` target, put Cargo on
`PATH`, then from the repository root run:

```sh
npm run build:wasm
```

The script runs an offline, locked release build and updates the checked-in
module and checksum. A normal `npm run build` does not invoke Cargo.

Release profile: optimisation level 3, fat LTO, one codegen unit, aborting
panics, stripped symbols. The checked-in module is 51,448 bytes.

## Native and Node tests

```sh
# Safe core tests (a native linker is required)
cargo test --manifest-path rust/Cargo.toml --offline -p cantus-core --target x86_64-pc-windows-gnu

# Actual checked-in Wasm through the JS adapter and full project export
npm run test:rust

# More detailed alternating measurements, not pass/fail thresholds
npm run bench:rust-zip
```

On this Windows host the native tests used the GNU Rust toolchain because no
MSVC linker was installed. The Wasm release was built by the pinned MSVC-hosted
toolchain; its target code is Wasm and does not use MSVC.

## Project build selection

- `npm run build` — production document with the Rust backend embedded and
  selected automatically. `Cantus Live.html`.
- `npm run build:javascript` — original fflate-only comparison document.
  `Cantus.javascript.html`.
- `npm run build:pilot` / `npm run build:pilot:qa` — separately named pilot
  documents for browser experiments.
- `node live/build.mjs --qa` builds `Cantus.qa.html` with the promoted backend.

The final document adds 68,600 bytes of base64 plus the small adapter and
embedded licence notices. In the measured build the HTML grew from 4,643,506 to
4,714,254 bytes, still below the 6,000,000-byte limit.

The embedded Wasm has no imports and no network access. The document CSP adds
only `'wasm-unsafe-eval'` to `script-src` and `script-src-elem`; JavaScript
`'unsafe-eval'` remains forbidden and `connect-src 'none'` is unchanged.
The pilot is not needed for startup: the module is decoded and compiled lazily
on the first project ZIP export.

## ABI

The only current kernel is `cantus_zip_create(ptr, len, level) -> i32`.
The packed input is little-endian:

```text
u32 entry_count
repeat entry_count times:
  u32 name_byte_length
  u32 data_byte_length
  name bytes (UTF-8)
  data bytes
```

It returns zero on success and a negative status for invalid input. On success
`cantus_last_ptr()` and `cantus_last_len()` describe the produced ZIP in the
module's exported linear memory until the next call. `cantus_alloc(len)` and
`cantus_free(ptr, len)` manage caller-owned input buffers. The result is not
freed by JS; the Rust side reuses its capacity across calls. The JS adapter
copies input into one allocation and copies the result out before freeing the
input.

Status values: `-1` invalid argument/level, `-2` malformed packed input,
`-3` core rejected input (for example invalid UTF-8 or too many entries).
The JS adapter treats a trap or nonzero status as failure. In automatic mode
it logs a warning once and uses the existing JavaScript encoder; explicitly
requesting `rust` makes failures visible.

## Output compatibility and trade-off

The Rust writer emits standard ZIP local headers, central directory, and EOCD,
with UTF-8 names, IEEE CRC-32, stored entries when compression would expand
data, and raw DEFLATE otherwise. It supports up to 4,096 files and archives
below 4 GiB, comfortably above Cantus project packages.

The fflate baseline uses its level 6. The Rust backend maps this export to
`miniz_oxide` level 5 because direct measurement showed about a 2× faster ZIP
stage with an archive about 2.6% larger. It deliberately does **not** promise
byte-identical compressed streams. Every archive entry's uncompressed bytes,
name, order, and the project revision were verified identical. Rust output is
also deterministic across repeated calls because ZIP metadata uses a fixed
valid DOS timestamp (1980-01-01); fflate's default JS output includes the
current timestamp.

At runtime `globalThis.__CANTUS_ZIP_BACKEND__` may be `'auto'`, `'rust'`, or
`'js'`. `rustZipStats` records call counts, the last backend, and kernel time.
These hooks are used by tests and measurements; ordinary users need no flags.
