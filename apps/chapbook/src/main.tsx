import { createRoot } from "react-dom/client";
import "./fonts";
import "./styles.css";
import { App } from "./App";
import { detectLanguage, setLanguage } from "./i18n";
import { registerSW } from "./pwa";

// UI prefs live in localStorage (book data never does)
try {
  document.documentElement.dataset.theme = localStorage.getItem("chapbook.theme") || "auto";
  if (localStorage.getItem("chapbook.dyslexic")) document.documentElement.classList.add("dyslexic");
} catch {}

setLanguage(detectLanguage(), false).finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
registerSW();
