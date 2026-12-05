# FlikFlak

An offline stop-motion studio that runs in the browser and installs as an app. You shoot stills of a set
on a locked-off camera, moving a puppet a little between shots. FlikFlak then lets you cut the figure out of
the set, put anything behind it, add text, bubbles, pictures, video and sound, and save the film.

It lives at **https://supernihil.party/tools/flikflak/**. It was first called Ståp, and `/tools/stap/`
redirects there. The interface is Danish first, with English too,
and it is made for children (about 8 and up).

Everything stays on the device. There is no server, no account and no tracking.

## What it does

- **Shoot.** Live camera with onion skin and guides (thirds, title-safe, centre). The shutter can be
  - Space, Enter or PageDown
  - a Bluetooth remote, which acts as a keyboard
  - a MIDI pedal
  - a clap or whistle that FlikFlak has learned

  Voice commands work too. Tap the microphone and say **BILLEDE**/**FRAME** (or KLIK/CLICK) to take a
  picture, and FORTRYD/UNDO, SLET/DELETE, AFSPIL/PLAY or STOP for the rest.

  You can shoot clean plates (several are combined by median), hold a frame for longer, and use a second
  camera as a live background.
- **Film.** Play it back, change speed (fps), and duplicate, delete, hold or move frames.
- **Text.** Add text, speech, thought and shout bubbles, stars and hearts, pictures and video layers. Each
  has blend modes (normal, screen, multiply, add), opacity, mirroring and its own timing. Move a layer by
  dragging it, and size or turn it with the corner handle or two fingers.
- **Backdrop.** Cut the figure out in one of four ways:
  - **Auto** picks one of the three below and says why.
  - **Green** is a colour key with despill.
  - **Plate** compares each frame with an empty shot of the set.
  - **AI** uses MODNet.

  Edges can be refined: erode, feather, light wrap, and a guided filter that follows edges. Behind the
  figure you can put a colour, a gradient, a picture, a looping video, a second camera or the clean plate.
- **Sound.** Record, import files or a whole folder, or use 14 built-in sound effects. Each sound has its
  own volume and fades, and can be trimmed. Voice effects are Robot, Alien and Echo.
- **Save.** Formats:
  - MP4 (H.264, or H.265 where the device can encode it)
  - WebM
  - GIF
  - PNG frames in a zip
  - a printable flipbook PDF
  - the whole project as a `.zip` file, which can be opened again on another device

  Renders resume from the last checkpoint after a cancel or a crash.

Every edit can be undone, including after a reload: the undo history is stored with the project.

## Develop

```sh
npm install
npm run dev          # http://localhost:5173/tools/flikflak/
npm run build        # downloads the AI model to public/models (once), type-checks, builds, writes sw.js
npx vite preview --port 4174
npm test             # unit tests (vitest)
npm run e2e          # browser tests against the preview (Playwright + ffmpeg/ffprobe)
npm run deploy       # uploads dist/ to R2 (needs Cloudflare credentials in the environment)
```

The service worker is skipped on `localhost` unless the URL has `?sw`, so development never serves a
stale shell.

Tests:

- **Unit tests** (`test/unit`) cover the journal (replay, undo, redo, vacuum), the resolver, blend math,
  the matte maths (chroma, plate, guided filter, temporal smoothing, auto-selection), the sound detector,
  and the string tables. The detector tests use synthetic WAV files from `test/fixtures/make-wavs.mjs`.
- **`test/e2e/e2e.cjs`** runs in a fake-camera Chromium. It checks:
  - cross-origin isolation, and that the app loads offline
  - 30 shots with p99 capture latency under 120 ms
  - the auto cut-out, a video layer and a sound effect
  - MP4 frame count, duration and audio track, checked with ffprobe
  - that a cancelled render resumes
  - GIF export
  - GPU blending against the CPU reference
- **`test/e2e/sound-ml.cjs`** checks the sound shutter, using Chromium's fake microphone fed from the WAV
  fixtures, and AI cut-out. Set `FLIKFLAK_PORTRAIT=photo.jpg` to give the AI a person to find.

## Hosting: required headers

FlikFlak needs `SharedArrayBuffer`, for threaded WASM in ONNX Runtime, so pages must be **cross-origin
isolated**. Every response under `/tools/flikflak/` needs these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

It also needs a Content-Security-Policy that allows WebAssembly compilation and blob/worker URLs:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:;
img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:;
style-src 'self' 'unsafe-inline'; font-src 'self' data:
```

On supernihil.party, the `serveFlikflak` route in `src/worker.js` (the Cloudflare Worker) serves the build from
R2 with these headers, plus `Service-Worker-Allowed: /tools/flikflak/`. The same headers are set in
`vite.config.ts` for `dev` and `preview`.

Other hosts:

- **Netlify or Cloudflare Pages:** put the same headers in a `_headers` file under `/tools/flikflak/*`.
- **nginx:** use `add_header … always;` in the location block.

`.wasm` files must be served as `application/wasm`, and `.onnx` as `application/octet-stream`.

## How it is built

Vite, React 18, TypeScript (strict) and Zustand. In short:

- **Storage.** Binaries live in OPFS and are written by a storage worker through sync access handles.
  Records and the journal live in IndexedDB. Settings live in `localStorage`. Layout:
  ```
  projects/{id}/manifest.json
  projects/{id}/frames/        immutable JPEG originals (camera stills)
  projects/{id}/plates/        clean plates
  projects/{id}/layers/        imported pictures and video
  projects/{id}/audio/         recordings, imported sound, sound effects
  projects/{id}/cache/proxy/   854×480 edit proxies
  projects/{id}/cache/thumb/   192 px thumbnails
  projects/{id}/cache/mattes/  alpha mattes, keyed by frame + method + parameters + size
  projects/{id}/export/        render checkpoints and finished files
  ```
- **Journal.** The journal is append-only: a base state, then generic patch ops (set, insert, delete,
  move, batch), each stored with its inverse. Undo and redo are records too, so the history survives a
  reload. Vacuum writes a new base record and deletes files nothing references.
- **One resolver.** `resolveFrame(project, t, opts)` turns the project and a time into a list of render
  nodes. It is pure, and preview and export both call it. Preview uses proxies; export uses originals.
  `resolveAudio` does the same for sound.
- **Compositor.** WebGL2 on an OffscreenCanvas in a worker. Each layer is blended into ping-pong
  half-float buffers in premultiplied alpha. Mattes, despill and light wrap are done in the shader.
  `model/blend.ts` is the CPU reference that the GPU is tested against. If WebGL2 fails a test draw,
  `render/canvas2d.ts` draws the same thing on a 2D canvas (`render/compositor.ts` picks).
- **Mattes.** A pool of workers reads frames straight from OPFS and caches mattes there. The AI is MODNet
  in fp16 on ONNX Runtime Web, on WebGPU when available and threaded WASM SIMD otherwise. The live view
  is keyed at up to 15 fps. Capture never waits for it.
- **Export.** A worker renders with WebCodecs and muxes with mp4-muxer or webm-muxer, streaming to OPFS.
  It writes a checkpoint, with a keyframe, every 25 frames. The audio mixdown uses OfflineAudioContext on
  the main thread; the worker encodes it.
- **Voice.** Voice commands use the browser's SpeechRecognition with interim results, so a command fires
  as soon as the word is heard. Where the browser can recognise speech on the device, that is used (with a
  one-time language download if needed); otherwise the browser's online speech service is used, and the
  settings say so.
- **Sound shutter.** An AudioWorklet computes an FFT spectral fingerprint. A take must pass an onset gate
  and a weighted cosine match, with 2 of 3 hops agreeing and a refractory period. Whistles are matched
  by pitch (YIN).

See `DECISIONS.md` for the choices made along the way and `QA.md` for the manual checklists.

## Roadmap and non-goals for v1

Not in v1, by design:

- more than one person working on a film
- cloud sync
- accounts
- native app wrappers (it is a PWA)
- DSLR tethering
- rotoscoping (painting mattes frame by frame)

Possible later:

- drawing on frames
- a fixed-frame zoom/pan ("camera moves") layer
- choosing the keyframe interval
- exporting an alpha-channel video (ProRes 4444 or VP9 with alpha)
- more AI models (for example, one for objects as well as people)

## Credits

- **MODNet** (Apache-2.0), by Ke et al., converted to ONNX by Xenova.
- **ONNX Runtime Web** (MIT), mp4box.js (BSD-3), mp4-muxer and webm-muxer (MIT), gifenc (MIT), fflate
  (MIT) and pdf-lib (MIT).
- **Fonts:** Nunito, Bangers and Patrick Hand (OFL).
- **Sound effects** are synthesised in the app.
