// Illustrations for the home screen: a tabletop clay-animation studio. Plasticine figures with a soft sheen and
// thumbprints, a miniature set under a studio lamp, a phone on a little tripod. Inline SVG: nothing is fetched,
// it works offline and stays sharp. Colours are fixed (they look the same on a light or a dark page).
import { useId, type ReactNode } from "react";

const C = {
  night: "#262a31", wall: "#d8b26a", wallLine: "#b48d45", wood: "#a86f3e", woodDark: "#7f5129", woodLine: "#6b4220",
  cream: "#f3e7d0", ink: "#23262b", clay: "#c4572f", sage: "#6f8f6a", mustard: "#e0a43a", skin: "#e3a27c",
  slate: "#4c6a8c", sky: "#1f3552", moon: "#f6e8b8", boot: "#4a3a30", steel: "#9aa3ad", sand: "#cfa77c",
};
const ALL = [C.clay, C.sage, C.skin, C.mustard, C.slate, C.sand];

/** a lighter or darker shade of a colour */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** per-picture ids (several pictures share the page), and the clay sheen gradients of the colours used */
function useArt(colors: string[]) {
  const k = useId().replace(/[^a-zA-Z0-9]/g, "");
  const g = (c: string) => `url(#${k}${c.slice(1)})`;
  const defs = (
    <defs>
      {colors.map((c) => (
        <radialGradient key={c} id={`${k}${c.slice(1)}`} cx=".35" cy=".3" r=".85">
          <stop offset="0" stopColor={shade(c, 0.28)} />
          <stop offset=".55" stopColor={c} />
          <stop offset="1" stopColor={shade(c, -0.22)} />
        </radialGradient>
      ))}
      <radialGradient id={`${k}lamp`} cx=".3" cy=".1" r=".9">
        <stop offset="0" stopColor="#ffe2b0" stopOpacity=".55" />
        <stop offset=".6" stopColor="#ffe2b0" stopOpacity=".08" />
        <stop offset="1" stopColor="#ffe2b0" stopOpacity="0" />
      </radialGradient>
      <filter id={`${k}sh`} x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="2" floodColor="#000" floodOpacity=".35" />
      </filter>
    </defs>
  );
  return { g, defs, lamp: `url(#${k}lamp)`, sh: `url(#${k}sh)` };
}
type Art = ReturnType<typeof useArt>;

/** thumbprints: the little marks fingers leave in plasticine */
const Prints = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} stroke="#fff" strokeOpacity=".16" strokeWidth="1.6" fill="none" strokeLinecap="round">
    <path d="M-6 0 q6 -5 12 0" /><path d="M-8 4 q8 -6 16 0" /><path d="M-5 8 q5 -3 10 0" />
  </g>
);

