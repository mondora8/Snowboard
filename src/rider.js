// Procedural human snowboarder: skinned clothing, sculpted face, helmet, goggles,
// gloves, boots, bindings, board and a simulated scarf.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, lerp, damp, noise, rng } from './util.js';
import * as T from './textures.js';
import { bake, mergeStatic } from './merge.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

export const CHARACTERS = [
  { name: 'KAIA VOSS', tag: 'Alpine freerider from the northern fjords', skin: 0xe2ac8b, hair: 0x8a3b22, lips: 0xb4605c, jaw: 0.9, nose: 0.85, brow: 0.8, beard: 0, build: 0.94, helmetStyle: 0, victory: 0, crash: 0, art: 0,
    look: { jacket: '#11b9c9', pants: '#1b1f3b', helmet: '#e9f3ff', goggles: '#ff48c0', scarf: '#ff2f92', board: ['#10153a', '#2ff3ff'] } },
  { name: 'RUNE ADEYEMI', tag: 'Big-air specialist with no off switch', skin: 0x6b4330, hair: 0x14100f, lips: 0x70392f, jaw: 1.12, nose: 1.15, brow: 1.1, beard: 0.7, build: 1.07, helmetStyle: 1, victory: 1, crash: 1, art: 2,
    look: { jacket: '#e2572b', pants: '#23262e', helmet: '#15171f', goggles: '#35d8ff', scarf: '#ffd23f', board: ['#1a0d2e', '#ff6a2b'] } },
  { name: 'MIKA SOREN', tag: 'Rail technician from the night parks', skin: 0xf0c6a4, hair: 0x101522, lips: 0xbd6f70, jaw: 0.84, nose: 0.75, brow: 0.7, beard: 0, build: 0.9, helmetStyle: 2, victory: 2, crash: 2, art: 3,
    look: { jacket: '#7b3ff2', pants: '#d9def0', helmet: '#2a1250', goggles: '#8cffb0', scarf: '#2ff3ff', board: ['#2b0f5c', '#ff3fc8'] } },
  { name: 'TEO MARQUEZ', tag: 'Glacier guide who has seen the mountain move', skin: 0xbd8260, hair: 0x2c1a10, lips: 0x93504a, jaw: 1.06, nose: 1.0, brow: 1.0, beard: 1, build: 1.02, helmetStyle: 3, victory: 3, crash: 3, art: 1,
    look: { jacket: '#1f7a4d', pants: '#3a2a55', helmet: '#c22e3e', goggles: '#ffb030', scarf: '#e9f3ff', board: ['#052b24', '#b8ff5a'] } },
];

export const SWATCHES = {
  jacket: ['#11b9c9', '#e2572b', '#7b3ff2', '#1f7a4d', '#d81e6a', '#2452d6', '#e9eef8', '#14161c', '#f2c11f'],
  pants: ['#1b1f3b', '#23262e', '#d9def0', '#3a2a55', '#0f4c5c', '#6b1f3a', '#4a4f3a'],
  helmet: ['#e9f3ff', '#15171f', '#2a1250', '#c22e3e', '#11b9c9', '#f2c11f', '#ff3fc8'],
  goggles: ['#ff48c0', '#35d8ff', '#8cffb0', '#ffb030', '#b070ff', '#e8f6ff'],
  scarf: ['#ff2f92', '#ffd23f', '#2ff3ff', '#e9f3ff', '#8a4dff', '#ff4a3d'],
};

const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'armUL', 'armLL', 'handL', 'armUR', 'armLR', 'handR', 'legUL', 'legLL', 'footL', 'legUR', 'legLR', 'footR'];
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
// joints: each bone runs from joint a to joint b; `ref` picks which way it faces
const SEG = {
  pelvis: ['hip', 'waist', 'fHip'], spine: ['waist', 'ribs', 'fChest'], chest: ['ribs', 'neck', 'fChest'], neck: ['neck', 'headBase', 'fHead'], head: ['headBase', 'crown', 'fHead'],
  armUL: ['shL', 'elL', 'fChest'], armLL: ['elL', 'wrL', 'fChest'], handL: ['wrL', 'fiL', 'palmL'], armUR: ['shR', 'elR', 'fChest'], armLR: ['elR', 'wrR', 'fChest'], handR: ['wrR', 'fiR', 'palmR'],
  legUL: ['hipL', 'knL', 'fHip'], legLL: ['knL', 'anL', 'fFootL'], footL: ['anL', 'soleL', 'fFootL'], legUR: ['hipR', 'knR', 'fHip'], legLR: ['knR', 'anR', 'fFootR'], footR: ['anR', 'soleR', 'fFootR'],
};

const _x = V(), _y = V(), _z = V(), _m = new THREE.Matrix4();
function segMatrix(J, name, out) {
  const [a, b, f] = SEG[name];
  _y.subVectors(J[b], J[a]).normalize();
  // local X = facing direction (made orthogonal to the bone), Y = along the bone
  _x.copy(J[f]).addScaledVector(_y, -J[f].dot(_y));
  if (_x.lengthSq() < 1e-4) _x.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _x.normalize(); _z.crossVectors(_x, _y);
  return out.makeBasis(_x, _y, _z).setPosition(J[a]);
}

