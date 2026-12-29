/* PropulsionLab guided tour, dependency-free, robust.
 *
 * The card is pinned to the bottom-centre of the screen (it can never land in a
 * corner). The window is scrolled directly with window.scrollTo so an inner
 * overflow:auto container can't swallow the scroll, and the spotlight ring is
 * drawn around the target once it is centred. Auto-runs once for new visitors;
 * replay from the "Tutorial" button up top. */
(function () {
  "use strict";

  const SEEN_KEY = "pl_tour_seen_v4";

  const STEPS = [
    { center: true, title: "Welcome to PropulsionLab",
      body: "This runs real jet-engine cycles in your browser, five engine types, every station. Want the quick tour? You can skip whenever." },
    { sel: ".engine-card-grid", title: "Pick an engine",
      body: "Turbojet, turbofan, turboprop, ramjet, scramjet. Each one loads its own solver and inputs." },
    { sel: "#presetSelect", title: "Or start from a real one",
      body: "Load a known engine like the CFM56 or J85 as your starting point, then change whatever you want." },
    { sel: "#simulationForm", title: "Set the design point",
      body: "Altitude, speed, pressure ratio, turbine temperature, efficiencies. A note under a field gives its usual range." },
    { sel: "#runSimulationButton", title: "Run it",
      body: "Solves the whole cycle in a few milliseconds, and re-runs on its own as you edit the inputs." },
    { sel: ".results-panel .metric-grid", title: "The headline numbers",
      body: "Thrust, fuel burn (TSFC) and efficiency, what actually matters for the design." },
    { sel: "#stationTableWrap", title: "Every station",
      body: "Temperature, pressure, Mach and velocity from the inlet all the way to the nozzle." },
    { sel: "#cycleInsights", title: "In plain English",
      body: "The same numbers, explained, what the compressor's doing, whether the nozzle's choked, and why." },
    { sel: "#emissionsPanel", title: "Emissions",
      body: "A real NOx and CO estimate from combustion chemistry, plus the ICAO landing-takeoff total. Push the pressure ratio up and watch NOx climb." },
    { sel: ".wk-tabs", title: "Go further",
      body: "Graphs draws the cycle, Notebook keeps your runs, and Studies compares engines, runs them off-design, flies a mission, reads a compressor map or optimises the design." },
    { sel: '.wk-tabs [aria-controls="wk-v-3d"]', title: "See it in 3D",
      body: "Real engines built part by part from the cycle: cut them open, explode them, and watch the flow and the flame." },
    { sel: '.wk-menu a[href="/lab/inverse.html"]', menu: '[aria-label="Laboratories and pages"]', title: "Work backwards",
      body: "Feed in what you can measure on a real engine (thrust, fuel flow, flight condition) and solve for the internal efficiencies you cannot." },
    { sel: "#shareLinkButton", title: "Share and export",
      body: "The link carries your whole setup. Export, up top, has a Python script and a PDF report." },
    { center: true, title: "That's the tour",
      body: "Replay it any time from Help, up top. Go build something." },
  ];

  let i = 0, active = false, els = null;

  function injectStyles() {
    if (document.getElementById("tourStyles")) return;
    const css = `
      #tourBackdrop{position:fixed;inset:0;z-index:9000;background:rgba(7,8,11,.72);
        opacity:0;transition:opacity .25s ease;pointer-events:auto;}
      #tourBackdrop.in{opacity:1;}
      #tourBackdrop.clear{background:transparent;}      /* element steps: ring does the dimming */
      #tourHi{position:fixed;z-index:9401;border-radius:5px;pointer-events:none;opacity:0;
        box-shadow:0 0 0 9999px rgba(7,8,11,.72),0 0 0 1.5px rgba(140, 184, 232,.95),0 0 30px rgba(140, 184, 232,.5);
        transition:opacity .2s ease;}
      #tourHi.show{opacity:1;}
      #tourTip{position:fixed;z-index:9402;left:50%;bottom:30px;transform:translateX(-50%) translateY(8px);
        width:400px;max-width:calc(100vw - 28px);
        background:linear-gradient(180deg,rgba(22,24,30,.98),rgba(14,16,20,.99));
        border:1px solid rgba(255,255,255,.13);border-radius:6px;padding:18px 20px 15px;
        box-shadow:0 24px 60px rgba(0,0,0,.6);color:#f3f4f6;
        opacity:0;transition:opacity .2s ease,transform .2s ease;
        font:14px/1.55 -apple-system,BlinkMacSystemFont,"Inter",system-ui,sans-serif;}
      #tourTip.show{opacity:1;transform:translateX(-50%) translateY(0);}
      #tourTip .eyebrow{font:600 .6rem/1 ui-monospace,monospace;letter-spacing:.18em;text-transform:uppercase;color:#8cb8e8;margin:0 0 9px;}
      #tourTip h3{margin:0 0 7px;font-size:1.04rem;font-weight:650;letter-spacing:-.01em;}
      #tourTip p{margin:0 0 16px;color:#c2c7cf;font-size:.88rem;}
      #tourTip .foot{display:flex;align-items:center;gap:12px;}
      #tourTip .prog{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;}
      #tourTip .prog i{display:block;height:100%;background:#8cb8e8;border-radius:3px;transition:width .3s cubic-bezier(.4,0,.2,1);}
      #tourTip .acts{display:flex;gap:7px;align-items:center;}
      #tourTip button{font:inherit;font-size:.8rem;border-radius:4px;padding:7px 13px;cursor:pointer;
        border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.04);color:#f3f4f6;
        transition:border-color .15s,color .15s,background .15s;}
      #tourTip button:hover{border-color:#8cb8e8;color:#fff;background:rgba(140, 184, 232,.12);}
      #tourTip button.primary{background:#8cb8e8;border-color:#8cb8e8;color:#0a0b0e;font-weight:600;}
      #tourTip button.primary:hover{background:#9cbcf0;}
      #tourTip button.skip{background:none;border:none;color:#878d97;padding:7px 6px;}
      #tourTip button.skip:hover{color:#f3f4f6;}
      @media(prefers-reduced-motion:reduce){#tourHi,#tourTip,#tourBackdrop,#tourTip .prog i{transition:none;}}
    `;
    const s = document.createElement("style");
    s.id = "tourStyles"; s.textContent = css; document.head.appendChild(s);
  }

  function buildDom() {
    const backdrop = document.createElement("div"); backdrop.id = "tourBackdrop";
    const hi = document.createElement("div"); hi.id = "tourHi";
    const tip = document.createElement("div"); tip.id = "tourTip";
    tip.innerHTML =
      `<p class="eyebrow" data-e></p><h3 data-t></h3><p data-b></p>` +
      `<div class="foot"><div class="prog"><i data-p></i></div>` +
      `<div class="acts"><button class="skip" data-skip>Skip</button>` +
      `<button data-back>Back</button><button class="primary" data-next>Next</button></div></div>`;
    document.body.append(backdrop, hi, tip);
    requestAnimationFrame(() => { backdrop.classList.add("in"); tip.classList.add("show"); });
    tip.querySelector("[data-skip]").addEventListener("click", end);
    tip.querySelector("[data-back]").addEventListener("click", () => go(i - 1));
    tip.querySelector("[data-next]").addEventListener("click", () => go(i + 1));
    return { backdrop, hi, tip };
  }

  /* The viewport is not all usable: the mission bar is sticky at the top and
   * this tour's own card is pinned to the bottom. Centring in the full viewport
   * pushes the lower part of a tall target underneath the tooltip, which reads
   * as the tour pointing at something you cannot see. */
  function safeBand() {
    const bar = document.querySelector(".mission-bar");
    const barH = bar ? bar.getBoundingClientRect().height : 0;
    const tipH = els && els.tip ? els.tip.getBoundingClientRect().height : 150;
    return { top: barH + 14, bottom: window.innerHeight - (tipH + 44) };
  }

  /* Scroll the *window* (never an inner container) until the target sits in the
   * band. Corrects by delta and re-measures each pass rather than computing one
   * absolute destination, because `rect.top + scrollY` is not a stable document
   * coordinate for a `position: sticky` element. Re-measuring converges for
   * normal elements and no-ops for stuck ones, which are already in view. */
  function bringIntoView(el) {
    for (let pass = 0; pass < 4; pass++) {
      const band = safeBand();
      const bandH = Math.max(140, band.bottom - band.top);
      const r = el.getBoundingClientRect();
      const fits = r.height <= bandH;
      const settled = fits
        ? r.top >= band.top - 2 && r.bottom <= band.bottom + 2
        : r.top >= band.top - 2 && r.top <= band.top + 60;
      if (settled) return;
      const want = fits ? band.top + (bandH - r.height) / 2 : band.top;
      const delta = r.top - want;
      if (Math.abs(delta) < 2) return;
      window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: "auto" });
    }
  }

  /* A `position: sticky` ancestor taller than the viewport is a trap: its lower
   * children can never be scrolled into view, because the stuck column travels
   * with the viewport. Release any sticky ancestor for the life of the step,
   * then restore it. */
  let unstuck = [];
  function unstick(el) {
    restick();
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      // Only the *over-tall* ones are the trap. A short sticky element (the
      // mission bar) is pinned precisely so it stays visible — releasing that
      // just lets it scroll away, taking the target with it.
      if (getComputedStyle(n).position === "sticky" &&
          n.getBoundingClientRect().height > window.innerHeight) {
        unstuck.push([n, n.style.position]);
        n.style.position = "static";
      }
    }
  }
  function restick() {
    unstuck.forEach(([n, prev]) => { n.style.position = prev; });
    unstuck = [];
  }

  // In the workspace a target may sit in another view, a closed panel or behind a chart: the shell brings it out.
  let shown = null;
  const find = (step) => {
    if (step.menu) {                               // it stands in a menu: open that, and point into it
      document.querySelector(step.menu)?.click();
      return (shown = document.querySelector(step.sel));
    }
    return (shown = window.WK ? window.WK.spot(step.sel) : document.querySelector(step.sel));
  };
  const closeMenu = () => document.querySelector(".wk-menu")?.shut?.(false);
  // a click beside the menu closes it, as it should; the step then opens it again
  const keepMenu = (e) => { if (e.isTrusted && active && STEPS[i].menu && !shown?.isConnected) place(STEPS[i]); };

  function ring(target) {
    const r = window.WK ? window.WK.seen(target) : target.getBoundingClientRect(), pad = 6;
    els.hi.style.top = `${r.top - pad}px`; els.hi.style.left = `${r.left - pad}px`;
    els.hi.style.width = `${r.width + pad * 2}px`; els.hi.style.height = `${r.height + pad * 2}px`;
    // the card stands at the bottom, or just above what it is talking about when that is at the bottom too
    const t = els.tip.getBoundingClientRect();
    const under = r.top + r.height + pad > innerHeight - t.height - 34 && r.left < t.right && r.left + r.width > t.left;
    const room = r.top - pad - 14 - t.height > 8;
    els.tip.style.bottom = under && room ? `${innerHeight - r.top + pad + 14}px` : "";
  }

  function place(step) {
    const { hi, tip, backdrop } = els;
    tip.querySelector("[data-e]").textContent = step.center ? "PropulsionLab" : `Step ${i} of ${STEPS.length - 2}`;
    tip.querySelector("[data-t]").textContent = step.title;
    tip.querySelector("[data-b]").textContent = step.body;
    tip.querySelector("[data-p]").style.width = `${(i / (STEPS.length - 1)) * 100}%`;
    tip.querySelector("[data-back]").style.visibility = i === 0 ? "hidden" : "visible";
    tip.querySelector("[data-next]").textContent = i === STEPS.length - 1 ? "Done" : "Next";

    closeMenu();
    const target = step.center ? null : find(step);
    const r0 = target && target.getBoundingClientRect();
    // No target, or a hidden/zero-size one, show a centred card, never a corner ring.
    if (!target || !r0 || (r0.width === 0 && r0.height === 0)) {
      tip.style.bottom = "";
      restick();
      hi.classList.remove("show");
      backdrop.classList.remove("clear");
      return;
    }
    if (!window.WK) {
      unstick(target);
      bringIntoView(target);
    }
    ring(target);
    backdrop.classList.add("clear");                 // ring's box-shadow handles dimming
    hi.classList.add("show");
    // Tabs and charts can still be laying out, so a ring measured this instant
    // can be a frame stale. Re-measure once settled, guarding against a late
    // timer firing after the reader has moved on.
    const atStep = i;
    requestAnimationFrame(() => { if (active && i === atStep) ring(target); });
    setTimeout(() => { if (active && i === atStep) ring(target); }, 280);
  }

  function go(n) {
    if (n < 0) return;
    if (n >= STEPS.length) return end();
    i = n;
    place(STEPS[i]);
  }

  function reposition() {
    if (!active) return;
    const step = STEPS[i];
    if (step.center) return;
    if (shown?.isConnected) ring(shown);
  }

  function start() {
    if (active) return;
    // end() defers its cleanup by 240ms for the fade; replaying inside that
    // window would leave the outgoing card in the DOM and querySelector would
    // keep finding it, so the tour would look stuck on its last step.
    document.querySelectorAll("#tourBackdrop,#tourHi,#tourTip").forEach((n) => n.remove());
    // The tour's anchors live in the Cycle tab's turbojet workspace. If the user
    // opens it from another tab/engine, switch back so every step has a target.
    const dash = document.querySelector('.tab-button[data-tab="dashboard"]');
    if (dash && !dash.classList.contains("active")) dash.click();
    const tj = document.querySelector('.engine-card[data-engine="turbojet"]');
    if (tj && !tj.classList.contains("active")) tj.click();
    injectStyles();
    els = buildDom();
    active = true;
    addEventListener("resize", reposition);
    addEventListener("scroll", reposition, true);   // keep the ring on the element when the user scrolls
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", keepMenu);
    go(0);
  }

  function end() {
    if (!active) return;
    active = false;
    restick();
    removeEventListener("resize", reposition);
    removeEventListener("scroll", reposition, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", keepMenu);
    closeMenu();
    if (els) {
      els.backdrop.classList.remove("in");
      els.tip.classList.remove("show");
      const nodes = [els.backdrop, els.hi, els.tip];
      setTimeout(() => nodes.forEach((e) => e && e.remove()), 240);
      els = null;
    }
    try { localStorage.setItem(SEEN_KEY, "1"); } catch (e) { /* ignore */ }
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); end(); }
    else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); go(i + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
  }

  window.PLTour = { start, end };
  function boot() {
    const btn = document.getElementById("tutorialButton");
    if (btn) btn.addEventListener("click", (e) => { e.preventDefault(); start(); });
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === "1"; } catch (e) { /* ignore */ }
    // a link that names an engine or carries a setup opens that, not the tour; the tour stays under Help
    const sent = /[?&](engine|view|layout)=/.test(location.search) || location.hash.length > 1;
    if (!seen && !sent) setTimeout(start, 1400);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
