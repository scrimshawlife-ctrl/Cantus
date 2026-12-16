# Reference measurements

Tested locally on 15 December 2026 with a Ryzen AI MAX+ 395, 63.65 GiB visible system memory, an NVIDIA RTX 5060 Ti (16,311 MiB, driver 621.24) and Windows. Chromium 151.0.7922.34 reported ANGLE D3D11 on the NVIDIA GPU. The hardware also has an integrated GPU. No result below establishes performance on other drivers, devices or browsers.

## Interactive rendering

The [browser evidence](browser.json) includes the actual drawing buffer size, callback interval, key-to-camera response, next mesh delivery and a sample of the whole-device GPU load. Each run used study 02 starting at 34 s. After 720 ms warm-up and the input probes, collect about four seconds of animation callbacks. An active simulation submitted a new view each frame. There were 241 intervals per profile.

| Profile | CSS viewport | Drawing buffer | Final triangles | Mean FPS | Frame p50 / p95 / p99 ms | GPU busy range |
|---|---|---|---:|---:|---|---|
| Interactive | 1280×720 | 1280×720 | 93,082 | 60.0 | 16.7 / 16.7 / 16.8 | 4–6% |
| High Fidelity | 1920×1080 | 2385×1342 | 202,502 | 60.0 | 16.7 / 16.8 / 16.8 | 8–12% |
| Cinematic | 1920×1080 | 3168×1782 | 299,254 | 60.0 | 16.7 / 16.8 / 16.8 | 9–20% |

The 60 Hz display loop limits the measurement. This is a callback distribution, separate from GPU execution time or actual screen presentation. Six nvidia-smi samples per profile include other processes. Browser heap estimates were coarse. The synthetic key reached the camera in 17.7, 17.4 and 17.1 ms respectively. The next asynchronous geometry revision arrived after 16.8, 104.2 and 91.5 ms. These are single samples of remaining wait at a running point in time. An acoustic event may need seconds to recruit an architectural element. Actual keyboard-to-photon and microphone-to-output latency need an external measurement rig.

The browser reported a 10 ms base latency and 40 ms output latency. The underrun event counter changed by zero in each sample. These observations concern the headless graph. They cannot exclude physical audio-driver glitches. User-facing downloads in the Interactive smoke run took 159.9 ms for JSON, 231 ms for OBJ and 413 ms for PNG, including the browser and file handoff.

## Simulation, export and replay

[Node measurements and the eight study records](simulation.json) use Node 26.13.1. Run `npm run bench`. Each profile gets 50 warm-up ticks and 1,500 measured ticks. The timed mesh calls use the active growth snapshots at 12-tick intervals. They include caching, allocation and assembly. Replay reconstructs 1,550 ticks from a JSON round-trip.

| Profile | Tick p50 / p95 ms | Slowest tick ms | Mesh p95 ms | OBJ creation ms | Replay ms |
|---|---|---:|---:|---:|---:|
| Interactive | 0.077 / 0.158 | .72 | 10.75 | 86.03 | 137.06 |
| High Fidelity | 0.183 / 0.368 | 1.17 | 11.47 | 220.42 | 618.35 |
| Cinematic | 0.987 / 1.466 | 3.15 | 24.90 | 351.55 | 1296.07 |

Interactive met the 2 ms simulation and 100,000 triangle targets on the reference run. Cinematic mesh p95 exceeds a single 60 Hz frame interval. Sending snapshots to the worker at up to 7.5 updates per second avoids depending on a complete rebuild for each frame. The browser may coalesce jobs under load. The biggest OBJ measured here is about 60 MB before working buffers. Interactive quality is the default.

## Controlled experiments

The following quantities are RMS differences for matching inputs. Branch mass and pressure are normalized. Equal final masonry stocks can obscure large differences in which branches carried that material.

| Intervention | Tick time | Pressure difference | Side branch mass difference |
|---|---:|---:|---:|
| Reflecting versus absorbing boundary | 30 s | .0110 | .0257 |
| Room-to-field coupling enabled versus zero | 30 s | .0056 | .0033 |
| Structural state enabled versus zero | 30 s | .0022 | .1452 |
| Only structural stress removed | 40 s | .0016 | .1182 |

The final comparison holds mode frequencies fixed. It changes the mesh from 93,082 to 91,522 triangles. The controlled room-to-field contribution is weaker than the boundary and stress effects in this example. No perceptual threshold is implied. The room proxy for study 02 changed its modeled decay from .38 s at the seed to 1.065 s at 40 s. Study 05 fell from full stock to approximately .770 per bay after 45 s of silence.

## Endurance and recording

In the [real-time browser run](soak.json), study 06 started at the seed and crossed a full score loop. Chromium supplied 10,801 animation callbacks in 180.005 seconds at 1280×720. No callback interval exceeded 34 ms, the audio underrun counter changed by zero and the page recorded no errors. The simulation reached tick 5,402. The twelve samples reported 11.46–70.35 MiB of JavaScript heap, finite wave data and at most two worker jobs. This is one foreground headless run. It does not include an external microphone.

The 30-minute fixed-step study advanced 54,000 ticks in 5.65 s of CPU test wall time. All one-second checkpoints were finite. The event list reached its 256-entry cap and peak stress was .0335. A mesh was requested once per simulated minute. Process RSS including preceding export workloads fluctuated between 149 and 449 MiB at the recorded minute checkpoints, with garbage collection visible. This accelerated test excludes continuous rendering, browser audio output and end-user hardware.

The 36 s film uses actual geometry at every tick and a separate browser rendering of the same Bach score, camera and room schedule. The maximum measured gap between audio-side room updates was .041 s. The 1600×900 H.264 stream contains 1,080 frames. Its 48 kHz stereo AAC track measured −20.98 LUFS integrated, −6.24 dBTP and 6.9 LU loudness range with FFmpeg. A separate nine-second stereo test at full app volume measured −21.84 LUFS and −10.06 dBTP in the specified bronze room. These are passage-specific results, not recommendations for playback level.
