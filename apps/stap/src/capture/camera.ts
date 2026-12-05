// The camera. One getUserMedia call carries video and (when the sound shutter or recording needs it) audio:
// iOS only lets one capture session have the microphone, so it must come with the camera.
export interface CamOptions { deviceId?: string; facing?: "user" | "environment"; audio: boolean; width?: number; height?: number }

export class Camera {
  stream: MediaStream | null = null;
  video: HTMLVideoElement;
  settings: MediaTrackSettings = {};
  constructor() {
    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute("playsinline", "");
  }

  async start(o: CamOptions) {
    this.stop();
    const video: MediaTrackConstraints = {
      width: { ideal: o.width || 1920 }, height: { ideal: o.height || 1080 }, frameRate: { ideal: 30 },
      ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : { facingMode: { ideal: o.facing || "environment" } }),
    };
    // raw sound for the detector: no echo cancelling, noise suppression or auto gain
    const audio: MediaTrackConstraints | false = o.audio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } : false;
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio });
    const track = this.stream.getVideoTracks()[0];
    this.settings = track.getSettings();
    // a fixed look between frames: ask for manual exposure/white balance/focus where the camera allows it
    this.video.srcObject = this.stream;
    if (!this.video.isConnected) this.park();
    await this.video.play().catch(() => {});
    if (!this.video.videoWidth) await new Promise((r) => this.video.addEventListener("loadedmetadata", r, { once: true }));
    return this.stream;
  }

  /**
   * Keep the video in the page. Phone browsers stop decoding a <video> that is not in the document (or is
   * hidden), and then every grab returns the same old picture. The viewer moves it under its canvas; anywhere
   * else it waits as a 2 px dot in a corner.
   */
  park() {
    const v = this.video;
    v.className = "camera-parked";
    v.setAttribute("aria-hidden", "true");
    document.body.append(v);
    v.play().catch(() => {});
  }

  get hasAudio() { return !!this.stream?.getAudioTracks().length; }
  get size() { return { w: this.video.videoWidth, h: this.video.videoHeight }; }

  /** the picture right now. Fast: no encode here, the storage worker does that. */
  grab(): Promise<ImageBitmap> { return createImageBitmap(this.video); }

  /** lock exposure, white balance and focus to their current values (Chrome on Android, some webcams) */
  async lock(on: boolean): Promise<boolean> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track || !track.getCapabilities) return false;
    const caps: any = track.getCapabilities();
    const adv: any = {};
    const mode = on ? "manual" : "continuous";
    if (caps.exposureMode?.includes(mode)) adv.exposureMode = mode;
    if (caps.whiteBalanceMode?.includes(mode)) adv.whiteBalanceMode = mode;
    if (caps.focusMode?.includes(mode)) adv.focusMode = mode;
    if (!Object.keys(adv).length) return false;
    try { await track.applyConstraints({ advanced: [adv] }); return true; } catch { return false; }
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.video.remove();
  }
}

export async function cameras(): Promise<MediaDeviceInfo[]> {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); }
  catch { return []; }
}
