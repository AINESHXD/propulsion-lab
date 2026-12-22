import {buildEngine} from '../pistonlab-3d/engine.js';
import {makeEngine} from '../pistonlab-3d/kin.js';

export const model = ({input, output, hardware}) => {
  const E = makeEngine(input, output, hardware);
  const eng = buildEngine(E);
  // the section plane starts clear of the front covers and works back to the first cylinder's centre
  const zf = eng.zFront + 2 * output.bore_m;
  const z1 = E.cyl[0].z ?? 0;
  eng.setCut('section', zf);
  const th0 = E.cyl[0].fire - 30;
  return {
    eng,
    hardware: ['block', 'rotating', 'head', 'intake', 'exhaust', 'lube', 'timing', 'accessory'],
    reach: 1.2,
    tint: '#eda775',
    pose(p, e) {
      eng.CLIP.constant = zf + (z1 - zf) * Math.min(1, p / 0.45);
      eng.update(th0 + 720 * p);
      eng.setExplode(e);
    },
    entry: {p: 0, hide: [], wide: {az: 0.5, el: 0.12, k: 0.52, sx: 0.23, sy: -0.05, dz: 0.1, e: 0}, narrow: {az: 0.5, el: 0.12, k: 0.8, sx: 0, sy: -0.18, dz: 0.1, e: 0}},
    wide: [
      {p: 0, az: 0.62, el: 0.24, k: 1.0, sx: 0.17, sy: 0, dz: 0, e: 0},
      {p: 0.5, az: 0.3, el: 0.12, k: 0.72, sx: 0.17, sy: 0, dz: 0.2, e: 0},
      {p: 1, az: 0.75, el: 0.24, k: 1.35, sx: 0.15, sy: 0, dz: 0, e: 0.7},
    ],
    narrow: [
      {p: 0, az: 0.62, el: 0.24, k: 1.0, sx: 0, sy: -0.16, dz: 0, e: 0},
      {p: 0.5, az: 0.3, el: 0.12, k: 0.8, sx: 0, sy: -0.16, dz: 0.2, e: 0},
      {p: 1, az: 0.75, el: 0.24, k: 1.45, sx: 0, sy: -0.16, dz: 0, e: 0.7},
    ],
  };
};
