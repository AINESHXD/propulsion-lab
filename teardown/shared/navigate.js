// Moving round the engine, shared by every 3D viewer: pan, fit and focus, the six standard views and an isometric,
// an orientation cube with the axes, and views saved per engine (camera, cuts, drawing mode, hidden parts, explode).
//
// h: {st, cam, camTo, K0, home(): {az, el}, takeOver, faces?: {front, back, left, right, top, bottom}, viewName(name)}
// cam and camTo are {az, el, k, target}: azimuth from +z toward +x, elevation, zoom (K0 frames the engine), centre.
import {Vector3} from 'three';

const UP = Math.PI / 2 - 1e-3;
export const STANDARD = {
  front: [0, 0], back: [Math.PI, 0], left: [Math.PI / 2, 0], right: [-Math.PI / 2, 0], top: [Math.PI / 2, UP], bottom: [Math.PI / 2, -UP],
  iso: [Math.PI / 4, Math.atan(Math.SQRT1_2)],
};
const FACES = {front: 'Front', back: 'Rear', left: 'Left', right: 'Right', top: 'Top', bottom: 'Under'};

export const NAV_CSS = `
.cube { position: absolute; width: 62px; height: 62px; perspective: 260px; pointer-events: none; }
.cube .c { position: absolute; inset: 9px; transform-style: preserve-3d; }
.cube button { position: absolute; inset: 0; display: grid; place-items: center; font: 500 10px/1 Inter, system-ui, sans-serif; color: rgba(244,244,245,.8); background: rgba(27,30,36,.92); border: 1px solid rgba(255,255,255,.2); border-radius: 2px; backface-visibility: hidden; pointer-events: auto; padding: 0; }
.cube button:hover, .cube button:focus-visible { background: #343943; color: #fff; }
.cube svg { position: absolute; inset: -14px; width: 90px; height: 90px; overflow: visible; }
.cube text { font: 500 9px Inter, sans-serif; text-anchor: middle; dominant-baseline: central; }
body.photo .cube, body.present .cube { display: none; }
`;

export function initNavigate(h) {
  const {st, cam, camTo} = h;
  const near = (az) => az + Math.round((cam.az - az) / (2 * Math.PI)) * 2 * Math.PI;
  const go = (az, el) => {
    h.takeOver();
    camTo.az = near(az);
    camTo.el = el;
    h.viewName?.('');
  };
  const aim = (p) => {
    camTo.target = p;
    if (p && !cam.target) cam.target = st.fit.center.clone();
  };
  const fit = () => {
    h.takeOver();
    camTo.target = null;
    camTo.k = h.K0;
  };
  const reset = () => {
    fit();
    const v = h.home();
    go(v.az, v.el);
  };
  const focus = (objs) => {
    if (!objs.length) return fit();
    h.takeOver();
    let lo = null;
    let hi = null;
    for (const o of objs) {
      const f = st.focusOf(o);
      const r = new Vector3(f.radius, f.radius, f.radius);
      lo = lo ? lo.min(f.center.clone().sub(r)) : f.center.clone().sub(r);
      hi = hi ? hi.max(f.center.clone().add(r)) : f.center.clone().add(r);
    }
    const c = lo.clone().add(hi).multiplyScalar(0.5);
    const r = objs.length > 1 ? hi.sub(lo).length() / 2 / Math.sqrt(3) : st.focusOf(objs[0]).radius;
    aim(c);
    camTo.k = Math.min(h.K0, Math.max(0.05, (r / st.fit.radius) * 1.5));
  };
  const right = new Vector3();
  const up = new Vector3();
  /** slide the view by dx, dy pixels, so the point under the cursor stays under it */
  const pan = (dx, dy) => {
    const at = camTo.target ?? cam.target ?? st.fit.center;
    const wpp = (2 * st.camera.position.distanceTo(cam.target ?? st.fit.center) * Math.tan((st.camera.fov * Math.PI) / 360)) / st.size.h;
    right.setFromMatrixColumn(st.camera.matrixWorld, 0);
    up.setFromMatrixColumn(st.camera.matrixWorld, 1);
    aim(at.clone().addScaledVector(right, -dx * wpp).addScaledVector(up, dy * wpp));
  };
  const wantsPan = (e) => e.buttons & 6 || (e.buttons & 1 && e.shiftKey);

  // ---------------------------------------------------------------- the cube
  const box = document.createElement('div');
  box.className = 'cube';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Standard views');
  const names = {...FACES, ...h.faces};
  const spin = {front: '', back: 'rotateY(180deg)', left: 'rotateY(90deg)', right: 'rotateY(-90deg)', top: 'rotateX(90deg)', bottom: 'rotateX(-90deg)'};
  box.innerHTML = `<svg aria-hidden="true"></svg><div class="c">${Object.entries(spin).map(([k, r]) => `<button data-v="${k}" aria-label="${names[k]} view" style="transform:${r} translateZ(22px)">${names[k]}</button>`).join('')}</div>`;
  box.onclick = (e) => {
    const k = e.target.dataset?.v;
    if (k) go(...STANDARD[k]);
  };
  const [svg, inner] = box.children;
  const AX = [['x', '#c97a72', new Vector3(1, 0, 0)], ['y', '#84ab7c', new Vector3(0, 1, 0)], ['z', '#7d9fce', new Vector3(0, 0, 1)]];
  const v = new Vector3();
  let last = '';
  const frame = (fa) => {
    const at = `${cam.az.toFixed(3)}|${cam.el.toFixed(3)}|${Math.round(fa.rt)}|${Math.round(fa.t)}`;
    if (at === last) return;
    last = at;
    box.style.right = `${Math.round(fa.rt) + 20}px`;
    box.style.top = `${Math.round(fa.t) + 18}px`;
    inner.style.transform = `rotateX(${-cam.el}rad) rotateY(${-cam.az}rad)`;
    svg.innerHTML = AX.map(([n, c, a]) => {
      v.copy(a).transformDirection(st.camera.matrixWorldInverse);
      const [x, y] = [45 + v.x * 37, 45 - v.y * 37];
      return `<line x1="45" y1="45" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${c}"/><text x="${(45 + v.x * 45).toFixed(1)}" y="${(45 - v.y * 45).toFixed(1)}" fill="${c}">${n.toUpperCase()}</text>`;
    }).join('');
    // from below, the floor would hide the engine
    for (const f of st.floor ?? []) f.material.visible = cam.el > -0.02;
  };
  return {go, fit, reset, focus, pan, wantsPan, aim, frame, box, names};
}
