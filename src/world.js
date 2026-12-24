// Builds the active track: snow surface, walls and drops, chasms, obstacles, rails,
// gates, then the scenery that makes each track its own place. dispose() removes it all.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as C from './course.js';
import { clamp, lerp, smooth, noise, fbm, rng } from './util.js';
import * as T from './textures.js';
import { mergeStatic } from './merge.js';
import { dress } from './scenery.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const at = (s, d, y, out = V(0, 0, 0)) => C.toWorld(s, d, y, out);
const CHUNK = 100;

export class Geo {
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
export function tint(g, fn) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = g.attributes.normal, col = [];
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
export const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(t, 0, 1));

// wall height (or, when negative, drop depth) along the course
export function wallAt(theme, s, side) {
  if (side && C.cliffAt(s, side)) return -55;
  const S = C.SECTIONS, i = C.sectionIndex(Math.max(0, s)), W = theme.walls;
  let h = W[i];
  if (i > 0) h = lerp(W[i - 1], h, smooth(S[i].s - 30, S[i].s + 30, s));
  if (i < S.length - 1 && s > S[i + 1].s - 30) h = lerp(h, W[i + 1], smooth(S[i + 1].s - 30, S[i + 1].s + 30, s));
  return h;
}
export const edgeAt = (s, side) => (side < 0 ? C.loBound(s) : C.hiBound(s));
export const sectionRange = (name) => {
  const i = C.SECTIONS.findIndex((x) => x.name === name);
  return i < 0 ? null : [C.SECTIONS[i].s, C.SECTIONS[i + 1]?.s ?? C.END];
};

