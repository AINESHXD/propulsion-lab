/* ThrustLab console, electric thrusters: a client on POST /thrust/electric. Every number comes from the server; this
   file gathers the thruster and spacecraft, runs the live plume simulation (plume.js) and draws the voltage sweep. */
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const u = (s) => `<span class="u">${s}</span>`;
  const RANGE = { ion: { V: [300, 3000], I: [0.3, 6], vl: "Beam voltage", il: "Beam current" }, hall: { V: [150, 800], I: [0.5, 40], vl: "Discharge voltage", il: "Discharge current" } };
  const duration = (s) => (s > 86400 * 2 ? `${fmt(s / 86400, 0)} days` : s > 7200 ? `${fmt(s / 3600, 1)} hours` : `${fmt(s / 60, 1)} min`);

  let presets = [], presetId = null, last = null, timer = 0, ctl = null, plume = null;

  async function api(path, body, signal) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : (j.detail && j.detail[0] && j.detail[0].msg) || `Request failed (${r.status})`);
    return j;
  }

  window.addEventListener("thrust:family", (e) => {
    if (e.detail === "electric") { if (!presets.length) boot(); else if (last) chart(); }
  });

  function setRanges(kind) {
    const g = RANGE[kind];
    $("eV").min = g.V[0]; $("eV").max = g.V[1]; $("eI").min = g.I[0]; $("eI").max = g.I[1];
    $("eVl").textContent = g.vl; $("eIl").textContent = g.il;
  }
  const labels = () => { $("eVv").textContent = `${fmt(+$("eV").value)} V`; $("eIv").textContent = `${fmt(+$("eI").value, 2)} A`; };
  const body = () => ({ kind: $("eKind").value, propellant: $("eProp").value, voltage_V: +$("eV").value, current_A: +$("eI").value,
    dry_mass_kg: +$("eDry").value || 1000, propellant_mass_kg: +$("eMp").value || 400 });
  function loadPreset(g) {
    presetId = g.id;
    $("eKind").value = g.kind; setRanges(g.kind); $("eProp").value = g.propellant; $("eV").value = g.voltage_V; $("eI").value = g.current_A;
    mark(); solve();
  }
  const IDS = ["eKind", "eProp", "eV", "eI", "eDry", "eMp"];
  (window.ThrustState ??= {}).electric = {
    get: () => ({ f: Object.fromEntries(IDS.map((id) => [id, $(id).value])), preset: presetId }),
    set: (s) => {
      if (RANGE[s.f.eKind]) setRanges(s.f.eKind);
      IDS.forEach((id) => { if (s.f[id] != null) $(id).value = s.f[id]; });
      presetId = presets.some((p) => p.id === s.preset) ? s.preset : null;
      mark(); solve();
    },
    result: () => last && last.r, input: () => last && last.b,
    load: (id) => loadPreset(presets.find((p) => p.id === id)),
    name: () => presets.find((p) => p.id === presetId)?.name ?? "Custom thruster", preset: () => presetId,
  };
  const mark = () => [...$("ePresets").children].forEach((b) => b.classList.toggle("is-active", b.dataset.id === presetId));
  function solve() { labels(); clearTimeout(timer); timer = setTimeout(run, 120); }
  async function run() {
    if (ctl) ctl.abort();
    ctl = new AbortController();
    try {
      const b = body(), r = await api("/thrust/electric", b, ctl.signal);
      last = { r, b };
      render();
      window.dispatchEvent(new CustomEvent("das:solved"));
    } catch (e) { if (e.name !== "AbortError") $("eNote").textContent = e.message; }
  }

  function render() {
    const r = last.r;
    const m = [["Thrust", `${fmt(r.thrust_N * 1e3, 1)}${u("mN")}`, "primary"], ["Isp", `${fmt(r.isp_s)}${u("s")}`], ["Input power", `${fmt(r.power_W / 1e3, 2)}${u("kW")}`],
      ["Efficiency", `${fmt(r.efficiency * 100, 0)}${u("%")}`], ["Thrust per power", `${fmt(r.thrust_per_power_mN_kW, 1)}${u("mN/kW")}`], ["Ion speed", `${fmt(r.ion_velocity_m_s / 1e3, 1)}${u("km/s")}`],
      ["Propellant flow", `${fmt(r.mass_flow_kg_s * 1e6, 2)}${u("mg/s")}`], ["Delta-v", `${fmt(r.delta_v_m_s / 1e3, 2)}${u("km/s")}`]];
    $("eMetrics").innerHTML = m.map(([k, v, c]) => `<div class="metric ${c || ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
    const row = (k, v) => `<div class="row"><span class="rk">${k}</span><span class="rv">${v}</span></div>`;
    const rows = [row("Propellant", esc(r.propellant_name)), row("Exhaust speed (Isp × g0)", `${fmt(r.isp_s * 9.80665 / 1e3, 1)} km/s`),
      row("Firing time to use the propellant", duration(r.firing_time_s)), row("Starting acceleration", `${fmt(r.initial_acceleration_m_s2 * 1e6, 1)} µm/s² (${fmt(r.initial_acceleration_m_s2 / 9.80665 * 1e6, 1)} µg)`),
      row("Thrust per power, check", `2 η / (g0 Isp) = ${fmt((2 * r.efficiency) / (9.80665 * r.isp_s) * 1e6, 1)} mN/kW`)];
    const g = presets.find((p) => p.id === presetId);
    if (g) {
      const err = (a, b) => `${a >= b ? "+" : "−"}${fmt(Math.abs(a / b - 1) * 100, 1)}%`, P = g.published;
      rows.push(`<div class="row-group">Against the published ${esc(g.name)}</div>`,
        row("Thrust", `${fmt(r.thrust_N * 1e3, 1)} vs ${fmt(P.thrust_N * 1e3, 1)} mN (${err(r.thrust_N, P.thrust_N)})`),
        row("Isp", `${fmt(r.isp_s)} vs ${fmt(P.isp_s)} s (${err(r.isp_s, P.isp_s)})`),
        row("Input power", `${fmt(r.power_W)} vs ${fmt(P.power_W)} W (${err(r.power_W, P.power_W)})`));
      if (g.note) rows.push(`<p class="plot-note">${esc(g.note)}</p>`);
      if (g.partly_fitted) rows.push(`<p class="plot-note">${esc(g.partly_fitted)}</p>`);
    }
    $("eRows").innerHTML = rows.join("");
    window.renderModelStatus && window.renderModelStatus($("eRows"), r.model_status, "beforebegin");
    $("eVeh").textContent = g ? g.vehicle : "Custom thruster";
    $("eTag").textContent = `${r.kind === "ion" ? "Gridded ion" : "Hall effect"} · ${r.propellant_name}`;
    $("eNote").textContent = r.kind === "ion"
      ? `Ions made in the discharge chamber are pulled through the grids by ${fmt(last.b.voltage_V)} V and leave at ${fmt(r.ion_velocity_m_s / 1e3, 1)} km/s; the neutraliser outside adds electrons so the spacecraft does not charge up.`
      : `Electrons trapped by the radial magnetic field ionise the propellant in the annular channel; the ions fall through about nine tenths of the ${fmt(last.b.voltage_V)} V and leave at ${fmt(r.ion_velocity_m_s / 1e3, 1)} km/s in a wider plume.`;
    $("eChartNote").textContent = `Higher voltage means faster ions and more Isp, but at a fixed current the thrust only grows as the square root of voltage while the power grows in proportion, so thrust per kilowatt falls. Lighter ions (krypton, argon) give more Isp and less thrust per kilowatt.`;
    chart();
    if (plume) plume.run(r);
  }

  function chart() {
    const s = last.r.sweep, v = last.b.voltage_V;
    window.DASPlot.draw($("eChart"), { title: "Thrust and Isp against voltage", x: { label: "Voltage", unit: "V" },
      y: [{ label: "Thrust", unit: "mN", zero: true }, { label: "Isp", unit: "s", zero: true }],
      series: [{ name: "Thrust", color: "var(--accent)", pts: s.map((q) => [q.voltage_V, q.thrust_N * 1e3]) }, { name: "Isp", axis: 1, color: "var(--c-torque)", pts: s.map((q) => [q.voltage_V, q.isp_s]) }],
      marks: [{ x: v, label: "Your voltage" }], points: [{ x: v, y: last.r.thrust_N * 1e3 }] });
  }

  async function boot() {
    try { presets = await api("/thrust/electric/presets"); } catch (e) { $("eNote").textContent = "The solver could not be reached."; return; }
    $("ePresets").innerHTML = presets.map((p) => `<button type="button" class="preset" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join("");
    $("ePresets").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => loadPreset(presets.find((p) => p.id === b.dataset.id))));
    $("eKind").addEventListener("change", () => { presetId = null; mark(); setRanges($("eKind").value); const g = RANGE[$("eKind").value]; $("eV").value = (g.V[0] + g.V[1]) / 3; $("eI").value = (g.I[0] + g.I[1]) / 6; solve(); });
    ["eProp", "eV", "eI"].forEach((id) => $(id).addEventListener("input", () => { presetId = null; mark(); solve(); }));
    ["eDry", "eMp"].forEach((id) => $(id).addEventListener("input", solve));
    plume = window.PlumeSim && window.PlumeSim.mount($("ePlume"));
    $("ePlumeAgain").addEventListener("click", () => plume && plume.again());
    new ResizeObserver(() => { if (last) chart(); }).observe($("eChart"));
    loadPreset(presets[0]);
  }
}
