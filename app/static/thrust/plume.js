/* ThrustLab plume: an electric thruster's beam, simulated live.

   The beam is a rarefied plasma, in which ions almost never hit each other, so the Euler equations the other
   families use do not apply. This is instead a hybrid particle-in-cell model, the usual one for ion and Hall
   thruster plumes (Boyd; Wang and Brophy), on an axisymmetric (z, r) grid:
     ions        macro-particles, pushed by the plume's own electric field
     electrons   a Boltzmann fluid at a constant temperature Te, so the plasma stays neutral and the potential
                 follows the ion density, phi = Te ln(n / n_ref)
     neutrals    the propellant that leaves un-ionised, effusing from the exit at about 500 K (free molecular
                 flow from the exit disc or annulus, computed once)
     collisions  charge exchange: a fast beam ion hands its charge to a slow neutral. The fast neutral flies
                 straight on; the slow ion is pushed outward by the plume's field, and some of it back past the
                 exit plane toward the spacecraft. Xenon's cross section is Miller et al. (2002); krypton's and
                 argon's are rough constants.
   The beam enters with the thruster's ion speed, current and neutral flow from the model. Its starting angles
   are typical of each type (a gridded beam opens to about 12 degrees at its edge, a Hall plume much wider) and
   the simulation does the rest. Thrust is the axial momentum of everything leaving the domain. No doubly
   charged ions, which the model's thrust factor includes. The run continues until the thrust and the
   charge-exchange population stop changing. */
