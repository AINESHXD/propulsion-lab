/* ThrustLab console: a live client on the ThrustLab solver (/thrust/simulate, /thrust/sweep).
   Every number on the page comes back from the server; this file only gathers inputs and draws. SI throughout.
   Markup and classes follow PistonLab (piston/index.html), so the labs read as one system. */
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const CYCLE = { gas_generator: "Gas generator", staged_fuel_rich: "Staged combustion, fuel-rich", staged_ox_rich: "Staged combustion, oxygen-rich", full_flow: "Full-flow staged combustion", expander: "Expander", pressure_fed: "Pressure-fed" };
  const PROP_LABEL = (id) => id.replace("RP1", "RP-1").replace("LCH4", "CH4").replace("PARAFFIN", "paraffin");
  const PLUME = { "LOX/LH2": ["#cfdcff", "#ff9fc0"], "LOX/RP1": ["#ff8a2a", "#ffe08a"], "LOX/LCH4": ["#8b7dff", "#d6c2ff"], "NTO/MMH": ["#ffb070", "#ffe0b0"], "NTO/UDMH": ["#ffb070", "#ffe0b0"], "N2O/HTPB": ["#ff9a52", "#ffd9a0"], "N2O/PARAFFIN": ["#ff9a52", "#ffd9a0"] };
  const PC = [0.5, 35], EPS = [1.5, 400];
  const logTo = ([lo, hi], v) => Math.exp(Math.log(lo) + (v / 1000) * (Math.log(hi) - Math.log(lo)));
  const logFrom = ([lo, hi], x) => Math.round((1000 * (Math.log(x) - Math.log(lo))) / (Math.log(hi) - Math.log(lo)));
  const u = (s) => `<span class="u">${s}</span>`;

  let cat = null, presets = [], at = "sea_level", touched = { etac: false, tit: false }, presetId = null, last = null, ctl = null;
  let sweepKey = "", lastSweep = null, chartMode = "alt", cfd = null, cfdKey = "", cfdTimer = 0;
  const tAmb = (km) => (km < 11 ? 288.15 - 6.5 * km : 216.65);

  async function api(path, body, signal) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : (j.detail && j.detail[0] && j.detail[0].msg) || `Request failed (${r.status})`);
    return j;
  }

  function inputs() {
    const b = {
      propellants: $("propellants").value, cycle: $("cycle").value, mixture_ratio: +$("of").value,
      chamber_pressure_Pa: logTo(PC, +$("pc").value) * 1e6, area_ratio: logTo(EPS, +$("eps").value),
      thrust_N: Math.max(1, +$("thrust").value || 1) * 1000, thrust_at: at, altitude_m: +$("alt").value * 1000,
      pump_efficiency: +$("etap").value,
    };
    if (touched.etac) b.eta_cstar = +$("etac").value;
    if (touched.tit) b.turbine_inlet_K = +$("tit").value;
    return b;
  }

  const altText = (km) => (km >= 100 ? "vacuum" : `${fmt(km, km < 10 ? 1 : 0)} km`);
  function labels() {
    const b = inputs();
    $("ofv").textContent = fmt(b.mixture_ratio, 2);
    $("pcv").textContent = fmt(b.chamber_pressure_Pa / 1e6, b.chamber_pressure_Pa < 1e7 ? 2 : 1);
    $("epsv").textContent = fmt(b.area_ratio, b.area_ratio < 20 ? 1 : 0);
    $("altv").textContent = altText(+$("alt").value);
    $("etacv").textContent = touched.etac ? fmt(+$("etac").value, 3) : "default";
    $("etapv").textContent = fmt(+$("etap").value, 2);
    $("titv").textContent = touched.tit ? fmt(+$("tit").value) : "default";
  }

  function setPropellant(id, of) {
    const p = cat.pairs.find((x) => x.id === id) || cat.pairs[0];
    $("propellants").value = p.id;
    const o = $("of");
    o.min = p.mixture_ratio[0]; o.max = p.mixture_ratio[1];
    o.value = of != null ? of : ((p.mixture_ratio[0] + p.mixture_ratio[1]) / 2).toFixed(2);
  }

  function loadPreset(e) {
    presetId = e.id;
    setPropellant(e.propellants, e.mixture_ratio);
    $("cycle").value = e.cycle;
    $("pc").value = logFrom(PC, e.chamber_pressure_Pa / 1e6);
    $("eps").value = logFrom(EPS, e.area_ratio);
    $("thrust").value = Math.round(e.thrust_N / 1000);
    setAt(e.thrust_at);
    touched = { etac: false, tit: false };
    markPresets();
    solve();
  }
  const markPresets = () => [...$("presets").children].forEach((b) => b.classList.toggle("is-active", b.dataset.id === presetId));
  function setAt(v) {
    at = v;
    document.querySelectorAll(".seg-tabs button").forEach((b) => { b.classList.toggle("is-active", b.dataset.at === v); b.setAttribute("aria-pressed", String(b.dataset.at === v)); });
  }
  const custom = () => { presetId = null; markPresets(); };

  let timer = 0;
  function solve() { labels(); clearTimeout(timer); timer = setTimeout(run, 120); }

  async function run() {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    const b = inputs();
    try {
      const r = await api("/thrust/simulate", b, ctl.signal);
      last = { r, b };
      $("apiStatus").textContent = "Online"; $("apiStatus").className = "status-pill ok";
      render(r, b);
      const key = [b.propellants, b.cycle, Math.round(b.chamber_pressure_Pa), b.area_ratio.toFixed(2), b.thrust_N, at, b.eta_cstar, b.turbine_inlet_K, b.pump_efficiency].join("|");
      if (key !== sweepKey) { sweepKey = key; sweep(b, key); }
    } catch (err) {
      if (err.name === "AbortError") return;
      $("limitBanner").innerHTML = `<div class="limit warning"><b>Error</b><span>${esc(err.message)}</span></div>`;
    }
  }

  const METRICS = [
    ["Isp here", (r) => (r.isp_here_s > 0 ? fmt(r.isp_here_s, 1) + u("s") : "none"), "primary"],
    ["Thrust here", (r) => fmt(r.thrust_here_N / 1000) + u("kN")],
    ["Isp vacuum", (r) => fmt(r.isp_vacuum_s, 1) + u("s")],
    ["Isp sea level", (r) => (r.isp_sea_level_s > 0 ? fmt(r.isp_sea_level_s, 1) + u("s") : "none")],
    ["Thrust vacuum", (r) => fmt(r.thrust_vacuum_N / 1000) + u("kN")],
    ["Propellant flow", (r) => fmt(r.mass_flow_kg_s, 1) + u("kg/s")],
    ["Chamber temp", (r) => fmt(r.chamber.chamber_temperature_K) + u("K")],
    ["c*", (r) => fmt(r.chamber.cstar_m_s) + u("m/s")],
    ["Chamber Isp vac, frozen to shifting", (r) => (r.chamber.isp_vacuum_frozen_s ? `${fmt(r.chamber.isp_vacuum_frozen_s, 0)}–${fmt(r.chamber.isp_vacuum_s, 0)}` + u("s") : "n/a")],
    ["Chamber Isp vac, finite-rate (Level 2)", (r) => {
      const f = r.chamber.finite_rate;
      return f && f.available ? `${fmt(f.isp_vacuum_s_range[0], 1)}–${fmt(f.isp_vacuum_s_range[1], 1)}` + u("s") : "gallery engines only";
    }],
  ];

  function flowState(r) {
    const pe = r.chamber.exit_pressure_Pa, pa = r.ambient_pressure_Pa, ratio = pe / Math.max(pa, 1e-9);
    if (r.separated_here) return ["Separation risk", "The outside air is strong enough to push into the bell: exit pressure is under 40% of ambient. Flow may break away from the wall, so treat these figures with care."];
    if (pa < 1) return ["Vacuum", "The jet leaves the bell above ambient pressure and blooms outward. Every extra bit of nozzle would still add Isp here."];
    if (ratio > 1.15) return ["Underexpanded", "The jet leaves above ambient pressure and keeps expanding outside the bell. A bigger nozzle would gain Isp at this altitude."];
    if (ratio < 0.87) return ["Overexpanded", "The outside air squeezes the jet and shock diamonds form. A smaller nozzle would gain Isp at this altitude."];
    return ["Ideally expanded", "Exit pressure matches the outside air: the best Isp this nozzle can give at this altitude."];
  }

  function render(r, b) {
    const ch = r.chamber, pa = r.ambient_pressure_Pa, [flow, flowText] = flowState(r);
    const name = presetId ? presets.find((e) => e.id === presetId) : null;
    $("metrics").innerHTML = METRICS.map(([k, f, cls]) => `<div class="metric ${cls || ""}"><div class="k">${k}</div><div class="v">${f(r)}</div></div>`).join("");
    $("flowTag").textContent = flow;
    $("state").textContent = flowText;
    $("plumeTag").textContent = `${name ? name.name + " · " : ""}${PROP_LABEL(b.propellants)} · ε ${fmt(b.area_ratio, b.area_ratio < 20 ? 1 : 0)}`;
    const lim = [];
    if (r.separated_here) lim.push(`<div class="limit"><b>Separation</b><span>Exit pressure ${fmt(ch.exit_pressure_Pa / 1000, 1)} kPa is under 40% of the ${fmt(pa / 1000, 1)} kPa outside (Summerfield). The rule is conservative; real bells often hold on lower.</span></div>`);
    if (r.cycle_error) lim.push(`<div class="limit warning"><b>Cycle</b><span>${esc(r.cycle_error)}</span></div>`);
    $("limitBanner").innerHTML = lim.join("");
    window.renderModelStatus && window.renderModelStatus($("limitBanner"), r.model_status);
    const row = (k, v) => `<div class="row"><span class="rk">${k}</span><span class="rv">${v}</span></div>`;
    $("rows").innerHTML = [
      row("Throat diameter", `${fmt(ch.throat_diameter_m * 1000)} mm`), row("Exit diameter", `${fmt(ch.exit_diameter_m * 1000)} mm`),
      row("Exit pressure", `${fmt(ch.exit_pressure_Pa / 1000, ch.exit_pressure_Pa < 1e4 ? 2 : 1)} kPa`), row("Exit Mach", fmt(ch.exit_mach, 2)),
      row("Best area ratio at sea level", ch.ideal_area_ratio_sea_level ? fmt(ch.ideal_area_ratio_sea_level, 1) : "–"),
      row("c* efficiency", fmt(ch.cstar_efficiency, 3)), row("Bulk propellant density", `${fmt(ch.bulk_density_kg_m3)} kg/m³`),
      row("Ambient pressure", `${fmt(pa / 1000, pa < 1e4 ? 2 : 1)} kPa`),
    ].join("");
    renderCycle(r, b);
    drawChart();
    drawPlume($("plume"), b, ch, pa, b.altitude_m / 1000);
    drawHero();
    queueCfd(r, b);
  }

  // ---- live CFD (cfd.js): restarted when the nozzle or its operating point changes ----
  function queueCfd(r, b) {
    if (!cfd) return;
    const key = [b.propellants, b.mixture_ratio, Math.round(b.chamber_pressure_Pa / 1e4), b.area_ratio.toFixed(2), b.altitude_m, Math.round(r.chamber.throat_diameter_m * 1e4)].join("|");
    if (key === cfdKey) return;
    cfdKey = key; clearTimeout(cfdTimer);
    cfdTimer = setTimeout(() => {
      const wide = $("cfd").clientWidth;
      cfd.setup({ chamber: r.chamber, ambient_Pa: r.ambient_pressure_Pa, ambient_K: tAmb(b.altitude_m / 1000), nx: wide < 600 ? 640 : 1024 });
      $("cfdGrid").textContent = $("cfd").dataset.grid;
      cfdRef = { r, b };
      cfd.restart(); setPlayBtn(true);
    }, 350);
  }
  let cfdRef = null;
  const setPlayBtn = (on) => { $("cfdPlay").textContent = on ? "❚❚" : "▶"; $("cfdPlay").setAttribute("aria-label", on ? "Pause" : "Play"); };
  function cfdStats(s) {
    if (!cfdRef) return;
    const ch = cfdRef.r.chamber;
    $("cfdTime").textContent = `T+ ${fmt(s.t_ms, 2)} ms${s.settled ? " · settled" : s.done ? " · stopped, still unsteady" : s.drift != null ? ` · settling, drift ${fmt(100 * s.drift, 1)}%` : " · settling"}`;
    $("cfdExit").style.left = `${(s.exitX * 100).toFixed(2)}%`;
    const d = s.disc;
    $("cfdDisc").hidden = !d;
    if (d) { $("cfdDisc").style.left = `${(d.x * 100).toFixed(2)}%`; $("cfdDiscTxt").style.transform = d.x > 0.6 ? "translateX(-100%)" : d.x < 0.3 ? "none" : "translateX(-50%)"; $("cfdDiscTxt").textContent = `Mach disc · M ${fmt(d.M1, 1)} → ${fmt(d.M2, 1)} · ${fmt(d.T1)} → ${fmt(d.T2)} K`; }
    const cell = (k, v, sub) => `<div><div class="k">${k}</div><div class="v">${v}</div><span class="s">${sub}</span></div>`;
    $("cfdStats").innerHTML = [
      cell("Thrust, CFD", s.thrust_N > 0 ? `${fmt(s.thrust_N / 1000)} kN` : "–", `1D ${fmt(ch.thrust_ambient_N / 1000)} kN · throat passes ${fmt((100 * s.mdot) / ch.mass_flow_kg_s)}%`),
      cell("Isp, CFD", s.isp_s > 0 ? `${fmt(s.isp_s, 1)} s` : "–", `1D model ${fmt(ch.isp_ambient_s, 1)} s`),
      cell("Exit Mach, axis", fmt(s.exit_mach, 2), `1D average ${fmt(ch.exit_mach, 2)}`),
      cell("Exit pressure, mean", `${fmt(s.exit_p_Pa / 1000, 1)} kPa`, `1D model ${fmt(ch.exit_pressure_Pa / 1000, 1)} kPa`),
    ].join("");
    if (s.done) setPlayBtn(false);
  }

  function renderCycle(r, b) {
    const c = r.cycle, note = $("cycleNote");
    $("cycleTag").textContent = CYCLE[b.cycle];
    if (!c) { note.className = "note err"; note.textContent = r.cycle_error; $("cycleTbl").innerHTML = ""; return; }
    note.className = "note";
    note.textContent = c.cycle === "pressure_fed" ? `No pumps: the tanks themselves must hold ${fmt(c.tank_pressure_fuel_Pa / 1e6, 2)} MPa.${c.warning ? " " + c.warning : ""}`
      : c.gas_generator_fraction ? `The gas generator burns ${fmt(c.gas_generator_fraction * 100, 1)}% of the propellant to drive the turbopump and dumps it at ${fmt(c.dump_isp_s)} s, which costs the engine Isp.`
      : "Every kilogram of turbine gas goes on into the chamber, so nothing is thrown away; the pumps must reach the turbine inlet pressure instead.";
    // Say whether the turbine gas is computed (equilibrium) or a representative value.
    const src = (x) => (x.gas_source ? `<span class="veh">${x.gas_source.startsWith("equilibrium") ? "gas from equilibrium" : x.gas_source.startsWith("heated") ? "heated fuel" : "representative gas values"}</span>` : "");
    const t = c.turbines.map((x) => `<tr><td class="s-name">Turbine, drives ${esc(x.drives)}${src(x)}</td><td>${fmt(x.inlet_K)} K</td><td>${fmt(x.pressure_ratio, 2)}</td><td>${fmt(x.power_W / 1e6, 2)} MW</td></tr>`).join("");
    const pumps = c.pump_discharge_ox_Pa ? `<tr><td class="s-name">Pump outlet, oxidiser / fuel</td><td></td><td></td><td>${fmt(c.pump_discharge_ox_Pa / 1e6, 1)} / ${fmt(c.pump_discharge_fuel_Pa / 1e6, 1)} MPa</td></tr>` : "";
    $("cycleTbl").innerHTML = `<thead><tr><th class="s-name">Stage</th><th>Inlet</th><th>Pressure ratio</th><th>Power</th></tr></thead><tbody>${t}${pumps}
      <tr><td class="s-name">Engine mixture ratio</td><td></td><td></td><td>${fmt(c.engine_mixture_ratio, 2)}</td></tr></tbody>`;
  }

  // line chart in an svg sized to its box; series: [{pts:[[x,y]], color, label, dots}]
  function chart(box, series, { xlab, ylab, xfmt = (v) => fmt(v), mark = null }) {
    const W = box.clientWidth, H = box.clientHeight; if (!W) return;
    const m = { l: 44, r: 14, t: 14, b: 30 };
    const all = series.flatMap((s) => s.pts).filter((p) => isFinite(p[1]));
    if (!all.length) { box.innerHTML = ""; return; }
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.12 || 5; y0 -= pad; y1 += pad;
    const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const ticks = (a, b, n) => { const s = Math.pow(10, Math.floor(Math.log10((b - a) / n))), st = [1, 2, 5, 10].map((k) => k * s).find((k) => (b - a) / k <= n) || s; const out = []; for (let v = Math.ceil(a / st) * st; v <= b; v += st) out.push(+v.toFixed(6)); return out; };
    let g = "";
    ticks(y0, y1, W < 520 ? 4 : 5).forEach((v) => { g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--c-grid)"/><text x="${m.l - 8}" y="${Y(v) + 3}" text-anchor="end">${fmt(v)}</text>`; });
    ticks(x0, x1, W < 520 ? 4 : 6).forEach((v) => { g += `<text x="${X(v)}" y="${H - m.b + 17}" text-anchor="middle">${xfmt(v)}</text>`; });
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="var(--line-strong)"/><text x="${W - m.r}" y="${H - 1}" text-anchor="end">${xlab}</text>`;
    if (mark != null) g += `<line x1="${X(mark)}" x2="${X(mark)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line-emphasis)" stroke-dasharray="2 4"/>`;
    series.forEach((s) => {
      const p = s.pts.filter((q) => isFinite(q[1]));
      if (p.length > 1) g += `<polyline fill="none" stroke="${s.color}" stroke-width="1.6" stroke-linejoin="round" points="${p.map((q) => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(" ")}"/>`;
      const e = p[p.length - 1]; if (e && s.label) g += `<text x="${Math.min(X(e[0]), W - m.r)}" y="${Y(e[1]) - 9}" text-anchor="end" fill="${s.color}" style="paint-order:stroke;stroke:var(--surface);stroke-width:4px">${s.label}</text>`;
      (s.dots || []).forEach((d) => { g += `<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="3.5" fill="var(--surface)" stroke="${s.color}" stroke-width="1.6"/>`; });
    });
    g += `<text x="${m.l}" y="${m.t - 2}" text-anchor="start">${ylab}</text>`;
    box.innerHTML = `<svg>${g}</svg>`;
  }

  function drawChart() {
    if (!last) return;
    const box = $("chart");
    if (chartMode === "alt") {
      const c = last.r.altitude_curve;
      $("chartTitle").textContent = "Isp from sea level to vacuum";
      chart(box, [{ pts: c.map((p) => [p.altitude_m / 1000, p.isp_s]), color: "var(--accent)", label: "" }],
        { xlab: "ALTITUDE, KM", ylab: "ISP, S", mark: Math.min(100, +$("alt").value) });
      const gain = last.r.isp_vacuum_s - last.r.isp_sea_level_s;
      $("chartNote").textContent = last.r.isp_sea_level_s > 0 ? `This nozzle gains ${fmt(gain, 1)} s of Isp between sea level and vacuum. The dashed line is the altitude you chose.`
        : "This nozzle makes no net thrust at sea level; it is a vacuum engine. The dashed line is the altitude you chose.";
    } else {
      $("chartTitle").textContent = "Isp against mixture ratio";
      if (!lastSweep) { box.innerHTML = ""; return; }
      const ok = lastSweep.s.points.filter((q) => q.ok);
      const vac = ok.map((q) => [q.value, q.isp_vacuum_s]), sl = ok.map((q) => [q.value, q.isp_sea_level_s > 0 ? q.isp_sea_level_s : NaN]);
      const best = vac.reduce((a, q) => (q[1] > a[1] ? q : a), [0, -1]);
      chart(box, [{ pts: vac, color: "var(--accent)", label: "VACUUM", dots: [best] }, { pts: sl, color: "var(--c-torque)", label: "SEA LEVEL" }],
        { xlab: "O/F", ylab: "ISP, S", xfmt: (v) => fmt(v, 1), mark: last.b.mixture_ratio });
      $("chartNote").textContent = `Vacuum Isp peaks near O/F ${fmt(best[0], 2)}, fuel-rich of the hottest mixture, because lighter exhaust beats a hotter flame. Engines often run richer still to spare the hardware or denser still to shrink the tanks.`;
    }
  }

  async function sweep(b, key) {
    const p = cat.pairs.find((x) => x.id === b.propellants), [lo, hi] = p.mixture_ratio, n = 18;
    const values = Array.from({ length: n }, (_, i) => +(lo + ((hi - lo) * i) / (n - 1)).toFixed(3));
    try {
      const s = await api("/thrust/sweep", { base: b, parameter: "mixture_ratio", values });
      if (sweepKey !== key) return;
      lastSweep = { s, b };
    } catch (e) { if (sweepKey === key) lastSweep = null; }
    if (chartMode === "of") drawChart();
  }

  // The hero shows the chosen engine at sea level (or in vacuum, for a vacuum-only nozzle).
  let presetShown = null;
  // hold the hero's 3D render while the hero is off screen
  if ("IntersectionObserver" in window) {
    const fr = $("hero3dFrame");
    new IntersectionObserver((en) => { try { fr.contentWindow.postMessage({ hold: !en[0].isIntersecting }, location.origin); } catch (e) { /* not loaded yet */ } }).observe(fr);
    fr.addEventListener("load", () => { const r = fr.getBoundingClientRect(); fr.contentWindow.postMessage({ hold: r.bottom < 0 || r.top > innerHeight }, location.origin); });
  }
  function drawHero() {
    if (!last) return;
    const { r, b } = last, e = presetId ? presets.find((x) => x.id === presetId) : null;
    const sl = r.isp_sea_level_s > 0 && !(e && e.published_isp_sea_level_s == null);
    // the hero shows the chosen engine in the 3D viewer (a custom engine keeps the last preset's model)
    const want = `/thrust/3d/?embed=1#g=${e ? e.id : (presetShown || "merlin1d")}`;
    if (e) presetShown = e.id;
    const fr = $("hero3dFrame");
    if (fr && fr.getAttribute("src") !== want) fr.setAttribute("src", want);
    $("heroName").textContent = e ? e.name : "Custom engine";
    $("hero3d").href = `/thrust/3d/#g=${e ? e.id : "merlin1d"}`;
    $("heroSub").textContent = `${e ? e.vehicle + " · " : ""}${PROP_LABEL(b.propellants)} · ${CYCLE[b.cycle].toLowerCase()} · ${sl ? "sea level" : "vacuum"}`;
  }

  function drawPlume(svg, b, ch, pa, h) {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const id = svg.id, eps = b.area_ratio, re = Math.sqrt(eps), rc = Math.sqrt(3), lc = 3.2, lconv = 1.4;
    const lb = (0.8 * (re - 1)) / Math.tan((15 * Math.PI) / 180), L = lc + lconv + lb;
    const k = Math.min((W * 0.5) / L, (H * 0.6) / (2 * Math.max(re, rc))), x0 = W * 0.06, cy = H * 0.5;
    const X = (v) => x0 + v * k, Y = (v) => cy - v * k, xt = lc + lconv, xe = L;
    const wall = (s) => { const tn = (32 * Math.PI) / 180, te = (8 * Math.PI) / 180, bx = xt + 0.25, by = 1 + 0.25 * Math.tan(tn);
      const qx = (by - re + xe * Math.tan(te) - bx * Math.tan(tn)) / (Math.tan(te) - Math.tan(tn)), qy = by + (qx - bx) * Math.tan(tn);
      return `M${X(0)},${Y(s * rc)} L${X(lc)},${Y(s * rc)} C${X(lc + 0.6)},${Y(s * rc)} ${X(xt - 0.5)},${Y(s)} ${X(xt)},${Y(s)} Q${X(xt + 0.18)},${Y(s)} ${X(bx)},${Y(s * by)} Q${X(qx)},${Y(s * qy)} ${X(xe)},${Y(s * re)}`; };
    // sky: a graphite studio at sea level, deepening to black with altitude, so the plume carries the colour
    const f = Math.min(1, h / 60), mix = (a, c) => `rgb(${a.map((v, i) => Math.round(v * (1 - f) + c[i] * f)).join(",")})`;
    const [c1, c2] = PLUME[b.propellants] || PLUME["LOX/RP1"];
    const pr = ch.exit_pressure_Pa / Math.max(pa, 1e-6), vac = pa < 5, Me = ch.exit_mach;
    const ang = vac ? 0 : Math.max(-0.25, Math.min(0.55, 0.22 * Math.log(pr)));
    const cell = 0.9 * re * Math.sqrt(Math.sqrt(Math.max(0.2, Me * Me - 1)));
    const pts = [], len = (W - X(xe)) / k + 2;
    for (let i = 0; i <= 60; i++) { const s = (i / 60) * len;
      const mean = vac ? re * (1 + 1.3 * Math.tanh(s / (2.5 * re))) : re * (1 + 0.9 * Math.tanh((s * Math.tan(ang)) / re));
      const wob = vac ? 0 : re * 0.12 * Math.min(1, Math.abs(Math.log(pr))) * Math.cos((2 * Math.PI * s) / cell);
      pts.push([s, Math.max(re * 0.35, mean + wob)]); }
    const x1 = xe - 0.35 * re, up = pts.map(([s, v]) => `${X(x1 + s)},${Y(v * 0.97)}`).join(" "), dn = pts.slice().reverse().map(([s, v]) => `${X(x1 + s)},${Y(-v * 0.97)}`).join(" ");
    let dia = "";
    if (!vac && Math.abs(Math.log(pr)) > 0.05) for (let j = 0; j < 6; j++) { const s = cell * (j + 0.6); if (X(xe + s) > W) break;
      const w = re * 0.42 * 0.85 ** j, hg = cell * 0.3;
      dia += `<path d="M${X(xe + s - hg)},${Y(0)} L${X(xe + s)},${Y(w)} L${X(xe + s + hg)},${Y(0)} L${X(xe + s)},${Y(-w)}Z" fill="${c2}" filter="url(#${id}bd)" opacity="${(0.9 * 0.8 ** j).toFixed(2)}"/>`; }
    const stars = h > 30 ? Array.from({ length: 50 }, (_, i) => `<circle cx="${(((i * 2654435761) % 1000) / 1000 * W).toFixed(1)}" cy="${(((i * 40503) % 997) / 997 * H).toFixed(1)}" r="${i % 7 ? 0.7 : 1.2}" fill="#fff" opacity="${(Math.min(1, (h - 30) / 40) * 0.7).toFixed(2)}"/>`).join("") : "";
    const grid = Array.from({ length: Math.ceil(W / 40) }, (_, i) => `<line x1="${i * 40}" x2="${i * 40}" y1="0" y2="${H}"/>`).join("") + Array.from({ length: Math.ceil(H / 40) }, (_, i) => `<line y1="${i * 40}" y2="${i * 40}" x1="0" x2="${W}"/>`).join("");
    svg.innerHTML = `<defs><linearGradient id="${id}sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix([22, 24, 30], [3, 3, 5])}"/><stop offset="1" stop-color="${mix([13, 14, 17], [6, 6, 9])}"/></linearGradient>
      <linearGradient id="${id}pl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c1}" stop-opacity="${vac ? 0.55 : 0.85}"/><stop offset="${vac ? 0.4 : 0.6}" stop-color="${c1}" stop-opacity="${vac ? 0.18 : 0.4}"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4e4e7"/><stop offset=".5" stop-color="#9a9aa3"/><stop offset="1" stop-color="#4a4a52"/></linearGradient>
      <filter id="${id}bp" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="${(0.18 * re * k).toFixed(1)}"/></filter>
      <filter id="${id}bd" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(0.05 * re * k).toFixed(1)}"/></filter></defs>
      <rect width="${W}" height="${H}" fill="url(#${id}sk)"/><g stroke="rgba(255,255,255,${(0.035 * (1 - f)).toFixed(3)})" stroke-width="1">${grid}</g>${stars}
      <polygon points="${up} ${dn}" fill="url(#${id}pl)" filter="url(#${id}bp)"/>${dia}
      <path d="${wall(1)}" fill="none" stroke="url(#${id}st)" stroke-width="${Math.max(4, 0.22 * k)}" stroke-linecap="round"/>
      <path d="${wall(-1)}" fill="none" stroke="url(#${id}st)" stroke-width="${Math.max(4, 0.22 * k)}" stroke-linecap="round"/>
      <rect x="${X(-0.35)}" y="${Y(rc + 0.25)}" width="${0.35 * k}" height="${2 * (rc + 0.25) * k}" rx="3" fill="#5a5a63"/>`;
  }

  async function validation() {
    const rows = await Promise.all(presets.map(async (e) => {
      const { id, name, vehicle, published_isp_vacuum_s: pv, published_isp_sea_level_s: ps, ...b } = e;
      try { return { e, r: await api("/thrust/simulate", b) }; } catch (err) { return { e }; }
    }));
    let worst = 0;
    const err = (m, p) => { if (!p || !m) return "<td>–</td>"; const d = (m / p - 1) * 100; worst = Math.max(worst, Math.abs(d)); return `<td class="${Math.abs(d) <= 3 ? "ok" : ""}">${d >= 0 ? "+" : "−"}${fmt(Math.abs(d), 1)}%</td>`; };
    $("valTbl").innerHTML = `<thead><tr><th class="s-name">Engine</th><th class="s-name val-cycle">Cycle</th><th>Isp vacuum</th><th>Published</th><th>Error</th><th title="Chamber only, vacuum: frozen-composition to shifting-equilibrium expansion. The real nozzle lies between the two.">Chemistry range</th><th>Isp sea level</th><th>Published</th><th>Error</th></tr></thead><tbody>${rows.map(({ e, r }) =>
      `<tr class="pick" data-id="${esc(e.id)}" tabindex="0"><td class="s-name">${esc(e.name)}<span class="veh">${esc(e.vehicle)}</span></td><td class="s-name val-cycle">${CYCLE[e.cycle]}</td>
       <td>${r ? fmt(r.isp_vacuum_s, 1) : "–"}</td><td>${fmt(e.published_isp_vacuum_s, 1)}</td>${err(r && r.isp_vacuum_s, e.published_isp_vacuum_s)}
       <td>${r && r.chamber.isp_vacuum_frozen_s ? `${fmt(r.chamber.isp_vacuum_frozen_s, 0)}–${fmt(r.chamber.isp_vacuum_s, 0)}` : "–"}</td>
       <td>${r && r.isp_sea_level_s > 0 ? fmt(r.isp_sea_level_s, 1) : "–"}</td><td>${e.published_isp_sea_level_s ? fmt(e.published_isp_sea_level_s, 1) : "–"}</td>${err(r && r.isp_sea_level_s > 0 && r.isp_sea_level_s, e.published_isp_sea_level_s)}</tr>`).join("")}</tbody>`;
    $("worstErr").innerHTML = `${fmt(worst, 1)}<span class="hero-stat-unit">%</span>`;
    $("valTbl").querySelectorAll("tr.pick").forEach((tr) => {
      const go = () => { loadPreset(presets.find((e) => e.id === tr.dataset.id)); $("console").scrollIntoView({ behavior: "smooth" }); };
      tr.addEventListener("click", go); tr.addEventListener("keydown", (ev) => ev.key === "Enter" && go());
    });
  }

  function navMenu() {
    const burger = $("navToggle"), nav = $("missionNav");
    const setOpen = (o) => { nav.classList.toggle("open", o); burger.setAttribute("aria-expanded", o ? "true" : "false"); };
    burger.addEventListener("click", (e) => { e.stopPropagation(); setOpen(!nav.classList.contains("open")); });
    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
    document.addEventListener("click", (e) => { if (nav.classList.contains("open") && !nav.contains(e.target) && e.target !== burger) setOpen(false); });
  }

  async function boot() {
    navMenu();
    try {
      [cat, presets] = await Promise.all([api("/thrust/propellants"), api("/thrust/presets")]);
    } catch (e) {
      $("apiStatus").textContent = "Offline"; $("apiStatus").className = "status-pill err";
      $("limitBanner").innerHTML = `<div class="limit warning"><b>Offline</b><span>The solver could not be reached. Reload to try again.</span></div>`;
      return;
    }
    $("propellants").innerHTML = cat.pairs.map((p) => `<option value="${esc(p.id)}">${esc(PROP_LABEL(p.id))} · ${esc(p.oxidiser)} and ${esc(p.fuel)}</option>`).join("");
    $("presets").innerHTML = presets.map((e) => `<button type="button" class="preset" data-id="${esc(e.id)}">${esc(e.name)}</button>`).join("");
    $("presets").querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => loadPreset(presets.find((e) => e.id === btn.dataset.id))));
    $("propellants").addEventListener("change", () => { custom(); setPropellant($("propellants").value); solve(); });
    ["cycle", "of", "pc", "eps", "thrust"].forEach((id) => $(id).addEventListener("input", () => { custom(); solve(); }));
    ["alt", "etap"].forEach((id) => $(id).addEventListener("input", solve));
    $("etac").addEventListener("input", () => { touched.etac = true; solve(); });
    $("tit").addEventListener("input", () => { touched.tit = true; solve(); });
    $("resetAdv").addEventListener("click", () => { touched = { etac: false, tit: false }; $("etap").value = 0.7; solve(); });
    document.querySelectorAll(".seg-tabs button").forEach((btn) => btn.addEventListener("click", () => { setAt(btn.dataset.at); custom(); solve(); }));
    document.querySelectorAll("#chartTabs .chart-tab").forEach((btn) => btn.addEventListener("click", () => {
      chartMode = btn.dataset.chart;
      document.querySelectorAll("#chartTabs .chart-tab").forEach((x) => x.classList.toggle("is-active", x === btn));
      drawChart();
    }));
    $("etac").value = 0.97; $("tit").value = 950;
    if (window.ThrustCFD) {
      cfd = window.ThrustCFD.create($("cfd"));
      window.thrustCfd = cfd; // handle for debugging from the console
      if (cfd) {
        ["cfdWrap", "cfdStats", "cfdPlay", "cfdRestart"].forEach((id) => { $(id).hidden = false; });
        $("plumeLive").hidden = true;
        cfd.onStats = cfdStats;
        $("cfdRestart").addEventListener("click", () => { cfd.restart(); setPlayBtn(true); });
        $("cfdPlay").addEventListener("click", () => { if (cfd.isRunning()) { cfd.pause(); setPlayBtn(false); } else { if (cfd.state() && cfd.state().done) cfd.restart(); else cfd.play(); setPlayBtn(true); } });
      }
    }
    const ro = new ResizeObserver(() => { if (cfd) cfd.resize(); if (!last) return; drawPlume($("plume"), last.b, last.r.chamber, last.r.ambient_pressure_Pa, last.b.altitude_m / 1000); drawHero(); drawChart(); });
    ["plume", "chart", "cfdWrap"].forEach((id) => ro.observe($(id)));
    loadPreset(presets.find((e) => e.id === "merlin1d") || presets[0]);
    validation();
  }
  boot();
}
