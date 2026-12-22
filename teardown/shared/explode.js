// How far each module has moved when the engine is pulled apart. A module is {g: its group, v: where it goes}; every
// move is along the engine's own axes, starts from the module's assembled place each time, and so cannot drift.
//   all    every module together
//   turn   one after another, the ones that travel furthest first, as a fitter would strip the engine
//   one    only the module that holds the selected part
const smooth = (u) => u * u * (3 - 2 * u);

export const newHow = () => ({mode: 'all', only: null});

export function shares(list, e, how) {
  if (how.mode === 'one') return list.map((x) => (x.g === how.only ? e : 0));
  if (how.mode !== 'turn' || list.length < 2) return list.map(() => e);
  const order = list.map((x, i) => [x.v.length(), i]).sort((a, b) => b[0] - a[0]);
  const u = [];
  order.forEach(([, i], r) => (u[i] = smooth(Math.min(1, Math.max(0, 3.5 * e - (2.5 * r) / (list.length - 1))))));
  return u;
}
/** the module that holds an object */
export const moduleOf = (list, o) => {
  for (let x = o; x; x = x.parent) if (list.some((m) => m.g === x && m.v.length() > 0)) return x;
  return null;
};
