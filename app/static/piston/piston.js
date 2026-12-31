/* =============================================================
   DAS LABS · PistonLab — console client
   A thin, live client on the Python crank-angle solver
   (POST /piston/simulate, /piston/sweep). The physics is the
   source of truth in app/engine_core/piston; this renders it.
   ============================================================= */

import { initBuilder, openBuilder } from "/lab/piston/builder.js?v=20261011-hyphen";
import { runFeasibility, markStale } from "/lab/piston/feasibility.js?v=20261218-na";
import { createEngineView, flameRadius, blackbody, burnedGlow } from "/lab/piston/engine-view.js?v=1";

const API_SIM = "/piston/simulate";
const API_SWEEP = "/piston/sweep";
const API_CONVERGENCE = "/piston/convergence";

/* Structured builder data — layout, cam and head have no form controls, so they
   live here and ride along with every solve until a different engine is built.
   The scalar answers go into the normal controls so they stay editable. */
let builderExtras = null;

/* ---------- units (SI solver, display-only conversion) ---------- */
const U = {
  power: { si: ["kW", 1e-3], us: ["hp", 1.34102209e-3] },     // from W
  torque: { si: ["N·m", 1], us: ["lb·ft", 0.737562149] },      // from N·m
  press: { si: ["bar", 1e-5], us: ["psi", 1.45037738e-4] },    // from Pa
  temp: { si: ["K", 1], us: ["°R", 1.8] },                     // from K
  bsfc: { si: ["g/kWh", 1], us: ["lb/hp·h", 0.0016439] },      // from g/kWh
  vol: { si: ["cm³", 1e6], us: ["in³", 6.1023744e4] },         // from m³
};
const UNIT_KEY = "pl_units";
let unit = localStorage.getItem(UNIT_KEY) === "US" ? "US" : "SI";
const ulabel = (k) => U[k][unit === "US" ? "us" : "si"][0];
const uconv = (k, v) => (v == null ? v : v * U[k][unit === "US" ? "us" : "si"][1]);
const fmt = (v, d = 1) =>
  v == null || Number.isNaN(Number(v)) ? "n/a" : Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const uval = (k, v, d = 1) => `${fmt(uconv(k, v), d)} ${ulabel(k)}`;

/* ---------- input plumbing ---------- */
const STRING_KEYS = new Set(["fuel", "aspiration"]);
const INT_KEYS = new Set(["cylinders", "strokes_per_cycle"]);
const READOUT_DP = {
  equivalence_ratio: 2, combustion_efficiency: 3, compression_ratio: 1, rpm: 0,
  combustion_start_deg: 0, burn_duration_deg: 0, wall_heat_transfer_multiplier: 2,
  friction_multiplier: 2, intake_pressure_Pa: 2,
};

function readInputs() {
  const body = { include_trace: true };
  document.querySelectorAll("[data-key]").forEach((el) => {
    const key = el.dataset.key;
    if (STRING_KEYS.has(key)) { body[key] = el.value; return; }
    let v = parseFloat(el.value);
    if (Number.isNaN(v)) return;
    if (el.dataset.scale) v *= parseFloat(el.dataset.scale);
    if (INT_KEYS.has(key)) v = Math.round(v);
    body[key] = v;
  });
  if (builderExtras) Object.assign(body, builderExtras);
  return body;
}

/** Write one solver key into whichever control owns it, honouring its scale. */
function setKey(key, val) {
  const el = document.querySelector(`[data-key="${key}"]`);
  if (!el) return;
  if (STRING_KEYS.has(key)) el.value = val;
  else el.value = el.dataset.scale ? Number((val / parseFloat(el.dataset.scale)).toPrecision(12)) : typeof val === "boolean" ? Number(val) : val;
}

/** Load a freshly built engine into the console and re-solve it. */
function applyBuiltEngine(spec, result) {
  // Bore and stroke come from the *server's* capacity solve, not a client-side
  // copy of the formula, so the console shows exactly what was simulated. They
  // land in millimetre fields, so round to 0.1 mm — the capacity shifts by a
  // fraction of a percent and the numbers stay something you could machine.
  const mm = (m) => Math.round(m * 1e4) / 1e4;
  setKey("bore_m", mm(result.bore_m));
  setKey("stroke_m", mm(result.stroke_m));
  for (const key of [
    "fuel", "cylinders", "strokes_per_cycle", "compression_ratio", "rod_ratio",
    "rpm", "equivalence_ratio", "combustion_start_deg", "burn_duration_deg",
    "aspiration", "intake_pressure_Pa", "intake_temperature_K",
  ]) {
    if (spec[key] !== undefined) setKey(key, spec[key]);
  }
  builderExtras = {
    layout: spec.layout,
    valve_timing: spec.valve_timing,
    valve_geometry: spec.valve_geometry,
  };
  document.querySelectorAll(".preset").forEach((b) => b.classList.remove("is-active"));
  updateReadouts();
  syncEngineType();
  // A freshly built engine gets its feasibility report straight away, judged on
  // exactly the inputs the console now holds.
  solve().then(() => runFeasibility(readInputs(), document.getElementById("feasReport"),
                                    document.getElementById("feasRun")));
}

function updateReadouts() {
  document.querySelectorAll("[data-readout]").forEach((b) => {
    const key = b.dataset.readout;
    const input = document.querySelector(`[data-key="${key}"]`);
    if (!input) return;
    const dp = READOUT_DP[key] ?? 1;
    b.textContent = fmt(parseFloat(input.value), dp);
  });
  const phiEl = document.querySelector('[data-key="equivalence_ratio"]');
  if (phiEl) {
    const phi = parseFloat(phiEl.value);
    const lam = 1 / phi;
    const tag = lam > 1.03 ? "lean" : lam < 0.97 ? "rich" : "stoichiometric";
    const foot = document.getElementById("lambdaFoot");
    if (foot) foot.textContent = `λ = ${fmt(lam, 2)} · ${tag}`;
  }
}

/* ---------- presets (knob bundles; Day 10 will formalise) ---------- */
const PRESETS = {
  "NA petrol I4": { fuel: "gasoline", compression_ratio: 11.0, bore_m: 0.086, stroke_m: 0.086, cylinders: 4, rpm: 4000, aspiration: "naturally_aspirated", intake_pressure_Pa: 1.0e5, equivalence_ratio: 1.0 },
  "Turbo petrol": { fuel: "gasoline", compression_ratio: 9.5, bore_m: 0.083, stroke_m: 0.092, cylinders: 4, rpm: 3500, aspiration: "turbocharged", intake_pressure_Pa: 1.8e5, intake_temperature_K: 320, equivalence_ratio: 1.0 },
  "Car diesel": { fuel: "diesel", compression_ratio: 18.0, bore_m: 0.085, stroke_m: 0.088, cylinders: 4, rpm: 3000, aspiration: "turbocharged", intake_pressure_Pa: 2.0e5, intake_temperature_K: 320, equivalence_ratio: 0.65, combustion_start_deg: -8 },
  "E85 turbo": { fuel: "ethanol", compression_ratio: 11.5, bore_m: 0.086, stroke_m: 0.086, cylinders: 4, rpm: 4000, aspiration: "turbocharged", intake_pressure_Pa: 2.0e5, intake_temperature_K: 320, equivalence_ratio: 1.0 },
};

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  // A stock preset replaces any bespoke layout/cam/head from the builder.
  builderExtras = null;
  const cfg = document.getElementById("configCard");
  if (cfg) cfg.hidden = true;
  for (const [key, val] of Object.entries(p)) {
    const el = document.querySelector(`[data-key="${key}"]`);
    if (!el) continue;
    if (STRING_KEYS.has(key)) el.value = val;
    else el.value = el.dataset.scale ? Number((val / parseFloat(el.dataset.scale)).toPrecision(12)) : val;
  }
  document.querySelectorAll(".preset").forEach((b) => b.classList.toggle("is-active", b.dataset.preset === name));
  updateReadouts();
  syncEngineType();
  solve();
}

/* ---------- petrol / diesel engine type ---------- */
const familyOf = (fuel) => (fuel === "diesel" ? "diesel" : "petrol");
const ignitionOf = (fuel) => (fuel === "diesel" ? "compression" : "spark");
const TYPE_DEFAULTS = {
  petrol: { fuel: "gasoline", compression_ratio: 11.0, combustion_start_deg: -15, burn_duration_deg: 50,
            aspiration: "naturally_aspirated", intake_pressure_Pa: 1.0e5, intake_temperature_K: 330, equivalence_ratio: 1.0 },
  diesel: { fuel: "diesel", compression_ratio: 18.0, combustion_start_deg: -8, burn_duration_deg: 65,
            aspiration: "turbocharged", intake_pressure_Pa: 1.9e5, intake_temperature_K: 320, equivalence_ratio: 0.7 },
};

function applyEngineType(type) {
  const d = TYPE_DEFAULTS[type];
  if (!d) return;
  for (const [key, val] of Object.entries(d)) {
    const el = document.querySelector(`[data-key="${key}"]`);
    if (!el) continue;
    if (STRING_KEYS.has(key)) el.value = val;
    else el.value = el.dataset.scale ? Number((val / parseFloat(el.dataset.scale)).toPrecision(12)) : val;
  }
  document.querySelectorAll(".preset").forEach((b) => b.classList.remove("is-active"));
  updateReadouts();
  syncEngineType();
  solve();
}

/** Reflect the current fuel into the type toggle, ignition badge and engine note. */
function syncEngineType() {
  const fuel = (document.querySelector('[data-key="fuel"]') || {}).value || "gasoline";
  const fam = familyOf(fuel), ign = ignitionOf(fuel);
  document.querySelectorAll(".etype").forEach((b) => b.classList.toggle("is-active", b.dataset.type === fam));
  const badge = document.getElementById("ignitionBadge");
  if (badge) { badge.dataset.ign = ign; badge.textContent = ign === "compression" ? "Compression" : "Spark"; }
  const note = document.getElementById("engineNote");
  if (note) note.textContent = ign === "compression"
    ? "A four-stroke diesel in motion. No spark plug: the injector sprays fuel into air compressed so hard it self-ignites. The flame's size is the solved burned volume and its glow follows the solved gas temperature and density; its wrinkles, the ports and the cams are representative. Watch the marker trace the loops below."
    : "A four-stroke petrol engine in motion. The spark plug fires on your timing to light the mixture. The flame's size is the solved burned volume and its glow follows the solved gas temperature and density; its wrinkles, the ports and the cams are representative. Watch the marker trace the loops below.";
}

/* ---------- view mode (enthusiast / engineer) ---------- */
const MODE_KEY = "pl_mode";
function setMode(m) {
  const mode = m === "engineer" ? "engineer" : "enthusiast";
  document.body.classList.remove("mode-enthusiast", "mode-engineer");
  document.body.classList.add(`mode-${mode}`);
  localStorage.setItem(MODE_KEY, mode);
  document.querySelectorAll(".mode-opt").forEach((b) => b.classList.toggle("is-active", b.dataset.mode === mode));
  requestAnimationFrame(() => { drawAllDiagrams(); drawDyno(); }); // re-measure newly shown charts
}

/* ---------- status ---------- */
function setStatus(text, cls) {
  const pill = document.getElementById("apiStatus");
  pill.textContent = text;
  pill.className = `status-pill ${cls || ""}`;
}

/* ---------- solve + render ---------- */
let lastResult = null;
let diagramMode = "loop"; // "loop" (P–V + T–s side by side) | "crank" (P–θ + T–θ)
let markerIdx = null;     // trace index for the engine-synced loop marker

/* Ghost trace: the loop as it stood *before* the edit you are making now, drawn
 * faintly behind the live one so a change is visible rather than remembered.
 *
 * It is deliberately not "the previous solve". Dragging a slider re-solves every
 * 180 ms, so the previous solve is almost the same shape and the ghost would be
 * invisible. Instead it is captured when a gesture *starts* — pointer down on a
 * control, a key press, a preset, a build — and held until the next gesture. So
 * it answers "what did this look like before I touched it", which is the
 * question you actually have while dragging. */
let ghostTrace = null;
let ghostArmed = false;   // guards against re-capturing mid-gesture

