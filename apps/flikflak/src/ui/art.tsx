// Hand-cut paper and cardboard illustrations for the home screen. Inline SVG: nothing is fetched, they work
// offline, and they stay sharp at any size. Each shape sits on a little paper shadow so it reads as a cut-out.
// Colours are fixed paper colours (they look the same on a light or a dark page).

const C = {
  card: "#c99a62", cardDark: "#a97b45", cardLine: "#8d6332",
  paper: "#fff6e4", ink: "#1f2940", tomato: "#e5533a", tomatoDark: "#b93a24",
  cobalt: "#2a55d6", sun: "#ffc23a", mint: "#4cc9a4", mintDark: "#2f9c7c", pink: "#f59bb0", sky: "#bcd3ff",
};
const shadow = { filter: "url(#cut)" } as const;

/** the soft paper shadow every illustration uses */
function Defs() {
  return (
    <defs>
      <filter id="cut" x="-10%" y="-10%" width="130%" height="130%">
        <feDropShadow dx="0" dy="2.5" stdDeviation="0.6" floodColor="#3b2a14" floodOpacity="0.28" />
      </filter>
    </defs>
  );
}

/** googly eyes, looking a little to the right */
function Eyes({ x, y, r = 7, gap = 16 }: { x: number; y: number; r?: number; gap?: number }) {
  return (
    <g>
      {[x - gap / 2, x + gap / 2].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy={y} r={r} fill="#fff" stroke={C.ink} strokeWidth="2" />
          <circle cx={cx + r * 0.35} cy={y + r * 0.1} r={r * 0.45} fill={C.ink} />
        </g>
      ))}
    </g>
  );
}

/** a clay creature: a soft blob with feet */
function Blob({ x, y, s = 1, color = C.tomato, dark = C.tomatoDark, eyes = true, opacity = 1, className }: { x: number; y: number; s?: number; color?: string; dark?: string; eyes?: boolean; opacity?: number; className?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} opacity={opacity} className={className}>
      <g style={opacity === 1 ? shadow : undefined}>
        <ellipse cx="-12" cy="0" rx="9" ry="5" fill={dark} />
        <ellipse cx="12" cy="0" rx="9" ry="5" fill={dark} />
        <path d="M-30 -8 C-34 -40 -18 -62 2 -62 C24 -62 36 -40 31 -10 C29 2 -28 4 -30 -8 Z" fill={color} />
        <path d="M-18 -46 C-14 -54 -6 -57 2 -56" stroke="#fff" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round" fill="none" />
      </g>
      {eyes && <Eyes x={4} y={-36} r={7} gap={17} />}
      {eyes && <path d="M-4 -20 Q4 -13 13 -20" stroke={C.ink} strokeWidth="2.5" fill="none" strokeLinecap="round" />}
    </g>
  );
}

/** the big picture at the top: a cardboard set, a clay creature on the move with its onion-skin ghosts behind it */
export function HeroArt() {
  return (
    <svg className="art hero-art" viewBox="0 0 400 290" role="img" aria-hidden="true">
      <Defs />
      {/* cardboard back wall, a little crooked */}
      <path d="M22 30 L380 22 L384 222 L18 228 Z" fill={C.card} style={shadow} />
      {[60, 100, 140, 180].map((y) => <path key={y} d={`M30 ${y} Q200 ${y - 6} 372 ${y - 4}`} stroke={C.cardLine} strokeOpacity=".25" strokeWidth="2" fill="none" />)}
      {/* paper sky and sun */}
      <path d="M40 46 L362 40 L364 196 L38 200 Z" fill={C.sky} style={shadow} />
      <g transform="translate(310 84)" style={shadow}>
        <path d="M0 -40 L9 -27 L25 -31 L23 -15 L38 -9 L27 3 L35 17 L19 20 L15 36 L1 28 L-13 37 L-17 21 L-33 18 L-25 4 L-36 -9 L-21 -15 L-23 -31 L-8 -27 Z" fill={C.sun} />
        <circle r="18" fill="#ffd767" />
      </g>
      {/* paper clouds */}
      <path d="M70 92 q6 -18 24 -12 q8 -14 24 -4 q18 -4 18 12 q4 12 -10 14 h-50 q-14 0 -6 -10 Z" fill={C.paper} style={shadow} />
      {/* paper hills */}
      <path d="M38 196 C80 140 130 150 168 178 C200 130 270 128 364 186 L364 200 L38 204 Z" fill={C.mint} style={shadow} />
      <path d="M38 204 C110 170 210 176 364 196 L364 206 L38 210 Z" fill={C.mintDark} style={shadow} />
      {/* a paper tree */}
      <g style={shadow}><rect x="88" y="138" width="8" height="40" rx="2" fill={C.cardDark} /><circle cx="92" cy="130" r="22" fill="#3fb48f" /><circle cx="80" cy="140" r="14" fill="#3fb48f" /></g>
      {/* cardboard floor */}
      <path d="M8 222 L392 214 L398 282 L2 286 Z" fill={C.cardDark} style={shadow} />
      <path d="M8 222 L392 214" stroke={C.cardLine} strokeWidth="3" strokeOpacity=".5" />
      {/* the creature, and where it just was: onion skin */}
      <Blob x={108} y={258} s={1.15} opacity={0.16} eyes={false} />
      <Blob x={164} y={256} s={1.15} opacity={0.3} eyes={false} />
      <g className="hero-blob"><Blob x={222} y={254} s={1.15} /></g>
      {/* motion marks */}
      <g stroke={C.ink} strokeWidth="3" strokeLinecap="round" opacity=".55"><path d="M262 196 l14 -6" /><path d="M266 214 l16 0" /><path d="M262 232 l14 6" /></g>
      {/* a frame counter cut from paper */}
      <g transform="translate(330 250) rotate(-6)" style={shadow}>
        <rect x="-30" y="-17" width="60" height="34" rx="6" fill={C.paper} />
        <text x="0" y="7" textAnchor="middle" fontFamily="Nunito, sans-serif" fontWeight="900" fontSize="20" fill={C.cobalt}>3</text>
      </g>
    </svg>
  );
}

