import {buildEngine} from '../pistonlab-3d/engine.js';
import {makeEngine} from '../pistonlab-3d/kin.js';

export const model = ({input, output, hardware}) => {
  const E = makeEngine(input, output, hardware);
  const eng = buildEngine(E);
  // sectioned through the first cylinder's centre
  eng.setCut('section', E.cyl[0].z ?? 0);
  return {
    eng,
    hardware: ['block', 'rotating', 'head', 'intake', 'exhaust', 'lube', 'timing', 'accessory'],
    tint: '#eda775',
    /** th: crank angle of the sectioned cylinder, 0 at its firing top dead centre */
    turn: (th) => eng.update(E.cyl[0].fire + th),
    pose: () => eng.update(E.cyl[0].fire),
  };
};