function armGhost() {
  if (ghostArmed) return;
  ghostArmed = true;
  ghostTrace = lastResult && Array.isArray(lastResult.trace) && lastResult.trace.length > 1
    ? lastResult.trace
    : null;
}
function disarmGhost() { ghostArmed = false; }

async function postJson(url, body) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { throw new Error(`Server error ${res.status}`); }
  if (!res.ok) {
    const d = payload?.detail;
    throw new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg || x).join("; ") : `Request failed (${res.status})`);
  }
  return payload;
}

let solveTimer = null;
function solveDebounced() {
  updateReadouts();
  clearTimeout(solveTimer);
  solveTimer = setTimeout(solve, 180);
}

async function solve() {
  setStatus("Solving", "busy");
  try {
    const r = await postJson(API_SIM, readInputs());
    lastResult = r;
    engineDirty = true;
    renderResult(r);
    setStatus("Solved", "ok");
    window.dispatchEvent(new CustomEvent("das:solved"));
  } catch (err) {
    setStatus(err.message.slice(0, 48) || "Error", "err");
  }
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const info = (tip) => `<span class="info" data-tip="${tip.replace(/"/g, "&quot;")}">i</span>`;

/* metric cards: persistent nodes with eased count-ups + ⓘ tooltips */
const METRICS = [
  { id: "mPower", label: "Brake power", cls: "primary", kind: "power", get: (r) => r.brake_power_W, dig: () => 1,
    tip: "Power delivered to the crankshaft after friction and pumping, which is what a dyno reads." },
  { id: "mTorque", label: "Brake torque", cls: "", kind: "torque", get: (r) => r.brake_torque_Nm, dig: () => 0,
    tip: "Turning effort at the crank: power ÷ rpm. Strong low-end torque is what you feel pulling away." },
  { id: "mBmep", label: "BMEP", cls: "", kind: "press", get: (r) => r.bmep_Pa, dig: () => 1,
    tip: "Brake mean effective pressure: torque normalised by engine size, so a 1L and a 6L compare directly. ~10 bar NA petrol, 20+ bar boosted." },
  { id: "mBsfc", label: "BSFC", cls: "", kind: "bsfc", get: (r) => r.bsfc_g_per_kWh, dig: () => (unit === "US" ? 3 : 0),
    tip: "Fuel burned per unit of work; lower is more efficient. ~250 g/kWh good petrol, ~200 diesel." },
];
function buildMetricCards() {
  document.getElementById("metricCards").innerHTML = METRICS.map((m) =>
    `<div class="metric ${m.cls}"><div class="k">${m.label}${info(m.tip)}</div><div class="v" id="${m.id}">n/a</div></div>`).join("");
}
function setMetric(id, target, digits, unitLabel) {
  const node = document.getElementById(id);
  if (!node) return;
  if (target == null) {            // undefined quantity (e.g. BSFC with no brake work): say so
    node.innerHTML = `n/a<span class="u">${unitLabel}</span>`;
    return;
  }
  node.innerHTML = `${fmt(target, digits)}<span class="u">${unitLabel}</span>`;
}

function renderResult(r) {
  // metric cards: the solver's numbers as they arrive, never counted up
  for (const m of METRICS) setMetric(m.id, uconv(m.kind, m.get(r)), m.dig(), ulabel(m.kind));

  // limit banner
  const banner = document.getElementById("limitBanner");
  banner.innerHTML = (r.operating_warnings || [])
    .map((w) => `<div class="limit ${w.severity}"><b>${w.kind[0].toUpperCase()}${w.kind.slice(1).replaceAll("_", " ")}</b><span>${w.message}</span></div>`)
    .join("");
  window.renderModelStatus && window.renderModelStatus(banner, r.model_status);

  // breakdown ladder
  const rows = [];
  const pr = (label, v, cls = "") => rows.push(`<div class="row ${cls}"><span class="rk">${label}</span><span class="rv">${uval("press", v, 2)}</span></div>`);
  pr("Gross IMEP " + info("Indicated mean effective pressure: the work the gas does on the piston, before any losses are taken out."), r.imep_Pa);
  pr("− Pumping (PMEP)", r.pmep_Pa, "sub");
  pr("Net IMEP", r.net_imep_Pa);
  pr("− Friction (FMEP)", r.fmep_Pa, "sub");
  if (r.supercharger_power_W > 0) {
    rows.push(`<div class="row sub"><span class="rk">− Supercharger drive</span><span class="rv">${uval("power", r.supercharger_power_W, 1)}</span></div>`);
  }
  pr("BMEP " + info("Brake MEP: what's left at the crank after pumping and friction. This is the number that makes torque."), r.bmep_Pa, "total");
  const extra = (label, val) => rows.push(`<div class="row"><span class="rk">${label}</span><span class="rv">${val}</span></div>`);
  extra("Indicated power", uval("power", r.indicated_power_W, 1));
  extra("Mechanical efficiency", `${fmt(r.mechanical_efficiency * 100, 1)} %`);
  extra("Thermal efficiency (indicated)", `${fmt(r.thermal_efficiency * 100, 1)} %`);
  extra("Brake thermal efficiency", `${fmt(r.brake_thermal_efficiency * 100, 1)} %`);
  extra("Peak pressure", uval("press", r.peak_pressure_Pa, 1));
  extra("Peak temperature", uval("temp", r.peak_temperature_K, 0));
  if (r.fuel !== "manual") extra("Air-fuel ratio (λ)", `${fmt(r.air_fuel_ratio, 1)} (λ ${fmt(r.lambda_air, 2)})`);
  if (Math.abs(r.boost_pressure_Pa) > 1000) extra("Boost", uval("press", r.boost_pressure_Pa, 2));
  document.getElementById("breakdownRows").innerHTML = rows.join("");

  renderSummary(r);
  renderAnalysis(r);
  renderConfig(r);
  drawAllDiagrams();
}

/** Arrangement + breathing analysis. Only present once an engine is built. */
function renderConfig(r) {
  const card = document.getElementById("configCard");
  if (!card) return;
  const L = r.layout;
  const hasDepth = L || r.volumetric_efficiency != null
    || r.residual_fraction != null || r.turbine_pressure_ratio != null
    || r.mean_gamma != null;
  if (!hasDepth) { card.hidden = true; return; }
  card.hidden = false;

  // The Python side stays ASCII-only; the console is where it gets its degree sign.
  const pretty = (s) => String(s).replace(/ deg /g, "° ");
  document.getElementById("configName").textContent =
    L ? pretty(L.description) : r.volumetric_efficiency != null ? "custom valvetrain" : "gas model";

  const rows = [];
  const add = (label, val, tip) => rows.push(
    `<div class="row"><span class="rk">${label}${tip ? info(tip) : ""}</span><span class="rv">${val}</span></div>`);
  const group = (title) => rows.push(`<div class="row-group">${title}</div>`);

  if (L) {
    group("Architecture");
    add("Arrangement", pretty(L.description));
    add("Banks / heads", `${L.banks} × ${L.cylinders_per_bank}`);
    add("Crank throws", `${L.crank_throws} on ${L.main_bearings} mains`,
      "An opposed pair shares one throw station, which is why a flat-six runs fewer mains than an inline-six.");
    const gaps = [...new Set(L.firing_intervals_deg.map((g) => Math.round(g)))].join(" / ");
    add("Firing", `${L.even_fire ? "even" : "uneven"} · ${gaps}°`,
      `Ideal interval is 720°/${L.cylinders} = ${fmt(L.ideal_firing_interval_deg, 0)}°. A shared crankpin fires its pair one bank-angle apart, so only a bank angle equal to the ideal gives even firing.`);
    add("Friction scale", `${fmt(L.friction_scale, 3)}×`,
      "Coarse model correction for bearing and head count, anchored so an inline-four reads 1.000. A model parameter, not a measurement.");
  }
  if (r.effective_compression_ratio != null || r.volumetric_efficiency != null
      || r.residual_fraction != null || r.turbine_pressure_ratio != null
      || r.exhaust_temperature_K) {
    group("Breathing &amp; gas exchange");
  }
  if (r.effective_compression_ratio != null) {
    add("Effective CR", `${fmt(r.effective_compression_ratio, 2)}:1`,
      "V(IVC)/V_TDC, the ratio the trapped charge actually sees. Below the geometric ratio because the intake closes after BDC.");
    add("Expansion ratio", `${fmt(r.effective_expansion_ratio, 2)}:1`,
      "V(EVO)/V_TDC. When this exceeds the effective compression ratio the engine is running an Atkinson-style cycle.");
  }
  if (r.volumetric_efficiency != null) {
    add("Volumetric efficiency", `${fmt(r.volumetric_efficiency * 100, 1)} %`,
      "How much charge the head actually admits against what the cylinder could hold. Falls once the inlet starts choking.");
    add("Inlet Mach index", fmt(r.inlet_mach_index, 3),
      "Taylor's Z: the volume flow the piston demands over what the inlet valve can pass. Breathing falls away past about 0.5.");
    add("Exhaust Mach index", fmt(r.exhaust_mach_index, 3));
  }
  if (r.valve_overlap_deg != null) {
    add("Valve overlap", `${fmt(r.valve_overlap_deg, 0)}°`,
      "Crank degrees with both valves open around gas-exchange TDC. While both are open the intake and exhaust are connected, so the pressure across them either scavenges the residual out (boosted) or draws it back in (throttled).");
    add("Closed period", `${fmt(r.closed_period_deg, 0)}°`,
      "Crank degrees actually integrated: intake-valve close through to exhaust-valve open.");
  }
  if (r.residual_fraction != null) {
    add("Residual gas", `${fmt(r.residual_fraction * 100, 1)} %`,
      "Burned gas from the last cycle still in the clearance volume when the intake shuts. It is hot, so it warms the charge, and already burned, so it dilutes. This is internal EGR.");
    add("Charge temp at IVC", `${fmt(uconv("temp", r.mixed_temperature_K), 0)} ${ulabel("temp")}`,
      "Fresh charge and hot residual after mixing. This, not the manifold temperature, is where compression starts.");
  }
  if (r.turbine_pressure_ratio != null) {
    add("Turbine expansion", `${fmt(r.turbine_pressure_ratio, 3)}×`,
      "Expansion the turbine needs to drive its compressor, solved from the turbo shaft power balance. The exhaust manifold sits this far above whatever is downstream of it.");
    add("Compressor power", uval("power", r.compressor_power_W, 1),
      "Shaft power the turbo compressor absorbs. A turbo takes it from the exhaust rather than the crank, but pays for it in back-pressure.");
  }
  if (r.exhaust_temperature_K) {
    add("Exhaust temp (EVO)", `${fmt(uconv("temp", r.exhaust_temperature_K), 0)} ${ulabel("temp")}`,
      "Gas temperature when the exhaust valve cracks open. This drives both the turbine's available energy and how much residual is left behind.");
  }
  if (r.peak_burned_temperature_K != null || r.mean_gamma != null) {
    group("Gas model");
  }
  if (r.peak_burned_temperature_K != null) {
    add("Burned zone peak", `${fmt(uconv("temp", r.peak_burned_temperature_K), 0)} ${ulabel("temp")}`,
      r.equilibrium_burned_gas
        ? "Gas temperature behind the flame front, with the burned gas at chemical equilibrium: dissociation (CO, H2, OH, H, O, NO from a Cantera table) absorbs energy at the peak and returns it as the gas recombines in expansion."
        : "Gas temperature behind the flame front, which runs hotter than the cylinder mean. Frozen composition: real dissociation absorbs energy and lowers this; switch the burned gas to equilibrium (Level 2) to include it.");
    add("End-gas peak", `${fmt(uconv("temp", r.peak_unburned_temperature_K), 0)} ${ulabel("temp")}`,
      "Unburned charge ahead of the flame, compressed but not yet burned. This is the gas that knocks, and it is what the knock margin is now judged on.");
  }
  if (r.mean_gamma != null) {
    add("Mean γ", fmt(r.mean_gamma, 4),
      "Cycle-average ratio of specific heats. Real γ falls from about 1.40 in the cool fresh charge to about 1.25 in hot products, which is why a single fixed value over-predicts peak temperature.");
    add("Gas model", (r.two_zone_combustion ? "variable cp · two-zone" : "variable cp · single zone") + (r.equilibrium_burned_gas ? " · equilibrium burned gas" : ""),
      "Specific heats follow temperature and composition, fitted to Cantera. Two-zone tracks burned and unburned gas separately so the end-gas temperature is computed rather than estimated.");
  }
  document.getElementById("configRows").innerHTML = rows.join("");

  const verdicts = [];
  if (L) verdicts.push(`<p><span>Balance</span>${L.balance_verdict}</p>`);
  if (r.breathing_verdict) verdicts.push(`<p><span>Breathing</span>${r.breathing_verdict}</p>`);
  document.getElementById("configVerdicts").innerHTML = verdicts.join("");
}

/** Engineer-mode depth: pro readouts, energy balance, key crank states. */
function renderAnalysis(r) {
  const inp = readInputs();
  const dispL = (Math.PI / 4) * inp.bore_m * inp.bore_m * inp.stroke_m * inp.cylinders * 1000;
  const meanPS = 2 * inp.stroke_m * inp.rpm / 60;
  const cylRate = inp.cylinders * (inp.rpm / 60) * (2 / inp.strokes_per_cycle);
  const airFlow = r.trapped_mass_kg * cylRate * 1000;
  const fuelFlow = r.fuel_mass_per_cycle_kg * cylRate * 1000;
  const specOut = (r.brake_power_W / 1000) / (dispL || 1);
  const tr = r.trace || [];
  let maxdP = 0;
  for (let i = 1; i < tr.length; i++) {
    const dth = tr[i].theta_deg - tr[i - 1].theta_deg;
    if (dth > 0) { const rate = (tr[i].pressure_Pa - tr[i - 1].pressure_Pa) / 1e5 / dth; if (rate > maxdP) maxdP = rate; }
  }
  const rows = [];
  const add = (label, val, tip) => rows.push(`<div class="row"><span class="rk">${label}${tip ? info(tip) : ""}</span><span class="rv">${val}</span></div>`);
  add("Displacement", `${dispL.toFixed(2)} L`);
  add("Mean piston speed", unit === "US" ? `${fmt(meanPS * 3.280839895, 1)} ft/s` : `${fmt(meanPS, 1)} m/s`,
    "Average piston speed, the real limit on revs. Production engines top out near 20–25 m/s.");
  add("Specific output", `${fmt(specOut, 1)} kW/L`, "Power per litre, i.e. how hard it's working. ~50 kW/L NA, 100+ boosted.");
  add("Peak pressure-rise rate", `${fmt(maxdP, 1)} bar/°`, "How violently pressure climbs at combustion. High rates mean combustion noise and knock-like harshness.");
  add("Air flow", `${fmt(airFlow, 1)} g/s`);
  add("Fuel flow", `${fmt(fuelFlow, 2)} g/s`);
  document.getElementById("analysisRows").innerHTML = rows.join("");

  // energy balance: fuel heat released -> indicated work / walls / exhaust
  const heat = r.heat_released_J || 1;
  const work = Math.max(0, r.indicated_work_J);
  const wall = Math.max(0, r.wall_heat_loss_J);
  const exhaust = Math.max(0, heat - work - wall);
  const tot = work + wall + exhaust || 1;
  const segs = [["work", work, "Indicated work", "#d48a5a"], ["wall", wall, "Wall heat loss", "#d97757"], ["exhaust", exhaust, "Exhaust", "#4b5468"]];
  document.getElementById("energyBar").innerHTML = segs.map(([c, v]) => `<div class="ebar-seg ${c}" style="flex-grow:${(v / tot).toFixed(4)}"></div>`).join("");
  document.getElementById("energyLegend").innerHTML = segs.map(([c, v, lab, col]) => `<span><i style="background:${col}"></i>${lab} <b>${fmt(v / heat * 100, 0)}%</b></span>`).join("");

  // key crank states from the trace
  const nearest = (th) => tr.reduce((b, t, i) => Math.abs(t.theta_deg - th) < Math.abs(tr[b].theta_deg - th) ? i : b, 0);
  let peakI = 0;
  for (let i = 1; i < tr.length; i++) if (tr[i].pressure_Pa > tr[peakI].pressure_Pa) peakI = i;
  const points = [["BDC (IVC)", -180], ["Ignition", inp.combustion_start_deg], ["Peak", null], ["EVO", 180]];
  const head = document.getElementById("stateHead"), body = document.getElementById("stateBody");
  if (head) head.innerHTML = `<tr><th class="s-name">Point</th><th>θ°</th><th>T ${ulabel("temp")}</th><th>P ${ulabel("press")}</th><th>V ${ulabel("vol")}</th></tr>`;
  if (body) body.innerHTML = points.map(([name, th]) => {
    const idx = th === null ? peakI : nearest(th); const t = tr[idx]; if (!t) return "";
    return `<tr><td class="s-name">${name}</td><td>${fmt(t.theta_deg, 0)}</td><td>${fmt(uconv("temp", t.temperature_K), 0)}</td><td>${fmt(uconv("press", t.pressure_Pa), 1)}</td><td>${fmt(uconv("vol", t.volume_m3), 1)}</td></tr>`;
  }).join("");
}

/** Plain-English description of the engine for Enthusiast mode. */
function renderSummary(r) {
  const el = document.getElementById("summaryText");
  if (!el) return;
  const inp = readInputs();                         // SI values (bore/stroke in m)
  const cyl = inp.cylinders;
  const dispL = (Math.PI / 4) * inp.bore_m * inp.bore_m * inp.stroke_m * cyl * 1000;
  const fuel = inp.fuel;
  const aspWord = inp.aspiration === "turbocharged" ? "turbo" : inp.aspiration === "supercharged" ? "supercharged" : "naturally aspirated";
  const typeWord = fuel === "diesel" ? "diesel" : fuel === "ethanol" ? "ethanol" : fuel === "methanol" ? "methanol" : "petrol";
  const hp = Math.round(r.brake_power_W * 1.34102209e-3);
  const tq = unit === "US" ? `${Math.round(r.brake_torque_Nm * 0.737562149)} lb·ft` : `${Math.round(r.brake_torque_Nm)} N·m`;
  const lam = r.lambda_air;
  const mix = lam > 1.05 ? "lean" : lam < 0.95 ? "rich" : "stoichiometric";
  const cr = inp.compression_ratio;
  let line = `A <b>${dispL.toFixed(1)} L ${aspWord} ${typeWord} ${cyl}-cylinder</b>, about <b>${hp} hp</b> and <b>${tq}</b> at ${Math.round(inp.rpm)} rpm. `;
  line += fuel === "diesel"
    ? `It squeezes the air to <b>${cr.toFixed(0)}:1</b> until it self-ignites the injected fuel (no spark plug), running ${mix} (λ ${fmt(lam, 2)}, as diesels do). `
    : `A spark plug lights a ${mix} mix (λ ${fmt(lam, 2)}) at <b>${cr.toFixed(1)}:1</b> compression. `;
  const warns = r.operating_warnings || [];
  if (warns.some((w) => w.kind === "knock")) line += `⚠ It is <b>knocking</b>: too much compression or boost for this fuel. Back it off or run higher octane.`;
  else if (warns.some((w) => w.kind === "smoke")) line += `⚠ It is over-fuelled into <b>smoke</b>. Lean out the fuelling.`;
  else if (warns.some((w) => w.kind === "lean_misfire")) line += `⚠ The mixture is too lean to fire cleanly.`;
  else if (warns.some((w) => w.kind === "no_brake_work")) line += `⚠ Friction and pumping outweigh the combustion work here: the engine cannot run itself at this point.`;
  else if (warns.some((w) => w.kind === "model_range" || w.kind === "solver")) line += `⚠ This point is outside what the gas model covers, so read the figures as indicative.`;
  else if (warns.some((w) => w.kind === "rich_mixture")) line += `It is running rich: there is not enough air to burn all the fuel, so the extra fuel leaves unburned. In this model it costs fuel without adding power.`;
  else line += `No knock or smoke flags: a healthy operating point.`;
  el.innerHTML = line;
}

/* ---------- canvas helpers ---------- */
/* The height attribute is the pixel buffer, overwritten below with height x
   density, so it is never read back as a size: a hidden canvas would grow on
   every redraw. The design height is recorded once, before the first draw. */
function designHeight(canvas, fallback) {
  if (!canvas.dataset.designH) canvas.dataset.designH = canvas.getAttribute("height") || fallback;
  return Number(canvas.dataset.designH);
}
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888";


/* ---------- diagrams ---------- */
const DIAGRAMS = {
  pv: {
    title: "P–V loop", loop: true, color: () => cssVar("--c-pv"),
    x: (t) => uconv("vol", t.volume_m3), y: (t) => uconv("press", t.pressure_Pa),
    xlab: () => `Volume [${ulabel("vol")}]`, ylab: () => `Pressure [${ulabel("press")}]`,
  },
  ts: {
    title: "T–s loop", loop: true, color: () => cssVar("--c-temp"),
    x: (t) => t.entropy_J_per_kg_K, y: (t) => uconv("temp", t.temperature_K),
    xlab: () => "Entropy [J/kg·K]", ylab: () => `Temperature [${ulabel("temp")}]`,
  },
  ptheta: {
    title: "P–θ", loop: false, color: () => cssVar("--c-pv"),
    x: (t) => t.theta_deg, y: (t) => uconv("press", t.pressure_Pa),
    xlab: () => "Crank angle [°]", ylab: () => `Pressure [${ulabel("press")}]`,
  },
  ttheta: {
    title: "T–θ", loop: false, color: () => cssVar("--c-temp"),
    x: (t) => t.theta_deg, y: (t) => uconv("temp", t.temperature_K),
    xlab: () => "Crank angle [°]", ylab: () => `Temperature [${ulabel("temp")}]`,
  },
};





/** "Volume [L]" as the label and unit the chart wants */
const axisOf = (text) => {
  const m = /^(.*?)\s*\[([^\]]+)\]$/.exec(text);
  return m ? { label: m[1], unit: m[2] } : { label: text };
};
function drawChart(canvas, kind) {
  const trace = lastResult?.trace || [];
  if (!canvas || trace.length < 2) return;
  const d = DIAGRAMS[kind];
  const pts = (tr) => tr.map((t) => [d.x(t), d.y(t), t.theta_deg]);
  const near = (deg) => trace.reduce((a, t) => (Math.abs(t.theta_deg - deg) < Math.abs(a.theta_deg - deg) ? t : a));
  const y = axisOf(d.ylab());
  window.DASPlot.draw(canvas, {
    title: d.title, x: axisOf(d.xlab()), y: [{ ...y, zero: !d.loop }], link: "theta", hold: trace[markerIdx]?.theta_deg ?? null,
    // the previous solve shares the axes, so a smaller loop looks smaller
    series: [...(ghostTrace ? [{ name: "Before this change", color: "var(--text-3)", prev: true, loop: false, pts: pts(ghostTrace) }] : []),
      { name: y.label, color: `var(--c-${/^p/.test(kind) ? "pv" : "temp"})`, loop: d.loop, pts: pts(trace) }],
    points: d.loop ? [[0, "TDC"], [-180, "BDC"]].map(([deg, label]) => ({ x: d.x(near(deg)), y: d.y(near(deg)), label })) : [],
    marks: d.loop ? [] : [{ x: 0, label: "TDC" }],
  });
}

