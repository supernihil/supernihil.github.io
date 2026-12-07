import { useEffect, useState } from "react";
import { Home } from "./ui/Home";
import { Studio } from "./ui/Studio";
import { CameraScreen } from "./ui/CameraScreen";
import { ToastHost } from "./ui/kit";
import { reloadIfUpdated } from "./pwa";

/** #/ is the film list, #/f/<id> a film, #/cam this phone as a camera, #/join/<words> the same with a code */
type Route = { film: string } | { cam: string } | null;
function route(): Route {
  const m = location.hash.match(/^#\/f\/([\w-]+)/);
  if (m) return { film: m[1] };
  const j = location.hash.match(/^#\/(?:cam|join\/(.*))$/);
  return j ? { cam: decodeURIComponent(j[1] || "") } : null;
}

export function App() {
  const [r, setR] = useState(route);
  const pid = r && "film" in r ? r.film : null;
  useEffect(() => {
    const on = () => setR(route());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  // a new version is picked up on the film list, never in the middle of shooting
  useEffect(() => { if (!r) reloadIfUpdated(); }, [r]);
  useEffect(() => { const onUpdate = () => { if (!route()) reloadIfUpdated(); }; addEventListener("flikflak:update-ready", onUpdate); return () => removeEventListener("flikflak:update-ready", onUpdate); }, []);
  return (
    <div className="app">
      {pid ? <Studio key={pid} pid={pid} /> : r && "cam" in r ? <CameraScreen code={r.cam} /> : <Home />}
      <ToastHost />
    </div>
  );
}
export const openFilm = (id: string) => { location.hash = `#/f/${id}`; };
export const goHome = () => { location.hash = "#/"; };
export const beCamera = () => { location.hash = "#/cam"; };
