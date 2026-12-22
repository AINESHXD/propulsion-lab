/* =============================================================
   DAS LABS · PropulsionLab, Console
   v3.0  Restrained aerospace product.
   All backend solver / sweep / compare / PDF / profile flows
   preserved verbatim. No boot sequence, no particles, no mission
   clock, no looping engine animation. Calm motion, hairline
   borders, muted typographic chart palette.
   ============================================================= */

/* ------------------------------------------------------------ *
 *  1. DEFAULT INPUT & ENGINE METADATA                           *
 * ------------------------------------------------------------ */

const defaultInput = {
  engine_variant: "turbojet",
  altitude_m: 10000,
  mach: 0.8,
  mass_flow_air_kg_s: 50,
  inlet_capture_area_m2: null,
  use_inlet_area_mass_flow: false,
  compressor_pressure_ratio: 12,
  compressor_efficiency: 0.86,
  turbine_inlet_temperature_K: 1400,
  turbine_efficiency: 0.88,
  combustor_efficiency: 0.99,
  combustor_pressure_loss_fraction: 0.05,
  mechanical_efficiency: 0.99,
  nozzle_efficiency: 0.95,
  inlet_pressure_recovery: 0.98,
  fuel_heating_value_J_kg: 43000000,
  nozzle_exit_area_m2: null,
  nozzle_throat_area_m2: null,
  include_pressure_thrust: true,
  afterburner_exit_temperature_K: null,
  afterburner_efficiency: 0.95,
  afterburner_pressure_loss_fraction: 0.06,
  real_gas: false,
};

const engineLabels = {
  turbojet: "Turbojet",
  turbofan: "Turbofan",
  turboprop: "Turboprop",
  ramjet: "Ramjet",
  scramjet: "Scramjet",
};

/*
 * Each engine field is [key, label, unit, opts] where opts is optional and may
 * contain { type: "select", options: [[value, label], ...] } or
 * { type: "checkbox" }. Default type is a numeric input.
 */
const advancedEngineConfigs = {
  turbofan: {
    route: "/simulate/turbofan",
    sweepRoute: "/simulate/turbofan/sweep",
    title: "Turbofan parameters",
    defaults: {
      nozzle_configuration: "separate",
      altitude_m: 10000, mach: 0.78, total_mass_flow_air_kg_s: 220,
      bypass_ratio: 5, fan_pressure_ratio: 1.55, fan_efficiency: 0.89,
      core_compressor_pressure_ratio: 18, compressor_efficiency: 0.88,
      turbine_inlet_temperature_K: 1550,
      hp_turbine_efficiency: 0.9, lp_turbine_efficiency: 0.9,
      combustor_efficiency: 0.99, combustor_pressure_loss_fraction: 0.05,
      mechanical_efficiency: 0.99, core_nozzle_efficiency: 0.95,
      bypass_nozzle_efficiency: 0.94, inlet_pressure_recovery: 0.98,
      fuel_heating_value_J_kg: 43000000,
      use_afterburner: false,
      afterburner_exit_temperature_K: 2000,
      afterburner_efficiency: 0.94, afterburner_pressure_loss_fraction: 0.08,
      mixer_pressure_loss_fraction: 0.02,
      third_stream: false, variable_cycle_mode: "high_efficiency",
      third_stream_ratio: 0.6, third_stream_pressure_ratio: 1.3,
      third_stream_nozzle_efficiency: 0.94,
    },
    fields: [
      ["nozzle_configuration", "Nozzle config", "", { type: "select",
        options: [["separate", "Separate flow"], ["mixed", "Mixed flow"]] }],
      ["third_stream", "3-stream (variable cycle)", "", { type: "checkbox" }],
      ["variable_cycle_mode", "Cycle mode", "", { type: "select", showWhen: (v) => v.third_stream,
        options: [["high_efficiency", "High efficiency (open)"], ["high_thrust", "High thrust (closed)"]] }],
      ["third_stream_ratio", "Third-stream ratio", "", { showWhen: (v) => v.third_stream }],
      ["third_stream_pressure_ratio", "Third-stream PR", "", { showWhen: (v) => v.third_stream }],
      ["altitude_m", "Altitude", "m"],
      ["mach", "Mach", ""],
      ["total_mass_flow_air_kg_s", "Total ṁ air", "kg/s"],
      ["bypass_ratio", "Bypass ratio", ""],
      ["fan_pressure_ratio", "Fan PR", ""],
      ["fan_efficiency", "Fan η", ""],
      ["core_compressor_pressure_ratio", "Core HPC PR", ""],
      ["compressor_efficiency", "HPC η", ""],
      ["turbine_inlet_temperature_K", "Turbine inlet T", "K"],
      ["hp_turbine_efficiency", "HPT η", ""],
      ["lp_turbine_efficiency", "LPT η", ""],
      ["combustor_efficiency", "Combustor η", ""],
      ["combustor_pressure_loss_fraction", "Combustor ΔP/P", ""],
      ["core_nozzle_efficiency", "Core nozzle η", ""],
      ["bypass_nozzle_efficiency", "Bypass nozzle η", ""],
      ["mixer_pressure_loss_fraction", "Mixer ΔP/P", "",
        { showWhen: (v) => v.nozzle_configuration === "mixed" }],
      ["inlet_pressure_recovery", "Inlet recovery", ""],
      ["use_afterburner", "Use afterburner", "", { type: "checkbox" }],
      ["afterburner_exit_temperature_K", "AB exit T", "K", { showWhen: (v) => v.use_afterburner }],
      ["afterburner_efficiency", "AB η", "", { showWhen: (v) => v.use_afterburner }],
      ["afterburner_pressure_loss_fraction", "AB ΔP/P", "", { showWhen: (v) => v.use_afterburner }],
    ],
    sweepParameters: [
      ["bypass_ratio", "Bypass ratio"],
      ["fan_pressure_ratio", "Fan PR"],
      ["core_compressor_pressure_ratio", "Core HPC PR"],
      ["turbine_inlet_temperature_K", "Turbine inlet T"],
      ["mach", "Mach"],
      ["altitude_m", "Altitude"],
    ],
    sweepDefault: { parameter: "bypass_ratio", values: "1, 3, 5, 8, 11" },
  },
  turboprop: {
    route: "/simulate/turboprop",
    sweepRoute: "/simulate/turboprop/sweep",
    title: "Turboprop parameters",
    defaults: {
      altitude_m: 5000, mach: 0.35, mass_flow_air_kg_s: 12,
      compressor_pressure_ratio: 9, compressor_efficiency: 0.84,
      turbine_inlet_temperature_K: 1250,
      hp_turbine_efficiency: 0.88, power_turbine_efficiency: 0.88,
      combustor_efficiency: 0.99, combustor_pressure_loss_fraction: 0.05,
      mechanical_efficiency: 0.98, gearbox_efficiency: 0.985,
      propeller_diameter_m: 3.0, propeller_rpm: 1200,
      peak_propeller_efficiency: 0.86, advance_ratio_at_peak: 1.1,
      minimum_core_nozzle_temperature_K: 700, nozzle_efficiency: 0.92,
      inlet_pressure_recovery: 0.98, fuel_heating_value_J_kg: 43000000,
    },
    fields: [
      ["altitude_m", "Altitude", "m"],
      ["mach", "Mach", ""],
      ["mass_flow_air_kg_s", "Air mass flow", "kg/s"],
      ["compressor_pressure_ratio", "Compressor PR", ""],
      ["compressor_efficiency", "Compressor η", ""],
      ["turbine_inlet_temperature_K", "Turbine inlet T", "K"],
      ["hp_turbine_efficiency", "HPT η", ""],
      ["power_turbine_efficiency", "Power turbine η", ""],
      ["gearbox_efficiency", "Gearbox η", ""],
      ["propeller_diameter_m", "Prop diameter", "m"],
      ["propeller_rpm", "Prop RPM", "rev/min"],
      ["peak_propeller_efficiency", "Peak prop η", ""],
      ["advance_ratio_at_peak", "Peak advance ratio J*", ""],
      ["minimum_core_nozzle_temperature_K", "Min core nozzle T", "K"],
      ["nozzle_efficiency", "Nozzle η", ""],
      ["inlet_pressure_recovery", "Inlet recovery", ""],
    ],
    sweepParameters: [
      ["mach", "Mach"],
      ["altitude_m", "Altitude"],
      ["compressor_pressure_ratio", "Compressor PR"],
      ["turbine_inlet_temperature_K", "Turbine inlet T"],
      ["propeller_rpm", "Propeller RPM"],
    ],
    sweepDefault: { parameter: "mach", values: "0, 0.2, 0.35, 0.5, 0.65" },
  },
  ramjet: {
    route: "/simulate/ramjet",
    sweepRoute: "/simulate/ramjet/sweep",
    title: "Ramjet parameters",
    defaults: {
      altitude_m: 15000, mach: 2.2, mass_flow_air_kg_s: 25,
      inlet_pressure_recovery: 0.9, use_mil_spec_inlet_recovery: true,
      diffuser_efficiency: 0.95, combustor_inlet_mach: 0.25,
      combustor_exit_temperature_K: 1900, combustor_efficiency: 0.96,
      combustor_pressure_loss_fraction: 0.08, nozzle_efficiency: 0.94,
      nozzle_divergent_area_ratio: 1.0,
      fuel_heating_value_J_kg: 43000000,
    },
    fields: [
      ["altitude_m", "Altitude", "m"],
      ["mach", "Mach", ""],
      ["mass_flow_air_kg_s", "Air mass flow", "kg/s"],
      ["use_mil_spec_inlet_recovery", "MIL-spec inlet recovery", "", { type: "checkbox" }],
      ["inlet_pressure_recovery", "Inlet recovery cap", ""],
      ["diffuser_efficiency", "Diffuser η", ""],
      ["combustor_inlet_mach", "Combustor inlet Mach", ""],
      ["combustor_exit_temperature_K", "Combustor exit T", "K"],
      ["combustor_efficiency", "Combustor η", ""],
      ["combustor_pressure_loss_fraction", "Combustor ΔP/P", ""],
      ["nozzle_efficiency", "Nozzle η", ""],
      ["nozzle_divergent_area_ratio", "Nozzle area ratio Aₑ/A*", ""],
    ],
    sweepParameters: [
      ["mach", "Mach"],
      ["altitude_m", "Altitude"],
      ["combustor_exit_temperature_K", "Combustor exit T"],
      ["combustor_inlet_mach", "Combustor inlet Mach"],
      ["inlet_pressure_recovery", "Inlet recovery"],
    ],
    sweepDefault: { parameter: "mach", values: "1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5" },
  },
  scramjet: {
    route: "/simulate/scramjet",
    sweepRoute: "/simulate/scramjet/sweep",
    title: "Scramjet parameters",
    defaults: {
      altitude_m: 22000, mach: 5, mass_flow_air_kg_s: 18,
      inlet_kinetic_energy_efficiency: 0.94, combustor_mach: 2.2,
      equivalence_ratio: 0.7, combustor_efficiency: 0.85,
      combustor_pressure_loss_fraction: 0.18, nozzle_efficiency: 0.93,
      nozzle_divergent_area_ratio: 6.0,
      fuel_heating_value_J_kg: 43000000,
      stoichiometric_fuel_air_ratio: 0.0685,
    },
    fields: [
      ["altitude_m", "Altitude", "m"],
      ["mach", "Mach", ""],
      ["mass_flow_air_kg_s", "Air mass flow", "kg/s"],
      ["inlet_kinetic_energy_efficiency", "Inlet η_KE", ""],
      ["combustor_mach", "Combustor Mach", ""],
      ["equivalence_ratio", "Equivalence ratio φ", ""],
      ["combustor_efficiency", "Combustor η", ""],
      ["combustor_pressure_loss_fraction", "Combustor ΔP/P", ""],
      ["nozzle_efficiency", "Nozzle η", ""],
      ["nozzle_divergent_area_ratio", "Nozzle area ratio Aₑ/A*", ""],
      ["stoichiometric_fuel_air_ratio", "f_stoich", ""],
    ],
    sweepParameters: [
      ["mach", "Mach"],
      ["equivalence_ratio", "Equivalence ratio"],
      ["altitude_m", "Altitude"],
      ["combustor_mach", "Combustor Mach"],
      ["inlet_kinetic_energy_efficiency", "Inlet η_KE"],
    ],
    sweepDefault: { parameter: "mach", values: "4, 5, 6, 7, 8, 9, 10" },
  },
};

/* ------------------------------------------------------------ *
 *  2. CACHED DOM REFERENCES                                     *
 * ------------------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);

const form = $("#simulationForm");
const apiStatus = $("#apiStatus");
const stationTableBody = $("#stationTableBody");
const warningsBox = $("#warnings");
const stationCanvas = $("#stationCanvas");
const engineViewerCanvas = $("#engineViewerCanvas");
const stationInspector = $("#stationInspector");
const nozzlePanel = $("#nozzlePanel");
const advancedEngineForm = $("#advancedEngineForm");
const advancedInputGrid = $("#advancedInputGrid");
const advancedStationCanvas = $("#advancedStationCanvas");
const advancedStationTableBody = $("#advancedStationTableBody");
const advancedWarningsBox = $("#advancedWarnings");
const sweepCanvas = $("#sweepCanvas");
const compareCanvas = $("#compareCanvas");
const presetSelect = $("#presetSelect");
const customProfileSelect = $("#customProfileSelect");
const profileNameInput = $("#profileNameInput");

const profileStorageKey = "propulsionLab.customJetProfiles.v1";

let selectedEngine = "turbojet";
let currentPresetInput = { ...defaultInput };
let presetCatalog = [];
let lastResult = null;
let lastInputs = null; // the inputs lastResult was solved from
let lastSweepPayload = null;
let activeStation = null;
let engineViewerHitRegions = [];

/* ------------------------------------------------------------ *
 *  3. RESTRAINED COLOR PALETTE                                  *
 * ------------------------------------------------------------ */

const palette = {
  grid:       "rgba(255, 255, 255, 0.06)",
  gridStrong: "rgba(255, 255, 255, 0.10)",
  hairline:   "rgba(255, 255, 255, 0.18)",
  text:       "rgba(244, 244, 245, 0.62)",
  textDim:    "rgba(244, 244, 245, 0.42)",
  ink:        "#f4f4f5",
  surface:    "#0d0e11",
  surface2:   "#131418",

  // chart series. Thrust and TSFC need to be clearly distinguishable wherever
  // they share a chart — amber (warm, "wanted up") for thrust and blue (cool,
  // "wanted down") for TSFC. The transient chart already uses #f0883e for
  // thrust, so this keeps the vocabulary consistent across the whole console.
  thrust:      "#f0883e",
  tsfc:        "#8cb8e8",
  temperature: "#d97757",
  pressure:    "#8cb8e8",
  efficiency:  "#94a3b8",
  prop:        "#a1a1aa",
  overall:     "#71717a",
  accent:      "#8cb8e8",
};

const thermoReference = {
  cpAir: 1004,
  cpGas: 1150,
  rAir: 287,
  temperatureK: 288.15,
  pressurePa: 101325,
};

/* ------------------------------------------------------------ *
 *  4. UTILITIES                                                 *
 * ------------------------------------------------------------ */

/* An efficiency the solver marks as undefined (for example propulsive
 * efficiency at zero flight speed) is shown as "n/a", never as a 0 %. */
function effPct(result, key) {
  const why = (result.unavailable_quantities || {})[key];
  return why ? "n/a" : `${numberFormat(result[key] * 100, 1)} %`;
}

function numberFormat(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "n/a";
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
}

/* ------------------------------------------------------------ *
 *  UNIT SYSTEM (SI / US customary)                              *
 * ------------------------------------------------------------ *
 * The solver and API are SI throughout; this layer only converts what is
 * *displayed*. The choice is persisted, and toggling re-renders from the cached
 * lastResult (no re-fetch). Temperatures use Rankine, not Fahrenheit, so they
 * stay absolute and consistent with psia, the way US cycle analysis is taught. */
const UNIT_KEY = "pl_units";
let unitSystem = localStorage.getItem(UNIT_KEY) === "US" ? "US" : "SI";

const UNIT_DEFS = {
  thrust: { si: "kN", us: "lbf", f: 224.808943 },          // from kN
  tsfc: { si: "kg/kN·h", us: "lb/lbf·h", f: 0.00980665 },  // from kg/(kN·h)
  specthrust: { si: "N·s/kg", us: "lbf·s/lbm", f: 0.101971621 }, // from N/(kg/s)
  temp: { si: "K", us: "°R", f: 1.8 },                     // from K
  press: { si: "kPa", us: "psia", f: 0.145037738 },        // from kPa
  vel: { si: "m/s", us: "ft/s", f: 3.280839895 },          // from m/s
  flow: { si: "kg/s", us: "lb/s", f: 2.204622622 },        // from kg/s
  area: { si: "m²", us: "ft²", f: 10.76391042 },           // from m²
  len: { si: "m", us: "ft", f: 3.280839895 },              // from m
  power: { si: "kW", us: "hp", f: 1.34102209 },            // from kW
  bsfc: { si: "kg/kW·h", us: "lb/hp·h", f: 1.643988 },     // from kg/(kW·h)
};

function unitLabel(kind) {
  const d = UNIT_DEFS[kind];
  return unitSystem === "US" ? d.us : d.si;
}
function unitConvert(kind, value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return value;
  return unitSystem === "US" ? Number(value) * UNIT_DEFS[kind].f : Number(value);
}
/** "value unit" string in the active system (label travels with the number). */
function uval(kind, value, digits = 2) {
  return `${numberFormat(unitConvert(kind, value), digits)} ${unitLabel(kind)}`;
}
/** Number only, for tables whose column header already carries the unit. */
function unum(kind, value, digits = 1) {
  return numberFormat(unitConvert(kind, value), digits);
}
/** Rewrite every unit-bearing column header span to the active system. */
function updateStationHeaders() {
  document.querySelectorAll("[data-u]").forEach((el) => {
    el.textContent = `[${unitLabel(el.dataset.u)}]`;
  });
}
/** Re-render the cached result and headers when the unit system changes. */
function rerenderUnits() {
  updateStationHeaders();
  if (!lastResult) return;
  if (selectedEngine === "turbojet") {
    updateMetrics(lastResult);
    updateNozzlePanel(lastResult);
    updateStationTable(lastResult.station_table);
    updateRealGasPanel(lastResult);
    // Repaint canvas charts whose axes carry the unit label/value.
    drawStationChart(lastResult);
    if (typeof lastSweepPayload !== "undefined" && lastSweepPayload) {
      drawSweepChart(lastSweepPayload);
    }
  } else {
    updateAdvancedMetrics(lastResult);
    if (typeof advancedStationTableBody !== "undefined" && advancedStationTableBody) {
      fillStationTable(advancedStationTableBody, lastResult.station_table);
    }
  }
  updateStationInspector();
  if (typeof lastSensitivity !== "undefined" && lastSensitivity) drawTornado(lastSensitivity);
  if (typeof lastTransient !== "undefined" && lastTransient) drawTransient(lastTransient);
}
function setUnitSystem(system) {
  unitSystem = system === "US" ? "US" : "SI";
  localStorage.setItem(UNIT_KEY, unitSystem);
  const btn = document.getElementById("unitToggle");
  if (btn) btn.textContent = `Units: ${unitSystem}`;
  rerenderUnits();
}
function initUnitToggle() {
  const btn = document.getElementById("unitToggle");
  updateStationHeaders();
  if (!btn) return;
  btn.textContent = `Units: ${unitSystem}`;
  btn.addEventListener("click", () =>
    setUnitSystem(unitSystem === "US" ? "SI" : "US"));
}