function drawAllDiagrams() {
  const pair = diagramMode === "loop" ? ["pv", "ts"] : ["ptheta", "ttheta"];
  const ta = document.getElementById("titleA"), tb = document.getElementById("titleB");
  if (ta) ta.textContent = DIAGRAMS[pair[0]].title;
  if (tb) tb.textContent = DIAGRAMS[pair[1]].title;
  drawChart(document.getElementById("canvasA"), pair[0]);
  drawChart(document.getElementById("canvasB"), pair[1]);
  const note = document.getElementById("diagramNote");
  if (!note) return;
  const base = diagramMode === "loop"
    ? "Two closed loops, live: the P–V area is the indicated work, the T–s area the net heat. Compression and expansion run near-isentropic; combustion sweeps both rightward. Drag any control and watch them respond."
    : "Cylinder pressure and temperature versus crank angle. TDC is 0°; the spike just after TDC is combustion.";
  // An unexplained faint line reads as a rendering bug, so say what it is.
  note.textContent = ghostTrace
    ? `${base} The dashed outline is where you were before this change. Both are drawn on the same axes, so the difference is real.`
    : base;
}

/* ---------- living engine animation (the centerpiece) ----------
 * A four-stroke crank-angle clock: animTheta runs 0..720 (0 = TDC of intake,
 * 360 = TDC firing). The piston follows the same slider-crank kinematics as the
 * solver; valves, spark and charge colour follow the cycle; and during the
 * closed strokes (compression + power) the marker tracks the real P–V/T–s loop.
 */
