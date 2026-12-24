// The active track, described in track coordinates: s = metres down the course,
// d = metres right of the centre line. Physics and rendering both read this module,
// so what you see is exactly what you collide with. load() swaps tracks.
import { clamp, lerp, smooth, noise, rng } from './util.js';

export const START_S = 12;

// radius and height of every solid thing, used for both the mesh and the collision
export const KINDS = {
  pine: [0.7, 6], rock: [1.1, 1.5], spike: [0.8, 3.2], block: [1.2, 1.4], barrier: [1.1, 1.0], crystal: [0.9, 3.5],
  stump: [0.7, 0.9], branch: [1.1, 0.8], lowrock: [0.9, 0.7], cabin: [2.3, 4.2], basalt: [1.0, 3], lavarock: [1.2, 1.5],
  car: [1.35, 1.3], pylon: [0.6, 5], debris: [1.2, 1.2], shard: [0.8, 3], boulder: [1.6, 2.4],
};

export let TRACK, LENGTH, END, SECTIONS, CHECKPOINTS, KICKERS, GAPS, PATCHES, RAILS, BRANCHES, PITS, VENTS, LASERS, MOVERS, MINES, SLIDES, WIND, CLIFFS, FALLING, OBSTACLES, GATES;

const STEP = 2, S0 = -80;
let CX, CY, CZ, PHI;

export const sectionIndex = (s) => { let i = 0; while (i < SECTIONS.length - 1 && s >= SECTIONS[i + 1].s) i++; return i; };
const blend = (s, key) => {
  const i = sectionIndex(s), cur = SECTIONS[i];
  let v = cur[key];
  if (i > 0 && s < cur.s + 30) v = lerp(SECTIONS[i - 1][key], v, smooth(cur.s - 30, cur.s + 30, s));
  if (i < SECTIONS.length - 1 && s > SECTIONS[i + 1].s - 30) v = lerp(cur[key], SECTIONS[i + 1][key], smooth(SECTIONS[i + 1].s - 30, SECTIONS[i + 1].s + 30, s));
  return v;
};
const headingAt = (s) => {
  const [a, fa, b, fb, ph] = TRACK.curve;
  const env = smooth(20, 140, s) * (1 - smooth(LENGTH - 120, LENGTH - 40, s));
  return env * (a * Math.sin(s / fa) + b * Math.sin(s / fb + ph)) * blend(clamp(s, 0, LENGTH), 'twist');
};