(() => {
  const E = 1.602176634e-19, AMU = 1.66053906660e-27, KB = 1.380649e-23, DEG = Math.PI / 180;
  const NZ = 240, NR = 55, ZB = 2, ZF = 9;     // grid; domain behind and ahead of the exit plane, in exit radii
  const SUB = 4;                               // fast-ion steps per slow-ion step
  const CAP = 200000, NIN = 80, SLOW_TARGET = 40000, TN = 500;
  const fmt = (x, d = 0) => (x == null || !isFinite(x) ? "–" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  const sci = (x) => { const e = Math.floor(Math.log10(x)); return `${fmt(x / 10 ** e, 1)} × 10${String(e).split("").map((c) => SUP[+c]).join("")}`; };
  const sigmaCex = (prop, eV) => (prop === "Xe" ? Math.max(20, 87.3 - 13.6 * Math.log10(eV)) * 1e-20 : prop === "Kr" ? 4.0e-19 : 2.5e-19);
  function rng(seed) {
    return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function build(r) {
    const m = r.ion_mass_amu * AMU, ion = r.kind === "ion", Ib = r.beam_current_A, v = r.ion_velocity_m_s;
    // exit size from typical current densities: 30 A/m^2 of beam for a gridded thruster (NSTAR, NEXT); 635 A/m^2
    // for a Hall channel whose inner radius is 0.56 of its outer (SPT-100)
    const ro = ion ? Math.sqrt(Ib / 30 / Math.PI) : Math.sqrt(Ib / 635 / (Math.PI * (1 - 0.56 ** 2))), ri = ion ? 0 : 0.56 * ro;
    const dx = ((ZB + ZF) * ro) / NZ, dt = (0.5 * dx) / v, Te = ion ? 2 : 3, A = Math.PI * (ro * ro - ri * ri);
    const nref = Ib / E / (v * A), vbar = Math.sqrt((8 * KB * TN) / (Math.PI * m));
    const n0 = (4 * Math.max(0, r.mass_flow_kg_s - r.ion_mass_flow_kg_s)) / (m * vbar * A);
    const iz0 = (ZB * ro) / dx, cro = ro / dx, cri = ri / dx, crb = (ion ? 1.2 : 1.5) * cro;
    // neutral density at cell centres: n = n0 / (4 pi) * integral of cos(theta) / d^2 over the exit, equal-area samples
    const nn = new Float32Array(NZ * NR), NRS = 12, NAS = 24, dA = (Math.PI * (cro * cro - cri * cri)) / (NRS * NAS);
    for (let i = 0; i < NZ; i++) {
      const z = i + 0.5 - iz0;
      if (z <= 0) continue;
      for (let j = 0; j < NR; j++) {
        const rr = j + 0.5; let s = 0;
        for (let a = 0; a < NRS; a++) {
          const rs = Math.sqrt(cri * cri + ((a + 0.5) / NRS) * (cro * cro - cri * cri));
          for (let b = 0; b < NAS; b++) { const ph = ((b + 0.5) / NAS) * 2 * Math.PI, X = rr - rs * Math.cos(ph), Y = rs * Math.sin(ph), d2 = X * X + Y * Y + z * z; s += z / (d2 * Math.sqrt(d2)); }
        }
        nn[i * NR + j] = Math.min(n0, (n0 / (4 * Math.PI)) * s * dA);
      }
    }
    const vol = new Float32Array(NR);
    for (let j = 0; j < NR; j++) vol[j] = 2 * Math.PI * (j + 0.5) * dx * dx * dx;
    const eV = (0.5 * m * v * v) / E;
    return {
      r, m, ion, Ib, v, ro, ri, dx, dt, Te, nref, n0, iz0, cro, cri, crb, nn, vol, prop: r.propellant,
      vc: (v * dt) / dx, vbarc: (vbar * dt) / dx, kE: ((E / m) * dt * dt) / (dx * dx), Pk: sigmaCex(r.propellant, eV) * ((v * dt) / dx) * dx,
      w0: ((Ib / E) * dt) / NIN,
    };
  }

  function mount(host) {
    host.innerHTML = `<div class="cfd-wrap"><canvas role="img" aria-label="Simulated ion beam and plume of this thruster"></canvas>
      <div class="cfd-top"><span>Simulation · hybrid particle-in-cell, axisymmetric · <span data-k="grid"></span></span><span data-k="time">T+ 0.0 <span class="nocap">µs</span></span></div>
      <div class="cfd-mark" data-k="exit"><span>Exit plane</span></div>
      <div class="cfd-legend"><span><i data-k="lb"></i>Beam ions</span><span><i style="background:#8c7cff"></i>Charge-exchange ions</span></div></div>
      <div class="cfd-stats" data-k="stats"></div>`;
    const q = (k) => host.querySelector(`[data-k="${k}"]`), canvas = host.querySelector("canvas"), ctx = canvas.getContext("2d");
    const off = document.createElement("canvas"); off.width = NZ; off.height = 2 * NR;
    const octx = off.getContext("2d"), img = octx.createImageData(NZ, 2 * NR);
    const P = { z: new Float32Array(CAP), r: new Float32Array(CAP), vz: new Float32Array(CAP), vr: new Float32Array(CAP), vt: new Float32Array(CAP), w: new Float32Array(CAP), slow: new Uint8Array(CAP) };
    const N = NZ * NR, acc = new Float32Array(N), accS = new Float32Array(N), navg = new Float32Array(N), sm = new Float32Array(N);
    const phi = new Float32Array(N), ez = new Float32Array(N), er = new Float32Array(N), dF = new Float32Array(N), dS = new Float32Array(N), hist = new Float32Array(91);
    let G = null, n = 0, K = 50, t = 0, macro = 0, rand = rng(1), thrust = 0, cexFrac = 0, back = 0, slowSum = 0, nSlow = 0, done = false, drift = null, series = [];
    let running = false, visible = true, raf = 0, key = "", frames = 0;

    function reset() {
      n = 0; K = 50; t = 0; macro = 0; rand = rng(1); thrust = 0; cexFrac = 0; back = 0; slowSum = 0; nSlow = 0; done = false; drift = null; series = [];
      for (const a of [navg, phi, ez, er, dF, dS, hist]) a.fill(0);
    }
    const kill = (k) => { n--; if (k !== n) { P.z[k] = P.z[n]; P.r[k] = P.r[n]; P.vz[k] = P.vz[n]; P.vr[k] = P.vr[n]; P.vt[k] = P.vt[n]; P.w[k] = P.w[n]; P.slow[k] = P.slow[n]; } };
    const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

    function inject() {
      const g = G;
      for (let s = 0; s < NIN && n < CAP; s++) {
        let rr, a, b;
        if (g.ion) {
          do { rr = Math.sqrt(rand()); } while (rand() > 1 - 0.5 * rr * rr);   // beam current peaked on the axis
          a = 12 * DEG * rr + 4 * DEG * gauss(); b = 4 * DEG * gauss(); rr *= g.cro;
        } else {
          rr = Math.sqrt(g.cri * g.cri + rand() * (g.cro * g.cro - g.cri * g.cri)); a = 21 * DEG * gauss(); b = 8 * DEG * gauss();
        }
        const k = n++, c = Math.cos(b);
        P.vz[k] = g.vc * Math.cos(a) * c; P.vr[k] = g.vc * Math.sin(a) * c; P.vt[k] = g.vc * Math.sin(b);
        P.z[k] = g.iz0 + rand() * P.vz[k]; P.r[k] = rr; P.w[k] = g.w0; P.slow[k] = 0;
      }
    }

    // one slow step: SUB fast steps, then the slow ions move once with SUB times the step
    function macroStep() {
      const g = G, { iz0, crb, nn, kE, Pk, vbarc, cri, cro } = g;
      let mom = 0, made = 0, crossed = 0;
      for (let sub = 0; sub <= SUB; sub++) {
        const slowPass = sub === SUB, h = slowPass ? SUB : 1;
        if (!slowPass) inject();
        for (let k = 0; k < n; k++) {
          if ((P.slow[k] === 1) !== slowPass) continue;
          let z = P.z[k], r = P.r[k];
          // field at the particle, bilinear from cell centres
          let fz = z - 0.5, fr = r - 0.5, i0 = Math.floor(fz), j0 = Math.floor(fr);
          if (i0 < 0) { i0 = 0; fz = 0; } else if (i0 > NZ - 2) { i0 = NZ - 2; fz = NZ - 2; }
          if (j0 < 0) { j0 = 0; fr = 0; } else if (j0 > NR - 2) { j0 = NR - 2; fr = NR - 2; }
          const tz = fz - i0, tr = fr - j0, c00 = i0 * NR + j0, c10 = c00 + NR;
          const Ez = (1 - tz) * ((1 - tr) * ez[c00] + tr * ez[c00 + 1]) + tz * ((1 - tr) * ez[c10] + tr * ez[c10 + 1]);
          const Er = (1 - tz) * ((1 - tr) * er[c00] + tr * er[c00 + 1]) + tz * ((1 - tr) * er[c10] + tr * er[c10 + 1]);
          let vz = P.vz[k] + kE * Ez * h, vr = P.vr[k] + kE * Er * h, vt = P.vt[k];
          // move in 3D and rotate back into the (z, r) plane
          const z1 = z + vz * h, x = r + vr * h, y = vt * h, r1 = Math.sqrt(x * x + y * y);
          if (r1 > 1e-9) { const c = x / r1, s = y / r1, a = c * vr + s * vt; vt = -s * vr + c * vt; vr = a; }
          if (z >= iz0 && z1 < iz0) crossed += P.w[k];
          if (z1 >= NZ || r1 >= NR || z1 < 0) {
            mom += P.w[k] * vz;
            if (!slowPass && z1 > iz0) { const b = Math.min(90, Math.round(Math.atan2(Math.sqrt(vr * vr + vt * vt), vz) / DEG)); hist[b] += P.w[k]; }
            kill(k); k--; continue;
          }
          if (z1 < iz0 && r1 < crb) { kill(k); k--; continue; }   // struck the thruster
          P.z[k] = z1; P.r[k] = r1; P.vz[k] = vz; P.vr[k] = vr; P.vt[k] = vt;
          // charge exchange with the un-ionised propellant
          if (!slowPass && z1 > iz0 && n < CAP) {
            const ci = Math.min(NZ - 1, z1 | 0) * NR + Math.min(NR - 1, r1 | 0), Pc = nn[ci] * Pk;
            if (Pc > 0) {
              const ps = Math.min(1, K * Pc);
              if (rand() < ps) {
                const dw = P.w[k] * Math.min(1, Pc / ps);
                P.w[k] -= dw; mom += dw * vz; made += dw;
                const rs = Math.min(cro, Math.max(cri, r1)), dz = z1 - iz0, dr = r1 - rs, L = Math.hypot(dz, dr) || 1, sp = vbarc * (0.6 + 0.8 * rand());
                const j = n++;
                P.z[j] = z1; P.r[j] = r1; P.vz[j] = (sp * dz) / L; P.vr[j] = (sp * dr) / L; P.vt[j] = 0.3 * vbarc * gauss(); P.w[j] = dw; P.slow[j] = 1;
              }
            }
          }
        }
      }
      t += SUB; macro++;
      // ion density on the grid, the potential that keeps the electrons in balance with it, and its field
      acc.fill(0); accS.fill(0); slowSum = 0; nSlow = 0;
      for (let k = 0; k < n; k++) {
        let fz = P.z[k] - 0.5, fr = P.r[k] - 0.5, i0 = Math.floor(fz), j0 = Math.floor(fr);
        if (i0 < 0) { i0 = 0; fz = 0; } else if (i0 > NZ - 2) { i0 = NZ - 2; fz = NZ - 2; }
        if (j0 < 0) { j0 = 0; fr = 0; } else if (j0 > NR - 2) { j0 = NR - 2; fr = NR - 2; }
        const tz = fz - i0, tr = fr - j0, c = i0 * NR + j0, w = P.w[k], a = P.slow[k] ? accS : acc;
        if (P.slow[k]) { slowSum += w; nSlow++; }
        a[c] += w * (1 - tz) * (1 - tr); a[c + 1] += w * (1 - tz) * tr; a[c + NR] += w * tz * (1 - tr); a[c + NR + 1] += w * tz * tr;
      }
      const { vol, nref, Te } = g;
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NR; j++) {
        const c = i * NR + j, f = acc[c] / vol[j], s = accS[c] / vol[j];
        navg[c] += 0.25 * (f + s - navg[c]); dF[c] += 0.06 * (f - dF[c]); dS[c] += 0.04 * (s - dS[c]);
      }
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NR; j++) {
        let s = 0, wsum = 0;
        for (let di = -1; di <= 1; di++) { const ii = i + di; if (ii < 0 || ii >= NZ) continue;
          for (let dj = -1; dj <= 1; dj++) { const jj = Math.abs(j + dj + 0.5) - 0.5; if (jj >= NR) continue; const wgt = (di ? 1 : 2) * (dj ? 1 : 2); s += wgt * navg[ii * NR + jj]; wsum += wgt; } }
        sm[i * NR + j] = s / wsum;
      }
      for (let c = 0; c < N; c++) phi[c] = Te * Math.log(Math.max(sm[c], 1e-3 * nref) / nref);
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NR; j++) {
        const c = i * NR + j;
        ez[c] = i === 0 ? phi[c] - phi[c + NR] : i === NZ - 1 ? phi[c - NR] - phi[c] : 0.5 * (phi[c - NR] - phi[c + NR]);
        er[c] = j === 0 ? 0.5 * (phi[c] - phi[c + 1]) : j === NR - 1 ? phi[c - 1] - phi[c] : 0.5 * (phi[c - 1] - phi[c + 1]);
      }
      // keep the charge-exchange particle count near its target; the weights keep the physics unbiased
      K = Math.min(5000, Math.max(1, K * Math.min(1.03, Math.max(0.97, Math.pow(SLOW_TARGET / Math.max(nSlow, 500), 0.05)))));
      for (let b = 0; b <= 90; b++) hist[b] *= 0.995;
      const span = SUB * g.dt, a = macro < 50 ? 0.2 : 0.02;
      thrust += a * ((mom * g.m * g.dx) / g.dt / span - thrust);
      cexFrac += a * (made / ((g.Ib / E) * span) - cexFrac);
      back += a * ((crossed * E) / span - back);
      if (macro % 10 === 0) settle();
    }

    // settled when the thrust and the charge-exchange population both hold within 1.5% over the last 300 slow
    // steps, after at least 600; stop at 8000 whatever happens
    function settle() {
      series.push([macro, thrust, slowSum]);
      while (series.length > 2 && series[1][0] < macro - 300) series.shift();
      if (series[0][0] > macro - 300) return;
      const spread = (k) => { let lo = Infinity, hi = -Infinity, s = 0; for (const p of series) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); s += p[k]; } s /= series.length; return s > 0 ? (hi - lo) / s : 1; };
      drift = Math.max(spread(1), spread(2));
      if ((macro >= 600 && drift < 0.015) || macro >= 8000) done = true;
    }

    function theta95() {
      let tot = 0; for (let b = 0; b <= 90; b++) tot += hist[b];
      if (tot <= 0) return null;
      let c = 0; for (let b = 0; b <= 90; b++) { c += hist[b]; if (c >= 0.95 * tot) return b; }
      return 90;
    }

    // the picture: the plume as light on black, the way a firing thruster looks. Brightness follows the ion density
    // (the glow is strongest where the plasma is densest, at the exit) and fades into the dark downstream; the slow
    // charge-exchange ions show as a faint violet haze. A blurred copy added on top gives the glow its bloom.
    const TINT = { Xe: [0.32, 0.72, 1.0], Kr: [0.55, 0.80, 1.0], Ar: [0.66, 0.50, 1.0] };
    const bF = new Float32Array(N), bS = new Float32Array(N);
    function blur(src, dst) {
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NR; j++) {
        let s = 0, c = 0;
        for (let di = -1; di <= 1; di++) { const ii = i + di; if (ii < 0 || ii >= NZ) continue;
          for (let dj = -1; dj <= 1; dj++) { const jj = Math.abs(j + dj + 0.5) - 0.5; if (jj >= NR) continue; const w = (di ? 1 : 2) * (dj ? 1 : 2); s += w * src[ii * NR + jj]; c += w; } }
        dst[i * NR + j] = s / c;
      }
    }
    function draw() {
      if (!G) return;
      const d = img.data, nref = G.nref, [tr, tg, tb] = TINT[G.prop] || TINT.Xe;
      blur(dF, bF); blur(dS, bS);
      // near the axis the cells are small and hold few particles: average them along the axis as well
      const val = (a, i, j) => {
        if (j > 3) return a[i * NR + j];
        const hw = 4 - j; let s = 0, c = 0;
        for (let k = Math.max(0, i - hw); k <= Math.min(NZ - 1, i + hw); k++) for (let jj = 0; jj <= j + 1; jj++) { const wv = jj + 0.5; s += wv * a[k * NR + jj]; c += wv; }
        return s / c;
      };
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NR; j++) {
        const f = val(bF, i, j) / nref, sl = val(bS, i, j) / nref;
        const b = Math.pow(Math.min(1, Math.max(0, (Math.log10(f + 1e-9) + 1.55) / 1.75)), 2.0);
        const c = 0.17 * Math.pow(Math.min(1, Math.max(0, (Math.log10(sl + 1e-9) + 3.3) / 1.5)), 1.5);
        const hot = Math.max(0, (b - 0.72) / 0.28) ** 2 * 0.6;   // the dense core runs to white
        const R = Math.min(1, 0.012 + tr * b * 0.95 + hot + 0.55 * c), Gc = Math.min(1, 0.014 + tg * b * 0.95 + hot + 0.42 * c), B = Math.min(1, 0.03 + tb * b * 0.95 + hot + 1.0 * c);
        for (const y of [NR - 1 - j, NR + j]) { const o = (y * NZ + i) * 4; d[o] = R * 255; d[o + 1] = Gc * 255; d[o + 2] = B * 255; d[o + 3] = 255; }
      }
      octx.putImageData(img, 0, 0);
      const W = canvas.width, H = canvas.height, sx = W / NZ, cy = H / 2;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(off, 0, 0, W, H);
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.4; ctx.filter = `blur(${Math.max(4, Math.round(W / 70))}px)`;
      ctx.drawImage(off, 0, 0, W, H); ctx.restore();
      // the thruster, in section: dark metal, its exit glowing
      const X0 = G.iz0 * sx, rb = G.crb * sx, ro = G.cro * sx, ri = G.cri * sx, mg = ctx.createLinearGradient(0, cy - rb, 0, cy + rb);
      mg.addColorStop(0, "#1b1c22"); mg.addColorStop(0.5, "#34363f"); mg.addColorStop(1, "#1b1c22");
      ctx.fillStyle = mg; ctx.fillRect(0, cy - rb, X0, 2 * rb);
      ctx.strokeStyle = "#5a5c68"; ctx.lineWidth = 1.5; ctx.strokeRect(-2, cy - rb, X0 + 2, 2 * rb);
      const glow = `rgb(${Math.round(150 + 105 * tr)},${Math.round(150 + 105 * tg)},255)`, halo = `rgba(${Math.round(255 * tr)},${Math.round(255 * tg)},${Math.round(255 * tb)},0.9)`;
      ctx.save(); ctx.shadowColor = halo; ctx.shadowBlur = Math.max(10, sx * 3);
      if (G.ion) {
        // discharge chamber behind the grids, then the grids themselves, lit by the plasma
        const pg = ctx.createRadialGradient(X0 - 0.4 * ro, cy, 0, X0 - 0.4 * ro, cy, 1.1 * ro);
        pg.addColorStop(0, `rgba(${Math.round(255 * tr)},${Math.round(255 * tg)},255,0.75)`); pg.addColorStop(1, "rgba(20,30,60,0.2)");
        ctx.fillStyle = "#0d0e14"; ctx.fillRect(X0 - 0.9 * ro, cy - 0.95 * ro, 0.9 * ro - 1, 1.9 * ro);
        ctx.fillStyle = pg; ctx.fillRect(X0 - 0.9 * ro, cy - 0.95 * ro, 0.9 * ro - 1, 1.9 * ro);
        ctx.fillStyle = glow; ctx.fillRect(X0 - Math.max(2, sx * 0.5), cy - ro, Math.max(2, sx * 0.5), 2 * ro);
      } else {
        const depth = 1.4 * (ro - ri);
        for (const sg of [-1, 1]) {
          const y0 = sg < 0 ? cy - ro : cy + ri;
          const pg = ctx.createLinearGradient(X0 - depth, 0, X0, 0);
          pg.addColorStop(0, "rgba(40,60,120,0.4)"); pg.addColorStop(1, glow);
          ctx.fillStyle = pg; ctx.fillRect(X0 - depth, y0, depth, ro - ri);   // the plasma in the annular channel
        }
      }
      ctx.restore();
    }

    function stats() {
      const cell = (k, v, sub) => `<div><div class="k">${k}</div><div class="v">${v}</div><span class="s">${sub}</span></div>`, th = theta95(), g = G;
      q("stats").innerHTML = [
        cell("Thrust, simulated", thrust > 0 ? `${fmt(thrust * 1e3, 1)} mN` : "–", `model ${fmt(g.r.thrust_N * 1e3, 1)} mN · no doubly charged ions`),
        cell("Beam divergence", th == null ? "–" : `${th}°`, "half-angle holding 95% of the current"),
        cell("Charge-exchange ions", macro > 30 ? `${fmt(cexFrac * 100, 2)}%` : "–", `of the beam, made on the ${sci(g.n0)} m⁻³ of un-ionised gas at the exit`),
        cell("Backflow", macro > 30 ? `${fmt(back * 1e3, back * 1e3 < 1 ? 3 : 2)} mA` : "–", `ion current turning back past the exit plane, ${fmt((100 * back) / g.Ib, 2)}% of the beam`),
      ].join("");
      const us = t * g.dt * 1e6;
      q("time").innerHTML = `T+ ${fmt(us, 1)} <span class="nocap">µs</span>${done ? (macro >= 8000 ? " · stopped, still unsteady" : " · settled") : drift != null ? ` · settling, drift ${fmt(100 * drift, 1)}%` : " · settling"}`;
    }

    function loop() {
      raf = 0;
      if (!G || !running || !visible || !canvas.clientWidth) return;
      const t0 = performance.now();
      do macroStep(); while (!done && performance.now() - t0 < 9);
      draw();
      if (frames++ % 6 === 0 || done) stats();
      if (done) { running = false; return; }
      raf = requestAnimationFrame(loop);
    }
    const play = () => { running = true; if (!raf) raf = requestAnimationFrame(loop); };
    function resize() {
      const w = canvas.clientWidth; if (!w) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2), h = Math.round((w * 2 * NR) / NZ);
      canvas.style.height = `${h}px`; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      draw();
      if (running && !raf) raf = requestAnimationFrame(loop);
    }
    new ResizeObserver(resize).observe(canvas);
    if ("IntersectionObserver" in window) new IntersectionObserver((en) => { visible = en[en.length - 1].isIntersecting; if (visible && running && !raf) raf = requestAnimationFrame(loop); }).observe(canvas);

    return {
      run(r) {
        const k = JSON.stringify([r.kind, r.propellant, r.beam_current_A, r.ion_velocity_m_s, r.mass_flow_kg_s]);
        if (k === key) return;
        key = k; G = build(r); reset();
        q("grid").textContent = `${NZ}×${NR}`;
        const [a, b2, c2] = TINT[G.prop] || TINT.Xe; q("lb").style.background = `rgb(${255 * a | 0},${255 * b2 | 0},${255 * c2 | 0})`;
        q("exit").style.left = `${((G.iz0 / NZ) * 100).toFixed(2)}%`;
        resize(); stats(); play();
      },
      again() { if (G) { reset(); stats(); play(); } },
      state: () => ({ G, n, nSlow, K, macro, thrust, cexFrac, back, done, drift }),
    };
  }
  window.PlumeSim = { mount };
})();
