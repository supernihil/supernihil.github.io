# Decisions

These are the choices the brief left open, and the places where FlikFlak departs from it, with the reasons.

## Process and product

- **No approval stops between phases.** The owner asked for the whole thing in one go. Every phase was
  built and then tested: unit tests, browser tests, and screenshots at six sizes in light and dark mode.
- **It is for children first.** It is a tool on supernihil.party, made for an 11-year-old. The rules:
  - The interface is Danish first, then English.
  - The words are plain ("Klip figuren ud", not "matte").
  - There is one ••• button per mode for settings. Settings open in a drawer between the picture and the
    timeline, never on top of anything.
  - Buttons never wrap onto two lines.
  - Pop-ups are kept to a minimum.
  - A new film asks only for its name.
- **The modes are Shoot, Film, Text, Backdrop, Sound and Save.** The brief's capture, timeline,
  compositor, matte, audio and export map onto these. They are named after what a child wants to do.
- **The size comes from the first frame.** A new film starts at 1920×1080 and 12 fps. The first frame
  shot sets the size, so a 4:3 webcam gives a 4:3 film.

- **The name is FlikFlak.** It was first called Ståp. "Flikflak" is Danish for a back handspring, and
  "flick" is English for a film. Old links redirect. `/tools/stap/sw.js` now serves a service worker that
  clears the old caches, unregisters itself and moves any open page to the new address. Internal storage
  names stay `stap` (the IndexedDB database, localStorage keys, and `stap.json` inside project files).
  Storage is per site, not per path, so films made under the old name are still there.
- **No camera means no picture.** Until the camera is on, the Shoot picture area shows one big "Allow the
  camera" button, and what to do if access was refused. It does not show an empty frame.

## Storage and journal

- **Ops are generic patches.** Each op is set, insert, delete or move on a JSON path, with array
  elements addressed by `#id`. Each is stored with its inverse. That keeps one undo mechanism for every
  feature.
- **Small edits are merged.** Edits with the same merge key within 1.2 s become one undo step. Dragging
  a slider or typing a word is one step, not fifty.
- **Undo history is kept.** Undo and redo are journal records, so the history survives a reload. Vacuum
  is the only thing that ends it, and the help text under the button says so.
- **Proxies and thumbnails come after the shutter.** The shutter returns once the original JPEG is
  durable and the journal record is committed. The 480p proxy and the thumbnail are written a moment
  later. The renderer falls back to the original, and thumbnails retry. This took p99 capture latency
  from about 140 ms to about 105 ms on a CPU-only test machine.

## Compositing and mattes

- **WebGL2, not WebGPU, for compositing.** WebGL2 works everywhere FlikFlak has to run, including iPad
  Safari. Accumulation is RGBA16F where the device can render to it, RGBA8 otherwise. WebGPU is used for
  the AI model when available.
- **A 2D-canvas fallback when WebGL2 is broken.** Some laptops (blocklisted or buggy graphics drivers)
  hand out a WebGL2 context that then draws nothing, which showed as a black stage. WebGL2 now has to draw
  a known colour correctly on a scratch canvas before the real canvas gets it; otherwise the same layers,
  blend modes, mattes and despill are drawn with the 2D canvas (no light wrap, and slower). `?render=2d`
  forces the fallback, and `npm run e2e:2d` runs the whole suite on it.
- **"Normal" and "over" are the same math.** Both are premultiplied source-over. The UI shows only
  Normal.
- **Auto-selection order:**
  1. a colour key, when a green or blue backdrop keys cleanly along the picture border
  2. otherwise a clean plate, if there is one
  3. otherwise AI

  The reason is saved with the film and shown in the panel. Any method can be chosen by hand.
- **The AI model is MODNet fp16 (13 MB).** The 8-bit models lose most of the figure (the face was gone
  on a test portrait). fp16 gives the same result as fp32 at half the size. "Fast" runs it at 256 px and
  "Best" at 512 px.
- **AI mattes are smoothed over time.** An EMA blends each matte with the previous one, gated by how
  much the frame changed. This stops flicker on still parts without smearing a moving puppet.
- **Live keying runs at up to 15 fps,** at proxy size, and is never queued. If a live matte is still
  being computed, the next camera frame skips it. Capture never waits for it.

## Voice

- **The browser's speech recognition, not a home-made one.** The clap detector compares sound
  fingerprints. That is good enough to tell a clap from a knock, but not to tell spoken words apart.
  SpeechRecognition can.
- **On-device where possible.** When the browser can recognise the language locally, that is used. If a
  one-time language download is needed, it starts on the tap that turns the microphone on. When local
  recognition is not available, the browser sends the sound to its speech service (Google in Chrome,
  Apple in Safari) while listening. Children may be using this, so it is never on by itself: it starts
  only with the microphone button. The label next to the button says "· net", and the Shoot settings
  explain what that means.
- **Act on interim results.** A command fires as soon as the word is heard, not when the sentence ends.
  The same command fires at most once per 700 ms, because interim and final results repeat each other.
- **Both languages always.** The recogniser hears in the app's language, but children mix languages, so
  BILLEDE and FRAME both work either way.
- **The commands are shoot, undo, delete, play and stop.** DELETE removes the last picture while shooting,
  and otherwise the picture at the playhead. It can be undone like everything else.

## Audio

- **A JavaScript FFT, not a WASM one, in the AudioWorklet.** A 1024-point FFT every 256 samples costs
  about 0.05 ms. A WASM module would mean an extra build step and a loader inside the worklet scope, for
  no speed anyone could notice.
- **Opus in MP4 when there is no AAC encoder.** Chromium on Linux and Firefox cannot encode AAC with
  WebCodecs. Opus-in-MP4 plays in every current browser.
- **The mixdown runs on the main thread.** OfflineAudioContext does not exist in workers. The mixed PCM
  is handed to the export worker, which encodes it.
- **Sound effects are synthesised,** not shipped as samples. That means no licensing and zero bytes to
  download. They are rendered once per film and stored like any other sound.

## Export

- **A checkpoint every 25 frames, each starting with a keyframe.** A resumed render continues the same
  bitstream from that keyframe. Encoded chunks go to `chunks.bin`, with an `index.json` for the
  checkpoint. Muxing only happens at the end.
- **The matte pass runs first and is cached,** with three refinement iterations. Encoding then reads
  finished mattes, and a second export of the same film skips the work.
- **H.265 is offered only where the device can encode it.**

## PWA

- **The AI model and the WASM binaries are not precached.** They are fetched the first time AI is used,
  then kept in a separate runtime cache. FlikFlak installs at about 2 MB, and the AI adds about 35 MB when
  it is first used.
- **The service worker is off on localhost,** unless the URL has `?sw`, so development never serves a
  stale build.
