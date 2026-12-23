// The 2.3 km course, described in track coordinates: s = metres down the course,
// d = metres right of the centre line. Physics and rendering both read this file,
// so what you see is exactly what you collide with.
import { clamp, lerp, smooth, noise, rng } from './util.js';

export const LENGTH = 2300;
export const END = 2460; // run-out past the finish gate
export const START_S = 12;

export const SECTIONS = [
  { name: 'FROZEN SUMMIT', s: 0, grade: 0.23, hw: 13, surf: 'powder' },
  { name: 'ICEFALL', s: 300, grade: 0.33, hw: 10.5, surf: 'packed' },
  { name: 'NEON CANYON', s: 700, grade: 0.26, hw: 11, surf: 'packed' },
  { name: 'CRYSTAL CAVERNS', s: 1100, grade: 0.24, hw: 7, surf: 'packed' },
  { name: 'AVALANCHE PASS', s: 1450, grade: 0.28, hw: 10.5, surf: 'powder' },
  { name: 'FINAL DESCENT', s: 1800, grade: 0.36, hw: 11.5, surf: 'packed' },
  { name: 'FINISH ZONE', s: 2150, grade: 0.22, hw: 13, surf: 'packed' },
];
export const sectionIndex = (s) => { let i = 0; while (i < SECTIONS.length - 1 && s >= SECTIONS[i + 1].s) i++; return i; };

export const CHECKPOINTS = [300, 700, 1100, 1450, 1800, 2150];

