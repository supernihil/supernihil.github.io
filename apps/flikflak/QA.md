# Manual QA

Run these on a real phone, a tablet and a laptop before a release, in both Danish and English and in both
light and dark mode. The automated tests (`npm test`, `npm run e2e`) cover the maths and the pipeline;
these lists cover what only a person can judge.

## 1. Shell, PWA, storage, journal
- [ ] First visit online, then airplane mode and reload: the app opens with your films.
- [ ] Install: Chrome/Android shows the install button and installs. iOS Safari shows the "Add to Home
      Screen" hint once, and the installed app opens full screen.
- [ ] Make a film, shoot a few frames, then close the tab mid-way and reopen. Everything is there, and
      undo still works.
- [ ] Undo and redo across a reload.
- [ ] Settings → clean up (vacuum): the space used goes down and every film still plays.
- [ ] Save the project as a file, delete the film, then open the file again. It is identical, including
      sound and cut-out.

## 2. Capture, onion skin, guides, proxies
- [ ] Front and back camera; switch camera; saved frames look like the live picture.
- [ ] Onion skin shows the chosen number of earlier frames (0–10); its opacity slider works.
- [ ] The guides (thirds, safe area, centre) do not appear in exports.
- [ ] Shutter with Space, Enter, a Bluetooth remote (volume or page key) and a MIDI pedal, if you have one.
- [ ] Shoot 50 frames quickly: none are missing and the order is right. The latency readout stays low.
- [ ] Lock exposure and focus, where the device supports it.
- [ ] Clean plate ×3, then the median plate appears.

## 3. Timeline, resolver, blend modes, text
- [ ] Tap a frame to jump to it. Hold ×2 and ×3 frames show wider. Move, duplicate and delete frames.
- [ ] Text, speech, thought and shout bubbles; star and heart shapes. Drag them, resize and rotate with
      the corner handle and with two fingers.
- [ ] Each blend mode looks the same in the preview and in the exported MP4.
- [ ] Drag and trim layer bars on the timeline; undo each step.
- [ ] Danish letters (æøå) render in all four fonts.

## 4. Chroma key, plate diff, refinement, matte cache
- [ ] Green-screen set: Auto picks Green and says why. The edges are clean and there is no green fringe
      (despill).
- [ ] Use the colour picker on the screen; adjust tolerance and softness.
- [ ] Ordinary set with a clean plate: Auto picks Plate. Shadows of the puppet are handled acceptably.
- [ ] Erode, feather, light wrap and "Follow the edges" each change the result visibly.
- [ ] Scrubbing the timeline a second time is instant, because the mattes are cached.

## 5. ML matting, auto-selection, worker pool
- [ ] A person in front of an ordinary room: Auto picks AI. "Get AI now" shows download progress, then
      "Running on WebGPU" or "Running on WASM".
- [ ] Fast versus Best: Best has finer hair edges.
- [ ] The UI stays smooth while mattes are computed.
- [ ] The AI works offline after the first download.

## 6. Audio clips, mixer, effects
- [ ] Record a voice clip; play it back.
- [ ] Robot, Alien and Echo each sound right.
- [ ] Import an mp3 and an m4a, and a folder of sounds (desktop Chrome).
- [ ] Every sound effect plays when tapped and lands at the playhead.
- [ ] Volume, fade in/out, trim, and overlapping clips mix properly in playback and in the MP4.

## 7. Audio-triggered shutter
- [ ] Learn a clap (3 takes). Armed: clapping shoots. Talking, knocking and music do not.
- [ ] Learn a whistle (tone mode): your whistle shoots, a different note does not.
- [ ] The shutter's own click never triggers a second shot.
- [ ] Two claps in quick succession give one frame (refractory time).

## 7b. Voice
- [ ] Tap the microphone: the label says "Listening" (on-device) or "Listening · net".
- [ ] Say BILLEDE / FRAME: a picture is taken within about a second, and the heard word shows briefly.
- [ ] FORTRYD/UNDO, SLET/DELETE, AFSPIL/PLAY and STOP do what they say.
- [ ] Talking normally, with no command words, takes no pictures.
- [ ] It keeps listening for several minutes. Turning the microphone off stops it.

## 8. Export pipeline
- [ ] MP4 at 1080p, 720p and 480p plays on the phone, on a Mac/PC and in a messaging app.
- [ ] H.265 is offered only where it works.
- [ ] Cancel mid-way, then "Continue from N" finishes, and the film has no jump or glitch at frame N.
- [ ] Close the tab during an export, reopen, and the export can continue.
- [ ] The GIF loops. The PNG zip has one picture per frame. The flipbook PDF prints on A4 and the
      cut-lines line up.
- [ ] Share opens the share sheet on phones and downloads on desktop.

## 9. Polish
- [ ] Keyboard: `?` shows the map; 1–6 switch modes; arrows step frames; Ctrl/Cmd-Z undo.
- [ ] Screen reader (VoiceOver or TalkBack): every button has a name; the timeline frames are announced.
- [ ] Reduced motion: no animations.
- [ ] Before allowing the camera, the picture area shows the "Allow the camera" card, not a white frame.
      If you refuse, the card explains how to allow it, and "Try again" works afterwards.
- [ ] Old links: /tools/stap/ opens FlikFlak. An installed Ståp moves to FlikFlak, and films made
      before the rename are still there.
- [ ] Empty states: no films, a film with no frames, no camera permission, no microphone permission.
- [ ] No button label wraps to two lines and nothing covers anything else, at 360 px wide, in
      landscape phone, on tablets and on desktop.
