// Pictures for the home screen: photographs of clay, cardboard and brick sets (public/home), and the logo, which
// is drawn here so it stays sharp at any size.
const pic = (name: string) => `${import.meta.env.BASE_URL}home/${name}.webp`;

/** the big picture at the top: hands posing a clay figure while a phone films it */
export function HeroArt() {
  return <img className="art hero-art photo" src={pic("hero")} width={1280} height={720} alt="" fetchPriority="high" />;
}

/** 1 set up the figure, 2 move it and take a picture, 3 watch the frames become a film */
export function StepArt({ n }: { n: 1 | 2 | 3 }) {
  return <img className="art step-art photo" src={pic(`step${n}`)} width={640} height={480} alt="" loading="lazy" />;
}

export type Idea = "lego" | "clay" | "paper" | "toys";
export function IdeaArt({ idea }: { idea: Idea }) {
  return <img className="art idea-art photo" src={pic(`idea-${idea}`)} width={640} height={360} alt="" loading="lazy" />;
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