function bindPose(b) {
  const J = {
    hip: V(0, 0.93, 0), waist: V(0, 1.08, 0), ribs: V(0, 1.24, 0), neck: V(0, 1.47, 0), headBase: V(0, 1.55, 0), crown: V(0, 1.8, 0),
    hipL: V(0, 0.92, -0.1 * b), hipR: V(0, 0.92, 0.1 * b), knL: V(0.01, 0.52, -0.11), knR: V(0.01, 0.52, 0.11), anL: V(0, 0.12, -0.12), anR: V(0, 0.12, 0.12), soleL: V(0, 0, -0.12), soleR: V(0, 0, 0.12),
    shL: V(0, 1.42, -0.205 * b), shR: V(0, 1.42, 0.205 * b), elL: V(0, 1.14, -0.275 * b), elR: V(0, 1.14, 0.275 * b), wrL: V(0, 0.89, -0.31 * b), wrR: V(0, 0.89, 0.31 * b), fiL: V(0, 0.79, -0.32 * b), fiR: V(0, 0.79, 0.32 * b),
  };
  for (const k of ['fHip', 'fChest', 'fHead', 'fFootL', 'fFootR']) J[k] = V(1, 0, 0);
  J.palmL = V(1, 0, 0); J.palmR = V(1, 0, 0);
  return J;
}