function setStatus(text, className) {
  apiStatus.textContent = text;
  apiStatus.className = `status-pill ${className || ""}`;
}

/* A canvas's width and height attributes are its pixel buffer, and every draw
   below overwrites them with size x pixel density. Reading them back as a size
   therefore multiplied the buffer on every redraw: a chart on a hidden tab grew
   by the density squared per run, past 2 GB after four runs at density 2, so
   charts drew "zoomed out" and the tab ran out of memory. The design size is
   recorded once, before the first draw, and the buffer is never read back. */
function designSize(canvas, w, h) {
  if (!canvas.dataset.designW) {
    canvas.dataset.designW = canvas.getAttribute("width") || w;
    canvas.dataset.designH = canvas.getAttribute("height") || h;
  }
  return [Number(canvas.dataset.designW), Number(canvas.dataset.designH)];
}
const MAX_CANVAS_PX = 4096;   // per side; a safety net, never reached by a real layout

function canvasScale(canvas) {
  const ctx = canvas.getContext("2d");
  const [designW, designH] = designSize(canvas, 520, 260);
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvas.getBoundingClientRect();
  // Hidden (on an inactive tab) it measures 0: draw at the design size, and the
  // tab's own redraw sizes it properly when it is shown.
  const width = rect.width || canvas.parentElement?.clientWidth || designW;
  const height = rect.width && rect.height ? rect.height : width * (designH / designW);
  canvas.width = Math.min(MAX_CANVAS_PX, Math.max(1, Math.round(width * ratio)));
  canvas.height = Math.min(MAX_CANVAS_PX, Math.max(1, Math.round(height * ratio)));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { context: ctx, width, height };
}


/* FastAPI returns request-validation failures as an ARRAY of error objects
 * under `detail` (Pydantic), while the solver's own 400s return a plain
 * string. Passing the array straight into `new Error(...)` stringifies it to
 * "[object Object]", so normalise either shape into a readable sentence. */
function formatRequestError(detail, fallback = "Request failed") {
  if (detail === null || detail === undefined) return fallback;
  if (typeof detail === "string") return detail;
  const items = Array.isArray(detail) ? detail : [detail];
  const parts = items.map((d) => {
    if (typeof d === "string") return d;
    const where = Array.isArray(d?.loc)
      ? d.loc.filter((p) => p !== "body" && p !== "query").join(".")
      : "";
    const msg = d?.msg || d?.message || "invalid value";
    return where ? `${where}: ${msg}` : msg;
  });
  return parts.filter(Boolean).join("; ") || fallback;
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // Read as text first: an unexpected 5xx returns plain text, not JSON, and
  // calling response.json() on it throws a confusing "Unexpected token" error.
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      response.ok
        ? "The server returned an unreadable response."
        : `Server error ${response.status}. Please adjust the inputs and try again.`,
    );
  }
  if (!response.ok) throw new Error(formatRequestError(payload.detail));
  return payload;
}

/* ------------------------------------------------------------ *
 *  5. METRICS                                                   *
 *  A number appears as the solver returned it. It never counts  *
 *  up through values nobody calculated.                         *
 * ------------------------------------------------------------ */

function animateMetric(node, finalText) {
  if (node) node.textContent = finalText;
}

/* ------------------------------------------------------------ *
 *  7. FORM I/O                                                  *
 * ------------------------------------------------------------ */

function populateForm(inputValues = currentPresetInput) {
  for (const [key, value] of Object.entries({ ...defaultInput, ...inputValues })) {
    const field = form.elements.namedItem(key);
    if (!field) continue;
    if (field.type === "checkbox") field.checked = Boolean(value);
    else if (field.tagName === "SELECT") field.value = value ?? "";
    else if (value !== null) field.value = value;
    else field.value = "";
  }
}

function readFormInput() {
  const data = { ...defaultInput };
  for (const key of Object.keys(defaultInput)) {
    const field = form.elements.namedItem(key);
    if (!field) continue;
    if (field.type === "checkbox") data[key] = field.checked;
    else if (field.tagName === "SELECT") data[key] = field.value;
    else if (field.value !== "") data[key] = Number(field.value);
    else if (
      key === "afterburner_exit_temperature_K" ||
      key === "nozzle_exit_area_m2" ||
      key === "nozzle_throat_area_m2" ||
      key === "inlet_capture_area_m2"
    ) {
      data[key] = null;
    }
  }
  return data;
}

/* ------------------------------------------------------------ *
 *  7a. GEOMETRIC-INPUT VALIDATION                              *
 *  The capture- and nozzle-area fields are optional, but once a *
 *  value is entered it has to be a positive, physically sensible*
 *  area. Without this the form quietly forwards a NaN (which    *
 *  JSON turns into null, so the area is silently dropped) or an *
 *  absurd magnitude, and the solver either ignores it or hands  *
 *  back non-physical thrust. NaN / <=0 block the run; an        *
 *  implausibly large area runs but raises a labelled caution.   *
 * ------------------------------------------------------------ */

const AREA_FIELDS = {
  inlet_capture_area_m2: { label: "Inlet capture area", typicalMax: 25 },
  nozzle_exit_area_m2: { label: "Nozzle exit area", typicalMax: 25 },
  nozzle_throat_area_m2: { label: "Nozzle throat area", typicalMax: 25 },
};

function collectGeometryProblems(data) {
  const errors = [];
  const cautions = [];
  for (const [key, meta] of Object.entries(AREA_FIELDS)) {
    if (!(key in data)) continue;
    const v = data[key];
    if (v === null || v === undefined || v === "") continue; // blank = auto-estimate
    if (!Number.isFinite(v)) {
      errors.push(`CRITICAL: ${meta.label} must be a number in m².`);
    } else if (v <= 0) {
      errors.push(`CRITICAL: ${meta.label} must be greater than 0 m².`);
    } else if (v > meta.typicalMax) {
      cautions.push(
        `CAUTION: ${meta.label} of ${numberFormat(v, 3)} m² is far larger ` +
          "than any real engine; treat the result as non-physical.",
      );
    }
  }
  if (data.use_inlet_area_mass_flow) {
    const a = data.inlet_capture_area_m2;
    if (!(Number.isFinite(a) && a > 0)) {
      errors.push(
        "CRITICAL: Inlet capture area must be positive to estimate mass flow from inlet area.",
      );
    }
  }
  return { errors, cautions };
}

/* ------------------------------------------------------------ *
 *  7b. SHAREABLE URL STATE                                      *
 *  Encode the current engine + input deck into a URL hash so a
 *  cycle is fully reproducible from a link. base64url of JSON;
 *  Unicode-safe. Used by the "Share link" buttons and read on
 *  page load to restore a shared scenario.
 * ------------------------------------------------------------ */

const SHARE_STATE_VERSION = 1;

function buildShareState() {
  const state = { v: SHARE_STATE_VERSION, e: selectedEngine, tj: readFormInput() };
  if (selectedEngine !== "turbojet") state.adv = readAdvancedInput();
  return state;
}