let animTheta = 0;
let animPlaying = true;
let animLast = 0;
let lastLoopDraw = 0;
let lastLoopMarker = -1;
let engineVisible = true;
// A paused engine only needs repainting when something it draws has changed:
// a new solve, an edited input, a resize, or coming back into view.
let engineDirty = true;
let lastStrokeLabel = "";

const inputVal = (key, fallback) => {
  const el = document.querySelector(`[data-key="${key}"]`);
  const v = el ? parseFloat(el.value) : NaN;
  return Number.isNaN(v) ? fallback : v;
};

function strokeName(a) {
  a = ((a % 720) + 720) % 720;
  return a < 180 ? "Intake" : a < 360 ? "Compression" : a < 540 ? "Power" : "Exhaust";
}

/** Trace index for the loop marker, or null during the gas-exchange strokes. */
function engineTraceIndex(a) {
  a = ((a % 720) + 720) % 720;
  const trace = lastResult && lastResult.trace;
  if (!trace || !trace.length || a < 180 || a > 540) return null;
  const tt = a - 360; // crank angle in the trace frame (-180..180)
  let best = 0;
  for (let i = 1; i < trace.length; i++) {
    if (Math.abs(trace[i].theta_deg - tt) < Math.abs(trace[best].theta_deg - tt)) best = i;
  }
  return best;
}

function gasTemperature(a) {
  const intakeT = inputVal("intake_temperature_K", 330);
  const t = traceAt(a);
  if (t) return t.temperature_K;
  // gas-exchange strokes: cool fresh charge on intake, hot residual on exhaust
  const aa = ((a % 720) + 720) % 720;
  const endT = lastResult && lastResult.trace.length ? lastResult.trace[lastResult.trace.length - 1].temperature_K : intakeT * 2;
  return aa < 180 ? intakeT : endT;
}

const norm = (v, lo, hi) => Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo)));

/** The trace linearly interpolated at crank angle a, or null during gas exchange.
 *
 * The marker on the P-V loop wants the nearest real point, but the drawing does
 * not: snapping the flame to 1.5-degree trace steps made it grow in visible
 * jumps once the burn was slowed down enough to watch. Binary search, because
 * this runs several times a frame on a 241-point trace.
 */
function traceAt(a) {
  a = ((a % 720) + 720) % 720;
  const trace = lastResult && lastResult.trace;
  if (!trace || trace.length < 2 || a < 180 || a > 540) return null;
  const tt = a - 360;
  let lo = 0, hi = trace.length - 1;
  if (tt <= trace[0].theta_deg) return trace[0];
  if (tt >= trace[hi].theta_deg) return trace[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].theta_deg <= tt) lo = mid; else hi = mid;
  }
  const p0 = trace[lo], p1 = trace[hi];
  const f = (tt - p0.theta_deg) / Math.max(1e-9, p1.theta_deg - p0.theta_deg);
  const mix = (k) => (p0[k] == null || p1[k] == null) ? p0[k] : p0[k] + (p1[k] - p0[k]) * f;
  return {
    temperature_K: mix("temperature_K"),
    pressure_Pa: mix("pressure_Pa"),
    burned_fraction: mix("burned_fraction"),
    burned_volume_fraction: mix("burned_volume_fraction"),
    unburned_temperature_K: mix("unburned_temperature_K"),
    burned_temperature_K: mix("burned_temperature_K"),
  };
}

/** Zone state at this crank angle, or null when the solve had only one zone. */
function engineZoneState(a) {
  if (!lastResult || !lastResult.trace) return null;
  const t = traceAt(a);
  if (!t || t.burned_volume_fraction == null) return null;
  return {
    burnedVolumeFraction: t.burned_volume_fraction,
    unburnedT: t.unburned_temperature_K,
    burnedT: t.burned_temperature_K,
    peakUnburnedT: lastResult.peak_unburned_temperature_K || 1400,
    peakBurnedT: lastResult.peak_burned_temperature_K || 2800,
    knock: (lastResult.operating_warnings || []).some((w) => w.kind === "knock"),
  };
}

/* Draw the chamber as two zones.
 *
 * The flame starts at the plug and grows outward, so the burned region is a
 * disc centred on the plug and clipped to the chamber. Early on it is a true
 * half-disc kernel — area pi r^2 / 2 — which is where the radius comes from;
 * past about 60% burned that under-fills the corners, so the radius eases up to
 * the one that reaches the far corner. The area being matched is the burned
 * *volume* fraction, not the mass fraction: burned gas is several times less
 * dense, so it fills the chamber far faster than it burns.
 */
