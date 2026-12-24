# Rust/ZIP kernel pilot — validation record

Date: 2026-12-23 (Pacific). Cantus source reviewed: `1ea17e37` (2.0.0-rc.16).
Rust toolchain: 1.100.1. The timings below are single-machine observations, not
portable thresholds or golden performance values.

## 1. Profile and selection

`node live/profile/run.mjs --scenario omr.page,audio.analysis,acoustic.tune,model.export`
ran on Node v26.13.1 / V8 14.6.202.34-node.40, Windows x64, AMD Ryzen AI MAX+
395 with 32 logical processors. Inputs were synthetic and deterministic.

| Scenario | Observation | Addressable result |
| --- | --- | --- |
| Dense grayscale OMR page, 1275×1440, six staves | `findStaffs` + `analyzePage`: p50 157.77 ms, p95 168.16 ms | Almost all CPU time is in the reader's own numeric code: `cleanSum`, `threshold`, `stencil`, `findStaffs`, `stripFor`, etc. Good later candidate. |
| 24 s synthetic 24 kHz recording | `analyzeAudio`: p50 70.27 ms, p95 74.34 ms; HPSS portion p50 21.72 ms | FFT and median selection dominate the recording portion only. |
| Returning Court acoustic preset tuning | `optimizeAcousticParameters`: p50 4.59 ms, p95 6.75 ms | Already far below a frame and not worth a native boundary. |
| 17 architecture proposals, generation through ZIP export, repeated | Returning Court package p50 ~270 ms; largest proposals ~0.9 s | `fflate`'s deflate implementation was the dominant exclusive sampled function: 11,167 of 12,183 sampled ticks in the model/export loops (~92%). |

ZIP deflate therefore met the selection rule: it is a stable flat-byte numeric
kernel, accounts for well over 15% of a user-visible export, exceeds 50 ms
at p95 on several proposals, and has an exact uncompressed-output oracle.

The original eight-study Node benchmark was also re-run for context (not as a
port target): interactive simulation tick p50 0.083 ms, cinematic tick p50
0.511 ms; mesh p95 9.2–17.5 ms; 54,000 fixed ticks in 5.20 s. The steady-state
simulation was already far from the frame bottleneck.

## 2. Implemented kernel

`rust/cantus-core` is safe Rust implementing CRC-32 and a standard deterministic
ZIP writer with raw DEFLATE from vendored `miniz_oxide 0.8.9` (plus its
vendored `adler2 2.0.1` checksum dependency). `rust/cantus-wasm` is a thin raw
WebAssembly ABI with explicit allocation/free, packed length validation, one
in-memory result buffer, and no host imports. `rust/artifacts/cantus_zip.wasm`
is 51,448 bytes, SHA-256
`9f5cd1270f77ec96a08989a3971844221bd58b0f15566fd581e8a76e0f81f638`.

`live/maker/exchange/zip-rust.mjs` validates exports, copies packed files into
one Wasm allocation, calls the kernel, copies the archive out, and frees the
input. `zip-backend.mjs` keeps the original fflate encoder as fallback and
reports its selected backend and stage time. Only `exchange/zip.mjs`'s project
package call site changed; its callers and return shape are unchanged.

The Rust backend uses miniz level 5 for the export requested at fflate level 6.
That trade-off is intentional: the archive is slightly larger, not
byte-identical in its compressed representation. Every uncompressed file is
identical. The Rust writer uses a fixed valid DOS timestamp, making repeated
Rust archives byte-identical; fflate's default timestamp follows the clock.

## 3. Correctness and distribution checks

Commands and observed results:

