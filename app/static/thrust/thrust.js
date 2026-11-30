/* ThrustLab console: a live client on the ThrustLab solver (/thrust/simulate, /thrust/sweep).
   Every number on the page comes back from the server; this file only gathers inputs and draws. SI throughout. */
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
  const pAmb = (km) => (km <= 11 ? 101325 * (1 - 0.0065 * km * 1000 / 288.15) ** 5.2559 : km <= 25 ? 22632 * Math.exp(-(km - 11) * 1000 / 6341.6) : 2549 * Math.exp(-(km - 25) / 7));

  let cat = null, presets = [], at = "sea_level", touched = { etac: false, tit: false }, presetId = null, last = null, ctl = null, sweepKey = "", lastSweep = null;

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

  function labels() {
    const b = inputs();
    $("ofv").textContent = fmt(b.mixture_ratio, 2);
    $("pcv").textContent = `${fmt(b.chamber_pressure_Pa / 1e6, b.chamber_pressure_Pa < 1e7 ? 2 : 1)} MPa`;
    $("epsv").textContent = fmt(b.area_ratio, b.area_ratio < 20 ? 1 : 0);
    const km = +$("alt").value;
    $("altv").textContent = km >= 100 ? "vacuum" : `${fmt(km, km < 10 ? 1 : 0)} km`;
    $("etacv").textContent = touched.etac ? fmt(+$("etac").value, 3) : "default";
    $("etapv").textContent = fmt(+$("etap").value, 2);
    $("titv").textContent = touched.tit ? `${fmt(+$("tit").value)} K` : "default";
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
  const markPresets = () => [...$("presets").children].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === presetId)));
  function setAt(v) { at = v; document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.at === v))); }

  let timer = 0;
  function solve() {
    labels();
    clearTimeout(timer);
    timer = setTimeout(run, 120);
  }

  async function run() {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    const b = inputs();
    try {
      const r = await api("/thrust/simulate", b, ctl.signal);
      last = { r, b };
      $("apiStatus").textContent = "Live"; $("apiStatus").className = "pill ok";
      render(r, b);
      const key = [b.propellants, b.cycle, Math.round(b.chamber_pressure_Pa), b.area_ratio.toFixed(2), b.thrust_N, at, b.eta_cstar, b.turbine_inlet_K, b.pump_efficiency].join("|");
      if (key !== sweepKey) { sweepKey = key; sweep(b, key); } else drawSweep();
    } catch (err) {
      if (err.name === "AbortError") return;
      const st = $("state"); st.className = "state err"; st.textContent = err.message;
    }
  }

  function render(r, b) {
    const ch = r.chamber, c = r.cycle;
    $("ispHere").innerHTML = r.isp_here_s > 0 ? `${fmt(r.isp_here_s, 1)}<small>s</small>` : `none<small>no net thrust here</small>`;
    const pe = ch.exit_pressure_Pa, pa = r.ambient_pressure_Pa, ratio = pe / Math.max(pa, 1e-9), st = $("state");
    st.className = "state" + (r.separated_here ? " warn" : "");
    st.textContent = r.separated_here ? "Separation risk: exit pressure is under 40% of ambient (Summerfield). The rule is conservative, but flow may break away inside the bell, so treat these figures with care."
      : pa < 1 ? "Vacuum: the jet leaves the bell above ambient pressure and blooms outward."
      : ratio > 1.15 ? "Underexpanded: the jet leaves above ambient pressure and keeps expanding outside the bell. A bigger nozzle would gain Isp here."
      : ratio < 0.87 ? "Overexpanded: the outside air squeezes the jet and shock diamonds form. A smaller nozzle would gain Isp here."
      : "Ideally expanded: exit pressure matches the outside air, the best Isp this nozzle can give at this altitude.";
    const rows = [
      ["Isp vacuum", `${fmt(r.isp_vacuum_s, 1)} s`], ["Isp sea level", r.isp_sea_level_s > 0 ? `${fmt(r.isp_sea_level_s, 1)} s` : "none"],
      ["Thrust here", `${fmt(r.thrust_here_N / 1000, 0)} kN`], ["Thrust vacuum", `${fmt(r.thrust_vacuum_N / 1000, 0)} kN`],
      ["Propellant flow", `${fmt(r.mass_flow_kg_s, 1)} kg/s`], ["Chamber temperature", `${fmt(ch.chamber_temperature_K)} K`],
      ["c*", `${fmt(ch.cstar_m_s)} m/s`], ["c* efficiency", fmt(ch.cstar_efficiency, 3)],
      ["Exit pressure", `${fmt(pe / 1000, pe < 1e4 ? 2 : 1)} kPa`], ["Exit Mach", fmt(ch.exit_mach, 2)],
      ["Throat diameter", `${fmt(ch.throat_diameter_m * 1000)} mm`], ["Exit diameter", `${fmt(ch.exit_diameter_m * 1000)} mm`],
      ["Best area ratio at sea level", ch.ideal_area_ratio_sea_level ? fmt(ch.ideal_area_ratio_sea_level, 1) : "–"], ["Bulk propellant density", `${fmt(ch.bulk_density_kg_m3)} kg/m³`],
    ];
    $("grid").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    renderCycle(r, b);
    drawAlt(r);
    drawPlume(b, ch, pa);
    $("standCap").textContent = `${presetId ? presets.find((e) => e.id === presetId).name + " · " : ""}${PROP_LABEL(b.propellants)} · ${b.altitude_m >= 1e5 ? "vacuum" : fmt(b.altitude_m / 1000, 1) + " km"}`;
  }

  function renderCycle(r, b) {
    const c = r.cycle, note = $("cycleNote");
    $("cycleTitle").textContent = `Engine cycle: ${CYCLE[b.cycle]}`;
    if (!c) { note.className = "note err"; note.textContent = r.cycle_error; $("cycleTbl").innerHTML = ""; return; }
    note.className = "note";
    note.textContent = c.cycle === "pressure_fed" ? `No pumps: the tanks themselves must hold ${fmt(c.tank_pressure_fuel_Pa / 1e6, 2)} MPa.${c.warning ? " " + c.warning : ""}`
      : c.gas_generator_fraction ? `The gas generator burns ${fmt(c.gas_generator_fraction * 100, 1)}% of the propellant to drive the turbopump and dumps it at ${fmt(c.dump_isp_s)} s, which costs the engine Isp.`
      : "Every kilogram of turbine gas goes on into the chamber, so nothing is thrown away; the pumps must reach the turbine inlet pressure instead.";
    const t = c.turbines.map((x) => `<tr><td>Turbine, drives ${esc(x.drives)}</td><td class="n">${fmt(x.inlet_K)} K</td><td class="n">${fmt(x.pressure_ratio, 2)}</td><td class="n">${fmt(x.power_W / 1e6, 2)} MW</td></tr>`).join("");
    const pumps = c.pump_discharge_ox_Pa ? `<tr><td>Pump outlet, oxidiser / fuel</td><td></td><td></td><td class="n">${fmt(c.pump_discharge_ox_Pa / 1e6, 1)} / ${fmt(c.pump_discharge_fuel_Pa / 1e6, 1)} MPa</td></tr>` : "";
    $("cycleTbl").innerHTML = t || pumps ? `<thead><tr><th></th><th class="n">Inlet</th><th class="n">Pressure ratio</th><th class="n">Power</th></tr></thead><tbody>${t}${pumps}
      <tr><td>Engine mixture ratio</td><td></td><td></td><td class="n">${fmt(c.engine_mixture_ratio, 2)}</td></tr></tbody>` : "";
  }

  // line chart in an svg sized to its box; series: [{pts:[[x,y]], color, label}]
  function chart(box, series, { xlab, ylab, xfmt = (v) => fmt(v), mark = null, y2 = null }) {
    const W = box.clientWidth, H = box.clientHeight; if (!W) return;
    const m = { l: 44, r: y2 ? 52 : 14, t: 10, b: 30 };
    const all = series.flatMap((s) => s.pts).filter((p) => isFinite(p[1]));
    if (!all.length) { box.innerHTML = ""; return; }
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.12 || 5; y0 -= pad; y1 += pad;
    const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const ticks = (a, b, n) => { const s = Math.pow(10, Math.floor(Math.log10((b - a) / n))), st = [1, 2, 5, 10].map((k) => k * s).find((k) => (b - a) / k <= n) || s; const out = []; for (let v = Math.ceil(a / st) * st; v <= b; v += st) out.push(+v.toFixed(6)); return out; };
    let g = "";
    ticks(y0, y1, W < 520 ? 4 : 5).forEach((v) => { g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.07)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`; });
    ticks(x0, x1, W < 520 ? 4 : 6).forEach((v) => { g += `<text x="${X(v)}" y="${H - m.b + 16}" text-anchor="middle">${xfmt(v)}</text>`; });
    g += `<text x="${W - m.r}" y="${H - 2}" text-anchor="end">${xlab}</text><text x="${m.l}" y="${m.t - 0}" dy="-0" text-anchor="start" fill="var(--text-3)"></text>`;
    if (mark != null) g += `<line x1="${X(mark)}" x2="${X(mark)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--accent-line)" stroke-dasharray="3 4"/>`;
    series.forEach((s) => {
      const p = s.pts.filter((q) => isFinite(q[1]));
      if (p.length > 1) g += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" points="${p.map((q) => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(" ")}"/>`;
      const e = p[p.length - 1]; if (e && s.label) g += `<text x="${Math.min(X(e[0]), W - m.r) - 4}" y="${Y(e[1]) - 8}" text-anchor="end" fill="${s.color}" style="paint-order:stroke;stroke:var(--surface);stroke-width:4px">${s.label}</text>`;
      (s.dots || []).forEach((d) => { g += `<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="4" fill="${s.color}"/>`; });
    });
    g += `<text x="${m.l}" y="${m.t + 10}" text-anchor="start" style="paint-order:stroke;stroke:var(--surface);stroke-width:4px">${ylab}</text>`;
    box.innerHTML = `<svg>${g}</svg>`;
  }

  function drawAlt(r) {
    const c = r.altitude_curve;
    chart($("altChart"), [{ pts: c.map((p) => [p.altitude_m / 1000, p.isp_s]), color: "var(--accent-strong)", label: "" }],
      { xlab: "altitude, km", ylab: "Isp, s", mark: Math.min(100, r.ambient_pressure_Pa < 1 ? 100 : +$("alt").value) });
  }

  async function sweep(b, key) {
    const p = cat.pairs.find((x) => x.id === b.propellants), [lo, hi] = p.mixture_ratio, n = 18;
    const values = Array.from({ length: n }, (_, i) => +(lo + ((hi - lo) * i) / (n - 1)).toFixed(3));
    try {
      const s = await api("/thrust/sweep", { base: b, parameter: "mixture_ratio", values });
      if (sweepKey !== key) return;
      lastSweep = { s, b }; drawSweep();
    } catch (e) { if (sweepKey === key) { lastSweep = null; $("ofChart").innerHTML = ""; } }
  }

  function drawSweep() {
    if (!lastSweep) return;
    const { s, b } = lastSweep;
    {
      const ok = s.points.filter((q) => q.ok);
      const vac = ok.map((q) => [q.value, q.isp_vacuum_s]), sl = ok.map((q) => [q.value, q.isp_sea_level_s > 0 ? q.isp_sea_level_s : NaN]);
      const best = vac.reduce((a, q) => (q[1] > a[1] ? q : a), [0, -1]);
      $("sweepTitle").textContent = `Isp against mixture ratio · best in vacuum near O/F ${fmt(best[0], 1)}`;
      chart($("ofChart"), [{ pts: vac, color: "var(--accent-strong)", label: "vacuum", dots: [best] }, { pts: sl, color: "var(--pub)", label: "sea level" }],
        { xlab: "O/F", ylab: "Isp, s", xfmt: (v) => fmt(v, 1), mark: last ? last.b.mixture_ratio : b.mixture_ratio });
    }
  }

  function drawPlume(b, ch, pa) {
    const svg = $("plume"), W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const eps = b.area_ratio, re = Math.sqrt(eps), rc = Math.sqrt(3), lc = 3.2, lconv = 1.4, h = b.altitude_m / 1000;
    const lb = (0.8 * (re - 1)) / Math.tan((15 * Math.PI) / 180), L = lc + lconv + lb;
    const k = Math.min((W * 0.5) / L, (H * 0.6) / (2 * Math.max(re, rc))), x0 = W * 0.06, cy = H * 0.5;
    const X = (u) => x0 + u * k, Y = (v) => cy - v * k, xt = lc + lconv, xe = L;
    const wall = (s) => { const tn = (32 * Math.PI) / 180, te = (8 * Math.PI) / 180, bx = xt + 0.25, by = 1 + 0.25 * Math.tan(tn);
      const qx = (by - re + xe * Math.tan(te) - bx * Math.tan(tn)) / (Math.tan(te) - Math.tan(tn)), qy = by + (qx - bx) * Math.tan(tn);
      return `M${X(0)},${Y(s * rc)} L${X(lc)},${Y(s * rc)} C${X(lc + 0.6)},${Y(s * rc)} ${X(xt - 0.5)},${Y(s)} ${X(xt)},${Y(s)} Q${X(xt + 0.18)},${Y(s)} ${X(bx)},${Y(s * by)} Q${X(qx)},${Y(s * qy)} ${X(xe)},${Y(s * re)}`; };
    const f = Math.min(1, h / 60), mix = (a, c) => `rgb(${a.map((v, i) => Math.round(v * (1 - f) + c[i] * f)).join(",")})`;
    const [c1, c2] = PLUME[b.propellants] || PLUME["LOX/RP1"];
    const pr = ch.exit_pressure_Pa / Math.max(pa, 1e-6), vac = pa < 5, Me = ch.exit_mach;
    const ang = vac ? 0 : Math.max(-0.25, Math.min(0.55, 0.22 * Math.log(pr)));
    const cell = 0.9 * re * Math.sqrt(Math.sqrt(Math.max(0.2, Me * Me - 1)));
    const pts = [], len = (W - X(xe)) / k + 2;
    for (let i = 0; i <= 60; i++) { const u = (i / 60) * len;
      const mean = vac ? re * (1 + 1.3 * Math.tanh(u / (2.5 * re))) : re * (1 + 0.9 * Math.tanh((u * Math.tan(ang)) / re));
      const wob = vac ? 0 : re * 0.12 * Math.min(1, Math.abs(Math.log(pr))) * Math.cos((2 * Math.PI * u) / cell);
      pts.push([u, Math.max(re * 0.35, mean + wob)]); }
    const x1 = xe - 0.35 * re, up = pts.map(([u, v]) => `${X(x1 + u)},${Y(v * 0.97)}`).join(" "), dn = pts.slice().reverse().map(([u, v]) => `${X(x1 + u)},${Y(-v * 0.97)}`).join(" ");
    let dia = "";
    if (!vac && Math.abs(Math.log(pr)) > 0.05) for (let j = 0; j < 6; j++) { const u = cell * (j + 0.6); if (X(xe + u) > W) break;
      const w = re * 0.42 * 0.85 ** j, hg = cell * 0.3;
      dia += `<path d="M${X(xe + u - hg)},${Y(0)} L${X(xe + u)},${Y(w)} L${X(xe + u + hg)},${Y(0)} L${X(xe + u)},${Y(-w)}Z" fill="${c2}" filter="url(#bd)" opacity="${(0.9 * 0.8 ** j).toFixed(2)}"/>`; }
    const stars = h > 30 ? Array.from({ length: 50 }, (_, i) => `<circle cx="${(((i * 2654435761) % 1000) / 1000 * W).toFixed(1)}" cy="${(((i * 40503) % 997) / 997 * H).toFixed(1)}" r="${i % 7 ? 0.8 : 1.4}" fill="#fff" opacity="${(Math.min(1, (h - 30) / 40) * 0.8).toFixed(2)}"/>`).join("") : "";
    svg.innerHTML = `<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix([92, 120, 205], [4, 3, 10])}"/><stop offset="1" stop-color="${mix([196, 196, 236], [14, 10, 26])}"/></linearGradient>
      <linearGradient id="pl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c1}" stop-opacity="${vac ? 0.55 : 0.85}"/><stop offset="${vac ? 0.4 : 0.6}" stop-color="${c1}" stop-opacity="${vac ? 0.18 : 0.4}"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></linearGradient>
      <linearGradient id="st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2ddea"/><stop offset=".5" stop-color="#958fa2"/><stop offset="1" stop-color="#4c4757"/></linearGradient>
      <filter id="bp" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="${(0.18 * re * k).toFixed(1)}"/></filter>
      <filter id="bd" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(0.05 * re * k).toFixed(1)}"/></filter></defs>
      <rect width="${W}" height="${H}" fill="url(#sk)"/>${stars}
      <polygon points="${up} ${dn}" fill="url(#pl)" filter="url(#bp)"/>${dia}
      <path d="${wall(1)}" fill="none" stroke="url(#st)" stroke-width="${Math.max(4, 0.22 * k)}" stroke-linecap="round"/>
      <path d="${wall(-1)}" fill="none" stroke="url(#st)" stroke-width="${Math.max(4, 0.22 * k)}" stroke-linecap="round"/>
      <rect x="${X(-0.35)}" y="${Y(rc + 0.25)}" width="${0.35 * k}" height="${2 * (rc + 0.25) * k}" rx="3" fill="#6f6a7c"/>`;
  }

  async function validation() {
    const rows = await Promise.all(presets.map(async (e) => {
      const { id, name, vehicle, published_isp_vacuum_s: pv, published_isp_sea_level_s: ps, ...b } = e;
      try { const r = await api("/thrust/simulate", b); return { e, r }; } catch (err) { return { e, err }; }
    }));
    let worst = 0;
    const err = (m, p) => { if (!p || !m) return "<td class=\"n\">–</td>"; const d = (m / p - 1) * 100; worst = Math.max(worst, Math.abs(d)); return `<td class="n ${Math.abs(d) <= 3 ? "good" : ""}">${d >= 0 ? "+" : "−"}${fmt(Math.abs(d), 1)}%</td>`; };
    $("valTbl").innerHTML = `<thead><tr><th>Engine</th><th class="cyc">Cycle</th><th class="n">Isp vacuum</th><th class="n">Published</th><th class="n">Error</th><th class="n">Isp sea level</th><th class="n">Published</th><th class="n">Error</th></tr></thead><tbody>${rows.map(({ e, r }) =>
      `<tr class="pick" data-id="${esc(e.id)}" tabindex="0"><td><b>${esc(e.name)}</b><br><span class="note">${esc(e.vehicle)}</span></td><td class="cyc">${CYCLE[e.cycle]}</td>
       <td class="n">${r ? fmt(r.isp_vacuum_s, 1) : "–"}</td><td class="n">${fmt(e.published_isp_vacuum_s, 1)}</td>${err(r && r.isp_vacuum_s, e.published_isp_vacuum_s)}
       <td class="n">${r && r.isp_sea_level_s > 0 ? fmt(r.isp_sea_level_s, 1) : "–"}</td><td class="n">${e.published_isp_sea_level_s ? fmt(e.published_isp_sea_level_s, 1) : "–"}</td>${err(r && r.isp_sea_level_s > 0 && r.isp_sea_level_s, e.published_isp_sea_level_s)}</tr>`).join("")}</tbody>`;
    $("worstErr").textContent = `${fmt(worst, 1)}%`;
    $("valTbl").querySelectorAll("tr.pick").forEach((tr) => {
      const go = () => { loadPreset(presets.find((e) => e.id === tr.dataset.id)); window.scrollTo({ top: $("form").getBoundingClientRect().top + scrollY - 80, behavior: "smooth" }); };
      tr.addEventListener("click", go); tr.addEventListener("keydown", (ev) => ev.key === "Enter" && go());
    });
  }

  async function boot() {
    try {
      [cat, presets] = await Promise.all([api("/thrust/propellants"), api("/thrust/presets")]);
    } catch (e) { $("apiStatus").textContent = "Offline"; $("apiStatus").className = "pill err"; $("state").textContent = "The solver could not be reached. Reload to try again."; return; }
    $("propellants").innerHTML = cat.pairs.map((p) => `<option value="${esc(p.id)}">${esc(PROP_LABEL(p.id))} · ${esc(p.oxidiser)} and ${esc(p.fuel)}</option>`).join("");
    $("presets").innerHTML = presets.map((e) => `<button type="button" data-id="${esc(e.id)}" aria-pressed="false">${esc(e.name)}</button>`).join("");
    $("presets").querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => loadPreset(presets.find((e) => e.id === btn.dataset.id))));
    $("propellants").addEventListener("change", () => { presetId = null; markPresets(); setPropellant($("propellants").value); solve(); });
    ["cycle", "of", "pc", "eps", "thrust"].forEach((id) => $(id).addEventListener("input", () => { presetId = null; markPresets(); solve(); }));
    ["alt", "etap"].forEach((id) => $(id).addEventListener("input", solve));
    $("etac").addEventListener("input", () => { touched.etac = true; solve(); });
    $("tit").addEventListener("input", () => { touched.tit = true; solve(); });
    $("resetAdv").addEventListener("click", () => { touched = { etac: false, tit: false }; $("etap").value = 0.7; solve(); });
    document.querySelectorAll(".seg button").forEach((btn) => btn.addEventListener("click", () => { setAt(btn.dataset.at); presetId = null; markPresets(); solve(); }));
    $("form").addEventListener("submit", (e) => e.preventDefault());
    $("etac").value = 0.97; $("tit").value = 950;
    const ro = new ResizeObserver(() => { if (last) { drawPlume(last.b, last.r.chamber, last.r.ambient_pressure_Pa); drawAlt(last.r); } drawSweep(); });
    ro.observe($("plume")); ro.observe($("altChart")); ro.observe($("ofChart"));
    loadPreset(presets.find((e) => e.id === "merlin1d") || presets[0]);
    validation();
  }
  boot();
}
