import { describe, expect, it } from "vitest";
import { blend, fade, flatten, premultiply, type Px } from "../../src/model/blend";

const close = (a: Px, b: Px) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
// reference values worked by hand from the straight-alpha definitions (W3C Compositing and Blending Level 1)
const red50 = premultiply([1, 0, 0, 0.5]); // [0.5, 0, 0, 0.5]
const grey = premultiply([0.5, 0.5, 0.5, 1]);
const blue = premultiply([0, 0, 1, 1]);
const clear: Px = [0, 0, 0, 0];

describe("blend modes (premultiplied)", () => {
  it("normal: 50% red over opaque grey", () => close(blend("normal", red50, grey), [0.75, 0.25, 0.25, 1]));
  it("over equals normal", () => close(blend("over", red50, grey), blend("normal", red50, grey)));
  it("screen: 50% red on grey", () => close(blend("screen", red50, grey), [0.75, 0.5, 0.5, 1]));
  it("multiply: 50% red on grey", () => close(blend("multiply", red50, grey), [0.5, 0.25, 0.25, 1]));
  it("add: 50% red on grey", () => close(blend("add", red50, grey), [1, 0.5, 0.5, 1]));
  it("multiply of opaque colours is the product", () => close(blend("multiply", premultiply([0.8, 0.5, 0.2, 1]), premultiply([0.5, 0.5, 0.5, 1])), [0.4, 0.25, 0.1, 1]));
  it("screen of opaque colours", () => close(blend("screen", premultiply([0.8, 0.5, 0.2, 1]), grey), [0.9, 0.75, 0.6, 1]));
  it("onto transparent, every mode except add returns the source", () => {
    for (const m of ["normal", "over", "screen", "multiply"] as const) close(blend(m, red50, clear), red50);
  });
  it("transparent source leaves the destination", () => {
    for (const m of ["normal", "over", "screen", "multiply", "add"] as const) close(blend(m, clear, blue), blue);
  });
  it("semi-transparent destination: multiply keeps both uncovered parts", () => {
    const d = premultiply([0, 0, 1, 0.5]);
    // straight: Cs=(1,0,0) as=.5, Cd=(0,0,1) ad=.5 → co = cs(1-ad)+cd(1-as)+cs*cd
    close(blend("multiply", red50, d), [0.25, 0, 0.25, 0.75]);
  });
  it("fade scales all channels, keeping colour", () => close(fade(grey, 0.5), [0.25, 0.25, 0.25, 0.5]));
  it("flatten: matte alpha and opacity multiply", () => {
    close(flatten([{ px: blue, mode: "normal", opacity: 1 }, { px: premultiply([1, 0, 0, 1]), mode: "normal", opacity: 0.5, alpha: 0.5 }]), [0.25, 0, 0.75, 1]);
  });
});
