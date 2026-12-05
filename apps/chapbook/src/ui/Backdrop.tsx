// Behind everything: waving rainbows and trotting unicorns. Pure CSS transforms; frozen for
// people who asked their device for less motion.
const BANDS = ["#ff5f6d", "#ff9f43", "#ffd93d", "#6bdb8b", "#4cc9f0", "#7b6cff", "#c77dff"];

function Ribbon({ y, scale, speed, delay, opacity }: { y: string; scale: number; speed: number; delay: number; opacity: number }) {
  // one seamless wave tile (400 wide) repeated twice, scrolled left forever
  // a seamless wave: same height and slope at x=0 and x=400
  const band = (i: number) => { const y = 30 + i * 14; return `M0,${y} C66,${y - 30} 133,${y - 30} 200,${y} S333,${y + 30} 400,${y}`; };
  return (
    <div className="ribbon" style={{ top: y, opacity, ["--speed" as string]: `${speed}s`, ["--delay" as string]: `${delay}s`, transform: `scaleY(${scale})` }}>
      <svg viewBox="0 0 800 150" preserveAspectRatio="none" aria-hidden>
        {[0, 400].map((dx) => (
          <g key={dx} transform={`translate(${dx} 0)`}>
            {BANDS.map((c, i) => <path key={c} d={band(i)} fill="none" stroke={c} strokeWidth="15" />)}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function Unicorn({ flip }: { flip?: boolean }) {
  return (
    <svg viewBox="-6 -10 110 90" aria-hidden style={{ transform: flip ? "scaleX(-1)" : undefined }}>
      <path d="M20 42c-10-2-14 6-18 12 6-1 9-4 12-3-4 4-5 9-9 13 8 0 13-6 16-12" fill="none" stroke="url(#mane)" strokeWidth="6" strokeLinecap="round" />
      <g className="legs" fill="#fff" stroke="#c9b8ff" strokeWidth="2">
        <rect className="leg a" x="26" y="50" width="7" height="22" rx="3.5" />
        <rect className="leg b" x="37" y="50" width="7" height="22" rx="3.5" />
        <rect className="leg b" x="54" y="50" width="7" height="22" rx="3.5" />
        <rect className="leg a" x="64" y="50" width="7" height="22" rx="3.5" />
      </g>
      <ellipse cx="47" cy="44" rx="28" ry="17" fill="#fff" stroke="#c9b8ff" strokeWidth="2" />
      <path d="M62 38 Q66 22 72 18 L80 26 Q74 34 70 46 Z" fill="#fff" stroke="#c9b8ff" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="76" cy="20" r="11" fill="#fff" stroke="#c9b8ff" strokeWidth="2" />
      <ellipse cx="85" cy="25" rx="8" ry="6.5" fill="#ffe3f1" stroke="#c9b8ff" strokeWidth="2" />
      <path d="M71 11 L77 9 L80 -8 Z" fill="#ffd93d" stroke="#e0a800" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="79" cy="18" r="2.2" fill="#2b2140" />
      <circle cx="80" cy="17.3" r=".7" fill="#fff" />
      <circle cx="78" cy="24" r="2.6" fill="#ff9ecb" opacity=".7" />
      <g>
        <circle cx="68" cy="12" r="5" fill="#ff5f6d" />
        <circle cx="64" cy="18" r="5" fill="#ffd93d" />
        <circle cx="62" cy="25" r="5" fill="#6bdb8b" />
        <circle cx="61" cy="32" r="4.5" fill="#4cc9f0" />
        <circle cx="72" cy="8" r="4" fill="#c77dff" />
      </g>
      <defs>
        <linearGradient id="mane" x1="0" x2="1">
          <stop offset="0" stopColor="#c77dff" /><stop offset=".33" stopColor="#4cc9f0" /><stop offset=".66" stopColor="#ffd93d" /><stop offset="1" stopColor="#ff5f6d" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function Backdrop({ dim }: { dim?: boolean }) {
  return (
    <div className={`backdrop ${dim ? "dim" : ""}`} aria-hidden>
      <div className="sky" />
      <Ribbon y="6%" scale={1} speed={18} delay={0} opacity={0.75} />
      <Ribbon y="42%" scale={0.8} speed={26} delay={-7} opacity={0.5} />
      <Ribbon y="74%" scale={1.2} speed={22} delay={-13} opacity={0.65} />
      {[
        { top: "22%", size: 120, speed: 34, delay: 0 },
        { top: "58%", size: 90, speed: 46, delay: -18 },
        { top: "84%", size: 150, speed: 40, delay: -30 },
        { top: "34%", size: 70, speed: 56, delay: -40, back: true },
      ].map((u, i) => (
        <div key={i} className={`unicorn ${u.back ? "back" : ""}`} style={{ top: u.top, width: u.size, ["--speed" as string]: `${u.speed}s`, ["--delay" as string]: `${u.delay}s` }}>
          <div className="bob"><Unicorn flip={u.back} /></div>
        </div>
      ))}
      <div className="sparkles">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 100}%`, animationDelay: `${-i * 0.7}s` }}>✦</i>)}</div>
    </div>
  );
}