export function buildWorld(scene, quality, theme) {
  const rand = rng(C.TRACK.seed * 31);
  const root = new THREE.Group(); scene.add(root);
  const chunks = [];
  const chunk = (s) => {
    const i = Math.max(0, Math.floor((s + CHUNK) / CHUNK));
    while (chunks.length <= i) { const g = new THREE.Group(); root.add(g); chunks.push(g); }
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
  const wallMat = std({ roughness: 0.42, metalness: 0.1, normalMap: nIce, flatShading: true, envMapIntensity: 0.8, emissive: theme.wall.emissive });
  const iceMat = new THREE.MeshPhysicalMaterial({ color: mix(theme.chasm.top, 0xffffff, 0.35), roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.78, clearcoat: 1, emissive: mix(theme.chasm.deep, theme.snow.ice, 0.45), flatShading: true });
  const solidMat = std({ roughness: 0.8, flatShading: true });
  const woodMat = std({ roughness: 0.92, flatShading: true });
  const metal = new THREE.MeshStandardMaterial({ color: 0x222a44, metalness: 0.85, roughness: 0.35 });
  const glows = new Map();
  const glow = (hex, strength = 2.4) => {
    const k = strength < 1.5 ? 1.3 : strength < 2.1 ? 1.8 : 2.6; // few levels, so neon merges into few draws
    const key = `${hex}:${k}`;
    if (!glows.has(key)) glows.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k * (theme.glow || 1)), toneMapped: false }));
    return glows.get(key);
  };
  const [N1, N2, N3] = theme.neon;

  // ---------- snow surface ----------
  const COL = Object.fromEntries(Object.entries(theme.snow).map(([k, v]) => [k, new THREE.Color(v)]));
  const keyS = new Set();
  for (const k of C.KICKERS) { keyS.add(k.s); keyS.add(k.s + 0.04); }
  for (const g of C.GAPS) { keyS.add(g.a); keyS.add(g.b); }
  const sList = [];
  for (let s = -60; s < C.END + 60; s += 1.25) sList.push(s);
  sList.push(...keyS); sList.sort((a, b) => a - b);
  const ND = 32;
  // on a cliff edge the snow stops just past where the rider would fall
  const spanAt = (s) => [C.cliffAt(s, -1) ? C.loBound(s) - 1 : C.loBound(s) - 1.6, C.cliffAt(s, 1) ? C.hiBound(s) + 1 : C.hiBound(s) + 1.6];
  const surfGeo = {}; // chunk:type -> Geo
  const getGeo = (s, type) => (surfGeo[`${Math.floor((s + CHUNK) / CHUNK)}:${type}`] ||= { s, type, geo: new Geo() }).geo;
  const tmpC = new THREE.Color();
  for (let i = 0; i < sList.length - 1; i++) {
    const s0 = sList[i], s1 = sList[i + 1];
    if (s1 - s0 < 0.001) continue;
    const sm = (s0 + s1) / 2, [lo0, hi0] = spanAt(s0), [lo1, hi1] = spanAt(s1);
    for (let j = 0; j < ND; j++) {
      const dm = (lerp(lo0, hi0, (j + 0.5) / ND) + lerp(lo1, hi1, (j + 0.5) / ND)) / 2;
      if (C.gapAt(sm, dm)) continue;
      const type = C.surfaceAt(sm, dm);
      const geo = getGeo(s0, type);
      const vert = (s, jj, lo, hi) => {
        const d = lerp(lo, hi, jj / ND);
        // sample just inside the quad so gap edges keep their real height
        const se = clamp(s, s0 + 0.001, s1 - 0.001);
        let y = C.groundY(se, d);
        if (C.gapAt(se, d)) y = C.baseY(s);
        const ao = 1 - 0.42 * smooth(-3, 1.6, Math.max(C.loBound(s) - d, d - C.hiBound(s)));
        tmpC.copy(COL[type]).multiplyScalar(ao * (0.9 + 0.2 * noise(s * 0.3, d * 0.4)));
        return geo.v(at(s, d, y), tmpC, d / 5, s / 5);
      };
      geo.quad(vert(s0, j, lo0, hi0), vert(s0, j + 1, lo0, hi0), vert(s1, j + 1, lo1, hi1), vert(s1, j, lo1, hi1));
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
    strip(k.s - 0.1, k.d - w, k.d + w, glow(N1));
    for (const side of [-1, 1]) for (let q = 1; q <= 3; q++) strip(k.s - q * k.len / 3.4, k.d + side * (w - 1.1), k.d + side * w, glow(N3), 0.3);
  }

  // ---------- chasms ----------
  for (const g of C.GAPS) {
    const hw = C.halfWidth(g.a) - 2.6;
    strip(g.b + 0.15, -hw, hw, glow(N2));
    for (const [s, back] of [[g.a, false], [g.b, true]]) {
      const geo = new Geo(), lo = C.loBound(s) - 1.6, hi = C.hiBound(s) + 1.6;
      for (let j = 0; j < 20; j++) for (let r = 0; r < 5; r++) {
        const v = (jj, rr) => {
          const d = lerp(lo, hi, jj / 20), t = rr / 5;
          const push = (back ? -1 : 1) * noise(jj * 1.7, rr * 2.1 + s) * 1.6 * t;
          const top = C.groundY(back ? s + 0.02 : s - 0.02, d);
          return geo.v(at(s + push, d, top - t * t * 55), mix(theme.chasm.top, theme.chasm.deep, t * 1.5), d / 6, t * 6);
        };
        if (back) geo.quad(v(j, r), v(j, r + 1), v(j + 1, r + 1), v(j + 1, r));
        else geo.quad(v(j, r), v(j + 1, r), v(j + 1, r + 1), v(j, r + 1));
      }
      mesh(s, geo.build(), wallMat);
    }
    const sm = (g.a + g.b) / 2, len = g.b - g.a;
    // what you see when you look down
    if (theme.chasm.lava || theme.chasm.street) {
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(C.halfWidth(sm) * 2 + 6, len + 8), theme.chasm.lava ? glow(0xff5208, 1.5) : new THREE.MeshBasicMaterial({ map: T.streetTex(N1, N2), color: new THREE.Color(1.6, 1.6, 1.6) }));
      floor.rotation.order = 'YXZ'; floor.rotation.set(-Math.PI / 2, -C.heading(sm), 0);
      floor.position.copy(at(sm, 0, C.baseY(g.b) - (theme.chasm.lava ? 13 : 30))); add(sm, floor);
    }
    for (const br of g.bridges) {
      const wood = C.TRACK.id === 'forest';
      const geo = new THREE.BoxGeometry(br.w * 2, wood ? 0.3 : 0.9, len + 1, 3, 1, 10);
      const p = geo.attributes.position;
      if (!wood) for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) - 2.4 * Math.pow(Math.abs(p.getZ(i)) / (len / 2), 2) - noise(p.getX(i) * 3, p.getZ(i)) * 0.7);
      geo.computeVertexNormals();
      const m = new THREE.Group();
      m.add(new THREE.Mesh(geo, wood ? new THREE.MeshStandardMaterial({ color: 0x4a2f20, roughness: 0.9 }) : C.TRACK.id === 'city' ? metal : iceMat));
      if (wood) for (let z = -len / 2; z <= len / 2; z += 1.1) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(br.w * 2 + 0.35, 0.1, 0.7), new THREE.MeshStandardMaterial({ color: 0x6b4830, roughness: 0.85 })); plank.position.set(0, 0.17, z); m.add(plank);
      }
      for (const x of [-1, 1]) { const edge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, len), glow(N1, 1.8)); edge.position.set(x * br.w, 0.2, 0); m.add(edge); }
      m.position.copy(at(sm, br.d, (C.baseY(g.a) + C.baseY(g.b)) / 2 - (wood ? 0.24 : 0.55)));
      m.rotation.order = 'YXZ'; m.rotation.y = -C.heading(sm);
      m.rotation.x = -Math.atan((C.baseY(g.a) - C.baseY(g.b)) / len);
      add(sm, m);
    }
  }

  // ---------- side walls, snow shelves and drops ----------
  const WSTEP = 5, ROWS = 7;
  const wallPoint = (s, side, r) => {
    const t = r / ROWS, W = wallAt(theme, s, side), edge = edgeAt(s, side), yOut = edge + side * 1.6;
    const gap = C.gapAt(s, yOut);
    const base = gap ? C.baseY(s) + 0.6 : C.groundY(s, yOut);
    if (W >= 0) {
      const H = W * (0.6 + 0.9 * fbm(s * 0.035, side * 9));
      const out = 1.6 + t * t * 9 + (r ? (fbm(s * 0.09 + r * 3.1, side * 5 + r) - 0.45) * Math.min(7, 1 + W * 0.3) : 0);
      return [at(s + (r ? (noise(s * 0.3, r * 7) - 0.5) * 3 : 0), edge + side * Math.max(1.5, out), base + (r ? t * H : -0.05)), t];
    }
    // the ground falls away: a rough cliff face going down
    const inner = C.cliffAt(s, side) ? 1 : 1.6, top = C.cliffAt(s, side) ? C.groundY(s, edge) : base;
    const out = inner + (r ? (fbm(s * 0.11 + r * 2.3, side * 4 + r) - 0.3) * 4 * t : 0);
    return [at(s, edge + side * out, (gap ? C.baseY(s) : top) + (r ? W * t * t : -0.02)), t];
  };
  for (let s0 = -60; s0 < C.END + 80; s0 += CHUNK) {
    const geo = new Geo();
    for (const side of [-1, 1]) for (let s = s0; s < s0 + CHUNK; s += WSTEP) for (let r = 0; r < ROWS; r++) {
      const down = wallAt(theme, s + WSTEP / 2, side) < 0;
      const v = (ss, rr) => {
        const [p, t] = wallPoint(ss, side, rr);
        const strata = 0.5 + 0.5 * Math.sin(p.y * 1.1 + fbm(ss * 0.05, rr) * 5);
        let c = down ? mix(theme.wall.hi, theme.wall.lo, t * 1.2 + strata * 0.2) : mix(theme.wall.lo, theme.wall.hi, t * 0.8 + strata * 0.25);
        if ((down ? rr === 0 : rr >= ROWS - 1) || noise(ss * 0.2, rr * 2) > 0.74) c = mix(theme.wall.cap, theme.wall.cap2, strata);
        return geo.v(p, c, ss / 9, p.y / 9);
      };
      const a = v(s, r), b = v(s + WSTEP, r), c = v(s + WSTEP, r + 1), d = v(s, r + 1);
      if ((side < 0) !== down) geo.quad(a, b, c, d); else geo.quad(a, d, c, b);
    }
    // land beyond the wall tops, so the valley has no open edges
    for (const side of [-1, 1]) for (let s = s0; s < s0 + CHUNK; s += WSTEP) {
      if (wallAt(theme, s + WSTEP / 2, side) < 0) continue;
      const v = (ss, out) => {
        const [p] = wallPoint(ss, side, ROWS);
        if (!out) return geo.v(p, mix(theme.wall.cap, theme.wall.cap2, 0.3), 0, 0);
        const rise = wallAt(theme, ss, side) > 4 ? 34 : 7;
        return geo.v(at(ss, side * 95, p.y - 4 + fbm(ss * 0.02, side) * rise), mix(theme.wall.shelf, theme.wall.cap2, noise(ss * 0.05, side) * 0.7), 10, ss / 9);
      };
      const a = v(s, 0), b = v(s + WSTEP, 0), c = v(s + WSTEP, 1), d = v(s, 1);
      if (side < 0) geo.quad(a, b, c, d); else geo.quad(a, d, c, b);
    }
    if (geo.p.length) mesh(s0, geo.build(), wallMat);
  }

  // ---------- tunnel roof ----------
  let roof = null, roofRange = null;
  if (theme.roof) {
    roofRange = sectionRange(theme.roof.section);
    const [r0, r1] = roofRange;
    const geo = new Geo(), N = 16;
    for (let s = r0 + 8; s < r1 - 8; s += 4) for (let j = 0; j < N; j++) {
      if (noise(s * 0.07, j * 0.5) > theme.roof.holes && j > 3 && j < N - 4) continue;
      const v = (ss, jj) => {
        const t = jj / N, d = lerp(C.loBound(ss) - 3.5, C.hiBound(ss) + 3.5, t);
        const rough = theme.roof.holes > 1 ? 0 : (fbm(ss * 0.15, jj * 0.7) - 0.5) * 4;
        return geo.v(at(ss, d, C.baseY(ss) + 6.5 + Math.sin(t * Math.PI) * 6.5 + rough), mix(theme.roof.lo, theme.roof.hi, fbm(ss * 0.06, jj * 0.3) * 1.6 - 0.3), ss / 7, jj / 3);
      };
      geo.quad(v(s, j), v(s + 4, j), v(s + 4, j + 1), v(s, j + 1));
    }
    const m = wallMat.clone(); m.side = THREE.DoubleSide;
    roof = new THREE.Mesh(geo.build(), m); roof.userData.keep = true; root.add(roof);
  }

  // ---------- the ridge between a side route and the main run ----------
  for (const b of C.BRANCHES) {
    const geo = new Geo(), N = 5;
    const PROFILE = [[-0.75, -0.3], [-0.5, 1.5], [0, 2.5], [0.5, 1.5], [0.75, -0.3]];
    for (let s = b.s0 + b.open; s < b.s1 - b.open - 0.1; s += 3) {
      const s2 = Math.min(s + 3, b.s1 - b.open);
      for (let j = 0; j < N - 1; j++) {
        const v = (ss, jj) => {
          const [dx, h] = PROFILE[jj];
          const end = smooth(b.s0 + b.open, b.s0 + b.open + 6, ss) * (1 - smooth(b.s1 - b.open - 6, b.s1 - b.open, ss));
          const d = b.side * (C.halfWidth(ss) + 0.5) + dx;
          return geo.v(at(ss, d, C.baseY(ss) + h * end * (0.75 + 0.5 * noise(ss * 0.4, jj))), h > 1.8 ? mix(theme.wall.cap, theme.wall.cap2, noise(ss, jj)) : mix(theme.wall.lo, theme.wall.hi, noise(ss * 0.3, jj * 2)), ss / 5, jj);
        };
        geo.quad(v(s, j), v(s, j + 1), v(s2, j + 1), v(s2, j));
      }
    }
    mesh(b.s0 + b.open, geo.build(), wallMat);
    // entrance marker: bright for open routes, a single faint blaze for hidden ones
    const s = b.s0 + b.open - 2, post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.2, 6), glow(b.hidden ? N3 : N2, b.hidden ? 0.9 : 2.6));
    post.position.copy(at(s, b.side * (C.halfWidth(s) + 0.6), C.baseY(s) + 1.6)); add(s, post);
    if (!b.hidden) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshBasicMaterial({ map: T.sign(`${b.side < 0 ? '◀ ' : ''}${b.name}${b.side > 0 ? ' ▶' : ''}`, '#' + new THREE.Color(N2).getHexString()), transparent: true }));
      sign.position.copy(at(b.s0 - 4, b.side * (C.halfWidth(b.s0) - 1.5), C.baseY(b.s0) + 3.8)); sign.rotation.y = -C.heading(b.s0); add(b.s0, sign);
    }
    // boost chevrons on the floor of the route
    for (let ss = b.s0 + 34; ss < b.s1 - 24; ss += 9) for (const x of [-1, 1]) {
      const d = b.side * (C.halfWidth(ss) + 1.2 + b.w / 2);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.22), glow(N1, 1.7));
      bar.position.copy(at(ss, d + x * 0.5, C.groundY(ss, d + x * 0.5) + 0.06)); bar.rotation.y = -C.heading(ss) - x * 0.6; add(ss, bar);
    }
  }

  // ---------- obstacles (sized from the collision data) ----------
  const snowRock = (x, y, z, ny) => ny > 0.55 ? new THREE.Color(theme.wall.cap) : mix(0x232b47, 0x4a5578, noise(x * 4, y * 4));
  const darkRock = (x, y, z) => noise(x * 3 + y * 5, z * 3) > 0.68 ? new THREE.Color(0xff5a14) : mix(0x0c090c, 0x35262a, noise(x * 4, y * 4));
  const iceBlock = (x, y, z, ny) => ny > 0.6 ? new THREE.Color(0xe8f4ff) : mix(theme.snow.ice, theme.chasm.top, y + 0.4);
  const GEOS = {
    rock: [1, 2, 3].map((k) => tint(lumpy(k * 7, 2, 0.7), snowRock)),
    block: [1, 2].map((k) => tint(lumpy(k * 13, 1, 0.5), iceBlock)),
    lavarock: [1, 2, 3].map((k) => tint(lumpy(k * 11, 1, 0.8), darkRock)),
    debris: [1, 2].map((k) => tint(lumpy(k * 17, 0, 0.9), (x, y, z, ny) => ny > 0.6 ? new THREE.Color(theme.wall.cap) : mix(theme.wall.lo, theme.wall.hi, noise(x * 3, z * 3) * 1.6))),
  };
  GEOS.lowrock = GEOS.rock; GEOS.boulder = C.TRACK.id === 'inferno' ? GEOS.lavarock : GEOS.rock;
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
  const crystalMats = theme.neon.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.3, flatShading: true }));
  const basaltMat = new THREE.MeshStandardMaterial({ color: 0x1c1418, roughness: 0.6, metalness: 0.2, flatShading: true });
  const bark = new THREE.MeshStandardMaterial({ color: 0x3a281e, roughness: 0.95 });
  const snowCap = new THREE.MeshStandardMaterial({ color: theme.wall.cap, roughness: 0.85 });

  const makeObstacle = (o) => {
    const g = new THREE.Group();
    const M = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = M(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
    if (o.type === 'pine') { const m = M(pineGeo, pineMat); m.scale.set(o.r * 1.5, o.h, o.r * 1.5); m.rotation.y = o.id; }
    else if (GEOS[o.type]) {
      const list = GEOS[o.type], m = M(list[o.id % list.length], o.type === 'block' ? solidMat : solidMat);
      m.scale.set(o.r, o.h * 0.65, o.r); m.position.y = o.h * (o.type === 'lowrock' ? 0.2 : 0.35); m.rotation.y = o.id * 2.1;
    } else if (o.type === 'spike' || o.type === 'shard') {
      for (let k = 0; k < 4; k++) {
        const m = M(shard, iceMat), a = k * 2.1 + o.id;
        m.scale.set(o.r * (k ? 0.45 : 0.65), o.h * (k ? 0.45 + 0.1 * k : 1), o.r * (k ? 0.45 : 0.65));
        if (k) { m.position.set(Math.cos(a) * o.r * 0.55, 0, Math.sin(a) * o.r * 0.55); m.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); }
      }
    } else if (o.type === 'crystal' || o.type === 'basalt') {
      const mat = o.type === 'basalt' ? basaltMat : crystalMats[o.id % 3];
      for (let k = 0; k < 4; k++) {
        const m = M(prism, mat), a = k * 2.3 + o.id;
        m.scale.set(o.r * (k ? 0.45 : 0.8), o.h * (k ? 0.3 + 0.12 * k : 1), o.r * (k ? 0.45 : 0.8));
        if (k) { m.position.set(Math.cos(a) * o.r * 0.6, 0, Math.sin(a) * o.r * 0.6); m.rotation.set(Math.sin(a) * 0.45, a, -Math.cos(a) * 0.45); }
      }
      if (o.type === 'basalt') box(0.09, o.h * 0.6, 0.09, glow(0xff5a14, 2), o.r * 0.66, o.h * 0.3, 0);
    } else if (o.type === 'stump') {
      M(new THREE.CylinderGeometry(o.r * 0.6, o.r, o.h, 9), bark).position.y = o.h / 2;
      M(new THREE.CylinderGeometry(o.r * 0.66, o.r * 0.66, 0.18, 9), snowCap).position.y = o.h;
    } else if (o.type === 'branch') { // a frozen dead bough lying across the snow
      for (let k = 0; k < 6; k++) {
        const m = M(new THREE.CylinderGeometry(0.03, k ? 0.07 : 0.17, k ? 0.9 : o.r * 2, 5), k % 2 ? bark : snowCap);
        if (k) { m.position.set((k - 3.2) * 0.4, o.h * 0.55, 0); m.rotation.set((k % 2 ? 0.5 : -0.5), 0, (k - 3) * 0.3); }
        else { m.rotation.z = Math.PI / 2; m.position.y = o.h * 0.3; }
      }
      g.rotation.y = -C.heading(o.s);
    } else if (o.type === 'cabin') {
      const w = o.r * 1.6;
      box(w, o.h * 0.55, w, bark, 0, o.h * 0.275, 0);
      for (const k of [-1, 1]) { const roofSide = box(w * 0.78, 0.22, w * 1.18, snowCap, k * w * 0.29, o.h * 0.68, 0); roofSide.rotation.z = -k * 0.62; }
      for (const x of [-0.28, 0.28]) box(0.5, 0.6, 0.06, glow(0xffb347, 2.2), x * w, o.h * 0.3, w / 2 + 0.02);
      box(0.4, 0.8, 0.4, basaltMat, w * 0.28, o.h * 0.82, -w * 0.2);
      g.rotation.y = -C.heading(o.s);
    } else if (o.type === 'car') { // abandoned hover-car, half buried
      box(o.r * 1.7, o.h * 0.42, o.r * 1.2, metal, 0, o.h * 0.3, 0);
      box(o.r * 0.9, o.h * 0.3, o.r * 1.1, iceMat, -o.r * 0.1, o.h * 0.65, 0);
      box(o.r * 0.95, 0.14, o.r * 1.15, snowCap, -o.r * 0.1, o.h * 0.86, 0);
      for (const [x, c] of [[o.r * 0.86, N1], [-o.r * 0.86, 0xff3040]]) box(0.06, 0.12, o.r, glow(c, 2.6), x, o.h * 0.34, 0);
      g.rotation.y = -C.heading(o.s) + (o.id % 3 - 1) * 0.35;
    } else if (o.type === 'pylon') {
      box(o.r * 1.1, o.h, o.r * 1.1, metal, 0, o.h / 2, 0);
      for (let y = 0.6; y < o.h; y += 1.1) box(o.r * 1.16, 0.1, o.r * 1.16, glow(o.id % 2 ? N1 : N2, 2.2), 0, y, 0);
    } else if (o.type === 'barrier') {
      for (const x of [-0.85, 0.85]) M(new THREE.CylinderGeometry(0.07, 0.1, o.h, 8), metal).position.set(x * o.r, o.h / 2, 0);
      for (const y of [0.45, 0.85]) box(o.r * 1.9, 0.14, 0.12, y > 0.6 ? glow(N2) : glow(N3), 0, o.h * y, 0);
      g.rotation.y = -C.heading(o.s);
    }
    g.position.copy(at(o.s, o.d, C.groundY(o.s, o.d) - 0.08)); add(o.s, g);
  };
  C.OBSTACLES.forEach(makeObstacle);

  // ---------- pits, steam vents, laser emitters ----------
  const disc = (s, d, r, mat, lift) => {
    const geo = new THREE.CircleGeometry(r, 26); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, c = at(s, d, 0), hd = C.heading(s);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const ds = x * Math.sin(hd) - z * Math.cos(hd), dd = x * Math.cos(hd) + z * Math.sin(hd);
      p.setY(i, C.groundY(s + ds, d + dd) + lift); p.setX(i, x + c.x); p.setZ(i, z + c.z);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); add(s, m); return m;
  };
  for (const p of C.PITS) {
    if (p.type === 'lava') { disc(p.s, p.d, p.r * 1.08, basaltMat, 0.04); disc(p.s, p.d, p.r * 0.85, glow(0xff5208, 1.7), 0.09); disc(p.s, p.d, p.r * 0.4, glow(0xffc040, 2), 0.11); }
    else if (p.type === 'water') { disc(p.s, p.d, p.r * 1.1, snowCap, 0.03); disc(p.s, p.d, p.r * 0.9, new THREE.MeshStandardMaterial({ color: 0x03141a, roughness: 0.04, metalness: 0.8 }), 0.07); }
    else { disc(p.s, p.d, p.r, new THREE.MeshStandardMaterial({ color: mix(theme.snow.ice, 0x081030, 0.6), roughness: 1 }), 0.05); disc(p.s, p.d, p.r * 0.55, new THREE.MeshStandardMaterial({ color: 0x060a1c, roughness: 1 }), 0.08); }
  }
  for (const v of C.VENTS) {
    disc(v.s, v.d, v.r * 1.15, basaltMat, 0.05); disc(v.s, v.d, v.r * 0.7, glow(0xffe0c0, 1.5), 0.1);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(v.r, 0.12, 6, 24), glow(0xff8a30, 2));
    ring.rotation.x = Math.PI / 2; ring.position.copy(at(v.s, v.d, C.groundY(v.s, v.d) + 0.15)); add(v.s, ring);
  }
  for (const l of C.LASERS) for (const d of [l.d0, l.d1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.5, 0.3), metal); post.position.copy(at(l.s, d, C.groundY(l.s, d) + 0.6)); add(l.s, post);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.36), glow(0xff2040, 2.8)); eye.position.copy(post.position); eye.position.y += 0.75; add(l.s, eye);
  }
  // warning beacons where the snow slides, wind socks where it blows
  for (const z of C.SLIDES) for (let s = z.s0; s <= z.s1; s += 10) {
    const d = z.side * (C.halfWidth(s) + 0.3), m = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2, 0.25), glow(0xffb020, 2.2));
    m.position.copy(at(s, d, C.groundY(s, d) + 1)); add(s, m);
  }
  for (const z of C.CLIFFS) for (let s = z.s0; s <= z.s1; s += 6) {
    const d = z.side * C.halfWidth(s), m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), glow(0xff3060, 2.4));
    m.position.copy(at(s, d, C.groundY(s, d) + 0.4)); add(s, m);
  }

  // ---------- rails ----------
  for (const r of C.RAILS) {
    const pts = [];
    for (let s = r.s0; s <= r.s1 + 0.01; s += (r.s1 - r.s0) / 24) { const p = C.railPoint(r, s); pts.push(at(s, p.d, p.y)); }
    const curve = new THREE.CatmullRomCurve3(pts);
    mesh(r.s0, new THREE.TubeGeometry(curve, 60, 0.085, 10), glow(theme.neon[r.color], 2.6), { receive: false });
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

  // ---------- gates ----------
  const gate = (s, color, label, sub, height = 7, width) => {
    const g = new THREE.Group(), w = width || C.halfWidth(s) + 0.9;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, height + 1.5, 0.55), metal); post.position.set(side * w, height / 2, 0); post.castShadow = true; g.add(post);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, height, 8), glow(color)); tube.position.set(side * (w - 0.34), height / 2, 0.1); g.add(tube);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.6, 0.35, 0.45), metal); beam.position.y = height; g.add(beam);
    const line = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.08, 0.5), glow(color)); line.position.y = height - 0.22; g.add(line);
    const pw = Math.min(11, w * 1.5);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(pw, pw / 4), new THREE.MeshBasicMaterial({ map: T.sign(label, '#' + new THREE.Color(color).getHexString(), sub), transparent: true, color: new THREE.Color(1.35, 1.35, 1.35) }));
    panel.position.set(0, height + pw / 8 + 0.2, 0.3); g.add(panel);
    g.position.copy(at(s, 0, C.baseY(s) - 0.3)); g.rotation.y = -C.heading(s); add(s, g);
  };
  const inTunnel = (s) => roofRange && s >= roofRange[0] && s < roofRange[1];
  gate(28, N1, C.TRACK.name, `${(C.LENGTH / 1000).toFixed(1)} KM  •  ${C.TRACK.sub}`, 6.5);
  C.CHECKPOINTS.forEach((s, i) => gate(s, i % 2 ? N2 : N1, C.SECTIONS[C.sectionIndex(s)].name, `CHECKPOINT ${i + 1}`, inTunnel(s) ? 4.8 : 6.5));
  gate(C.LENGTH, 0xffffff, 'FINISH', C.TRACK.tagline, 9, 14);
  for (let s = C.LENGTH - 120; s < C.LENGTH + 140; s += 12) for (const side of [-1, 1]) {
    const d = side * (C.halfWidth(s) + 0.4), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), metal);
    pole.position.copy(at(s, d, C.groundY(s, d) + 2)); add(s, pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.6), glow(theme.neon[(s / 12 | 0) % 3], 1.3));
    flag.material.side = THREE.DoubleSide; flag.position.copy(pole.position); flag.position.y += 1; flag.rotation.y = -C.heading(s); add(s, flag);
  }
  // marker lamps along both edges give speed and direction cues
  for (let s = 40; s < C.LENGTH; s += 16) for (const side of [-1, 1]) {
    const d = edgeAt(s, side) + side * 0.7;
    if (C.gapAt(s, d) || C.cliffAt(s, side)) continue;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), glow(side < 0 ? N1 : N2));
    lamp.position.copy(at(s, d, C.groundY(s, d) + 0.55)); add(s, lamp);
  }

  // ---------- what makes this place itself ----------
  const animated = [];
  dress({ theme, rand, add, mesh, at, glow, std, T, iceMat, wallMat, solidMat, woodMat, metal, basaltMat, bark, snowCap, crystalMats, pineGeo, pineMat, shard, prism, lumpy, tint, mix, animated, root, Geo, quality });

  chunks.forEach(mergeStatic);

  return {
    theme, chunks,
    // show only what this camera can see
    cull(s, far) {
      for (let i = 0; i < chunks.length; i++) { const s0 = i * CHUNK - CHUNK; chunks[i].visible = s0 < s + far && s0 + CHUNK > s - 90; }
      if (roof) roof.visible = s > roofRange[0] - 200 && s < roofRange[1] + 60;
    },
    update(time) { for (const fn of animated) fn(time); },
    materials: { iceMat, solidMat, metal, basaltMat, bark, snowCap, woodMat },
    geos: { shard, GEOS },
    glow,
    dispose() {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const mats = o.material ? [].concat(o.material) : [];
        for (const m of mats) { m.map?.dispose(); m.dispose(); }
      });
      for (const m of [...Object.values(MAT), iceMat, solidMat, woodMat, wallMat, metal, basaltMat, bark, snowCap, pineMat, ...crystalMats]) m.dispose();
      nSnow.dispose(); nIce.dispose(); nRough.dispose();
      scene.remove(root);
    },
  };
}
