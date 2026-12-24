// Rides every track headlessly and checks it is finishable, fair and complete.
import * as C from '../src/course.js';
import { TRACKS } from '../src/tracks.js';
import { Racer, botInput, noInput } from '../src/sim.js';

let failed = 0;
const only = process.argv[2];
const check = (name, ok, extra = '') => { if (!ok || process.env.V) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++; return ok; };
const WATCH = ['crash', 'fall', 'finish', 'buried'];

function run(policy, { chase = true, seconds = 220, dt = 1 / 60, lane = 0 } = {}) {
  const r = new Racer(0, lane); r.chase = chase;
  const log = [], seen = {};
  let minGap = 1e9, bad = false;
  for (let t = 0; t < seconds && !r.finished && !r.buried; t += dt) {
    r.events.length = 0;
    r.step(dt, policy(r));
    if (![r.s, r.d, r.y, r.v].every(Number.isFinite)) { bad = true; break; }
    if (r.time > 6) minGap = Math.min(minGap, r.gap);
    for (const e of r.events) { seen[e.type] = (seen[e.type] || 0) + 1; if (WATCH.includes(e.type)) log.push(`${e.type}@${r.s.toFixed(0)}:${e.kind || e.why || ''}`); }
  }
  return { r, log, minGap, seen, bad };
}

