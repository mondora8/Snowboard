// The glacier: terrain, walls, obstacles, rails, gates and set dressing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as C from './course.js';
import { clamp, lerp, smooth, noise, fbm, rng } from './util.js';
import * as T from './textures.js';
import { mergeStatic } from './merge.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const at = (s, d, y, out = V(0, 0, 0)) => C.toWorld(s, d, y, out);
export const NEON = { cyan: 0x2ff3ff, blue: 0x58a8ff, purple: 0x8a4dff, magenta: 0xff3fc8, white: 0xe8f6ff };
const RAIL_COL = [NEON.cyan, NEON.magenta, NEON.purple];
const CHUNK = 100;

class Geo {
  constructor() { this.p = []; this.c = []; this.u = []; this.i = []; }
  v(p, col, u = 0, v = 0) { this.p.push(p.x, p.y, p.z); this.c.push(col.r, col.g, col.b); this.u.push(u, v); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i); g.computeVertexNormals();
    return g;
  }
}

// lumpy rock/ice shape, normalised to radius 1 footprint and height 1
function lumpy(seed, detail, amp) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (fbm(x * 2.2 + seed, (y + z) * 2.2) - 0.5) * amp;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}
function tint(g, fn) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = g.attributes.normal, col = [];
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(t, 0, 1));