function encodeShareState(state) {
  const json = JSON.stringify(state);
  // Unicode-safe base64url.
  return btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeShareState(token) {
  try {
    let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
    // Restore base64 padding stripped during encode.
    while (b64.length % 4) b64 += "=";
    const json = decodeURIComponent(escape(atob(b64)));
    const state = JSON.parse(json);
    return state && typeof state === "object" ? state : null;
  } catch {
    return null;
  }
}

function shareableUrl() {
  return `${location.origin}${location.pathname}#s=${encodeShareState(buildShareState())}`;
}

function readSharedStateFromUrl() {
  const match = location.hash.match(/(?:^#|&)s=([^&]+)/);
  return match ? decodeShareState(match[1]) : null;
}

function flashButtonLabel(button, text, ms = 1500) {
  if (!button) return;
  const original = button.dataset.label || button.textContent;
  button.dataset.label = original;
  button.textContent = text;
  button.disabled = true;
  setTimeout(() => {
    button.textContent = button.dataset.label;
    button.disabled = false;
  }, ms);
}

async function copyShareLink(button) {
  const url = shareableUrl();
  // Reflect the state in the address bar regardless, so a manual copy works too.
  history.replaceState(null, "", `#s=${encodeShareState(buildShareState())}`);
  try {
    await navigator.clipboard.writeText(url);
    flashButtonLabel(button, "Link copied ✓");
  } catch {
    flashButtonLabel(button, "Link in address bar");
  }
}

function applyAdvancedValues(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = advancedEngineForm.elements.namedItem(key);
    if (!field) continue;
    if (field.type === "checkbox") field.checked = Boolean(value);
    else field.value = value;
  }
}

/** Restore a shared scenario. Returns true if it ran a simulation. */
async function applySharedState(state) {
  if (!state) return false;
  const engine = state.e || "turbojet";
  if (state.tj) {
    currentPresetInput = { ...defaultInput, ...state.tj };
    populateForm(currentPresetInput);
  }
  if (engine !== "turbojet" && advancedEngineConfigs[engine]) {
    selectEngine(engine);
    if (state.adv) applyAdvancedValues(state.adv);
    try { await runAdvancedSimulation(); } catch { /* surfaced in UI */ }
  } else {
    selectEngine("turbojet");
    try { await runSimulation(); } catch { /* surfaced in UI */ }
  }
  return true;
}

/* What the workspace shell reads and writes: the inputs, the last result, the picked station. */
window.PropulsionLab = {
  getState: buildShareState,
  setState: applySharedState,
  engine: () => selectedEngine,
  label: () => engineLabels[selectedEngine],
  result: () => lastResult,
  solvedInput: () => (lastResult ? lastInputs : null),
  input: () => (selectedEngine === "turbojet" ? readFormInput() : readAdvancedInput()),
  station: () => activeStation,
  setStation: (n) => setActiveStation(n),
  units: () => unitSystem,
};

/* Public hook for the case-studies tab. Jumps to the Cycle tab, selects an
 * engine family (e.g. "turbofan"), overrides its design-point inputs with a
 * representative operating point, scrolls the console into view, and runs the
 * simulation. Mirrors the advanced branch of applySharedState. */
window.loadEngineCaseStudy = async function (family, overrides) {
  if (!advancedEngineConfigs[family]) return;
  if (typeof activateConsoleTab === "function") activateConsoleTab("dashboard");
  selectEngine(family);
  if (overrides) applyAdvancedValues(overrides);
  document
    .querySelector(".console-tabs")
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
  try { await runAdvancedSimulation(); } catch { /* surfaced in UI */ }
};

/* ------------------------------------------------------------ *
 *  8. PRESETS                                                   *
 * ------------------------------------------------------------ */

async function loadPresets() {
  const response = await fetch("/presets");
  if (!response.ok) throw new Error("Could not load presets");
  const payload = await response.json();
  presetCatalog = payload.presets || [];
  // The Cycle-tab selector is the turbojet workspace, so it only lists the
  // turbojet family. Each other architecture gets its own preset dropdown.
  presetSelect.replaceChildren();
  const turbojetFamily = presetCatalog.filter(
    (p) => p.engine_type === "turbojet" || p.engine_type === "afterburning_turbojet"
  );
  for (const preset of turbojetFamily) {
    const option = document.createElement("option");
    option.value = preset.name;
    option.textContent = preset.status ? `${preset.name} (${preset.status})` : preset.name;
    option.dataset.status = preset.status || "available";
    presetSelect.append(option);
  }
  const preferred = presetCatalog.find((p) => p.name === "PLab-01 Student Turbojet");
  const firstPreset = preferred || presetCatalog[0];
  if (firstPreset) {
    presetSelect.value = firstPreset.name;
    applyPreset(firstPreset.name);
  }
}

function applyPreset(presetName) {
  const preset = presetCatalog.find((entry) => entry.name === presetName);
  if (!preset) {
    currentPresetInput = { ...defaultInput };
    populateForm();
    return;
  }
  currentPresetInput = { ...defaultInput, ...preset.default_inputs };
  populateForm(currentPresetInput);
  $("#caseLabel").textContent =
    preset.status && preset.status !== "available" ? `${preset.name} · ${preset.status}` : preset.name;
}

/* ------------------------------------------------------------ *
 *  9. CUSTOM PROFILES (localStorage)                            *
 * ------------------------------------------------------------ */

function getCustomProfiles() {
  try { return JSON.parse(localStorage.getItem(profileStorageKey) || "[]"); }
  catch { return []; }
}
function storeCustomProfiles(profiles) {
  localStorage.setItem(profileStorageKey, JSON.stringify(profiles));
}
function refreshCustomProfiles() {
  const profiles = getCustomProfiles();
  customProfileSelect.replaceChildren();
  if (!profiles.length) {
    const option = document.createElement("option");
    option.value = ""; option.textContent = "No saved profiles";
    customProfileSelect.append(option);
    return;
  }
  for (const profile of profiles) {
    const option = document.createElement("option");
    option.value = profile.name; option.textContent = profile.name;
    customProfileSelect.append(option);
  }
}
function saveCurrentProfile() {
  const name = profileNameInput.value.trim() || "My Custom Jet";
  const profiles = getCustomProfiles().filter((p) => p.name !== name);
  profiles.push({
    name,
    engine_type: readFormInput().engine_variant,
    default_inputs: readFormInput(),
  });
  storeCustomProfiles(profiles);
  refreshCustomProfiles();
  customProfileSelect.value = name;
  $("#caseLabel").textContent = name;
}
function loadCustomProfile() {
  const profile = getCustomProfiles().find((p) => p.name === customProfileSelect.value);
  if (!profile) return false;
  profileNameInput.value = profile.name;
  currentPresetInput = { ...defaultInput, ...profile.default_inputs };
  populateForm(currentPresetInput);
  $("#caseLabel").textContent = profile.name;
  return true;
}
function deleteCustomProfile() {
  const selectedName = customProfileSelect.value;
  if (!selectedName) return;
  storeCustomProfiles(getCustomProfiles().filter((p) => p.name !== selectedName));
  refreshCustomProfiles();
}

/* ------------------------------------------------------------ *
 *  10. METRICS                                                   *
 * ------------------------------------------------------------ */

function updateMetrics(result) {
  animateMetric($("#thrustValue"), uval("thrust", result.thrust_kN, 2), result.thrust_kN);
  animateMetric($("#tsfcValue"), uval("tsfc", result.TSFC_kg_per_kN_hr, 2), result.TSFC_kg_per_kN_hr);
  $("#farValue").textContent = numberFormat(result.fuel_air_ratio, 4);
  $("#nozzleValue").textContent = result.nozzle_choked ? "Choked" : "Unchoked";
  $("#variantValue").textContent = result.engine_variant === "afterburning_turbojet" ? "Reheat" : "Dry";
  animateMetric($("#overallEtaValue"),
    effPct(result, "overall_efficiency_estimate"),
    result.overall_efficiency_estimate * 100);
  window.renderModelStatus && window.renderModelStatus($("#overallEtaValue").closest(".metric").parentElement, result.model_status);
}

/* ------------------------------------------------------------ *
 *  11. WARNINGS                                                  *
 * ------------------------------------------------------------ */

function parseWarning(warning) {
  const match = String(warning).match(/^(INFO|CAUTION|CRITICAL):\s*(.*)$/i);
  if (!match) return { severity: "caution", text: warning };
  return { severity: match[1].toLowerCase(), text: match[2] };
}
function renderWarnings(container, warnings) {
  if (!warnings.length) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  container.hidden = false;
  container.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = "Envelope checks";
  container.append(heading);
  for (const warning of warnings) {
    const parsed = parseWarning(warning);
    const item = document.createElement("div");
    item.className = `warning-item ${parsed.severity}`;
    const sev = document.createElement("span");
    sev.textContent = parsed.severity;
    const text = document.createElement("p");
    text.textContent = parsed.text;
    item.append(sev, text);
    container.append(item);
  }
}
function updateWarnings(warnings) { renderWarnings(warningsBox, warnings); }
function updateAdvancedWarnings(warnings) { renderWarnings(advancedWarningsBox, warnings); }

/* ------------------------------------------------------------ *
 *  12. STATION INSPECTOR                                         *
 * ------------------------------------------------------------ */

function stationByNumber(stationNumber) {
  if (!lastResult?.station_table || stationNumber === null || stationNumber === undefined) return null;
  return (
    lastResult.station_table[String(stationNumber)] ||
    Object.values(lastResult.station_table).find((s) => s.station === Number(stationNumber)) ||
    null
  );
}

function updateStationInspector(stationNumber = activeStation) {
  const station = stationByNumber(stationNumber);
  if (!station) {
    stationInspector.textContent = "Hover a station or section to inspect the local cycle state.";
    return;
  }
  stationInspector.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = `Station ${station.station} · ${station.name}`;
  const data = document.createElement("span");
  data.className = "mono";
  data.textContent =
    `Tt ${uval("temp", station.stagnation_temperature_K, 1)}  ·  ` +
    `Pt ${uval("press", station.stagnation_pressure_Pa / 1000, 1)}  ·  ` +
    `M ${numberFormat(station.mach, 2)}  ·  ` +
    `V ${uval("vel", station.velocity_m_s, 1)}`;
  stationInspector.append(title, data);
}

function syncStationHighlights() {
  document.querySelectorAll("tr[data-station]").forEach((row) => {
    row.classList.toggle("active-station-row", Number(row.dataset.station) === Number(activeStation));
  });
}

function setActiveStation(stationNumber) {
  const next = Number(stationNumber);
  if (Number.isNaN(next)) return;
  activeStation = next;
  updateStationInspector(next);
  syncStationHighlights();
  drawEngineCrossSection();
  const picked = stationByNumber(next);
  window.DASPlot.cursor("station", next);
  window.dispatchEvent(new CustomEvent("das:station", { detail: { station: next, name: picked ? `Station ${next}, ${picked.name}` : "" } }));
}

/* ------------------------------------------------------------ *
 *  13. NOZZLE MODULE                                             *
 * ------------------------------------------------------------ */

function updateNozzlePanel(result) {
  if (!nozzlePanel || selectedEngine !== "turbojet") return;
  const rows = [
    ["Status", result.nozzle_expansion_status || (result.nozzle_choked ? "Choked" : "Not choked")],
    ["Choking", result.nozzle_choked ? "Choked" : "Not choked"],
    ["Exit velocity", uval("vel", result.exit_velocity_m_s, 1)],
    ["Exit pressure", uval("press", result.nozzle_exit_pressure_Pa / 1000, 1)],
    ["Ambient pressure", uval("press", result.ambient_pressure_Pa / 1000, 1)],
    ["Pressure thrust", uval("thrust", result.pressure_thrust_N / 1000, 2)],
    ["Exit area", uval("area", result.nozzle_exit_area_m2, 4)],
    ["Throat area", uval("area", result.nozzle_throat_area_m2, 4)],
    ["Area ratio", numberFormat(result.nozzle_area_ratio, 3)],
    ["Nozzle PR", numberFormat(result.nozzle_pressure_ratio, 2)],
  ];
  nozzlePanel.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = "Nozzle · station 9";
  nozzlePanel.append(heading);
  for (const [label, value] of rows) {
    const item = document.createElement("div");
    item.className = "nozzle-item";
    const labelNode = document.createElement("span");
    labelNode.textContent = label;
    const valueNode = document.createElement("b");
    valueNode.textContent = value;
    item.append(labelNode, valueNode);
    nozzlePanel.append(item);
  }
}

/* ------------------------------------------------------------ *
 *  14. STATION TABLE                                             *
 * ------------------------------------------------------------ */

function fillStationTable(tableBody, stationTable) {
  tableBody.replaceChildren();
  for (const station of Object.values(stationTable).sort((a, b) => a.station - b.station)) {
    const row = document.createElement("tr");
    row.dataset.station = String(station.station);
    const cells = [
      station.station,
      station.name,
      unum("temp", station.stagnation_temperature_K, 1),
      unum("press", station.stagnation_pressure_Pa / 1000, 1),
      unum("temp", station.static_temperature_K, 1),
      station.static_pressure_Pa ? unum("press", station.static_pressure_Pa / 1000, 1) : "n/a",
      numberFormat(station.mach, 2),
      unum("vel", station.velocity_m_s, 1),
      (station.notes || []).join("; "),
    ];
    for (const cellValue of cells) {
      const cell = document.createElement("td");
      cell.textContent = cellValue;
      row.append(cell);
    }
    row.addEventListener("mouseenter", () => setActiveStation(station.station));
    row.addEventListener("click", () => setActiveStation(station.station));
    tableBody.append(row);
  }
  syncStationHighlights();
}
function updateStationTable(stationTable) { fillStationTable(stationTableBody, stationTable); }

/* ------------------------------------------------------------ *
 *  15. CSV EXPORT                                                *
 * ------------------------------------------------------------ */

function exportStationCsv(stationTable, filename) {
  const rows = [[
    "Station", "Name", "Tt [K]", "Pt [kPa]", "Static T [K]", "Static P [kPa]",
    "Mach", "Velocity [m/s]", "Notes",
  ]];
  for (const station of Object.values(stationTable || {}).sort((a, b) => a.station - b.station)) {
    rows.push([
      station.station, station.name,
      station.stagnation_temperature_K,
      station.stagnation_pressure_Pa / 1000,
      station.static_temperature_K ?? "",
      station.static_pressure_Pa ? station.static_pressure_Pa / 1000 : "",
      station.mach ?? "",
      station.velocity_m_s ?? "",
      (station.notes || []).join("; "),
    ]);
  }
  const csv = rows
    .map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.style.display = "none";
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------ *
 *  16. CROSS-SECTION VIEWER (calm technical drawing)             *
 * ------------------------------------------------------------ */

function drawEngineCrossSection() {
  const { context: ctx, width, height } = canvasScale(engineViewerCanvas);
  ctx.clearRect(0, 0, width, height);

  const centerY = height * 0.5;
  const x = (r) => width * r;
  const yTop = (r) => centerY - height * r;
  const yBot = (r) => centerY + height * r;

  const profiles = {
    turbojet:  { start: 0.07, end: 0.94, maxRadius: 0.22, midRadius: 0.17, exitRadius: 0.075 },
    turbofan:  { start: 0.06, end: 0.95, maxRadius: 0.28, midRadius: 0.21, exitRadius: 0.085 },
    turboprop: { start: 0.08, end: 0.93, maxRadius: 0.18, midRadius: 0.14, exitRadius: 0.05 },
    ramjet:    { start: 0.07, end: 0.94, maxRadius: 0.2,  midRadius: 0.19, exitRadius: 0.12 },
    scramjet:  { start: 0.06, end: 0.96, maxRadius: 0.17, midRadius: 0.13, exitRadius: 0.15 },
  };
  const sectionMap = {
    turbojet: [
      ["Inlet",      0.08, 0.24],
      ["Compressor", 0.24, 0.48],
      ["Combustor",  0.48, 0.64],
      ["Turbine",    0.64, 0.78],
      ["Nozzle",     0.78, 0.94],
    ],
    turbofan: [
      ["Fan",          0.07, 0.22],
      ["Bypass / core",0.22, 0.43],
      ["Compressor",   0.43, 0.55],
      ["Combustor",    0.55, 0.68],
      ["Turbine",      0.68, 0.8],
      ["Nozzle",       0.8,  0.95],
    ],
    turboprop: [
      ["Inlet",        0.08, 0.22],
      ["Gearbox",      0.22, 0.36],
      ["Compressor",   0.36, 0.52],
      ["Combustor",    0.52, 0.66],
      ["Turbine",      0.66, 0.81],
      ["Exhaust",      0.81, 0.93],
    ],
    ramjet: [
      ["Diffuser",   0.07, 0.38],
      ["Combustor",  0.38, 0.7],
      ["Nozzle",     0.7,  0.94],
    ],
    scramjet: [
      ["Compression inlet", 0.06, 0.34],
      ["Isolator",          0.34, 0.48],
      ["Combustor",         0.48, 0.75],
      ["Expansion nozzle",  0.75, 0.96],
    ],
  };
  const sectionStations = {
    turbojet: { Inlet: 2, Compressor: 3, Combustor: 4, Turbine: 5, Nozzle: 9 },
    turbofan: { Fan: 13, "Bypass / core": 13, Compressor: 3, Combustor: 4, Turbine: 5, Nozzle: 9 },
    turboprop: { Inlet: 2, Gearbox: 5, Compressor: 3, Combustor: 4, Turbine: 5, Exhaust: 9 },
    ramjet: { Diffuser: 2, Combustor: 4, Nozzle: 9 },
    scramjet: { "Compression inlet": 2, Isolator: 3, Combustor: 4, "Expansion nozzle": 9 },
  };
  const stationMarkerMap = {
    turbojet:  [[0,0.05],[2,0.24],[3,0.48],[4,0.64],[5,0.78],[9,0.94]],
    turbofan:  [[0,0.05],[2,0.2],[13,0.36],[3,0.55],[4,0.68],[5,0.8],[9,0.95]],
    turboprop: [[0,0.05],[2,0.22],[3,0.52],[4,0.66],[5,0.81],[9,0.93]],
    ramjet:    [[0,0.05],[2,0.38],[4,0.7],[9,0.94]],
    scramjet:  [[0,0.05],[2,0.34],[3,0.48],[4,0.75],[9,0.96]],
  };
  const architectureInfo = {
    turbojet: {
      path:  "0 ambient → 2 inlet → 3 compressor → 4 combustor → 5 turbine → 9 nozzle",
      use:   "Use the station path to connect cycle jumps to thrust, TSFC, and nozzle choking.",
      check: "Watch compressor PR, turbine inlet temperature, and nozzle state.",
    },
    turbofan: {
      path:  "0 → 2 inlet → 13 fan / bypass · core 3 → 4 → 5 → 9 / 19 nozzles",
      use:   "Use it to separate core thrust from bypass-flow effects.",
      check: "Watch bypass ratio, fan PR, and core nozzle choking.",
    },
    turboprop: {
      path:  "0 → 2 inlet → 3 compressor → 4 combustor → 5 power turbine → exhaust",
      use:   "Shaft power dominates over residual jet thrust.",
      check: "Watch propeller work fraction, shaft power, residual nozzle velocity.",
    },
    ramjet: {
      path:  "0 freestream → 2 diffuser → 4 combustor → 9 nozzle",
      use:   "Ram compression without rotating machinery.",
      check: "Watch Mach, inlet recovery, and combustor pressure loss.",
    },
    scramjet: {
      path:  "0 hypersonic → 2 inlet → 3 isolator → 4 combustor → 9 nozzle",
      use:   "Supersonic-combustion architecture.",
      check: "Watch Mach, combustor Mach, inlet recovery, and expansion nozzle.",
    },
  };

  const profile = profiles[selectedEngine] || profiles.turbojet;
  const sections = sectionMap[selectedEngine] || sectionMap.turbojet;
  const info = architectureInfo[selectedEngine] || architectureInfo.turbojet;
  const stationFor = sectionStations[selectedEngine] || sectionStations.turbojet;
  const stationMarkers = stationMarkerMap[selectedEngine] || stationMarkerMap.turbojet;
  engineViewerHitRegions = [];

  /* ===== nacelle silhouette ===== */
  function silhouettePath() {
    const path = new Path2D();
    path.moveTo(x(profile.start), centerY);
    path.bezierCurveTo(
      x(profile.start + 0.08), yTop(profile.maxRadius * 0.85),
      x(profile.start + 0.24), yTop(profile.maxRadius),
      x(0.5), yTop(profile.midRadius));
    path.bezierCurveTo(
      x(0.7), yTop(profile.midRadius * 0.95),
      x(profile.end - 0.08), yTop(profile.exitRadius),
      x(profile.end), centerY);
    path.bezierCurveTo(
      x(profile.end - 0.08), yBot(profile.exitRadius),
      x(0.7), yBot(profile.midRadius * 0.95),
      x(0.5), yBot(profile.midRadius));
    path.bezierCurveTo(
      x(profile.start + 0.24), yBot(profile.maxRadius),
      x(profile.start + 0.08), yBot(profile.maxRadius * 0.85),
      x(profile.start), centerY);
    path.closePath();
    return path;
  }
  const shell = silhouettePath();

  /* ===== subtle section bands ===== */
  ctx.save();
  ctx.clip(shell);
  for (const [label, startR, endR] of sections) {
    const stationNumber = stationFor[label];
    const isActive = Number(stationNumber) === Number(activeStation);
    const region = {
      label, station: stationNumber,
      x0: x(startR), x1: x(endR),
      y0: yTop(profile.maxRadius), y1: yBot(profile.maxRadius),
    };
    engineViewerHitRegions.push(region);

    ctx.fillStyle = isActive
      ? "rgba(255, 255, 255, 0.06)"
      : "rgba(255, 255, 255, 0.012)";
    ctx.fillRect(
      x(startR), yTop(profile.maxRadius),
      x(endR - startR), height * profile.maxRadius * 2);

    // thin vertical divider on the right edge
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(endR), yTop(profile.maxRadius));
    ctx.lineTo(x(endR), yBot(profile.maxRadius));
    ctx.stroke();
  }
  ctx.restore();

  /* ===== nacelle outline ===== */
  ctx.strokeStyle = "rgba(244, 244, 245, 0.62)";
  ctx.lineWidth = 1;
  ctx.stroke(shell);

  /* ===== centerline ===== */
  ctx.beginPath();
  ctx.moveTo(x(profile.start + 0.02), centerY);
  ctx.lineTo(x(profile.end - 0.02), centerY);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.setLineDash([2.4, 3]);
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.setLineDash([]);

  /* ===== section labels ===== */
  ctx.font = "500 10.5px 'Inter', system-ui";
  ctx.textAlign = "center";
  for (const [label, startR, endR] of sections) {
    const stationNumber = stationFor[label];
    const isActive = Number(stationNumber) === Number(activeStation);
    const labelX = x((startR + endR) / 2);
    const labelWidth = x(endR - startR);
    if (labelWidth < 70) continue;
    ctx.fillStyle = isActive ? "rgba(244, 244, 245, 0.95)" : "rgba(244, 244, 245, 0.55)";
    ctx.fillText(label.toUpperCase(), labelX, centerY + 4);
  }
  ctx.textAlign = "left";

  /* ===== station axis below ===== */
  const axisY = yBot(profile.maxRadius * 1.32);
  ctx.beginPath();
  ctx.moveTo(x(profile.start - 0.02), axisY);
  ctx.lineTo(x(profile.end + 0.02), axisY);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
  ctx.lineWidth = 0.75;
  ctx.stroke();

  /* ===== station markers ===== */
  ctx.font = "500 10px 'JetBrains Mono', ui-monospace, monospace";
  ctx.textAlign = "center";
  for (const [stationNumber, ratio] of stationMarkers) {
    const markerX = x(ratio);
    const isActive = Number(stationNumber) === Number(activeStation);
    // leader from engine to axis
    ctx.beginPath();
    ctx.moveTo(markerX, yBot(profile.maxRadius));
    ctx.lineTo(markerX, axisY);
    ctx.strokeStyle = isActive ? "rgba(244, 244, 245, 0.9)" : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = isActive ? 1 : 0.75;
    ctx.stroke();

    // marker
    ctx.beginPath();
    ctx.arc(markerX, axisY, isActive ? 4 : 3, 0, Math.PI * 2);
    ctx.fillStyle = isActive ? "#f4f4f5" : palette.surface;
    ctx.fill();
    ctx.strokeStyle = isActive ? "#f4f4f5" : "rgba(255, 255, 255, 0.32)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // station number
    ctx.fillStyle = isActive ? "rgba(244, 244, 245, 0.95)" : "rgba(244, 244, 245, 0.48)";
    ctx.fillText(String(stationNumber), markerX, axisY + 18);
  }
  ctx.textAlign = "left";

  /* ===== legend insights ===== */
  const legend = document.querySelector("#engineViewerLegend");
  legend.replaceChildren();
  const insights = [
    ["Station path", info.path],
    ["How to read this", info.use],
    ["What to check", info.check],
  ];
  for (const [label, value] of insights) {
    const item = document.createElement("article");
    item.className = "viewer-insight";
    const title = document.createElement("span");
    title.textContent = label;
    const body = document.createElement("strong");
    body.textContent = value;
    item.append(title, body);
    legend.append(item);
  }
}

/* ------------------------------------------------------------ *
 *  17. CHART FRAME (hairline only)                               *
 * ------------------------------------------------------------ */

function drawChartFrame(ctx, x, y, w, h) {
  // horizontal gridlines only (less noise than full grid)
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const rows = 4;
  for (let j = 1; j < rows; j += 1) {
    const gy = y + (h * j) / rows;
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
  }
  ctx.stroke();
  // baseline + axis
  ctx.strokeStyle = palette.gridStrong;
  ctx.beginPath();
  ctx.moveTo(x, y + h + 0.5);
  ctx.lineTo(x + w, y + h + 0.5);
  ctx.moveTo(x + 0.5, y);
  ctx.lineTo(x + 0.5, y + h);
  ctx.stroke();
}

/* ------------------------------------------------------------ *
 *  18. CHART HELPERS                                             *
 * ------------------------------------------------------------ */


function drawSeriesLabel(ctx, text, x, y, color) {
  ctx.fillStyle = color;
  ctx.font = "500 11px 'Inter', system-ui";
  ctx.fillText(text, x, y);
}

/* ------------------------------------------------------------ *
 *  19. STATION CHART                                             *
 * ------------------------------------------------------------ */

/** True when the user has asked the OS to minimise motion. */
const prefersReducedMotion = window.matchMedia
  ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
  : false;

/**
 * One-shot animated wrapper around drawStationChart. Sweeps the traces in
 * left-to-right over ~520 ms, then settles on the final frame. Self-
 * terminating, no persistent rAF loop. Honours reduced-motion by drawing the
 * final frame immediately.
 */
function animateStationChart(result, targetCanvas = stationCanvas) {
  drawStationChart(result, targetCanvas);
}

/* Order stations by physical flow position, not raw number, so charts read
 * inlet → exhaust. Standard SAE numbering puts the inter-turbine station 45
 * between the burner (4) and the LP-turbine exit (5), and the bypass stations
 * (13, 19) form a cold tail after the core, sorting numerically would scatter
 * them and make the traces look broken. */
const STATION_FLOW_RANK = {
  0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 41: 4.3, 44: 4.6, 45: 5, 49: 5.5, 5: 6, 55: 6.5,
  6: 7, 7: 7.5, 8: 7.8, 9: 8, 13: 9, 16: 9.3, 18: 9.6, 19: 10, 21: 11, 25: 12,
};
function stationFlowKey(n) {
  return STATION_FLOW_RANK[n] !== undefined ? STATION_FLOW_RANK[n] : 100 + Number(n);
}
function byFlowOrder(a, b) { return stationFlowKey(a.station) - stationFlowKey(b.station); }

/* Interpolate the real thermodynamic process between consecutive stations so the
 * cycle diagram is drawn with curves, not straight chords (which cross and look
 * unphysical). For P-v use the polytropic relation P·vⁿ = const; for T-s use the
 * exponential T = T₁·exp(k(s−s₁)) that an ideal gas follows along a process.
 * Interpolated points carry station = null so only the real stations get dots
 * and labels. */
function interpolateProcess(points, mode) {
  if (points.length < 2) return points;
  const out = [];
  const N = 16;
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k], b = points[k + 1];
    out.push({ station: a.station, x: a.x, y: a.y });
    for (let j = 1; j < N; j++) {
      const t = j / N;
      const x = a.x + (b.x - a.x) * t;
      let y;
      if (mode === "power" && a.x > 0 && b.x > 0 && a.y > 0 && b.y > 0 &&
          Math.abs(Math.log(b.x / a.x)) > 1e-6 && x > 0) {
        const n = Math.log(a.y / b.y) / Math.log(b.x / a.x);   // P·vⁿ = const
        y = a.y * Math.pow(a.x / x, n);
      } else if (mode === "exp" && Math.abs(b.x - a.x) > 1e-9 && a.y > 0 && b.y > 0) {
        const kk = Math.log(b.y / a.y) / (b.x - a.x);          // T = T₁·exp(k·Δs)
        y = a.y * Math.exp((x - a.x) * kk);
      } else {
        y = a.y + (b.y - a.y) * t;                              // linear fallback
      }
      out.push({ station: null, x, y });
    }
  }
  const last = points[points.length - 1];
  out.push({ station: last.station, x: last.x, y: last.y });
  return out;
}

/* Charts that run through the engine share one cursor, keyed by station number. */
function stationSpec(result) {
  const stations = Object.values(result.station_table).sort(byFlowOrder);
  return {
    stations,
    x: { label: "Station", cats: stations.map((s) => String(s.station)) },
    pts: (get) => stations.map((s, i) => [i, get(s), Number(s.station)]),
    link: "station", hold: activeStation, onPick: setActiveStation,
  };
}

function drawStationChart(result, targetCanvas = stationCanvas) {
  const q = stationSpec(result);
  window.DASPlot.draw(targetCanvas, {
    title: "Stagnation state through the engine", x: q.x, link: q.link, hold: q.hold, onPick: q.onPick,
    y: [{ label: "Stagnation temperature", unit: unitLabel("temp"), zero: true }, { label: "Stagnation pressure", unit: unitLabel("press"), zero: true }],
    series: [
      { name: "Temperature", color: palette.temperature, dots: true, pts: q.pts((s) => unitConvert("temp", s.stagnation_temperature_K)) },
      { name: "Pressure", axis: 1, color: palette.pressure, dots: true, dash: "6 4", pts: q.pts((s) => unitConvert("press", s.stagnation_pressure_Pa / 1000)) },
    ],
  });
}

/* ------------------------------------------------------------ *
 *  20. SWEEP CHART                                               *
 * ------------------------------------------------------------ */

function drawSweepChart(payload) {
  sweepPlot(sweepCanvas, payload, $("#sweepParameter").selectedOptions[0]?.textContent || payload.sweep_parameter);
}

/* A failed case stays in the list as a gap, so the curve never runs across a point the solver could not reach. */
function sweepPlot(canvas, payload, xLabel) {
  const of = (get) => payload.cases.map((c) => [c.input_value, c.success && c.output ? get(c.output) : null]).sort((a, b) => a[0] - b[0]);
  const [, label, unit] = /^(.*?)\s*[[(]([^\])]+)[\])]\s*$/.exec(xLabel) || [null, xLabel, ""];
  window.DASPlot.draw(canvas, {
    title: "Thrust and TSFC across the sweep", x: { label, unit }, empty: "No case in this sweep solved.",
    y: [{ label: "Thrust", unit: unitLabel("thrust") }, { label: "TSFC", unit: unitLabel("tsfc") }],
    series: [
      { name: "Thrust", color: palette.thrust, dots: true, pts: of((o) => unitConvert("thrust", o.thrust_kN)) },
      { name: "TSFC", axis: 1, color: palette.tsfc, dash: "6 4", dots: true, pts: of((o) => unitConvert("tsfc", o.TSFC_kg_per_kN_hr)) },
    ],
  });
}

/* ------------------------------------------------------------ *
 *  21. PLACEHOLDER / LINE / BAR / XY                             *
 * ------------------------------------------------------------ */