// ---------- centre line ----------
const STEP = 2, S0 = -80;
const N = Math.ceil((END + 200 - S0) / STEP) + 1;
const CX = new Float64Array(N), CY = new Float64Array(N), CZ = new Float64Array(N), PHI = new Float64Array(N);
const blend = (s, key) => {
  const i = sectionIndex(s), cur = SECTIONS[i];
  let v = cur[key];
  if (i > 0 && s < cur.s + 30) v = lerp(SECTIONS[i - 1][key], v, smooth(cur.s - 30, cur.s + 30, s));
  if (i < SECTIONS.length - 1 && s > SECTIONS[i + 1].s - 30) v = lerp(cur[key], SECTIONS[i + 1][key], smooth(SECTIONS[i + 1].s - 30, SECTIONS[i + 1].s + 30, s));
  return v;
};
const headingAt = (s) => {
  const env = smooth(20, 140, s) * (1 - smooth(2180, 2260, s));
  return env * (0.34 * Math.sin(s / 118) + 0.22 * Math.sin(s / 61 + 1.7)) * (s > 300 && s < 700 ? 1.25 : 1);
};
{
  let x = 0, y = 620, z = 0;
  for (let i = 0; i < N; i++) {
    const s = S0 + i * STEP;
    CX[i] = x; CY[i] = y; CZ[i] = z; PHI[i] = headingAt(s);
    const g = s > END - 40 ? 0.04 : blend(clamp(s, 0, LENGTH), 'grade');
    x += Math.sin(PHI[i]) * STEP; z -= Math.cos(PHI[i]) * STEP; y -= g * STEP;
  }
}
const sample = (arr, s) => { const f = clamp((s - S0) / STEP, 0, N - 1.001); const i = f | 0; return arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
export const baseY = (s) => sample(CY, s);
export const heading = (s) => sample(PHI, s);
export const curvature = (s) => (heading(s + 4) - heading(s - 4)) / 8;
export const halfWidth = (s) => blend(clamp(s, 0, LENGTH), 'hw');
export function toWorld(s, d, y, out) {
  const p = heading(s);
  out.x = sample(CX, s) + Math.cos(p) * d;
  out.z = sample(CZ, s) + Math.sin(p) * d;
  out.y = y;
  return out;
}

// ---------- jumps and gaps ----------
// kicker: ramp from s-len to s, `h` metres high, centred at d with half width w
export const KICKERS = [
  { s: 238, len: 12, h: 1.7, d: 0, w: 5 },
  { s: 452, len: 11, h: 1.5, d: -4, w: 3.2 },
  { s: 590, len: 14, h: 2.3, d: 0, w: 30 },
  { s: 800, len: 14, h: 2.3, d: 0, w: 30 },
  { s: 945, len: 14, h: 2.4, d: 0, w: 30 },
  { s: 1340, len: 9, h: 1.0, d: 0, w: 3 },
  { s: 1570, len: 14, h: 2.3, d: 0, w: 30 },
  { s: 1880, len: 18, h: 3.6, d: 0, w: 7 },
  { s: 2020, len: 16, h: 2.8, d: 0, w: 30 },
  { s: 2196, len: 16, h: 2.6, d: 0, w: 8 },
];
// gap: no ground between a and b (bridges, if any, are the exception)
export const GAPS = [
  { a: 590, b: 603, bridges: [] },
  { a: 800, b: 815, bridges: [{ d: -8.2, w: 1.5 }] },
  { a: 945, b: 962, bridges: [] },
  { a: 1570, b: 1584, bridges: [], collapse: true },
  { a: 2020, b: 2040, bridges: [] },
];
export const gapAt = (s, d) => {
  for (const g of GAPS) if (s > g.a && s < g.b && !g.bridges.some((br) => Math.abs(d - br.d) < br.w)) return g;
  return null;
};

// ---------- surfaces ----------
const P = (s0, s1, d0, d1, type) => ({ s0, s1, d0, d1, type });
export const PATCHES = [
  P(150, 215, -13, 13, 'packed'),
  P(330, 400, -3, 11, 'ice'), P(470, 540, -11, 4, 'ice'), P(620, 690, -11, 11, 'powder'),
  P(840, 900, -11, 0, 'ice'),
  P(1110, 1190, -7, 7, 'ice'), P(1270, 1330, -7, 7, 'ice'), P(1390, 1440, -7, 1, 'rough'),
  P(1460, 1540, -11, 11, 'rough'), P(1650, 1720, -11, 11, 'rough'), P(1740, 1790, -2, 11, 'ice'),
  P(1900, 1960, -12, 12, 'powder'), P(2060, 2110, -12, 0, 'ice'), P(2110, 2140, -12, 12, 'rough'),
];
export function surfaceAt(s, d) {
  for (const p of PATCHES) {
    const wob = (noise(s * 0.12, p.s0) - 0.5) * 3;
    if (s >= p.s0 + wob && s < p.s1 + wob && d >= p.d0 + wob && d <= p.d1 + wob) return p.type;
  }
  return SECTIONS[sectionIndex(s)].surf;
}

export function groundY(s, d) {
  if (gapAt(s, d)) return baseY(s) - 80;
  const hw = halfWidth(s);
  let y = baseY(s);
  const edge = Math.abs(d) - (hw - 2.6);
  if (edge > 0) y += 0.2 * edge * edge;
  for (const k of KICKERS) {
    if (s > k.s - k.len && s <= k.s) {
      const t = (s - (k.s - k.len)) / k.len;
      const side = 1 - smooth(k.w - 0.6, k.w + 1, Math.abs(d - k.d));
      y += k.h * t * t * side;
    }
  }
  const surf = surfaceAt(s, d);
  if (surf === 'rough') y += (noise(s * 0.9, d * 0.9) - 0.5) * 0.22;
  else if (surf === 'powder') y += (noise(s * 0.11, d * 0.14) - 0.5) * 0.45;
  return y;
}

// ---------- rails ----------
// h0/h1 = height above the base line at each end; the rail is straight in height.
const R = (s0, s1, d0, d1, h = 0.55, color = 0) => ({ s0, s1, d0, d1, h, color });
export const RAILS = [
  R(262, 290, 4, 4),
  R(720, 765, -3, -3, 0.55, 1),
  R(786, 838, 4.5, 3, 0.6, 0),       // bridges the first canyon gap
  R(862, 905, -5, 2, 0.55, 1),
  R(928, 988, -4.5, -4.5, 0.65, 2),  // bridges the second canyon gap
  R(1010, 1070, 5, -5, 0.55, 0),
  R(1215, 1262, -2.5, 2.5, 0.55, 2),
  R(1610, 1645, 3, 3, 0.55, 1),
  R(1820, 1855, -6, -6, 0.55, 0),
  R(1998, 2058, 5.5, 5.5, 0.7, 2),   // bridges the big gap
  R(2070, 2105, 4, -2, 0.55, 1),
  R(2160, 2185, -5, -5, 0.55, 0),
];
export function railPoint(r, s) {
  const t = clamp((s - r.s0) / (r.s1 - r.s0), 0, 1);
  const a = baseY(r.s0) + r.h, b = baseY(r.s1) + r.h;
  const d = lerp(r.d0, r.d1, t);
  const overGap = GAPS.some((g) => r.s0 < g.a && r.s1 > g.b);
  // gap rails fly straight and clear the kicker lip; others follow the snow
  let y;
  if (overGap) y = lerp(a, b, t) + Math.sin(Math.PI * t) * 2.2;
  else y = baseY(s) + r.h;
  return { d, y };
}

// ---------- obstacles ----------
// radius r and height h are used for both the mesh and the collision.
export const OBSTACLES = [];
const O = (type, s, d, r, h) => OBSTACLES.push({ type, s, d, r, h, id: OBSTACLES.length });
{
  const rand = rng(77);
  const clearOf = (s, d, r) => {
    if (KICKERS.some((k) => s > k.s - k.len - 14 && s < k.s + 8 && Math.abs(d - k.d) < k.w + r + 1)) return false;
    if (GAPS.some((g) => s > g.a - 34 && s < g.b + 52)) return false;
    if (RAILS.some((rl) => s > rl.s0 - 16 && s < rl.s1 + 10 && d > Math.min(rl.d0, rl.d1) - r - 1.8 && d < Math.max(rl.d0, rl.d1) + r + 1.8)) return false;
    if (CHECKPOINTS.some((c) => s > c - 14 && s < c + 40)) return false;
    if ([1165, 1300, 1380].some((g) => Math.abs(s - g) < 24)) return false; // clear run-in to each gate
    return true;
  };
  const scatter = (s0, s1, every, types) => {
    let lastD = 0;
    for (let s = s0; s < s1; s += every * (0.75 + rand() * 0.5)) {
      const [type, r, h] = types[(rand() * types.length) | 0];
      const hw = halfWidth(s);
      for (let tries = 0; tries < 8; tries++) {
        const d = (rand() * 2 - 1) * (hw - r - 1);
        if (Math.abs(d - lastD) < 3 || !clearOf(s, d, r)) continue;
        O(type, s, d, r, h); lastD = d; break;
      }
    }
  };
  scatter(70, 300, 22, [['pine', 0.7, 6], ['rock', 1.1, 1.5]]);
  scatter(330, 700, 17, [['spike', 0.8, 3.2], ['block', 1.2, 1.4], ['rock', 1.0, 1.3]]);
  scatter(730, 1100, 24, [['barrier', 1.1, 1.0], ['spike', 0.8, 3]]);
  scatter(1130, 1440, 17, [['crystal', 0.9, 3.5], ['spike', 0.7, 2.6]]);
  scatter(1470, 1800, 19, [['rock', 1.2, 1.6], ['block', 1.3, 1.5], ['pine', 0.7, 6]]);
  scatter(1820, 2150, 23, [['spike', 0.9, 3.4], ['barrier', 1.1, 1.0], ['rock', 1.1, 1.5]]);
  // narrow ice passages in the caverns: paired walls with a gate between
  for (const [s, gate] of [[1165, -2], [1300, 2.2], [1380, -1.5]]) {
    const hw = halfWidth(s);
    for (let d = -hw + 0.9; d < hw - 0.5; d += 1.7) if (Math.abs(d - gate) > 2.9) O('crystal', s, d, 0.85, 3 + rand() * 2);
  }
}
// falling ice in Avalanche Pass: warning ring first, then an obstacle
export const FALLING = [
  { s: 1500, d: -3 }, { s: 1528, d: 4 }, { s: 1618, d: -4 }, { s: 1668, d: 1 },
  { s: 1695, d: -5 }, { s: 1732, d: 3.5 }, { s: 1765, d: -1 },
].map((f, i) => ({ ...f, r: 1.3, h: 2.2, id: i, lead: 70 }));