const sample = (arr, s) => { const f = clamp((s - S0) / STEP, 0, arr.length - 1.001); const i = f | 0; return arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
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

// ---------- side routes, cliffs, edges ----------
// extra width a side route adds on one side at s
const extra = (s, side) => {
  let e = 0;
  for (const b of BRANCHES) if (b.side === side && s > b.s0 && s < b.s1) e = Math.max(e, (b.w + 1) * smooth(b.s0, b.s0 + 14, s) * (1 - smooth(b.s1 - 20, b.s1, s)));
  return e;
};
export const loBound = (s) => -halfWidth(s) - extra(s, -1);
export const hiBound = (s) => halfWidth(s) + extra(s, 1);
export const branchAt = (s, d) => BRANCHES.find((b) => s > b.s0 && s < b.s1 && d * b.side > halfWidth(s) + 0.5) || null;
// the solid ridge between the main run and a side route
export const dividerAt = (s) => BRANCHES.filter((b) => s > b.s0 + b.open && s < b.s1 - b.open).map((b) => ({ b, d: b.side * (halfWidth(s) + 0.5) }));
export const cliffAt = (s, side) => CLIFFS.some((c) => c.side === side && s > c.s0 && s < c.s1);

// ---------- gaps ----------
export const platformD = (p, t) => p.d + p.amp * Math.sin((t * Math.PI * 2) / p.period + p.phase);
// gap: no ground between a and b, except on bridges and (given a time) moving platforms
export const gapAt = (s, d, t) => {
  for (const g of GAPS) {
    if (s <= g.a || s >= g.b) continue;
    if (g.bridges.some((br) => Math.abs(d - br.d) < br.w)) continue;
    if (t != null && g.platform && Math.abs(d - platformD(g.platform, t)) < g.platform.w) continue;
    return g;
  }
  return null;
};

// ---------- surfaces and ground ----------
export function surfaceAt(s, d) {
  const br = branchAt(s, d);
  if (br) return br.surf;
  for (const p of PATCHES) {
    const wob = (noise(s * 0.12, p.s0) - 0.5) * 3;
    if (s >= p.s0 + wob && s < p.s1 + wob && d >= p.d0 + wob && d <= p.d1 + wob) return p.type;
  }
  return SECTIONS[sectionIndex(s)].surf;
}

export function groundY(s, d, t) {
  if (gapAt(s, d, t)) return baseY(s) - 80;
  let y = baseY(s);
  const hi = hiBound(s), lo = loBound(s);
  if (!cliffAt(s, 1) && d > hi - 2.6) y += 0.2 * (d - hi + 2.6) ** 2;
  if (!cliffAt(s, -1) && d < lo + 2.6) y += 0.2 * (lo + 2.6 - d) ** 2;
  for (const k of KICKERS) {
    if (s > k.s - k.len && s <= k.s) {
      const u = (s - (k.s - k.len)) / k.len;
      y += k.h * u * u * (1 - smooth(k.w - 0.6, k.w + 1, Math.abs(d - k.d)));
    }
  }
  for (const p of PITS) { const q = Math.hypot(s - p.s, d - p.d) / p.r; if (q < 1) y -= (p.type === 'lava' ? 0.18 : 0.45) * (1 - q * q); }
  const surf = surfaceAt(s, d);
  if (surf === 'rough') y += (noise(s * 0.9, d * 0.9) - 0.5) * 0.22;
  else if (surf === 'powder') y += (noise(s * 0.11, d * 0.14) - 0.5) * 0.45;
  return y;
}

// ---------- rails ----------
export function railPoint(r, s) {
  const t = clamp((s - r.s0) / (r.s1 - r.s0), 0, 1);
  const d = lerp(r.d0, r.d1, t);
  // gap rails fly straight and clear the kicker lip; others follow the snow
  const y = r.overGap ? lerp(baseY(r.s0) + r.h, baseY(r.s1) + r.h, t) + Math.sin(Math.PI * t) * 2.2 : baseY(s) + r.h;
  return { d, y };
}

// ---------- moving and timed hazards ----------
export const moverD = (m, t) => m.d + m.amp * Math.sin((t * Math.PI * 2) / m.period + m.phase);
export const cycleOn = (h, t) => (t + h.phase) % h.period < h.on;
export const windAt = (s, t) => {
  let w = 0;
  for (const z of WIND) if (s > z.s0 && s < z.s1) {
    const env = smooth(z.s0, z.s0 + 40, s) * (1 - smooth(z.s1 - 40, z.s1, s));
    w += z.force * env * (0.65 * Math.sin(t * 0.8 + z.phase) + 0.35 * Math.sin(t * 2.3 + z.phase * 2));
  }
  return w;
};

// ---------- load ----------
export function load(track) {
  TRACK = track;
  LENGTH = track.length; END = LENGTH + 160;
  SECTIONS = track.sections.map(([name, s, grade, hw, surf, twist = 1]) => ({ name, s, grade, hw, surf, twist }));
  CHECKPOINTS = SECTIONS.slice(1).map((x) => x.s);

  const n = Math.ceil((END + 200 - S0) / STEP) + 1;
  CX = new Float64Array(n); CY = new Float64Array(n); CZ = new Float64Array(n); PHI = new Float64Array(n);
  let x = 0, y = 620, z = 0;
  for (let i = 0; i < n; i++) {
    const s = S0 + i * STEP;
    CX[i] = x; CY[i] = y; CZ[i] = z; PHI[i] = headingAt(s);
    const g = s > END - 40 ? 0.04 : blend(clamp(s, 0, LENGTH), 'grade');
    x += Math.sin(PHI[i]) * STEP; z -= Math.cos(PHI[i]) * STEP; y -= g * STEP;
  }

  KICKERS = (track.kickers || []).map(([s, len, h, d, w]) => ({ s, len, h, d, w }));
  GAPS = (track.gaps || []).map((g) => ({ bridges: [], ...g }));
  PATCHES = (track.patches || []).map(([s0, s1, d0, d1, type]) => ({ s0, s1, d0, d1, type }));
  RAILS = (track.rails || []).map(([s0, s1, d0, d1, color = 0, h = 0.55]) => ({ s0, s1, d0, d1, h, color, overGap: GAPS.some((g) => s0 < g.a && s1 > g.b) }));
  BRANCHES = (track.branches || []).map((b) => ({ open: 48, boost: 17, surf: 'ice', ...b }));
  PITS = (track.pits || []).map(([s, d, r, type = 'snow']) => ({ s, d, r, type }));
  VENTS = (track.vents || []).map(([s, d]) => ({ s, d, r: 1.5 }));
  LASERS = (track.lasers || []).map(([s, d0, d1, period, on, phase = 0], id) => ({ s, d0, d1, period, on, phase, h: 1.1, id }));
  MOVERS = (track.movers || []).map(([kind, s, d, amp, period, phase = 0], id) => ({ kind, s, d, amp, period, phase, r: KINDS[kind][0], h: KINDS[kind][1], id }));
  MINES = (track.mines || []).map(([s, d], id) => ({ s, d, id, lead: 60, fuse: 1.5, blast: 2.4 }));
  SLIDES = (track.slides || []).map(([s0, s1, side, period, on, phase = 0]) => ({ s0, s1, side, period, on, phase, force: 7 }));
  WIND = (track.wind || []).map(([s0, s1, force, phase = 0]) => ({ s0, s1, force, phase }));
  CLIFFS = (track.cliffs || []).map(([s0, s1, side]) => ({ s0, s1, side }));
  FALLING = (track.falling || []).map(([s, d, kind = 'ice'], id) => ({ s, d, kind, id, lead: 70, r: 1.3, h: kind === 'tree' ? 0.9 : 2.2 }));
  GATES = (track.gates || []).map(([s, gate, kind]) => ({ s, gate, kind }));
  buildObstacles();
}

function buildObstacles() {
  OBSTACLES = [];
  const rand = rng(TRACK.seed);
  const O = (type, s, d, r = KINDS[type][0], h = KINDS[type][1]) => OBSTACLES.push({ type, s, d, r, h, id: OBSTACLES.length });
  const near = (list, s, m) => list.some((o) => Math.abs(o.s - s) < m);
  const clearOf = (s, d, r) => {
    if (KICKERS.some((k) => s > k.s - k.len - 14 && s < k.s + 8 && Math.abs(d - k.d) < k.w + r + 1)) return false;
    if (GAPS.some((g) => s > g.a - 34 && s < g.b + 52)) return false;
    if (RAILS.some((rl) => s > rl.s0 - 16 && s < rl.s1 + 10 && d > Math.min(rl.d0, rl.d1) - r - 1.8 && d < Math.max(rl.d0, rl.d1) + r + 1.8)) return false;
    if (CHECKPOINTS.some((c) => s > c - 14 && s < c + 40)) return false;
    if (near(GATES, s, 24) || near(PITS, s, 12) || near(VENTS, s, 16) || near(LASERS, s, 18) || near(MOVERS, s, 18) || near(MINES, s, 16) || near(FALLING, s, 12)) return false;
    if (BRANCHES.some((b) => (s > b.s0 - 12 && s < b.s0 + b.open + 10) || (s > b.s1 - b.open - 6 && s < b.s1 + 16))) return false;
    return true;
  };
  for (const [s0, s1, every, types] of TRACK.scatter || []) {
    let lastD = 0;
    for (let s = s0; s < s1; s += every * (0.75 + rand() * 0.5)) {
      const type = types[(rand() * types.length) | 0];
      const [r] = KINDS[type];
      const hw = halfWidth(s);
      for (let tries = 0; tries < 8; tries++) {
        const d = (rand() * 2 - 1) * (hw - r - 1);
        if (Math.abs(d - lastD) < 3 || !clearOf(s, d, r)) continue;
        O(type, s, d); lastD = d; break;
      }
    }
  }
  // narrow passages: paired walls with one gate between them
  for (const { s, gate, kind } of GATES) {
    const hw = halfWidth(s);
    for (let d = -hw + 0.9; d < hw - 0.5; d += 1.7) if (Math.abs(d - gate) > (TRACK.gateHalf || 2.9)) O(kind, s, d, 0.85, 3 + rand() * 2);
  }
}