/** the tinkerer: a clay figure in a bobble hat and a scarf, with a spanner */
function Tinker({ a, x, y, s = 1, ghost = 0 }: { a: Art; x: number; y: number; s?: number; ghost?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} opacity={ghost || 1}>
      <g filter={ghost ? undefined : a.sh}>
        <ellipse cx="-14" cy="-4" rx="14" ry="6" fill={C.boot} />
        <ellipse cx="14" cy="-4" rx="14" ry="6" fill={C.boot} />
        <path d="M-12 -68 C-30 -64 -44 -58 -54 -46 L-45 -41 C-37 -51 -24 -58 -8 -62 Z" fill={a.g(C.clay)} />
        <path d="M-28 -50 C-40 -44 -44 -34 -40 -26" stroke={a.g(C.sage)} strokeWidth="11" strokeLinecap="round" fill="none" />
        <path d="M-30 -10 C-34 -50 -22 -72 0 -72 C22 -72 34 -50 30 -10 C28 1 -28 1 -30 -10 Z" fill={a.g(C.sage)} />
        <path d="M-27 -12 L27 -12" stroke={shade(C.sage, -0.25)} strokeWidth="2" strokeDasharray="3 3" />
        <path d="M26 -52 C36 -58 40 -64 44 -72" stroke={a.g(C.sage)} strokeWidth="11" strokeLinecap="round" fill="none" />
        <path d="M44 -74 l3 -18 m-7 -2 q7 -6 14 0 l-3 4 h-8 z" stroke={C.steel} strokeWidth="4" strokeLinecap="round" fill={C.steel} />
        <circle cx="45" cy="-75" r="6" fill={a.g(C.skin)} />
        <ellipse cx="0" cy="-70" rx="21" ry="7" fill={a.g(C.clay)} />
        <ellipse cx="2" cy="-96" rx="26" ry="24" fill={a.g(C.skin)} />
        <ellipse cx="11" cy="-89" rx="9" ry="7" fill={shade(C.skin, -0.12)} />
        <circle cx="-5" cy="-97" r="3.4" fill={C.ink} /><circle cx="15" cy="-97" r="3.4" fill={C.ink} />
        <circle cx="-4" cy="-98" r="1" fill="#fff" /><circle cx="16" cy="-98" r="1" fill="#fff" />
        <path d="M-11 -99 Q-5 -106 1 -99 Z" fill={shade(C.skin, -0.2)} /><path d="M9 -99 Q15 -106 21 -99 Z" fill={shade(C.skin, -0.2)} />
        <path d="M-4 -80 Q8 -74 19 -82" stroke={shade(C.skin, -0.55)} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M-24 -112 C-25 -138 29 -138 28 -112 Z" fill={a.g(C.mustard)} />
        <path d="M-26 -116 L30 -116 L29 -108 L-25 -108 Z" fill={shade(C.mustard, -0.2)} />
        <circle cx="4" cy="-137" r="7" fill={a.g(C.clay)} />
      </g>
      {!ghost && <><Prints x={-10} y={-40} /><Prints x={-14} y={-88} s={0.6} /></>}
    </g>
  );
}

/** a clay snail, the tinkerer's sidekick */
function Snail({ a, x, y, s = 1 }: { a: Art; x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} filter={a.sh}>
      <path d="M-28 0 C-28 -9 12 -11 26 -7 C33 -5 33 2 26 2 Z" fill={a.g(C.sand)} />
      <path d="M22 -6 L25 -22 M28 -6 L33 -19" stroke={C.sand} strokeWidth="3" strokeLinecap="round" />
      <circle cx="25" cy="-23" r="3" fill={C.ink} /><circle cx="33" cy="-20" r="3" fill={C.ink} />
      <circle cx="-4" cy="-16" r="15" fill={a.g(C.slate)} />
      <path d="M-4 -16 m0 -2 a2 2 0 1 1 -2 2 a5 5 0 1 1 5 5 a9 9 0 1 1 -9 -9" stroke={shade(C.slate, -0.35)} strokeWidth="2" fill="none" strokeLinecap="round" />
    </g>
  );
}

/** a phone on a little tripod, filming */
function PhoneRig({ x, y, s = 1, sh }: { x: number; y: number; s?: number; sh: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} filter={sh}>
      <path d="M0 0 L-16 46 M0 0 L16 46 M0 0 L0 48" stroke={C.ink} strokeWidth="4" strokeLinecap="round" />
      <rect x="-26" y="-34" width="52" height="34" rx="6" fill={C.ink} />
      <rect x="-22" y="-30" width="44" height="26" rx="3" fill="#3a4049" />
      <circle cx="-12" cy="-22" r="5" fill="#11141a" stroke="#5b6470" strokeWidth="2" />
      <circle cx="14" cy="-24" r="3" fill="#e24a3b" />
    </g>
  );
}

