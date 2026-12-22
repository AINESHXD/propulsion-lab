// The solid, hybrid and electric motors as the engine model the shared stage and inspection tools expect: one root at
// display size, parts grouped into layers, a pose for each instant, and the way it opens. The builders in motors.js
// work in metres with the axis on z, forward end toward +z, and are not changed by anything here.
import * as THREE from 'three';
import {buildElectric, buildHybrid, buildSolid, materials} from './motors.js';

export const LAYERS = [
  {id: 'casing', name: 'Case and nozzle'},
  {id: 'grain', name: 'Grain'},
  {id: 'feed', name: 'Oxidiser feed'},
  {id: 'thruster', name: 'Thruster'},
  {id: 'plume', name: 'Exhaust'},
  {id: 'stand', name: 'Test stand'},
];
const LAYER = {case: 'casing', nozzle: 'casing', throat: 'casing', grain: 'grain', tank: 'feed', valve: 'feed', injector: 'feed', plume: 'plume', beam: 'plume',
  stand: 'stand', cradle: 'stand', wall: 'stand', loadcell: 'stand', tstand: 'stand'};
export const layerOf = (id) => LAYER[id.replace(/-\d+$/, '')] ?? 'thruster';
const LONG = 1.6;                                                    // every motor is shown at this length

/** M: {kind, preset, res, cut: 'cutaway' | 'solid'} */
export function buildMotor(M) {
  const make = {solid: buildSolid, hybrid: buildHybrid, electric: buildElectric}[M.kind];
  const m = make(M.preset, M.res, materials(), M.cut !== 'solid');
  const root = new THREE.Group();
  const layers = Object.fromEntries(LAYERS.map((l) => [l.id, new THREE.Group()]));
  // the stand comes as loose meshes: gather each of its parts into one
  const parts = {};
  for (const o of [...m.root.children]) {
    if (o.userData.pick) {
      layers[layerOf(o.userData.pick.id)].add(o);
      continue;
    }
    const meshes = [];
    o.traverse((x) => x.isMesh && meshes.push(x));
    for (const x of meshes) {
      const id = x.userData.part;
      if (!parts[id]) {
        parts[id] = new THREE.Group();
        parts[id].userData.pick = {id};
        o.add(parts[id]);
      }
      parts[id].add(x);
    }
    layers.stand.add(o);
  }
  m.root.add(...Object.values(layers));
  // electric thrusters are built firing toward +z: turn them so every motor fires the same way
  if (M.kind === 'electric') m.root.rotation.y = Math.PI;
  root.add(m.root);
  const glowers = [];
  const flames = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.spark) {
      glowers.push(o);
      flames.push(o.material);
    }
    if (!o.material.isShaderMaterial) o.castShadow = o.receiveShadow = true;
  });
  const boxOf = (...ids) => {
    root.updateMatrixWorld(true);
    const b = new THREE.Box3();
    for (const id of ids) b.expandByObject(layers[id]);
    return b;
  };
  const size = boxOf('casing', 'grain', 'feed', 'thruster', 'stand').getSize(new THREE.Vector3());
  const scale = LONG / Math.max(size.z, size.x * 2.2, 1e-6);
  root.scale.setScalar(scale);
  M.pt = m.pose(0, 0);
  const HW = ['casing', 'grain', 'feed', 'thruster'];
  const explodeFit = (() => {
    const r0 = boxOf(...HW, 'stand').getSize(new THREE.Vector3()).length() / 2;
    m.explode(1);
    const b = boxOf(...HW);
    m.explode(0);
    root.updateMatrixWorld(true);
    const radius = b.getSize(new THREE.Vector3()).length() / 2;
    return {center: b.getCenter(new THREE.Vector3()), radius, ratio: radius / r0};
  })();
  const setLayer = (id, on) => (layers[id].visible = on);
  return {root, layers, glowers, scale, duration: m.duration, labels: m.labels, explodeFit,
    /** time: seconds into the burn; wall: seconds of viewing, which only stirs the plume */
    update: (time, {wall = 0} = {}) => (M.pt = m.pose(time, wall)),
    setCut: () => null, setLayer, setExplode: m.explode, explodable: m.moves, explodeHow: m.how,
    setGlowPass: (on) => flames.forEach((f) => (f.uniforms.uG.value = on ? (M.kind === 'electric' ? 0.14 : 0.3) : 1)),
    labelAt: (l) => {
      const p = m.labelAt(l);
      return p && layers[layerOf(l.part)].visible ? m.root.localToWorld(p) : null;
    },
    info: null, partInfo: (id) => m.info(id, M.pt)};
}
