# Moving listener and offline delivery

With no input the model retains at most 93.1225% of its weighted delay energy per longest-delay window in real arithmetic. The finite-precision checks below address rounding and output limits separately.

## Recording input

The analyzer sums channel powers before measuring the structure of the recording. Only the spatial emitter uses a mono signal. For each 25 ms block, it uses the ordinary mean unless that mean retains less than one sixteenth of average channel power. A strong channel then carries the signal, with a 5 ms crossfade at changes. The listener accepts the same 48 million decoded samples across one to eight channels as the importer. Compressed files still have their five-minute metadata check.

Run `npm run build` and `node live/tests/recording-browser.mjs` to check opposite-polarity stereo and playback at 350 seconds in a six-minute PCM file. The import suite also runs these checks on the QA build.

Run `node --test live/tests/bounds-2030.test.mjs live/tests/listener-2030.test.mjs` from the checkout. The tests use source files and need no generated page.

## Delay storage

Assume well-shaped group, portal and pose records and equally sized stereo output arrays. Numeric fields and samples may be nonfinite. In `live/maker/grouped-fdn.mjs`, at most 16 groups own four lines each. Rate and scale limits put every odd line length between 95 and 12,469 samples. Each head advances exactly one slot modulo its own length. Gains are at most 0.965. Damping is fixed per line in [0.03, 0.48]. Portal targets and the listener may change at every sample.

Let **S** be the sum of squared delay samples plus ∑ dᵢ pᵢ², with damping dᵢ, previous read pᵢ and current read yᵢ. Let **R** = ∑ [(1 − dᵢ)yᵢ² + dᵢ pᵢ²]. Removing the current reads and setting pᵢ to yᵢ leaves S − R. Convexity of the square bounds the squared norm of the filtered taps by R.

The four Hadamard rows are orthonormal. Each portal acts on distinct line indices, even for a repeated endpoint, because the two offsets differ modulo four. Its target pair (cos, sin) has unit norm. The same smoothing factor updates both entries, so the pair stays in the closed unit disk. Each such matrix has operator norm at most one, including when several portals touch the same line.

In real arithmetic with zero input, writing the new samples adds at most 0.965² R, since clipping cannot increase magnitude. Across **W** = longest delay + 1 samples, ∑ R ≥ S at the start of the window. Every original sample contributes its (1 − dᵢ) part on being read and its dᵢ part one sample later. Initial previous reads contribute immediately. Thus

    S[n + W] ≤ 0.931225 S[n]

This gives geometric decay. A single silent sample need not decrease S, since an impulse can still be waiting in a delay line.

For unit-bounded input, the smoothed listener weights form a convex mixture of one-hot vectors. The squared drive norm is at most 4 × 0.18² × (1 + 0.65²). Applying (a + b)² ≤ 1.04 a² + 26 b² to feedback and drive gives

    S[n + W] ≤ 0.968474 S[n] + 4.8 W

The stability argument therefore also holds without relying on saturation in real arithmetic.

### Finite precision

The actual writes are limited to ±4 and output to ±1. Nonfinite input becomes zero. For a conservative overflow check, the smoothing step lies between 0.0001 and 0.01. Scalar targets in [0, 1] keep each smoothed scalar within [−1, 2] by induction, with inward margin at either extreme much larger than binary64 rounding error. Each filtered tap has magnitude below 8, a Hadamard output below 17, and each of at most 48 rotations increases the maximum component by a factor below 5. Even 17 × 5⁴⁸ fits comfortably in binary64. The clipped writes fit binary32. These bounds exclude NaN and overflow in the kernel. Rounded storage can differ from exact decay near zero. The seeded window test checks the contraction with a 10⁻⁶ allowance on the ratio.

## Routing and fallback

* `listener.mjs` keeps the actual source and its losses. With more than 16 cells, 15 slots represent individual cells and one shared slot uses mean losses of omitted cells. Only local excitation drives that slot. It has no portal links. This bounds work and approximates the omitted rooms, which can share a decay tail.
* A missing worklet API, local file, failed module registration or failed node construction selects the same DSP in a ScriptProcessor when available. Registration is shared per context. The module URL is revoked once registration settles, including synchronous failure. These checks do not guarantee browser scheduling, successful device startup or recovery from a later processor fault. The meter replaces invalid power with zero, so meter readings alone cannot establish kernel finiteness.
* In `world-view.mjs`, an initial attempt can call the forced WebGL path once. If the WebGPU timer wins, a late successful renderer is disposed on its own canvas. A failed forced attempt cannot recurse. A live WebGPU failure releases the active renderer before requesting forced WebGL. Callbacks for a stale renderer or disposed view do nothing. Loss of WebGL ends in headless mode. This argument assumes Three.js honors the forced backend, forced initialization settles and disposal completes. The unit test checks the owner and retry logic independently of device availability.

## Offline document

`live/build.mjs` hashes the UTF-8 script and fills both policy pins before inserting it via a replacement callback. Thus dollar patterns and placeholder text in the script survive literally. This assumes the script has no HTML end tag, raw carriage return or NUL that would change its parsed text. The builder rejects a script end tag. The source test runs the real assembly with a small worklet payload and checks exact script text, both hashes and the complete directive list. It compares both kit copies byte for byte.

The policy precedes styles and script. It denies default loads and connections, restricts workers to Blob URLs and pins the inline app with SHA-256. Chromium checks a worklet module against `script-src-elem`, so this directive also admits local Blob URLs. The general script directive contains only the hash. No directive grants an HTTP origin. This source check does not cover navigations, every browser implementation or the full generated payload. Use the built-page hash, request log and policy violation log from `live/verify-2030.mjs` for release evidence.


## Renderer lifetime

The visible canvas owns a 2D presentation context. Each graphics attempt gets a separate canvas. Initialization prefers WebGPU and permits a single move to forced WebGL 2. A 2.4 second timeout abandons a pending native attempt. Its completion can only dispose its own renderer. Disposal and the current renderer identity guard callbacks. A duplicate loss notification from a replaced device is ignored. A WebGL loss releases resources and stops recovery, so the failure path cannot alternate forever. This argument bounds attempts, not browser scheduling or the time a GL driver may spend inside a synchronous call.

The [renderer replay](../../live/tests/render-paths.mjs) covers a null adapter, absent API, stalled initialization and duplicate simulated device loss. The software run caps the long edge at 576 pixels. Studio Still averages twelve frames of screen-space light transport, so surfaces outside the view cannot contribute the way they would in a full path tracer. The live [Three.js GTAO pass](https://threejs.org/docs/pages/GTAONode.html) runs on the native backend above low quality.

## Method sources

The late field takes the grouping idea from [Das et al.](https://arxiv.org/abs/2508.06686v2) and the real-time tuning motivation from [Gerami and Duraiswami](https://arxiv.org/abs/2510.00238). Geometry sets gains and portal couplings locally. No trained model is supplied. The flux overlay uses direct incidence and a floor image. [Differentiable Acoustic Radiance Transfer](https://arxiv.org/abs/2509.15946v2) describes a more extensive surface exchange model. The relief uses an idealized square plate. Neither overlay predicts structural performance.

[Pitchclass2vec](https://arxiv.org/abs/2303.15306v1) motivated the chord representation. Cantus computes normalized chroma and major/minor fit features, local contrast and candidate resolutions. The split heuristics are deterministic. Their accuracy on unreviewed scores is unmeasured.