/** the tabletop set: a wallpapered flat with a window, a shelf, a wooden floor and a lamp's light */
function Set({ a, w, h, floor }: { a: Art; w: number; h: number; floor: number }) {
  return (
    <g>
      <rect width={w} height={h} rx="14" fill={C.night} />
      <path d={`M${w * 0.1} ${h * 0.12} L${w * 0.92} ${h * 0.1} L${w * 0.93} ${floor + 4} L${w * 0.09} ${floor + 6} Z`} fill={C.wall} />
      {Array.from({ length: 14 }, (_, i) => w * 0.13 + i * w * 0.056).map((x) => <path key={x} d={`M${x} ${h * 0.12} V${floor + 4}`} stroke={C.wallLine} strokeOpacity=".35" strokeWidth="2" />)}
      <rect x={w * 0.64} y={h * 0.2} width={w * 0.17} height={h * 0.21} rx="5" fill={C.sky} stroke={C.cream} strokeWidth="4" />
      <path d={`M${w * 0.725} ${h * 0.2} V${h * 0.41} M${w * 0.64} ${h * 0.305} H${w * 0.81}`} stroke={C.cream} strokeWidth="3" />
      <circle cx={w * 0.77} cy={h * 0.26} r={h * 0.028} fill={C.moon} />
      <rect x={w * 0.17} y={h * 0.33} width={w * 0.24} height="5" rx="2" fill={C.woodDark} />
      <rect x={w * 0.19} y={h * 0.33 - 14} width="10" height="14" rx="3" fill={a.g(C.clay)} />
      <rect x={w * 0.19 + 14} y={h * 0.33 - 10} width="12" height="10" rx="3" fill={a.g(C.sage)} />
      <circle cx={w * 0.19 + 36} cy={h * 0.33 - 6} r="6" fill={a.g(C.mustard)} />
      <path d={`M0 ${floor + 6} L${w} ${floor} V${h - 14} Q${w} ${h} ${w - 14} ${h} H14 Q0 ${h} 0 ${h - 14} Z`} fill={C.wood} />
      {[0.35, 0.6, 0.82].map((k) => <path key={k} d={`M0 ${floor + 6 + (h - floor) * k} Q${w / 2} ${floor + (h - floor) * k - 4} ${w} ${floor + (h - floor) * k}`} stroke={C.woodLine} strokeOpacity=".35" strokeWidth="2" fill="none" />)}
      <rect width={w} height={h} rx="14" fill={a.lamp} />
    </g>
  );
}

/** the big picture at the top: the studio, the tinkerer mid-move with onion-skin ghosts, a phone filming */
export function HeroArt() {
  const a = useArt(ALL);
  return (
    <svg className="art hero-art" viewBox="0 0 400 290" role="img" aria-hidden="true">
      {a.defs}
      <Set a={a} w={400} h={290} floor={196} />
      <path d="M0 24 L46 12" stroke="#15171b" strokeWidth="5" />
      <path d="M40 4 L76 14 L66 34 L34 24 Z" fill="#15171b" />
      <Tinker a={a} x={138} y={250} ghost={0.18} />
      <Tinker a={a} x={166} y={250} ghost={0.34} />
      <g className="hero-blob"><Tinker a={a} x={196} y={250} /></g>
      <Snail a={a} x={290} y={252} />
      <g transform="translate(40 252) rotate(-8)" filter={a.sh}>
        <rect x="0" y="0" width="50" height="30" rx="3" fill={C.ink} />
        <path d="M0 -10 L50 -16 L50 -6 L0 0 Z" fill={C.cream} />
        {[6, 18, 30, 42].map((x) => <path key={x} d={`M${x} ${-10 - x * 0.12} l6 -1 l-4 10 l-6 1 z`} fill={C.ink} />)}
        <path d="M8 12 H40 M8 20 H30" stroke={C.cream} strokeOpacity=".5" strokeWidth="2" />
      </g>
      <PhoneRig x={356} y={236} s={0.9} sh={a.sh} />
    </svg>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return <svg className="art step-art" viewBox="0 0 160 120" aria-hidden="true">{children}</svg>;
}

/** 1: build the set */
function Step1() {
  const a = useArt(ALL);
  return (
    <Frame>
      {a.defs}
      <Set a={a} w={160} h={120} floor={80} />
      <Tinker a={a} x={62} y={108} s={0.5} />
      <g transform="translate(112 106)" filter={a.sh}>
        <path d="M0 0 V-26" stroke={C.woodDark} strokeWidth="4" />
        <circle cx="0" cy="-34" r="13" fill={a.g(C.sage)} />
      </g>
    </Frame>
  );
}

/** 2: move it a little, take a picture */
function Step2() {
  const a = useArt(ALL);
  return (
    <Frame>
      {a.defs}
      <Set a={a} w={160} h={120} floor={80} />
      <Tinker a={a} x={46} y={108} s={0.5} ghost={0.25} />
      <Tinker a={a} x={72} y={108} s={0.5} />
      <g transform="translate(128 46)">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((r) => <path key={r} d="M0 -12 V-20" transform={`rotate(${r})`} stroke="#fff3c4" strokeWidth="3" strokeLinecap="round" />)}
        <circle r="8" fill="#fff3c4" />
      </g>
    </Frame>
  );
}

