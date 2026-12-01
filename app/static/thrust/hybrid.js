/* ThrustLab console, hybrid motors: a client on POST /thrust/hybrid. Every number comes from the server; this file
   gathers the oxidiser, grain and nozzle, and draws the thrust and mixture-ratio curves and the port opening. */
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const u = (s) => `<span class="u">${s}</span>`;
  const force = (N) => (N >= 1e6 ? [fmt(N / 1e6, 2), "MN"] : N >= 1e3 ? [fmt(N / 1e3, N >= 1e5 ? 0 : 2), "kN"] : [fmt(N, 0), "N"]);
  const impulse = (I) => (I >= 1e6 ? [fmt(I / 1e6, 2), "MN·s"] : I >= 1e3 ? [fmt(I / 1e3, 1), "kN·s"] : [fmt(I, 0), "N·s"]);
  const mass = (kg) => (kg >= 1e3 ? [fmt(kg / 1e3, 2), "t"] : kg >= 1 ? [fmt(kg, 2), "kg"] : [fmt(kg * 1e3, 0), "g"]);

  let ncfd = null;
  let cat = null, presets = [], presetId = null, last = null, timer = 0, ctl = null, play = false, t = 0, raf = 0, lastNow = 0, mode = "f";

  async function api(path, body, signal) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : (j.detail && j.detail[0] && j.detail[0].msg) || `Request failed (${r.status})`);
    return j;
  }

  window.addEventListener("thrust:family", (e) => { if (e.detail === "hybrid") { if (!cat) boot(); else if (last) draw(); } });

  const mm = (id) => +$(id).value / 1000;
  const body = () => ({
    propellants: $("hPair").value, ox_mass_flow_kg_s: +$("hMox").value, ox_mass_kg: +$("hOx").value,
    port_diameter_m: mm("hPort"), grain_outer_diameter_m: mm("hOD"), grain_length_m: mm("hL"), ports: Math.max(1, Math.min(7, +$("hPorts").value || 1)),
    throat_diameter_m: mm("hDt"), area_ratio: +$("hEps").value, altitude_m: +$("hAlt").value * 1000,
  });
  function loadPreset(g) {
    presetId = g.id;
    $("hPair").value = g.propellants; $("hMox").value = g.ox_mass_flow_kg_s; $("hOx").value = g.ox_mass_kg;
    $("hPort").value = +(g.port_diameter_m * 1000).toFixed(1); $("hOD").value = +(g.grain_outer_diameter_m * 1000).toFixed(1);
    $("hL").value = +(g.grain_length_m * 1000).toFixed(0); $("hPorts").value = g.ports;
    $("hDt").value = +(g.throat_diameter_m * 1000).toFixed(1); $("hEps").value = g.area_ratio; $("hAlt").value = g.altitude_m / 1000;
    foot(); mark(); solve();
  }
  const foot = () => { $("hFoot").textContent = cat.fuels.find((f) => f.id === $("hPair").value)?.source ?? ""; };
  const mark = () => [...$("hPresets").children].forEach((b) => b.classList.toggle("is-active", b.dataset.id === presetId));
  function solve() {
    $("hAltv").textContent = +$("hAlt").value >= 100 ? "vacuum" : `${fmt(+$("hAlt").value, 1)} km`;
    clearTimeout(timer); timer = setTimeout(run, 160);
  }
  async function run() {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    try {
      const b = body(), r = await api("/thrust/hybrid", b, ctl.signal);
      last = { r, b };
      $("hWarn").innerHTML = r.warnings.map((w) => `<div class="limit"><b>Note</b><span>${esc(w)}</span></div>`).join("");
      render();
    } catch (e) {
      if (e.name === "AbortError") return;
      $("hWarn").innerHTML = `<div class="limit warning"><b>Error</b><span>${esc(e.message)}</span></div>`;
    }
  }

  function render() {
    const r = last.r;
    const [I, Iu] = impulse(r.total_impulse_Ns), [Fa, Fu] = force(r.average_thrust_N), [Mf, Mfu] = mass(r.fuel_burned_kg), [Mo, Mou] = mass(r.oxidiser_used_kg);
    const m = [["Total impulse", `${I}${u(Iu)}`, "primary"], ["Burn time", `${fmt(r.burn_time_s, r.burn_time_s < 10 ? 2 : 1)}${u("s")}`], ["Average thrust", `${Fa}${u(Fu)}`],
      ["Peak pressure", `${fmt(r.peak_pressure_Pa / 1e6, 2)}${u("MPa")}`], ["Delivered Isp", `${fmt(r.isp_s, 1)}${u("s")}`], ["Average O/F", fmt(r.average_mixture_ratio, 2)],
      ["Fuel burned", `${Mf}${u(Mfu)}`], ["Oxidiser used", `${Mo}${u(Mou)}`]];
    $("hMetrics").innerHTML = m.map(([k, v, c]) => `<div class="metric ${c || ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
    const F = cat.fuels.find((f) => f.id === r.pair);
    const row = (k, v) => `<div class="row"><span class="rk">${k}</span><span class="rv">${v}</span></div>`;
    $("hRows").innerHTML = [row("Fuel", esc(r.fuel_name)), row("Regression law", `r = ${fmt(F.a * 1000, 3)} mm/s × G_ox^${fmt(F.n, 3)}`),
      row("Mixture ratio, start to end", `${fmt(r.initial_mixture_ratio, 2)} to ${fmt(r.final_mixture_ratio, 2)}`),
      row("Oxidiser flux at ignition", `${fmt(r.initial_flux_kg_m2_s)} kg/m² s`), row("Port diameter, start to end", `${fmt(last.b.port_diameter_m * 1000, 1)} to ${fmt(r.final_port_diameter_m * 1000, 1)} mm`),
      row("Grain at burnout", r.burned_through ? "burned through" : `${mass(r.fuel_left_kg).join(" ")} of fuel left`),
      row("Exit diameter", `${fmt(r.exit_diameter_m * 1000, 1)} mm`), row("Impulse and Isp in vacuum", `${impulse(r.total_impulse_vacuum_Ns).join(" ")} · ${fmt(r.isp_vacuum_s, 1)} s`)].join("");
    $("hTag").textContent = presets.find((p) => p.id === presetId)?.vehicle ?? "Custom motor";
    const n = F.n;
    $("hChartNote").textContent = mode === "f"
      ? "Thrust follows the total flow; as the port opens the fuel flow changes, so chamber pressure and thrust drift with it."
      : `The fuel flow goes as the port diameter to the power 1 − 2n = ${fmt(1 - 2 * n, 2)}: ${n < 0.495 ? "it rises as the port opens, so the mixture gets richer" : n > 0.505 ? "it falls as the port opens, so the mixture gets leaner" : "it holds steady, so the mixture ratio stays where it started"}. The oxidiser flux falls throughout.`;
    t = Math.min(t, r.burn_time_s);
    draw();
    // the nozzle CFD at the peak-pressure instant
    if (ncfd) {
      const pk = r.curve.reduce((a, q) => (q.chamber_pressure_Pa > a.chamber_pressure_Pa ? q : a), r.curve[0]);
      ncfd.run({ area_ratio: last.b.area_ratio, chamber_pressure_Pa: pk.chamber_pressure_Pa, exit_pressure_Pa: pk.exit_pressure_Pa, cstar_m_s: pk.cstar_m_s, throat_diameter_m: last.b.throat_diameter_m, chamber_temperature_K: pk.chamber_temperature_K }, { thrust_N: pk.thrust_N, mdot: last.b.ox_mass_flow_kg_s + pk.fuel_mass_flow_kg_s, isp_s: pk.isp_s, pe: pk.exit_pressure_Pa, ambient_Pa: r.ambient_pressure_Pa }, last.b.altitude_m);
    }
  }

  function chart() {
    const box = $("hChart"), W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    const r = last.r, c = r.curve, m = { l: 52, r: 52, t: 16, b: 30 }, T = r.burn_time_s * 1.04 || 1;
    const A = mode === "f" ? ["thrust_N", r.peak_thrust_N, "var(--accent)"] : ["mixture_ratio", Math.max(...c.map((q) => q.mixture_ratio)), "var(--accent)"];
    const B = mode === "f" ? ["chamber_pressure_Pa", r.peak_pressure_Pa, "var(--c-torque)"] : ["ox_flux_kg_m2_s", Math.max(...c.map((q) => q.ox_flux_kg_m2_s)), "var(--c-torque)"];
    const Am = A[1] * 1.15 || 1, Bm = B[1] * 1.15 || 1;
    const X = (v) => m.l + (v / T) * (W - m.l - m.r), YA = (v) => H - m.b - (v / Am) * (H - m.t - m.b), YB = (v) => H - m.b - (v / Bm) * (H - m.t - m.b);
    const [, fu] = force(r.peak_thrust_N), fk = fu === "MN" ? 1e6 : fu === "kN" ? 1e3 : 1;
    const la = (v) => (mode === "f" ? fmt(v / fk, fk > 1 ? 1 : 0) : fmt(v, 1)), lb = (v) => (mode === "f" ? fmt(v / 1e6, 1) : fmt(v));
    let g = "";
    for (let k = 0; k <= 4; k++) { const a = (Am / 1.15) * k / 4, b2 = (Bm / 1.15) * k / 4;
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${YA(a)}" y2="${YA(a)}" stroke="var(--c-grid)"/><text x="${m.l - 8}" y="${YA(a) + 3}" text-anchor="end">${la(a)}</text><text x="${W - m.r + 8}" y="${YB(b2) + 3}">${lb(b2)}</text>`; }
    for (let k = 0; k <= 5; k++) { const v = (T / 1.04) * k / 5; g += `<text x="${X(v)}" y="${H - m.b + 17}" text-anchor="middle">${fmt(v, v < 10 ? 1 : 0)}</text>`; }
    g += `<text x="${m.l}" y="${m.t - 4}">${mode === "f" ? `THRUST, ${fu.toUpperCase()}` : "O/F"}</text><text x="${W - m.r}" y="${m.t - 4}" text-anchor="end" fill="var(--c-torque)">${mode === "f" ? "PRESSURE, MPA" : "OXIDISER FLUX, KG/M² S"}</text><text x="${W - m.r}" y="${H - 1}" text-anchor="end">TIME, S</text>`;
    const line = (key, Y, col, w) => `<polyline fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" points="${c.map((q) => `${X(q.time_s).toFixed(1)},${Y(q[key]).toFixed(1)}`).join(" ")}"/>`;
    g += line(B[0], YB, B[2], 1.3) + line(A[0], YA, A[2], 1.8);
    g += `<line x1="${X(t)}" x2="${X(t)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line-emphasis)" stroke-dasharray="2 4"/>`;
    box.innerHTML = `<svg>${g}</svg>`;
    $("hChartTitle").textContent = mode === "f" ? "Thrust and chamber pressure" : "Mixture ratio and oxidiser flux";
  }

  function at(tq) {
    const c = last.r.curve;
    if (tq <= 0) return c[0];
    for (let i = 1; i < c.length; i++) if (c[i].time_s >= tq) { const a = c[i - 1], b = c[i], f = (tq - a.time_s) / (b.time_s - a.time_s || 1); const o = {}; for (const k of Object.keys(a)) o[k] = a[k] + (b[k] - a[k]) * f; return o; }
    return c[c.length - 1];
  }

  // long section: injector and oxidiser at the head, the grain with its port, the nozzle; and the cross-section
  function grain() {
    const svg = $("hGrain"), W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const b = last.b, r = last.r, st = at(t), burning = t > 0 && t < r.burn_time_s;
    const R = b.grain_outer_diameter_m / 2, L = b.grain_length_m, rp = st.port_diameter_m / 2;
    const rt = b.throat_diameter_m / 2, re = rt * Math.sqrt(b.area_ratio), Ln = Math.max(1.2 * re, 2.5 * (re - rt)), pre = 0.35 * R, post = 0.5 * R;
    const sideW = W * (W > 640 ? 0.64 : 1);
    const scale = Math.min((sideW - 40) / (pre + L + post + Ln + 0.3 * R), (H - 40) / (2.3 * Math.max(R, re)));
    const ex = Math.max(1, Math.min(4, ((H - 60) / (2.3 * Math.max(R, re))) / scale));
    const X = (x) => 20 + x * scale, Y = (y) => H / 2 - y * scale * ex, caseT = Math.max(2, 0.06 * R * scale * ex);
    const pc = Math.min(1, st.chamber_pressure_Pa / r.peak_pressure_Pa), k0 = 0.3 + 0.7 * pc;
    const glow = burning ? `rgb(${Math.round(11 + 244 * k0)},${Math.round(11 + (150 + 60 * pc - 11) * k0)},${Math.round(18 + (70 * pc - 18) * k0)})` : "#0b0b12";
    const x0 = 0.3 * R, xg0 = x0 + pre, xg1 = xg0 + L, xn = xg1 + post;
    let g = `<defs><linearGradient id="fuel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.propellants.includes("PARAFFIN") ? "#d8cdb0" : "#5d5a55"}"/><stop offset="1" stop-color="${b.propellants.includes("PARAFFIN") ? "#a99d80" : "#3f3c38"}"/></linearGradient></defs>`;
    g += `<rect x="${X(x0)}" y="${Y(R) - caseT}" width="${(xn - x0) * scale}" height="${2 * R * scale * ex + 2 * caseT}" rx="${caseT}" fill="#2a2c33"/>`;
    g += `<rect x="${X(x0)}" y="${Y(R)}" width="${(xn - x0) * scale}" height="${2 * R * scale * ex}" fill="${glow}"/>`;
    // injector plate and the oxidiser feed
    g += `<rect x="${X(x0) - caseT}" y="${Y(R)}" width="${caseT * 1.5}" height="${2 * R * scale * ex}" fill="#9a9aa3"/>`;
    g += `<rect x="${X(0)}" y="${Y(0.18 * R)}" width="${(x0) * scale}" height="${0.36 * R * scale * ex}" fill="#7fb4ff" opacity="${burning ? 0.85 : 0.35}"/>`;
    if (burning) for (let i = 0; i < 3; i++) { const yy = (i - 1) * 0.4 * rp; g += `<line x1="${X(x0 + 0.02 * R)}" x2="${X(xg0 + 0.4 * pre)}" y1="${Y(yy)}" y2="${Y(yy)}" stroke="#bfe0ff" stroke-width="1.2" stroke-dasharray="4 3"/>`; }
    // the grain: a single port drawn in long section (several ports read as their combined opening)
    const rpl = Math.min(R, b.ports > 1 ? Math.sqrt(b.ports) * rp : rp);
    if (rpl < R) {
      g += `<rect x="${X(xg0)}" y="${Y(R)}" width="${L * scale}" height="${(R - rpl) * scale * ex}" fill="url(#fuel)"/>`;
      g += `<rect x="${X(xg0)}" y="${Y(-rpl)}" width="${L * scale}" height="${(R - rpl) * scale * ex}" fill="url(#fuel)"/>`;
    }
    const conv = 0.6 * (R - rt) * scale * Math.min(ex, 1.5), xe = X(xn) + conv + Ln * scale;
    g += `<path d="M${X(xn)},${Y(R)} L${X(xn) + conv},${Y(rt)} L${xe},${Y(re)}" fill="none" stroke="#9a9aa3" stroke-width="${Math.max(2, caseT)}" stroke-linejoin="round"/><path d="M${X(xn)},${Y(-R)} L${X(xn) + conv},${Y(-rt)} L${xe},${Y(-re)}" fill="none" stroke="#9a9aa3" stroke-width="${Math.max(2, caseT)}" stroke-linejoin="round"/>`;
    if (burning) { const pl = Math.min(W - xe - 4, 3 * re * scale); g += `<path d="M${xe},${Y(re * 0.95)} L${xe + pl},${Y(re * 1.4)} L${xe + pl},${Y(-re * 1.4)} L${xe},${Y(-re * 0.95)} Z" fill="${glow}" opacity="0.7"/>`; }
    if (ex > 1.05) g += `<text x="20" y="${H - 8}" font-size="10" font-family="JetBrains Mono, monospace" fill="rgba(244,244,245,0.45)">LONG SECTION · RADIAL SCALE ×${fmt(ex, 1)}</text>`;
    if (W > 640) {
      const ccx = W * 0.82, ccy = H / 2, k = Math.min(W * 0.16, H * 0.42) / R;
      g += `<circle cx="${ccx}" cy="${ccy}" r="${R * k + caseT}" fill="#2a2c33"/><circle cx="${ccx}" cy="${ccy}" r="${R * k}" fill="url(#fuel)"/>`;
      const N = b.ports, rmax = N === 1 ? R : R / (1 + 1 / Math.sin(Math.PI / N)), dc = N === 1 ? 0 : R - rmax;
      for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N - Math.PI / 2; g += `<circle cx="${ccx + dc * k * Math.cos(a)}" cy="${ccy + dc * k * Math.sin(a)}" r="${Math.min(rp, rmax) * k}" fill="${glow}"/>`; }
      g += `<text x="${ccx}" y="${ccy + R * k + caseT + 16}" text-anchor="middle" font-size="10" font-family="JetBrains Mono, monospace" fill="rgba(244,244,245,0.5)">${N === 1 ? "SINGLE PORT" : `${N} PORTS`} · CROSS-SECTION</text>`;
    }
    svg.innerHTML = g;
    $("hTime").textContent = `t = ${fmt(Math.min(t, r.burn_time_s), r.burn_time_s < 10 ? 2 : 1)} s · O/F ${fmt(st.mixture_ratio, 2)} · Pc ${fmt(st.chamber_pressure_Pa / 1e6, 2)} MPa`;
    $("hNote").textContent = `Oxidiser flux ${fmt(st.ox_flux_kg_m2_s)} kg/m² s through the port; the fuel surface regresses at ${fmt(st.regression_rate_m_s * 1000, 2)} mm/s and feeds ${fmt(st.fuel_mass_flow_kg_s, st.fuel_mass_flow_kg_s < 10 ? 3 : 1)} kg/s of fuel.`;
    $("hScrub").value = Math.round((Math.min(t, r.burn_time_s) / r.burn_time_s) * 1000);
  }

  function draw() { if (!last) return; chart(); grain(); }
  function loop(now) {
    raf = 0;
    if (!play || !last) return;
    const dt = lastNow ? (now - lastNow) / 1000 : 0;
    lastNow = now;
    t += (dt * last.r.burn_time_s) / 6;
    if (t >= last.r.burn_time_s) { t = last.r.burn_time_s; play = false; $("hPlay").innerHTML = "&#9654;"; }
    draw();
    if (play) raf = requestAnimationFrame(loop);
  }

  async function boot() {
    try {
      [cat, presets] = await Promise.all([api("/thrust/hybrid/fuels"), api("/thrust/hybrid/presets")]);
    } catch (e) { $("hWarn").innerHTML = `<div class="limit warning"><b>Offline</b><span>The solver could not be reached.</span></div>`; return; }
    $("hPair").innerHTML = cat.fuels.map((f) => `<option value="${esc(f.id)}">${esc(f.id.replace("PARAFFIN", "paraffin"))} · ${esc(f.name)}</option>`).join("");
    $("hPresets").innerHTML = presets.map((p) => `<button type="button" class="preset" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join("");
    $("hPresets").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => loadPreset(presets.find((p) => p.id === b.dataset.id))));
    ["hMox", "hOx", "hPort", "hOD", "hL", "hPorts", "hDt", "hEps", "hAlt"].forEach((id) => $(id).addEventListener("input", () => { presetId = null; mark(); solve(); }));
    $("hPair").addEventListener("change", () => { presetId = null; mark(); foot(); solve(); });
    $("hTabs").querySelectorAll(".chart-tab").forEach((b) => b.addEventListener("click", () => {
      mode = b.dataset.c; $("hTabs").querySelectorAll(".chart-tab").forEach((x) => x.classList.toggle("is-active", x === b)); if (last) render();
    }));
    $("hPlay").addEventListener("click", () => {
      if (!last) return; play = !play; if (play && t >= last.r.burn_time_s) t = 0;
      $("hPlay").innerHTML = play ? "&#10074;&#10074;" : "&#9654;"; lastNow = 0; if (play && !raf) raf = requestAnimationFrame(loop);
    });
    $("hScrub").addEventListener("input", () => { if (!last) return; play = false; $("hPlay").innerHTML = "&#9654;"; t = (+$("hScrub").value / 1000) * last.r.burn_time_s; draw(); });
    new ResizeObserver(() => draw()).observe($("hGrain"));
    ncfd = window.NozzleCFD && window.NozzleCFD.mount($("hCfd"));
    $("hCfdAgain").addEventListener("click", () => ncfd && ncfd.again());
    loadPreset(presets.find((p) => p.id === "paraffin-uni") || presets[0]);
  }
}
