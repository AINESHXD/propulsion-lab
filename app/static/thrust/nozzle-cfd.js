/* The live nozzle CFD (cfd.js) mounted in a card for the solid and hybrid consoles: the motor's chamber state at its
   peak-pressure instant fires the nozzle, and the panel compares the CFD's exit-plane thrust and Isp with the
   motor model's at that instant. */
(() => {
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const force = (N) => (N >= 1e6 ? `${fmt(N / 1e6, 2)} MN` : N >= 1e3 ? `${fmt(N / 1e3, N >= 1e5 ? 0 : 2)} kN` : `${fmt(N, 0)} N`);
  const tAmb = (km) => (km < 11 ? 288.15 - 6.5 * km : 216.65);

  function mount(host) {
    host.innerHTML = `<div class="cfd-wrap"><canvas role="img" aria-label="Simulated start-up and exhaust plume of this motor's nozzle"></canvas>
      <div class="cfd-top"><span>Simulation · 2D axisymmetric Euler · <span data-k="grid"></span></span><span data-k="time">T+ 0.00 ms</span></div>
      <div class="cfd-mark" data-k="exit"><span>Exit plane</span></div><div class="cfd-mark disc" data-k="disc" hidden><span data-k="disctxt"></span></div></div>
      <div class="cfd-stats" data-k="stats"></div>`;
    const q = (k) => host.querySelector(`[data-k="${k}"]`), canvas = host.querySelector("canvas");
    const cfd = window.ThrustCFD && window.ThrustCFD.create(canvas);
    host.cfd = cfd;   // for debugging from the console
    if (!cfd) { host.innerHTML = `<p class="plot-note">The live nozzle CFD needs WebGL2 with float render targets, which this browser does not offer. Every figure beside it is worked out without it.</p>`;
      const h = host.closest(".card")?.querySelector("h2");
      if (h) h.textContent = "Nozzle flow, not available here";
      return null; }
    let model = null;
    cfd.onStats = (s) => {
      q("time").textContent = `T+ ${fmt(s.t_ms, 2)} ms${s.settled ? " · settled" : s.done ? " · stopped, still unsteady" : s.drift != null ? ` · settling, drift ${fmt(100 * s.drift, 1)}%` : " · settling"}`;
      q("exit").style.left = `${(s.exitX * 100).toFixed(2)}%`;
      q("disc").hidden = !s.disc;
      if (s.disc) {
        q("disc").style.left = `${(s.disc.x * 100).toFixed(2)}%`;
        q("disctxt").style.transform = s.disc.x > 0.6 ? "translateX(-100%)" : s.disc.x < 0.3 ? "none" : "translateX(-50%)";
        q("disctxt").textContent = `Mach disc · M ${fmt(s.disc.M1, 1)} → ${fmt(s.disc.M2, 1)}`;
      }
      if (!model) return;
      const cell = (k, v, sub) => `<div><div class="k">${k}</div><div class="v">${v}</div><span class="s">${sub}</span></div>`;
      // a starting flow has no thrust worth quoting: the figure waits until it holds within a tenth
      const steady = s.done || (s.drift != null && s.drift < 0.1);
      q("stats").innerHTML = [
        cell("Thrust, CFD", !steady ? "not steady yet" : s.thrust_N > 0 ? force(s.thrust_N) : "–", `model ${force(model.thrust_N)} · throat passes ${fmt((100 * s.mdot) / model.mdot)}%`),
        cell("Isp, CFD", !steady ? "not steady yet" : s.isp_s > 0 ? `${fmt(s.isp_s, 1)} s` : "–", `model ${fmt(model.isp_s, 1)} s`),
        cell("Exit Mach, axis", fmt(s.exit_mach, 2), `effective γ ${fmt(s.gamma, 3)}`),
        cell("Exit pressure, mean", `${fmt(s.exit_p_Pa / 1000, 1)} kPa`, `model ${fmt(model.pe / 1000, 1)} kPa`),
      ].join("");
    };
    new ResizeObserver(() => cfd.resize()).observe(canvas);
    let key = "";
    return {
      /** ch: the chamber-like state cfd.js reads; mdl: the motor model's thrust, flow, Isp and exit pressure there */
      run(ch, mdl, altitude_m) {
        const k = JSON.stringify([ch, altitude_m]);
        if (k === key) return;
        key = k; model = mdl;
        const pa = mdl.ambient_Pa;
        cfd.setup({ chamber: ch, ambient_Pa: pa, ambient_K: tAmb(altitude_m / 1000), nx: canvas.clientWidth < 600 ? 640 : 1024 });
        q("grid").textContent = canvas.dataset.grid;
        cfd.restart();
      },
      again() { cfd.restart(); },
    };
  }
  window.NozzleCFD = { mount };
})();