function drawTwoZoneCharge(ctx, o) {
  const { xL, headY, borePx, chamberH, cx } = o;
  const f = Math.max(0, Math.min(1, o.burnedFraction));

  ctx.save();
  ctx.beginPath();
  ctx.rect(xL, headY, borePx, chamberH);
  ctx.clip();

  // Unburned end-gas fills the chamber first; the burned zone is painted over it.
  const cool = ctx.createLinearGradient(0, headY, 0, headY + chamberH);
  cool.addColorStop(0, o.unburnedTint);
  cool.addColorStop(1, "rgba(20,16,14,0.30)");
  ctx.fillStyle = cool;
  ctx.fillRect(xL, headY, borePx, chamberH);

  if (f > 0.002) {
    const area = borePx * chamberH;
    const rKernel = Math.sqrt((2 * f * area) / Math.PI);
    const rMax = Math.hypot(borePx / 2, chamberH) * 1.02;
    // Ease from the kernel radius to full coverage over the back half of the burn.
    const ease = Math.max(0, Math.min(1, (f - 0.55) / 0.45));
    const r = Math.min(rKernel, rMax) * (1 - ease) + rMax * ease;

    // A premixed flame is not a circle. Turbulence wrinkles the front, and the
    // wrinkling grows as the kernel grows and dies as the flame reaches the
    // walls. Three drifting harmonics are enough to read as turbulent without
    // reading as noise.
    const t = o.now || 0;
    const wrinkle = 0.075 * smooth(0.01, 0.12, f) * (1 - smooth(0.80, 0.99, f));
    const frontPath = (scale) => {
      ctx.beginPath();
      const N = 72;
      for (let i = 0; i <= N; i++) {
        const phi = (i / N) * Math.PI * 2;
        const n = 0.55 * Math.sin(5 * phi + 1.7 * t)
                + 0.30 * Math.sin(9 * phi - 2.3 * t + 1.1)
                + 0.15 * Math.sin(14 * phi + 3.1 * t + 2.3);
        const rr = r * scale * (1 + wrinkle * n);
        const x = cx + Math.cos(phi) * rr, y = headY + Math.sin(phi) * rr;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    // preheat: the unburned gas just ahead of the front is already warming
    if (f < 0.985) {
      const pre = ctx.createRadialGradient(cx, headY, r * 0.96, cx, headY, r * 1.28);
      pre.addColorStop(0, "rgba(255,170,96,0.20)");
      pre.addColorStop(1, "rgba(255,170,96,0)");
      ctx.fillStyle = pre;
      ctx.fillRect(o.xL, headY, borePx, chamberH);
    }

    // burned gas: hottest at the plug where it lit first, brightening again
    // toward the front where it is still reacting
    const flame = ctx.createRadialGradient(cx, headY, 0, cx, headY, r * 1.08);
    flame.addColorStop(0, lighten(o.burnedTint, 0.18));
    flame.addColorStop(0.55, o.burnedTint);
    flame.addColorStop(0.86, o.burnedTint);
    flame.addColorStop(1, lighten(o.burnedTint, 0.35));
    ctx.fillStyle = flame;
    frontPath(1);
    ctx.fill();

    // the reaction zone: a soft halo and a thin bright line, fading out as the
    // last of the end-gas is consumed
    const live = 1 - smooth(0.90, 0.995, f);
    if (live > 0.01) {
      ctx.strokeStyle = `rgba(255,226,170,${0.20 * live})`;
      ctx.lineWidth = 7;
      frontPath(1); ctx.stroke();
      ctx.strokeStyle = `rgba(255,244,214,${0.70 * live})`;
      ctx.lineWidth = 1.2;
      frontPath(1); ctx.stroke();
    }
  }

  // End-gas about to autoignite: give the far corners a hot edge, which is
  // exactly where knock starts.
  if (o.knock && f > 0.05 && f < 0.98) {
    const glow = ctx.createLinearGradient(xL, 0, xL + borePx, 0);
    glow.addColorStop(0, "rgba(255,138,74,0.42)");
    glow.addColorStop(0.28, "rgba(255,138,74,0)");
    glow.addColorStop(0.72, "rgba(255,138,74,0)");
    glow.addColorStop(1, "rgba(255,138,74,0.42)");
    ctx.fillStyle = glow;
    ctx.fillRect(xL, headY, borePx, chamberH);
  }

  ctx.restore();
}

const smooth = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/** Mix an rgb() colour toward white by k. */
function lighten(rgb, k) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (!m) return rgb;
  const c = [1, 2, 3].map((i) => Math.round(+m[i] + (255 - +m[i]) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** rgb() string mixed between two rgb() strings by k. */
function mixRgb(a, b, k) {
  const pa = /(\d+),\s*(\d+),\s*(\d+)/.exec(a), pb = /(\d+),\s*(\d+),\s*(\d+)/.exec(b);
  if (!pa || !pb) return a;
  const c = [1, 2, 3].map((i) => Math.round(+pa[i] + (+pb[i] - +pa[i]) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/* Chamber colour through the two gas-exchange strokes, where the solver trace
 * does not reach.
 *
 * The trace covers compression and power only. Outside it the chamber used to
 * fall back to a flat temperature lookup, so at bottom dead centre the glowing
 * burned charge snapped to a dark residual in a single frame, and at the start
 * of intake the residual snapped to cold fresh charge. Now exhaust starts from
 * exactly the colour the power stroke ended on and fades as the gas leaves, and
 * intake starts from that residual and cools as fresh charge comes in. Both
 * ends meet the trace without a seam.
 */
const RESIDUAL_TINT = "rgb(62,52,46)";
function gasExchangeTint(a, Tmin, Tmax) {
  a = ((a % 720) + 720) % 720;
  const fresh = gasTint(0);
  if (a >= 540) {
    const zone = engineZoneState(540);
    const endTint = zone
      ? gasTint(0.55 + 0.45 * norm(zone.burnedT, 1400, zone.peakBurnedT))
      : gasTint(norm(gasTemperature(540), Tmin, Tmax));
    return mixRgb(endTint, RESIDUAL_TINT, smooth(540, 700, a));
  }
  if (a < 180) return mixRgb(RESIDUAL_TINT, fresh, smooth(0, 110, a));
  return gasTint(norm(gasTemperature(a), Tmin, Tmax));
}

function gasTint(tnorm) {
  // steel-blue (cool) -> amber -> bright cream (combustion)
  const stops = [[74, 92, 120], [212, 138, 90], [255, 216, 150]];
  let a0, a1, f;
  if (tnorm < 0.6) { a0 = stops[0]; a1 = stops[1]; f = tnorm / 0.6; }
  else { a0 = stops[1]; a1 = stops[2]; f = (tnorm - 0.6) / 0.4; }
  const m = (i) => Math.round(a0[i] + (a1[i] - a0[i]) * Math.max(0, Math.min(1, f)));
  return `rgb(${m(0)},${m(1)},${m(2)})`;
}

/** Crank degrees each valve is off its seat, on the 0..720 clock: the timing of
 *  an engine from the builder, or plain dead-centre timing without one, which is
 *  what the solver assumes too. */
function valveWindow(kind) {
  const v = builderExtras && builderExtras.valve_timing;
  const d = (k) => (v && Number.isFinite(+v[k]) ? +v[k] : 0);
  return kind === "intake"
    ? [-d("intake_open_btdc_deg"), 180 + d("intake_close_abdc_deg")]
    : [540 - d("exhaust_open_bbdc_deg"), 720 + d("exhaust_close_atdc_deg")];
}
/** Degrees from the middle of a valve's window, -360..360. */
function valveAngle(a, [from, to]) {
  const d = ((((a - (from + to) / 2) % 720) + 1080) % 720) - 360;
  return d;
}
/** Fraction of full lift: a cam that opens and closes its valve without a jolt. */
function valveLift(a, kind) {
  const win = valveWindow(kind), u = 1 - Math.abs(valveAngle(a, win)) / Math.max(1, (win[1] - win[0]) / 2);
  return u <= 0 ? 0 : Math.sin(u * Math.PI / 2) ** 2;
}

/* ---------- the lit cutaway ----------
 * engine-view.js draws it. This part turns the solved cycle into what it needs.
 */
let engineView;                 // undefined until first asked for, null where it cannot run
let engineBg = null, burnPeak = { of: null, rate: 1 };
/** The colour behind the engine, undone through the renderer's own tone curve
 *  so the picture meets the panel without a visible edge. */
function panelLight() {
  if (engineBg) return engineBg;
  const el = document.getElementById("engineCanvas"), m = /(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(el.parentElement).backgroundColor);
  const rgb = m && m[4] !== "0" ? [+m[1], +m[2], +m[3]] : [13, 15, 18];
  const shown = (x) => { x *= 1.12; return Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) ** (1 / 2.2); };
  return (engineBg = rgb.map((c) => { let lo = 0, hi = 4; for (let i = 0; i < 30; i++) { const q = (lo + hi) / 2; if (shown(q) < c / 255) lo = q; else hi = q; } return lo; }));
}
/** Share of the charge burning per degree, against the fastest in this cycle. */
function burnRate(a) {
  const tr = lastResult && lastResult.trace;
  if (!tr || tr.length < 3) return 0;
  if (burnPeak.of !== tr) {
    let top = 1e-6;
    for (let i = 1; i < tr.length; i++) top = Math.max(top, (tr[i].burned_fraction - tr[i - 1].burned_fraction) / Math.max(1e-6, tr[i].theta_deg - tr[i - 1].theta_deg));
    burnPeak = { of: tr, rate: top };
  }
  const p = traceAt(a - 1), q = traceAt(a + 1);
  return p && q ? Math.max(0, Math.min(1, (q.burned_fraction - p.burned_fraction) / 2 / burnPeak.rate)) : 0;
}

/** Everything the renderer draws at crank angle a, in bore radii. */
function engineState(w, h, a) {
  const cr = Math.max(1.5, inputVal("compression_ratio", 10.5)), rpm = inputVal("rpm", 3000), phi = inputVal("equivalence_ratio", 1);
  const q = Math.max(0.5, Math.min(2, inputVal("bore_m", 0.086) / inputVal("stroke_m", 0.086)));    // bore radius over throw
  const fuel = (document.querySelector('[data-key="fuel"]') || {}).value || "gasoline", diesel = ignitionOf(fuel) === "compression";
  const rod = Math.min(inputVal("rod_ratio", 3.5), h < 420 ? 2.7 : 3.1);                             // shortened to fit; the motion uses this length too
  const TOP = 1.70, HEIGHT = 1.10, PIN = 0.66, WALL = 1.42, gap = 2 / (cr - 1);
  const throwPx = Math.min((h - 14) / (q * (TOP + PIN + 0.14) + gap + 1 + rod + 1.33), (w - 12) / (2 * WALL * q), (w - 12) / (2.66 + 0.28 * q));
  const R = throwPx * q, r = 1 / q, L = rod * r, clear = gap * r, tall = throwPx * (q * (TOP + PIN + 0.14) + gap + 1 + rod + 1.33);
  const th = a * Math.PI / 180, drop = r * (1 - Math.cos(th)) + L - Math.sqrt(L * L - (r * Math.sin(th)) ** 2);
  const crown = -clear - drop, H = clear + drop, centre = -clear - PIN - r - L;

  // --- the gas, from the solved cycle -----------------------------------------
  const t = traceAt(a), end = lastResult && lastResult.trace && lastResult.trace[lastResult.trace.length - 1], shut = valveLift(a, "exhaust") === 0;
  const Tin = inputVal("intake_temperature_K", 330), aa = ((a % 720) + 720) % 720;
  let burned = 0, glow = 0, Tb = 2000, haze = 0.5, warm = 0;
  if (t) {
    burned = Math.max(0, Math.min(1, t.burned_volume_fraction ?? t.burned_fraction ?? 0));
    Tb = t.burned_temperature_K && burned > 0 ? t.burned_temperature_K : t.temperature_K;
    glow = burned > 0.0005 ? burnedGlow(Tb, t.pressure_Pa) : 0;
    haze = 0.30 * Math.min(3, ((t.pressure_Pa / 1e5) * (Tin / Math.max(200, t.temperature_K))) ** 0.4) * (1 - 0.72 * burned);
    warm = burned;
  }
  if (aa >= 540 || (t && !shut)) {              // blowdown and exhaust: the last solved gas, leaving
    const left = 1 - smooth(540, 660, aa); burned = 1; warm = 1; Tb = end ? end.temperature_K : 1400;
    glow = end ? burnedGlow(Tb, end.pressure_Pa) * left : 0; haze = 0.42;
  } else if (aa < 180) { warm = 1 - smooth(5, 90, aa); haze = 0.42 + 0.16 * smooth(20, 120, aa); }
  const winI = valveWindow("intake"), winE = valveWindow("exhaust"), rad = Math.PI / 180, speed = Math.abs(Math.sin(th)), blow = aa > 500 && aa < 620 ? 0.7 : 0;
  const li = valveLift(a, "intake"), le = valveLift(a, "exhaust"), fire = 360 + inputVal("combustion_start_deg", diesel ? -8 : -15), da = (((a - fire) % 720) + 720) % 720;
  const rich = smooth(1.02, 1.3, phi), front = diesel ? [1, 0.62, 0.24] : [0.26 + 0.74 * rich, 0.50 + 0.22 * rich, 1 - 0.66 * rich];
  return {
    w, h, cx: w / 2, deckY: (h - tall) / 2 + TOP * R, R, halfWall: WALL, time: performance.now() / 1000, turbulence: 0.05 + 0.10 * Math.min(1, rpm / 7000),
    uPis: [crown, HEIGHT, crown - PIN, -clear - 2 * r - HEIGHT * 0.90], uCrk: [centre, r, th, 1.33 * r + 0.14],
    uVal: [0.17 * li, 0.17 * le, valveAngle(a, winI) / 2 * rad, valveAngle(a, winE) / 2 * rad], uCam: [(winI[1] - winI[0]) / 4 * rad, (winE[1] - winE[0]) / 4 * rad, 0.17, 0],
    uGas: [flameRadius(burned, H), glow, aa < 540 ? burnRate(a) : 0, H], uMix: [haze, warm, li * (0.25 + 0.75 * speed), le * Math.max(blow, 0.25 + 0.75 * speed)],
    uHot: blackbody(Tb), uFront: front, uBg: panelLight(),
    uIgn: [diesel ? 1 : 0, diesel ? (da < 40 ? smooth(0, 1.5, da) * (1 - smooth(26, 40, da)) : 0) : (da < 22 ? Math.min(1, da / 0.6) * Math.exp(-da / 6) : 0), 0.95 * (1 - Math.exp(-da / 6)),
      burned > 0.25 && burned < 0.985 && t && (lastResult.operating_warnings || []).some((x) => x.kind === "knock") ? 1 : 0],
  };
}

/** Draws the lit cutaway into the panel's canvas; false where it cannot. */
function drawLitEngine(ctx, w, h) {
  if (engineView === undefined) { try { engineView = createEngineView(); } catch (e) { engineView = null; } }
  if (!engineView) return false;
  const ok = engineView.draw({ ...engineState(w, h, animTheta), dpr: Math.min(window.devicePixelRatio || 1, 2), playing: animPlaying });
  if (!ok) { engineDirtyNext = true; return false; }
  ctx.drawImage(engineView.canvas, 0, 0, w, h);
  return true;
}
let engineDirtyNext = false;    // the shader was still being prepared: a paused engine must try again

function drawEngine() {
  const canvas = document.getElementById("engineCanvas");
  if (!canvas || canvas.clientWidth === 0) return;
  const { ctx, w, h } = sizeEngineCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  if (drawLitEngine(ctx, w, h)) { drawEngineReadout(ctx, w, h); return; }

  // The plain drawing: while the shader is being prepared, and where there is
  // no graphics hardware to run it.
  const cr = inputVal("compression_ratio", 10.5);
  const bore = inputVal("bore_m", 0.086);
  const stroke = inputVal("stroke_m", 0.086);
  const rodRatio = inputVal("rod_ratio", 3.5);

  // --- geometry -------------------------------------------------------------
  // Everything is sized from the full vertical stack so nothing leaves the
  // canvas: valve stems above the head, then clearance, half a piston, the rod,
  // the crank radius, and a crankcase deep enough to hold the counterweight.
  // The old layout anchored the head at the top pad, which put the valve stems
  // 7px off the canvas, and stopped the block just below the main journal,
  // which left half the crank hanging in space.
  const TOP = 34;                                    // valve stems + plug above the head, plus air
  const BOT = 8;
  const cx = w * 0.5;
  const visRod = Math.min(rodRatio, 3.2);            // cap rod for composition
  const headGapFactor = 2 / Math.max(1.4, cr - 1);   // clearance / crank radius
  const caseFactor = 1.42;                           // crankcase radius / crank radius
  const above = 1 + visRod + 0.45 + headGapFactor;   // journal to head, in crank radii
  const crankR = Math.min(130, (h - TOP - BOT) / (above + caseFactor));
  const strokePx = 2 * crankR;
  const rodLen = crankR * visRod;
  const pistonH = crankR * 0.9;
  const headGap = crankR * headGapFactor;            // clearance shrinks with CR
  const borePx = Math.max(78, Math.min(w * 0.36, strokePx * (bore / stroke)));
  const stack = TOP + crankR * (above + caseFactor) + BOT;
  const cyCrank = (h - stack) / 2 + TOP + crankR * above;

  const th = animTheta * Math.PI / 180;
  const dist = crankR * Math.cos(th) + Math.sqrt(rodLen * rodLen - crankR * crankR * Math.sin(th) * Math.sin(th));
  const pinY = cyCrank - dist;                          // piston-pin Y on the axis
  const crownY = pinY - pistonH * 0.5;                  // piston crown
  const crownTDC = (cyCrank - (crankR + rodLen)) - pistonH * 0.5;
  const headY = crownTDC - headGap;                     // combustion-chamber ceiling
  const xL = cx - borePx / 2, xR = cx + borePx / 2;
  const crankPinX = cx + crankR * Math.sin(th);
  const crankPinY = cyCrank - crankR * Math.cos(th);
  // The liner ends just below the skirt at bottom dead centre; below that is
  // crankcase, not bore.
  const linerBot = (cyCrank - rodLen + crankR) + pistonH * 0.5 + 6;

  // --- block and crankcase: one outline, so the overlap leaves no seam -------
  const halfW = borePx / 2 + 13;
  const caseR = Math.max(crankR * caseFactor, halfW);
  drawHousing(ctx, cx, headY - 16, halfW, cyCrank, caseR);

  // --- gas charge ---
  // With a two-zone solve the trace carries the burned volume fraction and both
  // zone temperatures, so the chamber is drawn as what it actually is: a flame
  // kernel growing out from the plug, hot burned gas behind it, cool unburned
  // end-gas pushed to the periphery. Without those the charge falls back to a
  // single bulk tint.
  const Tmin = inputVal("intake_temperature_K", 330);
  const Tmax = (lastResult && lastResult.peak_temperature_K) || 2600;
  const chamberH = Math.max(0, crownY - headY);
  const zone = engineZoneState(animTheta);

  if (zone && chamberH > 1) {
    drawTwoZoneCharge(ctx, {
      xL, xR, headY, borePx, chamberH, cx,
      burnedFraction: zone.burnedVolumeFraction,
      // Normalise each zone against its own peak, or the burned zone saturates
      // to white the instant it lights and the flame loses all its depth.
      unburnedTint: gasTint(0.55 * norm(zone.unburnedT, Tmin, zone.peakUnburnedT)),
      burnedTint: gasTint(0.55 + 0.45 * norm(zone.burnedT, 1400, zone.peakBurnedT)),
      knock: zone.knock,
      now: performance.now() / 1000,
    });
  } else {
    const tint = gasExchangeTint(animTheta, Tmin, Tmax);
    // The burned charge fills the chamber evenly at bottom dead centre, so the
    // exhaust fill starts even too and only develops its fade toward the
    // piston as the gas leaves. Starting with the fade made it appear in one
    // frame.
    const aa = ((animTheta % 720) + 720) % 720;
    const k = aa >= 540 ? smooth(540, 640, aa) : 1;
    const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(tint) || [0, 20, 16, 14];
    const bot = [20, 16, 14].map((d, i) => Math.round(+m[i + 1] + (d - +m[i + 1]) * k));
    const grad = ctx.createLinearGradient(0, headY, 0, crownY);
    grad.addColorStop(0, tint);
    grad.addColorStop(1, `rgba(${bot[0]},${bot[1]},${bot[2]},${1 - 0.75 * k})`);
    ctx.fillStyle = grad;
    ctx.fillRect(xL, headY, borePx, chamberH);
  }

  // --- cylinder walls: honed liner, ending where the crankcase begins ---
  const wallGrad = ctx.createLinearGradient(xL, 0, xR, 0);
  wallGrad.addColorStop(0, "rgba(255,255,255,0.06)"); wallGrad.addColorStop(0.5, "rgba(0,0,0,0)"); wallGrad.addColorStop(1, "rgba(0,0,0,0.10)");
  ctx.fillStyle = wallGrad; ctx.fillRect(xL, headY, borePx, linerBot - headY);
  ctx.strokeStyle = "rgba(255,255,255,0.20)"; ctx.lineWidth = 2; ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(xL, headY - 6); ctx.lineTo(xL, linerBot);
  ctx.moveTo(xR, headY - 6); ctx.lineTo(xR, linerBot);
  ctx.stroke();

  // --- cylinder head (solid block over the bore) ---
  const headGrad = ctx.createLinearGradient(0, headY - 18, 0, headY);
  headGrad.addColorStop(0, "#2b2f37"); headGrad.addColorStop(1, "#1a1d22");
  ctx.fillStyle = headGrad;
  roundRect(ctx, xL - 11, headY - 18, borePx + 22, 16, 6); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = 1;
  roundRect(ctx, xL - 11, headY - 18, borePx + 22, 16, 6); ctx.stroke();

  // --- poppet valves (intake left, exhaust right), seat at the head ---
  // cold intake reads steel, hot exhaust reads terracotta — physical coding, not brand hue
  for (const [kind, vx, tilt, col] of [["intake", cx - borePx * 0.23, -0.16, "#8fa0b5"], ["exhaust", cx + borePx * 0.23, 0.16, "#d97757"]]) {
    const lift = valveLift(animTheta, kind) * 11;
    const sx = Math.sin(tilt), cyv = Math.cos(tilt);
    const seatX = vx + sx * lift, seatY = headY + cyv * lift;
    ctx.strokeStyle = "rgba(176,182,192,0.72)"; ctx.lineWidth = 2.4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(vx - sx * 26, headY - 25); ctx.lineTo(seatX, seatY); ctx.stroke();
    ctx.lineCap = "butt";
    ctx.save(); ctx.translate(seatX, seatY); ctx.rotate(tilt);
    ctx.fillStyle = lift > 1.2 ? col : "rgba(150,156,166,0.85)";
    ctx.beginPath(); ctx.ellipse(0, 1.5, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // --- ignition: petrol fires a spark plug, diesel injects into hot air ---
  const fuel = (document.querySelector('[data-key="fuel"]') || {}).value || "gasoline";
  const compression = fuel === "diesel";
  const fire = 360 + inputVal("combustion_start_deg", compression ? -8 : -15);
  const da = (((animTheta - fire) % 720) + 720) % 720;

  const now = performance.now() / 1000;
  if (compression) {
    // injector nozzle (thin) at the head centre
    ctx.strokeStyle = "rgba(190,196,206,0.8)"; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx, headY - 21); ctx.lineTo(cx, headY - 1); ctx.stroke();
    ctx.lineCap = "butt";
    drawDieselInjection(ctx, { cx, headY, xL, borePx, depth: crownY - headY, da, now });
  } else {
    // spark plug body + centre electrode
    ctx.strokeStyle = "rgba(190,196,206,0.85)"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx, headY - 22); ctx.lineTo(cx, headY - 6); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, headY - 6); ctx.lineTo(cx, headY + 1); ctx.stroke();
    ctx.lineCap = "butt";
    drawSpark(ctx, cx, headY, da, now);
  }

  // ===== rotating assembly (back to front: pin orbit, counterweight, web, rod, piston, journals) =====
  // the crank pin's path, with a tick at top dead centre: shows where the
  // stroke comes from without needing a label
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = "rgba(255,255,255,0.07)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cyCrank, crankR, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, cyCrank - crankR - 5); ctx.lineTo(cx, cyCrank - crankR + 3); ctx.stroke();

  drawCrank(ctx, cx, cyCrank, th, crankR, crankPinX, crankPinY);
  drawRod(ctx, cx, pinY, crankPinX, crankPinY, borePx);
  drawPiston(ctx, cx, xL, xR, crownY, pistonH, pinY, borePx);

  // journals on top
  metalCircle(ctx, crankPinX, crankPinY, Math.max(5, crankR * 0.24), "#565b65", "#2a2d34");
  ctx.fillStyle = engineAccent(); ctx.beginPath(); ctx.arc(crankPinX, crankPinY, Math.max(2, crankR * 0.08), 0, Math.PI * 2); ctx.fill();
  metalCircle(ctx, cx, cyCrank, Math.max(6, crankR * 0.32), "#51565f", "#23262d");
  ctx.fillStyle = "#15171b"; ctx.beginPath(); ctx.arc(cx, cyCrank, Math.max(2, crankR * 0.09), 0, Math.PI * 2); ctx.fill();

  drawEngineReadout(ctx, w, h);
}

function drawEngineReadout(ctx, w, h) {
  // crank-angle readout, bottom left: the number the P-V marker is keyed to
  ctx.font = `500 11px ${engineMono()}`;
  ctx.textBaseline = "alphabetic";
  const deg = `\u03b8 ${String(Math.floor(animTheta)).padStart(3, "\u2007")}\u00b0`;
  ctx.fillStyle = "rgba(255,255,255,0.42)";
  ctx.fillText(deg, 12, h - 12);
  ctx.fillStyle = "rgba(255,255,255,0.20)";
  ctx.fillText(" / 720\u00b0", 12 + ctx.measureText(deg).width, h - 12);

  // The slow-down is a presentation choice, so the canvas owns up to it.
  const slow = 1 - playbackRate(animTheta);
  if (animPlaying && slow > 0.12) {
    ctx.textAlign = "right";
    ctx.fillStyle = `rgba(212, 138, 90,${Math.min(0.72, (slow - 0.12) * 1.25)})`;
    ctx.fillText("slow motion through combustion", w - 12, h - 12);
    ctx.textAlign = "left";
  }
}

/* Cylinder block running down into a round crankcase, as one closed outline.
   Two stacked shapes would paint a translucent fill twice where they overlap
   and stroke a line straight across the crank. */
function drawHousing(ctx, cx, top, halfW, cyCrank, caseR) {
  const r = 11;
  const yMeet = cyCrank - Math.sqrt(Math.max(0, caseR * caseR - halfW * halfW));
  const a0 = Math.atan2(yMeet - cyCrank, halfW);         // upper-right meeting point
  ctx.beginPath();
  ctx.moveTo(cx - halfW + r, top);
  ctx.lineTo(cx + halfW - r, top);
  ctx.arcTo(cx + halfW, top, cx + halfW, top + r, r);
  ctx.lineTo(cx + halfW, yMeet);
  ctx.arc(cx, cyCrank, caseR, a0, Math.PI - a0, false);  // clockwise, round the bottom
  ctx.lineTo(cx - halfW, top + r);
  ctx.arcTo(cx - halfW, top, cx - halfW + r, top, r);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, top, 0, cyCrank + caseR);
  g.addColorStop(0, "rgba(255,255,255,0.035)");
  g.addColorStop(1, "rgba(255,255,255,0.018)");
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 1; ctx.stroke();
}

/* Petrol ignition.
 *
 * A ground electrode hooks under the centre electrode so the arc has a gap to
 * jump. The discharge is a fast breakdown followed by an exponential afterglow,
 * and the arc itself is re-struck about 25 times a second so it flickers like a
 * real discharge instead of sitting there as a fixed zigzag. Everything is
 * keyed to degrees after firing, so it stays locked to the cycle at any speed.
 */
function drawSpark(ctx, cx, headY, da, now) {
  const gapY = headY + 7;
  ctx.strokeStyle = "rgba(176,182,192,0.8)"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx + 6, headY - 1); ctx.lineTo(cx + 6, gapY); ctx.lineTo(cx + 1.5, gapY); ctx.stroke();
  ctx.lineCap = "butt";
  if (da > 36) return;

  const glowI = Math.min(1, da / 1.5) * Math.exp(-Math.max(0, da - 1.5) / 9);
  const r = 5 + 24 * (1 - Math.exp(-da / 6));
  const cy = headY + 4;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, `rgba(236,243,255,${0.92 * glowI})`);
  g.addColorStop(0.35, `rgba(150,180,255,${0.36 * glowI})`);
  g.addColorStop(1, "rgba(120,150,255,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

  if (da < 16) {
    const seed = Math.floor(now * 25);
    const rnd = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    const arcI = (1 - da / 16) * (0.7 + 0.3 * rnd(9));
    ctx.save();
    ctx.strokeStyle = `rgba(246,249,255,${arcI})`; ctx.lineWidth = 1.3; ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(170,196,255,0.95)"; ctx.shadowBlur = 7 * arcI;
    ctx.beginPath(); ctx.moveTo(cx, headY + 1);
    for (let i = 1; i < 4; i++) {
      const t = i / 4;
      ctx.lineTo(cx + 0.4 + (rnd(i) - 0.5) * 4.2, headY + 1 + t * (gapY - headY - 1));
    }
    ctx.lineTo(cx + 1.5, gapY);
    ctx.stroke();
    ctx.restore();
  }
}

/* Diesel injection and autoignition.
 *
 * Fuel leaves the nozzle as plumes that penetrate fast and then slow, angled
 * out into the bowl. After an ignition delay the plume tips autoignite first,
 * where the spray has mixed with the hottest air, and those kernels swell and
 * merge. No spark: compression ignition starts in several places at once.
 */
function drawDieselInjection(ctx, o) {
  const { cx, headY, xL, borePx, depth, da, now } = o;
  if (da > 70 || depth < 1) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(xL, headY, borePx, depth); ctx.clip();

  const inject = 1 - smooth(26, 40, da);
  const reach = (1 - Math.exp(-da / 6)) * borePx * 0.5;
  const angles = [-72, -48, 48, 72];
  const tips = [];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i] * Math.PI / 180;
    const dx = Math.sin(a), dy = Math.cos(a);
    const tx = cx + dx * reach, ty = headY + dy * reach;
    tips.push([tx, ty]);
    if (inject <= 0.01) continue;
    const half = (1.2 + reach * 0.16) * (1 + 0.08 * Math.sin(now * 31 + i * 1.7));
    const px = -dy, py = dx;
    const grad = ctx.createLinearGradient(cx, headY, tx, ty);
    grad.addColorStop(0, `rgba(205,218,240,${0.62 * inject})`);
    grad.addColorStop(1, `rgba(205,218,240,0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, headY + 1);
    ctx.lineTo(tx + px * half, ty + py * half);
    ctx.lineTo(tx - px * half, ty - py * half);
    ctx.closePath(); ctx.fill();
  }

  const lit = smooth(4, 10, da) * Math.exp(-Math.max(0, da - 14) / 20);
  if (lit > 0.01) {
    const kr = 3 + 15 * smooth(4, 26, da);
    for (const [tx, ty] of tips) {
      const k = ctx.createRadialGradient(tx, ty, 0, tx, ty, kr);
      k.addColorStop(0, `rgba(255,198,120,${0.85 * lit})`);
      k.addColorStop(0.5, `rgba(240,128,56,${0.40 * lit})`);
      k.addColorStop(1, "rgba(240,128,56,0)");
      ctx.fillStyle = k; ctx.beginPath(); ctx.arc(tx, ty, kr, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

/* Crank throw with a counterweight opposite the pin. The cheek wraps the main
   journal and swells away from the pin through concave flanks, the way a real
   crank cheek is shaped. Straight radial flanks read as a fan blade, and the
   original 200-degree pie slice read as a clock hand. */
function drawCrank(ctx, cx, cy, th, crankR, px, py) {
  const a = th - Math.PI / 2;                 // canvas angle of the pin (0 = right)
  const cw = a + Math.PI;                     // the counterweight points away from it
  const cwR = crankR * 1.0, hubR = crankR * 0.48;
  const P = (ang, r) => [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
  const span = 0.36 * Math.PI;                // half-width of the outer arc
  const hubSpan = 0.62 * Math.PI;             // where the flanks meet the hub
  const flankAng = 0.47 * Math.PI, flankR = cwR * 0.56;   // pulls the flank inward
  ctx.beginPath();
  ctx.arc(cx, cy, cwR, cw - span, cw + span, false);
  let [qx, qy] = P(cw + flankAng, flankR), [hx, hy] = P(cw + hubSpan, hubR);
  ctx.quadraticCurveTo(qx, qy, hx, hy);
  ctx.arc(cx, cy, hubR, cw + hubSpan, cw + 2 * Math.PI - hubSpan, false);
  [qx, qy] = P(cw - flankAng, flankR);
  const [ox, oy] = P(cw - span, cwR);
  ctx.quadraticCurveTo(qx, qy, ox, oy);
  ctx.closePath();
  const g = ctx.createRadialGradient(cx, cy, hubR * 0.4, cx, cy, cwR);
  g.addColorStop(0, "#30343c"); g.addColorStop(1, "#1d2025");
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)"; ctx.lineWidth = 1; ctx.stroke();

  // web: tapers from the journal out to the pin
  const nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2);
  const w0 = crankR * 0.34, w1 = crankR * 0.22;
  ctx.beginPath();
  ctx.moveTo(cx + nx * w0, cy + ny * w0);
  ctx.lineTo(px + nx * w1, py + ny * w1);
  ctx.arc(px, py, w1, a + Math.PI / 2, a - Math.PI / 2, true);
  ctx.lineTo(cx - nx * w0, cy - ny * w0);
  ctx.closePath();
  const wg = ctx.createLinearGradient(cx - nx * w0, cy - ny * w0, cx + nx * w0, cy + ny * w0);
  wg.addColorStop(0, "#2c3037"); wg.addColorStop(0.5, "#4a4f59"); wg.addColorStop(1, "#262931");
  ctx.fillStyle = wg; ctx.fill();
}

/* The engine redraws every frame, so its canvas is sized once and only
   re-allocated when it actually changes size. Assigning canvas.width every
   frame threw the backing store away and rebuilt it sixty times a second.
   Pixel ratio is capped at 2: past that the cost rises with no visible gain. */
let engineCtx = null, engineSizeKey = "";
function sizeEngineCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 600;
  const h = canvas.clientHeight || designHeight(canvas, 340);
  const key = `${w}x${h}@${dpr}`;
  if (key !== engineSizeKey || !engineCtx) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    engineCtx = canvas.getContext("2d");
    engineSizeKey = key;
  }
  engineCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx: engineCtx, w, h };
}
let engineAccentCache = "", engineMonoCache = "";
const engineAccent = () => engineAccentCache || (engineAccentCache = cssVar("--accent"));
const engineMono = () => engineMonoCache ||
  (engineMonoCache = cssVar("--font-mono") || "ui-monospace, monospace");

/* metallic annulus (ring with a dark bore) — rod eyes, pin boss */
function metalRing(ctx, cx, cy, outerR, innerR) {
  const g = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
  g.addColorStop(0, "#565b65"); g.addColorStop(1, "#262931");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, outerR, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#14161a"; ctx.beginPath(); ctx.arc(cx, cy, innerR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, outerR, 0, Math.PI * 2); ctx.stroke();
}
function metalCircle(ctx, cx, cy, r, c1, c2) {
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = 1; ctx.stroke();
}

/* I-beam connecting rod: small end at (x0,y0), big end at (x1,y1) */
function drawRod(ctx, x0, y0, x1, y1, borePx) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const nx = Math.cos(ang + Math.PI / 2), ny = Math.sin(ang + Math.PI / 2);
  const smallR = Math.max(5, borePx * 0.095), bigR = Math.max(7, borePx * 0.15);
  const w0 = smallR * 0.5, w1 = bigR * 0.62;
  const grad = ctx.createLinearGradient(x0 - nx * w1, y0 - ny * w1, x0 + nx * w1, y0 + ny * w1);
  grad.addColorStop(0, "#2a2d34"); grad.addColorStop(0.5, "#565b65"); grad.addColorStop(1, "#23262d");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0, y0 + ny * w0);
  ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
  ctx.lineTo(x1 - nx * w1, y1 - ny * w1);
  ctx.lineTo(x0 - nx * w0, y0 - ny * w0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.30)"; ctx.lineWidth = Math.max(1.5, bigR * 0.2);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();   // I-beam web shadow
  metalRing(ctx, x0, y0, smallR, smallR * 0.48);                          // small end
  metalRing(ctx, x1, y1, bigR, bigR * 0.56);                              // big end
}

/* piston: crown, ring pack with depth, tapered skirt, pin boss */
function drawPiston(ctx, cx, xL, xR, crownY, pistonH, pinY, borePx) {
  const top = crownY, bot = crownY + pistonH;
  const skirt = (xR - xL) * 0.05, ringZone = top + pistonH * 0.44;
  ctx.beginPath();
  ctx.moveTo(xL + 1, top);
  ctx.lineTo(xR - 1, top);
  ctx.lineTo(xR - 1, ringZone);
  ctx.lineTo(xR - 1 - skirt, bot - 3);
  ctx.quadraticCurveTo(xR - 1 - skirt, bot, xR - 5 - skirt, bot);
  ctx.lineTo(xL + 5 + skirt, bot);
  ctx.quadraticCurveTo(xL + 1 + skirt, bot, xL + 1 + skirt, bot - 3);
  ctx.lineTo(xL + 1, ringZone);
  ctx.closePath();
  const pg = ctx.createLinearGradient(xL, 0, xR, 0);
  pg.addColorStop(0, "#191c21"); pg.addColorStop(0.32, "#5a5f69"); pg.addColorStop(0.5, "#3a3f48");
  pg.addColorStop(0.74, "#262931"); pg.addColorStop(1, "#131519");
  ctx.fillStyle = pg; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 1.4;   // crown highlight
  ctx.beginPath(); ctx.moveTo(xL + 2, top + 0.8); ctx.lineTo(xR - 2, top + 0.8); ctx.stroke();
  for (let i = 0; i < 3; i++) {                                      // ring pack with depth
    const ry = top + pistonH * (0.13 + i * 0.085);
    ctx.strokeStyle = "rgba(0,0,0,0.45)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(xL + 2, ry); ctx.lineTo(xR - 2, ry); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.09)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xL + 2, ry + 1.7); ctx.lineTo(xR - 2, ry + 1.7); ctx.stroke();
  }
  metalRing(ctx, cx, pinY, Math.max(4, borePx * 0.08), Math.max(2, borePx * 0.038));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* Playback speed as a fraction of the base rate at crank angle a.
 *
 * At a constant crank speed the spark lasted about 90 ms and the whole burn
 * under 200 ms, so combustion read as a blink. The crank now eases down to a
 * fifth of its speed from just before the spark through most of the burn and
 * back up again, on a Gaussian so the change in speed is never visible as a
 * jolt. It is centred on the user's own timing, so it moves with the spark
 * advance and stretches with the burn duration. Only playback changes: every
 * angle-keyed quantity, and the P-V marker, is drawn at the true crank angle.
 */
function playbackRate(a) {
  const start = 360 + inputVal("combustion_start_deg", -15);
  const dur = inputVal("burn_duration_deg", 50);
  const centre = start + dur * 0.35;
  const width = 18 + dur * 0.55;
  let d = (((a - centre) % 720) + 720) % 720;
  if (d > 360) d -= 720;
  return 1 - 0.8 * Math.exp(-0.5 * (d / width) * (d / width));
}

function animFrame(ts) {
  if (!animLast) animLast = ts;
  const dt = Math.min(0.05, (ts - animLast) / 1000); animLast = ts;
  if (animPlaying) {
    const cyclesPerSec = 1 / 2.4;            // base rate, before the slow-down
    animTheta = (animTheta + dt * 720 * cyclesPerSec * playbackRate(animTheta)) % 720;
  }
  markerIdx = engineTraceIndex(animTheta);
  // Only draw the engine while it is on screen, and only repaint the loops when
  // the marker on them has actually moved. Before, every P-V and T-s chart was
  // repainted 26 times a second even when paused or scrolled out of view.
  if (engineVisible && (animPlaying || engineDirty)) { drawEngine(); engineDirty = engineDirtyNext; engineDirtyNext = false; }
  // Written only when the stroke changes. Assigning textContent, even to the
  // same string, replaces the text node, so doing it every frame forced a
  // style, layout and paint pass sixty times a second on an idle page.
  const stroke = strokeName(animTheta);
  if (stroke !== lastStrokeLabel) {
    const label = document.getElementById("strokeLabel");
    if (label) label.textContent = stroke;
    lastStrokeLabel = stroke;
  }
  if (ts - lastLoopDraw > 38 && markerIdx !== lastLoopMarker) {
    window.DASPlot.cursor("theta", lastResult?.trace?.[markerIdx]?.theta_deg ?? null);
    lastLoopDraw = ts; lastLoopMarker = markerIdx;
  }
  requestAnimationFrame(animFrame);
}

/* ---------- dyno sweep ---------- */
const SWEEP_VALUES = {
  rpm: [1000, 1750, 2500, 3250, 4000, 4750, 5500, 6250, 7000],
  compression_ratio: [8, 9, 10, 11, 12, 13, 14, 16, 18],
  equivalence_ratio: [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2],
  intake_pressure_Pa: [1.0e5, 1.3e5, 1.6e5, 1.9e5, 2.2e5, 2.5e5],
  combustion_start_deg: [-35, -28, -21, -14, -7, 0],
};
const SWEEP_LABEL = {
  rpm: "Speed [rpm]", compression_ratio: "Compression ratio",
  equivalence_ratio: "Equivalence ratio φ", intake_pressure_Pa: "Manifold [Pa]",
  combustion_start_deg: "Spark [°CA]",
};
let lastSweep = null;
let ghostSweep = null;   // the sweep before this one, drawn faintly for comparison

/* Convergence study: re-solve this engine down a refinement ladder so the reader
 * can see whether the printed number belongs to the engine or to the step size.
 * The whole point is that the change column should collapse toward zero — a
 * control that changes nothing is exactly the result you want here. */
async function runConvergence() {
  const btn = document.getElementById("runConvergence");
  const hint = document.getElementById("convergenceHint");
  btn.disabled = true; btn.textContent = "Solving…";
  hint.textContent = "Six runs, finest last.";
  setStatus("Refining", "busy");
  try {
    const base = readInputs(); base.include_trace = false;
    const r = await postJson(API_CONVERGENCE, base);

    document.getElementById("convergenceBody").innerHTML = r.steps.map((s) => {
      const change = s.power_change_percent == null
        ? "<span style='color:var(--text-3)'>n/a</span>"
        : `${s.power_change_percent > 0 ? "+" : ""}${s.power_change_percent.toFixed(3)}%`;
      const isDefault = Math.abs(s.d_theta_deg - 0.5) < 1e-9;
      return `<tr${isDefault ? " style='color:var(--accent)'" : ""}>
        <td class="s-name">${s.d_theta_deg}${isDefault ? " (default)" : ""}</td>
        <td>${s.steps_per_cycle}</td>
        <td>${uval("power", s.brake_power_W, 2)}</td>
        <td>${change}</td>
        <td>${s.solve_ms.toFixed(0)} ms</td></tr>`;
    }).join("");
    document.getElementById("convergenceWrap").hidden = false;

    const verdict = document.getElementById("convergenceVerdict");
    verdict.hidden = false;
    verdict.textContent = r.verdict +
      (r.observed_order != null
        ? ` Observed order of convergence ${r.observed_order.toFixed(2)}, against 1.0 for the first-order march this uses.`
        : "");
    hint.textContent = r.converged ? "Grid independent." : "Not converged; refine further.";
    setStatus("Solved", "ok");
  } catch (err) {
    hint.textContent = err.message.slice(0, 60);
    setStatus("Error", "err");
  } finally {
    btn.disabled = false; btn.textContent = "Check convergence";
  }
}

async function runSweep() {
  const btn = document.getElementById("runSweep");
  const param = document.getElementById("sweepParameter").value;
  btn.disabled = true; btn.textContent = "…";
  setStatus("Sweeping", "busy");
  try {
    const base = readInputs(); base.include_trace = false;
    const payload = await postJson(API_SWEEP, { base_input: base, sweep_parameter: param, values: SWEEP_VALUES[param] });
    // Keep the outgoing sweep so a re-run draws against it. A sweep is always
    // an explicit button press, so "the previous one" is exactly the right
    // comparison here — unlike the live controls, there is no drag to smear it.
    ghostSweep = lastSweep;
    lastSweep = { payload, param };
    drawDyno();
    const s = payload.summary;
    const compared = ghostSweep && ghostSweep.param === param;
    document.getElementById("dynoNote").textContent =
      `${s.successful_cases} points · peak power ${uval("power", s.peak_brake_power_W, 1)} · peak torque ${uval("torque", s.peak_brake_torque_Nm, 0)}` +
      (s.knock_cases ? ` · ${s.knock_cases} knock-limited` : "") +
      (compared ? " · dashed is your previous sweep" : "");
    setStatus("Solved", "ok");
  } catch (err) {
    setStatus(err.message.slice(0, 48), "err");
  } finally {
    btn.disabled = false; btn.textContent = "Sweep";
  }
}

function drawDyno() {
  const canvas = document.getElementById("dynoCanvas");
  if (!canvas) return;
  const x = lastSweep ? axisOf(SWEEP_LABEL[lastSweep.param]) : { label: "" };
  const of = (sw, get) => (sw.payload.cases || []).map((c) => [c.input_value, c.success && c.output ? get(c.output) : null]);
  const P = (o) => uconv("power", o.brake_power_W), T = (o) => uconv("torque", o.brake_torque_Nm);
  // Only a sweep of the same parameter can be compared: any other has a different x axis.
  const g = lastSweep && ghostSweep && ghostSweep.param === lastSweep.param ? ghostSweep : null;
  window.DASPlot.draw(canvas, {
    title: "Dyno curve", x, y: [{ label: "Power", unit: ulabel("power"), zero: true }, { label: "Torque", unit: ulabel("torque"), zero: true }],
    empty: "Press Sweep to run this engine across the range.",
    series: lastSweep ? [
      { name: "Power", color: "var(--c-power)", dots: true, pts: of(lastSweep, P) }, { name: "Torque", axis: 1, color: "var(--c-torque)", dots: true, pts: of(lastSweep, T) },
      ...(g ? [{ name: "Power, previous", color: "var(--c-power)", prev: true, pts: of(g, P) }, { name: "Torque, previous", axis: 1, color: "var(--c-torque)", prev: true, pts: of(g, T) }] : []),
    ] : [],
  });
}

/* ---------- boot ---------- */
/** Open the engine the console holds in the 3D page. The inputs ride in the URL hash, so the link can be shared. */
function open3d() {
  const body = readInputs();
  delete body.include_trace;
  const json = JSON.stringify(body);
  const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  window.location.href = `/piston/3d/#e=${b64}`;
}

/* What the workspace shell reads and writes: every control by its solver key, plus the builder's layout, cam and head. */
window.PistonLab = {
  getState: () => ({
    values: Object.fromEntries([...document.querySelectorAll("[data-key]")].map((el) => [el.dataset.key, el.value])),
    extras: builderExtras,
  }),
  setState: (s) => {
    for (const el of document.querySelectorAll("[data-key]")) if (s.values?.[el.dataset.key] != null) el.value = s.values[el.dataset.key];
    builderExtras = s.extras ?? null;
    const card = document.getElementById("configCard");
    if (card && !builderExtras) card.hidden = true;
    document.querySelectorAll(".preset").forEach((b) => b.classList.remove("is-active"));
    updateReadouts();
    syncEngineType();
    return solve();
  },
  /** open an engine of ds/engines.json: every input it has, exactly, and its own crank and bank layout */
  openEngine: (entry) => {
    for (const [k, v] of Object.entries(entry.input)) {
      const el = document.querySelector(`[data-key="${k}"]`);
      if (!el || v == null) continue;
      if (el.type === "range") el.step = el.dataset.step ??= el.step;   // the slider's own step, unless this value falls between two
      setKey(k, v);
      if (el.type === "range" && Math.abs(Number(el.value) * (parseFloat(el.dataset.scale) || 1) - v) > 1e-9 * Math.abs(v || 1)) {
        el.step = "any";
        setKey(k, v);
      }
    }
    builderExtras = { layout: entry.input.layout, valve_timing: entry.input.valve_timing, valve_geometry: entry.input.valve_geometry };
    const card = document.getElementById("configCard");
    if (card) card.hidden = true;
    document.querySelectorAll(".preset").forEach((b) => b.classList.remove("is-active"));
    updateReadouts();
    syncEngineType();
    return solve();
  },
  result: () => lastResult,
  input: readInputs,
  setMode,
  units: () => unit,
  crank: () => animTheta,
};

export function startPiston() {
  buildMetricCards();
  document.getElementById("open3d")?.addEventListener("click", open3d);
  // presets
  const row = document.getElementById("presetRow");
  row.innerHTML = Object.keys(PRESETS).map((n) => `<button class="preset" data-preset="${n}">${n}</button>`).join("");
  row.querySelectorAll(".preset").forEach((b) => b.addEventListener("click", () => {
    armGhost();          // so one preset can be read against the last
    disarmGhost();
    applyPreset(b.dataset.preset);
  }));

  // live inputs. armGhost is registered first so the pre-edit loop is captured
  // before the solve that replaces it.
  document.querySelectorAll("[data-key]").forEach((el) => {
    el.addEventListener("pointerdown", armGhost);
    el.addEventListener("keydown", armGhost);
    el.addEventListener("input", solveDebounced);
    el.addEventListener("change", solveDebounced);
  });
  // A gesture ends on release; the next one is free to capture a fresh ghost.
  document.addEventListener("pointerup", disarmGhost);
  document.addEventListener("keyup", disarmGhost);

  // diagram mode toggle (Loops ⟷ Crank angle)
  document.querySelectorAll("#diagramModeTabs .chart-tab").forEach((t) =>
    t.addEventListener("click", () => {
      diagramMode = t.dataset.mode;
      document.querySelectorAll("#diagramModeTabs .chart-tab").forEach((x) => x.classList.toggle("is-active", x === t));
      drawAllDiagrams();
    }));

  // sweep
  document.getElementById("runSweep").addEventListener("click", runSweep);
  const convBtn = document.getElementById("runConvergence");
  if (convBtn) convBtn.addEventListener("click", runConvergence);

  // units
  const unitBtn = document.getElementById("unitToggle");
  unitBtn.addEventListener("click", () => {
    unit = unit === "US" ? "SI" : "US";
    localStorage.setItem(UNIT_KEY, unit);
    unitBtn.textContent = `Units: ${unit}`;
    if (lastResult) renderResult(lastResult);
    if (lastSweep) drawDyno();
  });
  unitBtn.textContent = `Units: ${unit}`;

  // custom engine builder (branching wizard)
  initBuilder();
  const buildBtn = document.getElementById("openBuilder");
  if (buildBtn) buildBtn.addEventListener("click", () => {
    armGhost();          // keep the outgoing engine to read the new build against
    disarmGhost();
    openBuilder(applyBuiltEngine);
  });

  // engine type (petrol / diesel)
  document.querySelectorAll(".etype").forEach((b) =>
    b.addEventListener("click", () => {
      // Picking a stock family clears any bespoke layout/cam/head.
      builderExtras = null;
      const card = document.getElementById("configCard");
      if (card) card.hidden = true;
      applyEngineType(b.dataset.type);
    }));
  // keep type toggle + ignition badge in sync when the fuel itself changes
  const fuelSel = document.getElementById("fuel");
  if (fuelSel) fuelSel.addEventListener("change", syncEngineType);

  // view mode (enthusiast / engineer)
  document.querySelectorAll(".mode-opt").forEach((b) =>
    b.addEventListener("click", () => setMode(b.dataset.mode)));

  // mobile nav menu (hamburger)
  const burger = document.getElementById("navToggle");
  const nav = document.getElementById("missionNav");
  if (burger && nav) {
    const setOpen = (o) => { nav.classList.toggle("open", o); burger.setAttribute("aria-expanded", o ? "true" : "false"); };
    burger.addEventListener("click", (e) => { e.stopPropagation(); setOpen(!nav.classList.contains("open")); });
    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
    document.addEventListener("click", (e) => { if (nav.classList.contains("open") && !nav.contains(e.target) && e.target !== burger) setOpen(false); });
  }

  // living-engine play / pause
  const playBtn = document.getElementById("enginePlay");
  // Reduced motion: the engine starts still, late in compression so the frame
  // shows a loaded charge, and only moves if asked to.
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    animPlaying = false;
    animTheta = 340;
    if (playBtn) { playBtn.textContent = "\u25b6"; playBtn.setAttribute("aria-label", "Play"); }
  }
  const engineCanvasEl = document.getElementById("engineCanvas");
  if (engineCanvasEl && "IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      engineVisible = entries[entries.length - 1].isIntersecting;
      if (engineVisible) engineDirty = true;
    }).observe(engineCanvasEl);
  }
  if (playBtn) playBtn.addEventListener("click", () => {
    animPlaying = !animPlaying;
    engineDirty = true;
    playBtn.textContent = animPlaying ? "❚❚" : "▶";
    playBtn.setAttribute("aria-label", animPlaying ? "Pause" : "Play");
  });

  // feasibility: on demand for a hand-tuned engine, and flagged stale on any edit
  const feasRun = document.getElementById("feasRun");
  const feasReport = document.getElementById("feasReport");
  if (feasRun) feasRun.addEventListener("click", () => runFeasibility(readInputs(), feasReport, feasRun));
  const staleOnEdit = (e) => { if (e.target.closest && e.target.closest("[data-key]")) markStale(feasReport); };
  document.addEventListener("input", staleOnEdit);
  document.addEventListener("change", staleOnEdit);

  // geometry, fuel and timing inputs all change the drawing
  document.addEventListener("input", () => { engineDirty = true; });
  document.addEventListener("change", () => { engineDirty = true; });

  // redraw charts on resize
  let rt;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { drawAllDiagrams(); drawDyno(); engineDirty = true; }, 150); });

  setMode(localStorage.getItem(MODE_KEY) || "enthusiast");
  syncEngineType();
  updateReadouts();
  const E = window.DASEngines;
  if (E) E.plain = window.PistonLab.getState();
  if (E?.asked.engine) E.find().then((entry) => (entry ? window.PistonLab.openEngine(entry) : solve()));
  else solve();
  requestAnimationFrame(animFrame);   // start the live engine
}
