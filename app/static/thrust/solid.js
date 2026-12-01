/* ThrustLab console, solid motors: a client on POST /thrust/solid. Every number comes from the server; this file
   switches the console between engine families, gathers the grain and nozzle, and draws the thrust curve and the
   grain burning back. */
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const u = (s) => `<span class="u">${s}</span>`;
  const force = (N) => (N >= 1e6 ? [fmt(N / 1e6, 2), "MN"] : N >= 1e3 ? [fmt(N / 1e3, N >= 1e5 ? 0 : 2), "kN"] : [fmt(N, 0), "N"]);
  const impulse = (I) => (I >= 1e6 ? [fmt(I / 1e6, I >= 1e8 ? 0 : 1), "MN·s"] : I >= 1e3 ? [fmt(I / 1e3, 2), "kN·s"] : [fmt(I, 0), "N·s"]);
  const mass = (kg) => (kg >= 1e3 ? [fmt(kg / 1e3, 1), "t"] : kg >= 1 ? [fmt(kg, 2), "kg"] : [fmt(kg * 1e3, 0), "g"]);
  const isa = (km) => (km <= 11 ? 101325 * (1 - (0.0065 * km * 1000) / 288.15) ** 5.2559 : km <= 25 ? 22632 * Math.exp((-(km - 11) * 1000) / 6341.6) : 2549 * Math.exp(-(km - 25) / 7));
  void isa;

  let ncfd = null;
  let cat = null, presets = [], presetId = null, segs = null, last = null, timer = 0, ctl = null, play = false, t = 0, raf = 0, lastNow = 0;

  async function api(path, body, signal) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : (j.detail && j.detail[0] && j.detail[0].msg) || `Request failed (${r.status})`);
    return j;
  }

  // ------------------------------------------------------------ family switch
  let family = "liquid";
  function setFamily(f) {
    family = f;
    document.querySelectorAll(".etype[data-family]").forEach((b) => { const on = b.dataset.family === f; b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", String(on)); });
    for (const k of ["liquid", "solid", "hybrid", "electric"]) {
      if ($(`${k}Controls`)) $(`${k}Controls`).hidden = f !== k;
      if ($(`${k}Results`)) $(`${k}Results`).hidden = f !== k;
    }
    window.dispatchEvent(new CustomEvent("thrust:family", { detail: f }));
    if (f === "solid" && !cat) boot();
    else if (f === "solid" && last) draw();
  }
  document.querySelectorAll(".etype[data-family]").forEach((b) => b.addEventListener("click", () => setFamily(b.dataset.family)));

  // ------------------------------------------------------------ the form
  const mm = (id) => +$(id).value / 1000;
  function formSegment() {
    const kind = $("sKind").value, base = { kind, outer_diameter: mm("sOD"), length: mm("sL"), inhibit_ends: kind === "tube" ? true : $("sInh").checked };
    if (kind === "bates" || kind === "tube") base.core_diameter = mm("sCore");
    if (kind === "star") Object.assign(base, { points: +$("sPts").value, star_outer: mm("sTip"), star_inner: mm("sVal") });
    return base;
  }
  function body() {
    const g = presetId && segs ? null : formSegment();
    return {
      propellant: $("sProp").value,
      segments: segs ?? Array.from({ length: Math.max(1, Math.min(8, +$("sN").value || 1)) }, () => ({ ...g })),
      throat_diameter_m: mm("sDt"), area_ratio: +$("sEps").value,
      divergence: presetId && segs ? presets.find((p) => p.id === presetId).divergence ?? null : null,
      altitude_m: +$("sAlt").value * 1000,
    };
  }
  function showKind() {
    const k = $("sKind").value;
    $("sCoreF").hidden = !(k === "bates" || k === "tube");
    $("sStarF").hidden = k !== "star";
    $("sInhF").hidden = k === "tube" || k === "endburner";
  }
  function fillForm(g) {
    const s0 = g.segments.find((s) => s.kind === "bates") ?? g.segments[0];
    $("sProp").value = g.propellant;
    $("sKind").value = s0.kind; $("sN").value = g.segments.length;
    $("sOD").value = +(s0.outer_diameter * 1000).toFixed(2); $("sL").value = +(s0.length * 1000).toFixed(1);
    $("sCore").value = +((s0.core_diameter || s0.outer_diameter * 0.35) * 1000).toFixed(2);
    const st = g.segments.find((s) => s.kind === "star");
    $("sPts").value = st?.points ?? 6; $("sTip").value = +((st?.star_outer ?? s0.outer_diameter * 0.3) * 1000).toFixed(1); $("sVal").value = +((st?.star_inner ?? s0.outer_diameter * 0.15) * 1000).toFixed(1);
    $("sInh").checked = !!s0.inhibit_ends;
    $("sPropFoot").textContent = cat.propellants.find((p) => p.id === g.propellant)?.source ?? "";
    $("sDt").value = +(g.throat_diameter_m * 1000).toFixed(2); $("sEps").value = g.area_ratio;
    showKind();
  }
  const mixed = (g) => g.segments.some((s) => JSON.stringify(s) !== JSON.stringify(g.segments[0]));
  function loadPreset(g) {
    presetId = g.id;
    segs = g.segments.map((s) => ({ ...s }));
    fillForm(g);
    $("sGrainTag").textContent = mixed(g) ? "Mixed grain from the preset; edit to make it uniform" : `${g.segments.length} × ${g.segments[0].kind}`;
    mark(); solve();
  }
  const mark = () => [...$("sPresets").children].forEach((b) => b.classList.toggle("is-active", b.dataset.id === presetId));
  function edited() {
    // any grain edit makes the grain the form's uniform stack; nozzle and propellant edits keep a preset's grain
    if (presetId && segs) { segs = null; $("sGrainTag").textContent = "Uniform stack"; }
    presetId = null; mark(); showKind(); solve();
  }
  function nozzleEdited() { solve(); }

  function solve() {
    $("sAltv").textContent = +$("sAlt").value >= 100 ? "vacuum" : `${fmt(+$("sAlt").value, 1)} km`;
    clearTimeout(timer);
    timer = setTimeout(run, 160);
  }
  async function run() {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    try {
      const r = await api("/thrust/solid", body(), ctl.signal);
      last = { r, b: body() };
      $("sWarn").innerHTML = r.warnings.map((w) => `<div class="limit"><b>Note</b><span>${esc(w)}</span></div>`).join("");
      render();
    } catch (e) {
      if (e.name === "AbortError") return;
      $("sWarn").innerHTML = `<div class="limit warning"><b>Error</b><span>${esc(e.message)}</span></div>`;
    }
  }

  // ------------------------------------------------------------ results
  function render() {
    const r = last.r;
    const [Iv, Iu] = impulse(r.total_impulse_Ns), [Fa, Fau] = force(r.average_thrust_N), [Fp, Fpu] = force(r.peak_thrust_N), [M, Mu] = mass(r.propellant_mass_kg);
    const m = [["Total impulse", `${Iv}${u(Iu)}`, "primary"], ["Motor class", r.impulse_class], ["Burn time", `${fmt(r.burn_time_s, r.burn_time_s < 10 ? 2 : 1)}${u("s")}`],
      ["Average thrust", `${Fa}${u(Fau)}`], ["Peak thrust", `${Fp}${u(Fpu)}`], ["Peak pressure", `${fmt(r.peak_pressure_Pa / 1e6, 2)}${u("MPa")}`],
      ["Delivered Isp", `${fmt(r.isp_s, 1)}${u("s")}`], ["Propellant", `${M}${u(Mu)}`]];
    $("sMetrics").innerHTML = m.map(([k, v, c]) => `<div class="metric ${c || ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
    const P = cat.propellants.find((p) => p.id === r.propellant);
    const row = (k, v) => `<div class="row"><span class="rk">${k}</span><span class="rv">${v}</span></div>`;
    const rows = [row("Propellant", esc(r.propellant_name)), row("Burn rate law", `r = ${fmt(P.burn_rate_ref_m_s * 1000, 2)} mm/s × (Pc / ${fmt(P.p_ref_Pa / 1e6, 2)} MPa)^${fmt(P.n, 3)}`),
      row("Delivered c*", `${fmt(r.cstar_m_s)} m/s`), row("Chamber temperature", `${fmt(r.chamber_temperature_K)} K`),
      row("Throat / exit diameter", `${fmt(last.b.throat_diameter_m * 1000, 1)} / ${fmt(r.exit_diameter_m * 1000, 1)} mm`),
      row("Kn (burning area over throat area)", `${fmt(r.kn_initial)} to ${fmt(r.kn_max)}`), row("Average chamber pressure", `${fmt(r.average_pressure_Pa / 1e6, 2)} MPa`),
      row("Web thickness", `${fmt(r.web_m * 1000, 1)} mm`), row("Impulse and Isp in vacuum", `${impulse(r.total_impulse_vacuum_Ns).join(" ")} · ${fmt(r.isp_vacuum_s, 1)} s`)];
    const g = presets.find((p) => p.id === presetId);
    if (g?.published && segs) {
      const pub = g.published, err = (a, b) => `${a >= b ? "+" : "−"}${fmt(Math.abs(a / b - 1) * 100, 1)}%`;
      rows.push(`<div class="row-group">Against the published ${esc(g.name)}</div>`,
        row("Burn time", `${fmt(r.burn_time_s, 1)} s vs ${fmt(pub.burn_time_s, 1)} s (${err(r.burn_time_s, pub.burn_time_s)})`),
        row("Peak pressure", `${fmt(r.peak_pressure_Pa / 1e6, 2)} vs ${fmt(pub.peak_pressure_Pa / 1e6, 2)} MPa (${err(r.peak_pressure_Pa, pub.peak_pressure_Pa)})`),
        row("Peak thrust", `${fmt(r.peak_thrust_N / 1e6, 2)} vs ${fmt(pub.peak_thrust_N / 1e6, 1)} MN (${err(r.peak_thrust_N, pub.peak_thrust_N)})`),
        row("Vacuum Isp", `${fmt(r.isp_vacuum_s, 1)} vs ${fmt(pub.isp_vacuum_s, 1)} s (${err(r.isp_vacuum_s, pub.isp_vacuum_s)})`),
        row("Propellant", `${fmt(r.propellant_mass_kg / 1e3)} vs ${fmt(pub.propellant_mass_kg / 1e3)} t (${err(r.propellant_mass_kg, pub.propellant_mass_kg)})`));
    }
    $("sRows").innerHTML = rows.join("");
    $("sMotorTag").textContent = g ? g.vehicle : "Custom motor";
    $("sCurveTag").textContent = `${force(r.average_thrust_N).join(" ")} average`;
    const prog = r.kn_max > 1.15 * r.kn_initial ? "progressive: the burning area grows, so pressure and thrust climb" : r.kn_max < 1.05 * r.kn_initial && r.curve[0].kn > 1.15 * r.curve[Math.floor(r.curve.length * 0.6)].kn ? "regressive: the burning area shrinks" : "close to neutral: the burning area stays nearly constant";
    $("sChartNote").textContent = `This grain is ${prog}. Chamber pressure follows the burning area as (Kn)^(1/(1-n)); thrust follows pressure.`;
    t = Math.min(t, r.burn_time_s);
    draw();
    // the nozzle CFD at the peak-pressure instant
    if (ncfd) {
      const pk = r.curve.reduce((a, q) => (q.chamber_pressure_Pa > a.chamber_pressure_Pa ? q : a), r.curve[0]);
      ncfd.run({ area_ratio: last.b.area_ratio, chamber_pressure_Pa: pk.chamber_pressure_Pa, exit_pressure_Pa: pk.exit_pressure_Pa, cstar_m_s: r.cstar_m_s, throat_diameter_m: last.b.throat_diameter_m, chamber_temperature_K: r.chamber_temperature_K }, { thrust_N: pk.thrust_N, mdot: pk.mass_flow_kg_s, isp_s: pk.thrust_N / (pk.mass_flow_kg_s * 9.80665), pe: pk.exit_pressure_Pa, ambient_Pa: r.ambient_pressure_Pa }, last.b.altitude_m);
    }
  }

  // a two-axis line chart: thrust on the left, chamber pressure on the right
  function chart() {
    const box = $("sChart"), W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    const r = last.r, c = r.curve, m = { l: 52, r: 52, t: 16, b: 30 };
    const T = r.burn_time_s * 1.04 || 1, Fm = r.peak_thrust_N * 1.12 || 1, Pm = r.peak_pressure_Pa * 1.12 || 1;
    const X = (v) => m.l + (v / T) * (W - m.l - m.r), YF = (v) => H - m.b - (v / Fm) * (H - m.t - m.b), YP = (v) => H - m.b - (v / Pm) * (H - m.t - m.b);
    const [, fu] = force(r.peak_thrust_N), fk = fu === "MN" ? 1e6 : fu === "kN" ? 1e3 : 1;
    let g = "";
    for (let k = 0; k <= 4; k++) {
      const f = (Fm / 1.12) * k / 4, p = (Pm / 1.12) * k / 4;
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${YF(f)}" y2="${YF(f)}" stroke="var(--c-grid)"/><text x="${m.l - 8}" y="${YF(f) + 3}" text-anchor="end">${fmt(f / fk, fk > 1 ? 1 : 0)}</text><text x="${W - m.r + 8}" y="${YP(p) + 3}">${fmt(p / 1e6, 1)}</text>`;
    }
    for (let k = 0; k <= 5; k++) { const v = (T / 1.04) * k / 5; g += `<text x="${X(v)}" y="${H - m.b + 17}" text-anchor="middle">${fmt(v, v < 10 ? 1 : 0)}</text>`; }
    g += `<text x="${m.l}" y="${m.t - 4}">THRUST, ${fu.toUpperCase()}</text><text x="${W - m.r}" y="${m.t - 4}" text-anchor="end" fill="var(--c-torque)">PRESSURE, MPA</text><text x="${W - m.r}" y="${H - 1}" text-anchor="end">TIME, S</text>`;
    const line = (key, Y, col, w) => `<polyline fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" points="${c.map((q) => `${X(q.time_s).toFixed(1)},${Y(q[key]).toFixed(1)}`).join(" ")}"/>`;
    g += line("chamber_pressure_Pa", YP, "var(--c-torque)", 1.3) + line("thrust_N", YF, "var(--accent)", 1.8);
    g += `<line x1="${X(t)}" x2="${X(t)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line-emphasis)" stroke-dasharray="2 4"/>`;
    box.innerHTML = `<svg>${g}</svg>`;
  }

  // the state at time t, from the curve
  function at(tq) {
    const c = last.r.curve;
    if (tq <= 0) return c[0];
    for (let i = 1; i < c.length; i++) if (c[i].time_s >= tq) {
      const a = c[i - 1], b = c[i], f = (tq - a.time_s) / (b.time_s - a.time_s || 1);
      const o = {}; for (const k of Object.keys(a)) o[k] = a[k] + (b[k] - a[k]) * f; return o;
    }
    return c[c.length - 1];
  }

  // the grain in long section (the whole stack, head end left, nozzle right) and one segment in cross-section
  function grain() {
    const svg = $("sGrain"), W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const b = last.b, r = last.r, st = at(t), w = t >= r.burn_time_s ? 1e9 : st.web_m;
    const S = b.segments, R = Math.max(...S.map((s) => s.outer_diameter)) / 2;
    const gap = 0.012 * S.reduce((a, s) => a + s.length, 0) / S.length;
    const Ltot = S.reduce((a, s) => a + s.length, 0) + gap * (S.length - 1);
    const rt = b.throat_diameter_m / 2, re = rt * Math.sqrt(b.area_ratio), Ln = Math.max(1.2 * re, 2.5 * (re - rt));
    const sideW = W * (W > 640 ? 0.64 : 1), scale = Math.min((sideW - 40) / (Ltot + 0.12 * R + Ln), (H - 40) / (2.3 * Math.max(R, re)));
    // a long, slender motor (the SRB is ten diameters long) gets its radial scale stretched so the grain reads
    const ex = Math.max(1, Math.min(4, ((H - 60) / (2.3 * Math.max(R, re))) / scale));
    const cx0 = 20, cy = H / 2, X = (x) => cx0 + x * scale, Y = (y) => cy - y * scale * ex;
    const pcFrac = Math.min(1, st.chamber_pressure_Pa / r.peak_pressure_Pa);
    // opaque, so a port drawn as fill plus stroke does not double up where they overlap
    const k0 = 0.3 + 0.7 * pcFrac, glow = `rgb(${Math.round(11 + 244 * k0)},${Math.round(11 + (150 + 60 * pcFrac - 11) * k0)},${Math.round(18 + (70 * pcFrac - 18) * k0)})`;
    let g = `<defs><linearGradient id="prop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a7a6a"/><stop offset="1" stop-color="#5e544b"/></linearGradient></defs>`;
    // case
    const caseT = Math.max(2, 0.06 * R * scale * ex);
    g += `<rect x="${X(-0.06 * R)}" y="${Y(R) - caseT}" width="${(Ltot + 0.06 * R) * scale}" height="${2 * R * scale * ex + 2 * caseT}" rx="${caseT}" fill="#2a2c33"/>`;
    g += `<rect x="${X(-0.02 * R)}" y="${Y(R)}" width="${(Ltot + 0.02 * R) * scale}" height="${2 * R * scale * ex}" fill="${t > 0 && t < r.burn_time_s ? glow : "#0b0b12"}"/>`;
    if (ex > 1.05) g += `<text x="${X(0)}" y="${H - 8}" font-size="10" font-family="JetBrains Mono, monospace" fill="rgba(244,244,245,0.45)">LONG SECTION · RADIAL SCALE ×${fmt(ex, 1)}</text>`;
    // segments
    let x = 0;
    for (const s of S) {
      const Rs = s.outer_diameter / 2, ends = !s.inhibit_ends && s.kind !== "tube" && s.kind !== "endburner";
      let rin, x0 = x, x1 = x + s.length;
      if (s.kind === "endburner") { rin = 0; x1 = Math.max(x0, x1 - w); }
      else if (s.kind === "star") {
        // the port's mean radius at first, moving to the valley radius plus the web once the points have burned out
        const d = s.star_outer - s.star_inner;
        rin = Math.min(Rs, s.star_inner + w + 0.5 * d * Math.max(0, 1 - w / d));
      }
      else rin = Math.min(Rs, s.core_diameter / 2 + w);
      if (ends) { x0 += w; x1 -= w; }
      if (x1 > x0 && rin < Rs) {
        g += `<rect x="${X(x0)}" y="${Y(Rs)}" width="${(x1 - x0) * scale}" height="${(Rs - rin) * scale * ex}" fill="url(#prop)"/>`;
        g += `<rect x="${X(x0)}" y="${Y(-rin)}" width="${(x1 - x0) * scale}" height="${(Rs - rin) * scale * ex}" fill="url(#prop)"/>`;
        if (s.inhibit_ends || s.kind === "tube") for (const xe of [x0, x1]) g += `<line x1="${X(xe)}" x2="${X(xe)}" y1="${Y(Rs)}" y2="${Y(rin)}" stroke="#c9b28a" stroke-width="1.5"/><line x1="${X(xe)}" x2="${X(xe)}" y1="${Y(-rin)}" y2="${Y(-Rs)}" stroke="#c9b28a" stroke-width="1.5"/>`;
      }
      x += s.length + gap;
    }
    // nozzle at the aft end
    const xn = X(Ltot + 0.02 * R), conv = 0.6 * (R - rt) * scale * Math.min(ex, 1.5);
    const top = `M${xn},${Y(R)} L${xn + conv},${Y(rt)} L${xn + conv + Ln * scale},${Y(re)}`, bot = `M${xn},${Y(-R)} L${xn + conv},${Y(-rt)} L${xn + conv + Ln * scale},${Y(-re)}`;
    g += `<path d="${top}" fill="none" stroke="#9a9aa3" stroke-width="${Math.max(2, caseT)}" stroke-linejoin="round"/><path d="${bot}" fill="none" stroke="#9a9aa3" stroke-width="${Math.max(2, caseT)}" stroke-linejoin="round"/>`;
    if (t > 0 && t < r.burn_time_s) {
      const pl = Math.min(W - (xn + conv + Ln * scale) - 4, 3 * re * scale);
      g += `<path d="M${xn + conv + Ln * scale},${Y(re * 0.95)} L${xn + conv + Ln * scale + pl},${Y(re * 1.4)} L${xn + conv + Ln * scale + pl},${Y(-re * 1.4)} L${xn + conv + Ln * scale},${Y(-re * 0.95)} Z" fill="${glow}" opacity="0.7"/>`;
    }
    // cross-section of the first star segment, else the first segment
    if (W > 640) {
      const s = S.find((q) => q.kind === "star") ?? S[0], Rs = s.outer_diameter / 2;
      const ccx = W * 0.82, ccy = H / 2, k = Math.min(W * 0.16, H * 0.42) / Rs;
      g += `<defs><clipPath id="cc"><circle cx="${ccx}" cy="${ccy}" r="${Rs * k}"/></clipPath></defs>`;
      g += `<circle cx="${ccx}" cy="${ccy}" r="${Rs * k + caseT}" fill="#2a2c33"/><circle cx="${ccx}" cy="${ccy}" r="${Rs * k}" fill="url(#prop)"/>`;
      const port = t >= r.burn_time_s ? null : s.kind === "star" ? (() => {
        let d = "";
        for (let i = 0; i < 2 * s.points; i++) {
          const rr = (i % 2 === 0 ? s.star_outer : s.star_inner) * k, a = (Math.PI * i) / s.points;
          d += `${i ? "L" : "M"}${(ccx + rr * Math.cos(a)).toFixed(1)},${(ccy + rr * Math.sin(a)).toFixed(1)}`;
        }
        return d + "Z";
      })() : null;
      if (t >= r.burn_time_s) g += `<circle cx="${ccx}" cy="${ccy}" r="${Rs * k}" fill="${t > 0 ? "#0b0b12" : "#0b0b12"}"/>`;
      else if (s.kind === "endburner") g += `<text x="${ccx}" y="${ccy + 4}" text-anchor="middle" fill="#fff" font-size="11" font-family="JetBrains Mono, monospace">BURNS FROM ONE FACE</text>`;
      else if (port) g += `<g clip-path="url(#cc)"><path d="${port}" fill="${t > 0 ? glow : "#0b0b12"}" stroke="${t > 0 ? glow : "#0b0b12"}" stroke-width="${2 * w * k}" stroke-linejoin="round"/></g>`;
      else g += `<circle cx="${ccx}" cy="${ccy}" r="${Math.min(Rs, s.core_diameter / 2 + w) * k}" fill="${t > 0 ? glow : "#0b0b12"}" clip-path="url(#cc)"/>`;
      g += `<text x="${ccx}" y="${ccy + Rs * k + caseT + 16}" text-anchor="middle" font-size="10" font-family="JetBrains Mono, monospace" fill="rgba(244,244,245,0.5)">${s.kind.toUpperCase()} · CROSS-SECTION</text>`;
    }
    svg.innerHTML = g;
    $("sTime").textContent = `t = ${fmt(Math.min(t, r.burn_time_s), r.burn_time_s < 10 ? 2 : 1)} s · Pc ${fmt(st.chamber_pressure_Pa / 1e6, 2)} MPa`;
    $("sGrainNote").textContent = `Every exposed surface burns back at ${fmt(st.burn_rate_m_s * 1000, 2)} mm/s here (web ${fmt(Math.min(st.web_m, r.web_m) * 1000, 1)} of ${fmt(r.web_m * 1000, 1)} mm). Light lines are inhibited faces.`;
    $("sScrub").value = Math.round((Math.min(t, r.burn_time_s) / r.burn_time_s) * 1000);
  }

  function draw() { if (!last) return; chart(); grain(); }

  // play the burn in about six seconds, whatever its real length
  function loop(now) {
    raf = 0;
    if (!play || !last) return;
    const dt = lastNow ? (now - lastNow) / 1000 : 0;
    lastNow = now;
    t += (dt * last.r.burn_time_s) / 6;
    if (t >= last.r.burn_time_s) { t = last.r.burn_time_s; play = false; $("sPlay").innerHTML = "&#9654;"; }
    draw();
    if (play) raf = requestAnimationFrame(loop);
  }
  function togglePlay() {
    if (!last) return;
    play = !play;
    if (play && t >= last.r.burn_time_s) t = 0;
    $("sPlay").innerHTML = play ? "&#10074;&#10074;" : "&#9654;";
    lastNow = 0;
    if (play && !raf) raf = requestAnimationFrame(loop);
  }

  async function boot() {
    try {
      [cat, presets] = await Promise.all([api("/thrust/solid/propellants"), api("/thrust/solid/presets")]);
    } catch (e) { $("sWarn").innerHTML = `<div class="limit warning"><b>Offline</b><span>The solver could not be reached.</span></div>`; return; }
    $("sProp").innerHTML = cat.propellants.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    $("sPresets").innerHTML = presets.map((p) => `<button type="button" class="preset" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join("");
    $("sPresets").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => loadPreset(presets.find((p) => p.id === b.dataset.id))));
    ["sKind", "sN", "sOD", "sL", "sCore", "sPts", "sTip", "sVal", "sInh"].forEach((id) => $(id).addEventListener("input", edited));
    ["sDt", "sEps", "sAlt", "sProp"].forEach((id) => $(id).addEventListener("input", nozzleEdited));
    $("sProp").addEventListener("change", () => { $("sPropFoot").textContent = cat.propellants.find((p) => p.id === $("sProp").value)?.source ?? ""; });
    $("sPlay").addEventListener("click", togglePlay);
    $("sScrub").addEventListener("input", () => { if (!last) return; play = false; $("sPlay").innerHTML = "&#9654;"; t = (+$("sScrub").value / 1000) * last.r.burn_time_s; draw(); });
    new ResizeObserver(() => draw()).observe($("sGrain"));
    ncfd = window.NozzleCFD && window.NozzleCFD.mount($("sCfd"));
    $("sCfdAgain").addEventListener("click", () => ncfd && ncfd.again());
    loadPreset(presets.find((p) => p.id === "rsrm") || presets[0]);
    $("sPropFoot").textContent = cat.propellants.find((p) => p.id === $("sProp").value)?.source ?? "";
  }
}
