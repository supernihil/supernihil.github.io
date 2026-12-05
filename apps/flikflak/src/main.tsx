import { createRoot } from "react-dom/client";
import { App } from "./App";
import { registerSW } from "./pwa";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/900.css";
import "./styles.css";
import { currentLanguage } from "./i18n";

document.documentElement.lang = currentLanguage();
try { const th = localStorage.getItem("stap.theme"); if (th === "light" || th === "dark") document.documentElement.dataset.theme = th; } catch {}
createRoot(document.getElementById("root")!).render(<App />);
registerSW();
// handle for the end-to-end tests
(window as any).__flikflak = { store: () => import("./state/store"), exporter: () => import("./export/exporter"), gl: () => import("./render/gl"), canvas2d: () => import("./render/canvas2d"), blend: () => import("./model/blend") };
