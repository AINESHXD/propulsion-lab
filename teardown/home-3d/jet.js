import {buildEngine} from '../jetlab-3d/engine.js';
import {makeJet} from '../jetlab-3d/kin.js';
import {Box3, DoubleSide, MeshNormalMaterial, NoBlending, Plane, Vector3} from 'three';

export const model = ({family, input, output, hardware}) => {
  const J = makeJet(family, input, output, hardware);
  J.cut = 'cutaway';
  const eng = buildEngine(J);
  eng.setLayer('flow', false);
  // the quarter of the casings the cutaway leaves out, on two planes that turn about the axis: cowls first, then the core
  const J2 = makeJet(family, input, output, hardware);
  J2.cut = 'lid';
  const lid = buildEngine(J2);
  const lids = [];
  const planes = [new Plane(new Vector3(0, 1, 0), 0), new Plane(new Vector3(0, 1, 0), 0)];
  for (const [id, g] of Object.entries(lid.layers)) {
    if (!['nacelle', 'casing', 'stator', 'combustor', 'dress'].includes(id)) {
      g.removeFromParent();
      continue;
    }
    const plane = planes[id === 'nacelle' || id === 'dress' ? 0 : 1];
    const own = new Map();
    const shade = new MeshNormalMaterial({blending: NoBlending, side: DoubleSide, clippingPlanes: [plane]});
    g.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      if (!own.has(o.material)) own.set(o.material, Object.assign(o.material.clone(), {side: DoubleSide, clippingPlanes: [plane], clipShadows: true, userData: o.material.userData}));
      o.material = own.get(o.material);
      if (!o.material.transparent) lids.push([o, shade]);
    });
  }
  for (const o of lid.glowers) o.removeFromParent();
  eng.root.add(lid.root);
  const turn = (plane, u) => plane.normal.set(-Math.sin((u * Math.PI) / 2), Math.cos((u * Math.PI) / 2), 0);
  const at = (z, r) => new Vector3(r * Math.SQRT1_2, r * Math.SQRT1_2, z);
  const row = (kind) => J.modules.find((m) => m.kind === kind);
  const tip = (m, i) => at(m.stages.at(i).zr ?? m.stages.at(i).z, m.stages.at(i).rt);
  // the turbine inlet, as a share of the engine's own size from its middle (main.js frames in those units)
  const box = new Box3();
  for (const id of ['casing', 'nacelle', 'rotor']) box.expandByObject(eng.layers[id]);
  const hotZ = (row('hpt').z0 - box.getCenter(new Vector3()).z) / (box.getSize(new Vector3()).length() / 2);
  // the fan shaft turns half a revolution over the section; the core turns by its own solved speed
  const T = Math.PI / Math.abs(J.spools.lp.w);
  return {
    eng,
    lid: lid.root,
    lids,
    hardware: ['casing', 'nacelle', 'rotor', 'stand', 'gearbox'],
    reach: 1.6,
    /** open: 0 closed, 1 the whole quarter gone */
    open(u) {
      lid.root.visible = u < 0.999;
      turn(planes[0], Math.min(1, u / 0.62));
      turn(planes[1], Math.max(0, Math.min(1, (u - 0.38) / 0.62)));
    },
    // where each label of the page points
    marks: {fan: tip(row('fan'), 0), compressor: tip(row('hpc'), -1), combustor: tip(row('hpt'), 0), turbine: tip(row('lpt'), -1)},
    pose(p, e) {
      eng.update(p * T);
      if (lid.root.visible) lid.update(p * T);
      eng.setExplode(e);
    },
    tint: '#a9ccf5',
    entry: {p: 0.3, hide: ['stand'], wide: {az: 0.24, el: 0.03, k: 0.39, sx: 0.235, sy: -0.04, dz: 0.45, e: 0, o: 0}, narrow: {az: 0.24, el: 0.03, k: 0.5, sx: 0.05, sy: -0.18, dz: 0.45, e: 0, o: 0}},
    // the scroll story, one key for each chapter: head on, whole, opened, the hot section, apart. `o` opens the casing
    story: {
      wide: [
        {p: 0, az: 0.24, el: 0.03, k: 0.39, sx: 0.235, sy: -0.04, dz: 0.45, e: 0, o: 0},
        {p: 1, az: 0.8, el: 0.17, k: 0.8, sx: 0.19, sy: 0.02, dz: 0, e: 0, o: 0},
        {p: 2, az: 1.12, el: 0.27, k: 0.8, sx: 0.205, sy: 0.07, dz: 0, e: 0, o: 1},
        {p: 3, az: 1.02, el: 0.3, k: 0.34, sx: 0.24, sy: 0.02, dz: hotZ, e: 0, o: 1},
        {p: 4, az: 1.42, el: 0.2, k: 1.2, sx: 0.185, sy: 0, dz: 0, e: 0.75, o: 1},
      ],
      narrow: [
        {p: 0, az: 0.24, el: 0.03, k: 0.5, sx: 0.05, sy: -0.18, dz: 0.45, e: 0, o: 0},
        {p: 1, az: 0.8, el: 0.18, k: 0.92, sx: 0, sy: -0.2, dz: 0, e: 0, o: 0},
        {p: 2, az: 1.15, el: 0.27, k: 0.92, sx: -0.035, sy: -0.13, dz: 0, e: 0, o: 1},
        {p: 3, az: 1.05, el: 0.3, k: 0.38, sx: 0, sy: -0.2, dz: hotZ, e: 0, o: 1},
        {p: 4, az: 1.3, el: 0.24, k: 1.35, sx: 0, sy: -0.2, dz: 0, e: 0.75, o: 1},
      ],
    },
    // PropulsionLab: goes together again while the camera walks round to the exhaust
    wide: [
      {p: 0, az: 1.42, el: 0.2, k: 1.2, sx: 0.185, sy: 0, dz: 0, e: 0.75},
      {p: 1, az: 2.35, el: 0.12, k: 0.74, sx: 0.19, sy: 0, dz: -0.1, e: 0},
    ],
    narrow: [
      {p: 0, az: 1.3, el: 0.24, k: 1.35, sx: 0, sy: -0.2, dz: 0, e: 0.75},
      {p: 1, az: 2.3, el: 0.16, k: 0.92, sx: 0, sy: -0.18, dz: 0, e: 0},
    ],
  };
};