function drawPlaceholder(canvas, message) {
  window.DASPlot.draw(canvas, { title: message, x: { label: "" }, y: [{ label: "" }], series: [], empty: message });
}


function drawBarGraph(canvas, title, labels, values, colors, unit, max) {
  window.DASPlot.draw(canvas, {
    title, x: { label: "", cats: labels }, y: [{ label: title, unit, zero: true, max }],
    series: [{ name: title, bars: true, color: colors[0], colors, pts: values.map((v, i) => [i, v]) }],
  });
}

/* Stagnation-property cycle-diagram coordinates for one station.
 *
 * Both the T-s and P-v diagrams are drawn on a CONSISTENT stagnation basis: the
 * mid-cycle stations (compressor, combustor, turbine, fan) carry only stagnation
 * properties in this reduced-order model, so using stagnation Tt/Pt everywhere
 * avoids silently mixing static and stagnation points on the same axes.
 *
 *   entropy        s  = cp·ln(Tt/Tref) − R·ln(Pt/Pref)   [relative datum]
 *   specific vol.  v  = R·Tt / Pt                          (ideal gas)
 *
 * Entropy is on a relative reference datum and the specific-heat changes from
 * cp_air to cp_gas across the combustor, so the s-axis is qualitative (the
 * cycle SHAPE is meaningful; the absolute entropy zero is not). */
function stationThermoProperties(station) {
  const totalT = station.stagnation_temperature_K;
  const totalP = station.stagnation_pressure_Pa;
  const isCombustionGas =
    station.station >= 4 && station.station !== 13 && station.station !== 19;
  const gasCp = isCombustionGas ? thermoReference.cpGas : thermoReference.cpAir;
  const entropy = (gasCp * Math.log(totalT / thermoReference.temperatureK)
    - thermoReference.rAir * Math.log(totalP / thermoReference.pressurePa)) / 1000;
  const specificVolume = (thermoReference.rAir * totalT) / totalP;
  return {
    station: station.station,
    entropyKjKgK: entropy,
    pressureKPa: totalP / 1000,
    specificVolume,
    temperatureK: totalT,
  };
}


function drawXYGraph(canvas, points, o) {
  const real = points.filter((p) => p.station != null);
  window.DASPlot.draw(canvas, {
    title: o.title, x: o.x, y: [o.y], link: "station", hold: activeStation, onPick: setActiveStation,
    // points between stations trace the process; NaN keeps the cursor on the stations themselves
    series: [{ name: o.name, color: o.color, pts: points.map((p) => [p.x, p.y, p.station == null ? NaN : Number(p.station)]) }],
    points: real.map((p) => ({ x: p.x, y: p.y, label: String(p.station), color: o.color, r: 2.8 })),
  });
}

function updateGraphCanvases() {
  if (!lastResult) {
    ["#graphStationTemp", "#graphStationPressure", "#graphTsDiagram", "#graphPvDiagram", "#graphEfficiency",
      "#graphThrustBreakdown", "#graphSweepThrust", "#graphSweepTsfc"].forEach((sel) => drawPlaceholder($(sel), "Run a cycle to fill this chart"));
    return;
  }
  const q = stationSpec(lastResult);
  const along = (sel, title, unit, color, get) => window.DASPlot.draw($(sel), {
    title, x: q.x, link: q.link, hold: q.hold, onPick: q.onPick, y: [{ label: title, unit }],
    series: [{ name: title, color, dots: true, pts: q.pts(get) }],
  });
  along("#graphStationTemp", "Stagnation temperature", unitLabel("temp"), palette.temperature, (s) => unitConvert("temp", s.stagnation_temperature_K));
  along("#graphStationPressure", "Stagnation pressure", unitLabel("press"), palette.pressure, (s) => unitConvert("press", s.stagnation_pressure_Pa / 1000));

  // The cycle loop is the core Brayton cycle. The bypass stations are a separate cold stream: joining them on would
  // draw a process that does not happen. They are still on the two station charts above.
  const CYCLE_BYPASS = new Set([13, 16, 18, 19]);
  const thermo = q.stations.filter((s) => !CYCLE_BYPASS.has(Number(s.station))).map(stationThermoProperties);
  drawXYGraph($("#graphTsDiagram"), interpolateProcess(thermo.map((p) => ({ station: p.station, x: p.entropyKjKgK, y: p.temperatureK })), "exp"),
    { title: "T-s diagram", name: "Core cycle, stagnation", color: palette.temperature, x: { label: "Entropy, relative", unit: "kJ/(kg K)" }, y: { label: "Stagnation temperature", unit: "K" } });
  drawXYGraph($("#graphPvDiagram"), interpolateProcess(thermo.map((p) => ({ station: p.station, x: p.specificVolume, y: p.pressureKPa })), "power"),
    { title: "P-v diagram", name: "Core cycle, stagnation", color: palette.pressure, x: { label: "Specific volume", unit: "m\u00b3/kg" }, y: { label: "Stagnation pressure", unit: "kPa" } });

  const pc = (v) => (v == null ? null : v * 100);
  drawBarGraph($("#graphEfficiency"), "Efficiency", ["thermal", "propulsive", "overall"],
    [pc(lastResult.thermal_efficiency_estimate), pc(lastResult.propulsive_efficiency_estimate), pc(lastResult.overall_efficiency_estimate)],
    [palette.efficiency, palette.prop, palette.overall], "%", 100);
  const kN = (v) => (v == null ? null : unitConvert("thrust", v / 1000));
  drawBarGraph($("#graphThrustBreakdown"), "Thrust", ["momentum", "pressure"], [kN(lastResult.momentum_thrust_N), kN(lastResult.pressure_thrust_N)],
    [palette.thrust, palette.tsfc], unitLabel("thrust"));

  const sweep = selectedEngine === "turbojet" ? lastSweepPayload : lastAdvancedSweep;
  if (!sweep) {
    drawPlaceholder($("#graphSweepThrust"), "Run a parameter sweep first");
    drawPlaceholder($("#graphSweepTsfc"), "Run a parameter sweep first");
    return;
  }
  const xl = selectedEngine === "turbojet" ? $("#sweepParameter").selectedOptions[0]?.textContent : sweep.sweep_parameter;
  const one = (sel, title, unit, color, get) => window.DASPlot.draw($(sel), {
    title, x: { label: xl || "Sweep input" }, y: [{ label: title, unit }], link: "sweep",
    series: [{ name: title, color, dots: true, pts: sweep.cases.map((c) => [c.input_value, c.success && c.output ? get(c.output) : null]).sort((a, b) => a[0] - b[0]) }],
  });
  one("#graphSweepThrust", "Thrust", unitLabel("thrust"), palette.thrust, (o) => unitConvert("thrust", o.thrust_kN));
  one("#graphSweepTsfc", "TSFC", unitLabel("tsfc"), palette.tsfc, (o) => unitConvert("tsfc", o.TSFC_kg_per_kN_hr));
}

/* ------------------------------------------------------------ *
 *  22. SWEEP SUMMARY                                             *
 * ------------------------------------------------------------ */

function describeDirection(start, end, metric, lowerIsBetter = false) {
  const delta = end - start;
  if (Math.abs(delta) < Math.max(1e-9, Math.abs(start) * 0.002)) {
    return `${metric} stayed about the same.`;
  }
  const direction = delta > 0 ? "increased" : "decreased";
  const better = lowerIsBetter
    ? (delta < 0 ? "improved" : "worsened")
    : (delta > 0 ? "improved" : "reduced");
  return `${metric} ${direction} from ${numberFormat(start, 2)} to ${numberFormat(end, 2)}, so it ${better} over this sweep.`;
}

function updateSweepExplanation(payload) {
  const explanation = $("#sweepExplanation");
  const successes = payload.cases.filter((e) => e.success && e.output);
  if (successes.length < 2) {
    explanation.textContent = "Run at least two successful sweep cases to compare the trend.";
    return;
  }
  const first = successes[0].output;
  const last = successes[successes.length - 1].output;
  const chokedCount = successes.filter((e) => e.output.nozzle_choked).length;
  const unchokedCount = successes.length - chokedCount;
  const chokingText = chokedCount === successes.length
    ? "Nozzle stayed choked for every successful case."
    : unchokedCount === successes.length
      ? "Nozzle stayed unchoked for every successful case."
      : `Nozzle choking changed across the sweep: ${chokedCount} choked, ${unchokedCount} unchoked.`;
  explanation.textContent = [
    describeDirection(first.thrust_kN, last.thrust_kN, "Thrust"),
    describeDirection(first.TSFC_kg_per_kN_hr, last.TSFC_kg_per_kN_hr, "TSFC", true),
    chokingText,
  ].join(" ");
}

/* ------------------------------------------------------------ *
 *  23. ADVANCED FORMS                                            *
 * ------------------------------------------------------------ */

/* Show only the inputs that apply to the configuration currently selected.
 * A mixer pressure loss means nothing on a separate-flow turbofan, and an
 * afterburner temperature means nothing with the afterburner off; leaving them
 * visible reads as "you forgot to set this" rather than "this does not apply".
 */
function applyAdvancedFieldVisibility() {
  const config = advancedEngineConfigs[selectedEngine];
  if (!config) return;
  const values = readAdvancedFormValues();
  for (const [key, , , opts] of config.fields) {
    if (!opts?.showWhen) continue;
    const wrapper = advancedInputGrid.querySelector(`[data-show-when="${key}"]`);
    if (wrapper) wrapper.classList.toggle("hidden", !opts.showWhen(values));
  }
}

/* Current state of the advanced form, as the predicates want to read it. */
function readAdvancedFormValues() {
  const out = {};
  for (const el of advancedInputGrid.querySelectorAll("input, select")) {
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "number") out[el.name] = parseFloat(el.value);
    else out[el.name] = el.value;
  }
  return out;
}

function renderAdvancedInputs() {
  const config = advancedEngineConfigs[selectedEngine];
  if (!config) return;
  $("#advancedFormTitle").textContent = config.title;
  $("#advancedRouteLabel").textContent = config.route;
  $("#runAdvancedButton").textContent = `Run ${engineLabels[selectedEngine].toLowerCase()}`;
  advancedInputGrid.replaceChildren();

  for (const field of config.fields) {
    const [key, label, unit, opts] = field;
    const wrapper = document.createElement("label");
    const labelLine = document.createElement("span");
    labelLine.textContent = label;
    if (unit) {
      const u = document.createElement("span");
      u.className = "unit";
      u.textContent = unit;
      labelLine.append(" ", u);
    }
    let input;
    if (opts?.type === "select") {
      input = document.createElement("select");
      input.name = key;
      for (const [value, optLabel] of opts.options) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = optLabel;
        if (config.defaults[key] === value) option.selected = true;
        input.append(option);
      }
    } else if (opts?.type === "checkbox") {
      input = document.createElement("input");
      input.name = key;
      input.type = "checkbox";
      input.checked = Boolean(config.defaults[key]);
      wrapper.classList.add("checkbox-line");
    } else {
      input = document.createElement("input");
      input.name = key;
      input.type = "number";
      input.step = "any";
      input.value = config.defaults[key];
    }
    wrapper.append(labelLine, input);
    // A field that does not apply to the current configuration is hidden
    // rather than left on screen to be guessed at.
    if (opts?.showWhen) wrapper.dataset.showWhen = key;
    advancedInputGrid.append(wrapper);
  }
  applyAdvancedFieldVisibility();
  advancedInputGrid.addEventListener("change", applyAdvancedFieldVisibility);
  populateAdvancedPresets();
  renderAdvancedSweepControls(config);
}

/* Fill the advanced-engine preset dropdown with only this architecture's presets. */
function populateAdvancedPresets() {
  const sel = $("#advancedPresetSelect");
  if (!sel) return;
  sel.replaceChildren();
  const base = document.createElement("option");
  base.value = ""; base.textContent = "Default (no preset)";
  sel.append(base);
  for (const p of presetCatalog.filter((p) => p.engine_type === selectedEngine)) {
    const o = document.createElement("option");
    o.value = p.name;
    o.textContent = p.status && p.status !== "available" ? `${p.name} (${p.status})` : p.name;
    sel.append(o);
  }
}

/* Apply a preset's inputs to the currently-rendered advanced form. */
function applyAdvancedPreset(name) {
  const config = advancedEngineConfigs[selectedEngine];
  if (!config) return;
  const preset = presetCatalog.find((p) => p.name === name);
  if (!preset) { renderAdvancedInputs(); $("#advancedCaseLabel").textContent = "Awaiting run"; return; }
  const di = preset.default_inputs || {};
  for (const field of config.fields) {
    const [key, , , opts] = field;
    const node = advancedEngineForm.elements.namedItem(key);
    if (!node || !(key in di)) continue;
    if (opts?.type === "checkbox") node.checked = Boolean(di[key]);
    else node.value = di[key];
  }
  $("#advancedCaseLabel").textContent =
    preset.status && preset.status !== "available" ? `${preset.name} · ${preset.status}` : preset.name;
}

function readAdvancedInput() {
  const config = advancedEngineConfigs[selectedEngine];
  const data = { ...config.defaults };
  for (const field of config.fields) {
    const [key, , , opts] = field;
    const node = advancedEngineForm.elements.namedItem(key);
    if (!node) continue;
    if (opts?.type === "checkbox") {
      data[key] = node.checked;
    } else if (opts?.type === "select") {
      data[key] = node.value;
    } else if (node.value !== "") {
      data[key] = Number(node.value);
    }
  }
  return data;
}

function renderAdvancedSweepControls(config) {
  const select = $("#advancedSweepParameter");
  const values = $("#advancedSweepValues");
  if (!select || !values) return;
  select.replaceChildren();
  for (const [key, label] of config.sweepParameters || []) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = label;
    if (config.sweepDefault?.parameter === key) option.selected = true;
    select.append(option);
  }
  if (config.sweepDefault) values.value = config.sweepDefault.values;
}

function updateAdvancedMetrics(result) {
  animateMetric($("#advancedThrustValue"), uval("thrust", result.thrust_kN, 2), result.thrust_kN);
  animateMetric($("#advancedTsfcValue"), uval("tsfc", result.TSFC_kg_per_kN_hr, 2), result.TSFC_kg_per_kN_hr);
  $("#advancedFarValue").textContent = numberFormat(result.fuel_air_ratio, 4);
  $("#advancedNozzleValue").textContent = result.nozzle_choked ? "Choked" : "Unchoked";
  $("#advancedSpecificThrustValue").textContent = uval("specthrust", result.specific_thrust_N_per_kg_s, 1);
  animateMetric($("#advancedOverallEtaValue"),
    effPct(result, "overall_efficiency_estimate"),
    result.overall_efficiency_estimate * 100);
  renderAdvancedDetail(result);
  window.renderModelStatus && window.renderModelStatus($("#advancedOverallEtaValue").closest(".metric").parentElement, result.model_status);
}

/* Engine-specific detail block, appears under the metric grid and lists the
 * physically meaningful per-engine outputs that the generic metric grid would
 * otherwise omit (core/bypass thrust for turbofans, shaft power for
 * turboprops, etc.). */
function renderAdvancedDetail(result) {
  const host = $("#advancedDetail");
  if (!host) return;
  const rows = [
    ["Thermal η", effPct(result, "thermal_efficiency_estimate")],
    ["Propulsive η", effPct(result, "propulsive_efficiency_estimate")],
    ["Fuel flow", uval("flow", result.fuel_flow_kg_s, 3)],
    ["Exit velocity", uval("vel", result.exit_velocity_m_s, 1)],
    ["Freestream V₀", uval("vel", result.freestream_velocity_m_s, 1)],
    ["Momentum thrust", uval("thrust", result.momentum_thrust_N / 1000, 2)],
    ["Pressure thrust", uval("thrust", result.pressure_thrust_N / 1000, 2)],
  ];
  if (result.core_thrust_N != null) {
    rows.push(["Core thrust", uval("thrust", result.core_thrust_N / 1000, 2)]);
  }
  if (result.bypass_thrust_N != null) {
    rows.push(["Bypass thrust", uval("thrust", result.bypass_thrust_N / 1000, 2)]);
  }
  if (result.bypass_exit_velocity_m_s != null) {
    rows.push(["Bypass V₁₉", uval("vel", result.bypass_exit_velocity_m_s, 1)]);
  }
  const xtra = result.extra || {};
  if (xtra.third_stream_active) {
    rows.push(["Cycle mode", xtra.variable_cycle_mode === "high_thrust" ? "High thrust" : "High efficiency"]);
    rows.push(["Third-stream thrust", uval("thrust", (result.third_stream_thrust_N || 0) / 1000, 2)]);
    rows.push(["Effective bypass ratio", numberFormat(xtra.effective_bypass_ratio, 2)]);
    rows.push(["Total ṁ air (w/ 3rd)", uval("flow", xtra.total_air_with_third_kg_s, 1)]);
  }
  if (result.afterburner_fuel_air_ratio != null && result.afterburner_fuel_air_ratio > 0) {
    rows.push(["AB fuel-air", numberFormat(result.afterburner_fuel_air_ratio, 4)]);
  }
  if (result.shaft_power_kW != null) {
    rows.push(["Shaft power", uval("power", result.shaft_power_kW, 1)]);
  }
  if (result.equivalent_shaft_power_kW != null) {
    rows.push(["Equivalent SHP", uval("power", result.equivalent_shaft_power_kW, 1)]);
  }
  if (result.BSFC_kg_per_kW_h != null) {
    rows.push(["BSFC", uval("bsfc", result.BSFC_kg_per_kW_h, 3)]);
  }
  if (result.propeller_thrust_N != null) {
    rows.push(["Propeller thrust", uval("thrust", result.propeller_thrust_N / 1000, 2)]);
  }
  if (result.jet_thrust_N != null) {
    rows.push(["Residual jet thrust", uval("thrust", result.jet_thrust_N / 1000, 2)]);
  }
  const extra = result.extra || {};
  if (extra.propeller_efficiency != null && extra.propeller_efficiency > 0) {
    rows.push(["η_prop", `${numberFormat(extra.propeller_efficiency * 100, 1)} %`]);
  }
  if (extra.advance_ratio != null && extra.advance_ratio > 0) {
    rows.push(["Advance ratio J", numberFormat(extra.advance_ratio, 2)]);
  }
  if (extra.propeller_tip_mach != null) {
    rows.push(["Prop tip Mach", numberFormat(extra.propeller_tip_mach, 2)]);
  }
  if (extra.applied_inlet_recovery != null) {
    rows.push(["Inlet recovery (applied)", numberFormat(extra.applied_inlet_recovery, 3)]);
  }
  if (extra.combustor_exit_mach_estimate != null) {
    rows.push(["Combustor exit M (est.)", numberFormat(extra.combustor_exit_mach_estimate, 2)]);
  }
  if (extra.ram_pressure_ratio != null) {
    rows.push(["Ram Pt/P₀", numberFormat(extra.ram_pressure_ratio, 1)]);
  }
  if (extra.Tt_rise_K != null) {
    rows.push(["Combustor ΔTt", `${numberFormat(extra.Tt_rise_K, 0)} K`]);
  }
  if (extra.bypass_ratio != null) {
    rows.push(["Bypass ratio", numberFormat(extra.bypass_ratio, 2)]);
  }
  if (extra.overall_pressure_ratio != null) {
    rows.push(["Overall pressure ratio", numberFormat(extra.overall_pressure_ratio, 1)]);
  }
  host.replaceChildren();
  for (const [k, v] of rows) {
    const row = document.createElement("div");
    row.className = "detail-row";
    const lhs = document.createElement("span");
    lhs.textContent = k;
    const rhs = document.createElement("strong");
    rhs.textContent = v;
    row.append(lhs, rhs);
    host.append(row);
  }
}

