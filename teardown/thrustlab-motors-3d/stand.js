// Horizontal static-test stands for the motors page, in motor space (metres, axis on z, y up, nozzle toward -z).
// A motor lies in saddle cradles strapped to a base frame, its forward end pushing through a load cell into a
// braced thrust wall, the way a horizontal static firing is set up. Proportions are drawn to suit each motor; none is
// a specific facility.
import * as THREE from 'three';

export function standMaterials() {
  const M = (o) => Object.assign(new THREE.MeshStandardMaterial(o), {userData: {alloy: 'Test stand'}});
  return {
    frame: M({color: '#5b6169', metalness: 0.55, roughness: 0.55, envMapIntensity: 0.55}),
    wall: M({color: '#474c53', metalness: 0.4, roughness: 0.7}),
    strap: M({color: '#2b2e33', metalness: 0.6, roughness: 0.45}),
    cell: M({color: '#aeb3ba', metalness: 0.8, roughness: 0.5, envMapIntensity: 0.35}),
    cable: M({color: '#c9a227', metalness: 0.1, roughness: 0.6}),
    concrete: M({color: '#3a3d42', metalness: 0, roughness: 0.95}),
  };
}

const box = (w, h, d, m) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.castShadow = b.receiveShadow = true;
  return b;
};

/** a saddle block under a cylinder of radius r at z, from the floor y0 up to just below the axis, with a strap */
function cradle(r, z, y0, M) {
  const g = new THREE.Group();
  const w = 0.95 * r;
  const yTop = -0.45 * r;
  const xa = Math.sqrt(r * r - yTop * yTop);
  const s = new THREE.Shape();
  s.moveTo(-w, y0);
  s.lineTo(w, y0);
  s.lineTo(w, yTop);
  s.lineTo(Math.min(w, xa), yTop);
  s.absarc(0, 0, r, Math.atan2(yTop, xa), Math.atan2(yTop, -xa), true);
  s.lineTo(-w, yTop);
  s.closePath();
  const depth = Math.max(0.12 * r, 0.004);
  const geo = new THREE.ExtrudeGeometry(s, {depth, bevelEnabled: false, curveSegments: 24});
  geo.translate(0, 0, z - depth / 2);
  const block = new THREE.Mesh(geo, M.frame);
  block.castShadow = block.receiveShadow = true;
  block.userData.part = 'cradle';
  const strap = new THREE.Mesh(new THREE.TorusGeometry(r * 1.012, Math.max(0.012 * r, 0.0006), 8, 64), M.strap);
  strap.position.z = z;
  strap.userData.part = 'cradle';
  g.add(block, strap);
  return g;
}

/**
 * supports: [{z, r}] the radii and stations the motor rests on; zFwd: the forward-most point of the motor;
 * zAft: its aft-most hardware point. Returns {group, y0, labels}.
 */
