/* DAS LABS PropulsionLab: the same engine at Level 0 (constant cp) and Level 1 (NASA-polynomial variable
 * properties, frozen complete-combustion products), side by side, after every run.
 * Reads POST /simulate/<engine>/fidelity-compare. Where Level 1 does not model a feature the route refuses with
 * the reason, and the panel shows that reason instead of numbers. Nothing here is computed in the browser. */
(function () {
  const ROUTES = {
    turbojet: "/simulate/turbojet/fidelity-compare",
    turbofan: "/simulate/turbofan/fidelity-compare",
    turboprop: "/simulate/turboprop/fidelity-compare",
    ramjet: "/simulate/ramjet/fidelity-compare",
  };
  const NOT_PORTED = {
    scramjet: "The scramjet is Level 0 only. Its inlet pressure recovery from kinetic-energy efficiency is under " +
      "review (open gap 13), so it has not been ported to Level 1 on top of it.",
  };
  const ROWS = [
    ["thrust_kN", "Net thrust", "thrust", 2],
    ["TSFC_kg_per_kN_hr", "TSFC", "tsfc", 2],
    ["shaft_power_kW", "Shaft power", null, 0, "kW"],
    ["fuel_air_ratio", "Fuel-air ratio", null, 4, ""],
    ["specific_thrust_N_per_kg_s", "Spec. thrust", "specthrust", 1],
    ["exit_velocity_m_s", "Exit velocity", null, 0, "m/s"],
  ];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (kind, v, d) => (kind && typeof unum === "function" ? unum(kind, v, d) : Number(v).toFixed(d));
  const unit = (kind, fallback) => (kind && typeof unitLabel === "function" ? unitLabel(kind) : fallback);
  let seq = 0;

  window.renderLevelCompare = async function (panel, engine, inputs) {
    if (!panel) return;
    const body = panel.querySelector(".l1-body");
    const note = panel.querySelector(".l1-note");
    panel.hidden = false;
    if (NOT_PORTED[engine]) {
      body.innerHTML = "";
      note.textContent = NOT_PORTED[engine];
      return;
    }
    const route = ROUTES[engine];
    if (!route) { panel.hidden = true; return; }
    const mine = ++seq;
    note.textContent = "Running Level 1...";
    let res, data;
    try {
      res = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(inputs) });
      data = await res.json();
    } catch (e) {
      if (mine !== seq) return;
      body.innerHTML = "";
      note.textContent = "Level 1 comparison unavailable: the server did not answer.";
      return;
    }
    if (mine !== seq) return;
    if (!res.ok) {
      body.innerHTML = "";
      const why = typeof data.detail === "string" ? data.detail : "the inputs are outside what Level 1 covers.";
      note.innerHTML = `<b>Level 1 not run:</b> ${esc(why)}`;
      return;
    }
    const l0 = data.level0, l1 = data.level1;
    const rows = ROWS.filter(([k]) => Number.isFinite(l0[k]) && Number.isFinite(l1[k]) && l0[k] !== 0).map(([k, label, kind, d, u]) => {
      const pct = (100 * (l1[k] - l0[k])) / Math.abs(l0[k]);
      const cls = pct >= 0 ? "delta-up" : "delta-down";
      const sign = pct >= 0 ? "+" : "−";
      return `<tr><td>${label}${unit(kind, u) ? ` [${esc(unit(kind, u))}]` : ""}</td><td>${fmt(kind, l0[k], d)}</td>` +
        `<td>${fmt(kind, l1[k], d)}</td><td class="${cls}">${sign}${Math.abs(pct).toFixed(2)}%</td></tr>`;
    }).join("");
    body.innerHTML = `<table style="min-width:0;width:100%"><thead><tr><th>Quantity</th>` +
      `<th title="Constant cp, two gases">Level 0</th><th title="NASA-polynomial variable properties">Level 1</th>` +
      `<th>Δ</th></tr></thead><tbody>${rows}</tbody></table>`;
    const res_ = l1.residuals || {};
    const worst = Object.values(res_).reduce((m, v) => Math.max(m, v), 0);
    const valid = l1.valid !== false;
    note.innerHTML = (valid
      ? `Level 1 closes its conservation checks (largest residual ${worst.toExponential(1)}). `
      : `<span style="color:var(--warn)"><b>Level 1 result invalid:</b> ${esc(l1.invalid_reason || "")}</span> `) +
      "Level 0 uses constant c<sub>p</sub>; Level 1 uses temperature-dependent properties. Same components and " +
      "efficiencies at both levels, so the gap is what " +
      "constant c<sub>p</sub> costs at this point. Neither level is a measured engine.";
  };
})();
