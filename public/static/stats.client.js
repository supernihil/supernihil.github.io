const $ = id => document.getElementById(id);
const fmt = n => Number(n || 0).toLocaleString();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function bars(id, rows) {
  const el=$(id); if(!el)return;
  if(!rows?.length){el.innerHTML='<span class="vs-empty">No data in this period yet.</span>';return;}
  const max=Math.max(1,...rows.map(x=>Number(x.n)||0));
  el.innerHTML=rows.map(x=>{const n=Number(x.n)||0;return '<div class="vs-bar-row"><span class="vs-bar-label" title="'+esc(x.k)+'">'+esc(x.k||"Unknown")+'</span><span class="vs-bar-track"><span class="vs-bar-fill" style="display:block;width:'+Math.max(n?1:0,n/max*100)+'%"></span></span><b class="vs-bar-value">'+fmt(n)+'</b></div>';}).join("");
}
function timeline(rows, days) {
  const el=$("vs-timeline");if(!el)return;
  const map=new Map(rows.map(x=>[x.day,x])), end=new Date();end.setUTCHours(0,0,0,0);
  const pts=[];
  for(let i=days-1;i>=0;i--){const d=new Date(end);d.setUTCDate(d.getUTCDate()-i);const key=d.toISOString().slice(0,10);pts.push({day:key,...(map.get(key)||{views:0,visitors:0})});}
  const W=900,H=230,L=42,R=12,T=16,B=32,max=Math.max(1,...pts.map(p=>Number(p.views)||0));
  const x=i=>L+i*(W-L-R)/Math.max(1,pts.length-1),y=v=>H-B-(Number(v)||0)/max*(H-T-B);
  const line=pts.map((p,i)=>(i?"L":"M")+x(i).toFixed(1)+","+y(p.views).toFixed(1)).join(" ");
  const area=line+" L"+x(pts.length-1)+","+(H-B)+" L"+x(0)+","+(H-B)+" Z";
  const labels=[0,Math.floor((pts.length-1)/2),pts.length-1].map(i=>'<text x="'+x(i)+'" y="'+(H-7)+'" text-anchor="'+(i===0?"start":i===pts.length-1?"end":"middle")+'" font-size="12" fill="currentColor">'+pts[i].day.slice(5)+'</text>').join("");
  el.innerHTML='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Daily page views over time"><path d="'+area+'" fill="rgba(255,0,0,.10)"></path><path d="'+line+'" fill="none" stroke="red" stroke-width="4" vector-effect="non-scaling-stroke"></path><path d="M'+L+','+(H-B)+' H'+(W-R)+'" stroke="currentColor" opacity=".25"/>'+labels+'</svg>';
}
function hours(rows) {
  const el=$("vs-hours");if(!el)return;
  const map=new Map(rows.map(x=>[Number(x.k),Number(x.n)])),max=Math.max(1,...map.values());
  el.innerHTML=Array.from({length:24},(_,i)=>{const n=map.get(i)||0,opacity=n?(.12+.88*n/max):0;return '<div class="vs-hour" title="'+String(i).padStart(2,"0")+':00 UTC · '+fmt(n)+' views" style="background:rgba(255,0,0,'+opacity+')"></div>';}).join("");
}
async function load(days) {
  $("vs-status").textContent="Loading…";
  try {
    const res=await fetch("/api/stats?days="+days,{headers:{accept:"application/json"}});
    if(!res.ok)throw new Error("Stats unavailable ("+res.status+")");
    const d=await res.json();
    $("vs-views").textContent=fmt(d.totals?.views);$("vs-visitors").textContent=fmt(d.totals?.visitors);
    $("vs-pages").textContent=fmt(d.totals?.pages);$("vs-countries").textContent=fmt(d.countries?.length);
    timeline(d.days||[],days);
    bars("vs-paths",d.paths);bars("vs-refs",d.refs);bars("vs-countries-list",d.countries);
    bars("vs-browsers",d.browsers);bars("vs-systems",d.systems);bars("vs-colos",d.colos);bars("vs-protocols",d.protocols);bars("vs-languages",d.languages);
    const dev=$("vs-devices");dev.innerHTML=(d.devices||[]).length?d.devices.map(x=>'<span>'+esc(x.k)+': '+fmt(x.n)+'</span>').join(""):'<span class="vs-empty">No data yet.</span>';
    hours(d.hours||[]);
    $("vs-status").textContent="Showing "+d.since+" to "+d.until+" · "+days+" days";
    $("vs-updated").textContent="Updated "+new Date().toLocaleString();
  } catch(e) {$("vs-status").textContent=e.message+" — please try again later.";}
}
const select=$("vs-days");if(select)select.addEventListener("change",()=>load(Number(select.value)));
if($("vs-views"))load(Number(select?.value||30));
