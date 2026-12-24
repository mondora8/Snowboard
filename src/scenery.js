// Set dressing: the part of each track that no other track has.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as C from './course.js';
import { noise } from './util.js';
import { mergeStatic } from './merge.js';
import { wallAt, edgeAt, sectionRange } from './world.js';

export function dress(k) { DRESS[C.TRACK.id](k); shafts(k); warnings(k); }

const SHAFTS = { glacier: [0x9fd4ff, 0xb06aff, 0.11], forest: [0xa8ffd8, 0x9fc8ff, 0.1], inferno: [0xff7a30, 0xc040ff, 0.09], city: [0x40e8ff, 0xff40d0, 0.08], apocalypse: [0xcfe0ff, 0x8fb0ff, 0.07] };
// volumetric light shafts
function shafts({ rand, add, at, T }) {
  const [c1, c2, op] = SHAFTS[C.TRACK.id];
  const mat = new THREE.MeshBasicMaterial({ map: T.rayTex(), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: c1 });
  const mat2 = mat.clone(); mat2.color.set(c2);
  for (let s = 100; s < C.LENGTH; s += 45 + rand() * 30) {
    for (let j = 0; j < 2; j++) {
      const h = 28, m = new THREE.Mesh(new THREE.PlaneGeometry(1.5 + rand() * 3, h), rand() < 0.5 ? mat2 : mat);
      m.position.copy(at(s + rand() * 30, (rand() * 2 - 1) * C.halfWidth(s), C.baseY(s) + h / 2 - 1)); m.rotation.z = C.TRACK.id === 'inferno' ? 0 : 0.35; add(s, m);
    }
  }
}

const WARN = {
  glacier: [[470, 'SHARP BENDS'], [770, 'MIND THE GAP'], [1135, 'NARROW ICE'], [1545, 'ICE COLLAPSE'], [1850, 'BIG AIR'], [1990, 'RIDE THE RAIL  ▶']],
  forest: [[390, 'FALLING TREES'], [775, 'THIN ICE'], [1100, 'VILLAGE'], [1480, 'WOLF RIDGE'], [2030, 'BIG AIR']],
  inferno: [[350, 'LAVA BELOW'], [870, 'UNSTABLE ICE'], [1475, 'ERUPTION ZONE'], [2040, 'FINAL LEAP']],
  city: [[345, 'NEON HIGHWAY'], [790, 'ROOF GAPS'], [1155, 'SKY RAILS  ▲'], [1555, 'LASER GATES'], [2050, 'SKYLINE LEAP']],
  apocalypse: [[345, 'CLIFF EDGE'], [950, 'COLLAPSE'], [1260, 'THE ABYSS'], [1495, 'CROSSWINDS'], [2180, 'THE FINAL LEAP']],
};
function warnings({ add, at, T, theme }) {
  WARN[C.TRACK.id].forEach(([s, text], i) => {
    const side = i % 2 ? 1 : -1;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: T.sign(text, '#' + new THREE.Color(theme.neon[i % 2]).getHexString()), transparent: true, color: new THREE.Color(1.3, 1.3, 1.3) }));
    m.position.copy(at(s, side * (C.halfWidth(s) - 0.4), C.baseY(s) + 4.6)); m.rotation.y = -C.heading(s) - side * 0.3; add(s, m);
  });
}

// cylinder stretched between two points
function beam(a, b, r0, r1, mat, sides = 8) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, sides), mat);
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
const outside = (s, side, off) => edgeAt(s, side) + side * off;
const groundAtEdge = (s, side) => C.groundY(s, edgeAt(s, side) + side * 1.5);

function icicleFalls({ rand, mesh, at, iceMat, theme }, spots) {
  const mat = iceMat.clone(); mat.opacity = 0.65;
  for (const [s, side] of spots) {
    const parts = [];
    for (let k = 0; k < 34; k++) {
      const ss = s + (rand() - 0.5) * 9, top = Math.max(8, wallAt(theme, ss)) * (0.55 + rand() * 0.45), len = top * (0.45 + rand() * 0.55), r = 0.18 + rand() * 0.55;
      const g = new THREE.CylinderGeometry(r, r * 0.15, len, 7, 3), p = at(ss, outside(ss, side, 2.2 + rand() * 1.6 + top / 30), C.baseY(ss) + top - len / 2);
      g.translate(p.x, p.y, p.z); parts.push(g);
    }
    mesh(s, mergeGeometries(parts), mat, { receive: false });
  }
}

