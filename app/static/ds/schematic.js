/* Section drawings of the jet engine architectures, as a textbook would cut them: casings hatched, shafts, discs, blade rows,
   combustor liner, nozzle, stations. Everything is drawn from the engine's own stage counts, bypass ratio and layout where they
   are known, and from typical ones where not; it is representative geometry and never a maker's drawing.

   DASSchematic.draw(host, {family, input, hardware, name, table, station, view, shade, onPick}) -> {svg}
     hardware  stage counts of ds/engines.json, or null for a typical engine of the family
     table     the solver's station_table, for the shading; null before the first solution
     view      'detailed' | 'simple'      shade  '' | 'T' | 'p'
     onPick(station)                      a part or a station was chosen */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const f = (v) => (Math.round(v * 10) / 10).toString();
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, u) => a + (b - a) * u;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  // a smooth line through the points that does not overshoot between them
  const curve = (p, move = 'M') => {
    const m = p.map((q, i) => {
      if (!i || i === p.length - 1) return 0;
      const a = (q[1] - p[i - 1][1]) / (q[0] - p[i - 1][0]);
      const b = (p[i + 1][1] - q[1]) / (p[i + 1][0] - q[0]);
      return a * b > 0 && isFinite(a) && isFinite(b) ? (2 * a * b) / (a + b) : 0;
    });
    return p.map((q, i) => {
      if (!i) return `${move}${f(q[0])} ${f(q[1])}`;
      const [x, y] = p[i - 1];
      const d = (q[0] - x) / 3;
      return `C${f(x + d)} ${f(y + m[i - 1] * d)} ${f(q[0] - d)} ${f(q[1] - m[i] * d)} ${f(q[0])} ${f(q[1])}`;
    }).join('');
  };
  const shape = (outer, inner, cls) => `<path class="${cls}" d="${curve(outer)}${curve([...inner].reverse(), 'L')}Z"/>`;
  const poly = (p, cls) => `<path class="${cls}" d="M${p.map((q) => q.map(f).join(' ')).join('L')}Z"/>`;
  const wall = (p, t, cls = 'cut') => shape(p.map(([x, r]) => [x, r + t]), p, cls);
  const box = (x0, x1, r0, r1, cls) => poly([[x0, r0], [x1, r0], [x1, r1], [x0, r1]], cls);
  // a blade row: rotors lean one way and are filled, stators the other and are open
  const row = (x, w, r0, r1, rotor, lean = 0.16) => poly([[x - w / 2, r0], [x + w / 2, r0], [x + w / 2 + (rotor ? -lean : lean) * w, r1], [x - w / 2 + (rotor ? lean : 0) * w, r1]], rotor ? 'rotor' : 'stator');
  const disc = (x, w, bore, hub) => (hub - bore < 5 ? '' : poly([[x - w * 0.5, hub], [x + w * 0.5, hub], [x + w * 0.16, hub - 4], [x + w * 0.16, bore + 4], [x + w * 0.42, bore], [x - w * 0.42, bore], [x - w * 0.16, bore + 4], [x - w * 0.16, hub - 4]], 'disc'));
  const bearing = (x, r0, r1) => `${box(x - 4, x + 4, r0, r1, 'bearing')}<path class="bearing" d="M${x - 4} ${r0}L${x + 4} ${r1}M${x + 4} ${r0}L${x - 4} ${r1}"/>`;
  const line = (d, cls) => `<path class="${cls}" d="${d}"/>`;

  /* A part: what is drawn in detail, and one block for the simplified view. n is the station it delivers to. */
  const part = (id, label, n, x0, x1, detail, block) => ({id, label, n, x0, x1, detail, block});
  // n stages of a compressor or a turbine in an annulus whose walls are given at both ends
  const stages = (kind, x0, x1, n, o0, o1, i0, i1, bore) => {
    const p = (x1 - x0) / n;
    const w = clamp(p * 0.36, 2.6, 10);
    let s = '';
    for (let k = 0; k < n; k++) {
      const at = (u) => { const t = (k + u) / n; return [x0 + (k + u) * p, mix(i0, i1, t), mix(o0, o1, t)]; };
      const [a, ai, ao] = at(kind === 'turbine' ? 0.72 : 0.27);
      const [b, bi, bo] = at(kind === 'turbine' ? 0.26 : 0.74);
      s += disc(a, p * 0.8, bore, ai) + row(b, w, bi, bo, false) + row(a, w, ai, ao, true);
    }
    // the rotating hub that joins the discs
    return s + shape([[x0, i0], [x1, i1]], [[x0, i0 - 2.2], [x1, i1 - 2.2]], 'disc');
  };
  const blockOf = (x0, x1, o0, o1, i0, i1) => poly([[x0, i0], [x0, o0], [x1, o1], [x1, i1]], 'block');
  const combustor = (x0, x1, oc, ic) => {
    const L = x1 - x0;
    const m = (oc + ic) / 2;
    const h = (oc - ic) * 0.36;
    const top = [[x0 + L * 0.2, m + h * 0.45], [x0 + L * 0.34, m + h], [x0 + L * 0.72, m + h * 0.95], [x1, m + h * 0.62]];
    const low = top.map(([x, r]) => [x, 2 * m - r]);
    return `${wall(top, 1.8, 'liner')}${wall(low.map(([x, r]) => [x, r - 1.8]), 1.8, 'liner')}${line(`M${f(x0 + L * 0.2)} ${f(m - h * 0.45)}L${f(x0 + L * 0.2)} ${f(m + h * 0.45)}`, 'liner')}`
      + `${line(`M${f(x0 + L * 0.08)} ${f(oc)}L${f(x0 + L * 0.08)} ${f(m)}L${f(x0 + L * 0.22)} ${f(m)}`, 'pipe')}${line(`M${f(x0 + L * 0.27)} ${f(m)}L${f(x0 + L * 0.5)} ${f(m + h * 0.5)}M${f(x0 + L * 0.27)} ${f(m)}L${f(x0 + L * 0.56)} ${f(m)}M${f(x0 + L * 0.27)} ${f(m)}L${f(x0 + L * 0.5)} ${f(m - h * 0.5)}`, 'spray')}`
      + [0.42, 0.52, 0.62].map((u) => `<circle class="hole" cx="${f(x0 + L * u)}" cy="${f(m + h * 1.02)}" r="1.5"/><circle class="hole" cx="${f(x0 + L * u)}" cy="${f(m - h * 1.02)}" r="1.5"/>`).join('');
  };

  // ---------------------------------------------------------------- the architectures
  const turbofan = (input, hw) => {
    const R = 150;
    const hub = R * (hw.hub_tip ?? 0.31);
    const bpr = clamp(Number(input.bypass_ratio) || 5, 0.2, 16);
    // the splitter stands where the fan's annulus divides in the ratio of the two flows
    const rs = Math.sqrt(hub * hub + (R * R - hub * hub) / (1 + bpr));
    const three = !!hw.ipc;
    const [n1, n2] = [hw.ipc ?? hw.lpc ?? 3, hw.hpc ?? 9];
    const [t1, t2, t3] = [hw.hpt ?? 1, hw.ipt ?? 0, hw.lpt ?? 4];
    const mixed = input.nozzle_configuration === 'mixed';
    const X = {fan: 192, split: 250, c0: 264};
    const w1 = clamp((250 * n1) / (n1 + n2), 44, 130);
    X.c1 = X.c0 + w1; X.h0 = X.c1 + 26; X.h1 = 542; X.b0 = 556; X.b1 = 640; X.t0 = 648;
    const pitch = Math.min(25, 160 / (t1 + t2 + t3 + 0.8));
    X.t1 = X.t0 + pitch * t1; X.i1 = X.t1 + (t2 ? 5 + pitch * t2 : 0); X.l0 = X.i1 + 9; X.l1 = X.l0 + pitch * t3; X.e = mixed ? 868 : 905;
    const oB = [rs - 3, rs * 0.87];
    const iB = [Math.min(hub, rs - 12), rs * 0.6];
    const oH = [rs * 0.76, rs * 0.67];
    const iH = [rs * 0.45, rs * 0.575];
    const grow = hw.lpt_growth ?? 1.35;
    const oT = [rs * 0.76, rs * 0.8];
    const oL = [rs * 0.84, Math.min(rs * 0.84 * grow, R * 0.8)];
    const iT = rs * 0.58;
    const iL = [rs * 0.58, rs * 0.56];
    const cowlTop = Math.min(Math.max(rs * 1.36, oL[1] + 9), R * 0.88);
    const D = mixed ? 930 : 655;
    const cowl = [[X.split, rs], [330, mix(rs, cowlTop, 0.6)], [520, cowlTop], [X.l1, Math.min(cowlTop, oL[1] + 9)], [X.e, oL[1] * 0.8 + 3]];
    const duct = mixed ? [[100, R + 6], [135, R - 3], [180, R + 1.5], [330, R + 1], [620, R * 0.97], [800, R * 0.93], [870, R * 0.86], [D, R * 0.68]] : [[100, R + 6], [135, R - 3], [180, R + 1.5], [330, R + 2], [520, R * 0.98], [D, R * 0.89]];
    const skin = mixed ? [[100, R + 6], [122, R + 20], [230, R + 28], [500, R + 24], [800, R + 6], [D, R * 0.68 + 2]] : [[100, R + 6], [122, R + 20], [230, R + 28], [420, R + 24], [D, R * 0.89 + 2]];
    const coreCase = [[X.c0 - 8, oB[0]], [X.c1, oB[1]], [X.h0, oH[0]], [X.h1, oH[1]], [X.b0 + 12, rs * 0.86], [X.b1 - 12, rs * 0.86], [X.t0, oT[0]], [X.t1, oT[1]], [X.l0, oL[0]], [X.l1, oL[1]], [X.e, oL[1] * 0.8]];
    const plug = [[X.l1, iL[1]], [X.l1 + 30, iL[1] * 0.96], [X.e, iL[1] * 0.6], [X.e + 48, 1]];
    const nose = [[X.fan - 44, 0], [X.fan - 38, hub * 0.42], [X.fan - 14, hub * 0.9], [X.fan, hub]];
    const lp = [5, 9];
    const ip = [11.5, 14.5];
    const hp = [three ? 17 : 13, three ? 20.5 : 17.5];
    const geared = !!hw.gear_ratio;
    const chord = clamp(2 * R * (hw.fan_chord ?? 0.18) * 0.5, 16, 34);
    const parts = [
      part('nacelle', 'Nacelle', null, 100, D, shape(skin, duct, 'skin') + shape([[168, R + 9], [262, R + 9]], [[168, R + 1.5], [262, R + 1.6]], 'cut'), shape(skin, duct, 'skin')),
      part('fan', 'Fan', 13, X.fan - 44, X.split - 6, `${line(`${curve(nose)}L${X.fan} 0Z`, 'disc')}${poly([[X.fan, hub], [X.fan + chord, hub * 0.98], [X.fan + chord * 0.8, R - 1], [X.fan + chord * 0.12, R - 1], [X.fan - 3, R * 0.62]], 'rotor')}${disc(X.fan + chord / 2, chord * 1.1, geared ? 14 : lp[1], hub)}${row(312, 9, mix(rs, cowlTop, 0.52), R + 1, false, 0.7)}`,
        `${line(`${curve(nose)}L${X.fan} 0Z`, 'block')}${poly([[X.fan, hub], [X.fan + chord, hub], [X.fan + chord * 0.8, R - 1], [X.fan + chord * 0.12, R - 1]], 'block')}`),
      ...(geared ? [part('gearbox', `Gearbox, ${(hw.gear_ratio).toFixed(1)} to 1`, null, 236, 262, `${box(236, 260, 12, 30, 'gear')}${line('M248 12L248 30M236 21L260 21', 'thin')}`, box(236, 260, 9, 30, 'block'))] : []),
      part(three ? 'ipc' : 'booster', three ? `IP compressor, ${n1}` : `Booster, ${n1}`, null, X.c0, X.c1, stages('compressor', X.c0, X.c1, n1, oB[0], oB[1], iB[0], iB[1], three ? ip[1] : 26) + (three ? '' : shape([[X.fan + chord, 30], [X.c0 + 14, 27]], [[X.fan + chord, 26], [X.c0 + 14, 24]], 'disc')), blockOf(X.c0, X.c1, oB[0], oB[1], iB[0], iB[1])),
      part('hpc', `HP compressor, ${n2}`, 3, X.h0, X.h1, stages('compressor', X.h0, X.h1, n2, oH[0], oH[1], iH[0], iH[1], hp[1]), blockOf(X.h0, X.h1, oH[0], oH[1], iH[0], iH[1])),
      part('burner', 'Combustor', 4, X.b0, X.b1, combustor(X.b0, X.b1, rs * 0.86, rs * 0.42), blockOf(X.b0, X.b1, rs * 0.84, rs * 0.76, rs * 0.42, rs * 0.55)),
      part('hpt', `HP turbine, ${t1}`, 45, X.t0, X.t1, stages('turbine', X.t0, X.t1, t1, oT[0], oT[1], iT, iT, hp[1]), blockOf(X.t0, X.t1, oT[0], oT[1], iT, iT)),
      ...(t2 ? [part('ipt', `IP turbine, ${t2}`, 45, X.t1 + 5, X.i1, stages('turbine', X.t1 + 5, X.i1, t2, oT[1] + 1, oL[0] - 1, iT, iT, ip[1]), blockOf(X.t1 + 5, X.i1, oT[1], oL[0], iT, iT))] : []),
      part('lpt', `LP turbine, ${t3}`, 5, X.l0, X.l1, stages('turbine', X.l0, X.l1, t3, oL[0], oL[1], iL[0], iL[1], lp[1]), blockOf(X.l0, X.l1, oL[0], oL[1], iL[0], iL[1])),
      part('nozzle', mixed ? 'Mixer and nozzle' : 'Core nozzle', 9, X.l1 + 4, mixed ? D : X.e + 48, `${line(`${curve(plug)}L${X.l1} 1Z`, 'liner')}${mixed ? line(`M${X.e - 34} ${f(oL[1] * 0.86)}L${X.e + 8} ${f(oL[1] * 1.12)}M${X.e - 34} ${f(oL[1] * 0.86)}L${X.e + 8} ${f(oL[1] * 0.62)}`, 'liner') : ''}`, `${line(`${curve(plug)}L${X.l1} 1Z`, 'block')}`),
    ];
    const frame = {
      detail: `${wall(coreCase, 3.6)}${shape(cowl, cowl.map(([x, r]) => [x, r - 2]), 'skin')}${box(three ? 200 : geared ? 262 : 200, X.l1 - 6, lp[0], lp[1], 'shaft lp')}${geared ? box(200, 236, lp[0], lp[1] + 3, 'shaft lp') : ''}${three ? box(X.c0 + 6, X.i1 - 4, ip[0], ip[1], 'shaft ip') : ''}${box(X.h0 + 4, X.t1 - 3, hp[0], hp[1], 'shaft hp')}`
        + `${bearing(three || geared ? 228 : 236, lp[1], lp[1] + 8)}${bearing(X.h0 - 8, hp[0] - 2, hp[1] + 4)}${bearing(X.l1 + 8, lp[0], lp[1] + 5)}`,
      block: `${wall(coreCase, 2.4, 'skin')}${shape(cowl, cowl.map(([x, r]) => [x, r - 2]), 'skin')}${box(200, X.l1, 5, 9, 'shaft lp')}${box(X.h0, X.t1, hp[0], hp[1], 'shaft hp')}`,
    };
    const third = input.third_stream ? line(`M330 ${f(mix(cowlTop, R, 0.62))}L${D - 40} ${f(mix(cowlTop, R * 0.89, 0.6))}`, 'liner') : '';
    frame.detail += third;
    frame.block += third;
    return {R: R + 28, end: Math.max(D, X.e + 48), parts, frame, stations: {0: 58, 2: X.fan - 10, 13: 330, 3: X.h1 + 7, 4: X.b1 + 4, 45: X.i1 + 5, 5: X.l1 + 5, 9: mixed ? D : X.e, 19: D, 29: D - 18},
      gas: [{of: [2, 3, 4, 45, 5, 9], outer: [[100, rs * 1.04], [X.fan, rs], [X.split, rs - 1], ...coreCase.slice(0, -1), [X.e, oL[1] * 0.8]], inner: [[100, 0], ...nose, [X.c0, iB[0]], [X.c1, iB[1]], [X.h0, iH[0]], [X.h1, iH[1]], [X.b0 + 12, rs * 0.42], [X.b1 - 12, rs * 0.46], [X.t0, iT], [X.l0, iL[0]], ...plug.slice(0, 3)]},
        {of: mixed ? [2, 13] : [2, 13, 19], outer: duct, inner: [[100, rs * 1.04], [X.fan, rs], [X.split, rs], ...cowl.slice(1).filter(([x]) => x < D), [D, mixed ? 2 : cowlTop]]}],
      made: `Splitter radius from the bypass ratio of ${bpr.toFixed(1)}`};
  };

  const turbojet = (input, hw) => {
    const ab = input.engine_variant === 'afterburning_turbojet' || input.use_afterburner;
    const n = hw.hpc ?? 9;
    const t = hw.hpt ?? 2;
    const o = 92;
    const hub = o * (hw.hub_tip ?? 0.45);
    const end = ab ? 930 : 800;
    const X = {c0: 212, c1: 440, b0: 452, b1: 566, t0: 574, t1: 574 + 27 * t};
    const cas = [[196, o], [X.c0, o], [X.c1, o * 0.84], [X.b0 + 14, o * 0.96], [X.b1 - 14, o * 0.96], [X.t0, o * 0.84], [X.t1, o * 0.92], [X.t1 + 40, o]];
    const pipe = ab ? [[X.t1 + 40, o], [840, o], [end, o * 0.64]] : [[X.t1 + 40, o], [700, o * 0.9], [end, o * 0.62]];
    const inlet = [[96, o * 0.92], [130, o * 0.86], [196, o]];
    const plug = [[X.t1, hub * 1.1], [X.t1 + 30, hub * 0.95], [X.t1 + 88, 1]];
    const nose = [[166, 0], [176, hub * 0.55], [X.c0, hub]];
    const sh = [8, 13];
    const flames = ab ? `${[0.36, 0.68].map((u) => line(`M${X.t1 + 88} ${f(o * u)}l12 6M${X.t1 + 88} ${f(o * u)}l12 -6`, 'liner')).join('')}${line(`M${X.t1 + 66} ${f(o)}L${X.t1 + 66} ${f(o * 0.25)}`, 'pipe')}${wall([[X.t1 + 100, o - 7], [836, o - 7]], 1.6, 'liner')}` : '';
    const parts = [
      part('inlet', 'Inlet', 2, 96, 206, shape([[96, o * 0.92], [116, o * 1.1], [196, o * 1.12]], inlet, 'skin'), shape([[96, o * 0.92], [116, o * 1.1], [196, o * 1.12]], inlet, 'skin')),
      part('hpc', `Compressor, ${n}`, 3, X.c0 - 46, X.c1, `${line(`${curve(nose)}L${X.c0} 0Z`, 'disc')}${stages('compressor', X.c0, X.c1, n, o, o * 0.84, hub, o * 0.7, sh[1])}`, `${line(`${curve(nose)}L${X.c0} 0Z`, 'block')}${blockOf(X.c0, X.c1, o, o * 0.84, hub, o * 0.7)}`),
      part('burner', 'Combustor', 4, X.b0, X.b1, combustor(X.b0, X.b1, o * 0.96, o * 0.42), blockOf(X.b0, X.b1, o * 0.92, o * 0.84, o * 0.42, o * 0.52)),
      part('hpt', `Turbine, ${t}`, 5, X.t0, X.t1, stages('turbine', X.t0, X.t1, t, o * 0.84, o * 0.92, o * 0.54, o * 0.5, sh[1]), blockOf(X.t0, X.t1, o * 0.84, o * 0.92, o * 0.54, o * 0.5)),
      ...(ab ? [part('reheat', 'Afterburner', 7, X.t1 + 44, 840, `${line(`${curve(plug)}L${X.t1} 1Z`, 'liner')}${flames}`, `${line(`${curve(plug)}L${X.t1} 1Z`, 'block')}${box(X.t1 + 100, 836, 2, o - 7, 'block')}`)] : []),
      part('nozzle', ab ? 'Variable nozzle' : 'Nozzle', 9, ab ? 842 : X.t1 + 44, end, `${ab ? wall([[842, o], [end, o * 0.64]], 5, 'cut') + line(`M842 ${o + 12}L${end - 26} ${f(o * 0.82 + 5)}`, 'pipe') : `${line(`${curve(plug)}L${X.t1} 1Z`, 'liner')}${wall(pipe, 3.4, 'cut')}`}`, wall(ab ? [[842, o], [end, o * 0.64]] : pipe, 4, 'block')),
    ];
    const frame = {detail: `${wall(cas, 4)}${ab ? wall([[X.t1 + 40, o], [842, o]], 4) : ''}${box(X.c0 - 8, X.t1 - 6, sh[0], sh[1], 'shaft hp')}${bearing(X.c0 - 6, sh[1], sh[1] + 8)}${bearing(X.b0 + 6, sh[1], sh[1] + 8)}${bearing(X.t1 + 6, sh[0], sh[1] + 4)}`, block: `${wall(cas, 3, 'skin')}${ab ? wall([[X.t1 + 40, o], [842, o]], 3, 'skin') : ''}${box(X.c0, X.t1, sh[0], sh[1], 'shaft hp')}`};
    return {R: o + 14, end, parts, frame, stations: {0: 58, 2: 202, 3: X.c1 + 6, 4: X.b1 + 4, 5: X.t1 + 6, 7: 842, 9: end}, gas: [{of: [2, 3, 4, 5, 7, 9], outer: [...inlet, ...cas.slice(1), ...pipe.slice(1)], inner: [[96, 0], [166, 0], ...nose.slice(1), [X.c1, o * 0.7], [X.b0 + 14, o * 0.42], [X.b1 - 14, o * 0.45], [X.t0, o * 0.54], ...plug, [end, 0.5]]}], made: 'One shaft'};
  };

  const turboprop = (input, hw) => {
    const [n, c, t, p] = [hw.axial ?? 3, hw.centrifugal ?? 1, hw.hpt ?? 1, hw.pt ?? 2];
    const o = 58;
    const X = {i0: 236, c0: 288, c1: 288 + 22 * n, b0: 430, b1: 540, t0: 548};
    X.t1 = X.t0 + 26 * t; X.p0 = X.t1 + 14; X.p1 = X.p0 + 27 * p;
    const end = X.p1 + 130;
    const I = c ? X.c1 + 42 : X.c1;
    const cas = [[X.i0, o * 1.1], [X.c0, o], [X.c1, o * 0.82], [X.c1 + 24, o * 0.95], [I, o * 1.36], [X.b0, o * 1.36], [X.b1 - 14, o * 1.3], [X.t0, o * 0.98], [X.p1, o * 1.2], [end, o * 0.98]];
    const plug = [[X.p1, o * 0.62], [X.p1 + 26, o * 0.55], [X.p1 + 90, 1]];
    const parts = [
      part('prop', `Propeller, ${hw.prop_blades ?? 6} blades`, null, 78, 130, `${line(`${curve([[78, 0], [88, 16], [112, 25], [132, 27]])}L132 0Z`, 'disc')}${line('M100 24C96 60 97 120 104 168L112 168C117 120 116 60 113 25Z', 'rotor')}`, `${line(`${curve([[78, 0], [88, 16], [112, 25], [132, 27]])}L132 0Z`, 'block')}${line('M100 24C96 60 97 120 104 168L112 168C117 120 116 60 113 25Z', 'block')}`),
      part('gearbox', 'Reduction gearbox', null, 140, 224, `${wall([[136, 30], [150, 46], [214, 46], [230, 24]], 3.4)}${box(152, 164, 12, 40, 'gear')}${box(176, 188, 9, 24, 'gear')}${box(176, 188, 26, 42, 'gear')}${box(132, 158, 4, 10, 'shaft lp')}`, box(140, 224, 10, 46, 'block')),
      part('inlet', 'Inlet', 2, X.i0, X.c0, line(`M${X.i0 + 26} 26L${X.i0 + 34} ${f(o * 1.04)}`, 'stator'), ''),
      part('hpc', `Compressor, ${n} axial${c ? ` and ${c} centrifugal` : ''}`, 3, X.c0, I + 8, `${stages('compressor', X.c0, X.c1, n, o, o * 0.82, o * 0.5, o * 0.58, 18)}${c ? `${line(`M${X.c1 + 3} ${f(o * 0.56)}C${X.c1 + 20} ${f(o * 0.58)} ${I - 14} ${f(o * 0.7)} ${I - 8} ${f(o * 1.2)}L${I - 17} ${f(o * 1.2)}C${I - 22} ${f(o * 0.98)} ${X.c1 + 14} ${f(o * 0.86)} ${X.c1 + 3} ${f(o * 0.8)}Z`, 'rotor')}${poly([[X.c1 + 3, 18], [I - 3, 18], [I - 3, o * 1.12], [I - 8, o * 1.12], [X.c1 + 3, o * 0.54]], 'disc')}${row(I + 2, 6, o * 1.22, o * 1.35, false)}` : ''}`, blockOf(X.c0, I, o, o * 1.3, o * 0.5, o * 0.6)),
      part('burner', 'Combustor', 4, X.b0, X.b1, combustor(X.b0 - 8, X.b1, o * 1.34, o * 0.6), blockOf(X.b0, X.b1, o * 1.28, o * 0.98, o * 0.6, o * 0.66)),
      part('hpt', `Gas generator turbine, ${t}`, 45, X.t0, X.t1, stages('turbine', X.t0, X.t1, t, o * 0.98, o * 1.04, o * 0.66, o * 0.66, 18), blockOf(X.t0, X.t1, o * 0.98, o * 1.04, o * 0.66, o * 0.66)),
      part('pt', `Power turbine, ${p}`, 5, X.p0, X.p1, stages('turbine', X.p0, X.p1, p, o * 1.08, o * 1.2, o * 0.65, o * 0.62, 9), blockOf(X.p0, X.p1, o * 1.08, o * 1.2, o * 0.65, o * 0.62)),
      part('nozzle', 'Exhaust', 9, X.p1 + 4, end, line(`${curve(plug)}L${X.p1} 1Z`, 'liner'), line(`${curve(plug)}L${X.p1} 1Z`, 'block')),
    ];
    const frame = {detail: `${wall(cas, 3.6)}${box(182, X.p1 - 6, 4, 8, 'shaft lp')}${box(X.c0 - 4, X.t1 - 4, 12.5, 17, 'shaft hp')}${bearing(X.c0 - 10, 8, 17)}${bearing(X.b0 + 30, 17, 25)}${bearing(X.p1 + 8, 4, 13)}`, block: `${wall(cas, 2.4, 'skin')}${box(182, X.p1, 4, 8, 'shaft lp')}${box(X.c0, X.t1, 12.5, 17, 'shaft hp')}`};
    return {R: 172, end, parts, frame, stations: {0: 48, 2: X.c0 - 6, 3: I + 12, 4: X.b1 + 4, 45: X.t1 + 7, 5: X.p1 + 6, 9: end}, gas: [{of: [2, 3, 4, 45, 5, 9], outer: cas, inner: [[X.i0, 22], [X.c0, o * 0.5], [X.c1, o * 0.58], [I - 4, o * 1.12], [I + 4, o * 1.2], [X.b0, o * 0.62], [X.b1, o * 0.66], [X.p0, o * 0.65], ...plug, [end, 0.5]]}], made: 'Two shafts: a gas generator, and a free power turbine that drives the propeller'};
  };

  const ramjet = (input, hw) => {
    const o = 88;
    const end = 900;
    const spike = [[90, 0], [215, 50], [260, 56], [330, 46], [420, 1]];
    const inner = [[196, o * 0.86], [260, o * 0.9], [340, o], [690, o], [770, o * 0.56], [end, o * 0.84]];
    const outer = [[196, o * 0.86], [240, o * 1.06], [340, o * 1.12], [690, o * 1.12], [end, o * 0.88]];
    const g = hw.gutters ?? 2;
    const parts = [
      part('spike', 'Spike inlet', 2, 90, 300, `${line(`${curve(spike)}L90 0Z`, 'cut')}${line(`M90 0L196 ${f(o * 0.86)}`, 'shock')}${line(`M196 ${f(o * 0.86)}L236 54`, 'shock')}`, line(`${curve(spike)}L90 0Z`, 'block')),
      part('diffuser', 'Diffuser', 3, 300, 428, line(`M318 47L322 ${o}`, 'stator'), ''),
      part('burner', 'Combustor', 4, 430, 700, `${line(`M432 ${o}L432 14`, 'pipe')}${Array.from({length: g}, (_, k) => line(`M456 ${f((o * (k + 0.75)) / g)}l15 7M456 ${f((o * (k + 0.75)) / g)}l15 -7`, 'liner')).join('')}${wall([[475, o - 7], [686, o - 7]], 1.8, 'liner')}`, box(436, 690, 1, o - 3, 'block')),
      part('nozzle', 'Convergent-divergent nozzle', 9, 704, end, wall([[690, o], [770, o * 0.56], [end, o * 0.84]], 4, 'cut'), wall([[690, o], [770, o * 0.56], [end, o * 0.84]], 5, 'block')),
    ];
    return {R: o * 1.14, end, parts, frame: {detail: shape(outer, inner, 'skin') + wall(inner.slice(0, 4), 3.4), block: shape(outer, inner, 'skin')}, stations: {0: 58, 2: 262, 3: 428, 4: 696, 9: end}, gas: [{of: [2, 3, 4, 9], outer: inner, inner: [[196, 43], ...spike.slice(1), [690, 0.5], [end, 0.5]]}], made: 'No moving parts. Shock lines are illustrative'};
  };

  const scramjet = (input, hw) => {
    const end = 940;
    // two-dimensional: the body above, the cowl below, the vehicle's underside as inlet and nozzle. y runs down
    const under = [[90, 0], [250, 24], [410, 62], [700, 62], [780, 40], [end, 2]];
    const parts = [
      part('ramps', 'Compression ramps', 2, 90, 410, `${line('M90 0L402 96', 'shock')}${line('M250 24L402 96', 'shock')}`, ''),
      part('isolator', 'Isolator', 3, 412, 500, line('M412 96L432 62L452 96L472 62L492 96', 'shock'), box(414, 500, 62, 96, 'block')),
      part('burner', 'Supersonic combustor', 4, 502, 696, `${Array.from({length: Math.min(4, hw.struts ?? 3)}, (_, k) => poly([[512 + k * 34, 82], [528 + k * 34, 76], [528 + k * 34, 88]], 'rotor')).join('')}${line('M516 62L516 40L640 40', 'pipe')}`, box(504, 696, 62, 96, 'block')),
      part('nozzle', 'Expansion surface', 9, 702, end, '', ''),
    ];
    const body = `M90 0L250 24L410 62L700 62${curve([[700, 62], [780, 40], [end, 2]]).replace(/^M[^C]*/, '')}L${end - 30} -34C700 -52 330 -48 90 0Z`;
    const cowl = poly([[402, 96], [700, 96], [740, 101], [700, 108], [430, 108]], 'cut');
    return {R: 0, top: -58, low: 116, flat: true, end, parts, frame: {detail: line(body, 'cut') + cowl, block: line(body, 'skin') + cowl.replace('cut', 'skin')}, stations: {0: 58, 2: 408, 3: 501, 4: 700, 9: end}, gas: [{of: [2, 3, 4, 9], outer: [[402, 96], [700, 96], [740, 101], [end, 128]], inner: under.slice(2)}], made: 'Drawn from the side: this inlet and nozzle are flat, not round. Shock lines are illustrative'};
  };
  const BUILD = {turbofan, turbojet, turboprop, ramjet, scramjet};

  // ---------------------------------------------------------------- shading: matplotlib's inferno, which rises evenly in lightness
  const INFERNO = [[0, 0, 4], [31, 12, 72], [85, 15, 109], [136, 34, 106], [186, 54, 85], [227, 89, 51], [249, 140, 10], [249, 201, 50], [252, 255, 164]];
  const heat = (u) => {
    const k = clamp(u, 0, 1) * (INFERNO.length - 1);
    const i = Math.min(INFERNO.length - 2, Math.floor(k));
    return `rgb(${INFERNO[i].map((a, n) => Math.round(mix(a, INFERNO[i + 1][n], k - i))).join(',')})`;
  };
  const QUANTITY = {T: ['Total temperature', 'K', (s) => s.stagnation_temperature_K, 0, (v) => v], p: ['Total pressure', 'bar', (s) => s.stagnation_pressure_Pa / 1e5, 1, Math.log]};

  const STYLE = `
.sch text{font:500 11.5px var(--font-sans,Inter,system-ui,sans-serif);fill:var(--text-2,#aab2bd)}
.sch .skin{fill:rgba(170,190,215,.07);stroke:rgba(200,212,228,.62);stroke-width:.9}
.sch .cut{fill:url(#sch-hatch);stroke:rgba(214,224,238,.85);stroke-width:.9}
.sch .liner{fill:none;stroke:#d9b48a;stroke-width:1.3}.sch path.liner[d$="Z"]{fill:rgba(217,180,138,.16)}
.sch .rotor{fill:#8cb8e8;stroke:#0a0d12;stroke-width:.4}.sch .stator{fill:rgba(12,16,22,.6);stroke:#a9bdd4;stroke-width:.8}
.sch .disc{fill:url(#sch-cross);stroke:rgba(190,204,222,.7);stroke-width:.7}.sch .shaft{stroke:#0a0d12;stroke-width:.5}
.sch .lp{fill:#7f95ad}.sch .ip{fill:#9fa8c8}.sch .hp{fill:#c4ccd8}.sch .bearing{fill:var(--surface,#0b0e13);stroke:#dfe6ef;stroke-width:.7}
.sch .gear{fill:url(#sch-gear);stroke:#dfe6ef;stroke-width:.8}.sch .pipe{fill:none;stroke:#8fbf9f;stroke-width:1.3}.sch .spray{fill:none;stroke:#8fbf9f;stroke-width:.6;stroke-dasharray:2 2}
.sch .thin,.sch .hole{fill:none;stroke:#dfe6ef;stroke-width:.6}.sch .shock{fill:none;stroke:#c9d3e0;stroke-width:.8;stroke-dasharray:5 3}
.sch .block{fill:rgba(140,184,232,.2);stroke:#a9c6e6;stroke-width:1}
.sch .axis{stroke:rgba(200,212,228,.5);stroke-width:.7;stroke-dasharray:12 3 2 3}
.sch .hit{fill:transparent;stroke:none}.sch .part{cursor:pointer;outline:none}.sch .fixed{cursor:default}
.sch .lead{stroke:rgba(200,212,228,.34);stroke-width:.7;fill:none}.sch .name{text-anchor:middle}
.sch .part:hover .rotor,.sch .on .rotor{fill:#d4e6fb}.sch .on .block{fill:rgba(140,184,232,.5)}.sch .part:hover .block{fill:rgba(140,184,232,.32)}
.sch .mark{fill:none;stroke:#8cb8e8;stroke-width:1.2;opacity:0}.sch .on .mark,.sch .part:focus-visible .mark{opacity:1}
.sch .label.on text{fill:var(--text,#eef0f3)}.sch .label.on .lead{stroke:#8cb8e8}
.sch .st{cursor:pointer;outline:none}.sch .st line{stroke:rgba(200,212,228,.3);stroke-width:.8;stroke-dasharray:3 3}
.sch .st circle{fill:var(--surface,#0b0e13);stroke:rgba(200,212,228,.55)}.sch .st text{text-anchor:middle;font-variant-numeric:tabular-nums}
.sch .st.on line{stroke:#8cb8e8;stroke-dasharray:none}.sch .st.on circle{fill:#8cb8e8;stroke:#8cb8e8}.sch .st.on text{fill:#0a0d12}
.sch .st:focus-visible circle{stroke:#fff;stroke-width:2}.sch .st.ghost{cursor:default;opacity:.55}`;

  function draw(host, spec) {
    const hw = spec.hardware ?? {};
    const g = (BUILD[spec.family] ?? turbojet)(spec.input ?? {}, hw);
    const simple = spec.view === 'simple';
    const rows = Object.values(spec.table ?? {});
    const by = new Map(rows.map((s) => [Number(s.station), s]));
    const [top, low] = g.flat ? [-g.top, g.low] : [g.R, g.R];
    const CY = top + 58;
    const W = g.end + 56;
    const H = CY + low + 58;
    const Y = (r) => (g.flat ? CY + r : CY - r);
    const X0 = 26;

    // ---- shading between the solved stations; the colour between two of them is interpolated
    let defs = '';
    let gas = '';
    let scale = null;
    const Q = QUANTITY[spec.shade];
    if (Q && by.size) {
      const seen = [...new Set(g.gas.flatMap((q) => q.of))].filter((n) => by.has(n)).map((n) => Q[2](by.get(n))).filter((v) => isFinite(v) && v > 0);
      const [lo, hi] = [Math.min(...seen), Math.max(...seen)];
      const u = (v) => (hi > lo ? (Q[4](v) - Q[4](lo)) / (Q[4](hi) - Q[4](lo)) : 0.5) * 0.86 + 0.1;
      scale = {name: Q[0], unit: Q[1], lo: lo.toFixed(Q[3]), hi: hi.toFixed(Q[3]), css: `linear-gradient(90deg,${Array.from({length: 9}, (_, i) => heat(0.1 + (0.86 * i) / 8)).join(',')})`, log: spec.shade === 'p'};
      g.gas.forEach((q, i) => {
        const at = q.of.filter((n) => by.has(n)).map((n) => [g.stations[n], Q[2](by.get(n))]);
        if (at.length < 2) return;
        const [a, b] = [at[0][0], at.at(-1)[0]];
        defs += `<linearGradient id="sch-g${i}" gradientUnits="userSpaceOnUse" x1="${a}" x2="${b}" y1="0" y2="0">${at.map(([x, v]) => `<stop offset="${((x - a) / (b - a)).toFixed(4)}" stop-color="${heat(u(v))}"/>`).join('')}</linearGradient>`;
        gas += `<path fill="url(#sch-g${i})" opacity=".82" d="${curve(q.outer)}${curve([...q.inner].reverse(), 'L')}Z"/>`;
      });
    } else gas = g.gas.map((q) => `<path fill="rgba(140,184,232,.05)" d="${curve(q.outer)}${curve([...q.inner].reverse(), 'L')}Z"/>`).join('');

    const half = (first) => {
      const body = g.parts.map((p) => {
        const inside = simple ? p.block : p.detail;
        if (!inside) return '';
        const pick = p.n != null && (!by.size || by.has(p.n));
        return `<g class="part${pick ? '' : ' fixed'}" data-part="${p.id}"${pick ? ` data-n="${p.n}"` : ''}${first && pick ? ` tabindex="0" role="button" aria-label="${esc(p.label)}, delivers to station ${p.n}"` : ''}><title>${esc(p.label)}</title>${inside}</g>`;
      }).join('');
      return `${gas}${simple ? g.frame.block : g.frame.detail}${body}`;
    };
    // names above, spread so they never touch; each keeps a line to its part
    const named = g.parts.filter((p) => p.id !== 'nacelle').map((p) => ({p, x: (p.x0 + p.x1) / 2, w: p.label.length * 6 + 12})).sort((a, b) => a.x - b.x);
    const levels = [-Infinity, -Infinity];
    let labels = '';
    for (const q of named) {
      const l = levels[0] <= q.x - q.w / 2 ? 0 : levels[1] <= q.x - q.w / 2 ? 1 : levels[0] <= levels[1] ? 0 : 1;
      const x = clamp(Math.max(q.x, levels[l] + q.w / 2), X0 + q.w / 2, W - q.w / 2);
      levels[l] = x + q.w / 2;
      const y = 34 - l * 17;
      labels += `<g class="label" data-part="${q.p.id}"${q.p.n != null ? ` data-n="${q.p.n}"` : ''}><text class="name" x="${f(x)}" y="${y}">${esc(q.p.label)}</text><path class="lead" d="M${f(x)} ${y + 5}L${f(q.x)} ${f(CY - top + (g.flat ? 40 : 14))}"/></g>`;
    }
    // stations below, on two levels where they crowd
    const ST = Object.entries(g.stations).map(([n, x]) => [Number(n), x]).filter(([n]) => (by.size ? by.has(n) : ![7, 19, 29].includes(n) || spec.family === 'turbofan')).sort((a, b) => a[1] - b[1]);
    let last = [-99, -99];
    const tags = ST.map(([n, x]) => {
      const l = x - last[0] >= 26 ? 0 : 1;
      last[l] = x;
      const y = CY + low + 22 + l * 25;
      const s = by.get(n);
      return `<g class="st${n === 0 ? '' : ''}" data-n="${n}" tabindex="0" role="button" aria-label="Station ${n}${s ? `, ${esc(s.name)}` : ''}"><title>Station ${n}${s ? `, ${esc(s.name)}` : ''}</title><line x1="${x}" x2="${x}" y1="${CY - top - 4}" y2="${y - 11}"/><circle cx="${x}" cy="${y}" r="11"/><text x="${x}" y="${y + 4}">${n}</text></g>`;
    }).join('');

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sch');
    svg.setAttribute('viewBox', `${X0 - 6} 0 ${W - X0 + 6} ${H}`);
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', `Section of a ${spec.family}${spec.name ? `, ${spec.name}` : ''}, representative geometry`);
    svg.innerHTML = `<style>${STYLE}</style><defs>
      <pattern id="sch-hatch" width="4.4" height="4.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4.4" height="4.4" fill="rgba(140,160,185,.16)"/><line x1="0" y1="0" x2="0" y2="4.4" stroke="rgba(214,224,238,.75)" stroke-width="1"/></pattern>
      <pattern id="sch-cross" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="5" height="5" fill="rgba(120,138,162,.34)"/><line x1="0" y1="0" x2="0" y2="5" stroke="rgba(200,212,228,.5)" stroke-width=".8"/></pattern>
      <pattern id="sch-gear" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="rgba(150,170,195,.3)"/><line x1="0" y1="0" x2="4" y2="0" stroke="#dfe6ef" stroke-width="1.2"/></pattern>${defs}</defs>`
      + (g.flat ? `<g transform="translate(0 ${CY})">${half(true)}</g>` : `<g transform="translate(0 ${CY}) scale(1 -1)">${half(true)}</g><g transform="translate(0 ${CY})" aria-hidden="true">${half(false)}</g><line class="axis" x1="70" x2="${W - 14}" y1="${CY}" y2="${CY}"/>`)
      + labels + tags;
    // one area per part to point at, as large as the part
    for (const q of svg.querySelectorAll('.part')) q.dataset.n && q.addEventListener('click', () => spec.onPick?.(Number(q.dataset.n), q.dataset.part));
    for (const q of svg.querySelectorAll('.st,.label[data-n]')) q.addEventListener('click', () => spec.onPick?.(Number(q.dataset.n), q.dataset.part));
    svg.addEventListener('keydown', (e) => {
      const q = e.target.closest?.('[data-n]');
      if (!q) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        spec.onPick?.(Number(q.dataset.n), q.dataset.part);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const all = [...svg.querySelectorAll('.st')];
        const i = q.matches('.st') ? all.indexOf(q) : all.findIndex((s) => s.dataset.n === q.dataset.n);
        const to = all[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, all.length - 1)];
        e.preventDefault();
        to.focus();
        spec.onPick?.(Number(to.dataset.n));
      }
    });
    host.replaceChildren(svg);
    const pick = (n) => svg.querySelectorAll('[data-n]').forEach((q) => q.classList.toggle('on', Number(q.dataset.n) === Number(n)));
    pick(spec.station);
    return {svg, pick, scale, note: g.made, typical: !spec.hardware, staged: !/^(ram|scram)jet$/.test(spec.family)};
  }
  /** the drawing as a file of its own: the page's colours written in */
  const toFile = (svg) => {
    const c = svg.cloneNode(true);
    const css = getComputedStyle(svg);
    c.setAttribute('xmlns', NS);
    const [x, y, w, h] = c.getAttribute('viewBox').split(' ');
    c.setAttribute('width', w);
    c.setAttribute('height', h);
    c.insertAdjacentHTML('afterbegin', `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${css.getPropertyValue('--bg').trim() || '#07090c'}"/>`);
    return new XMLSerializer().serializeToString(c).replace(/var\((--[\w-]+),([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (m, k, d) => css.getPropertyValue(k).trim().replace(/"/g, "'") || d);
  };
  window.DASSchematic = {draw, toFile, heat, FAMILIES: Object.keys(BUILD)};
})();
