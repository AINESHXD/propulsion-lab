import {buildEngine} from '../thrustlab-3d/engine.js';
import {makeRocket} from '../thrustlab-3d/kin.js';

export const model = ({engine, input, output}) => {
  const R = makeRocket(engine, input, output);
  R.cut = 'cutaway';
  const eng = buildEngine(R);
  eng.setLayer('flow', false);
  return {
    eng,
    hardware: ['casing', 'injector', 'rotor', 'gimbal'],
    reach: 1.6,
    tint: '#b9a4f5',
    pose(p, e) {
      eng.update(p * 0.02);
      eng.setExplode(e);
    },
    entry: {p: 0.1, lamp: 0.42, hide: ['stand', 'gimbal'], wide: {az: 2.2, el: 0.08, k: 0.68, sx: 0.2, sy: -0.07, dz: -0.1, e: 0}, narrow: {az: 2.2, el: 0.08, k: 0.85, sx: 0, sy: -0.19, dz: 0, e: 0}},
    wide: [
      {p: 0, az: 2.05, el: 0.16, k: 1.15, sx: 0.19, sy: 0, dz: 0, e: 0},
      {p: 0.45, az: 1.75, el: 0.14, k: 1.0, sx: 0.21, sy: 0, dz: 0, e: 0},
      {p: 1, az: 1.6, el: 0.16, k: 1.5, sx: 0.13, sy: 0, dz: 0, e: 0.85},
    ],
    narrow: [
      {p: 0, az: 2.05, el: 0.2, k: 1.05, sx: 0, sy: -0.16, dz: 0, e: 0},
      {p: 0.45, az: 1.75, el: 0.14, k: 0.98, sx: 0, sy: -0.2, dz: 0.2, e: 0},
      {p: 1, az: 1.6, el: 0.2, k: 1.6, sx: 0, sy: -0.16, dz: 0, e: 0.85},
    ],
  };
};