for (const track of TRACKS) {
  if (only && track.id !== only) continue;
  C.load(track);
  const name = track.id;
  const before = failed;
  const times = [];
  // 1. a competent rider finishes with the pursuer on, at any frame rate
  for (const [label, dt, lane] of [['60 Hz', 1 / 60, 0], ['120 Hz', 1 / 120, -2], ['30 Hz', 1 / 30, 2]]) {
    const { r, log, minGap, bad } = run(botInput, { dt, lane });
    times.push(`${r.finished ? r.time.toFixed(1) + 's' : 'DNF'} crashes=${r.crashes} falls=${r.falls} minGap=${minGap.toFixed(0)}`);
    if (!check(`${name}: bot finishes at ${label}`, r.finished && !bad, `s=${r.s.toFixed(0)} ${times.at(-1)}`) || r.falls) console.log('     ', log.join(' '));
  }
  // 2. every jump is clearable without pressing anything but steering
  { const { r, log } = run((x) => ({ ...botInput(x), tuck: false, slam: false }), { chase: false });
    check(`${name}: no-tuck, no-jump ride never falls`, r.finished && r.falls === 0, `falls=${r.falls} ${r.falls ? log.join(' ') : ''}`); }
  // 3. each gap clears from respawn speed, across the width, with no help from platforms
  for (const g of C.GAPS) {
    const bad = [];
    for (let d = -4; d <= 4; d += 2) {
      const r = new Racer(); r.chase = false; r.respawnAt(g.a - 45, d); r.v = 17;
      r.hit = new Set([...C.OBSTACLES.map((o) => o.id), ...C.MOVERS.map((m) => 3000 + m.id), ...C.LASERS.map((l) => 2000 + l.id), ...C.FALLING.map((f) => 1000 + f.id)]);
      for (const m of C.MINES) r.mines[m.id] = null;
      for (let i = 0; i < 600 && r.s < g.b + 25 && !r.falls; i++) { r.step(1 / 60, { ...noInput(), steer: Math.max(-1, Math.min(1, (d - r.d) * 0.3 - r.head * 3)) }); }
      if (r.falls || r.s < g.b) bad.push(d);
    }
    check(`${name}: gap at ${g.a} m (${g.b - g.a} m) clears`, !bad.length, `fails at d=${bad}`);
  }
  // 4. never a solid wall of obstacles, checked at several moments for moving ones
  {
    const blocked = [];
    for (let t = 0; t < 8; t += 1.3) for (let s = 0; s < C.LENGTH; s += 0.5) {
      const hw = C.halfWidth(s);
      const all = [...C.OBSTACLES, ...C.FALLING, ...C.PITS.filter((p) => p.type === 'lava'), ...C.MOVERS.map((m) => ({ s: m.s, d: C.moverD(m, t), r: m.r }))].filter((o) => Math.abs(o.s - s) < 4);
      if (!all.length) continue;
      let free = 0, best = 0;
      for (let d = -hw + 0.3; d <= hw - 0.3; d += 0.1) { free = all.some((o) => Math.hypot(s - o.s, d - o.d) < o.r + 0.3) ? 0 : free + 0.1; best = Math.max(best, free); }
      if (best < 1.6) blocked.push(s);
    }
    check(`${name}: always a passable lane`, !blocked.length, [...new Set(blocked)].slice(0, 8).join(','));
  }
  // 5. every rail can be reached and ridden to its end
  for (const rail of C.RAILS) {
    const r = new Racer(); r.chase = false; const s = rail.s0 - 10; r.respawnAt(s, rail.d0); r.v = 25;
    r.hit = new Set([...C.OBSTACLES.map((o) => o.id), ...C.MOVERS.map((m) => 3000 + m.id), ...C.LASERS.map((l) => 2000 + l.id)]);
    r.fallen = new Set(C.FALLING.map((f) => f.id)); for (const f of C.FALLING) r.hit.add(1000 + f.id);
    let got = false, max = s;
    for (let i = 0; i < 500 && r.s < rail.s1 + 2; i++) {
      const inp = noInput();
      if (!r.rail && !got) inp.steer = Math.max(-1, Math.min(1, (rail.d0 - r.d) * 0.3 - r.head * 3));
      for (const m of C.MINES) r.mines[m.id] = null;
      r.step(1 / 60, inp);
      if (r.rail === rail) { got = true; max = r.s; }
    }
    check(`${name}: rail ${rail.s0}-${rail.s1} can be ground`, got && max > rail.s1 - 3 && !r.falls, `got=${got} rode to ${max.toFixed(0)} falls=${r.falls}`);
  }
  // 6. every side route can be taken end to end, and it is not slower than the main run
  for (const b of C.BRANCHES) {
    const ride = (routes) => {
      const r = new Racer(); r.chase = false; r.respawnAt(b.s0 - 50, 0); r.v = 25;
      let inside = 0;
      for (let i = 0; i < 900 && r.s < b.s1 + 10; i++) { r.step(1 / 60, botInput(r, { routes })); if (C.branchAt(r.s, r.d) === b) inside++; }
      return { r, t: r.time, inside };
    };
    const main = ride(false), side = ride(true);
    check(`${name}: route ${b.name} rides through`, side.inside > 30 && side.r.s >= b.s1 + 10 && !side.r.falls, `inside=${side.inside} s=${side.r.s.toFixed(0)} falls=${side.r.falls}`);
    check(`${name}: route ${b.name} is worth taking`, side.t < main.t + 0.1, `route ${side.t.toFixed(2)}s main ${main.t.toFixed(2)}s`);
  }
  // side routes can be entered: no rail, jump or chasm right at the mouth
  {
    const bad = C.BRANCHES.flatMap((b) => [...C.RAILS.filter((r) => r.s1 > b.s0 - 30 && r.s0 < b.s0 + b.open), ...C.KICKERS.filter((k) => k.s > b.s0 - 30 && k.s - k.len < b.s0 + b.open), ...C.GAPS.filter((g) => g.b > b.s0 - 30 && g.a < b.s1)].map((x) => `${b.name}@${x.s0 ?? x.s ?? x.a}`));
    check(`${name}: route mouths are clear`, !bad.length, bad.join(', '));
  }
  // no hazard sits in the run-up to a jump or in its landing
  {
    const timed = [...C.FALLING, ...C.MINES, ...C.MOVERS, ...C.LASERS, ...C.PITS, ...C.VENTS];
    const bad = C.GAPS.flatMap((g) => timed.filter((h) => h.s > g.a - 36 && h.s < g.b + 24).map((h) => `${h.s} near gap ${g.a}`));
    check(`${name}: clear run-ups and landings`, !bad.length, bad.join(', '));
  }
  // every steam vent throws you somewhere you can land
  for (const v of C.VENTS) {
    for (const speed of [18, 30, 45]) {
      const r = new Racer(); r.chase = false; r.respawnAt(v.s - 6, v.d); r.v = speed;
      r.hit = new Set(C.OBSTACLES.map((o) => o.id));
      let launched = false;
      for (let i = 0; i < 260; i++) { r.step(1 / 60, noInput()); if (r.events.some((e) => e.type === 'vent')) launched = true; r.events.length = 0; }
      check(`${name}: vent at ${v.s} is safe at ${speed} m/s`, launched && !r.falls, `launched=${launched} falls=${r.falls}`);
    }
  }
  // 7. the pursuer works: stopping gets you caught, practice never does
  { const slow = (x) => ({ ...botInput(x), tuck: false, brake: true });
    const { r } = run(slow); check(`${name}: braking the whole way gets you caught`, r.buried, `at ${r.s.toFixed(0)} m`);
    const p = run(slow, { chase: false, seconds: 60 }); check(`${name}: practice has no pursuer`, !p.r.buried && p.r.gap > 300); }
  // 8. checkpoints in order, and each one is safe to restart from
  { const { r } = run(botInput, { chase: false });
    check(`${name}: all ${C.CHECKPOINTS.length} checkpoints recorded`, C.CHECKPOINTS.length >= 5 && r.splits.length === C.CHECKPOINTS.length && r.splits.every((v, i, a) => i === 0 || v > a[i - 1]));
    for (const [i, c] of C.CHECKPOINTS.entries()) {
      const q = new Racer(); q.checkpoint = i; q.respawnAt(c); q.buried = true; q.continueFromCheckpoint();
      for (let t = 0; t < 3; t += 1 / 60) q.step(1 / 60, botInput(q));
      check(`${name}: restart at checkpoint ${i + 1} is safe`, !q.buried && !q.falls && !q.crashes, `falls=${q.falls} crashes=${q.crashes}`);
    } }
  console.log(`${failed === before ? 'PASS' : 'FAIL'}  ${name}: ${C.LENGTH} m, ${C.GAPS.length} gaps, ${C.KICKERS.length} jumps, ${C.RAILS.length} rails, ${C.BRANCHES.length} side routes, ${C.OBSTACLES.length + C.MOVERS.length} obstacles | ${times.join(' | ')}`);
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
