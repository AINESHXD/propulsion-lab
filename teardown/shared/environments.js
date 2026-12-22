// Lighting environments shared by the JetLab and PistonLab 3D viewers. Each is a small scene of emissive cards and
// surfaces rendered into a PMREM environment map, so its light sources carry real dynamic range (soft boxes and strip
// lights well above 1.0) and metal reflects long, clean highlights from them. The visible backdrop stays a dark
// gradient so the interface reads over it; each environment tints it to match.
//
// Light units: the environment's emitters are in relative radiance (the studio's key soft box is 5.5); the directional
// key light is in three's physically based units at exposure 1.3 under AgX. One exposure model for all of them.
import * as THREE from 'three';

const card = (s, w, h, pos, I, color = '#ffffff', look = new THREE.Vector3()) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(I), side: THREE.DoubleSide}));
  m.position.copy(pos);
  m.lookAt(look);
  s.add(m);
  return m;
};
const dome = (s, color, r = 10) => s.add(new THREE.Mesh(new THREE.SphereGeometry(r, 48, 24), new THREE.MeshBasicMaterial({color, side: THREE.BackSide})));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// The first five are the lighting presets of the inspection tools. 'plain' ones are for looking at the hardware: glow
// and heat haze are switched off, so nothing is brighter or softer than the surface itself.
export const ENVIRONMENTS = {
  studio: {
    name: 'Studio',
    // a photo studio: mid-grey cyclorama (enough bounce that recesses never go to pure black), a large overhead soft
    // box, two tall strip boxes behind either side, a warm fill card, a floor bounce
    build() {
      const s = new THREE.Scene();
      dome(s, '#1d1f23');
      card(s, 7, 4.5, V(0.5, 7.5, 1.2), 5.5);
      card(s, 1.3, 7.5, V(-6.8, 2.2, -2.4), 4.2, '#f2f5ff');
      card(s, 1.3, 7.5, V(6.8, 2.2, -2.8), 3.6, '#e6eeff');
      card(s, 5.5, 2.4, V(2.5, 1.2, 7.2), 1.2, '#fff3e4');
      card(s, 14, 14, V(0, -6, 0), 0.12, '#d8d4cc');
      return s;
    },
    bg: ['#131418', '#0d0e11', '#08090b'],
    sun: {color: '#fff8ee', intensity: 2.6},
    hemi: 0.3,
    rim: {color: '#cfdcf0', intensity: 1.3},
  },
  inspection: {
    name: 'Inspection',
    // a white light tent: broad, even light from every side, so shape reads without hot spots or lost shadows
    plain: true,
    build() {
      const s = new THREE.Scene();
      dome(s, '#8d9196');
      card(s, 12, 12, V(0, 8, 0), 1.9);
      for (const [x, z] of [[-8, 0], [8, 0], [0, 8], [0, -8]]) card(s, 9, 6, V(x, 1.5, z), 1.15);
      card(s, 14, 14, V(0, -6, 0), 0.55);
      return s;
    },
    bg: ['#24272b', '#1c1f22', '#15171a'],
    sun: {color: '#ffffff', intensity: 1.1},
    hemi: 0.8,
    rim: {color: '#ffffff', intensity: 0.5},
  },
  contrast: {
    name: 'High contrast',
    // two hard strips in a black room: edges and surface errors stand out, recesses fall away
    plain: true,
    build() {
      const s = new THREE.Scene();
      dome(s, '#060708');
      card(s, 1.0, 9, V(-6, 3.5, 3), 11);
      card(s, 0.8, 9, V(6.5, 2, -3), 8);
      card(s, 6, 0.8, V(0, 8, 0), 9);
      return s;
    },
    bg: ['#0a0b0c', '#060708', '#030304'],
    sun: {color: '#ffffff', intensity: 3.4},
    hemi: 0.08,
    rim: {color: '#ffffff', intensity: 1.8},
  },
  neutral: {
    name: 'Neutral white',
    // white backdrop and floor, uncoloured light: for documents and print
    plain: true,
    light: true,
    build() {
      const s = new THREE.Scene();
      dome(s, '#8f9193');
      card(s, 9, 6, V(0.5, 7.5, 1.2), 1.9);
      card(s, 1.6, 8, V(-6.8, 2.2, -2.4), 1.8);
      card(s, 1.6, 8, V(6.8, 2.2, 2.8), 1.8);
      card(s, 14, 14, V(0, -6, 0), 0.8);
      return s;
    },
    bg: ['#f4f5f6', '#e9ebed', '#d9dcdf'],
    sun: {color: '#ffffff', intensity: 1.1},
    hemi: 0.5,
    rim: {color: '#ffffff', intensity: 0.4},
  },
  exhibition: {
    name: 'Dark exhibition',
    // one large soft box overhead in a dark hall, a thin cool edge light behind
    build() {
      const s = new THREE.Scene();
      dome(s, '#0b0c0e');
      card(s, 8, 3.2, V(0, 7.5, 0.5), 6.5, '#fffaf2');
      card(s, 0.7, 8, V(5.5, 2.5, -5.5), 6, '#cfe0ff');
      card(s, 14, 14, V(0, -6, 0), 0.05);
      return s;
    },
    bg: ['#0a0b0d', '#07080a', '#040506'],
    sun: {color: '#fff6e8', intensity: 2.0},
    hemi: 0.12,
    rim: {color: '#c3d6f5', intensity: 2.0},
  },
  testcell: {
    name: 'Test cell',
    // an engine test cell: bare concrete walls and floor, rows of cool fluorescent strips along the ceiling, a dark
    // steel gantry band, the bright mouth of the inlet stack at one end
    build() {
      const s = new THREE.Scene();
      dome(s, '#3d3c3a');
      card(s, 30, 30, V(0, -5, 0), 0.32, '#8e8b85');
      for (const x of [-3.2, 0, 3.2]) for (const z of [-6, -2, 2, 6]) card(s, 0.25, 3.2, V(x, 7, z), 9, '#e8f0ff');
      card(s, 30, 1.2, V(0, 3.5, -9), 0.04, '#202224');
      card(s, 5, 5, V(0, 2.5, 9.5), 2.4, '#dfe6ee');
      return s;
    },
    bg: ['#1c1d1e', '#141516', '#0d0e0f'],
    sun: {color: '#eef3ff', intensity: 2.0},
    hemi: 0.45,
    rim: {color: '#d6e2f2', intensity: 1.0},
  },
  hangar: {
    name: 'Hangar',
    // a maintenance hangar: a grid of round high-bay lights, a light painted floor that bounces a lot, dark far walls,
    // and daylight through the open door on one side
    build() {
      const s = new THREE.Scene();
      dome(s, '#24272a');
      card(s, 30, 30, V(0, -5, 0), 0.55, '#a7b0a8');
      for (const x of [-5, -1.7, 1.7, 5]) for (const z of [-5, -1.7, 1.7, 5]) {
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.45, 24), new THREE.MeshBasicMaterial({color: new THREE.Color('#fff4e2').multiplyScalar(14), side: THREE.DoubleSide}));
        m.position.set(x, 8, z);
        m.lookAt(0, 0, 0);
        s.add(m);
      }
      card(s, 12, 6, V(-9.5, 2, 0), 3.2, '#dfe8f5');
      return s;
    },
    bg: ['#1a1c1f', '#121416', '#0b0c0e'],
    sun: {color: '#fff2df', intensity: 2.2},
    hemi: 0.5,
    rim: {color: '#dce6f5', intensity: 1.1},
  },
  overcast: {
    name: 'Overcast',
    // outdoors under cloud: a bright sky dome brightest overhead, a grey horizon, dark tarmac; soft, shadowless light
    build() {
      const s = new THREE.Scene();
      const g = new THREE.SphereGeometry(10, 48, 24);
      const col = [];
      const c = new THREE.Color();
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) / 10;
        if (y >= 0) c.setRGB(1.0, 1.02, 1.06).multiplyScalar(1.1 + 1.4 * y);
        else c.set('#3b3c3c').multiplyScalar(0.6 + 0.4 * (1 + y));
        col.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.BackSide})));
      return s;
    },
    bg: ['#2a2f36', '#1b1e22', '#101214'],
    sun: {color: '#f4f6fa', intensity: 0.9},
    hemi: 0.9,
    rim: {color: '#e4eaf2', intensity: 0.4},
  },
};

/** a vertical gradient for the backdrop */
export function backdrop([top, mid, bottom]) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, top);
  gr.addColorStop(0.6, mid);
  gr.addColorStop(1, bottom);
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