/* Generation counter for cycle runs. Each run and each engine switch bumps it, so a response that lands after
 * a newer request (or after the user moved to another engine) is discarded instead of overwriting the display. */
let cycleRunSeq = 0;

async function runAdvancedSimulation() {
  const config = advancedEngineConfigs[selectedEngine];
  const inputs = readAdvancedInput();
  const { errors, cautions } = collectGeometryProblems(inputs);
  if (errors.length) {
    updateAdvancedWarnings(errors);
    return undefined;
  }
  const seq = ++cycleRunSeq;
  const result = await postJson(config.route, inputs);
  // A newer run, or an engine switch, happened while this one was in flight: drop the stale result.
  if (seq !== cycleRunSeq) return undefined;
  lastResult = result;
  lastInputs = inputs;
  updateAdvancedMetrics(result);
  updateAdvancedWarnings([...cautions, ...(result.warnings || [])]);
  fillStationTable(advancedStationTableBody, result.station_table);
  setActiveStation(Object.values(result.station_table)[0]?.station ?? 0);
  animateStationChart(result, advancedStationCanvas);
  updateGraphCanvases();
  window.renderLevelCompare && window.renderLevelCompare(document.getElementById("advancedL1Panel"), selectedEngine, inputs);
  $("#advancedCaseLabel").textContent = `${engineLabels[selectedEngine]} run`;
  window.dispatchEvent(new CustomEvent("das:solved"));
  return result;
}

/* ------------------------------------------------------------ *
 *  24. ENGINE SELECTION                                          *
 * ------------------------------------------------------------ */

function selectEngine(engineType) {
  const previousEngine = selectedEngine;
  if (previousEngine !== engineType) cycleRunSeq++;
  selectedEngine = engineType;
  $("#engineModeLabel").textContent = engineLabels[engineType];
  if ($("#appTitle")) $("#appTitle").textContent = `${engineLabels[engineType]} cycle`;
  document.querySelectorAll(".engine-card").forEach((b) => {
    b.classList.toggle("active", b.dataset.engine === engineType);
  });
  $("#turbojetWorkspace").classList.toggle("hidden", engineType !== "turbojet");
  document.querySelector(".sweep-panel").classList.toggle("hidden", engineType !== "turbojet");
  const advSweep = document.querySelector(".advanced-sweep-panel");
  if (advSweep) advSweep.classList.toggle("hidden", engineType === "turbojet");
  $("#advancedEngineWorkspace").classList.toggle("hidden", engineType === "turbojet");
  $("#downloadReportButton").disabled = false;
  $("#downloadReportButton").textContent = `Download ${engineLabels[engineType].toLowerCase()} PDF`;
  $("#reportStatus").textContent = "";
  drawEngineCrossSection();
  if (engineType !== "turbojet") renderAdvancedInputs();
  // Drop the previous engine's cycle result so the Graphs tab does not show
  // stations from a different architecture (e.g. fan 13 / bypass 19 / LPT 45
  // bleeding into a turbojet view).
  if (previousEngine && previousEngine !== engineType) {
    lastResult = null;
    updateGraphCanvases();
  }
}

/* ------------------------------------------------------------ *
 *  25. RUN SIMULATION / SWEEP / COMPARE                          *
 * ------------------------------------------------------------ */

async function runSimulation() {
  const inputs = readFormInput();
  const { errors, cautions } = collectGeometryProblems(inputs);
  if (errors.length) {
    updateWarnings(errors);
    return undefined;
  }
  const seq = ++cycleRunSeq;
  const result = await postJson("/simulate/turbojet", inputs);
  if (seq !== cycleRunSeq) return undefined;
  lastResult = result;
  lastInputs = inputs;
  updateMetrics(result);
  updateWarnings([...cautions, ...(result.warnings || [])]);
  updateNozzlePanel(result);
  updateStationTable(result.station_table);
  setActiveStation(3);
  animateStationChart(result);
  updateGraphCanvases();
  updateHeroTelemetry(result, inputs);
  updateCycleInsights(result, inputs);
  updateEmissions(result);
  updateRealGasPanel(result);
  window.renderLevelCompare && window.renderLevelCompare(document.getElementById("l1Panel"), "turbojet", inputs);
  $("#caseLabel").textContent = "Latest run";
  window.dispatchEvent(new CustomEvent("das:solved"));
  return result;
}

/* ---------------- Real-gas whole-cycle comparison ----------------
 * When the run was made with the real-gas toggle on, show the variable-cp
 * (Cantera) compressor / turbine / nozzle temperatures next to the constant-cp
 * deck, with the per-station delta. The panel stays hidden otherwise. */
function updateRealGasPanel(result) {
  const panel = document.getElementById("realGasPanel");
  const body = document.getElementById("realGasBody");
  const note = document.getElementById("realGasNote");
  if (!panel || !body) return;
  const rg = result?.real_gas_cycle;
  if (!rg || rg.error || !Array.isArray(rg.stations)) {
    panel.hidden = true;
    if (rg && rg.error && note) {
      panel.hidden = false;
      body.innerHTML = "";
      note.textContent = `Real-gas correction unavailable: ${rg.error}`;
    }
    return;
  }
  panel.hidden = false;
  const u = unitLabel("temp");
  const rows = rg.stations
    .map((s) => {
      const sign = s.delta_K >= 0 ? "+" : "−";
      const cls = s.delta_K >= 0 ? "delta-up" : "delta-down";
      const dMag = numberFormat(Math.abs(unitConvert("temp", s.delta_K)), 1);
      return `<tr>
        <td>${s.station}</td>
        <td>${s.label}</td>
        <td>${unum("temp", s.constant_cp_K, 1)}</td>
        <td>${unum("temp", s.real_gas_K, 1)}</td>
        <td class="${cls}">${sign}${dMag}</td>
        <td class="${cls}">${sign}${numberFormat(Math.abs(s.delta_pct), 2)}%</td>
      </tr>`;
    })
    .join("");
  body.innerHTML = `<table>
      <thead><tr>
        <th>Stn</th><th>Station</th>
        <th>Const-c<sub>p</sub> [${u}]</th>
        <th>Variable-c<sub>p</sub> [${u}]</th>
        <th>Δ [${u}]</th><th>Δ%</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  const src = rg.source === "cantera"
    ? "Variable-cₚ properties from Cantera (frozen burned-gas composition through the hot section)."
    : "Cantera is not installed on this server, so the values fell back to the constant-cₚ model and the columns match. Variable-cₚ temperatures are not available here.";
  const cpMean = rg.compressor_cp_mean_J_per_kg_K;
  const cpTxt = Number.isFinite(cpMean)
    ? ` Mean compressor cₚ ≈ ${numberFormat(cpMean, 0)} J/kg·K.`
    : "";
  if (note) {
    note.textContent =
      `${src}${cpTxt} The core station table above is unchanged; this is an additive, ` +
      `side-by-side correction for the same component work and pressure ratios. Thrust and TSFC are not recomputed; ` +
      `this is an ideal gas with temperature-dependent cₚ, not a real-gas (compressibility) model.`;
  }
}

/* ---------------- Reactor-network combustor emissions ----------------
 * After each turbojet run, post the combustor-inlet state (station 3) and the
 * core fuel-air ratio to /emissions/combustor and show the Cantera NOx / CO
 * emission indices. The "Estimate ICAO LTO NOx" button runs the engine-coupled
 * landing-takeoff aggregation off the current deck. */
async function updateEmissions(result) {
  const note = document.getElementById("emissionsNote");
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  const t3 = result?.station_table?.[3];
  const far = result?.core_fuel_air_ratio ?? result?.fuel_air_ratio;
  if (!t3 || !far) return;
  try {
    const emis = await postJson("/emissions/combustor", {
      combustor_inlet_temperature_K: t3.stagnation_temperature_K,
      combustor_inlet_pressure_Pa: t3.stagnation_pressure_Pa,
      fuel_air_ratio: Math.min(0.074, Math.max(1e-4, far)),
    });
    const fmt = (v, d = 1) =>
      Number.isFinite(Number(v)) ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d }) : "n/a";
    set("eiNoxValue", fmt(emis.ei_nox_g_per_kg, 1));
    set("eiCoValue", fmt(emis.ei_co_g_per_kg, 2));
    set("flameTempValue", emis.primary_zone_temperature_K ? fmt(emis.primary_zone_temperature_K, 0) : "n/a");
    set("phiOverallValue", fmt(emis.phi_overall, 2));
    if (note) {
      const src = emis.source === "reactor-network"
        ? "Two-zone Cantera reactor network (Zeldovich NO)."
        : "P3–T3 correlation (Cantera unavailable).";
      note.textContent = `${src} EI = grams pollutant per kg fuel.`;
    }
  } catch (err) {
    if (note) note.textContent = `Emissions unavailable: ${err.message}`;
  }
}

async function estimateLtoNox() {
  const host = document.getElementById("ltoResult");
  const button = document.getElementById("ltoButton");
  if (!host) return;
  const inputs = readFormInput();
  if (button) { button.disabled = true; button.textContent = "Estimating…"; }
  try {
    const out = await postJson("/emissions/turbojet/lto", { design: inputs });
    const fmt = (v, d = 1) =>
      Number.isFinite(Number(v)) ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d }) : "n/a";
    const rows = out.modes.map((m) =>
      `<tr><td>${m.name}</td><td>${fmt(m.thrust_fraction * 100, 0)}%</td>` +
      `<td>${fmt(m.combustor_inlet_temperature_K, 0)}</td>` +
      `<td>${fmt(m.ei_nox_g_per_kg, 1)}</td><td>${fmt(m.fuel_flow_kg_s, 2)}</td>` +
      `<td>${fmt(m.nox_g, 0)}</td></tr>`).join("");
    host.innerHTML =
      `<p class="insight-sub">Rated thrust <strong>${uval("thrust", out.rated_thrust_kN, 1)}</strong> · ` +
      `Dp(NOx) <strong>${fmt(out.dp_nox_g, 0)} g</strong> · ` +
      `Dp/Foo <strong>${fmt(out.dp_foo_g_per_kN, 1)} g/kN</strong></p>` +
      `<table><thead><tr><th>Mode</th><th>F00</th><th>T₃ [K]</th><th>EI NOx</th>` +
      `<th>Wf [kg/s]</th><th>NOx [g]</th></tr></thead><tbody>${rows}</tbody></table>` +
      (out.notes?.length ? `<p class="insight-sub">${out.notes[0]}</p>` : "");
    host.hidden = false;
  } catch (err) {
    host.innerHTML = `<p class="insight-sub">LTO estimate failed: ${err.message}</p>`;
    host.hidden = false;
  } finally {
    if (button) { button.disabled = false; button.textContent = "Estimate ICAO LTO NOx →"; }
  }
}

/* ---------------- NSGA-II design optimization ----------------
 * Trace the Pareto front of (min TSFC, max specific thrust) over compressor
 * pressure ratio and turbine-inlet temperature, at the Cycle-tab flight
 * condition, and draw it as a scatter on the optimize canvas. */
let lastPareto = null;

async function runOptimization() {
  const status = document.getElementById("optStatus");
  const button = document.getElementById("optRun");
  const num = (id, d) => { const v = Number(document.getElementById(id)?.value); return Number.isFinite(v) ? v : d; };
  const isFan = selectedEngine === "turbofan";
  if (selectedEngine !== "turbojet" && !isFan) {
    if (status) status.textContent =
      "Design optimisation runs on the turbojet or turbofan. Select one on the Cycle tab.";
    return;
  }
  if (button) { button.disabled = true; button.textContent = "Optimizing…"; }
  if (status) status.textContent = "Running NSGA-II… (this evaluates the cycle thousands of times)";
  try {
    const out = await postJson(isFan ? "/optimize/turbofan" : "/optimize/turbojet", {
      design: isFan ? readAdvancedInput() : readFormInput(),
      tt3_max_K: num("optTt3Max", 950),
      population_size: Math.round(num("optPop", 40)),
      generations: Math.round(num("optGen", 40)),
      seed: 0,
    });
    lastPareto = out;
    const fmt = (v, d = 1) =>
      Number.isFinite(Number(v)) ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d }) : "n/a";
    const front = out.pareto_front;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set("optFrontSize", String(front.length));
    set("optEvals", fmt(out.evaluations, 0));
    set("optMinTsfc", uval("tsfc", Math.min(...front.map((p) => p.TSFC_kg_per_kN_hr)), 1));
    set("optMaxSpec", uval("specthrust", Math.max(...front.map((p) => p.specific_thrust_N_per_kg_s)), 0));
    drawParetoFront(out);
    if (status) status.textContent =
      `Pareto front: ${front.length} non-dominated designs from ${fmt(out.evaluations, 0)} cycle evaluations.`;
  } catch (err) {
    if (status) status.textContent = `Optimization failed: ${err.message}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = "Run optimization"; }
  }
}

function drawParetoFront(out) {
  const front = out.pareto_front;
  const T = front.map((p) => p.turbine_inlet_temperature_K);
  const lo = Math.min(...T), hi = Math.max(...T);
  // cividis, five stops: ordered by lightness, so it also reads without colour
  const stops = [[0, 34, 78], [65, 77, 107], [124, 123, 120], [188, 175, 111], [254, 232, 56]];
  const heat = (v) => {
    const k = (hi > lo ? (v - lo) / (hi - lo) : 1) * 3.2 + 0.8;
    const i = Math.min(3, Math.floor(k));
    return `rgb(${stops[i].map((a, n) => Math.round(a + (stops[i + 1][n] - a) * (k - i))).join(",")})`;
  };
  window.DASPlot.draw(document.getElementById("optimizeCanvas"), {
    title: "Pareto front", empty: "No feasible design was found.", x: { label: "TSFC", unit: "kg/(kN h)", pad: 0.06 }, y: [{ label: "Specific thrust", unit: "N s/kg" }],
    series: [{ name: `Front, points coloured by turbine inlet temperature, ${numberFormat(lo, 0)} K dark to ${numberFormat(hi, 0)} K light`, color: palette.accent, pts: front.map((p) => [p.TSFC_kg_per_kN_hr, p.specific_thrust_N_per_kg_s]) }],
    points: front.map((p) => ({ x: p.TSFC_kg_per_kN_hr, y: p.specific_thrust_N_per_kg_s, color: heat(p.turbine_inlet_temperature_K), fill: true })),
  });
}

/* ---------------- Live cycle-insights interpreter ----------------
 * Turns the raw simulation numbers into 4-6 plain-English bullet points the
 * student can use to actually learn what is going on in the cycle. Updates
 * after every run. Anything ambiguous is omitted rather than guessed. */
function updateCycleInsights(result, inputs) {
  const host = document.getElementById("cycleInsights");
  if (!host || !result) return;
  const bullets = [];
  const t0 = result.station_table?.[0] || {};
  const t3 = result.station_table?.[3] || {};
  const t4 = result.station_table?.[4] || {};
  const t5 = result.station_table?.[5] || {};
  const npr = result.nozzle_pressure_ratio;
  const exp = (result.nozzle_expansion_status || "").toLowerCase();
  const fmt = (v, d = 1) =>
    Number.isFinite(Number(v))
      ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d })
      : "n/a";

  // Compressor exit temperature
  if (t3.stagnation_temperature_K) {
    const Tt3 = t3.stagnation_temperature_K;
    if (Tt3 > 850) {
      bullets.push(
        `Compressor exit Tt3 is <b>${fmt(Tt3, 0)} K</b>, high enough that the back stages would need cooling on a real engine. Compressor work scales with this rise from Tt2.`
      );
    } else {
      bullets.push(
        `Compressor lifts the air from <b>${fmt(t0.stagnation_temperature_K || 0, 0)} K</b> at the freestream to <b>${fmt(Tt3, 0)} K</b> at station 3, that temperature rise is the work the turbine has to supply.`
      );
    }
  }
  // Nozzle choking
  if (result.nozzle_choked) {
    bullets.push(
      `Nozzle is <b>choked</b> (M=1 at the throat). That happens whenever Pt₅/P₀ exceeds the critical pressure ratio (~1.89 for hot gas), here Pt₅/P₀ = <b>${fmt(npr, 2)}</b>.`
    );
  } else {
    bullets.push(
      `Nozzle is <b>not choked</b> at this operating point (Pt₅/P₀ = ${fmt(npr, 2)}). The flow accelerates only to subsonic exit and produces less momentum thrust than a choked design.`
    );
  }
  // Nozzle expansion state
  if (exp.includes("under")) {
    bullets.push(
      `Exit is <b>under-expanded</b>, exit static pressure exceeds ambient, so the gas keeps expanding outside the nozzle. A longer divergent section would recover some of that pressure thrust.`
    );
  } else if (exp.includes("over")) {
    bullets.push(
      `Exit is <b>over-expanded</b>, exit pressure is below ambient, costing some momentum to ambient back-pressure. A smaller exit area would match better at this flight condition.`
    );
  } else if (exp.includes("ideal")) {
    bullets.push(
      `Nozzle is <b>nearly ideally expanded</b>, exit static pressure matches ambient, which maximises momentum thrust for the given Pt.`
    );
  }
  // TSFC interpretation
  const tsfc = result.TSFC_kg_per_kN_hr;
  if (Number.isFinite(tsfc)) {
    let comment;
    if (tsfc < 90) comment = "very good, turbofan-class economy";
    else if (tsfc < 150) comment = "typical for a simple turbojet cycle";
    else if (tsfc < 250) comment = "high, likely low TIT or low PR";
    else comment = "very high, check inputs or expect afterburner-class numbers";
    bullets.push(
      `TSFC ≈ <b>${fmt(tsfc, 1)} kg/(kN·hr)</b>, ${comment}. Lower is better; ramjets typically sit above 200, modern high-bypass turbofans around 50–60.`
    );
  }
  // Efficiency hint
  if (Number.isFinite(result.thermal_efficiency_estimate)) {
    bullets.push(
      `Thermal η ≈ <b>${fmt(result.thermal_efficiency_estimate * 100, 1)}%</b>, propulsive η ${(result.unavailable_quantities || {}).propulsive_efficiency_estimate ? "is undefined at zero flight speed" : `≈ <b>${fmt(result.propulsive_efficiency_estimate * 100, 1)}%</b>`}. Overall η ≈ thermal × propulsive for a pure-jet engine, try raising PR or TIT and watch thermal rise.`
    );
  }
  // Fuel-air sanity
  if (Number.isFinite(result.fuel_air_ratio)) {
    const f = result.fuel_air_ratio;
    if (f < 0.008 || f > 0.055) {
      bullets.push(
        `Fuel-air ratio <b>${fmt(f, 4)}</b> is outside the typical lean turbojet band of 0.015–0.040, check TIT vs compressor exit.`
      );
    }
  }
  host.replaceChildren();
  for (const html of bullets.slice(0, 6)) {
    const li = document.createElement("li");
    li.innerHTML = html;
    host.append(li);
  }
}

/* Info-pop click toggle (touch-friendly). Hover already works via :hover. */
document.addEventListener("click", (e) => {
  const pop = e.target.closest(".info-pop");
  document.querySelectorAll(".info-pop.open").forEach((p) => {
    if (p !== pop) p.classList.remove("open");
  });
  if (pop) {
    pop.classList.toggle("open");
    e.preventDefault();
  }
});