export function buildWorld(scene, quality) {
  const rand = rng(2024);
  const chunks = [];
  const chunk = (s) => {
    const i = Math.max(0, Math.floor((s + CHUNK) / CHUNK));
    while (chunks.length <= i) { const g = new THREE.Group(); scene.add(g); chunks.push(g); }
    return chunks[i];
  };
  const add = (s, obj) => { chunk(s).add(obj); return obj; };
  const mesh = (s, geo, mat, { cast = false, receive = true } = {}) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive;
    m.matrixAutoUpdate = false; m.updateMatrix(); return add(s, m);
  };

  const nSnow = T.snowNormal(), nIce = T.iceNormal(), nRough = T.roughNormal();
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const MAT = {
    powder: std({ roughness: 0.93, normalMap: nSnow, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.45 }),
    packed: std({ roughness: 0.62, normalMap: nSnow, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 0.6 }),
    ice: std({ roughness: 0.07, metalness: 0.45, normalMap: nIce, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.7 }),
    rough: std({ roughness: 0.85, normalMap: nRough, normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 0.4 }),
  };
  const wallMat = std({ roughness: 0.38, metalness: 0.12, normalMap: nIce, flatShading: true, envMapIntensity: 0.8, emissive: 0x041030 });
  const iceMat = new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.78, clearcoat: 1, emissive: 0x0a3568, flatShading: true });
  const solidMat = std({ roughness: 0.8, flatShading: true });
  const metal = new THREE.MeshStandardMaterial({ color: 0x222a44, metalness: 0.85, roughness: 0.35 });
  const glow = (hex, k = 2.4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });
  const GLOW = Object.fromEntries(Object.entries(NEON).map(([k, v]) => [k, glow(v)]));
  const crystalMats = [NEON.cyan, NEON.purple, NEON.magenta].map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.3, flatShading: true }));

  // ---------- snow surface ----------
  const COL = { powder: new THREE.Color(0xaebfe6), packed: new THREE.Color(0x87a3d8), ice: new THREE.Color(0x2f74bd), rough: new THREE.Color(0x7d8bb4) };
  const keyS = new Set();
  for (const k of C.KICKERS) { keyS.add(k.s); keyS.add(k.s + 0.04); }
  for (const g of C.GAPS) { keyS.add(g.a); keyS.add(g.b); }
  const sList = [];
  for (let s = -60; s < C.END + 60; s += 1.25) sList.push(s);
  sList.push(...keyS); sList.sort((a, b) => a - b);
  const ND = 30;
  const dAt = (s, j) => { const w = C.halfWidth(s) + 1.6; return -w + (2 * w * j) / ND; };
  const surfGeo = {}; // chunk:type -> Geo
  const getGeo = (s, type) => {
    const key = `${Math.floor((s + CHUNK) / CHUNK)}:${type}`;
    return (surfGeo[key] ||= { s, type, geo: new Geo() }).geo;
  };
  const tmpC = new THREE.Color();
  for (let i = 0; i < sList.length - 1; i++) {
    const s0 = sList[i], s1 = sList[i + 1];
    if (s1 - s0 < 0.001) continue;
    for (let j = 0; j < ND; j++) {
      const sm = (s0 + s1) / 2, dm = (dAt(s0, j) + dAt(s0, j + 1)) / 2;
      if (C.gapAt(sm, dm)) continue;
      const type = C.surfaceAt(sm, dm);
      const geo = getGeo(s0, type);
      const vert = (s, jj) => {
        const d = dAt(s, jj);
        // sample just inside the quad so gap edges keep their real height
        const se = clamp(s, s0 + 0.001, s1 - 0.001);
        let y = C.groundY(se, d);
        if (C.gapAt(se, d)) y = C.baseY(s);
        const hw = C.halfWidth(s);
        const ao = 1 - 0.42 * smooth(hw - 3, hw + 1.6, Math.abs(d));
        tmpC.copy(COL[type]).multiplyScalar(ao * (0.9 + 0.2 * noise(s * 0.3, d * 0.4)));
        return geo.v(at(s, d, y), tmpC, d / 5, s / 5);
      };
      geo.quad(vert(s0, j), vert(s0, j + 1), vert(s1, j + 1), vert(s1, j));
    }
  }
  for (const { s, type, geo } of Object.values(surfGeo)) mesh(s, geo.build(), MAT[type]);

  // glowing lips on every jump and chasm edge, so they read at speed
  const strip = (s, d0, d1, mat, th = 0.16) => {
    const a = at(s, d0, C.groundY(s - 0.02, d0) + 0.05), b = at(s, d1, C.groundY(s - 0.02, d1) + 0.05);
    const m = new THREE.Mesh(new THREE.BoxGeometry(a.distanceTo(b), 0.08, th), mat);
    m.position.addVectors(a, b).multiplyScalar(0.5); m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); add(s, m);
  };
  for (const k of C.KICKERS) {
    const w = Math.min(k.w, C.halfWidth(k.s) - 2.6);
    strip(k.s - 0.1, k.d - w, k.d + w, GLOW.cyan);
    for (const side of [-1, 1]) for (let q = 1; q <= 3; q++) strip(k.s - q * k.len / 3.4, k.d + side * (w - 1.1), k.d + side * w, GLOW.blue, 0.3);
  }
  for (const g of C.GAPS) {
    const hw = C.halfWidth(g.a) - 2.6;
    strip(g.b + 0.15, -hw, hw, GLOW.magenta);
    // chasm walls
    for (const [s, back] of [[g.a, false], [g.b, true]]) {
      const geo = new Geo(), w = C.halfWidth(s) + 1.6;
      for (let j = 0; j < 20; j++) for (let r = 0; r < 5; r++) {
        const v = (jj, rr) => {
          const d = -w + (2 * w * jj) / 20, t = rr / 5;
          const push = (back ? -1 : 1) * noise(jj * 1.7, rr * 2.1 + s) * 1.6 * t;
          const top = C.groundY(back ? s + 0.02 : s - 0.02, d);
          return geo.v(at(s + push, d, top - t * t * 55), mix(0x6fc4ff, 0x02030c, t * 1.5), d / 6, t * 6);
        };
        if (back) geo.quad(v(j, r), v(j, r + 1), v(j + 1, r + 1), v(j + 1, r));
        else geo.quad(v(j, r), v(j + 1, r), v(j + 1, r + 1), v(j, r + 1));
      }
      mesh(s, geo.build(), wallMat);
    }
    for (const br of g.bridges) {
      const geo = new THREE.BoxGeometry(br.w * 2, 0.9, g.b - g.a + 1, 3, 1, 10);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) - 2.4 * Math.pow(Math.abs(p.getZ(i)) / ((g.b - g.a) / 2), 2) - noise(p.getX(i) * 3, p.getZ(i)) * 0.7);
      geo.computeVertexNormals();
      const sm = (g.a + g.b) / 2, m = new THREE.Mesh(geo, iceMat);
      m.position.copy(at(sm, br.d, (C.baseY(g.a) + C.baseY(g.b)) / 2 - 0.55));
      m.rotation.order = 'YXZ'; m.rotation.y = -C.heading(sm);
      m.rotation.x = -Math.atan((C.baseY(g.a) - C.baseY(g.b)) / (g.b - g.a));
      add(sm, m);
    }
  }

  // ---------- glacier walls and cavern roof ----------
  const WALL_H = [6, 24, 36, 13, 24, 18, 7];
  const wallH = (s) => {
    const i = C.sectionIndex(Math.max(0, s)), cur = WALL_H[i], next = WALL_H[Math.min(6, i + 1)], prev = WALL_H[Math.max(0, i - 1)];
    const S = C.SECTIONS;
    let h = cur;
    if (i > 0) h = lerp(prev, h, smooth(S[i].s - 40, S[i].s + 40, s));
    if (i < 6) h = lerp(h, next, smooth(S[i + 1].s - 40, S[i + 1].s + 40, s) * (s > S[i + 1].s - 40 ? 1 : 0));
    return h;
  };
  const WSTEP = 5, ROWS = 7;
  const wallPoint = (s, side, r) => {
    const t = r / ROWS, H = wallH(s) * (0.6 + 0.9 * fbm(s * 0.035, side * 9));
    const out = 1.6 + t * t * 9 + (r ? (fbm(s * 0.09 + r * 3.1, side * 5 + r) - 0.45) * 7 : 0);
    const d = side * (C.halfWidth(s) + Math.max(1.5, out));
    const yb = C.groundY(s, side * (C.halfWidth(s) + 1.6));
    const base = C.gapAt(s, side * (C.halfWidth(s) + 1.6)) ? C.baseY(s) + 0.6 : yb;
    return [at(s + (r ? (noise(s * 0.3, r * 7) - 0.5) * 3 : 0), d, base + (r ? t * H : -0.05)), t];
  };
  for (let s0 = -60; s0 < C.END + 80; s0 += CHUNK) {
    const geo = new Geo();
    for (const side of [-1, 1]) for (let s = s0; s < s0 + CHUNK; s += WSTEP) for (let r = 0; r < ROWS; r++) {
      const v = (ss, rr) => {
        const [p, t] = wallPoint(ss, side, rr);
        const strata = 0.5 + 0.5 * Math.sin(p.y * 1.1 + fbm(ss * 0.05, rr) * 5);
        let c = mix(0x1d3f8c, 0x67bdf0, t * 0.8 + strata * 0.25);
        if (rr >= ROWS - 1 || noise(ss * 0.2, rr * 2) > 0.74) c = mix(0xdbe8ff, 0x9fb6e8, strata);
        return geo.v(p, c, ss / 9, p.y / 9);
      };
      const a = v(s, r), b = v(s + WSTEP, r), c = v(s + WSTEP, r + 1), d = v(s, r + 1);
      side < 0 ? geo.quad(a, b, c, d) : geo.quad(a, d, c, b);
    }
    // snow shelf beyond the wall tops, so the valley has no open edges
    for (const side of [-1, 1]) for (let s = s0; s < s0 + CHUNK; s += WSTEP) {
      const v = (ss, out) => {
        const [p] = wallPoint(ss, side, ROWS);
        if (!out) return geo.v(p, mix(0xc6d6f5, 0xc6d6f5, 0), 0, 0);
        const q = at(ss, side * 95, p.y - 6 + fbm(ss * 0.02, side) * 34);
        return geo.v(q, mix(0x24386e, 0x5670b0, noise(ss * 0.05, side)), 10, ss / 9);
      };
      const a = v(s, 0), b = v(s + WSTEP, 0), c = v(s + WSTEP, 1), d = v(s, 1);
      side < 0 ? geo.quad(a, b, c, d) : geo.quad(a, d, c, b);
    }
    mesh(s0, geo.build(), wallMat);
  }
  { // cavern roof with skylights
    const geo = new Geo(), N = 16;
    for (let s = 1108; s < 1442; s += 4) for (let j = 0; j < N; j++) {
      if (noise(s * 0.07, j * 0.5) > 0.63 && j > 3 && j < N - 4) continue;
      const v = (ss, jj) => {
        const t = jj / N, hw = C.halfWidth(ss) + 3.5;
        const d = lerp(-hw, hw, t);
        const y = C.baseY(ss) + 6.5 + Math.sin(t * Math.PI) * 6.5 + (fbm(ss * 0.15, jj * 0.7) - 0.5) * 4;
        return geo.v(at(ss, d, y), mix(0x2a1a70, 0x3f8fd0, fbm(ss * 0.06, jj * 0.3) * 1.6 - 0.3), ss / 7, jj / 3);
      };
      geo.quad(v(s, j), v(s + 4, j), v(s + 4, j + 1), v(s, j + 1));
    }
    const m = wallMat.clone(); m.side = THREE.DoubleSide; m.emissive.set(0x0a0a38);
    mesh(1150, geo.build(), m); chunk(1250).userData.alsoRoof = true;
    const roof = chunk(1150).children.at(-1); roof.userData.keep = true; scene.add(roof); roof.userData.range = [1108, 1442];
    chunks.roof = roof;
  }

  // ---------- obstacles (sized from the collision data) ----------
  const snowRock = (x, y, z, ny) => ny > 0.55 ? new THREE.Color(0xdde9ff) : mix(0x232b47, 0x4a5578, noise(x * 4, y * 4));
  const GEOS = {
    rock: [1, 2, 3].map((k) => tint(lumpy(k * 7, 2, 0.7), snowRock)),
    block: [1, 2].map((k) => tint(lumpy(k * 13, 1, 0.5), (x, y, z, ny) => ny > 0.6 ? new THREE.Color(0xe8f4ff) : mix(0x2d6fc0, 0x86d4ff, y + 0.4))),
  };
  const pineGeo = (() => {
    const parts = [tint(new THREE.CylinderGeometry(0.09, 0.16, 0.3, 7).translate(0, 0.15, 0), () => new THREE.Color(0x2b1d22))];
    for (let i = 0; i < 6; i++) {
      const rr = 1 - i * 0.135, cone = new THREE.ConeGeometry(rr, 0.27, 13, 2, true), p = cone.attributes.position;
      for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) { const j = 0.75 + 0.4 * noise(k * 1.3, i); p.setX(k, p.getX(k) * j); p.setZ(k, p.getZ(k) * j); p.setY(k, p.getY(k) - 0.05 * (k % 2)); }
      cone.computeVertexNormals(); cone.translate(0, 0.3 + i * 0.13, 0);
      parts.push(tint(cone, (x, y, z) => noise(x * 9 + i, z * 9) + (y - (0.2 + i * 0.13)) * 2 > 0.72 ? new THREE.Color(0xd5e6ff) : mix(0x0b2b38, 0x15505a, noise(x * 6, z * 6))));
    }
    return mergeGeometries(parts);
  })();
  const pineMat = std({ roughness: 0.95, side: THREE.DoubleSide });
  const shard = new THREE.CylinderGeometry(0, 1, 1, 6, 1).translate(0, 0.5, 0);
  const prism = mergeGeometries([new THREE.CylinderGeometry(0.62, 0.8, 0.75, 6).translate(0, 0.375, 0), new THREE.ConeGeometry(0.62, 0.25, 6).translate(0, 0.875, 0)]);

  const place = (s, obj, o, y) => { obj.position.copy(at(o.s, o.d, y)); add(s, obj); };
  const makeObstacle = (o) => {
    const g = new THREE.Group();
    const M = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    if (o.type === 'pine') { const m = M(pineGeo, pineMat); m.scale.set(o.r * 1.5, o.h, o.r * 1.5); m.rotation.y = o.id; }
    else if (o.type === 'rock' || o.type === 'block') {
      const list = GEOS[o.type], m = M(list[o.id % list.length], solidMat);
      m.scale.set(o.r, o.h * 0.65, o.r); m.position.y = o.h * 0.35; m.rotation.y = o.id * 2.1;
    } else if (o.type === 'spike') {
      for (let k = 0; k < 4; k++) {
        const m = M(shard, iceMat), a = k * 2.1 + o.id;
        m.scale.set(o.r * (k ? 0.45 : 0.65), o.h * (k ? 0.45 + 0.1 * k : 1), o.r * (k ? 0.45 : 0.65));
        if (k) { m.position.set(Math.cos(a) * o.r * 0.55, 0, Math.sin(a) * o.r * 0.55); m.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); }
      }
    } else if (o.type === 'crystal') {
      const mat = crystalMats[o.id % 3];
      for (let k = 0; k < 4; k++) {
        const m = M(prism, mat), a = k * 2.3 + o.id;
        m.scale.set(o.r * (k ? 0.45 : 0.8), o.h * (k ? 0.3 + 0.12 * k : 1), o.r * (k ? 0.45 : 0.8));
        if (k) { m.position.set(Math.cos(a) * o.r * 0.6, 0, Math.sin(a) * o.r * 0.6); m.rotation.set(Math.sin(a) * 0.45, a, -Math.cos(a) * 0.45); }
      }
    } else if (o.type === 'barrier') {
      for (const x of [-0.85, 0.85]) { const p = M(new THREE.CylinderGeometry(0.07, 0.1, o.h, 8), metal); p.position.set(x * o.r, o.h / 2, 0); }
      for (const y of [0.45, 0.85]) M(new THREE.BoxGeometry(o.r * 1.9, 0.14, 0.12), y > 0.6 ? GLOW.magenta : GLOW.purple).position.y = o.h * y;
      g.rotation.y = -C.heading(o.s);
    }
    place(o.s, g, o, C.groundY(o.s, o.d) - 0.08);
  };
  C.OBSTACLES.forEach(makeObstacle);

  // ---------- rails ----------
  for (const r of C.RAILS) {
    const pts = [];
    for (let s = r.s0; s <= r.s1 + 0.01; s += (r.s1 - r.s0) / 24) { const p = C.railPoint(r, s); pts.push(at(s, p.d, p.y)); }
    const curve = new THREE.CatmullRomCurve3(pts);
    const col = RAIL_COL[r.color];
    mesh(r.s0, new THREE.TubeGeometry(curve, 60, 0.085, 10), glow(col, 2.6), { receive: false });
    mesh(r.s0, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().setY(p.y - 0.14))), 60, 0.07, 8), metal);
    for (let s = r.s0 + 2; s < r.s1; s += 7) {
      const p = C.railPoint(r, s);
      if (C.gapAt(s, p.d)) continue;
      const gy = C.groundY(s, p.d), h = p.y - gy;
      if (h < 0.1) continue;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, h, 6), metal);
      post.position.copy(at(s, p.d, gy + h / 2 - 0.1)); add(s, post);
    }
  }

  // ---------- gates and signs ----------
  const gate = (s, color, label, sub, height = 7, width) => {
    const g = new THREE.Group(), w = width || C.halfWidth(s) + 0.9;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, height + 1.5, 0.55), metal); post.position.set(side * w, height / 2, 0); post.castShadow = true; g.add(post);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, height, 8), GLOW[color]); tube.position.set(side * (w - 0.34), height / 2, 0.1); g.add(tube);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.6, 0.35, 0.45), metal); beam.position.y = height; g.add(beam);
    const line = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.08, 0.5), GLOW[color]); line.position.y = height - 0.22; g.add(line);
    if (label) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(11, w * 1.5), Math.min(11, w * 1.5) / 4), new THREE.MeshBasicMaterial({ map: T.sign(label, '#' + NEON[color].toString(16).padStart(6, '0'), sub), transparent: true, color: new THREE.Color(1.35, 1.35, 1.35) }));
      panel.position.set(0, height + Math.min(11, w * 1.5) / 8 + 0.2, 0.3); g.add(panel);
    }
    g.position.copy(at(s, 0, C.baseY(s) - 0.3)); g.rotation.y = -C.heading(s); add(s, g);
  };
  gate(28, 'cyan', 'WHITEOUT 2300', '2.3 KM  •  OUTRUN THE MOUNTAIN', 6.5);
  C.CHECKPOINTS.forEach((s, i) => gate(s, i % 2 ? 'magenta' : 'cyan', C.SECTIONS[C.sectionIndex(s)].name, `CHECKPOINT ${i + 1}`, C.sectionIndex(s) === 3 ? 4.8 : 6.5));
  gate(C.LENGTH, 'white', 'FINISH', 'YOU OUTRAN THE MOUNTAIN', 9, 14);
  for (let s = 2180; s < 2440; s += 12) for (const side of [-1, 1]) {
    const d = side * (C.halfWidth(s) + 0.4), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), metal);
    pole.position.copy(at(s, d, C.groundY(s, d) + 2)); add(s, pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.6), glow([NEON.cyan, NEON.magenta, NEON.purple][(s / 12 | 0) % 3], 1.3));
    flag.material.side = THREE.DoubleSide; flag.position.copy(pole.position); flag.position.y += 1; flag.rotation.y = -C.heading(s); add(s, flag);
  }

  // ---------- set dressing ----------
  // pines outside the course on the open sections
  for (const [s0, s1, step] of [[-30, 300, 4], [2150, 2450, 5], [1470, 1800, 14]]) for (let s = s0; s < s1; s += step * (0.6 + rand())) {
    const side = rand() < 0.5 ? -1 : 1, d = side * (C.halfWidth(s) + 0.9 + rand() * 1.2);
    const m = new THREE.Mesh(pineGeo, pineMat), h = 3 + rand() * 5;
    m.scale.set(h * 0.24, h, h * 0.24); m.position.copy(at(s, d, C.groundY(s, side * (C.halfWidth(s) + 1.5)) - 0.3)); m.castShadow = true; add(s, m);
  }
  // marker lamps along both edges give speed and direction cues
  for (let s = 40; s < C.LENGTH; s += 16) for (const side of [-1, 1]) {
    const d = side * (C.halfWidth(s) + 0.7);
    if (C.gapAt(s, d)) continue;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), side < 0 ? GLOW.cyan : GLOW.magenta);
    lamp.position.copy(at(s, d, C.groundY(s, d) + 0.55)); add(s, lamp);
  }
  // frozen waterfalls
  const fallMat = iceMat.clone(); fallMat.opacity = 0.65; fallMat.emissive.set(0x1560a0);
  for (const [s, side] of [[360, 1], [520, -1], [660, 1], [760, -1], [880, 1], [1040, -1], [1520, 1], [1700, -1], [1940, 1]]) {
    const parts = [];
    for (let k = 0; k < 38; k++) {
      const ss = s + (rand() - 0.5) * 9, top = wallH(s) * (0.55 + rand() * 0.45), len = top * (0.45 + rand() * 0.55), r = 0.18 + rand() * 0.55;
      const d = side * (C.halfWidth(ss) + 2.2 + rand() * 1.6 + (top / 30));
      const g = new THREE.CylinderGeometry(r, r * 0.15, len, 7, 3); const p = at(ss, d, C.baseY(ss) + top - len / 2); g.translate(p.x, p.y, p.z); parts.push(g);
    }
    mesh(s, mergeGeometries(parts), fallMat, { receive: false });
  }
  // ice arches and crystalline formations
  for (const [s, y] of [[415, 11], [555, 13], [760, 14], [1000, 15], [1555, 12], [1790, 11], [1975, 13]]) {
    const w = C.halfWidth(s) + 3, geo = new THREE.TorusGeometry(w, 1.1, 7, 40, Math.PI), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (noise(p.getX(i) * 0.7, p.getY(i) * 0.7 + p.getZ(i)) - 0.5) * 0.18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * (y / w) * k, p.getZ(i) * (1 + noise(i * 0.1, s))); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, iceMat); m.position.copy(at(s, 0, C.baseY(s) - 0.5)); m.rotation.y = -C.heading(s); add(s, m);
    for (let k = 0; k < 24; k++) {
      const a = 0.35 + rand() * (Math.PI - 0.7), ic = new THREE.Mesh(shard, iceMat);
      ic.scale.set(0.14, 0.6 + rand() * 1.7, 0.14); ic.rotation.x = Math.PI;
      ic.position.set(Math.cos(a) * w, Math.sin(a) * y - 0.8, 0); m.add(ic);
    }
  }
  for (let s = 640; s < 2150; s += 9 + rand() * 12) {
    const inCave = s > 1100 && s < 1450;
    if (!inCave && rand() < 0.6) continue;
    const side = rand() < 0.5 ? -1 : 1, mat = crystalMats[(rand() * 3) | 0];
    const d = side * (C.halfWidth(s) + 2 + rand()), base = C.baseY(s) + rand() * 3;
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(prism, mat); const h = 1 + rand() * (inCave ? 3.5 : 2.5);
      m.scale.set(h * 0.17, h, h * 0.17); m.position.copy(at(s + rand() * 2 - 1, d, base)); m.rotation.set((rand() - 0.5) * 1.1, rand() * 6, side * (0.25 + rand() * 0.7)); add(s, m);
    }
  }
  // wall-mounted neon tubes
  for (let s = 710; s < 1095; s += 22) for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 9), [GLOW.cyan, GLOW.magenta, GLOW.purple][(s / 22 + (side > 0 ? 1 : 0) | 0) % 3]);
    m.position.copy(at(s, side * (C.halfWidth(s) + 1.45), C.baseY(s) + 3 + noise(s, side) * 4)); m.rotation.y = -C.heading(s); add(s, m);
  }
  [[470, 'SHARP BENDS', 'magenta'], [770, 'MIND THE GAP', 'cyan'], [1135, 'NARROW ICE', 'purple'], [1545, 'ICE COLLAPSE', 'magenta'], [1850, 'BIG AIR', 'cyan'], [1990, 'RIDE THE RAIL  ▶', 'magenta']].forEach(([s, text, color], i) => {
    const side = i % 2 ? 1 : -1;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: T.sign(text, '#' + NEON[color].toString(16).padStart(6, '0')), transparent: true, color: new THREE.Color(1.3, 1.3, 1.3) }));
    m.position.copy(at(s, side * (C.halfWidth(s) - 0.4), C.baseY(s) + 4.6)); m.rotation.y = -C.heading(s) - side * 0.3; add(s, m);
  });
  // volumetric light shafts
  const rayMat = new THREE.MeshBasicMaterial({ map: T.rayTex(), transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: 0x9fd4ff });
  const rayMat2 = rayMat.clone(); rayMat2.color.set(0xb06aff); rayMat2.opacity = 0.15;
  const rays = [];
  for (let s = 100; s < 2300; s += 45 + rand() * 30) {
    const cave = s > 1100 && s < 1450;
    for (let k = 0; k < (cave ? 4 : 2); k++) {
      const h = cave ? 14 : 30, m = new THREE.Mesh(new THREE.PlaneGeometry(1.5 + rand() * 3, h), cave && rand() < 0.5 ? rayMat2 : rayMat);
      m.position.copy(at(s + rand() * 30, (rand() * 2 - 1) * C.halfWidth(s), C.baseY(s) + h / 2 - 1)); m.rotation.z = 0.35; add(s, m); rays.push(m);
    }
  }

  chunks.forEach(mergeStatic);

  return {
    chunks,
    // show only what this camera can see
    cull(s, far) {
      for (let i = 0; i < chunks.length; i++) { const s0 = i * CHUNK - CHUNK; chunks[i].visible = s0 < s + far && s0 + CHUNK > s - 90; }
      chunks.roof.visible = s > 900 && s < 1500;
    },
    materials: { iceMat, solidMat },
    geos: { lumpy, shard },
  };
}

