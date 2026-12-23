// Rider physics, tricks, rails, checkpoints and the avalanche. No rendering here,
// so the same code runs in the automated course tests.
import { clamp, lerp, damp } from './util.js';
import * as C from './course.js';

export const G = 15;
export const SURF = {
  powder: { fric: 1.25, grip: 6.5, turn: 1.55, wobble: 0 },
  packed: { fric: 0.6, grip: 10, turn: 1.95, wobble: 0 },
  ice: { fric: 0.3, grip: 1.7, turn: 1.5, wobble: 0.1 },
  rough: { fric: 1.5, grip: 5.5, turn: 1.45, wobble: 1 },
};

export const noInput = () => ({ steer: 0, jump: false, brake: false, slam: false, tuck: false });

export class Racer {
  constructor(index = 0, lane = 0) {
    this.index = index;
    this.lane = lane;
    this.reset();
  }

  reset() {
    Object.assign(this, {
      s: C.START_S, d: this.lane, y: C.groundY(C.START_S, this.lane), vy: 0, v: 0,
      head: 0, vel: 0, grounded: true, airTime: 0, airPeak: 0, spin: 0, spinVel: 0, grab: 0, slamming: false,
      charge: 0, jumpHeld: false, rail: null, railT: 0, railCombo: 0, railCool: 0,
      crash: 0, crashKind: '', stumble: 0, boost: 0, landComp: 0, wobble: 0, switched: false,
      checkpoint: -1, splits: [], score: 0, time: 0, finished: false, finishTime: null, buried: false,
      ava: C.START_S - 75, avaV: 0, assisted: false, falls: 0, crashes: 0, steer: 0, brake: 0, tuck: 0,
      surface: 'powder', events: [], hit: new Set(), fallen: new Set(),
    });
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  get gap() { return this.s - this.ava; }
  get dead() { return this.buried; }

  respawnAt(s, d = 0) {
    this.s = s; this.d = d; this.y = C.groundY(s, d); this.v = 21; this.vy = (C.baseY(s + 1) - C.baseY(s - 1)) / 2 * this.v;
    this.head = this.vel = this.spin = this.spinVel = 0; this.grounded = true; this.rail = null;
    this.crash = 0; this.slamming = false; this.charge = 0; this.airTime = 0; this.stumble = 0;
  }

  // used when the player chooses to continue after being buried
  continueFromCheckpoint() {
    const s = this.checkpoint >= 0 ? C.CHECKPOINTS[this.checkpoint] : C.START_S;
    this.respawnAt(s);
    this.buried = false; this.assisted = true; this.ava = s - 70; this.avaV = 18;
  }

  crashNow(kind) {
    if (this.crash > 0) return;
    this.crash = 1.25; this.crashKind = kind; this.crashes++; this.railCombo = 0;
    this.rail = null; this.slamming = false; this.charge = 0; this.boost = 0;
    this.v *= 0.45;
    this.emit('crash', { kind });
  }

  step(dt, input) {
    if (this.buried) return;
    this.time += this.finished ? 0 : dt;
    if (this.finished) input = { steer: clamp(-this.d * 0.1 - this.head, -1, 1), jump: false, brake: this.s > C.LENGTH + 45, slam: false, tuck: false };
    this.steer = damp(this.steer, input.steer, 14, dt);
    this.brake = damp(this.brake, input.brake ? 1 : 0, 10, dt);
    this.tuck = damp(this.tuck, input.tuck ? 1 : 0, 8, dt);
    this.landComp = damp(this.landComp, 0, 5, dt);
    this.stumble = Math.max(0, this.stumble - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.railCool = Math.max(0, this.railCool - dt);
    const jumpPressed = input.jump && !this.jumpHeld;
    const jumpReleased = !input.jump && this.jumpHeld;
    this.jumpHeld = input.jump;

    if (this.crash > 0) this.stepCrash(dt);
    else if (this.rail) this.stepRail(dt, input, jumpReleased);
    else if (this.grounded) this.stepGround(dt, input, jumpReleased);
    else this.stepAir(dt, input, jumpPressed);

    this.collide();
    this.progress();
    this.stepAvalanche(dt);
  }

  move(dt) {
    this.s += this.v * Math.cos(this.vel) * dt;
    this.d += this.v * Math.sin(this.vel) * dt;
    const wall = C.halfWidth(this.s) + 0.6;
    if (Math.abs(this.d) > wall) {
      const side = Math.sign(this.d);
      this.d = side * wall;
      if (Math.sin(this.vel) * side > 0.25 && this.v > 14) { this.v *= 0.88; this.stumble = 0.4; this.emit('scrape'); }
      this.vel = -Math.abs(this.vel) * side * 0.3; this.head = -Math.abs(this.head) * side * 0.4;
    }
  }

  stepGround(dt, input, jumpReleased) {
    if (this.tryRail()) return; // riding onto a rail locks on
    this.surface = C.surfaceAt(this.s, this.d);
    const surf = SURF[this.surface];
    const speedK = clamp(this.v / 45, 0, 1);
    let turn = surf.turn * (1 - 0.38 * speedK) * (1 + 0.45 * this.brake);
    if (this.stumble > 0) turn *= 0.55;
    this.head += this.steer * turn * dt;
    if (Math.abs(input.steer) < 0.1) this.head = damp(this.head, 0, 1.6 * surf.grip / 10 + 0.5, dt);
    this.head = clamp(this.head, -0.95, 0.95);
    this.head -= C.curvature(this.s) * this.v * 0.3 * dt; // the canyon bends under you
    this.vel = damp(this.vel, this.head, surf.grip * (1 - 0.3 * speedK), dt);

    const slope = -(C.baseY(this.s + 3) - C.baseY(this.s - 3)) / 6;
    const slip = Math.abs(this.head - this.vel);
    let a = G * slope * Math.cos(this.vel) - surf.fric - (this.tuck > 0.5 ? 0.0021 : 0.0029) * this.v * this.v;
    a -= this.brake * 11 + slip * 5 + Math.abs(this.steer) * speedK * 1.3;
    if (this.boost > 0) a += 8;
    if (this.v < 14 && this.brake < 0.3 && !this.finished) a += 5; // push-off so nobody stalls
    this.v = clamp(this.v + a * dt, this.finished ? 0 : 7, 50);
    this.wobble = damp(this.wobble, surf.wobble * clamp(this.v / 25, 0, 1) + (this.stumble > 0 ? 1.2 : 0), 8, dt);

    if (input.jump) this.charge = Math.min(1, this.charge + dt / 0.55);

    const prevY = this.y;
    const prevS = this.s;
    this.move(dt);
    const gy = C.groundY(this.s, this.d);
    const free = prevY + this.vy * dt - 0.5 * G * dt * dt;

    if (jumpReleased) {
      const slopeV = clamp(this.vy, -18, 12);
      this.launch(Math.max(slopeV, -2) + 4.6 + 3.6 * this.charge);
      this.y = Math.max(prevY, gy) + 0.05;
      this.charge = 0;
      this.emit('jump');
      return;
    }
    if (gy < free - 0.035 && this.v > 6) {
      // ground fell away: kicker lip, chasm edge or roller
      this.launch(clamp(this.vy, -16, 14));
      this.y = free;
      if (C.gapAt(this.s + 4, this.d) || C.KICKERS.some((k) => prevS <= k.s && this.s >= k.s - 1)) this.emit('jump', { natural: true });
      return;
    }
    this.vy = clamp((gy - prevY) / dt, -25, 16);
    this.y = gy;
  }

  launch(vy) {
    this.grounded = false; this.vy = vy; this.airTime = 0; this.airPeak = 0;
    this.spin = 0; this.spinVel = 0; this.slamming = false;
  }

  stepAir(dt, input, jumpPressed) {
    this.airTime += dt;
    this.wobble = damp(this.wobble, 0, 6, dt);
    if (input.slam && !this.slamming && this.airTime > 0.18) { this.slamming = true; this.vy = Math.min(this.vy, -6); this.emit('slam'); }
    this.grab = damp(this.grab, input.brake ? 1 : 0, 10, dt);
    // controlled spins: steer rotates the board, releasing eases it to the nearest half turn
    if (this.airTime > 0.1 && Math.abs(input.steer) > 0.3 && !this.slamming) this.spinVel = damp(this.spinVel, input.steer * 7.4, 9, dt);
    else {
      const near = Math.round(this.spin / Math.PI) * Math.PI;
      this.spinVel = damp(this.spinVel, clamp((near - this.spin) * 7, -7, 7), 10, dt);
    }
    this.spin += this.spinVel * dt;
    this.vel = damp(this.vel, clamp(this.vel + this.steer * 0.35, -0.7, 0.7), 3, dt);
    this.vy -= G * (this.slamming ? 3.2 : 1) * dt;
    this.y += this.vy * dt;
    const prevS = this.s;
    this.move(dt);

    const gy = C.groundY(this.s, this.d);
    this.airPeak = Math.max(this.airPeak, this.y - gy > 40 ? this.y - C.baseY(this.s) : this.y - gy);
    this.surface = 'air';
    if (this.tryRail()) return;

    // far lip of a chasm
    for (const g of C.GAPS) {
      if (prevS < g.b && this.s >= g.b && C.gapAt(g.b - 0.1, this.d)) {
        const lip = C.groundY(g.b + 0.1, this.d);
        if (this.y < lip - 1.6) { this.fall(); return; }
        if (this.y < lip) { this.y = lip; }
      }
    }
    if (C.gapAt(this.s, this.d)) { if (this.y < C.baseY(this.s) - 9) this.fall(); return; }
    if (this.y <= gy) this.land(gy);
  }

  land(gy) {
    const slopeVy = (C.groundY(this.s + 1, this.d) - C.groundY(this.s - 1, this.d)) / 2 * this.v;
    const impact = Math.max(0, clamp(slopeVy, -25, 5) - this.vy);
    const half = Math.round(this.spin / Math.PI);
    const off = Math.abs(this.spin - half * Math.PI);
    const rotations = Math.abs(half) * 180;
    this.y = gy; this.grounded = true; this.vy = clamp(slopeVy, -25, 10);
    this.landComp = clamp(impact / 14 + 0.25, 0, 1);
    if (Math.abs(half) % 2) this.switched = !this.switched;
    this.spin = 0; this.spinVel = 0;
    const big = this.airTime > 0.75;
    if (off > 1.0) { this.emit('land', { impact, quality: 'bail' }); this.crashNow('bad landing'); return; }
    if (off > 0.55) {
      this.stumble = 1.0; this.v *= 0.82; this.emit('land', { impact, quality: 'sketchy' });
    } else if (this.airTime > 0.45) {
      let gain = 2 + Math.min(3, rotations / 180);
      let label = rotations ? `${rotations} SPIN` : 'CLEAN LANDING';
      if (this.grab > 0.5) { gain += 1; label = rotations ? `${rotations} GRAB` : 'BOARD GRAB'; }
      if (this.slamming && big) { gain += 5; this.boost = 1.4; label = 'AIR SLAM BOOST'; }
      this.v = Math.min(50, this.v + gain);
      this.score += Math.round(100 + rotations * 2 + this.airTime * 100 + (this.slamming ? 250 : 0));
      this.emit('land', { impact, quality: 'clean', label, boost: this.slamming && big });
    } else this.emit('land', { impact, quality: 'soft' });
    this.slamming = false; this.airTime = 0; this.grab = 0;
  }

  tryRail() {
    if (this.railCool > 0 || this.finished) return false;
    for (const r of C.RAILS) {
      if (this.s < r.s0 - 0.5 || this.s > r.s1 - 3) continue;
      const p = C.railPoint(r, this.s);
      if (Math.abs(this.d - p.d) > 1.15) continue;
      const dy = this.y - p.y;
      if (dy > 0.45 || dy < -1.1 || (this.vy > 4 && dy > 0)) continue;
      const off = Math.abs(this.spin - Math.round(this.spin / Math.PI) * Math.PI);
      if (off > 1.2) continue;
      this.rail = r; this.railT = 0; this.grounded = false; this.slamming = false; this.airTime = 0;
      this.d = p.d; this.y = p.y; this.vy = 0; this.spin = 0; this.spinVel = 0;
      this.railCombo++;
      this.score += 150 * this.railCombo;
      this.emit('railStart', { combo: this.railCombo });
      return true;
    }
    return false;
  }

  stepRail(dt, input, jumpReleased) {
    const r = this.rail;
    this.surface = 'rail';
    this.railT += dt;
    this.v = Math.min(Math.max(this.v, 42), this.v + 6.5 * dt);
    this.s += this.v * dt;
    const p = C.railPoint(r, this.s);
    const prevY = this.y;
    this.d = p.d; this.y = p.y;
    this.vel = this.head = Math.atan2(r.d1 - r.d0, r.s1 - r.s0);
    this.vy = (p.y - prevY) / dt;
    this.wobble = damp(this.wobble, 0.3, 5, dt);
    this.score += Math.round(dt * 200);
    if (jumpReleased) {
      this.rail = null; this.railCool = 0.3; this.launch(6.5); this.y += 0.1;
      this.vel += input.steer * 0.3; this.head = this.vel; this.emit('railEnd'); this.emit('jump');
    } else if (this.s >= r.s1) {
      this.rail = null; this.railCool = 0.3; this.vel *= 0.3; this.head = this.vel; this.launch(clamp(this.vy + 2.5, -8, 6)); this.emit('railEnd');
    }
  }

  stepCrash(dt) {
    this.crash -= dt;
    this.v = Math.max(9, this.v - 6 * dt);
    this.vel = damp(this.vel, 0, 3, dt); this.head = this.vel;
    this.move(dt);
    this.d = damp(this.d, clamp(this.d, -C.halfWidth(this.s) + 2, C.halfWidth(this.s) - 2), 3, dt);
    if (C.gapAt(this.s, this.d)) { this.fall(); return; }
    this.vy -= G * dt;
    this.y += this.vy * dt;
    const gy = C.groundY(this.s, this.d);
    if (this.y <= gy) { this.y = gy; this.vy = 0; }
    this.grounded = true;
    if (this.crash <= 0) { this.crash = 0; this.stumble = 0.3; this.v = Math.max(this.v, 20); this.emit('recover'); }
  }

  fall() {
    this.falls++; this.railCombo = 0;
    const cp = this.checkpoint >= 0 ? C.CHECKPOINTS[this.checkpoint] : C.START_S;
    this.respawnAt(cp);
    this.ava = Math.min(this.ava, cp - 55);
    this.time += 1;
    this.emit('fall');
  }

  collide() {
    if (this.crash > 0 || this.finished) return;
    for (const o of C.OBSTACLES) {
      if (Math.abs(o.s - this.s) > 3 || this.hit.has(o.id)) continue;
      const ds = this.s - o.s, dd = this.d - o.d;
      if (Math.hypot(ds, dd) > o.r + 0.3) continue;
      if (this.y > C.groundY(o.s, o.d) + o.h * 0.85) continue;
      this.hit.add(o.id);
      this.impact(o, Math.abs(dd) / (o.r + 0.3));
    }
    for (const f of C.FALLING) {
      if (!this.fallen.has(f.id) || this.hit.has(1000 + f.id) || Math.abs(f.s - this.s) > 3) continue;
      if (Math.hypot(this.s - f.s, this.d - f.d) > f.r + 0.3 || this.y > C.groundY(f.s, f.d) + f.h * 0.85) continue;
      this.hit.add(1000 + f.id);
      this.impact({ type: 'ice', d: f.d }, Math.abs(this.d - f.d) / (f.r + 0.3));
    }
  }

  impact(o, offset) {
    if (this.boost > 0 && o.type === 'barrier') { this.emit('smash'); return; }
    if (offset > 0.68) {
      this.v *= 0.82; this.stumble = 0.7; this.d += Math.sign(this.d - o.d || 1) * 0.4; this.emit('stumble');
    } else this.crashNow(o.type);
  }

  progress() {
    for (const f of C.FALLING) if (!this.fallen.has(f.id) && this.s > f.s - f.lead) { this.fallen.add(f.id); this.emit('iceFall', { ice: f }); }
    const next = this.checkpoint + 1;
    if (next < C.CHECKPOINTS.length && this.s >= C.CHECKPOINTS[next]) {
      this.checkpoint = next; this.splits[next] = this.time;
      this.emit('checkpoint', { index: next, time: this.time });
    }
    if (!this.finished && this.s >= C.LENGTH) {
      this.finished = true; this.finishTime = this.time; this.rail = null;
      this.emit('finish', { time: this.time });
    }
  }

  stepAvalanche(dt) {
    if (this.finished) { this.ava = Math.min(this.ava + this.avaV * 0.5 * dt, C.LENGTH - 30); return; }
    if (this.time < 3.2) return;
    const k = clamp(this.s / C.LENGTH, 0, 1);
    let want = lerp(21.5, 29, k);
    if (k > 0.8) want += (k - 0.8) * 16; // surges near the finish
    const gap = this.gap;
    if (gap > 42 && this.crash <= 0 && this.stumble <= 0) want = Math.max(want, this.v + (gap - 42) * 0.14); // it never lets you get far away
    if (this.crash > 0) want *= gap < 30 ? 0.6 : 0.85; // one crash is survivable
    this.avaV = damp(this.avaV, want, want < this.avaV ? 4 : 1.1, dt);
    this.ava += this.avaV * dt;
    if (this.s - this.ava < 1.5) { this.buried = true; this.emit('buried'); }
  }
}

// Simple rider brain: used by the tests and the attract-mode demo on the title screen.
export function botInput(r) {
  const inp = noInput();
  inp.tuck = true;
  const look = 10 + r.v * 0.55;
  const hw = C.halfWidth(r.s + 12) - 1.4;
  const blocks = [];
  for (const o of C.OBSTACLES) if (o.s > r.s - 1 && o.s < r.s + look) blocks.push(o);
  for (const f of C.FALLING) if (f.s > r.s - 1 && f.s < r.s + look) blocks.push(f);
  let best = 0, bestCost = 1e9;
  for (let d = -hw; d <= hw; d += 0.5) {
    let cost = Math.abs(d - r.d) * 0.35 + Math.abs(d) * 0.06;
    for (const o of blocks) if (Math.abs(d - o.d) < o.r + 0.9) cost += 100 / (1 + Math.max(0, o.s - r.s) * 0.06);
    if (cost < bestCost) { bestCost = cost; best = d; }
  }
  const want = clamp((best - r.d) * 0.085, -0.6, 0.6);
  if (r.grounded) inp.steer = clamp((want - r.head) * 5, -1, 1);
  if (!r.grounded && r.airTime > 0.9 && r.y - C.groundY(r.s, r.d) > 3 && !C.gapAt(r.s + 8, r.d) && !C.gapAt(r.s, r.d)) inp.slam = true;
  return inp;
}