/* Concept-strip "Read manual →" CTA jumps to the manual tab. */
document.addEventListener("click", (e) => {
  const cta = e.target.closest("[data-jump-tab]");
  if (!cta) return;
  e.preventDefault();
  const tabName = cta.getAttribute("data-jump-tab");
  document.querySelectorAll(".tab-button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.dataset.tabPanel === tabName);
  });
  document.querySelector(".console-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

/* ---------------- Live hero-telemetry binding ----------------
 * Wire the six ghost readouts in the pressure-contour SVG to the most recent
 * turbojet simulation. Falls back gracefully (preserves the em-dash) when a
 * value is missing. Called after every simulation and once on page boot. */
function updateHeroTelemetry(result, inputs) {
  const t0 = result?.station_table?.[0];
  const t4 = result?.station_table?.[4];
  const fmt = (v, d = 1) =>
    Number.isFinite(Number(v))
      ? Number(v).toLocaleString(undefined, { maximumFractionDigits: d })
      : "n/a";
  const setText = (id, text) => {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  };
  setText("pcTelMach", `M  ${fmt(inputs?.mach, 2)}`);
  setText("pcTelT0",   `T₀ ${uval("temp", t0?.static_temperature_K, 0)}`);
  setText("pcTelP0",   `P₀ ${uval("press", t0?.static_pressure_Pa / 1000, 1)}`);
  setText("pcTelTt",   `Tₜ ${uval("temp", t4?.stagnation_temperature_K, 0)}`);
  setText("pcTelPt",   `Pₜ ${uval("press", t4?.stagnation_pressure_Pa / 1000, 0)}`);
  setText("pcTelEta",  `η_th ${fmt(result?.thermal_efficiency_estimate, 2)}`);
}

async function runSweep() {
  const rawValues = $("#sweepValues").value
    .split(",").map((v) => Number(v.trim())).filter((v) => !Number.isNaN(v));
  const payload = await postJson("/simulate/turbojet/sweep", {
    base_input: readFormInput(),
    sweep_parameter: $("#sweepParameter").value,
    values: rawValues,
  });
  lastSweepPayload = payload;
  drawSweepChart(payload);
  $("#sweepSummary").textContent =
    `${payload.summary.successful_cases} succeeded · ${payload.summary.failed_cases} failed · ` +
    `peak thrust ${uval("thrust", payload.summary.max_thrust_N / 1000, 2)} · ` +
    `min TSFC ${uval("tsfc", payload.summary.min_TSFC_kg_per_kN_hr, 2)}`;
  updateSweepExplanation(payload);
  updateGraphCanvases();
}

function renderCompareCards(cases) {
  const container = $("#compareCards");
  container.replaceChildren();
  for (const comparison of cases) {
    const card = document.createElement("article");
    card.className = "compare-card";
    const title = document.createElement("h3");
    title.textContent = comparison.label;
    const lines = [
      ["Thrust", uval("thrust", comparison.result.thrust_kN, 2)],
      ["TSFC", uval("tsfc", comparison.result.TSFC_kg_per_kN_hr, 2)],
      ["Fuel-air ratio", numberFormat(comparison.result.fuel_air_ratio, 4)],
      ["Nozzle", comparison.result.nozzle_choked ? "Choked" : "Not choked"],
      ["Station 4 Tt", `${numberFormat(comparison.result.station_table["4"]?.stagnation_temperature_K, 1)} K`],
    ];
    card.append(title);
    for (const [label, value] of lines) {
      const row = document.createElement("div");
      row.className = "compare-row";
      const labelNode = document.createElement("span");
      labelNode.textContent = label;
      const valueNode = document.createElement("b");
      valueNode.textContent = value;
      row.append(labelNode, valueNode);
      card.append(row);
    }
    container.append(card);
  }
}

/* Two quantities with different units get two charts, not two bars side by side on one unlabelled scale. */
let lastCompare = [];
function drawCompareChart(cases) {
  lastCompare = cases;
  let second = document.getElementById("compareCanvasTsfc");
  if (!second) {
    second = compareCanvas.cloneNode();
    second.id = "compareCanvasTsfc";
    compareCanvas.parentElement.append(second);
  }
  if (!cases.length) {
    drawPlaceholder(compareCanvas, "Pick two or more engines and run the comparison");
    drawPlaceholder(second, "TSFC appears here");
    return;
  }
  const names = cases.map((e) => e.label);
  drawBarGraph(compareCanvas, "Thrust", names, cases.map((e) => unitConvert("thrust", e.result.thrust_kN)), [palette.thrust], unitLabel("thrust"));
  drawBarGraph(second, "TSFC", names, cases.map((e) => unitConvert("tsfc", e.result.TSFC_kg_per_kN_hr)), [palette.tsfc], unitLabel("tsfc"));
}

async function runCompare() {
  /* Build a spec list from the user's checkbox selection. The turbojet entry
   * uses the current form input; every other family uses its baseline
   * defaults from `advancedEngineConfigs`. The backend handles solver dispatch
   * via /compare/engines. */
  const specs = [];
  if ($("#compareIncludeTurbojet")?.checked) {
    specs.push({
      label: "Turbojet (current)",
      engine_type: "turbojet",
      turbojet_input: readFormInput(),
    });
  }
  for (const family of ["turbofan", "turboprop", "ramjet", "scramjet"]) {
    const box = $(`#compareInclude${family[0].toUpperCase()}${family.slice(1)}`);
    if (box?.checked) {
      const cfg = advancedEngineConfigs[family];
      specs.push({
        label: `${engineLabels[family]} baseline`,
        engine_type: family,
        [`${family}_input`]: { ...cfg.defaults },
      });
    }
  }
  if (specs.length < 2) {
    $("#compareWarnings").textContent = "Select at least two engines to compare.";
    renderCompareCards([]);
    drawCompareChart([]);
    return;
  }
  const payload = await postJson("/compare/engines", { specs });
  const cases = payload.cases.map((c) => ({
    label: c.label,
    success: c.success,
    error: c.error,
    result: c.success
      ? {
          thrust_kN: c.thrust_kN,
          TSFC_kg_per_kN_hr: c.TSFC_kg_per_kN_hr,
          fuel_air_ratio: c.fuel_air_ratio,
          nozzle_choked: c.nozzle_choked,
          thermal_efficiency_estimate: c.thermal_efficiency_estimate,
          propulsive_efficiency_estimate: c.propulsive_efficiency_estimate,
          overall_efficiency_estimate: c.overall_efficiency_estimate,
          engine_type: c.engine_type,
          station_table: {},  // not returned by /compare/engines
        }
      : null,
  }));
  renderCompareCards(cases);
  drawCompareChart(cases.filter((c) => c.success));
  $("#compareWarnings").textContent = payload.warnings?.join("  ·  ") || "";
}

async function runAdvancedSweep() {
  const config = advancedEngineConfigs[selectedEngine];
  if (!config) return;
  const rawValues = $("#advancedSweepValues").value
    .split(",").map((v) => Number(v.trim())).filter((v) => !Number.isNaN(v));
  const payload = await postJson(config.sweepRoute, {
    base_input: readAdvancedInput(),
    sweep_parameter: $("#advancedSweepParameter").value,
    values: rawValues,
  });
  drawAdvancedSweepChart(payload);
  const s = payload.summary;
  $("#advancedSweepSummary").textContent =
    `${s.successful_cases} succeeded · ${s.failed_cases} failed · ` +
    `peak thrust ${uval("thrust", s.max_thrust_N / 1000, 2)} · ` +
    `min TSFC ${uval("tsfc", s.min_TSFC_kg_per_kN_hr, 2)}`;
}

let lastAdvancedSweep = null;
function drawAdvancedSweepChart(payload) {
  lastAdvancedSweep = payload;
  sweepPlot($("#advancedSweepCanvas"), payload, payload.sweep_parameter);
}

/* ------------------------------------------------------------ *
 *  26. PDF REPORT                                                *
 * ------------------------------------------------------------ */

async function downloadPdfReport() {
  const route = selectedEngine === "turbojet" ? "/reports/turbojet/pdf" : `/reports/${selectedEngine}/pdf`;
  const body = selectedEngine === "turbojet" ? readFormInput() : readAdvancedInput();
  $("#reportStatus").textContent = `Building ${engineLabels[selectedEngine].toLowerCase()} PDF…`;
  const response = await fetch(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(formatRequestError(payload.detail, "Could not generate PDF report"));
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `propulsionlab-${selectedEngine}-report.pdf`;
  link.style.display = "none";
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("#reportStatus").textContent = `${engineLabels[selectedEngine]} PDF generated.`;
}

/* Export the current console state as a standalone, runnable Python API-client
 * script (stdlib only). The script POSTs the same inputs to the same endpoint
 * the UI uses, so it reproduces the current numbers. */
async function exportPythonScript() {
  const isTurbojet = selectedEngine === "turbojet";
  const inputs = isTurbojet ? readFormInput() : readAdvancedInput();
  const engineType = isTurbojet ? inputs.engine_variant : selectedEngine;
  $("#reportStatus").textContent = "Generating Python script…";
  const response = await fetch("/export/python", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ engine_type: engineType, inputs }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(formatRequestError(payload.detail, "Could not generate Python script"));
  }
  const text = await response.text();
  const blob = new Blob([text], { type: "text/x-python" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `propulsionlab_${engineType}.py`;
  link.style.display = "none";
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("#reportStatus").textContent = `Python script for ${engineLabels[selectedEngine].toLowerCase()} downloaded.`;
}

/* ------------------------------------------------------------ *
 *  27. EVENT LISTENERS                                           *
 * ------------------------------------------------------------ */

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await runSimulation(); }
  catch (error) { updateWarnings([error.message]); }
});

advancedEngineForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await runAdvancedSimulation(); }
  catch (error) { updateAdvancedWarnings([error.message]); }
});

document.querySelectorAll(".engine-card").forEach((button) => {
  button.addEventListener("click", async () => {
    selectEngine(button.dataset.engine);
    try {
      if (selectedEngine === "turbojet") {
        await runSimulation();
        await runSweep();
      } else {
        await runAdvancedSimulation();
      }
    } catch (error) {
      if (selectedEngine === "turbojet") updateWarnings([error.message]);
      else updateAdvancedWarnings([error.message]);
    }
  });
});

$("#resetButton").addEventListener("click", async () => {
  populateForm(currentPresetInput);
  await runSimulation();
});
$("#advancedResetButton").addEventListener("click", async () => {
  renderAdvancedInputs();
  await runAdvancedSimulation();
});

presetSelect.addEventListener("change", async () => {
  applyPreset(presetSelect.value);
  await runSimulation();
  await runSweep();
});

const advancedPresetEl = document.getElementById("advancedPresetSelect");
if (advancedPresetEl) advancedPresetEl.addEventListener("change", async () => {
  applyAdvancedPreset(advancedPresetEl.value);
  await runAdvancedSimulation();
});

const ltoButtonEl = document.getElementById("ltoButton");
if (ltoButtonEl) ltoButtonEl.addEventListener("click", () => { estimateLtoNox(); });

const optRunEl = document.getElementById("optRun");
if (optRunEl) optRunEl.addEventListener("click", () => { runOptimization(); });

/* ---------------- Sensitivity (tornado chart) ----------------
 * Perturb each Cycle-tab input by ±delta, post to /analyze/turbojet/sensitivity,
 * and draw a tornado: longest bars = inputs the output cares about most. The
 * metric delta is shown in the active unit system. */
const SENS_METRIC_UNIT = {
  thrust_kN: { kind: "thrust" },
  TSFC_kg_per_kN_hr: { kind: "tsfc" },
  specific_thrust_N_per_kg_s: { kind: "specthrust" },
  overall_efficiency_estimate: { kind: null, scale: 100, unit: "pp" },
};
let lastSensitivity = null;

function sensConvertDelta(metricKey, delta) {
  if (delta == null) return null;
  const m = SENS_METRIC_UNIT[metricKey];
  if (!m) return delta;
  return m.kind ? unitConvert(m.kind, delta) : delta * (m.scale || 1);
}
function sensDeltaUnit(metricKey) {
  const m = SENS_METRIC_UNIT[metricKey];
  if (!m) return "";
  return m.kind ? unitLabel(m.kind) : (m.unit || "");
}
function sensFmtBaseline(metricKey, value) {
  const m = SENS_METRIC_UNIT[metricKey];
  if (m && m.kind) return uval(m.kind, value, 2);
  if (m) return `${numberFormat(value * (m.scale || 1), 1)} ${m.unit || ""}`;
  return numberFormat(value, 2);
}

async function runSensitivity() {
  const status = document.getElementById("sensStatus");
  const button = document.getElementById("sensRun");
  const metric = document.getElementById("sensMetric")?.value || "thrust_kN";
  const pct = Number(document.getElementById("sensDelta")?.value) || 10;
  const isFan = selectedEngine === "turbofan";
  if (selectedEngine !== "turbojet" && !isFan) {
    if (status) status.textContent =
      "Sensitivity runs on the turbojet or turbofan. Select one on the Cycle tab.";
    return;
  }
  if (button) { button.disabled = true; button.textContent = "Running…"; }
  if (status) status.textContent = "Perturbing each input…";
  try {
    const out = await postJson(isFan ? "/analyze/turbofan/sensitivity" : "/analyze/turbojet/sensitivity", {
      design: isFan ? readAdvancedInput() : readFormInput(),
      metric,
      delta_fraction: Math.min(Math.max(pct / 100, 0.01), 0.5),
    });
    lastSensitivity = out;
    drawTornado(out);
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set("sensBaseline", sensFmtBaseline(out.metric, out.base_metric));
    set("sensTop", out.rows.length ? out.rows[0].label : "—");
    if (status) status.textContent =
      `${out.metric_label} ranked across ${out.rows.length} inputs at ±${Math.round(out.delta_fraction * 100)}%.`;
  } catch (err) {
    if (status) status.textContent = `Sensitivity failed: ${err.message}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = "Run sensitivity"; }
  }
}

function drawTornado(out) {
  const canvas = document.getElementById("sensitivityCanvas");
  if (!canvas) return;
  const { context: ctx, width: W, height: H } = canvasScale(canvas);
  ctx.clearRect(0, 0, W, H);
  const metric = out.metric;
  const conv = (d) => sensConvertDelta(metric, d);
  const rows = (out.rows || []).filter((r) => r.delta_low != null || r.delta_high != null);
  if (!rows.length) {
    ctx.fillStyle = "#8b9099"; ctx.font = "12px -apple-system, system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.fillText("No sensitivity to show.", W / 2, H / 2);
    return;
  }
  let maxAbs = 0;
  for (const r of rows) for (const d of [conv(r.delta_low), conv(r.delta_high)]) {
    if (d != null) maxAbs = Math.max(maxAbs, Math.abs(d));
  }
  if (maxAbs <= 0) maxAbs = 1;

  const padL = 118, padR = 58, padT = 16, padB = 38;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const cx = padL + plotW / 2;
  const X = (d) => cx + (d / maxAbs) * (plotW / 2);
  const rowH = plotH / rows.length;
  const barH = Math.min(16, rowH * 0.46);

  // baseline axis
  ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke();

  ctx.font = "11px -apple-system, system-ui, sans-serif";
  rows.forEach((r, i) => {
    const yc = padT + rowH * (i + 0.5);
    ctx.fillStyle = "#c8ccd2"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    ctx.fillText(r.label, padL - 10, yc);
    const drawBar = (delta, color) => {
      const d = conv(delta); if (d == null) return;
      const x = X(d), x0 = Math.min(cx, x), w = Math.max(1, Math.abs(x - cx));
      ctx.fillStyle = color;
      ctx.fillRect(x0, yc - barH / 2, w, barH);
    };
    drawBar(r.delta_high, "rgba(140, 184, 232,0.85)"); // input raised → blue
    drawBar(r.delta_low, "rgba(240,136,62,0.85)");   // input lowered → amber
  });

  // x ticks + axis title
  ctx.fillStyle = "#8b9099"; ctx.textAlign = "center"; ctx.textBaseline = "top";
  ctx.font = "10px ui-monospace, monospace";
  for (const frac of [-1, -0.5, 0, 0.5, 1]) {
    const d = frac * maxAbs;
    ctx.fillText(`${d > 0 ? "+" : ""}${numberFormat(d, 1)}`, X(d), padT + plotH + 6);
  }
  ctx.font = "11px -apple-system, system-ui, sans-serif";
  ctx.fillText(`Δ ${out.metric_label} (${sensDeltaUnit(metric)})`, cx, H - 13);
}

function initSensitivity() {
  if (!lastSensitivity) runSensitivity().catch(() => {});
  else drawTornado(lastSensitivity);
}

const sensRunEl = document.getElementById("sensRun");
if (sensRunEl) sensRunEl.addEventListener("click", () => { runSensitivity(); });
const sensMetricEl = document.getElementById("sensMetric");
if (sensMetricEl) sensMetricEl.addEventListener("change", () => { runSensitivity(); });

/* ---------------- Transient spool dynamics ----------------
 * Slam the throttle and integrate the rotor equation of motion; the spool (and
 * thrust) lag the fuel. Plots spool speed % and thrust against time, with the
 * commanded-spool step shown dashed so the lag is visible. */
let lastTransient = null;

async function runTransient() {
  const status = document.getElementById("trStatus");
  const button = document.getElementById("trRun");
  const num = (id, d) => { const v = Number(document.getElementById(id)?.value); return Number.isFinite(v) ? v : d; };
  const isFan = selectedEngine === "turbofan";
  if (selectedEngine !== "turbojet" && !isFan) {
    if (status) status.textContent =
      "Transient runs on the turbojet or turbofan. Select one on the Cycle tab.";
    return;
  }
  if (button) { button.disabled = true; button.textContent = "Running…"; }
  if (status) status.textContent = "Calibrating the operating line and integrating the spool…";
  try {
    const idle = Math.min(Math.max(num("trIdle", 70) / 100, 0.4), 0.95);
    const command = Math.min(Math.max(num("trCommand", 100) / 100, 0.4), 1.0);
    const total = Math.min(Math.max(num("trTime", 8), 2), 30);
    const inertia = Math.min(Math.max(num("trInertia", 20), 1), 200);
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    let out;
    if (isFan) {
      // The inertia control sets the heavy fan (LP) spool; the light core (HP)
      // spool is taken as a tenth of it, a typical core/fan inertia ratio.
      out = await postJson("/simulate/turbofan/transient", {
        design: readAdvancedInput(),
        lp_inertia_kg_m2: inertia,
        hp_inertia_kg_m2: Math.max(1, inertia / 10),
        idle_throttle_fraction: idle, command_throttle_fraction: command,
        slam_time_s: Math.min(1.0, total * 0.1), total_time_s: total,
        dt_s: total > 16 ? 0.06 : 0.04,
      });
      out._twoSpool = true;
      lastTransient = out;
      drawTransient(out);
      const s = out.samples;
      const st = (v, d) => (v == null ? "—" : numberFormat(v, d));
      set("trTau", `HP ${numberFormat(out.tau0_hp_s, 2)} / LP ${numberFormat(out.tau0_lp_s, 2)} s`);
      set("trSettle", `HP ${st(out.settling_time_hp_s, 1)} / LP ${st(out.settling_time_lp_s, 1)} s`);
      set("trIdleThrust", uval("thrust", s[0].thrust_kN, 2));
      set("trFinalThrust", uval("thrust", s[s.length - 1].thrust_kN, 2));
      if (status) status.textContent =
        `Slam ${Math.round(idle * 100)}% → ${Math.round(command * 100)}% Tt₄. Core τ₀ ${numberFormat(out.tau0_hp_s, 2)} s, fan τ₀ ${numberFormat(out.tau0_lp_s, 2)} s.`;
      return;
    }
    out = await postJson("/simulate/turbojet/transient", {
      design: readFormInput(),
      polar_moment_of_inertia_kg_m2: inertia,
      idle_throttle_fraction: idle,
      command_throttle_fraction: command,
      slam_time_s: Math.min(1.0, total * 0.1),
      total_time_s: total,
      dt_s: total > 16 ? 0.06 : 0.04,
    });
    lastTransient = out;
    drawTransient(out);
    const s = out.samples;
    set("trTau", `${numberFormat(out.tau0_s, 2)} s`);
    set("trSettle", out.settling_time_s == null ? "—" : `${numberFormat(out.settling_time_s, 2)} s`);
    set("trIdleThrust", uval("thrust", s[0].thrust_kN, 2));
    set("trFinalThrust", uval("thrust", s[s.length - 1].thrust_kN, 2));
    if (status) status.textContent =
      `Slam ${Math.round(idle * 100)}% → ${Math.round(command * 100)}% Tt₄. Spool τ₀ = ${numberFormat(out.tau0_s, 2)} s.`;
  } catch (err) {
    if (status) status.textContent = `Transient failed: ${err.message}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = "Run transient"; }
  }
}

