import {buildEngine} from '../jetlab-3d/engine.js';
import {makeJet} from '../jetlab-3d/kin.js';
import {DoubleSide, MeshNormalMaterial, NoBlending, Plane, Vector3} from 'three';

export const model = ({family, input, output, hardware}) => {
  const J = makeJet(family, input, output, hardware);
  J.cut = 'cutaway';
  const eng = buildEngine(J);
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
  // the accessory gearbox is drawn a little outside this nacelle's skin and would show through it from below
  for (const {layers} of [eng, lid]) {
    let box = null;
    layers.dress?.traverse((o) => o.userData.pick?.id === 'idg' && (box ??= o));
    if (!box) throw new Error('no accessory gearbox found to leave out');
    while (box.parent !== layers.dress) box = box.parent;
    box.removeFromParent();
  }
  const turn = (plane, u) => plane.normal.set(-Math.sin((u * Math.PI) / 2), Math.cos((u * Math.PI) / 2), 0);
  // the fan shaft turns half a revolution for each 1 of p; the core turns by its own solved speed
  const T = Math.PI / Math.abs(J.spools.lp.w);
  return {
    J,
    eng,
    lid: lid.root,
    lids,
    hardware: ['casing', 'nacelle', 'rotor', 'stand', 'gearbox'],
    /** open: 0 closed, 1 the whole quarter gone */
    open(u) {
      lid.root.visible = u < 0.999;
      turn(planes[0], Math.min(1, u / 0.62));
      turn(planes[1], Math.max(0, Math.min(1, (u - 0.38) / 0.62)));
    },
    pose(p, e) {
      eng.update(p * T);
      if (lid.root.visible) lid.update(p * T);
      eng.setExplode(e);
    },
    tint: '#a9ccf5',
  };
};
