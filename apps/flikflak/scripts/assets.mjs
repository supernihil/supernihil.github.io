// Puts the matting models in public/models before a build (not in git: they are large).
// The ONNX Runtime WASM binary is bundled by Vite into assets/.
//   public/models/  MODNet matting models (Apache-2.0), downloaded once and checked by size
// They are not precached by the service worker: they are fetched the first time ML matting is used,
// then kept by the runtime cache.
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
const pub = new URL("../public/", import.meta.url).pathname;
mkdirSync(pub + "models", { recursive: true });
const MODELS = [
  // half precision: the same result as full precision at half the size. (The 8-bit versions lose most of
  // the figure, so they are not used.)
  { name: "modnet-fp16.onnx", url: "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model_fp16.onnx", size: 12984781 },
];
for (const m of MODELS) {
  const p = pub + "models/" + m.name;
  if (existsSync(p) && statSync(p).size === m.size) continue;
  const r = await fetch(m.url);
  if (!r.ok) throw new Error(`${m.url}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length !== m.size) throw new Error(`${m.name}: got ${b.length} bytes, expected ${m.size}`);
  writeFileSync(p, b);
  console.log(`downloaded ${m.name}`);
}
// models no longer used
for (const f of readdirSync(pub + "models")) if (!MODELS.some((m) => m.name === f)) unlinkSync(pub + "models/" + f);
console.log("assets ok");
