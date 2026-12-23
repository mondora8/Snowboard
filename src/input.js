// Keyboard, gamepad and touch, merged into one input object per player.
import { clamp } from './util.js';

const keys = new Set();
export const touch = { steer: 0, jump: false, slam: false, brake: false };
export let onPause = () => {};
export const setPauseHandler = (f) => { onPause = f; };

addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) onPause();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const k = (...c) => c.some((x) => keys.has(x));

const startWas = [];
export function pollPads() {
  let pads = [];
  // some embedded browsers forbid gamepad access and throw instead of returning nothing
  try { pads = (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean); } catch { return pads; }
  pads.forEach((p, i) => {
    const now = !!p.buttons[9]?.pressed;
    if (now && !startWas[i]) onPause();
    startWas[i] = now;
  });
  return pads;
}

function padInput(p) {
  if (!p) return null;
  const b = (i) => p.buttons[i]?.pressed, v = (i) => p.buttons[i]?.value || 0;
  let x = p.axes[0] || 0;
  x = Math.abs(x) < 0.14 ? 0 : (x - Math.sign(x) * 0.14) / 0.86;
  if (b(14)) x = -1; if (b(15)) x = 1;
  return { steer: x, jump: b(0), slam: b(1) || b(2) || b(5), brake: v(6) > 0.3, tuck: v(7) > 0.3 };
}

export function readInput(player, versus, pads) {
  let inp;
  const one = { l: ['KeyA'], r: ['KeyD'], j: ['Space'], s: ['ShiftLeft'], b: ['KeyS'], t: ['KeyW'] };
  const two = { l: ['ArrowLeft'], r: ['ArrowRight'], j: ['ArrowUp'], s: ['ShiftRight', 'Slash', 'Enter'], b: ['ArrowDown'], t: ['Period'] };
  const sets = versus ? [player ? two : one] : [one, two];
  inp = { steer: 0, jump: false, brake: false, slam: false, tuck: false };
  for (const m of sets) {
    inp.steer += (k(...m.r) ? 1 : 0) - (k(...m.l) ? 1 : 0);
    inp.jump ||= k(...m.j); inp.slam ||= k(...m.s); inp.brake ||= k(...m.b); inp.tuck ||= k(...m.t);
  }
  // with one pad in versus it belongs to player two, so keyboard + pad works
  const pad = padInput(versus ? (pads.length > 1 ? pads[player] : player === 1 ? pads[0] : null) : pads[0]);
  if (pad) { inp.steer += pad.steer; inp.jump ||= pad.jump; inp.slam ||= pad.slam; inp.brake ||= pad.brake; inp.tuck ||= pad.tuck; }
  if (!versus || player === 0) { inp.steer += touch.steer; inp.jump ||= touch.jump; inp.slam ||= touch.slam; inp.brake ||= touch.brake; }
  inp.steer = clamp(inp.steer, -1, 1);
  return inp;
}

export function bindTouch(root) {
  const pad = root.querySelector('#steerpad'), knob = root.querySelector('#knob');
  let id = null, cx = 0;
  const move = (x) => { const dx = clamp((x - cx) / 55, -1, 1); touch.steer = Math.abs(dx) < 0.08 ? 0 : dx; knob.style.transform = `translateX(${dx * 55}px)`; };
  const end = (e) => { if (e.pointerId !== id) return; id = null; touch.steer = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); const r = pad.getBoundingClientRect(); cx = r.left + r.width / 2; move(e.clientX); e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e.clientX); });
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  for (const [sel, key] of [['#tJump', 'jump'], ['#tSlam', 'slam'], ['#tBrake', 'brake']]) {
    const el = root.querySelector(sel);
    const set = (v) => (e) => { e.preventDefault(); if (v) el.setPointerCapture?.(e.pointerId); touch[key] = v; el.classList.toggle('on', v); };
    el.addEventListener('pointerdown', set(true)); el.addEventListener('pointerup', set(false)); el.addEventListener('pointercancel', set(false)); el.addEventListener('lostpointercapture', set(false));
  }
}
