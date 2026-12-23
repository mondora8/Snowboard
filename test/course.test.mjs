// Rides the whole course headlessly and checks it is finishable and fair.
import * as C from '../src/course.js';
import { Racer, botInput, noInput } from '../src/sim.js';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++; };

function run(policy, { avalanche = true, seconds = 200, dt = 1 / 60, lane = 0 } = {}) {
  const r = new Racer(0, lane);
  const log = [];
  let minGap = 1e9;
  for (let t = 0; t < seconds && !r.finished && !r.buried; t += dt) {
    if (!avalanche) r.ava = r.s - 200;
    r.events.length = 0;
    r.step(dt, policy(r));
    if (r.time > 6) minGap = Math.min(minGap, r.gap);
    for (const e of r.events) if (['crash', 'fall', 'checkpoint', 'finish', 'buried', 'railStart'].includes(e.type)) log.push(`${e.type}@${r.s.toFixed(0)}${e.kind ? ':' + e.kind : ''}`);
  }
  return { r, log, minGap };
}

// 1. a competent rider finishes the full course, with the avalanche on
for (const [label, dt, lane] of [['60 Hz', 1 / 60, 0], ['120 Hz', 1 / 120, -2], ['30 Hz', 1 / 30, 2]]) {
  const { r, log, minGap } = run(botInput, { dt, lane });
  check(`bot finishes at ${label}`, r.finished, `time=${r.time.toFixed(1)}s s=${r.s.toFixed(0)} falls=${r.falls} crashes=${r.crashes} minGap=${minGap.toFixed(0)}`);
  if (!r.finished || r.falls) console.log('     ', log.join(' '));
}

// 2. every jump is clearable without pressing anything but steering
{
  const { r, log } = run((x) => ({ ...botInput(x), tuck: false, slam: false }), { avalanche: false });
  check('no-tuck, no-jump ride clears every gap', r.finished && r.falls === 0, `falls=${r.falls} ${r.falls ? log.join(' ') : ''}`);
}
// 3. each gap is clearable from its checkpoint at respawn speed, across the width
for (const g of C.GAPS) {
  const bad = [];
  for (let d = -5; d <= 5; d += 2.5) {
    const r = new Racer(); r.respawnAt(g.a - 45, d); r.v = 17;
    r.hit = new Set(C.OBSTACLES.map((o) => o.id));
    for (let i = 0; i < 600 && r.s < g.b + 25 && !r.falls; i++) { r.ava = r.s - 100; r.step(1 / 60, noInput()); }
    if (r.falls) bad.push(d);
  }
  check(`gap at ${g.a} m (${g.b - g.a} m wide) clears from 17 m/s`, !bad.length, bad.length ? `fails at d=${bad}` : '');
}
// 4. no wall of obstacles: there is always a lane at least 1.6 m wide
{
  const blocked = [];
  const all = [...C.OBSTACLES, ...C.FALLING];
  for (let s = 0; s < C.LENGTH; s += 0.5) {
    const hw = C.halfWidth(s);
    let free = 0, best = 0;
    for (let d = -hw + 0.3; d <= hw - 0.3; d += 0.1) {
      const hit = all.some((o) => Math.hypot(s - o.s, d - o.d) < o.r + 0.3);
      free = hit ? 0 : free + 0.1; best = Math.max(best, free);
    }
    if (best < 1.6) blocked.push(s);
  }
  check('always a passable lane', !blocked.length, blocked.slice(0, 8).join(','));
}
// 5. rails can be reached and ridden to their end
for (const rail of C.RAILS) {
  const r = new Racer(); const s = rail.s0 - 10; r.respawnAt(s, rail.d0); r.v = 25;
  r.hit = new Set(C.OBSTACLES.map((o) => o.id));
  let got = false, max = s;
  for (let i = 0; i < 400 && r.s < rail.s1 + 2; i++) {
    r.ava = r.s - 100;
    const inp = noInput();
    if (!r.rail && !got) { inp.steer = Math.max(-1, Math.min(1, (rail.d0 - r.d) * 0.3 - r.head * 3)); }
    r.step(1 / 60, inp);
    if (r.rail === rail) { got = true; max = r.s; }
  }
  check(`rail ${rail.s0}-${rail.s1} can be ground`, got && max > rail.s1 - 3 && !r.falls, `got=${got} rode to ${max.toFixed(0)}`);
}
// 6. the avalanche does catch a rider who stops racing
{
  const { r } = run((x) => ({ ...botInput(x), tuck: false, brake: true }));
  check('braking the whole way gets you buried', r.buried, `at ${r.s.toFixed(0)} m after ${r.time.toFixed(1)}s`);
}
// 7. checkpoints are all recorded in order
{
  const { r } = run(botInput, { avalanche: false });
  check('all checkpoints recorded', r.splits.length === C.CHECKPOINTS.length && r.splits.every((v, i, a) => i === 0 || v > a[i - 1]), r.splits.map((v) => v.toFixed(1)).join(' '));
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