/** step 1: a figure stands on a cardboard floor in front of a phone on a stand */
function Step1() {
  return (
    <g>
      <path d="M10 92 L150 88 L152 110 L8 112 Z" fill={C.cardDark} style={shadow} />
      <Blob x={104} y={94} s={0.8} />
      {/* phone on a cardboard stand */}
      <g style={shadow}>
        <path d="M30 96 L46 54 L52 56 L40 96 Z" fill={C.card} />
        <rect x="18" y="40" width="26" height="46" rx="5" fill={C.ink} transform="rotate(-8 31 63)" />
        <circle cx="33" cy="48" r="3.5" fill={C.sky} transform="rotate(-8 31 63)" />
      </g>
    </g>
  );
}
/** step 2: the figure moves a little, with a ghost behind and a camera flash */
function Step2() {
  return (
    <g>
      <path d="M10 92 L150 88 L152 110 L8 112 Z" fill={C.cardDark} style={shadow} />
      <Blob x={66} y={94} s={0.8} opacity={0.25} eyes={false} />
      <Blob x={96} y={94} s={0.8} />
      <path d="M58 30 q18 -14 34 0" stroke={C.cobalt} strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M86 22 l8 8 l-11 3" stroke={C.cobalt} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(134 30)" style={shadow}><path d="M0 -14 L4 -4 L14 0 L4 4 L0 14 L-4 4 L-14 0 L-4 -4 Z" fill={C.sun} /></g>
    </g>
  );
}
/** step 3: a strip of film with a play button */
function Step3() {
  return (
    <g>
      <g transform="rotate(-5 80 60)" style={shadow}>
        <rect x="8" y="30" width="144" height="64" rx="6" fill={C.ink} />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <g key={i}><rect x={14 + i * 18} y="34" width="9" height="6" rx="1.5" fill={C.paper} /><rect x={14 + i * 18} y="84" width="9" height="6" rx="1.5" fill={C.paper} /></g>)}
        {[0, 1, 2].map((i) => <rect key={i} x={16 + i * 46} y="44" width="40" height="36" rx="3" fill={C.sky} />)}
        {[0, 1, 2].map((i) => <Blob key={i} x={30 + i * 46 + i * 5} y={78} s={0.38} eyes={false} />)}
      </g>
      <g transform="translate(118 74)" style={shadow}>
        <circle r="22" fill={C.tomato} />
        <path d="M-7 -11 L12 0 L-7 11 Z" fill="#fff" />
      </g>
    </g>
  );
}
export function StepArt({ n }: { n: 1 | 2 | 3 }) {
  return (
    <svg className="art step-art" viewBox="0 0 160 120" aria-hidden="true">
      <Defs />
      {n === 1 ? <Step1 /> : n === 2 ? <Step2 /> : <Step3 />}
    </svg>
  );
}