/** 3: cut between cameras and watch the film */
function Step3() {
  return (
    <Frame>
      <rect width="160" height="120" rx="14" fill={C.night} />
      {[0, 1].map((row) => (
        <g key={row} transform={`translate(10 ${18 + row * 38})`}>
          {[0, 1, 2, 3, 4].map((i) => {
            const on = row === 0 ? i < 2 || i > 3 : i >= 2 && i <= 3;
            return <rect key={i} x={i * 28} y="0" width="24" height="30" rx="4" fill={row ? C.slate : C.clay} opacity={on ? 1 : 0.3} />;
          })}
        </g>
      ))}
      <path d="M66 14 V100" stroke={C.mustard} strokeWidth="3" />
      <g transform="translate(118 100)">
        <circle r="15" fill={C.cream} />
        <path d="M-4 -7 L8 0 L-4 7 Z" fill={C.ink} />
      </g>
    </Frame>
  );
}

export function StepArt({ n }: { n: 1 | 2 | 3 }) {
  return n === 1 ? <Step1 /> : n === 2 ? <Step2 /> : <Step3 />;
}

function IdeaFrame({ children }: { children: ReactNode }) {
  return <svg className="art idea-art" viewBox="0 0 160 122" aria-hidden="true">{children}</svg>;
}

/** clay figures, with a modelling tool */
function ClayIdea() {
  const a = useArt(ALL);
  return (
    <IdeaFrame>
      {a.defs}
      <rect width="160" height="122" rx="14" fill={C.wood} />
      <path d="M0 40 H160 M0 84 H160" stroke={C.woodLine} strokeOpacity=".3" strokeWidth="2" />
      <Tinker a={a} x={62} y={112} s={0.62} />
      <Snail a={a} x={124} y={110} s={0.7} />
      <path d="M100 22 L140 58" stroke={C.cream} strokeWidth="6" strokeLinecap="round" filter={a.sh} />
      <circle cx="26" cy="102" r="10" fill={a.g(C.mustard)} filter={a.sh} />
    </IdeaFrame>
  );
}

