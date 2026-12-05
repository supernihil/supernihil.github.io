// The WebGL2 compositor. It draws a resolved RenderNode[] into a canvas, one layer per pass, ping-ponging
// between two accumulation buffers so every blend mode can read what is below it. All math is in
// premultiplied alpha and matches model/blend.ts exactly.
import type { RenderNode } from "../model/resolve";
import type { Blend } from "../model/types";

const VS = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// one layer: sample the source through the inverse placement, apply matte, despill, light wrap, blend with dst
const LAYER_FS = `#version 300 es
precision highp float;
uniform sampler2D uDst;
uniform sampler2D uSrc;
uniform sampler2D uMatte;
uniform vec2 uOut;        // output size
uniform vec2 uSrcSize;    // source size in its own pixels
uniform vec2 uCentre;
uniform float uScale;
uniform float uRot;       // radians
uniform float uFlip;      // 1 or -1
uniform int uKind;        // 0 texture, 1 solid, 2 gradient
uniform vec4 uColA;       // premultiplied
uniform vec4 uColB;
uniform float uAngle;
uniform float uOpacity;
uniform int uMode;        // 0 normal/over, 1 screen, 2 multiply, 3 add
uniform int uHasMatte;
uniform int uKeyCh;       // despill channel, -1 none
uniform float uDespill;
uniform float uWrap;
uniform float uWrapLod;
uniform vec4 uClip;       // draw only inside x0, y0, x1, y1 (top-left origin)
out vec4 o;

vec4 blendPx(int m, vec4 s, vec4 d) {
  vec3 c;
  float a = s.a + d.a - s.a * d.a;
  if (m == 1) c = s.rgb + d.rgb - s.rgb * d.rgb;
  else if (m == 2) c = s.rgb * (1.0 - d.a) + d.rgb * (1.0 - s.a) + s.rgb * d.rgb;
  else if (m == 3) { c = min(vec3(1.0), s.rgb + d.rgb); a = min(1.0, s.a + d.a); }
  else c = s.rgb + d.rgb * (1.0 - s.a);
  return vec4(c, a);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 duv = frag / uOut;
  vec4 d = texture(uDst, duv);
  vec2 px = vec2(frag.x, uOut.y - frag.y); // top-left origin
  if (px.x < uClip.x || px.y < uClip.y || px.x >= uClip.z || px.y >= uClip.w) { o = d; return; }
  vec4 s;
  vec2 uv = vec2(0.0);
  if (uKind == 1) s = uColA;
  else if (uKind == 2) {
    vec2 dir = vec2(cos(uAngle), sin(uAngle));
    vec2 q = px / uOut - 0.5;
    float k = clamp(dot(q, dir) / (abs(dir.x) * 0.5 + abs(dir.y) * 0.5) * 0.5 + 0.5, 0.0, 1.0);
    s = mix(uColA, uColB, k);
  } else {
    vec2 q = px - uCentre;
    float cr = cos(-uRot), sr = sin(-uRot);
    q = vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y) / uScale;
    q.x *= uFlip;
    uv = q / uSrcSize + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { o = d; return; }
    s = texture(uSrc, uv);
    if (uHasMatte == 1) {
      float a = texture(uMatte, uv).r;
      if (uKeyCh >= 0 && s.a > 0.0) {
        vec3 c = s.rgb / s.a;
        float other = uKeyCh == 0 ? max(c.g, c.b) : uKeyCh == 1 ? max(c.r, c.b) : max(c.r, c.g);
        float v = c[uKeyCh];
        if (v > other) c[uKeyCh] = v - uDespill * (v - other);
        s.rgb = c * s.a;
      }
      if (uWrap > 0.0) {
        // light wrap: the blurred background bleeds into the soft edge of the cut-out
        float near = textureLod(uMatte, uv, uWrapLod).r;
        float edge = clamp((1.0 - near) * 2.0, 0.0, 1.0) * uWrap;
        vec4 bg = textureLod(uDst, duv, uWrapLod);
        vec3 bgc = bg.a > 0.0 ? bg.rgb / bg.a : vec3(0.0);
        s.rgb = mix(s.rgb, bgc * s.a, edge);
      }
      s *= a;
    }
  }
  s *= uOpacity;
  o = blendPx(uMode, s, d);
}`;

// show the accumulation buffer, over a checkerboard where nothing covers it (preview) or black (export)
const PRESENT_FS = `#version 300 es
precision highp float;
uniform sampler2D uAcc;
uniform vec2 uOut;
uniform int uChecker;
out vec4 o;
void main() {
  vec4 c = texture(uAcc, gl_FragCoord.xy / uOut);
  vec3 under = vec3(0.0);
  if (uChecker == 1) {
    vec2 cell = floor(vec2(gl_FragCoord.x, uOut.y - gl_FragCoord.y) / 16.0);
    under = mod(cell.x + cell.y, 2.0) < 1.0 ? vec3(0.83) : vec3(0.95);
  }
  o = vec4(c.rgb + under * (1.0 - c.a), 1.0);
}`;

