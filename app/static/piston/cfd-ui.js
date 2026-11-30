// PistonLab combustion CFD card: re-runs the 2D combustion solve (cfd.js) whenever PistonLab solves a new point.
(() => {
  const $ = (id) => document.getElementById(id);
  const f = (v, d = 0) => (v == null || !isFinite(v) ? "-" : v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  if (!window.PistonCFD) return;
  const cfd = window.PistonCFD.create($("cfdCanvas"));
  if (!cfd) return;
  $("cfdCard").hidden = false;
  let last = null, timer = 0;
  const run = () => { if (!last) return; if (cfd.setup(last, $("cfdCanvas").clientWidth < 500 ? 96 : 128)) cfd.play(); };
  window.addEventListener("piston:solved", (e) => { last = e.detail; clearTimeout(timer); timer = setTimeout(run, 400); });
  $("cfdAgain").addEventListener("click", run);
  new ResizeObserver(() => cfd.resize()).observe($("cfdCanvas"));
  const row = (k, v) => `<div class="row"><span class="rk">${k}</span><span class="rv">${v}</span></div>`;
  cfd.onStats = (s) => {
    $("cfdMode").textContent = s.diesel ? "Diesel: spray and ignition" : "Petrol: spark, flame, end gas";
    $("cfdTop").textContent = `2D Euler · ${s.grid} · ${f(s.th, 1)}° crank`;
    const rows = [row("Cylinder pressure, CFD / PistonLab", `${f(s.pCfd / 1e5, 1)} / ${f(s.p0d / 1e5, 1)} bar`),
      row("Peak pressure so far, CFD / PistonLab", `${f(s.peakC / 1e5, 1)} / ${f(s.peak0 / 1e5, 1)} bar`),
      row("Burned, CFD / PistonLab", `${f((s.xc ?? 0) * 100)} / ${f((s.xb ?? 0) * 100)} %`)];
    if (s.diesel) rows.push(row("Injection starts / ignition delay", `${f(s.soi, 1)}° / ${f(s.idDeg, 1)}° (Wolfer)`));
    else {
      rows.push(row("PistonLab knock margin", s.margin == null ? "-" : `${f(s.margin)} K`));
      rows.push(row("Knock in the CFD", s.knockAt == null ? (s.done ? "none" : "not yet") : `onset at ${f(s.knockAt, 1)}°`));
      if (s.ring) rows.push(row("Ringing at the wall probe", `${f(s.ring / 1000, 1)} kHz (slice mode ${f(s.modePlanar / 1000, 1)}, real bore ${f(s.modeDraper / 1000, 1)} kHz)`));
    }
    $("cfdRows").innerHTML = rows.join("");
  };
})();
