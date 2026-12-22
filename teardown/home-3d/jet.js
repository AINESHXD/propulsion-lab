import {buildEngine} from '../jetlab-3d/engine.js';
import {makeJet} from '../jetlab-3d/kin.js';

export const model = ({family, input, output, hardware}) => {
  const J = makeJet(family, input, output, hardware);
  J.cut = 'cutaway';
  const eng = buildEngine(J);
  eng.setLayer('flow', false);
  // the fan shaft turns half a revolution over the section; the core turns by its own solved speed
  const T = Math.PI / Math.abs(J.spools.lp.w);
  return {
    eng,
    hardware: ['casing', 'nacelle', 'rotor', 'stand', 'gearbox'],
    reach: 1.6,
    pose(p, e) {
      eng.update(p * T);
      eng.setExplode(e);
    },
    entry: {p: 0.3, hide: ['stand'], wide: {az: 0.24, el: 0.03, k: 0.39, sx: 0.235, sy: -0.04, dz: 0.45, e: 0}, narrow: {az: 0.24, el: 0.03, k: 0.5, sx: 0.05, sy: -0.18, dz: 0.45, e: 0}},
    wide: [
      {p: 0, az: 0.86, el: 0.16, k: 0.98, sx: 0.2, sy: 0.02, dz: 0, e: 0},
      {p: 0.45, az: 1.05, el: 0.24, k: 0.84, sx: 0.2, sy: 0.02, dz: 0, e: 0},
      {p: 1, az: 1.42, el: 0.2, k: 1.3, sx: 0.17, sy: 0, dz: 0, e: 0.75},
    ],
    narrow: [
      {p: 0, az: 0.8, el: 0.18, k: 0.92, sx: 0, sy: -0.16, dz: 0, e: 0},
      {p: 0.45, az: 1.15, el: 0.2, k: 0.7, sx: 0, sy: -0.16, dz: -0.1, e: 0},
      {p: 1, az: 1.3, el: 0.24, k: 1.35, sx: 0, sy: -0.16, dz: 0, e: 0.75},
    ],
  };
};