| Check | Result |
| --- | --- |
| `cargo +1.100.1-x86_64-pc-windows-gnu test --offline -p cantus-core --target x86_64-pc-windows-gnu` (from `rust/`) | Exit 0: CRC vector, UTF-8/deflate round-trip with raw inflate, stored fallback, and invalid-input tests all passed (4/4). No MSVC linker was installed, so the native test executable used GNU Rust; the shipped Wasm was built by the pinned toolchain. |
| `node live/tests/rust-zip.test.mjs` (`npm run test:rust`, with Node's runner) | Exit 0, 5/5: artifact checksum/exports, empty/binary/deflated round-trips, invalid arguments, full project equivalence, repeated-call byte identity, automatic fallback, and forced-Rust failure. |
| `node node_modules/typescript/bin/tsc --noEmit` | Exit 0. |
| `npm test` | 412 tests: 407 passed, 2 skipped, 3 failed. Failures were not Rust parity failures: the independent DXF test invokes a missing `python3` command on this Windows setup; the routing test asserts a stale literal against untouched source that stores `normalizeProposalId(this.design.id)` in `pid`; the timing-sensitive inverse-acoustics test passed in the first full run and when checked directly (its tuning assertion passed at 146 ms test duration), then missed its 60 ms threshold in the second loaded run. Its module was not modified. |
| Production `node live/build.mjs` | Exit 0: `Cantus Live.html` is 4,714,254 bytes, versus 4,643,506 bytes for `node live/build.mjs --no-rust-pilot`: +70,748 bytes (+1.52%), still 1,285,746 bytes below the 6,000,000-byte ceiling. Wasm raw 51,448 bytes becomes 68,600 base64 characters; adapter/glue and embedded licence notices account for the remainder. |
| `node live/build.mjs --qa` and `CANTUS_TEST_GL=software CANTUS_CHROME=<Chromium> node live/tests/rust-zip-browser.mjs Cantus.qa.html` | Exit 0 on Chromium 151.0.7922.34, Windows, headless software GL, `file://`, browser context offline. No page errors, console errors, or HTTP(S) requests. The CSP has only `'wasm-unsafe-eval'` added to both script directives; JS `'unsafe-eval'` remains absent and `connect-src 'none'` unchanged. Only Chromium was available locally; Firefox, Safari, hosted-header and other-OS runs were not performed. |
| Browser Rust vs JS export | Both produced 11 entries with identical names/order and exact uncompressed bytes. Rust archive 369,331 bytes; JS archive 360,068 bytes (~2.57% larger). The completed Rust output was also produced in Node and successfully read by fflate's unzip. |
| Browser simulated kernel failure | With auto selection and an injected throwing kernel, export succeeded using JS: rust calls 0, js calls 1, reason `simulated Rust kernel failure`. Restoring auto used Rust again. Node separately covers unavailable embedded bytes and forced failure. |

The existing CSP test was updated to expect the two narrow Wasm tokens, still
asserting the exact script hash, no JS `unsafe-eval`, and no external resource
sources. No existing numerical golden data, tolerances, or benchmark thresholds
were loosened.

## 4. End-to-end performance

Both measurements alternated JS and Rust on the Returning Court default project
export. “Total” is the full `buildModelExportPackage` call; “ZIP” is the kernel
stage reported by the adapter. Claims below refer to these tests only.

### Node/V8, 24 trials per backend

Reproduce with `npm run bench:rust-zip`; report written to
`reports/rust-pilot/zip-bench.json`.

| Metric | JS fflate | Rust/Wasm | Change |
| --- | ---: | ---: | --- |
| Full export p50 | 240.44 ms | 194.49 ms | **19.11% lower** |
| Full export p95 | 259.00 ms | 202.87 ms | **21.67% lower** |
| Full export range | 225.83–273.03 ms | 186.37–225.07 ms | |
| ZIP stage p50 | 78.51 ms | 36.38 ms | **2.16× faster** |
| ZIP stage p95 | 83.30 ms | 38.56 ms | 2.16× faster |
| Archive bytes | 360,051 | 369,321 | +2.57% |

Entries compared: 11 identical. Resulting revision: `rev-36152afc6a2283cb`.
The Rust archive hash in that run was
`25c8fc79b2008fbb938d5d8cfc13ef0e00708c7b044d7ffc75012f14f5e055cf`;
JS archive timestamps vary between calls.

### Browser, contained Chromium, software GL, 16 trials per backend

Reproduce with the browser QA command above; detailed report written to
`reports/rust-pilot/browser.json`. These are main-thread wall times for the
export call inside the actual offline document, including Wasm input/output
copying. Timing includes ambient OS scheduling noise; no isolated browser CPU
affinity was used.

| Metric | JS fflate | Rust/Wasm | Change |
| --- | ---: | ---: | --- |
| Full export p50 | 281.90 ms | 241.50 ms | **14.3% lower** |
| Full export p95 | 318.80 ms | 284.60 ms | **10.7% lower** |
| Full export range | 248.8–348.2 ms | 194.4–285.8 ms | |
| ZIP stage p50 | 84.10 ms | 37.30 ms | **2.25× faster** |
| ZIP stage p95 | 104.30 ms | 46.20 ms | 2.26× faster |
| Archive bytes | 360,068 | 369,331 | ~2.57% larger |

The first Rust call in the browser includes lazy decode/compile and is expected
to be slower than the warm timings above; it is still performed only when the
user exports a project. Warmth was established before the measured trials.

## 5. Decision

The correctness gates passed, and both independent benchmark contexts exceeded
the promotion target of a consistent ≥10% p95 reduction in a primary operation:
Node p95 improved 21.67% and Chromium p95 improved 10.7%, with p50 improvements
of 19.11% and 14.3%. The browser trials on this software-GL host were noisier
than Node and an earlier 16-trial run on the same machine observed larger
browser improvements (14.6% p50, 16.0% p95); both runs clear the gate. No
measured primary regression was observed; the accepted trade-offs are the
+2.57% archive size and +1.52% HTML size.

The Rust ZIP backend is therefore the default for project exports. The original
fflate path remains available for explicit comparison and automatic fallback.
The OMR page reader and audio analysis were not ported; they remain candidates
for separate measurement and gates. No native desktop application, threading,
renderer rewrite, or additional kernel is part of this change.