export function buildSky(scene) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 p; uniform float time;
      float h(vec2 v){ return fract(sin(dot(v,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 v){ vec2 i=floor(v), f=fract(v); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float y = p.y; float a = atan(p.x, -p.z);
        vec3 c = mix(vec3(0.10,0.13,0.33), vec3(0.015,0.02,0.09), smoothstep(-0.05,0.55,y));
        c += vec3(0.33,0.08,0.32)*exp(-pow((y-0.02)*9.0,2.0))*(0.45+0.55*exp(-pow(a*1.4,2.0)));
        for(int i=0;i<3;i++){
          float fi=float(i);
          float band = y - 0.22 - fi*0.09 - 0.09*n(vec2(a*2.2+fi*7.0+time*0.03, fi));
          float cur = exp(-abs(band)*(band>0.0?11.0:45.0));
          float str = 0.35+0.65*n(vec2(a*26.0+time*0.25+fi*3.0, fi*4.0));
          vec3 ac = i==0?vec3(0.1,0.95,0.8): i==1?vec3(0.25,0.55,1.0):vec3(0.7,0.2,0.95);
          c += ac*cur*str*0.32*n(vec2(a*1.7-time*0.02+fi*11.0, 3.0));
        }
        vec2 g = vec2(a*160.0, y*160.0); vec2 id=floor(g);
        float star = step(0.985, h(id)) * smoothstep(0.35,0.0,length(fract(g)-0.5));
        c += vec3(0.8,0.9,1.0)*star*smoothstep(0.08,0.3,y)*(0.6+0.4*sin(time*2.0+h(id)*40.0));
        float moon = dot(p, normalize(vec3(-0.35,0.42,-0.84)));
        c += vec3(1.1,1.2,1.4)*smoothstep(0.9993,0.9995,moon) + vec3(0.15,0.2,0.4)*pow(max(moon,0.0),60.0);
        gl_FragColor = vec4(c,1.0);
      }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  const ranges = new THREE.Group();
  [[760, 190, 0x141a48, 0.0], [620, 130, 0x0f1438, 2.0], [470, 80, 0x0a0f2b, 4.0]].forEach(([radius, height, color, seed], k) => {
    const geo = new Geo(), N = 180;
    for (let i = 0; i < N; i++) {
      const v = (ii, top) => {
        const a = (ii % N) / N * Math.PI * 2;
        const peak = Math.pow(fbm(Math.cos(a) * 5 + seed * 3, Math.sin(a) * 5, 5), 2.2) * height * 2.4;
        const y = top === 2 ? peak : top === 1 ? peak * 0.72 : -260;
        const snow = top === 2 ? mix(color, 0x8ea6e0, 0.45 - k * 0.1) : new THREE.Color(color);
        return geo.v(V(Math.sin(a) * radius, y, -Math.cos(a) * radius), snow);
      };
      geo.quad(v(i, 0), v(i + 1, 0), v(i + 1, 1), v(i, 1)); geo.quad(v(i, 1), v(i + 1, 1), v(i + 1, 2), v(i, 2));
    }
    const m = new THREE.Mesh(geo.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.renderOrder = -9 + k; m.material.depthWrite = false; m.frustumCulled = false; ranges.add(m);
  });
  scene.add(ranges);
  return {
    follow(cam, time) {
      sky.position.copy(cam.position); ranges.position.set(cam.position.x, cam.position.y - 90, cam.position.z);
      sky.material.uniforms.time.value = time;
    },
  };
}