export function horizontalStand({supports, zFwd, zAft, M}) {
  const group = new THREE.Group();
  const Rmax = Math.max(...supports.map((s) => s.r));
  const y0 = -1.55 * Rmax;                                          // floor level
  const cellL = 0.45 * Rmax, cellR = 0.22 * Rmax;
  const zWall = zFwd + cellL;
  const tW = 0.28 * Rmax;
  // base frame: two rails from behind the nozzle to the wall, cross members under each cradle
  const zA = zAft + 0.3 * Rmax, zB = zWall + tW;
  const railH = 0.14 * Rmax, railW = 0.16 * Rmax;
  for (const x of [-0.75 * Rmax, 0.75 * Rmax]) {
    const rail = box(railW, railH, zB - zA, M.frame);
    rail.position.set(x, y0 + railH / 2, (zA + zB) / 2);
    group.add(rail);
  }
  for (const s of supports) {
    const c = box(1.7 * Rmax, railH * 0.8, 0.2 * s.r, M.frame);
    c.position.set(0, y0 + railH * 0.4, s.z);
    group.add(c, cradle(s.r, s.z, y0 + railH, M));
  }
  // thrust wall, braced behind (on the forward side, away from the motor)
  const wallH = 2.9 * Rmax;
  const wall = box(2.4 * Rmax, wallH, tW, M.wall);
  wall.position.set(0, y0 + wallH / 2, zWall + tW / 2);
  group.add(wall);
  const walls = [wall];
  const braceL = 1.6 * Rmax;
  for (const x of [-0.9 * Rmax, 0.9 * Rmax]) {
    const b = box(0.16 * Rmax, Math.hypot(wallH * 0.8, braceL), 0.16 * Rmax, M.frame);
    b.position.set(x, y0 + wallH * 0.4, zWall + tW + braceL / 2);
    b.rotation.x = -Math.atan2(braceL, wallH * 0.8);
    group.add(b);
    walls.push(b);
  }
  const pad = box(2.8 * Rmax, 0.1 * Rmax, braceL + tW + 0.4 * Rmax, M.concrete);
  pad.position.set(0, y0 + 0.05 * Rmax - 0.1 * Rmax, zWall + (braceL + tW) / 2);
  group.add(pad);
  walls.push(pad);
  // load cell between the forward closure and the wall, with its signal cable
  const cell = new THREE.Mesh(new THREE.CylinderGeometry(cellR, cellR, cellL * 0.7, 32), M.cell);
  cell.rotation.x = Math.PI / 2;
  cell.position.z = zFwd + cellL / 2;
  cell.castShadow = true;
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(cellR * 1.6, cellR * 1.6, cellL * 0.15, 32), M.strap);
  plate.rotation.x = Math.PI / 2;
  plate.position.z = zFwd + cellL * 0.075;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(cellR, 0, zFwd + cellL / 2), new THREE.Vector3(cellR * 2.5, -0.3 * Rmax, zFwd + cellL * 0.4),
    new THREE.Vector3(cellR * 3.5, y0 + 0.05 * Rmax, zFwd - 0.3 * Rmax), new THREE.Vector3(cellR * 3.5, y0 + 0.02 * Rmax, zA),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, Math.max(0.018 * Rmax, 0.0005), 6), M.cable);
  group.add(cell, plate, cable);
  // inspector ids: the cradle blocks and straps, the load cell, the wall and its braces; the rest is the frame
  group.traverse((o) => o.isMesh && (o.userData.part ??= 'stand'));
  for (const o of [cell, plate, cable]) o.userData.part = 'loadcell';
  for (const o of walls) o.userData.part = 'wall';
  return {
    group, y0,
    labels: [
      {name: 'Thrust wall', at: new THREE.Vector3(0, y0 + wallH * 0.92, zWall + tW / 2), part: 'wall'},
      {name: 'Load cell', at: new THREE.Vector3(0, cellR, zFwd + cellL / 2), part: 'loadcell'},
      {name: 'Cradle', at: new THREE.Vector3(0.95 * supports[0].r, y0 + railH + 0.4 * Rmax, supports[0].z), part: 'cradle'},
    ],
  };
}

/** a pedestal thrust stand behind an electric thruster whose back face is at zBack and outer radius is r */
export function pedestalStand({r, zBack, M}) {
  const group = new THREE.Group();
  const y0 = -2.2 * r;
  const plate = box(1.25 * r, 1.25 * r, 0.1 * r, M.wall);
  plate.position.set(0, 0, zBack - 0.06 * r);
  const col = box(0.3 * r, -y0 - 0.6 * r, 0.3 * r, M.frame);
  col.position.set(0, (y0 - 0.6 * r) / 2, zBack - 0.45 * r);
  const arm = box(0.3 * r, 0.3 * r, 0.45 * r, M.frame);
  arm.position.set(0, -0.6 * r, zBack - 0.3 * r);
  const base = box(1.8 * r, 0.12 * r, 1.6 * r, M.frame);
  base.position.set(0, y0 + 0.06 * r, zBack - 0.4 * r);
  group.add(plate, col, arm, base);
  return {group, y0, labels: [{name: 'Thrust stand', at: new THREE.Vector3(0, y0 + 0.5 * r, zBack - 0.4 * r)}]};
}