function drawTransient(out) {
  const p = out.samples || [];
  const two = !!out._twoSpool;
  const line = (name, color, get, more) => ({ name, color, pts: p.map((q) => [q.t_s, get(q)]), ...more });
  window.DASPlot.draw(document.getElementById("transientCanvas"), {
    title: "Spool transient", x: { label: "Time", unit: "s" }, y: [{ label: "Spool speed", unit: "% of design" }, { label: "Thrust", unit: unitLabel("thrust"), zero: true }],
    series: [
      ...(two ? [line("Commanded fan speed", "#9aa3b0", (q) => q.spool_lp_target * 100, { dash: "5 4" }), line("Core speed", "#69bcb0", (q) => q.spool_hp * 100), line("Fan speed", palette.accent, (q) => q.spool_lp * 100)]
        : [line("Commanded speed", "#9aa3b0", (q) => q.spool_target * 100, { dash: "5 4" }), line("Spool speed", palette.accent, (q) => q.spool_fraction * 100)]),
      line("Thrust", palette.thrust, (q) => unitConvert("thrust", q.thrust_kN), { axis: 1 }),
    ],
  });
}

function initTransient() {
  if (!lastTransient) runTransient().catch(() => {});
  else drawTransient(lastTransient);
}

const trRunEl = document.getElementById("trRun");
if (trRunEl) trRunEl.addEventListener("click", () => { runTransient(); });

/* ---------------- Variable geometry (VAN + afterburner stability) ----------------
 * Schedules the variable-area nozzle (how far it opens for reheat) and checks
 * the afterburner flame-stability loop, with the lean-blowout limit vs altitude. */
let lastVarGeo = null;