// straight copy, keeping alpha (PNG export)
const COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D uAcc;
uniform vec2 uOut;
out vec4 o;
void main() { vec4 c = texture(uAcc, gl_FragCoord.xy / uOut); o = c; }`;

const MODE: Record<Blend, number> = { normal: 0, over: 0, screen: 1, multiply: 2, add: 3 };

export function hexToRgba(hex: string, alpha = 1): [number, number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16) || 0;
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : alpha;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
}
const pre = ([r, g, b, a]: number[]) => [r * a, g * a, b * a, a];

/** channel the key colour is strongest in: what despill pulls down */
export function keyChannel(hex: string) {
  const [r, g, b] = hexToRgba(hex);
  const m = Math.max(r, g, b);
  return m === g ? 1 : m === b ? 2 : 0;
}

export type TexSource = TexImageSource | { raw: Uint8Array; w: number; h: number };
/** a loaded picture or matte: a WebGLTexture here, a canvas in the 2D fallback */
export type TexHandle = object;
export interface Prepared {
  tex?: TexHandle; // source picture (premultiplied)
  w?: number;
  h?: number;
  matte?: TexHandle;
  /** if set, the source is already scaled to output pixels (text and shapes): draw at scale 1 */
  rasterised?: boolean;
}

/** what the renderer needs from a compositor: WebGL2 (Compositor) or the 2D fallback (Compositor2D) */
export interface Drawer {
  readonly kind: "webgl" | "2d";
  canvas: OffscreenCanvas | HTMLCanvasElement;
  float: boolean;
  texture(src: TexSource, reuse?: TexHandle): TexHandle;
  matteTexture(alpha: Uint8Array, w: number, h: number, reuse?: TexHandle): TexHandle;
  free(t?: TexHandle): void;
  draw(nodes: RenderNode[], prep: Prepared[], w: number, h: number, mode?: "preview" | "export" | "alpha"): void;
  read(): Uint8Array;
}

export class Compositor implements Drawer {
  readonly kind = "webgl";
  gl: WebGL2RenderingContext;
  private layer: WebGLProgram;
  private present: WebGLProgram;
  private copy: WebGLProgram;
  private acc: { tex: WebGLTexture; fb: WebGLFramebuffer }[] = [];
  private w = 0;
  private h = 0;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private empty: WebGLTexture;
  private emptyMatte: WebGLTexture;
  float: boolean;

  constructor(public canvas: OffscreenCanvas | HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: false, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.float = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
    gl.getExtension("OES_texture_float_linear");
    this.layer = this.program(LAYER_FS);
    this.present = this.program(PRESENT_FS);
    this.copy = this.program(COPY_FS);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    for (const p of [this.layer, this.present, this.copy]) {
      const loc = gl.getAttribLocation(p, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }
    this.empty = this.texture({ raw: new Uint8Array([0, 0, 0, 0]), w: 1, h: 1 });
    this.emptyMatte = this.matteTexture(new Uint8Array([255]), 1, 1);
  }

  private program(fs: string) {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link");
    return p;
  }
  private u(p: WebGLProgram, name: string) {
    let m = this.uniforms.get(p);
    if (!m) this.uniforms.set(p, (m = new Map()));
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  /** upload a picture as a premultiplied RGBA texture with mipmaps */
  texture(src: TexSource, reuse?: TexHandle): WebGLTexture {
    const gl = this.gl;
    const t = (reuse as WebGLTexture) || gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if ("raw" in src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.raw);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  matteTexture(alpha: Uint8Array, w: number, h: number, reuse?: TexHandle): WebGLTexture {
    const gl = this.gl;
    const t = (reuse as WebGLTexture) || gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, alpha);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  free(t?: TexHandle) { if (t) this.gl.deleteTexture(t as WebGLTexture); }

  private resize(w: number, h: number): void {
    if (w === this.w && h === this.h && this.acc.length) return;
    const gl = this.gl;
    for (const a of this.acc) { gl.deleteTexture(a.tex); gl.deleteFramebuffer(a.fb); }
    this.acc = [];
    this.canvas.width = w;
    this.canvas.height = h;
    this.w = w;
    this.h = h;
    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
      gl.texStorage2D(gl.TEXTURE_2D, levels, this.float ? gl.RGBA16F : gl.RGBA8, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        if (this.float) { this.float = false; this.acc = []; this.w = 0; return this.resize(w, h); }
        throw new Error("framebuffer incomplete");
      }
      this.acc.push({ tex, fb });
    }
  }

  /**
   * Draw the nodes. `prep` holds what prepare() loaded for each node (by index).
   * mode "preview" presents over a checkerboard, "export" over black, "alpha" keeps transparency.
   */
  draw(nodes: RenderNode[], prep: Prepared[], w: number, h: number, mode: "preview" | "export" | "alpha" = "preview") {
    const gl = this.gl;
    this.resize(w, h);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    let cur = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.acc[0].fb);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.layer);
    const L = this.layer;
    gl.uniform2f(this.u(L, "uOut"), w, h);
    gl.uniform1i(this.u(L, "uDst"), 0);
    gl.uniform1i(this.u(L, "uSrc"), 1);
    gl.uniform1i(this.u(L, "uMatte"), 2);
    nodes.forEach((n, i) => {
      const p = prep[i] || {};
      const s = n.source;
      const kind = s.kind === "solid" ? 1 : s.kind === "gradient" ? 2 : 0;
      if (kind === 0 && !p.tex) return; // not loaded (missing file): skip the layer rather than fail
      const src = this.acc[cur], dst = this.acc[1 - cur];
      const wrap = n.matte && p.matte ? n.lightWrap : 0;
      if (wrap > 0) { gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.generateMipmap(gl.TEXTURE_2D); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, (p.tex as WebGLTexture) || this.empty);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, (p.matte as WebGLTexture) || this.emptyMatte);
      gl.uniform1i(this.u(L, "uKind"), kind);
      if (s.kind === "solid") gl.uniform4fv(this.u(L, "uColA"), pre(hexToRgba(s.color)));
      if (s.kind === "gradient") {
        gl.uniform4fv(this.u(L, "uColA"), pre(hexToRgba(s.a)));
        gl.uniform4fv(this.u(L, "uColB"), pre(hexToRgba(s.b)));
        gl.uniform1f(this.u(L, "uAngle"), (s.angle * Math.PI) / 180);
      }
      const sw = p.w || 1, sh = p.h || 1;
      gl.uniform2f(this.u(L, "uSrcSize"), sw, sh);
      gl.uniform2f(this.u(L, "uCentre"), n.cx, n.cy);
      // pictures are placed by their natural size; rasterised text is already at output size
      const natural = "w" in s && typeof s.w === "number" && s.kind !== "shape" ? s.w : sw;
      gl.uniform1f(this.u(L, "uScale"), p.rasterised ? 1 : (n.scale * natural) / sw);
      gl.uniform1f(this.u(L, "uRot"), (n.rot * Math.PI) / 180);
      gl.uniform1f(this.u(L, "uFlip"), n.flipX ? -1 : 1);
      gl.uniform1f(this.u(L, "uOpacity"), n.opacity);
      gl.uniform1i(this.u(L, "uMode"), MODE[n.blend] ?? 0);
      gl.uniform1i(this.u(L, "uHasMatte"), n.matte && p.matte ? 1 : 0);
      const chroma = n.matte?.source === "chroma";
      gl.uniform1i(this.u(L, "uKeyCh"), chroma ? keyChannel(n.matte!.params.keyColor) : -1);
      gl.uniform1f(this.u(L, "uDespill"), chroma ? n.matte!.params.despill : 0);
      gl.uniform1f(this.u(L, "uWrap"), wrap);
      const cl = n.clip || [-1e9, -1e9, 1e9, 1e9];
      gl.uniform4f(this.u(L, "uClip"), cl[0], cl[1], cl[2], cl[3]);
      gl.uniform1f(this.u(L, "uWrapLod"), Math.log2(Math.max(1, (2 * Math.max(w, h)) / 1080)) + 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = 1 - cur;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const prog = mode === "alpha" ? this.copy : this.present;
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.acc[cur].tex);
    gl.uniform1i(this.u(prog, "uAcc"), 0);
    gl.uniform2f(this.u(prog, "uOut"), w, h);
    if (prog === this.present) gl.uniform1i(this.u(prog, "uChecker"), mode === "preview" ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** read the canvas back as RGBA, top row first */
  read(): Uint8Array {
    const gl = this.gl;
    const out = new Uint8Array(this.w * this.h * 4);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    const row = this.w * 4, tmp = new Uint8Array(row);
    for (let y = 0; y < this.h >> 1; y++) {
      const a = y * row, b = (this.h - 1 - y) * row;
      tmp.set(out.subarray(a, a + row)); out.copyWithin(a, b, b + row); out.set(tmp, b);
    }
    return out;
  }
}
