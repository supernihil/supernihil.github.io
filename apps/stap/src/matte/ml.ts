// Machine-learning matting with MODNet through ONNX Runtime Web: WebGPU when the device has it,
// threaded WASM SIMD otherwise. One half-precision model (13 MB, fetched on first use with progress), run at
// two sizes: "fast" (256 px input) and "best" (512 px input, WebGPU when there is one).
import type { Img } from "./core";

type Ort = typeof import("onnxruntime-web");
let ortP: Promise<Ort> | null = null;
const sessions = new Map<string, Promise<any>>();
export let backend: "webgpu" | "wasm" | null = null;

const BASE = new URL("../", (self as any).location?.href || "http://localhost/").href; // app root
function base() {
  // workers live in assets/, the app root (where models/ is) is one level up
  const href = (self as any).location?.href || "";
  const i = href.indexOf("/assets/");
  return i >= 0 ? href.slice(0, i + 1) : BASE;
}

async function ort(): Promise<Ort> {
  return (ortP ??= import("onnxruntime-web/webgpu").then((m: any) => {
    const o: Ort = m.default || m;
    o.env.wasm.numThreads = (self as any).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
    o.env.logLevel = "error";
    return o;
  }));
}

const MODEL = { fast: { file: "modnet-fp16.onnx", input: 256 }, best: { file: "modnet-fp16.onnx", input: 512 } } as const;

/** download with progress; the browser cache (and the service worker's runtime cache) keeps it afterwards */
async function fetchModel(url: string, onProgress?: (p: number) => void): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`model download failed (${r.status})`);
  const total = +(r.headers.get("content-length") || 0);
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress?.(got / total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  onProgress?.(1);
  return out;
}

export function session(model: "fast" | "best", onProgress?: (p: number) => void) {
  let s = sessions.get(model);
  if (!s) {
    s = (async () => {
      const o = await ort();
      const bytes = await fetchModel(base() + "models/" + MODEL[model].file, onProgress);
      const gpu = !!(navigator as any).gpu && (await (navigator as any).gpu.requestAdapter().catch(() => null));
      // at 256 px WASM is quick enough, and a second (GPU) session would cost memory for little
      if (gpu && model === "best") {
        try { const x = await o.InferenceSession.create(bytes, { executionProviders: ["webgpu"] }); backend = "webgpu"; return x; } catch {}
      }
      backend = "wasm";
      return o.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    })();
    sessions.set(model, s);
    s.catch(() => sessions.delete(model));
  }
  return s;
}

/** alpha for a picture, at the picture's size */
export async function mlAlpha(img: Img, model: "fast" | "best", onProgress?: (p: number) => void): Promise<Float32Array> {
  const o = await ort();
  const sess = await session(model, onProgress);
  // input: long side = model size, both sides multiples of 32, values in −1..1
  const L = MODEL[model].input;
  const k = L / Math.max(img.w, img.h);
  const iw = Math.max(32, Math.round((img.w * k) / 32) * 32), ih = Math.max(32, Math.round((img.h * k) / 32) * 32);
  const x = new Float32Array(3 * iw * ih);
  const plane = iw * ih;
  for (let y = 0; y < ih; y++) {
    const sy = Math.min(img.h - 1, Math.floor(((y + 0.5) * img.h) / ih));
    for (let xx = 0; xx < iw; xx++) {
      const sx = Math.min(img.w - 1, Math.floor(((xx + 0.5) * img.w) / iw));
      const j = (sy * img.w + sx) * 4, i = y * iw + xx;
      x[i] = img.data[j] / 127.5 - 1;
      x[plane + i] = img.data[j + 1] / 127.5 - 1;
      x[2 * plane + i] = img.data[j + 2] / 127.5 - 1;
    }
  }
  const out = await sess.run({ input: new o.Tensor("float32", x, [1, 3, ih, iw]) });
  const a = out.output.data as Float32Array;
  // bilinear back up to the picture size
  const res = new Float32Array(img.w * img.h);
  for (let y = 0; y < img.h; y++) {
    const fy = Math.max(0, Math.min(ih - 1, ((y + 0.5) * ih) / img.h - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(ih - 1, y0 + 1), ty = fy - y0;
    for (let xx = 0; xx < img.w; xx++) {
      const fx = Math.max(0, Math.min(iw - 1, ((xx + 0.5) * iw) / img.w - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(iw - 1, x0 + 1), tx = fx - x0;
      const v = (a[y0 * iw + x0] * (1 - tx) + a[y0 * iw + x1] * tx) * (1 - ty) + (a[y1 * iw + x0] * (1 - tx) + a[y1 * iw + x1] * tx) * ty;
      res[y * img.w + xx] = v;
    }
  }
  return res;
}