async function runVariableGeometry() {
  const status = document.getElementById("vgStatus");
  const button = document.getElementById("vgRun");
  const abTemp = Number(document.getElementById("vgAbTemp")?.value) || 1900;
  if (button) { button.disabled = true; button.textContent = "Analysing…"; }
  if (status) status.textContent = "Scheduling the nozzle and checking flame stability…";
  try {
    const out = await postJson("/simulate/turbojet/variable-geometry", {
      design: readFormInput(),
      afterburner_exit_temperature_K: Math.min(Math.max(abTemp, 1400), 2300),
    });
    lastVarGeo = out;
    drawVgEnvelope(out);
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const v = out.van, s = out.stability;
    const area = (m2) => `${numberFormat(unitConvert("area", m2), 3)} ${unitLabel("area")}`;
    set("vgOpen", `${numberFormat(v.percent_open, 0)} %`);
    set("vgAug", `×${numberFormat(out.thrust_augmentation, 2)}`);
    set("vgDryA", area(v.dry_throat_area_m2));
    set("vgWetA", area(v.reheat_throat_area_m2));
    set("vgPhi", numberFormat(s.phi, 2));
    const label = {
      stable: "Stable", lean_blowout: "Lean blowout", rich_blowout: "Rich blowout",
      pressure_blowout: "Pressure blowout", velocity_blowout: "Velocity blowout",
    }[s.status] || s.status;
    set("vgStable", label);
    const stEl = document.getElementById("vgStable");
    if (stEl) stEl.style.color = s.stable ? "#37d39a" : "#f0883e";
    if (status) status.textContent =
      `Nozzle opens ${numberFormat(v.percent_open, 0)}% for reheat; flame ${s.stable ? "stable" : "unstable"} at the design condition.`;
  } catch (err) {
    if (status) status.textContent = `Analysis failed: ${err.message}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = "Analyse reheat"; }
  }
}

function drawVgEnvelope(out) {
  const env = out.envelope || [];
  if (env.length < 2) return;
  const km = (e) => e.altitude_m / 1000;
  const lean = env.map((e) => [km(e), e.phi_lean_limit]);
  const flat = (v) => env.map((e) => [km(e), v]);
  window.DASPlot.draw(document.getElementById("vgEnvelopeCanvas"), {
    title: "Flame stability with altitude", x: { label: "Altitude", unit: "km" }, y: [{ label: "Equivalence ratio", zero: true }],
    bands: [{ lo: lean, hi: flat(out.stability.phi_rich_limit), color: "#69bcb0" }],
    series: [
      { name: "Operating point", color: palette.accent, pts: flat(out.stability.phi) },
      { name: "Lean limit", color: palette.thrust, dash: "5 4", pts: lean },
      { name: "Rich limit", color: "#9aa3b0", dash: "5 4", pts: flat(out.stability.phi_rich_limit) },
    ],
  });
}

function initVariableGeometry() {
  if (!lastVarGeo) runVariableGeometry().catch(() => {});
  else drawVgEnvelope(lastVarGeo);
}

const vgRunEl = document.getElementById("vgRun");
if (vgRunEl) vgRunEl.addEventListener("click", () => { runVariableGeometry(); });

$("#saveProfileButton").addEventListener("click", () => { saveCurrentProfile(); });
$("#loadProfileButton").addEventListener("click", async () => {
  if (loadCustomProfile()) { await runSimulation(); await runSweep(); }
});
$("#deleteProfileButton").addEventListener("click", () => { deleteCustomProfile(); });

$("#runSweepButton").addEventListener("click", async () => {
  try { await runSweep(); }
  catch (error) { $("#sweepSummary").textContent = error.message; }
});

$("#downloadReportButton").addEventListener("click", async () => {
  try { await downloadPdfReport(); }
  catch (error) {
    $("#reportStatus").textContent = error.message;
    if (selectedEngine === "turbojet") updateWarnings([error.message]);
    else updateAdvancedWarnings([error.message]);
  }
});

$("#exportPythonButton")?.addEventListener("click", async () => {
  try { await exportPythonScript(); }
  catch (error) { $("#reportStatus").textContent = error.message; }
});

$("#exportStationCsvButton").addEventListener("click", () => {
  if (lastResult?.station_table) exportStationCsv(lastResult.station_table, "propulsionlab-stations.csv");
});
$("#exportAdvancedStationCsvButton").addEventListener("click", () => {
  if (lastResult?.station_table) {
    exportStationCsv(lastResult.station_table, `propulsionlab-${selectedEngine}-stations.csv`);
  }
});
$("#shareLinkButton")?.addEventListener("click", (e) => copyShareLink(e.currentTarget));
$("#shareAdvancedLinkButton")?.addEventListener("click", (e) => copyShareLink(e.currentTarget));

$("#runAdvancedSweepButton")?.addEventListener("click", async () => {
  try { await runAdvancedSweep(); }
  catch (err) {
    $("#advancedSweepSummary").textContent = `Error: ${err.message}`;
  }
});

$("#runCompareButton").addEventListener("click", async () => {
  try { await runCompare(); }
  catch (error) { $("#compareCards").textContent = error.message; }
});

engineViewerCanvas.addEventListener("mousemove", (event) => {
  const rect = engineViewerCanvas.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const hit = engineViewerHitRegions.find(
    (r) => px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1,
  );
  engineViewerCanvas.style.cursor = hit?.station ? "pointer" : "default";
  if (hit?.station && Number(hit.station) !== Number(activeStation)) {
    setActiveStation(hit.station);
  }
});

form.addEventListener("input", (event) => {
  const field = event.target;
  if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
    field.classList.toggle("input-invalid", !field.validity.valid);
  }
});

document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => {
    const tab = button.dataset.tab;
    document.querySelectorAll(".tab-button").forEach((item) => {
      item.classList.toggle("active", item.dataset.tab === tab);
    });
    document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.tabPanel === tab);
    });
    if (tab === "graphs") updateGraphCanvases();
    else if (tab === "compare") drawCompareChart(lastCompare);
    else if (tab === "offdesign") initOffDesign();
    else if (tab === "mission") initMission();
    else if (tab === "compressormap") initCompressorMap();
    else if (tab === "sensitivity") initSensitivity();
    else if (tab === "transient") initTransient();
    else if (tab === "vargeo") initVariableGeometry();
  });
});

/* Scroll-reveal: each main .section fades + rises into view the first time it
 * enters the viewport. IntersectionObserver-driven, GPU-composited, one-shot
 * (unobserved after first reveal). Content is only hidden once JS confirms it
 * can reveal it, so no-JS users see everything. Reduced-motion shows all
 * sections immediately. */
function initScrollReveal() {
  const sections = Array.from(document.querySelectorAll(".app-shell .section"));
  if (!sections.length) return;
  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    sections.forEach((s) => s.classList.add("reveal", "in-view"));
    return;
  }
  sections.forEach((s) => s.classList.add("reveal"));
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
  );
  sections.forEach((s) => observer.observe(s));
}
initScrollReveal();

/* Activate a console tab by name, keeps the tab-button + tab-panel pair in sync. */
function activateConsoleTab(tabName) {
  document.querySelectorAll(".tab-button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.dataset.tabPanel === tabName);
  });
  window.dispatchEvent(new CustomEvent("das:tab", { detail: tabName }));
}

document.getElementById("heroLaunchButton")?.addEventListener("click", () => {
  activateConsoleTab("dashboard");
  document.querySelector(".console-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("heroSweepButton")?.addEventListener("click", async () => {
  // Make sure we are on the dashboard tab + turbojet so the sweep panel is visible.
  activateConsoleTab("dashboard");
  if (selectedEngine !== "turbojet") selectEngine("turbojet");
  const target = document.querySelector(".sweep-panel");
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    // Briefly highlight to draw the eye.
    target.classList.add("flash-attention");
    setTimeout(() => target.classList.remove("flash-attention"), 1400);
  }
  // Trigger the sweep so the visualisation actually populates.
  try {
    await runSweep();
  } catch (err) {
    const summary = document.getElementById("sweepSummary");
    if (summary) summary.textContent = `Sweep failed: ${err.message}`;
  }
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  if (resizeTimer) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    drawEngineCrossSection();
  }, 220);
});

/* ------------------------------------------------------------ *
 *  28. BOOT (no overlay, direct fade-in via CSS)                *
 * ------------------------------------------------------------ */

async function boot() {
  initUnitToggle();
  try {
    const response = await fetch("/api");
    if (!response.ok) throw new Error("API unavailable");
    setStatus("Online", "ok");
    await loadPresets();
    refreshCustomProfiles();
    // If the URL carries a shared scenario, restore it; otherwise boot the
    // default turbojet cycle + sweep.
    const shared = readSharedStateFromUrl();
    if (shared && (await applySharedState(shared))) {
      if (selectedEngine === "turbojet") await runSweep();
    } else {
      selectEngine("turbojet");
      await runSimulation();
      await runSweep();
    }
  } catch (error) {
    setStatus("Offline", "bad");
    updateWarnings([error.message]);
    // Still draw the static viewer with no result so the page isn't empty.
    drawEngineCrossSection();
  }
}

/* Remove the boot screen from the DOM once its CSS fade-out completes so it
 * can never intercept pointer events. Reduced-motion collapses the animation,
 * so pull it almost immediately in that case. */
(function removeBootScreen() {
  const boot = document.getElementById("bootScreen");
  if (!boot) return;
  const delay = prefersReducedMotion ? 60 : 1550;
  setTimeout(() => boot.remove(), delay);
})();

boot();

/* ------------------------------------------------------------ *
 *  29. OFF-DESIGN MATCHING PANEL (Day 13)                        *
 * ------------------------------------------------------------ *
 * Fetches a matched operating LINE once (a throttle sweep at a fixed flight
 * condition) from /simulate/{engine}/off-design, then lets a throttle slider
 * scrub thrust / TSFC / pressure-ratio along it by LOCAL linear interpolation,  * no network call per drag, so it updates far faster than 30 Hz. */

const offDesign = {
  engine: "turbojet",
  throttles: [], thrust: [], tsfc: [], pr: [], converged: [], iterations: [], residual: [],
  min: 0, max: 1, ready: false,
};

/* Representative design point per engine; designTt4 is the top of the throttle
 * sweep (the calibration point), minTt4 the bottom. */
function offDesignSpec(engine, altitude_m, mach) {
  if (engine === "turbofan") {
    return {
      design: {
        altitude_m, mach, total_mass_flow_air_kg_s: 350,
        bypass_ratio: 6, fan_pressure_ratio: 1.6,
        core_compressor_pressure_ratio: 22, turbine_inlet_temperature_K: 1600,
      },
      designTt4: 1600, minTt4: 1300,
    };
  }
  return {
    design: {
      altitude_m, mach, mass_flow_air_kg_s: 60,
      compressor_pressure_ratio: 16, turbine_inlet_temperature_K: 1500,
    },
    designTt4: 1500, minTt4: 1150,
  };
}

async function computeOffDesignEnvelope() {
  const engine = $("#odEngine").value;
  const altitude_m = Number($("#odAltitude").value);
  const mach = Number($("#odMach").value);
  const spec = offDesignSpec(engine, altitude_m, mach);

  const N = 41;
  const throttles = [];
  for (let i = 0; i < N; i += 1) {
    throttles.push(spec.minTt4 + ((spec.designTt4 - spec.minTt4) * i) / (N - 1));
  }

  $("#odStatus").textContent = "Computing matched operating line…";
  let payload;
  try {
    payload = await postJson(`/simulate/${engine}/off-design`, {
      design: spec.design,
      grid: { throttles_K: throttles },
    });
  } catch (err) {
    $("#odStatus").textContent = `Could not compute envelope: ${err.message}`;
    return;
  }

  const ok = payload.points.filter((p) => p.success);
  if (!ok.length) {
    offDesign.ready = false;
    $("#odThrottle").disabled = true;
    $("#odStatus").textContent = "No matched points at this condition, try a lower altitude or Mach.";
    return;
  }

  offDesign.engine = engine;
  offDesign.throttles = ok.map((p) => p.turbine_inlet_temperature_K);
  offDesign.thrust = ok.map((p) => p.thrust_kN);
  offDesign.tsfc = ok.map((p) => p.TSFC_kg_per_kN_hr);
  offDesign.pr = ok.map((p) =>
    engine === "turbofan" ? p.overall_pressure_ratio : p.compressor_pressure_ratio,
  );
  offDesign.converged = ok.map((p) => p.converged);
  offDesign.iterations = ok.map((p) => p.iterations);
  offDesign.residual = ok.map((p) => p.work_residual_relative);
  offDesign.min = offDesign.throttles[0];
  offDesign.max = offDesign.throttles[offDesign.throttles.length - 1];
  offDesign.ready = true;

  $("#odPrLabel").textContent = engine === "turbofan" ? "Overall PR" : "Compressor PR";
  const slider = $("#odThrottle");
  slider.disabled = false;
  slider.value = 100; // start at the design throttle

  const s = payload.summary;
  $("#odStatus").textContent =
    `${s.successful} matched · ${s.failed} dropped · ` +
    `peak ${uval("thrust", s.max_thrust_kN, 1)} · ` +
    `min TSFC ${uval("tsfc", s.min_TSFC_kg_per_kN_hr, 1)}`;

  updateOffDesignFromSlider();
}

/* Linear interpolation of the operating-line arrays at throttle t. */
function interpOffDesign(t) {
  const xs = offDesign.throttles;
  let i = 0;
  while (i < xs.length - 1 && xs[i + 1] < t) i += 1;
  const j = Math.min(i + 1, xs.length - 1);
  const f = xs[j] > xs[i] ? (t - xs[i]) / (xs[j] - xs[i]) : 0;
  const lerp = (a) => a[i] + (a[j] - a[i]) * f;
  const k = f < 0.5 ? i : j;
  return {
    thrust: lerp(offDesign.thrust),
    tsfc: lerp(offDesign.tsfc),
    pr: lerp(offDesign.pr),
    converged: offDesign.converged[k],
    iterations: offDesign.iterations[k],
    residual: offDesign.residual[k],
  };
}

function updateOffDesignFromSlider() {
  if (!offDesign.ready) return;
  const pct = Number($("#odThrottle").value) / 100;
  const t = offDesign.min + (offDesign.max - offDesign.min) * pct;
  const v = interpOffDesign(t);
  $("#odThrottleValue").textContent = uval("temp", t, 0);
  $("#odThrust").textContent = uval("thrust", v.thrust, 2);
  $("#odTsfc").textContent = uval("tsfc", v.tsfc, 2);
  $("#odPr").textContent = numberFormat(v.pr, 2);
  $("#odConverged").textContent = v.converged ? "Yes" : "No";
  const odDiag = $("#odDiag");
  if (odDiag) {
    const its = Number.isFinite(v.iterations) ? `${v.iterations} it` : "—";
    const res = Number.isFinite(v.residual) ? v.residual.toExponential(1) : "—";
    odDiag.textContent = `${its} · res ${res}`;
  }
  drawOffDesignChart(t);
}

function drawOffDesignChart(markerT) {
  if (!offDesign.ready) return;
  const v = markerT != null ? interpOffDesign(markerT) : null;
  window.DASPlot.draw($("#offDesignCanvas"), {
    title: "Thrust and TSFC with throttle", x: { label: "Turbine inlet temperature", unit: "K" }, y: [{ label: "Thrust", unit: "kN" }, { label: "TSFC", unit: "kg/(kN h)" }],
    series: [
      { name: "Thrust", color: palette.thrust, pts: offDesign.throttles.map((x, i) => [x, offDesign.thrust[i]]) },
      { name: "TSFC", axis: 1, dash: "6 4", color: palette.tsfc, pts: offDesign.throttles.map((x, i) => [x, offDesign.tsfc[i]]) },
    ],
    marks: markerT != null ? [{ x: markerT, label: "Throttle" }] : [],
    points: v ? [{ x: markerT, y: v.thrust, color: palette.thrust, fill: true }, { x: markerT, y: v.tsfc, axis: 1, color: palette.tsfc, fill: true }] : [],
  });
}

let offDesignWired = false;
function initOffDesign() {
  if (!offDesignWired) {
    offDesignWired = true;
    $("#odCompute")?.addEventListener("click", () => {
      computeOffDesignEnvelope().catch(() => {});
    });
    $("#odThrottle")?.addEventListener("input", updateOffDesignFromSlider);
    $("#odEngine")?.addEventListener("change", () => {
      offDesign.ready = false;
      const slider = $("#odThrottle");
      if (slider) slider.disabled = true;
      // Default Mach hint: ramless turbojet vs cruise turbofan.
      $("#odStatus").textContent = "Press “Compute envelope” to match the operating line.";
    });
  }
  if (!offDesign.ready) computeOffDesignEnvelope().catch(() => {});
  else updateOffDesignFromSlider();
}

/* ------------------------------------------------------------ *
 *  30. MISSION PROFILE PANEL (Day 17)                           *
 * ------------------------------------------------------------ *
 * An editable waypoint table feeding POST /mission/{engine}. Editing any cell,
 * or adding/removing a leg, re-flies the mission (debounced) and updates the
 * totals + the fuel/altitude-vs-time chart. */

const mission = {
  segments: [
    { name: "climb",   altitude_m: 6000,  mach: 0.55, throttle_K: 1400, duration_s: 600 },
    { name: "cruise",  altitude_m: 10000, mach: 0.80, throttle_K: 1330, duration_s: 3600 },
    { name: "descent", altitude_m: 3000,  mach: 0.50, throttle_K: 1150, duration_s: 900 },
  ],
  lastResult: null,
};
let missionWired = false;
let missionFlyTimer = null;

const MISSION_COLUMNS = [
  ["name", "text"],
  ["altitude_m", "number"],
  ["mach", "number"],
  ["throttle_K", "number"],
  ["duration_s", "number"],
];

function renderMissionTable() {
  const body = $("#mnTableBody");
  if (!body) return;
  body.replaceChildren();
  mission.segments.forEach((seg, idx) => {
    const tr = document.createElement("tr");
    for (const [key, type] of MISSION_COLUMNS) {
      const td = document.createElement("td");
      const input = document.createElement("input");
      input.type = type;
      if (type === "number") input.step = "any";
      input.value = seg[key];
      input.className = "mn-cell";
      input.addEventListener("input", () => {
        seg[key] = type === "number" ? Number(input.value) : input.value;
        scheduleMissionFly();
      });
      td.append(input);
      tr.append(td);
    }
    // Fuel cell (read-only, filled from the last result).
    const fuelTd = document.createElement("td");
    fuelTd.className = "mn-fuel-cell";
    const row = mission.lastResult?.segments?.[idx];
    fuelTd.textContent = row && row.success ? numberFormat(row.fuel_burned_kg, 1)
      : (row && !row.success ? ", " : "");
    tr.append(fuelTd);
    // Remove button.
    const rmTd = document.createElement("td");
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "mn-remove";
    rm.textContent = "✕";
    rm.title = "Remove leg";
    rm.disabled = mission.segments.length <= 1;
    rm.addEventListener("click", () => {
      mission.segments.splice(idx, 1);
      renderMissionTable();
      scheduleMissionFly();
    });
    rmTd.append(rm);
    tr.append(rmTd);
    body.append(tr);
  });
}

function addMissionSegment() {
  const last = mission.segments[mission.segments.length - 1] || {
    altitude_m: 10000, mach: 0.8, throttle_K: 1300, duration_s: 600,
  };
  mission.segments.push({
    name: `leg ${mission.segments.length + 1}`,
    altitude_m: last.altitude_m, mach: last.mach,
    throttle_K: last.throttle_K, duration_s: last.duration_s,
  });
  renderMissionTable();
  scheduleMissionFly();
}

function scheduleMissionFly() {
  if (missionFlyTimer) window.clearTimeout(missionFlyTimer);
  missionFlyTimer = window.setTimeout(() => flyMission().catch(() => {}), 400);
}

async function flyMission() {
  const engine = $("#mnEngine").value;
  $("#mnStatus").textContent = "Flying mission…";
  let result;
  try {
    result = await postJson(`/mission/${engine}`, {
      profile: { name: "Mission", segments: mission.segments },
    });
  } catch (err) {
    $("#mnStatus").textContent = `Could not fly mission: ${err.message}`;
    return;
  }
  mission.lastResult = result;
  $("#mnTotalFuel").textContent = `${numberFormat(result.total_fuel_kg, 1)} kg`;
  const mins = result.total_time_s / 60;
  $("#mnTotalTime").textContent = `${numberFormat(mins, 1)} min`;
  $("#mnMatched").textContent = `${result.successful_segments} / ${result.segments.length}`;
  $("#mnStatus").textContent = result.failed_segments
    ? `${result.failed_segments} leg(s) could not be matched, see the dashes in the table.`
    : "Mission matched at every leg.";
  renderMissionTable(); // refresh the fuel column
  drawMissionChart(result);
}

function drawMissionChart(result) {
  const alt = [];
  const fuel = [[0, 0]];
  const marks = [];
  let t = 0;
  for (const s of result.segments) {
    alt.push([t / 60, s.altitude_m]);
    t += s.duration_s;
    alt.push([t / 60, s.altitude_m]);
    marks.push({ x: t / 60 });
    fuel.push([t / 60, s.success && s.cumulative_fuel_kg != null ? s.cumulative_fuel_kg : null]);
  }
  window.DASPlot.draw($("#missionCanvas"), {
    title: "Fuel burned over the mission", x: { label: "Time", unit: "min" }, marks: marks.slice(0, -1),
    y: [{ label: "Fuel burned", unit: "kg", zero: true }, { label: "Altitude", unit: "m", zero: true }],
    series: [{ name: "Fuel burned", color: palette.thrust, dots: true, pts: fuel }, { name: "Altitude", axis: 1, color: palette.pressure, dash: "6 4", pts: alt }],
  });
}

function initMission() {
  if (!missionWired) {
    missionWired = true;
    renderMissionTable();
    $("#mnAddSegment")?.addEventListener("click", addMissionSegment);
    $("#mnFly")?.addEventListener("click", () => flyMission().catch(() => {}));
    $("#mnEngine")?.addEventListener("change", () => flyMission().catch(() => {}));
  }
  if (!mission.lastResult) flyMission().catch(() => {});
  else drawMissionChart(mission.lastResult);
}

/* ------------------------------------------------------------ *
 *  31. COMPRESSOR MAP PANEL (Day 35 + 38)                       *
 * ------------------------------------------------------------ *
 * Plots pressure ratio vs corrected mass flow with constant
 * corrected-speed lines, surge/choke boundaries and a peak-
 * efficiency ridge, then overlays the matched OFF-DESIGN RUNNING
 * LINE and an operating-point marker. The map and the running
 * line both come from POST /simulate/turbojet/map-match, which
 * calibrates the current cycle deck, sizes a synthetic map to it,
 * and converges the operating point on the map at each throttle.
 * The throttle slider scrubs the marker along the matched line.
 * The map is synthetic (clearly labelled); a measured dataset
 * would load into the identical viewer. */

const compressorMap = { engine: "turbojet", data: null, fanData: null, line: [], designIndex: 0, markerIndex: 0 };
let compressorMapWired = false;

/* Call the map-matching endpoint with the current deck as the design basis.
 * Turbojet rides a single compressor map; turbofan rides a fan map and a core
 * compressor (HPC) map at once. Returns true on success. */
async function fetchMapMatch() {
  compressorMap.data = null;
  compressorMap.fanData = null;
  compressorMap.line = [];
  compressorMap.engine = selectedEngine;
  let result;
  try {
    if (selectedEngine === "turbojet") {
      const inputs = readFormInput();
      if (collectGeometryProblems(inputs).errors.length) return false;
      result = await postJson("/simulate/turbojet/map-match", { design: inputs });
    } else if (selectedEngine === "turbofan") {
      result = await postJson("/simulate/turbofan/map-match", { design: readAdvancedInput() });
      compressorMap.fanData = result.fan_map || null;
    } else {
      return false;
    }
  } catch {
    return false;
  }
  compressorMap.data = result.compressor_map || null;
  compressorMap.line = Array.isArray(result.points) ? result.points : [];
  compressorMap.designIndex = result.design_index ?? 0;
  compressorMap.markerIndex = compressorMap.designIndex || 0;
  return Boolean(compressorMap.data);
}

/* Extract (x = corrected mass flow, y = pressure ratio) for a running-line
 * point. Turbojet points are flat; turbofan points nest fan / compressor. */
function mapCoord(point, spool) {
  const src = spool ? point[spool] : point;
  return { x: src.corrected_mass_flow, y: src.pressure_ratio };
}

/* Generic compressor-map renderer: draws one map (speed lines, surge/choke
 * boundaries, efficiency ridge), the running line and the operating marker.
 * `spool` selects the nested coordinate set for turbofan points (null = flat). */
function drawOneMap(canvas, d, line, spool, marker) {
  if (!canvas) return;
  const { context: ctx, width, height } = canvasScale(canvas);
  ctx.clearRect(0, 0, width, height);
  const pad = 52;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  if (!d) {
    ctx.fillStyle = palette.textDim;
    ctx.font = "500 12px 'Inter', system-ui";
    ctx.textAlign = "center";
    ctx.fillText("No map for this engine.", width / 2, height / 2);
    ctx.textAlign = "left";
    return;
  }

  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < d.speeds.length; i += 1) {
    for (let j = 0; j < d.beta.length; j += 1) {
      xMin = Math.min(xMin, d.mass_flow[i][j]); xMax = Math.max(xMax, d.mass_flow[i][j]);
      yMin = Math.min(yMin, d.pressure_ratio[i][j]); yMax = Math.max(yMax, d.pressure_ratio[i][j]);
    }
  }
  for (const p of line) {
    const c = mapCoord(p, spool);
    xMin = Math.min(xMin, c.x); xMax = Math.max(xMax, c.x);
    yMin = Math.min(yMin, c.y); yMax = Math.max(yMax, c.y);
  }
  const xPad = (xMax - xMin) * 0.08 || 1;
  const yPad = (yMax - yMin) * 0.08 || 1;
  xMin -= xPad; xMax += xPad; yMin -= yPad; yMax += yPad;
  const xToPx = (x) => pad + ((x - xMin) / (xMax - xMin)) * plotW;
  const yToPx = (y) => pad + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  drawChartFrame(ctx, pad, pad, plotW, plotH);
  const nb = d.beta.length;
  d.speeds.forEach((sp, i) => {
    ctx.strokeStyle = palette.efficiency; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.2;
    ctx.beginPath();
    d.beta.forEach((_, j) => {
      const px = xToPx(d.mass_flow[i][j]); const py = yToPx(d.pressure_ratio[i][j]);
      if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke(); ctx.globalAlpha = 1;
    drawSeriesLabel(ctx, Number(sp).toFixed(2),
      xToPx(d.mass_flow[i][nb - 1]) - 2, yToPx(d.pressure_ratio[i][nb - 1]) - 4, palette.textDim);
  });
  const drawBoundary = (j, color, dash) => {
    ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.setLineDash(dash);
    ctx.beginPath();
    d.speeds.forEach((_, i) => {
      const px = xToPx(d.mass_flow[i][j]); const py = yToPx(d.pressure_ratio[i][j]);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke(); ctx.setLineDash([]);
  };
  drawBoundary(nb - 1, palette.temperature, [5, 4]); // surge line
  drawBoundary(0, palette.pressure, [2, 3]);         // choke line

  ctx.strokeStyle = palette.efficiency; ctx.globalAlpha = 0.7; ctx.lineWidth = 1.1;
  ctx.setLineDash([3, 3]); ctx.beginPath();
  d.speeds.forEach((_, i) => {
    let best = 0;
    for (let j = 1; j < nb; j += 1) if (d.efficiency[i][j] > d.efficiency[i][best]) best = j;
    const px = xToPx(d.mass_flow[i][best]); const py = yToPx(d.pressure_ratio[i][best]);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;

  if (line.length) {
    ctx.strokeStyle = palette.accent; ctx.lineWidth = 2; ctx.beginPath();
    line.forEach((p, i) => {
      const c = mapCoord(p, spool);
      if (i === 0) ctx.moveTo(xToPx(c.x), yToPx(c.y)); else ctx.lineTo(xToPx(c.x), yToPx(c.y));
    });
    ctx.stroke();
  }
  if (marker) {
    const c = mapCoord(marker, spool);
    const mx = xToPx(c.x), my = yToPx(c.y);
    ctx.strokeStyle = palette.ink; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mx - 9, my); ctx.lineTo(mx + 9, my); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(mx, my - 9); ctx.lineTo(mx, my + 9); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = palette.accent;
    ctx.beginPath(); ctx.arc(mx, my, 4.2, 0, Math.PI * 2); ctx.fill();
  }

  drawSeriesLabel(ctx, "Pressure ratio", pad + 4, pad - 30, palette.pressure);
  drawSeriesLabel(ctx, "surge", pad + 4, pad - 16, palette.temperature);
  drawSeriesLabel(ctx, "running line", pad + 64, pad - 16, palette.accent);
  ctx.fillStyle = palette.textDim; ctx.font = "500 11px 'Inter', system-ui"; ctx.textAlign = "center";
  for (let k = 0; k <= 5; k += 1) {
    const x = xMin + ((xMax - xMin) * k) / 5;
    ctx.fillText(numberFormat(x, 0), xToPx(x), pad + plotH + 18);
  }
  ctx.fillText("Corrected mass flow [kg/s]", pad + plotW / 2, pad + plotH + 36);
  ctx.textAlign = "left";
}

function currentMarkerPoint() {
  const line = compressorMap.line;
  if (!line.length) return null;
  const i = Math.min(Math.max(compressorMap.markerIndex, 0), line.length - 1);
  return line[i];
}

function setCompressorMapReadout(point) {
  const isFan = compressorMap.engine === "turbofan";
  const fanRow = $("#cmFanSurgeRow");
  if (fanRow) fanRow.hidden = !isFan;
  const ids = ["#cmPr", "#cmMdot", "#cmEff", "#cmSurge", "#cmThrust", "#cmInRange", "#cmFanSurge"];
  // For the turbofan the primary readout is the core compressor (HPC); the fan
  // surge margin gets its own row.
  const prim = !point ? null : (isFan ? point.compressor : point);
  if (!point || !prim) { ids.forEach((id) => { const n = $(id); if (n) n.textContent = "n/a"; }); return; }
  $("#cmPr").textContent = numberFormat(prim.pressure_ratio, 2);
  $("#cmMdot").textContent = uval("flow", prim.corrected_mass_flow, 1);
  $("#cmEff").textContent = `${numberFormat(prim.efficiency * 100, 1)} %`;
  $("#cmSurge").textContent = `${numberFormat(prim.surge_margin * 100, 1)} %`;
  $("#cmThrust").textContent = uval("thrust", point.thrust_kN, 2);
  $("#cmInRange").textContent = prim.in_range ? "Yes" : "Beyond map";
  if (isFan && $("#cmFanSurge")) {
    $("#cmFanSurge").textContent = `${numberFormat(point.fan.surge_margin * 100, 1)} %`;
  }
}

function updateCompressorMapStatus() {
  const el = $("#cmStatus");
  const isFan = selectedEngine === "turbofan";
  const fanWrap = $("#cmFanWrap");
  if (fanWrap) fanWrap.hidden = !isFan;
  const title = $("#cmCompTitle");
  if (title) title.textContent = isFan ? "Core compressor (HPC)" : "Compressor";
  const prLabel = $("#cmSurgeLabel");
  if (prLabel) prLabel.textContent = isFan ? "HPC surge margin" : "Surge margin";
  if (!el) return;
  if (selectedEngine !== "turbojet" && selectedEngine !== "turbofan") {
    el.textContent =
      "Map matching is available for the turbojet and the separate-flow turbofan. Select one on the Cycle tab.";
  } else if (!compressorMap.line.length) {
    el.textContent =
      "Could not match a running line for this deck (afterburning, bleed, mixed flow, or the nozzle unchokes here). Try a cleaner deck or a higher altitude.";
  } else if (isFan) {
    el.textContent =
      "Two-spool running line matched on the synthetic fan and core-compressor maps. Drag the throttle to move both operating points.";
  } else {
    el.textContent =
      "Off-design running line matched on the synthetic compressor map. Drag the throttle to move the operating point along the line.";
  }
}

function drawCompressorMap() {
  const cm = compressorMap;
  const marker = currentMarkerPoint();
  if (cm.engine === "turbofan") {
    drawOneMap($("#fanMapCanvas"), cm.fanData, cm.line, "fan", marker);
    drawOneMap($("#compressorMapCanvas"), cm.data, cm.line, "compressor", marker);
  } else {
    drawOneMap($("#compressorMapCanvas"), cm.data, cm.line, null, marker);
  }
}

function updateCompressorMapFromSlider() {
  const line = compressorMap.line;
  if (!line.length) return;
  const pct = Number($("#cmThrottle").value) / 100;
  compressorMap.markerIndex = Math.round(pct * (line.length - 1));
  const point = currentMarkerPoint();
  const out = $("#cmThrottleValue");
  if (out) out.textContent = point ? `${numberFormat(point.throttle_K, 0)} K` : "n/a";
  setCompressorMapReadout(point);
  drawCompressorMap();
}

async function refreshCompressorMap() {
  const ok = await fetchMapMatch();
  const slider = $("#cmThrottle");
  const usable = ok && compressorMap.line.length > 0;
  if (slider) slider.disabled = !usable;
  updateCompressorMapStatus();
  if (usable) {
    const n = compressorMap.line.length;
    const frac = n > 1 ? compressorMap.designIndex / (n - 1) : 0;
    if (slider) slider.value = String(frac * 100);
    compressorMap.markerIndex = compressorMap.designIndex;
    const point = currentMarkerPoint();
    const out = $("#cmThrottleValue");
    if (out) out.textContent = point ? `${numberFormat(point.throttle_K, 0)} K` : "n/a";
    setCompressorMapReadout(point);
  } else {
    setCompressorMapReadout(null);
    const out = $("#cmThrottleValue");
    if (out) out.textContent = "n/a";
  }
  drawCompressorMap();
}

function initCompressorMap() {
  if (!compressorMapWired) {
    compressorMapWired = true;
    $("#cmRecenter")?.addEventListener("click", () => refreshCompressorMap().catch(() => {}));
    $("#cmThrottle")?.addEventListener("input", updateCompressorMapFromSlider);
  }
  refreshCompressorMap().catch(() => {});
}


/* ------------------------------------------------------------ *
 *  CONDITIONAL FIELDS + EFFICIENCY PRESETS (turbojet form)       *
 * ------------------------------------------------------------ */

/* The afterburner inputs only mean something on the reheat variant. Hiding
 * them on a dry turbojet removes a block of controls that otherwise reads as
 * something you forgot to fill in. */
function applyVariantVisibility() {
  const variant = document.querySelector('[name="engine_variant"]')?.value;
  const section = $("#afterburnerSection");
  if (section) section.classList.toggle("hidden", variant !== "afterburning_turbojet");
}

/* Named efficiency points. Each writes the values it advertises straight into
 * the visible fields, so nothing is set behind the user's back and every one
 * stays editable afterwards. Deliberately three coarse, plausible bands rather
 * than a continuous "era" curve: a smooth interpolation would imply historical
 * calibration this project does not have and could not cite. */
const EFFICIENCY_PRESETS = {
  legacy: { compressor_efficiency: 0.80, turbine_efficiency: 0.83, nozzle_efficiency: 0.94,
            combustor_efficiency: 0.97, inlet_pressure_recovery: 0.95 },
  mature: { compressor_efficiency: 0.86, turbine_efficiency: 0.88, nozzle_efficiency: 0.95,
            combustor_efficiency: 0.99, inlet_pressure_recovery: 0.98 },
  modern: { compressor_efficiency: 0.90, turbine_efficiency: 0.91, nozzle_efficiency: 0.97,
            combustor_efficiency: 0.995, inlet_pressure_recovery: 0.99 },
};

function applyEfficiencyPreset(name) {
  const preset = EFFICIENCY_PRESETS[name];
  if (!preset) return;
  for (const [key, value] of Object.entries(preset)) {
    const field = document.querySelector(`[name="${key}"]`);
    if (field) field.value = value;
  }
}

(function wireConditionalFields() {
  const variant = document.querySelector('[name="engine_variant"]');
  if (variant) variant.addEventListener("change", applyVariantVisibility);
  applyVariantVisibility();

  const effSelect = $("#efficiencyPreset");
  if (effSelect) {
    effSelect.addEventListener("change", () => applyEfficiencyPreset(effSelect.value));
  }
})();
