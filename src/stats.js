// Cookieless, aggregated visitor analytics in a SQLite-backed Durable Object.
import { DurableObject } from "cloudflare:workers";
export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, path TEXT NOT NULL, ref TEXT, country TEXT, device TEXT, lang TEXT, visitor TEXT)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS hits_day ON hits(day)");
    for (const column of ["hour INTEGER","browser TEXT","os TEXT","colo TEXT","protocol TEXT"]) {
      try { this.sql.exec("ALTER TABLE hits ADD COLUMN " + column); } catch {}
    }
  }
  hit(h) {
    this.sql.exec("INSERT INTO hits (day,path,ref,country,device,lang,visitor,hour,browser,os,colo,protocol) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      h.day,h.path,h.ref,h.country,h.device,h.lang,h.visitor,h.hour,h.browser,h.os,h.colo,h.protocol);
  }
  report(days=30) {
    const since=new Date(Date.now()-(days-1)*864e5).toISOString().slice(0,10);
    const q=s=>this.sql.exec(s,since).toArray();
    return {
      since, until:new Date().toISOString().slice(0,10), rangeDays:days,
      days:q("SELECT day,COUNT(*) views,COUNT(DISTINCT visitor) visitors FROM hits WHERE day >= ? GROUP BY day ORDER BY day"),
      totals:q("SELECT COUNT(*) views,COUNT(DISTINCT day || visitor) visitors,COUNT(DISTINCT path) pages FROM hits WHERE day >= ?")[0] || {views:0,visitors:0,pages:0},
      paths:q("SELECT path k,COUNT(*) n FROM hits WHERE day >= ? GROUP BY path ORDER BY n DESC LIMIT 25"),
      refs:q("SELECT ref k,COUNT(*) n FROM hits WHERE day >= ? AND ref != '' GROUP BY ref ORDER BY n DESC LIMIT 20"),
      countries:q("SELECT country k,COUNT(*) n FROM hits WHERE day >= ? AND country != '' GROUP BY country ORDER BY n DESC LIMIT 25"),
      devices:q("SELECT device k,COUNT(*) n FROM hits WHERE day >= ? GROUP BY device ORDER BY n DESC"),
      browsers:q("SELECT browser k,COUNT(*) n FROM hits WHERE day >= ? AND browser != '' GROUP BY browser ORDER BY n DESC LIMIT 12"),
      systems:q("SELECT os k,COUNT(*) n FROM hits WHERE day >= ? AND os != '' GROUP BY os ORDER BY n DESC LIMIT 12"),
      hours:q("SELECT hour k,COUNT(*) n FROM hits WHERE day >= ? AND hour IS NOT NULL GROUP BY hour ORDER BY hour"),
      colos:q("SELECT colo k,COUNT(*) n FROM hits WHERE day >= ? AND colo != '' GROUP BY colo ORDER BY n DESC LIMIT 15"),
      protocols:q("SELECT protocol k,COUNT(*) n FROM hits WHERE day >= ? AND protocol != '' GROUP BY protocol ORDER BY n DESC"),
      languages:q("SELECT lang k,COUNT(*) n FROM hits WHERE day >= ? AND lang != '' GROUP BY lang ORDER BY n DESC LIMIT 15")
    };
  }
}