function arches({ rand, add, at, iceMat, shard }, list, material = iceMat) {
  for (const [s, y] of list) {
    const w = C.halfWidth(s) + 3, geo = new THREE.TorusGeometry(w, 1.1, 7, 40, Math.PI), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (noise(p.getX(i) * 0.7, p.getY(i) * 0.7 + p.getZ(i)) - 0.5) * 0.18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * (y / w) * k, p.getZ(i) * (1 + noise(i * 0.1, s))); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, material); m.position.copy(at(s, 0, C.baseY(s) - 0.5)); m.rotation.y = -C.heading(s); add(s, m);
    for (let j = 0; j < 20; j++) {
      const a = 0.35 + rand() * (Math.PI - 0.7), ic = new THREE.Mesh(shard, iceMat);
      ic.scale.set(0.14, 0.6 + rand() * 1.7, 0.14); ic.rotation.x = Math.PI;
      ic.position.set(Math.cos(a) * w, Math.sin(a) * y - 0.8, 0); m.add(ic);
    }
  }
}

const DRESS = {
  glacier(k) {
    const { rand, add, at, glow, pineGeo, pineMat, prism, crystalMats } = k;
    icicleFalls(k, [[360, 1], [520, -1], [660, 1], [760, -1], [880, 1], [1040, -1], [1520, 1], [1700, -1], [1940, 1]]);
    arches(k, [[415, 11], [555, 13], [760, 14], [1000, 15], [1555, 12], [1790, 11], [1975, 13]]);
    for (const [s0, s1, step] of [[-30, 300, 4], [2150, 2450, 5], [1470, 1800, 14]]) for (let s = s0; s < s1; s += step * (0.6 + rand())) {
      const side = rand() < 0.5 ? -1 : 1, m = new THREE.Mesh(pineGeo, pineMat), h = 3 + rand() * 5;
      m.scale.set(h * 0.24, h, h * 0.24); m.position.copy(at(s, outside(s, side, 0.9 + rand() * 1.2), groundAtEdge(s, side) - 0.3)); m.castShadow = true; add(s, m);
    }
    for (let s = 640; s < 2150; s += 9 + rand() * 12) {
      const inCave = s > 1100 && s < 1450;
      if (!inCave && rand() < 0.6) continue;
      const side = rand() < 0.5 ? -1 : 1, mat = crystalMats[(rand() * 3) | 0];
      const d = outside(s, side, 2 + rand()), base = C.baseY(s) + rand() * 3;
      for (let j = 0; j < 5; j++) {
        const m = new THREE.Mesh(prism, mat); const h = 1 + rand() * (inCave ? 3.5 : 2.5);
        m.scale.set(h * 0.17, h, h * 0.17); m.position.copy(at(s + rand() * 2 - 1, d, base)); m.rotation.set((rand() - 0.5) * 1.1, rand() * 6, side * (0.25 + rand() * 0.7)); add(s, m);
      }
    }
    for (let s = 710; s < 1095; s += 22) for (const side of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 9), glow([0x2ff3ff, 0xff3fc8, 0x8a4dff][(s / 22 + (side > 0 ? 1 : 0) | 0) % 3]));
      m.position.copy(at(s, outside(s, side, 1.45), C.baseY(s) + 3 + noise(s, side) * 4)); m.rotation.y = -C.heading(s); add(s, m);
    }
  },

  forest(k) {
    const { rand, add, at, glow, pineGeo, pineMat, bark, snowCap, mix, theme, mesh, Geo, std, lumpy, solidMat, tint } = k;
    const tree = (s, d, y, h) => { const m = new THREE.Mesh(pineGeo, pineMat); m.scale.set(h * 0.24, h, h * 0.24); m.position.copy(at(s, d, y)); m.rotation.y = rand() * 6; add(s, m); };
    // three ranks of giant pines on both sides, thinning over the lake
    const lake = sectionRange('FROZEN LAKE'), ridge = sectionRange('WOLF RIDGE');
    for (const side of [-1, 1]) for (let rank = 0; rank < 3; rank++) for (let s = -40; s < C.END + 40; s += (rank ? 7 : 4.5) * (0.6 + rand() * 0.9)) {
      if (wallAt(theme, s, side) < 0) continue;
      if (s > lake[0] && s < lake[1] && (rank < 1 || rand() < 0.5)) continue;
      const d = outside(s, side, 0.8 + rank * 4.5 + rand() * 3);
      tree(s, d, groundAtEdge(s, side) - 0.6 + rank * 1.4, 6 + rand() * 8 + rank * 2);
    }
    // fallen giants: trunks bridging the trail overhead and lying beside it
    const giants = sectionRange('FALLEN GIANTS');
    for (let s = giants[0] + 25; s < giants[1] - 15; s += 42) {
      const w = C.halfWidth(s) + 3, y = C.baseY(s) + 4.6 + rand() * 1.4, tilt = rand() * 2 - 1;
      add(s, beam(at(s - 1.5, -w, y - tilt), at(s + 1.5, w, y + tilt), 0.85, 0.6, bark));
      add(s, beam(at(s - 1.5, -w, y - tilt + 0.55), at(s + 1.5, w, y + tilt + 0.5), 0.45, 0.3, snowCap, 6));
      const side = rand() < 0.5 ? -1 : 1, d = outside(s + 16, side, 1.6);
      add(s + 16, beam(at(s + 8, d, C.baseY(s + 8) + 0.9), at(s + 26, d + side, C.baseY(s + 26) + 0.9), 0.9, 0.75, bark));
    }
    // lake: reeds and a frozen shore
    for (let s = lake[0] + 8; s < lake[1]; s += 3) for (const side of [-1, 1]) {
      if (rand() < 0.45) continue;
      const d = outside(s, side, -0.2 + rand() * 1.2);
      add(s, beam(at(s, d, C.groundY(s, d) - 0.1), at(s + rand() - 0.5, d + rand() - 0.5, C.groundY(s, d) + 0.6 + rand()), 0.035, 0.01, bark, 4));
    }
    // abandoned village: cabins, broken fences and a few lanterns still burning
    const village = sectionRange('ABANDONED VILLAGE');
    for (const side of [-1, 1]) for (let s = village[0] + 6; s < village[1] - 6; s += 13 + rand() * 6) {
      const d = outside(s, side, 3.4), y = groundAtEdge(s, side), w = 4 + rand() * 2, h = 3 + rand() * 1.6;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 1.1), bark); body.position.y = h / 2; g.add(body);
      for (const e of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(w * 0.66, 0.3, w * 1.35), snowCap); r.position.set(e * w * 0.27, h + w * 0.16, 0); r.rotation.z = -e * 0.58; g.add(r); }
      for (const z of [-0.25, 0.25]) if (rand() < 0.65) { const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.7), glow(0xffb347, 1.8)); win.position.set(-side * (w / 2 + 0.02), h * 0.55, z * w); g.add(win); }
      g.position.copy(at(s, d, y - 0.2)); g.rotation.y = -C.heading(s) + (rand() - 0.5) * 0.3; add(s, g);
    }
    for (const side of [-1, 1]) for (let s = village[0]; s < village[1]; s += 3.2) {
      const d = outside(s, side, 0.9), y = C.groundY(s, d);
      add(s, beam(at(s, d, y - 0.2), at(s, d, y + 0.8 + rand() * 0.3), 0.08, 0.07, bark, 5));
      if (rand() < 0.7) add(s, beam(at(s, d, y + 0.55), at(s + 3.2, outside(s + 3.2, side, 0.9), C.groundY(s + 3.2, outside(s + 3.2, side, 0.9)) + 0.5), 0.05, 0.05, bark, 4));
      if (rand() < 0.14) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), glow(0xffa030, 3)); l.position.copy(at(s, d, y + 1.3)); add(s, l); }
    }
    // wolf ridge: crags and watching wolves against the moon
    const crag = tint(lumpy(5, 1, 0.9), (x, y, z, ny) => ny > 0.7 ? new THREE.Color(theme.wall.cap) : mix(theme.wall.lo, theme.wall.hi, noise(x * 3, z * 3) * 1.5));
    for (let s = ridge[0] + 20; s < ridge[1]; s += 55) {
      const side = (s / 55 | 0) % 2 ? 1 : -1, d = outside(s, side, 9), y = C.baseY(s) + 1;
      const rock = new THREE.Mesh(crag, solidMat); rock.scale.set(3.5, 3.4, 3.5); rock.position.copy(at(s, d, y)); add(s, rock);
      const wolf = new THREE.Group(), dark = new THREE.MeshBasicMaterial({ color: 0x020607 });
      const part = (w, h, l, x, yy, z, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), dark); m.position.set(x, yy, z); m.rotation.x = rx; wolf.add(m); };
      part(0.42, 0.55, 1.25, 0, 0.85, 0); part(0.3, 0.75, 0.34, 0, 1.3, 0.6, 0.55); part(0.24, 0.24, 0.6, 0, 1.75, 0.95, -0.85); part(0.12, 0.2, 0.7, 0, 0.8, -0.85, 0.6);
      for (const x of [-0.15, 0.15]) for (const z of [-0.45, 0.45]) part(0.11, 0.65, 0.13, x, 0.32, z);
      for (const x of [-0.07, 0.07]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 5, 4), glow(0xd8ff60, 4)); eye.position.set(x, 1.83, 1.13); wolf.add(eye); }
      wolf.position.copy(at(s, d - side, y + 3)); wolf.rotation.y = -C.heading(s) - side * 1.9; wolf.scale.setScalar(1.3); add(s, wolf);
    }
    // thickets along the side routes hide their mouths
    for (const b of C.BRANCHES) for (let s = b.s0 - 6; s < b.s0 + b.open - 8; s += 3.5) tree(s, b.side * (C.halfWidth(s) - 0.1), C.baseY(s) - 2.6, 4 + rand() * 2);
    void mesh; void Geo; void std;
  },

  inferno(k) {
    const { rand, add, at, glow, basaltMat, lumpy, tint, mix, solidMat, mesh, theme, root, animated, iceMat, shard } = k;
    // glowing veins in the walls
    for (let s = -20; s < C.END; s += 6) for (const side of [-1, 1]) {
      const W = wallAt(theme, s, side);
      if (W < 4 || rand() > 0.5) continue;
      const y = C.baseY(s) + 0.6 + rand() * W * 0.45, d = outside(s, side, 1.55 + (y - C.baseY(s)) * 0.06);
      add(s, beam(at(s, d, y), at(s + 2 + rand() * 4, d + rand() * 0.4 - 0.2, y + rand() * 3 - 1.5), 0.09, 0.02, glow(0xff5a10, 2.4), 4));
    }
    // lava lakes far below the open ridges, flowing rivers along the walled parts
    for (let s0 = -40; s0 < C.END; s0 += 40) {
      const s = s0 + 20;
      for (const side of [-1, 1]) {
        if (wallAt(theme, s, side) >= 0) continue;
        const lake = new THREE.Mesh(new THREE.PlaneGeometry(46, 44), glow(0xff4a06, 1.35));
        lake.rotation.order = 'YXZ'; lake.rotation.set(-Math.PI / 2, -C.heading(s), 0); lake.position.copy(at(s, side * (C.halfWidth(s) + 24), C.baseY(s + 22) - 12)); add(s, lake);
        for (let j = 0; j < 5; j++) {
          const crust = new THREE.Mesh(lumpy(j + 3, 0, 0.8), basaltMat); crust.scale.set(2 + rand() * 4, 0.3, 2 + rand() * 4);
          crust.position.copy(at(s + rand() * 36 - 18, side * (C.halfWidth(s) + 7 + rand() * 30), C.baseY(s + 22) - 11.8)); add(s, crust);
        }
      }
    }
    // melting ice and black crags
    const crag = tint(lumpy(9, 1, 1.0), (x, y, z) => noise(x * 4, y * 6 + z) > 0.72 ? new THREE.Color(0x5a2418) : mix(0x07050a, 0x2a1e24, noise(x * 3, z * 3) * 1.4));
    for (let s = 20; s < C.END; s += 8 + rand() * 10) {
      const side = rand() < 0.5 ? -1 : 1;
      if (wallAt(theme, s, side) < 0) continue;
      const d = outside(s, side, 1.8 + rand());
      if (s < 800 && rand() < 0.45) for (let j = 0; j < 3; j++) { const m = new THREE.Mesh(shard, iceMat); m.scale.set(0.4, 1.5 + rand() * 2.5, 0.4); m.position.copy(at(s + j * 0.6, d, groundAtEdge(s, side) - 0.2)); add(s, m); }
      else { const m = new THREE.Mesh(crag, solidMat); const h = 1.5 + rand() * 3; m.scale.set(1.3, h, 1.3); m.position.copy(at(s, d, groundAtEdge(s, side) + h * 0.3)); m.rotation.y = rand() * 6; add(s, m); }
    }
    // rock arches in the eruption zone
    const arch = basaltMat.clone(); arch.emissive.set(0x3a0c02);
    arches(k, [[900, 12], [1530, 13], [1700, 12], [1990, 14]], arch);
    // smoke columns rising off the mountain
    const puff = new THREE.SpriteMaterial({ map: k.T.softDot(), color: 0x2a1418, transparent: true, opacity: 0.55, depthWrite: false });
    const columns = [];
    for (let s = 150; s < C.END; s += 190) {
      const side = (s / 190 | 0) % 2 ? 1 : -1, base = at(s, side * (C.halfWidth(s) + 16), C.baseY(s) - 4);
      for (let j = 0; j < 9; j++) { const sp = new THREE.Sprite(puff); root.add(sp); columns.push({ sp, base, j }); }
    }
    animated.push((t) => { for (const { sp, base, j } of columns) { const u = (t * 0.06 + j / 9) % 1; sp.position.set(base.x + Math.sin(u * 5 + j) * 2, base.y + u * 45, base.z); sp.scale.setScalar(3 + u * 16); } });
    void mesh;
  },

  city(k) {
    const { rand, add, at, glow, metal, snowCap, T, theme, root, animated, mesh } = k;
    const [N1, N2, N3] = theme.neon;
    const towers = [0, 1, 2].map((i) => new THREE.MeshBasicMaterial({ map: T.windowsTex([N1, N2, N3][i], i + 1) }));
    const tower = (s, d, base, w, h, i) => {
      const geo = new THREE.BoxGeometry(w, h, w), uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * (w / 8), uv.getY(j) * (h / 16));
      const m = new THREE.Mesh(geo, towers[i % 3]); m.position.copy(at(s, d, base + h / 2)); m.rotation.y = -C.heading(s) + (rand() - 0.5) * 0.2; add(s, m);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, 0.7, w * 1.06), snowCap); cap.position.copy(m.position); cap.position.y += h / 2; cap.rotation.y = m.rotation.y; add(s, cap);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.25, h, 0.25), glow([N1, N2, N3][(i + 1) % 3], 1.8)); edge.position.copy(at(s, d - Math.sign(d) * (w / 2 + 0.1), base + h / 2)); add(s, edge);
    };
    const metro = sectionRange('FROZEN METRO');
    for (const side of [-1, 1]) for (let rank = 0; rank < 2; rank++) for (let s = -40; s < C.END + 40; s += 17 + rand() * 13) {
      if (s > metro[0] - 10 && s < metro[1] + 10) continue;
      const drop = wallAt(theme, s, side) < 0;
      const d = outside(s, side, (drop ? 9 : 5) + rank * 20 + rand() * 6);
      // on the rooftops the towers rise from far below, around you
      const base = C.baseY(s) - (drop ? 45 : 6);
      tower(s, d, base, 7 + rand() * 6, (drop ? 30 : 12) + rand() * (rank ? 55 : 30), (rand() * 3) | 0);
    }
    // billboards
    ['NOVA // 9', 'CRYO-CORP', 'ヴォルト', 'SLEEP LESS', 'ORBITAL NOODLE', 'AURORA', 'ZERO KELVIN', 'HYPERLINE'].forEach((text, i) => {
      const s = 110 + i * 270, side = i % 2 ? 1 : -1;
      if (s > metro[0] - 20 && s < metro[1]) return;
      const col = [N1, N2, N3][i % 3];
      const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map: T.sign(text, '#' + new THREE.Color(col).getHexString()), transparent: true, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide }));
      m.position.copy(at(s, outside(s, side, 4), C.baseY(s) + 8 + (i % 3) * 2)); m.rotation.y = -C.heading(s) - side * 0.5; add(s, m);
    });
    // overpasses, street lamps, roof edges
    for (const s of [150, 250, 430, 560, 660, 1180, 1350, 2000, 2150]) {
      const w = C.halfWidth(s) + 9, y = C.baseY(s) + 10.5;
      add(s, beam(at(s, -w, y), at(s, w, y), 0.7, 0.7, metal, 6));
      add(s, beam(at(s + 0.8, -w, y - 0.7), at(s + 0.8, w, y - 0.7), 0.12, 0.12, glow(s % 2 ? N2 : N1, 2.4), 5));
      for (const side of [-1, 1]) add(s, beam(at(s, side * w, C.baseY(s) - 12), at(s, side * w, y), 0.6, 0.6, metal, 6));
    }
    for (let s = 20; s < C.LENGTH; s += 21) for (const side of [-1, 1]) {
      if (wallAt(theme, s, side) < 0) {
        add(s, beam(at(s, outside(s, side, 1.6), C.groundY(s, outside(s, side, 1.4)) + 0.15), at(s + 14, outside(s + 14, side, 1.6), C.groundY(s + 14, outside(s + 14, side, 1.4)) + 0.15), 0.14, 0.14, glow(side < 0 ? N1 : N2, 1.9), 5));
        continue;
      }
      if (s > metro[0] && s < metro[1]) continue;
      const d = outside(s, side, 1.8), y = groundAtEdge(s, side);
      add(s, beam(at(s, d, y - 0.3), at(s, d, y + 5.5), 0.12, 0.09, metal, 6));
      add(s, beam(at(s, d, y + 5.4), at(s, d - side * 1.4, y + 5.3), 0.11, 0.11, glow(side < 0 ? N1 : N3, 3), 5));
    }
    // metro: ribbed light rings and platform stripes
    for (let s = metro[0] + 12; s < metro[1] - 10; s += 14) {
      const w = C.halfWidth(s) + 2.4, ring = new THREE.Mesh(new THREE.TorusGeometry(w, 0.14, 5, 28, Math.PI), glow((s / 14 | 0) % 2 ? N1 : N2, 2.2));
      ring.position.copy(at(s, 0, C.baseY(s) - 0.2)); ring.scale.y = Math.min(1, 9 / w); ring.rotation.y = -C.heading(s); add(s, ring);
    }
    // trains running on an elevated line beside the sky rails
    const rails = sectionRange('SKY RAIL DISTRICT');
    for (let s = rails[0]; s < rails[1]; s += 10) for (const side of [-1, 1]) add(s, beam(at(s, side * (C.halfWidth(s) + 7), C.baseY(s) + 5), at(s + 10, side * (C.halfWidth(s + 10) + 7), C.baseY(s + 10) + 5), 0.3, 0.3, metal, 5));
    const trains = [-1, 1].map((side) => {
      const g = new THREE.Group();
      for (let c = 0; c < 4; c++) {
        const car = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 8), metal); car.position.z = c * 8.6; g.add(car);
        for (const x of [-1.22, 1.22]) { const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 7), glow(side < 0 ? N1 : N2, 2.4)); win.position.set(x, 0.3, c * 8.6); g.add(win); }
      }
      mergeStatic(g); root.add(g); return { g, side };
    });
    animated.push((t) => { for (const { g, side } of trains) { const s = rails[0] + ((t * 38 * side + 900) % (rails[1] - rails[0]) + (rails[1] - rails[0])) % (rails[1] - rails[0]); g.position.copy(at(s, side * (C.halfWidth(s) + 7), C.baseY(s) + 6.4)); g.rotation.y = -C.heading(s); } });
    void mesh;
  },

  apocalypse(k) {
    const { rand, add, at, lumpy, tint, mix, solidMat, theme, glow, mesh, Geo, wallMat, root, animated } = k;
    icicleFalls(k, [[200, 1], [430, -1], [860, 1], [1160, 1], [1350, -1], [1570, -1], [1900, -1]]);
    const crag = tint(lumpy(21, 1, 1.1), (x, y, z, ny) => ny > 0.55 ? new THREE.Color(theme.wall.cap) : mix(theme.wall.lo, theme.wall.hi, noise(x * 3, y * 3 + z) * 1.5));
    // broken pillars standing out of the abyss
    for (let s = 30; s < C.END; s += 16 + rand() * 18) {
      const side = rand() < 0.5 ? -1 : 1;
      const drop = wallAt(theme, s, side) < 0;
      const m = new THREE.Mesh(crag, solidMat), h = 4 + rand() * (drop ? 22 : 8);
      m.scale.set(2 + rand() * 3, h, 2 + rand() * 3);
      m.position.copy(at(s, outside(s, side, (drop ? 9 : 6) + rand() * 24), C.baseY(s) - (drop ? 22 : -1))); m.rotation.y = rand() * 6; add(s, m);
    }
    // gigantic summits close by
    const geo = new Geo();
    const peak = (s, d, r, h) => {
      const c = at(s, d, C.baseY(s) - 70), top = c.clone(); top.y += h;
      const ring = 9;
      for (let j = 0; j < ring; j++) {
        const v = (jj, f) => {
          const a = (jj % ring) / ring * Math.PI * 2, rr = r * (1 - f) * (0.7 + noise(jj % ring + s, f * 9) * 0.7);
          return geo.v(new THREE.Vector3(c.x + Math.cos(a) * rr, c.y + h * f, c.z + Math.sin(a) * rr), f > 0.6 ? mix(theme.wall.cap2, theme.wall.cap, f) : mix(theme.wall.lo, theme.wall.hi, noise(jj, f * 5) * 1.6), jj, f * 8);
        };
        for (let f = 0; f < 4; f++) geo.quad(v(j, f / 4), v(j, (f + 1) / 4), v(j + 1, (f + 1) / 4), v(j + 1, f / 4));
      }
    };
    for (let s = 0; s < C.END + 200; s += 150) { const side = (s / 150) % 2 ? 1 : -1; peak(s, side * (120 + rand() * 50), 55 + rand() * 30, 150 + rand() * 90); }
    mesh(1200, geo.build(), wallMat).userData.keep = true;
    const summits = root.children.flatMap((c) => c.children).filter((o) => o.userData.keep);
    for (const o of summits) root.add(o); // always visible, not culled with a chunk
    // torn marker flags streaming in the wind
    const flags = [];
    for (let s = 60; s < C.LENGTH; s += 48) {
      const side = (s / 48 | 0) % 2 ? 1 : -1, d = side * (C.halfWidth(s) + 0.2), y = C.groundY(s, d);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 5), k.metal); pole.position.copy(at(s, d, y + 1.5)); add(s, pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.55), new THREE.MeshBasicMaterial({ color: s % 96 ? 0xff3050 : 0xffc030, side: THREE.DoubleSide }));
      flag.userData.keep = true; flag.position.copy(at(s, d + 0.7, y + 2.7)); flag.rotation.y = -C.heading(s); add(s, flag); flags.push({ flag, y: -C.heading(s), s });
    }
    animated.push((t) => { for (const f of flags) f.flag.rotation.y = f.y + Math.sin(t * 9 + f.s) * 0.35 + C.windAt(f.s, t) * 0.1; });
    void glow;
  },
};