// skinned tube through a list of rings {p, a (front-back), b (side), w:{bone:weight}}
function tube(rings, seg = 24, fold = 0.008, seed = 0) {
  const pos = [], uv = [], si = [], sw = [], idx = [];
  let len = 0;
  rings.forEach((r, i) => {
    if (i) len += r.p.distanceTo(rings[i - 1].p);
    const w = Object.entries(r.w).slice(0, 4);
    const tot = w.reduce((s, e) => s + e[1], 0);
    for (let j = 0; j <= seg; j++) {
      const t = (j / seg) * Math.PI * 2;
      const jj = j % seg;
      const k = 1 + (r.f ?? 0) * Math.sin(i * 2.2 + Math.sin(t * 3 + seed) * 2) + (noise(jj * 0.55 + seed, i * 0.6) - 0.5) * fold * 9;
      pos.push(r.p.x + Math.cos(t) * r.a * k, r.p.y, r.p.z + Math.sin(t) * r.b * k);
      uv.push(j / seg, len / 0.75);
      for (let q = 0; q < 4; q++) { si.push(w[q] ? B[w[q][0]] : 0); sw.push(w[q] ? w[q][1] / tot : 0); }
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, c = a + seg + 1;
    idx.push(a, c, a + 1, a + 1, c, c + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// interpolate key rings into a dense, smooth list
function dense(keys, step = 0.022) {
  const out = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const A = keys[i], Bk = keys[i + 1], n = Math.max(1, Math.round(A.p.distanceTo(Bk.p) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, w = {};
      for (const [name, v] of Object.entries(A.w)) w[name] = (w[name] || 0) + v * (1 - t);
      for (const [name, v] of Object.entries(Bk.w)) w[name] = (w[name] || 0) + v * t;
      out.push({ p: A.p.clone().lerp(Bk.p, t), a: lerp(A.a, Bk.a, t), b: lerp(A.b, Bk.b, t), f: lerp(A.f ?? 0, Bk.f ?? 0, t), w });
    }
  }
  out.push(keys.at(-1));
  return out;
}
const ring = (x, y, z, a, b, w, f) => ({ p: V(x, y, z), a, b, w, f });

function headGeometry(c) {
  const g = new THREE.SphereGeometry(0.1, 72, 56);
  const p = g.attributes.position, col = [];
  const skin = new THREE.Color(c.skin), lips = new THREE.Color(c.lips), hair = new THREE.Color(c.hair), red = new THREE.Color(0xc4605a), tmp = new THREE.Color();
  const bump = (y, z, y0, z0, ry, rz) => Math.exp(-(((y - y0) / ry) ** 2) - ((z - z0) / rz) ** 2);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i) * 1.22, z = p.getZ(i) * 0.9;
    const front = clamp(x / 0.1, 0, 1);
    if (y < -0.02) { const t = clamp((-y - 0.02) / 0.1, 0, 1); z *= 1 - t * (0.42 - (c.jaw - 1) * 0.6); if (x < 0) x *= 1 - t * 0.55; }
    x *= 0.97;
    if (x > 0) {
      x += front * (0.026 * c.nose * bump(y, z, -0.017, 0, 0.022, 0.009) + 0.012 * c.nose * bump(y, z, 0.008, 0, 0.035, 0.007)
        + 0.007 * bump(y, z, -0.022, 0.014, 0.008, 0.008) + 0.007 * bump(y, z, -0.022, -0.014, 0.008, 0.008)
        - 0.014 * (bump(y, z, 0.014, 0.033, 0.013, 0.017) + bump(y, z, 0.014, -0.033, 0.013, 0.017))
        + 0.007 * c.brow * bump(y, z, 0.036, 0, 0.009, 0.055)
        + 0.006 * bump(y, z, -0.048, 0, 0.007, 0.022) + 0.006 * bump(y, z, -0.061, 0, 0.006, 0.02) - 0.006 * bump(y, z, -0.0545, 0, 0.0028, 0.024)
        + 0.01 * c.jaw * bump(y, z, -0.093, 0, 0.018, 0.028)
        + 0.004 * (bump(y, z, -0.01, 0.052, 0.02, 0.02) + bump(y, z, -0.01, -0.052, 0.02, 0.02)));
    }
    p.setXYZ(i, x, y, z);
    tmp.copy(skin);
    tmp.lerp(red, 0.25 * front * (bump(y, z, -0.02, 0.048, 0.022, 0.022) + bump(y, z, -0.02, -0.048, 0.022, 0.022) + bump(y, z, -0.022, 0, 0.012, 0.012)));
    const lip = front * Math.max(bump(y, z, -0.048, 0, 0.0055, 0.022), bump(y, z, -0.061, 0, 0.0055, 0.019));
    tmp.lerp(lips, clamp(lip * 1.5 - 0.2, 0, 1));
    if (x > 0.05 && Math.abs(y + 0.0545) < 0.0022 && Math.abs(z) < 0.024) tmp.multiplyScalar(0.45);
    const brow = front * (bump(y, z, 0.037, 0.033, 0.0045, 0.019) + bump(y, z, 0.037, -0.033, 0.0045, 0.019));
    tmp.lerp(hair, clamp(brow * 1.6 - 0.25, 0, 1));
    if (c.beard && y < -0.033 && x > -0.02 && !(lip > 0.3)) tmp.lerp(hair, c.beard * 0.75 * clamp((-y - 0.033) / 0.02, 0, 1) * (0.65 + 0.35 * noise(y * 900, z * 900)));
    if (y > 0.066 || (x < -0.01 && y > -0.045)) tmp.lerp(hair, clamp(noise(y * 300, z * 300) + 0.55, 0, 1));
    tmp.multiplyScalar(0.94 + 0.12 * noise(y * 450 + 3, z * 450 + x * 200));
    col.push(tmp.r, tmp.g, tmp.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function boardGeometry() {
  const L = 1.56, N = 64, W = 10, T0 = 0.016;
  const pos = [], uv = [], idx = [], groups = [];
  const halfW = (t) => { const e = Math.min(t, 1 - t) * L; const base = 0.128 + 0.022 * Math.pow(2 * t - 1, 2); return e < 0.14 ? base * Math.sqrt(Math.max(0, 1 - Math.pow(1 - e / 0.14, 2))) + 0.004 : base; };
  const lift = (t) => { const e = Math.min(t, 1 - t) * L; return e < 0.24 ? 0.085 * Math.pow(1 - e / 0.24, 2) : 0.006 * Math.sin((t - 0.16) / 0.68 * Math.PI); };
  const grid = (top) => {
    const start = pos.length / 3;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= W; j++) {
      const t = i / N, w = halfW(t), x = (j / W * 2 - 1) * w;
      pos.push(x, lift(t) + (top ? T0 : 0), (t - 0.5) * L);
      uv.push(j / W, 1 - t);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < W; j++) {
      const a = start + i * (W + 1) + j, c = a + W + 1;
      if (top) idx.push(a, c, a + 1, a + 1, c, c + 1); else idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  };
  grid(true); groups.push([0, idx.length]);
  let n = idx.length; grid(false); groups.push([n, idx.length - n]); n = idx.length;
  for (const j of [0, W]) for (let i = 0; i < N; i++) {
    const a = i * (W + 1) + j, c = a + W + 1, off = (N + 1) * (W + 1);
    if (j === 0) idx.push(a, a + off, c, c, a + off, c + off); else idx.push(a, c, a + off, c, c + off, a + off);
  }
  groups.push([n, idx.length - n]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); groups.forEach(([s, c], i) => g.addGroup(s, c, i)); g.computeVertexNormals();
  return g;
}

let shared;
const getShared = () => (shared ||= { jacket: T.fabric(true, 3), pants: T.fabric(false, 9), weave: T.fabricNormal(), dot: T.softDot() });

function ik(root, target, l1, l2, pole, mid) {
  const d = _z.subVectors(target, root);
  let len = d.length();
  d.normalize();
  len = clamp(len, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.002);
  const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _y.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  mid.copy(root).addScaledVector(d, a).addScaledVector(_y, h);
  target.copy(root).addScaledVector(d, len);
}

export class Rider {
  constructor(charIndex, look) {
    this.group = new THREE.Group();          // position + yaw + slope
    this.tilt = new THREE.Group();           // edge lean, spin, tumble
    this.body = new THREE.Group();           // everything human + board
    this.group.add(this.tilt); this.tilt.add(this.body);
    this.pose = { crouch: 0.3, lean: 0, twist: 0, armUp: 0, air: 0, grab: 0, grind: 0, pitch: 0, roll: 0 };
    this.clock = 0;
    this.build(charIndex, look);
    this.makeScarf();
  }

  build(charIndex, look) {
    this.body.clear();
    const c = CHARACTERS[charIndex], L = { ...c.look, ...look };
    this.char = c; this.charIndex = charIndex; this.look = L;
    const sh = getShared(), b = c.build;
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const cloth = (color, map) => std({ color, map, roughness: 0.68, normalMap: sh.weave, normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.DoubleSide, envMapIntensity: 0.7, emissive: new THREE.Color(color).multiplyScalar(0.07) });
    const jacket = cloth(L.jacket, sh.jacket), pants = cloth(L.pants, sh.pants);
    const trim = std({ color: 0x10121c, roughness: 0.6 });
    const skin = std({ vertexColors: true, roughness: 0.56, envMapIntensity: 0.35, emissive: new THREE.Color(c.skin).multiplyScalar(0.07) });
    const glove = std({ color: 0x171a27, roughness: 0.55, normalMap: sh.weave });
    const accent = std({ color: L.scarf, roughness: 0.5, emissive: new THREE.Color(L.scarf).multiplyScalar(0.25) });
    const helmet = new THREE.MeshPhysicalMaterial({ color: L.helmet, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });
    const lens = std({ color: L.goggles, metalness: 1, roughness: 0.06, envMapIntensity: 2.6, emissive: new THREE.Color(L.goggles).multiplyScalar(0.12) });
    const reflect = std({ color: 0xcfe8ff, metalness: 0.9, roughness: 0.2, emissive: 0x16283c });
    this.scarfMat = accent.clone(); this.scarfMat.side = THREE.DoubleSide;

    // ---- skeleton and skinned clothing ----
    const bindJ = this.bindJ = bindPose(b);
    const bones = BONES.map((name) => { const bone = new THREE.Bone(); bone.matrixAutoUpdate = false; return bone; });
    const inverses = BONES.map((name, i) => { segMatrix(bindJ, name, bones[i].matrix); bones[i].matrixWorld.copy(bones[i].matrix); return bones[i].matrix.clone().invert(); });
    this.bones = bones;
    const skel = new THREE.Skeleton(bones, inverses);
    const root = new THREE.Group(); bones.forEach((bn) => root.add(bn)); this.body.add(root);
    const skinned = (geo, mat) => {
      const m = new THREE.SkinnedMesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      this.body.add(m); m.bind(skel, new THREE.Matrix4()); return m;
    };
    skinned(tube(dense([
      ring(0, 0.9, 0, 0.132 * b, 0.176 * b, { pelvis: 1 }), ring(0, 0.97, 0, 0.127 * b, 0.17 * b, { pelvis: 1 }, 0.035),
      ring(0, 1.08, 0, 0.11 * b, 0.155 * b, { pelvis: 0.3, spine: 0.7 }, 0.045), ring(0, 1.22, 0, 0.13 * b, 0.18 * b, { spine: 0.4, chest: 0.6 }, 0.015),
      ring(0.005, 1.34, 0, 0.145 * b, 0.208 * b, { chest: 1 }), ring(0, 1.43, 0, 0.11 * b, 0.212 * b, { chest: 1 }), ring(0, 1.48, 0, 0.09, 0.13, { chest: 1 }),
      ring(0.005, 1.53, 0, 0.078, 0.08, { chest: 0.5, neck: 0.5 }), ring(0.008, 1.57, 0, 0.082, 0.084, { neck: 1 }),
    ]), 36, 0.009, 1), jacket);
    for (const [S, z] of [['L', -1], ['R', 1]]) {
      const U = 'armU' + S, Lw = 'armL' + S;
      skinned(tube(dense([
        ring(0, 1.45, z * 0.14 * b, 0.07, 0.07, { chest: 1 }), ring(0, 1.43, z * 0.205 * b, 0.088 * b, 0.085 * b, { chest: 0.45, [U]: 0.55 }),
        ring(0, 1.33, z * 0.232 * b, 0.075 * b, 0.072 * b, { [U]: 1 }), ring(0, 1.19, z * 0.264 * b, 0.066, 0.064, { [U]: 1 }, 0.08),
        ring(0, 1.14, z * 0.275 * b, 0.064, 0.062, { [U]: 0.5, [Lw]: 0.5 }, 0.12), ring(0, 1.08, z * 0.283 * b, 0.066, 0.064, { [Lw]: 1 }, 0.09),
        ring(0, 0.96, z * 0.3 * b, 0.058, 0.056, { [Lw]: 1 }), ring(0, 0.93, z * 0.305 * b, 0.046, 0.044, { [Lw]: 1 }),
      ]), 20, 0.008, S === 'L' ? 4 : 7), jacket);
      skinned(tube(dense([ring(0, 0.945, z * 0.303 * b, 0.05, 0.048, { [Lw]: 1 }), ring(0, 0.87, z * 0.313 * b, 0.047, 0.045, { [Lw]: 0.6, ['hand' + S]: 0.4 })]), 18, 0.003), glove);
      const UL = 'legU' + S, LL = 'legL' + S;
      skinned(tube(dense([
        ring(0, 0.99, z * 0.075 * b, 0.11 * b, 0.092 * b, { pelvis: 1 }), ring(0, 0.88, z * 0.095 * b, 0.115 * b, 0.099 * b, { pelvis: 0.35, [UL]: 0.65 }),
        ring(0.005, 0.72, z * 0.105, 0.098 * b, 0.092 * b, { [UL]: 1 }, 0.015), ring(0.01, 0.57, z * 0.11, 0.082, 0.08, { [UL]: 1 }, 0.08),
        ring(0.012, 0.52, z * 0.11, 0.083, 0.08, { [UL]: 0.5, [LL]: 0.5 }, 0.1), ring(0.01, 0.46, z * 0.112, 0.082, 0.08, { [LL]: 1 }, 0.08),
        ring(0.004, 0.3, z * 0.117, 0.084, 0.082, { [LL]: 1 }, 0.02), ring(0, 0.19, z * 0.12, 0.096, 0.092, { [LL]: 1 }, 0.09), ring(0, 0.15, z * 0.12, 0.088, 0.086, { [LL]: 1 }),
      ]), 24, 0.01, S === 'L' ? 11 : 13), pants);
    }

    // ---- rigid details attached to bones; authored in bind-pose space ----
    const onBone = (bone, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.castShadow = true;
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.updateMatrix(); m.matrix.premultiply(inverses[B[bone]]);
      m.matrixAutoUpdate = false; bones[B[bone]].add(m); return m;
    };
    const box = (w, h, d, r = 0.015) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
    // jacket pockets, chest zip, reflective bands, collar, hood
    for (const z of [-0.085, 0.085]) { onBone('spine', box(0.02, 0.1, 0.09), jacket, 0.122 * b, 1.14, z * b); onBone('spine', box(0.012, 0.008, 0.085, 0.003), reflect, 0.134 * b, 1.185, z * b); }
    onBone('chest', box(0.012, 0.25, 0.012, 0.004), trim, 0.147 * b, 1.34, 0);
    onBone('chest', new THREE.TorusGeometry(1, 0.045, 6, 40), reflect, 0.002, 1.31, 0, Math.PI / 2).matrix.multiply(new THREE.Matrix4().makeScale(0.147 * b, 0.2 * b, 0.12));
    onBone('chest', new THREE.SphereGeometry(0.11, 20, 12), jacket, -0.1, 1.42, 0).matrix.multiply(new THREE.Matrix4().makeScale(0.6, 0.85, 1.15));
    onBone('pelvis', new THREE.TorusGeometry(1, 0.13, 8, 32), trim, 0, 0.955, 0, Math.PI / 2).matrix.multiply(new THREE.Matrix4().makeScale(0.122 * b, 0.163 * b, 0.13));
    for (const [S, z] of [['L', -1], ['R', 1]]) {
      onBone('legU' + S, box(0.1, 0.13, 0.022), pants, 0.02, 0.7, z * (0.105 + 0.092 * b));
      onBone('legL' + S, box(0.03, 0.12, 0.09), trim, 0.082, 0.49, z * 0.112);
      onBone('armU' + S, box(0.07, 0.04, 0.012, 0.004), accent, 0.005, 1.29, z * (0.241 * b + 0.064 * b));
      // gloved hand: cuff, palm, four curled fingers and a thumb
      const wz = z * 0.31 * b;
      onBone('hand' + S, new THREE.CylinderGeometry(0.052, 0.046, 0.05, 16), glove, 0, 0.885, wz);
      onBone('hand' + S, box(0.046, 0.085, 0.082, 0.022), glove, 0.002, 0.845, wz);
      for (let f = 0; f < 4; f++) {
        const fz = wz + (f - 1.5) * 0.02;
        onBone('hand' + S, new THREE.CapsuleGeometry(0.0105, 0.025, 4, 8), glove, 0.008, 0.792, fz, 0, 0, 0.3);
        onBone('hand' + S, new THREE.CapsuleGeometry(0.0095, 0.018, 4, 8), glove, 0.022, 0.768, fz, 0, 0, 1.0);
      }
      onBone('hand' + S, new THREE.CapsuleGeometry(0.0125, 0.033, 4, 8), glove, 0.03, 0.838, wz - z * 0.036, z * 0.5, 0, 0.6);
      // snowboard boot
      const fz = z * 0.12;
      onBone('foot' + S, box(0.29, 0.04, 0.13, 0.018), trim, 0.045, 0.022, fz);
      onBone('foot' + S, box(0.265, 0.082, 0.122, 0.038), glove, 0.042, 0.078, fz);
      onBone('foot' + S, new THREE.CylinderGeometry(0.072, 0.075, 0.13, 18), glove, -0.002, 0.14, fz);
      onBone('foot' + S, box(0.04, 0.1, 0.07), accent, 0.066, 0.13, fz, 0, 0, 0.25);
      for (let k = 0; k < 4; k++) onBone('foot' + S, box(0.008, 0.006, 0.066, 0.002), reflect, 0.092 - k * 0.008, 0.1 + k * 0.027, fz, 0, 0, 0.25);
    }

    // ---- head, face, helmet, goggles ----
    const HY = 1.66;
    onBone('neck', new THREE.CylinderGeometry(0.052, 0.058, 0.12, 20), std({ color: c.skin, roughness: 0.55 }), 0, 1.55, 0);
    onBone('head', headGeometry(c), skin, 0.012, HY, 0);
    const eyeW = std({ color: 0xe8e4e0, roughness: 0.15 }), iris = std({ color: [0x3b7fa8, 0x3a2415, 0x2f4a38, 0x5a3b1c][charIndex], roughness: 0.1 });
    for (const z of [-0.03, 0.03]) {
      onBone('head', new THREE.SphereGeometry(0.0125, 16, 12), eyeW, 0.084, HY + 0.014, z);
      onBone('head', new THREE.SphereGeometry(0.0064, 12, 10), iris, 0.0945, HY + 0.013, z * 0.98);
      onBone('head', new THREE.SphereGeometry(0.003, 8, 8), trim, 0.1, HY + 0.013, z * 0.97);
      onBone('head', new THREE.TorusGeometry(0.0135, 0.0022, 6, 16, Math.PI), std({ color: c.skin, roughness: 0.6 }), 0.089, HY + 0.015, z, 0, Math.PI / 2);
      const ear = onBone('head', new THREE.TorusGeometry(0.017, 0.007, 8, 16), std({ color: c.skin, roughness: 0.6 }), -0.004, HY - 0.008, z * 2.95);
      ear.castShadow = false;
    }
    if (charIndex === 0 || charIndex === 2) for (let i = 0; i < 9; i++) // hair falling from under the helmet
      onBone('head', new THREE.CapsuleGeometry(0.016, 0.1 + (i % 3) * 0.035, 4, 8), std({ color: c.hair, roughness: 0.45 }), -0.07 - 0.012 * Math.sin(i), HY - 0.085 - (i % 3) * 0.015, (i - 4) * 0.019, (i - 4) * -0.04, 0, -0.18);
    const hs = c.helmetStyle;
    onBone('head', new THREE.SphereGeometry(0.128, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.4), helmet, 0, HY + 0.028, 0);
    onBone('head', new THREE.SphereGeometry(0.127, 40, 20, -Math.PI * 0.66, Math.PI * 1.32, Math.PI * 0.38, Math.PI * 0.28), helmet, -0.002, HY + 0.028, 0);
    onBone('head', new THREE.TorusGeometry(0.119, 0.008, 8, 48), trim, 0, HY + 0.068, 0, Math.PI / 2);
    for (const z of [-0.112, 0.112]) {
      onBone('head', new THREE.SphereGeometry(0.036, 20, 14), trim, -0.014, HY - 0.002, z * 0.91).matrix.multiply(new THREE.Matrix4().makeScale(0.95, 1.1, 0.42));
      onBone('head', new THREE.CylinderGeometry(0.004, 0.004, 0.085, 6), trim, 0.012, HY - 0.082, z * 0.66, z > 0 ? -0.6 : 0.6, 0, 0.35);
    }
    if (hs === 0) for (let i = -2; i <= 2; i++) onBone('head', box(0.07, 0.008, 0.012, 0.004), trim, -0.01, HY + 0.155 - Math.abs(i) * 0.012, i * 0.032, i * 0.27);
    if (hs === 1) onBone('head', box(0.07, 0.014, 0.17, 0.006), trim, 0.125, HY + 0.085, 0, 0, 0, -0.18);
    if (hs === 2) for (let i = 0; i < 8; i++) { const a = -0.9 + i * 0.3; onBone('head', box(0.038, 0.035 + 0.012 * Math.sin(i / 7 * 3.14), 0.014, 0.006), accent, -Math.sin(a) * 0.128, HY + 0.028 + Math.cos(a) * 0.132, 0, 0, 0, a); }
    if (hs === 3) { onBone('head', new THREE.SphereGeometry(0.035, 16, 12), accent, -0.01, HY + 0.165, 0); onBone('head', new THREE.TorusGeometry(0.126, 0.006, 6, 40), reflect, 0, HY + 0.094, 0, Math.PI / 2).matrix.multiply(new THREE.Matrix4().makeScale(0.92, 0.92, 1)); }
    this.goggles = new THREE.Group();
    const arc = (rad, h, mat, y) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 0.97, h, 36, 1, true, Math.PI / 2 - 1.05, 2.1), mat); m.position.y = y; this.goggles.add(m); return m; };
    lens.side = THREE.DoubleSide;
    arc(0.119, 0.052, lens, 0); arc(0.121, 0.009, trim, 0.029); arc(0.121, 0.009, trim, -0.028); arc(0.117, 0.064, trim, 0).position.x = -0.006;
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.026, 40, 1, true), accent); strap.material.side = THREE.DoubleSide; strap.position.y = 0.006; strap.scale.set(0.97, 1, 0.97); this.goggles.add(strap);
    this.goggleHome = V(0.0, HY + 0.012, 0);
    onBone('head', new THREE.BufferGeometry(), trim, 0, 0, 0).add(this.goggles);
    this.gogglesUp(false);

    // ---- board and bindings ----
    const board = this.board = new THREE.Group();
    const art = T.boardArt(c.art, L.board[0], L.board[1]);
    const bm = new THREE.Mesh(boardGeometry(), [new THREE.MeshPhysicalMaterial({ map: art, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), std({ color: L.board[1], roughness: 0.3, emissive: new THREE.Color(L.board[1]).multiplyScalar(0.25), side: THREE.DoubleSide }), std({ color: 0xcfd8e8, metalness: 1, roughness: 0.25, side: THREE.DoubleSide })]);
    bm.castShadow = true; board.add(bm);
    for (const [z, ang] of [[-0.265, 0.26], [0.265, -0.1]]) {
      const bind = new THREE.Group(); bind.position.set(-0.035, 0.028, z); bind.rotation.y = ang;
      const add = (geo, mat, x, y, zz, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, zz); m.rotation.z = rz; m.castShadow = true; bind.add(m); };
      add(box(0.24, 0.022, 0.16, 0.008), trim, 0.03, 0.004, 0);
      add(box(0.028, 0.2, 0.13, 0.012), helmet, -0.094, 0.11, 0, 0.16);
      for (const s of [-0.072, 0.072]) add(box(0.17, 0.035, 0.012, 0.004), trim, -0.01, 0.035, s);
      for (const [x, y, rz] of [[0.105, 0.108, -0.35], [0.0, 0.14, 0.45]]) { add(box(0.05, 0.02, 0.15, 0.008), accent, x, y, 0, rz); add(box(0.022, 0.012, 0.03, 0.003), reflect, x, y + 0.012, 0.05, rz); }
      board.add(bind);
    }
    mergeStatic(board);
    this.body.add(board);

    // fold the rigid details into one skinned mesh per material
    const parts = new Map();
    bones.forEach((bone, i) => {
      for (const m of [...bone.children]) {
        if (m.children.length) { mergeStatic(this.goggles); continue; }
        const g = bake(m, inverses[i].clone().invert().multiply(m.matrix)); // back into bind space
        const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
        for (let k = 0; k < n; k++) { si[k * 4] = i; sw[k * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
        if (!parts.has(m.material)) parts.set(m.material, []);
        parts.get(m.material).push(g); bone.remove(m);
      }
    });
    for (const [mat, geos] of parts) skinned(mergeGeometries(geos), mat);

    this.J = bindPose(b);
    this.J.palmL = V(); this.J.palmR = V();
    this.animate(0.016, {});
  }

  gogglesUp(up) {
    const g = this.goggles;
    g.position.copy(this.goggleHome);
    if (up) { g.position.y += 0.076; g.position.x -= 0.004; g.rotation.z = 0.2; g.scale.set(1.03, 1, 1.03); }
    else { g.rotation.z = 0; g.scale.set(1, 1, 1); }
  }

  // state: {speed, steer, charge, landComp, grounded, airTime, grab, slam, rail, crash, wobble, spin, victory, brake, tuck}
  animate(dt, s) {
    const P = this.pose, c = this.char;
    this.clock += dt;
    const t = this.clock, steer = s.steer || 0, speedK = clamp((s.speed || 0) / 45, 0, 1);
    const air = s.grounded === false && !s.rail && !s.crash;
    const crouchT = s.crash ? 0.5 : s.slam ? 0.95 : air ? 0.62 + 0.2 * (s.grab || 0) : s.rail ? 0.55 : 0.24 + 0.18 * speedK + (s.tuck || 0) * 0.3 + (s.charge || 0) * 0.55 + (s.landComp || 0) * 0.75 + (s.brake || 0) * 0.25;
    P.crouch = damp(P.crouch, clamp(crouchT, 0, 1), s.landComp > 0.6 ? 25 : 10, dt);
    P.lean = damp(P.lean, s.grounded === false ? 0 : steer * (0.18 + 0.42 * speedK), 8, dt);
    P.twist = damp(P.twist, steer * 0.5, 7, dt);
    P.air = damp(P.air, air ? 1 : 0, 7, dt);
    P.grab = damp(P.grab, s.grab || 0, 10, dt);
    P.grind = damp(P.grind, s.rail ? 1 : 0, 9, dt);
    const win = s.victory || 0;
    P.armUp = damp(P.armUp, win, 5, dt);

    const J = this.J, b = c.build, cr = P.crouch;
    const wob = (s.wobble || 0) * 0.018 * Math.sin(t * 47) + Math.sin(t * 2.3) * 0.008;
    const bounce = win && c.victory === 0 ? Math.abs(Math.sin(t * 6)) * 0.12 : 0;
    // feet stay strapped to the board
    J.anL.set(-0.03, 0.17 + bounce, -0.265); J.anR.set(-0.03, 0.17 + bounce, 0.265);
    J.soleL.set(-0.03, 0.05 + bounce, -0.265); J.soleR.set(-0.03, 0.05 + bounce, 0.265);
    J.fFootL.set(1, 0, -0.27).normalize(); J.fFootR.set(1, 0, 0.1).normalize();
    J.hip.set(-0.07 - cr * 0.12 - steer * 0.05, 0.96 - cr * 0.38 + wob + bounce, -0.03 * speedK + Math.sin(t * 1.7) * 0.012);
    const yaw = 0.42 + P.twist * 0.55 - (s.rail ? 0.15 : 0);
    J.fHip.set(Math.cos(yaw * 0.35), 0, -Math.sin(yaw * 0.35));
    J.fChest.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const side = V(Math.sin(yaw), 0, Math.cos(yaw)); // rider's right
    const lean = 0.2 + cr * 0.55 + (s.brake || 0) * -0.25;
    const sway = V(0, 0, Math.sin(t * 9) * (s.wobble || 0) * 0.04 + Math.sin(t * 5) * P.grind * 0.03);
    const spineDir = V(Math.sin(lean) * 0.75, Math.cos(lean), -0.06 * speedK).add(sway).normalize();
    J.waist.copy(J.hip).addScaledVector(spineDir, 0.15);
    J.ribs.copy(J.waist).addScaledVector(spineDir, 0.16);
    J.neck.copy(J.ribs).addScaledVector(spineDir, 0.23);
    const headUp = V(spineDir.x * 0.25, 1, spineDir.z * 0.3).normalize();
    J.headBase.copy(J.neck).addScaledVector(headUp, 0.08);
    J.crown.copy(J.headBase).addScaledVector(headUp, 0.25);
    const look = win || s.portrait ? 0.18 : 1.12 - steer * 0.45; // eyes down the hill
    J.fHead.set(Math.cos(look), -0.05, -Math.sin(look)).normalize();
    for (const [S, z] of [['L', -1], ['R', 1]]) {
      J['hip' + S].copy(J.hip).addScaledVector(side, z * 0.095 * b); J['hip' + S].y -= 0.012;
      const knee = J['kn' + S];
      ik(J['hip' + S], J['an' + S], 0.425, 0.42, V(1, 0.1, -z * 0.12 + (z < 0 ? -0.35 : 0.1)), knee);
      J['sh' + S].copy(J.neck).addScaledVector(spineDir, -0.055).addScaledVector(side, z * 0.198 * b);
    }
    // arms: balance pose, blended into grab, rail and victory poses
    const flutter = (k) => Math.sin(t * 3.1 + k) * 0.03 + Math.sin(t * 8 + k * 2) * 0.02 * (s.wobble || 0);
    for (const [S, z] of [['L', -1], ['R', 1]]) {
      const sh = J['sh' + S];
      const target = V().copy(sh).addScaledVector(side, z * (0.31 + P.air * 0.14 + P.grind * 0.18))
        .addScaledVector(J.fChest, 0.2 - cr * 0.04 + (z < 0 ? 0.06 : -0.08));
      target.y += -0.3 + P.air * 0.2 + P.grind * 0.2 + flutter(z) + z * steer * 0.2;
      if (P.grab > 0.02 && S === 'R') target.lerp(V(0.19, 0.12, 0.04), P.grab);
      if (s.slam && S === 'L') target.lerp(V(sh.x, sh.y + 0.45, sh.z - 0.1), 0.8);
      if (s.crash) target.set(sh.x + Math.sin(t * 17 + z * 2) * 0.45, sh.y + Math.cos(t * 13 + z + c.crash) * 0.45, sh.z + z * 0.35 + Math.sin(t * 11 + c.crash * z) * 0.2);
      if (P.armUp > 0.02) {
        const v = c.victory, goal = V().copy(sh);
        if (v === 0) goal.add(V(0.12, 0.48, z * 0.22));                                       // both arms high
        else if (v === 1) z < 0 ? goal.add(V(0.2, 0.25 + Math.abs(Math.sin(t * 7)) * 0.3, -0.1)) : goal.add(V(0.12, -0.4, 0.12)); // fist pump
        else if (v === 2) goal.add(V(0.36 + Math.sin(t * 5 + z) * 0.1, 0.12, z * (0.3 + Math.cos(t * 5) * 0.12)));              // wave
        else z < 0 ? goal.add(V(0.15, 0.45, -0.15)) : goal.add(V(0.28, -0.12, -0.18));        // salute to the mountain
        target.lerp(goal, P.armUp);
      }
      const wrist = J['wr' + S]; wrist.copy(target);
      ik(sh, wrist, 0.29, 0.265, V(-0.55, -0.6, z * 0.6), J['el' + S]);
      const dir = V().subVectors(wrist, J['el' + S]).normalize();
      J['fi' + S].copy(wrist).addScaledVector(dir, 0.1);
      J['palm' + S].copy(side).multiplyScalar(-z).addScaledVector(J.fChest, 0.3);
    }
    BONES.forEach((name, i) => { segMatrix(J, name, this.bones[i].matrix); this.bones[i].matrixWorldNeedsUpdate = true; });
  }

  // ---------- scarf: verlet chain in world space ----------
  makeScarf() {
    const N = 16;
    this.scarf = { N, p: Array.from({ length: N }, () => V()), q: Array.from({ length: N }, () => V()), ready: false };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const uv = [], idx = [];
    for (let i = 0; i < N; i++) uv.push(0, i / N, 1, i / N);
    for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.scarfMesh = new THREE.Mesh(g, this.scarfMat); this.scarfMesh.frustumCulled = false; this.scarfMesh.castShadow = true;
    this.wrap = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.025, 10, 28), this.scarfMat); this.wrap.castShadow = true;
  }

  addTo(scene) { scene.add(this.group, this.scarfMesh, this.wrap); }
  setVisible(v) { this.group.visible = this.scarfMesh.visible = this.wrap.visible = v; }

  // call after the group has been placed; vel is the rider's world velocity
  updateScarf(dt, vel) {
    const sc = this.scarf, { N, p, q } = sc;
    this.group.updateMatrixWorld(true);
    const M = this.body.matrixWorld;
    const J = this.J;
    const anchor = V().copy(J.neck).addScaledVector(J.fChest, -0.075); anchor.y += 0.035; anchor.applyMatrix4(M);
    this.wrap.position.copy(J.neck).lerp(J.headBase, 0.45).applyMatrix4(M); this.wrap.scale.set(1, 1, 1.0);
    this.wrap.quaternion.setFromRotationMatrix(M).multiply(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), V().subVectors(J.headBase, J.neck).normalize()));
    this.scarfMesh.material = this.wrap.material = this.scarfMat;
    const SEGL = 0.075;
    if (!sc.ready || p[0].distanceToSquared(anchor) > 4) {
      for (let i = 0; i < N; i++) { p[i].copy(anchor); p[i].y -= i * SEGL * 0.5; p[i].z += i * SEGL * 0.6; q[i].copy(p[i]); }
      sc.ready = true;
    }
    const chestA = V().copy(J.waist).applyMatrix4(M), chestB = V().copy(J.neck).applyMatrix4(M), headC = V().copy(J.headBase).lerp(J.crown, 0.5).applyMatrix4(M);
    const speed = vel.length(), back = V().copy(vel).multiplyScalar(-1);
    if (speed > 0.01) back.normalize();
    const steps = Math.max(1, Math.min(8, Math.ceil(dt * 120))), h = dt / steps;
    const start = p[0].clone(), tmp = V(), rel = V();
    for (let k = 1; k <= steps; k++) {
      p[0].lerpVectors(start, anchor, k / steps);
      // carry the chain with the rider so speed never stretches it
      for (let i = 1; i < N; i++) { p[i].addScaledVector(vel, h); q[i].addScaledVector(vel, h); }
      const wind = Math.min(60, speed * 1.5);
      for (let i = 1; i < N; i++) {
        tmp.subVectors(p[i], q[i]).addScaledVector(vel, -h).multiplyScalar(0.94).addScaledVector(vel, h);
        q[i].copy(p[i]); p[i].add(tmp);
        const flap = Math.sin(this.clock * 13 - i * 0.7) * Math.min(1, speed / 25) * 6;
        p[i].x += (back.x * wind + flap * back.z) * h * h; p[i].z += (back.z * wind - flap * back.x) * h * h;
        p[i].y += (-9 + back.y * wind + Math.sin(this.clock * 9 - i) * Math.min(1, speed / 20) * 5 + speed * 0.22) * h * h;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < N; i++) { tmp.subVectors(p[i], p[i - 1]); const l = tmp.length() || 1; p[i].copy(p[i - 1]).addScaledVector(tmp, SEGL / l); }
        for (let i = 2; i < N; i++) {
          rel.subVectors(chestB, chestA);
          const u = clamp(tmp.subVectors(p[i], chestA).dot(rel) / rel.lengthSq(), 0, 1);
          tmp.copy(chestA).addScaledVector(rel, u);
          rel.subVectors(p[i], tmp);
          const r = 0.2;
          if (rel.lengthSq() < r * r) p[i].copy(tmp).addScaledVector(rel.normalize(), r);
          rel.subVectors(p[i], headC);
          if (rel.lengthSq() < 0.022) p[i].copy(headC).addScaledVector(rel.normalize(), 0.149);
        }
      }
    }
    const pos = this.scarfMesh.geometry.attributes.position;
    const across = V().subVectors(V().copy(J.shR), J.shL).transformDirection(M);
    for (let i = 0; i < N; i++) {
      const w = 0.05 - (i / N) * 0.008 + (i === N - 1 ? -0.015 : 0);
      pos.setXYZ(i * 2, p[i].x + across.x * w, p[i].y + across.y * w, p[i].z + across.z * w);
      pos.setXYZ(i * 2 + 1, p[i].x - across.x * w, p[i].y - across.y * w, p[i].z - across.z * w);
    }
    pos.needsUpdate = true; this.scarfMesh.geometry.computeVertexNormals();
  }
}
