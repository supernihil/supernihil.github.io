// Ways to fire the shutter besides the button: keyboard (Space, Enter), Bluetooth remotes and presenter
// clickers (they pair as keyboards and send keys like Enter, PageDown or volume up), and MIDI pedals or keys.
const KEYS = new Set([" ", "Enter", "PageDown", "PageUp", "AudioVolumeUp", "AudioVolumeDown", "MediaPlayPause", "Camera"]);

function typing(e: Event) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === "BUTTON" && (e as KeyboardEvent).key !== "PageDown"));
}

/** listen for shutter keys; returns a function that stops listening */
export function keyTrigger(fire: () => void) {
  const down = (e: KeyboardEvent) => {
    if (!KEYS.has(e.key) || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    // Space/Enter on a focused button press that button instead: only fire when nothing is focused
    if ((e.key === " " || e.key === "Enter") && typing(e)) return;
    e.preventDefault();
    fire();
  };
  addEventListener("keydown", down);
  return () => removeEventListener("keydown", down);
}

/** MIDI: any note-on, or a sustain/foot pedal pressed down, fires. Returns a stop function, or null without MIDI. */
export async function midiTrigger(fire: () => void): Promise<(() => void) | null> {
  const nav: any = navigator;
  if (!nav.requestMIDIAccess) return null;
  let access: any;
  try { access = await nav.requestMIDIAccess({ sysex: false }); } catch { return null; }
  const pedal = new Map<string, boolean>();
  const onMsg = (e: any) => {
    const [st, a, b] = e.data as Uint8Array;
    const type = st & 0xf0;
    if (type === 0x90 && b > 0) fire();
    else if (type === 0xb0 && (a === 64 || a === 66 || a === 67 || a === 4)) {
      const k = `${e.target.id}:${a}`;
      const down = b >= 64;
      if (down && !pedal.get(k)) fire();
      pedal.set(k, down);
    }
  };
  const bind = () => access.inputs.forEach((i: any) => (i.onmidimessage = onMsg));
  bind();
  access.onstatechange = bind;
  return () => { access.inputs.forEach((i: any) => (i.onmidimessage = null)); access.onstatechange = null; };
}
