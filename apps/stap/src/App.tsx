import { useEffect, useState } from "react";
import { Home } from "./ui/Home";
import { Studio } from "./ui/Studio";
import { ToastHost } from "./ui/kit";
import { reloadIfUpdated } from "./pwa";

/** #/ is the film list, #/f/<id> a film */
function route() {
  const m = location.hash.match(/^#\/f\/([\w-]+)/);
  return m ? m[1] : null;
}

export function App() {
  const [pid, setPid] = useState(route);
  useEffect(() => {
    const on = () => setPid(route());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  // a new version is picked up on the film list, never in the middle of shooting
  useEffect(() => { if (!pid) reloadIfUpdated(); }, [pid]);
  return (
    <div className="app">
      {pid ? <Studio key={pid} pid={pid} /> : <Home />}
      <ToastHost />
    </div>
  );
}
export const openFilm = (id: string) => { location.hash = `#/f/${id}`; };
export const goHome = () => { location.hash = "#/"; };