/** building bricks: a little brick rocket under the stars */
function BrickIdea() {
  const a = useArt([C.clay, C.slate, C.mustard, C.sage]);
  const brick = (x: number, y: number, w: number, c: string) => (
    <g key={`${x}-${y}`} filter={a.sh}>
      <rect x={x} y={y} width={w} height="16" rx="2" fill={a.g(c)} />
      {Array.from({ length: Math.round(w / 14) }, (_, i) => <rect key={i} x={x + 3 + i * 14} y={y - 4} width="9" height="5" rx="1.5" fill={shade(c, 0.12)} />)}
    </g>
  );
  return (
    <IdeaFrame>
      {a.defs}
      <rect width="160" height="122" rx="14" fill={C.night} />
      {[[20, 30], [130, 22], [140, 70], [30, 80], [90, 14]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.8" fill={C.moon} />)}
      {brick(62, 100, 42, C.slate)}
      {brick(62, 84, 42, C.clay)}
      {brick(62, 68, 42, C.clay)}
      {brick(66, 52, 34, C.mustard)}
      <path d="M68 52 L83 26 L98 52 Z" fill={a.g(C.mustard)} filter={a.sh} />
      <path d="M62 116 L50 118 L62 92 Z M104 116 L116 118 L104 92 Z" fill={a.g(C.sage)} />
    </IdeaFrame>
  );
}

/** paper and cardboard: layered cut-out hills and a paper bird */
function PaperIdea() {
  const a = useArt([C.cream]);
  return (
    <IdeaFrame>
      {a.defs}
      <rect width="160" height="122" rx="14" fill="#9fb7c9" />
      <circle cx="122" cy="32" r="14" fill={C.moon} filter={a.sh} />
      <path d="M0 80 Q40 50 80 72 T160 64 V122 H0 Z" fill={C.sage} filter={a.sh} />
      <path d="M0 96 Q50 74 100 92 T160 88 V122 H0 Z" fill={shade(C.sage, -0.25)} filter={a.sh} />
      <path d="M40 40 L62 48 L84 34 L66 54 Z" fill={C.cream} filter={a.sh} />
      <path d="M62 48 L66 54" stroke={C.wallLine} strokeWidth="1.5" />
    </IdeaFrame>
  );
}

/** things on the desk: a toy car, a little robot and a pencil */
function ToysIdea() {
  const a = useArt([C.clay, C.steel, C.slate, C.mustard]);
  return (
    <IdeaFrame>
      {a.defs}
      <rect width="160" height="122" rx="14" fill={C.cream} />
      <path d="M0 92 H160" stroke={C.wallLine} strokeOpacity=".4" strokeWidth="2" />
      <g filter={a.sh}>
        <path d="M14 92 V80 L28 68 H56 L70 80 V92 Z" fill={a.g(C.clay)} />
        <path d="M32 72 H52 L60 80 H28 Z" fill="#cfe0ee" />
        <circle cx="28" cy="94" r="8" fill={C.ink} /><circle cx="58" cy="94" r="8" fill={C.ink} />
      </g>
      <g filter={a.sh}>
        <rect x="94" y="56" width="34" height="36" rx="6" fill={a.g(C.steel)} />
        <rect x="100" y="34" width="22" height="20" rx="5" fill={a.g(C.steel)} />
        <circle cx="106" cy="44" r="3" fill={C.ink} /><circle cx="116" cy="44" r="3" fill={C.ink} />
        <path d="M111 34 V24" stroke={C.ink} strokeWidth="2" /><circle cx="111" cy="22" r="3" fill={C.clay} />
        <rect x="102" y="64" width="18" height="8" rx="2" fill={C.slate} />
      </g>
      <path d="M20 112 L140 104" stroke={C.mustard} strokeWidth="7" strokeLinecap="round" filter={a.sh} />
    </IdeaFrame>
  );
}

export type Idea = "lego" | "clay" | "paper" | "toys";
export function IdeaArt({ idea }: { idea: Idea }) {
  return idea === "lego" ? <BrickIdea /> : idea === "clay" ? <ClayIdea /> : idea === "paper" ? <PaperIdea /> : <ToysIdea />;
}

/** the logo */
const OLD = {
  card: "#c99a62", cardDark: "#a97b45", cardLine: "#8d6332",
  paper: "#fff6e4", ink: "#1f2940", tomato: "#e5533a", tomatoDark: "#b93a24",
  cobalt: "#2a55d6", sun: "#ffc23a", mint: "#4cc9a4", mintDark: "#2f9c7c", pink: "#f59bb0", sky: "#bcd3ff",
};
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs><filter id="mark-cut" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="0" dy="2.5" stdDeviation="0.6" floodColor="#3b2a14" floodOpacity="0.28" /></filter></defs>
      <g filter="url(#mark-cut)">
        <rect x="3" y="9" width="34" height="25" rx="7" fill={OLD.cobalt} />
        <rect x="9" y="5" width="10" height="6" rx="2" fill={OLD.cobalt} />
      </g>
      <circle cx="20" cy="21.5" r="8.5" fill={OLD.paper} />
      <circle cx="20" cy="21.5" r="5.5" fill={OLD.tomato} />
      <circle cx="18" cy="19.5" r="1.8" fill="#fff" />
      <circle cx="31.5" cy="14" r="1.8" fill={OLD.sun} />
    </svg>
  );
}