/** idea cards: a toy-brick world, a clay monster, paper figures and toys */
function Bricks() {
  const brick = (x: number, y: number, w: number, color: string) => (
    <g style={shadow}>
      {Array.from({ length: w }, (_, i) => <rect key={i} x={x + 6 + i * 22} y={y - 7} width="12" height="8" rx="2" fill={color} />)}
      <rect x={x} y={y} width={w * 22 + 2} height="24" rx="3" fill={color} />
      <rect x={x} y={y} width={w * 22 + 2} height="5" rx="2" fill="#fff" opacity=".25" />
    </g>
  );
  return (
    <g>
      {brick(18, 86, 4, C.cobalt)}
      {brick(40, 56, 2, C.sun)}
      {brick(86, 56, 2, C.tomato)}
      {brick(58, 26, 2, C.mint)}
      {/* a little flag on top */}
      <g style={shadow}><rect x="80" y="-4" width="3" height="26" fill={C.ink} /><path d="M83 -4 L104 3 L83 10 Z" fill={C.tomato} /></g>
    </g>
  );
}
function ClayMonster() {
  return (
    <g>
      <path d="M10 104 L150 100 L152 116 L8 118 Z" fill={C.cardDark} style={shadow} />
      <g style={shadow}>
        <path d="M44 104 C30 70 40 28 80 26 C122 26 132 70 118 104 C104 110 58 110 44 104 Z" fill="#7bcf6a" />
        <path d="M58 32 L52 12 L68 26 Z M100 30 L110 10 L112 32 Z" fill="#5fb04f" />
        <path d="M56 56 C60 50 66 48 72 48" stroke="#fff" strokeOpacity=".5" strokeWidth="4" strokeLinecap="round" fill="none" />
      </g>
      <circle cx="82" cy="58" r="15" fill="#fff" stroke={C.ink} strokeWidth="2.5" />
      <circle cx="86" cy="60" r="7" fill={C.ink} />
      <path d="M64 82 Q82 96 100 82 Z" fill={C.ink} />
      <path d="M72 84 l3 6 l3 -6 M86 84 l3 6 l3 -6" fill="#fff" />
    </g>
  );
}
function PaperFigures() {
  return (
    <g>
      {/* a paper bird on a string, and a paper boat on paper waves */}
      <path d="M100 0 L100 26" stroke={C.ink} strokeWidth="1.5" strokeDasharray="3 3" />
      <g transform="translate(100 36) rotate(-8)" style={shadow}>
        <path d="M-26 0 L0 -10 L24 -2 L4 4 Z" fill={C.paper} />
        <path d="M-6 -4 L-14 -22 L8 -6 Z" fill={C.pink} />
        <circle cx="16" cy="-3" r="1.8" fill={C.ink} />
      </g>
      <g style={shadow}>
        <path d="M28 82 L104 82 L92 98 L40 98 Z" fill={C.tomato} />
        <path d="M66 82 L66 42 L92 78 Z" fill={C.paper} />
        <path d="M64 82 L64 50 L44 78 Z" fill={C.sun} />
      </g>
      <path d="M0 104 q12 -10 24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 V122 H0 Z" fill={C.cobalt} style={shadow} />
    </g>
  );
}
function Toys() {
  return (
    <g>
      <path d="M8 104 L152 100 L154 118 L6 120 Z" fill={C.cardDark} style={shadow} />
      {/* a toy car */}
      <g style={shadow}>
        <path d="M64 86 L72 66 L112 66 L124 86 Z" fill={C.sky} />
        <rect x="52" y="82" width="86" height="18" rx="7" fill={C.cobalt} />
      </g>
      <circle cx="72" cy="102" r="9" fill={C.ink} /><circle cx="72" cy="102" r="3.5" fill={C.paper} />
      <circle cx="118" cy="102" r="9" fill={C.ink} /><circle cx="118" cy="102" r="3.5" fill={C.paper} />
      {/* a teddy bear */}
      <g style={shadow}>
        <circle cx="22" cy="44" r="7" fill={C.cardDark} /><circle cx="46" cy="44" r="7" fill={C.cardDark} />
        <circle cx="34" cy="56" r="16" fill={C.card} />
        <ellipse cx="34" cy="88" rx="17" ry="18" fill={C.card} />
        <ellipse cx="34" cy="62" rx="6" ry="4.5" fill={C.paper} />
      </g>
      <circle cx="28" cy="52" r="2.2" fill={C.ink} /><circle cx="40" cy="52" r="2.2" fill={C.ink} /><circle cx="34" cy="61" r="2" fill={C.ink} />
    </g>
  );
}
export type Idea = "lego" | "clay" | "paper" | "toys";
export function IdeaArt({ idea }: { idea: Idea }) {
  return (
    <svg className="art idea-art" viewBox="0 0 160 122" aria-hidden="true">
      <Defs />
      {idea === "lego" ? <Bricks /> : idea === "clay" ? <ClayMonster /> : idea === "paper" ? <PaperFigures /> : <Toys />}
    </svg>
  );
}

/** the little mark next to the name: a paper camera lens */
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <Defs />
      <g style={shadow}>
        <rect x="3" y="9" width="34" height="25" rx="7" fill={C.cobalt} />
        <rect x="9" y="5" width="10" height="6" rx="2" fill={C.cobalt} />
      </g>
      <circle cx="20" cy="21.5" r="8.5" fill={C.paper} />
      <circle cx="20" cy="21.5" r="5.5" fill={C.tomato} />
      <circle cx="18" cy="19.5" r="1.8" fill="#fff" />
      <circle cx="31.5" cy="14" r="1.8" fill={C.sun} />
    </svg>
  );
}
