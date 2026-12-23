// Game flow, screens, cameras and HUD.
import * as THREE from 'three';
import * as C from './course.js';
import { Racer, botInput, noInput } from './sim.js';
import { buildWorld, buildSky, at } from './world.js';
import { Rider, CHARACTERS, SWATCHES } from './rider.js';
import { Particles, Trail, Avalanche, Hazards, snowfall } from './fx.js';
import { Gfx, makeLights, QUALITY } from './render.js';
import { Audio } from './audio.js';
import * as Input from './input.js';
import { clamp, lerp, damp, smooth, fmtTime } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const $ = (s, r = document) => r.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem('whiteout.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('whiteout.' + k, JSON.stringify(v)); } catch { /* private mode: keep for this visit only */ } },
};

const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
const settings = { quality: 'auto', music: 0.6, sfx: 0.8, blur: true, shake: true, cine: true, ...store.get('settings', {}) };
const players = store.get('players', [{ char: 0, looks: {} }, { char: 1, looks: {} }]);
let best = store.get('best', null);

const autoQuality = () => (isTouch ? ((navigator.hardwareConcurrency || 4) >= 6 ? 'medium' : 'low') : 'high');
const qualityName = () => (settings.quality === 'auto' ? autoQuality() : settings.quality);

// ---------------- scene ----------------
let gfx, scene, lights, world, sky, snow, spray, sparks, audio, showcase;
const rigs = [];
let state = 'title', versus = false, racers = [], time = 0, countdown = 0, raceClock = 0, endTimer = -1, replay = null, resultsShown = false;
let selecting = 0, demo;

function makeRig(i) {
  const p = players[i];
  const rider = new Rider(p.char, p.looks[p.char]);
  rider.addTo(scene);
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.15, 1400);
  camera.layers.enable(i + 1);
  return {
    i, rider, camera, trail: new Trail(scene, 0), ava: new Avalanche(scene, i + 1, gfx.q.ava), haz: new Hazards(scene, i + 1, world.materials, world.geos.shard),
    loop: null, shake: 0, flash: 0, look: V(), pos: V(), init: false, fov: 65, prevPos: V(), vel: V(), history: [], cine: 0, orbit: 0,
  };
}

function init() {
  const canvas = $('#gl');
  gfx = new Gfx(canvas);
  gfx.qualityName = qualityName();
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x141a42, 0.0058);
  lights = makeLights(scene, gfx.renderer, gfx.q);
  world = buildWorld(scene, gfx.q);
  sky = buildSky(scene);
  snow = snowfall(scene, gfx.q.snow);
  spray = new Particles(scene, gfx.q.particles, { gravity: 10, drag: 1.6 });
  sparks = new Particles(scene, 500, { additive: true, gravity: 14, drag: 0.8 });
  audio = new Audio(); audio.setVolumes(settings.music, settings.sfx);
  rigs.push(makeRig(0), makeRig(1));
  demo = new Racer(0, 0); demo.time = 4;
  showcase = makeShowcase();
  resize();
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 250));
  Input.bindTouch(document);
  Input.setPauseHandler(togglePause);
  $('#pauseBtn').onclick = togglePause;
  $('#skip').onclick = () => { if (replay) replay.t = 1e9; };
  $('#anyway').onclick = () => $('#rotate').classList.add('dismissed');
  const wake = () => audio.start();
  addEventListener('pointerdown', wake, { once: false }); addEventListener('keydown', wake);
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'race') togglePause(); if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); });
  show('title');
  requestAnimationFrame(frame);
}

function resize() { gfx.resize(innerWidth, innerHeight); layoutHud(); }

// ---------------- character showcase ----------------
function makeShowcase() {
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(0x070a22); sc.fog = new THREE.FogExp2(0x070a22, 0.05);
  sc.environment = scene.environment; sc.environmentIntensity = 0.9;
  sc.add(new THREE.HemisphereLight(0xbcd2ff, 0x3a2060, 1.0));
  const key = new THREE.DirectionalLight(0xfff0e8, 1.9); key.position.set(2, 3.5, 3); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -2, right: 2, top: 3, bottom: -1 }); sc.add(key);
  const m1 = new THREE.DirectionalLight(0xff3fc8, 2.2); m1.position.set(-3, 2, -2); sc.add(m1);
  const m2 = new THREE.DirectionalLight(0x2ff3ff, 1.8); m2.position.set(3, 1, -3); sc.add(m2);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.3, 48), new THREE.MeshStandardMaterial({ color: 0x9fbce8, roughness: 0.5 }));
  floor.position.y = -0.15; floor.receiveShadow = true; sc.add(floor);
  for (const [r, c, y] of [[1.17, 0x2ff3ff, 0.0], [1.34, 0xff3fc8, -0.26]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 8, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.5) }));
    ring.rotation.x = Math.PI / 2; ring.position.y = y; sc.add(ring);
  }
  const rider = new Rider(players[0].char, players[0].looks[players[0].char]);
  rider.addTo(sc); rider.gogglesUp(true);
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
  return { scene: sc, rider, camera, angle: -1.2, zoom: 0, drag: null };
}

function refreshShowcase() {
  const p = players[selecting];
  showcase.rider.build(p.char, p.looks[p.char]); showcase.rider.gogglesUp(true);
  showcase.rider.scarfMesh.material = showcase.rider.scarfMat; showcase.rider.scarf.ready = false;
}

// ---------------- screens ----------------
function show(name, data) {
  const ui = $('#ui');
  ui.innerHTML = '';
  const inRace = name === null;
  $('#hud').classList.toggle('hidden', !(inRace || name === 'pause'));
  $('#touch').classList.toggle('hidden', !(inRace && isTouch));
  $('#pauseBtn').classList.toggle('hidden', !inRace);
  document.body.classList.toggle('touching', isTouch);
  if (inRace) return;
  const el = document.createElement('div');
  el.className = 'screen'; el.id = name;
  ui.appendChild(el);
  const btn = (label, fn, cls = '') => `<button class="btn ${cls}" data-a="${fn}">${label}</button>`;
  if (name === 'title') {
    el.innerHTML = `<div><h1>WHITEOUT<br>2300</h1><p class="sub">OUTRUN THE MOUNTAIN</p></div>
      <div class="row" style="flex-direction:column">${btn(isTouch ? 'TAP TO DROP IN' : 'PRESS ENTER TO DROP IN', 'menu', 'primary pulse')}</div>`;
  } else if (name === 'menu') {
    el.innerHTML = `<h2>WHITEOUT 2300</h2><div class="menu">
      ${btn('SOLO TIME TRIAL', 'solo', 'primary')}${btn('2-PLAYER VERSUS', 'versus')}${btn('CHARACTERS', 'chars')}${btn('CONTROLS', 'controls')}${btn('SETTINGS', 'settings')}</div>
      <p class="sub" style="letter-spacing:.2em">PERSONAL BEST ${best ? fmtTime(best.time) : '— — —'}</p>`;
  } else if (name === 'select') {
    const p = players[selecting], c = CHARACTERS[p.char], look = { ...c.look, ...p.looks[p.char] };
    const sw = Object.entries(SWATCHES).map(([k, list]) => `<h4>${k === 'jacket' ? 'JACKET' : k.toUpperCase()}</h4><div class="sw">${list.map((col) => `<button style="background:${col}" class="${look[k] === col ? 'sel' : ''}" data-k="${k}" data-c="${col}" aria-label="${k} ${col}"></button>`).join('')}</div>`).join('');
    const boards = CHARACTERS.map((o) => `<button style="background:linear-gradient(135deg,${o.look.board[0]} 45%,${o.look.board[1]} 55%)" class="${look.board[1] === o.look.board[1] ? 'sel' : ''}" data-k="board" data-c="${o.look.board.join(',')}" aria-label="board"></button>`).join('');
    el.innerHTML = `<h2>${versus ? `PLAYER ${selecting + 1} — ` : ''}CHOOSE YOUR RIDER</h2>${versus && isTouch ? '<div class="lab">VERSUS: PLAYER 2 NEEDS A GAMEPAD OR KEYBOARD</div>' : ''}
      <div id="who"><b>${c.name.replace(' ', '<br>')}</b><span>${c.tag}</span></div>
      <div id="custom">${sw}<h4>SNOWBOARD</h4><div class="sw">${boards}</div></div>
      <div class="row">${btn('◀', 'prev')}${btn(data?.browse ? 'DONE' : versus && selecting === 0 ? 'NEXT PLAYER' : 'DROP IN', data?.browse ? 'menu' : 'confirm', 'primary')}${btn('▶', 'next')}${data?.browse ? '' : btn('BACK', 'menu')}</div>`;
    el.browse = data?.browse;
  } else if (name === 'controls') {
    const rows = [['Steer / spin in the air', '<kbd>A</kbd> <kbd>D</kbd>', '<kbd>←</kbd> <kbd>→</kbd>', 'Left stick', 'Slide the pad'], ['Jump (hold for height)', '<kbd>Space</kbd>', '<kbd>↑</kbd>', 'A / ✕', 'JUMP'], ['Air-slam (boost on big drops)', '<kbd>Left Shift</kbd>', '<kbd>Right Shift</kbd> <kbd>/</kbd>', 'B / ◯', 'SLAM'], ['Brake · grab in the air', '<kbd>S</kbd>', '<kbd>↓</kbd>', 'Left trigger', 'BRAKE'], ['Tuck for speed', '<kbd>W</kbd>', '<kbd>.</kbd>', 'Right trigger', '—'], ['Pause', '<kbd>Esc</kbd>', '<kbd>P</kbd>', 'Start', 'II']];
    el.innerHTML = `<h2>HOW TO RIDE</h2><div class="panel"><table><tr><th>ACTION</th><th>PLAYER 1</th><th>PLAYER 2</th><th>GAMEPAD</th><th>TOUCH</th></tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>
      <p style="margin-top:10px;font-size:13px;line-height:1.5">Ride onto a neon rail to lock on. Land with the board pointing along your path: clean landings give speed, sideways ones crash. Solo riders can use either key set.</p></div>${btn('BACK', 'menu')}`;
  } else if (name === 'settings') {
    const opt = (label, html) => `<label class="opt">${label}${html}</label>`;
    el.innerHTML = `<h2>SETTINGS</h2><div class="panel">
      ${opt('GRAPHICS', `<select data-s="quality">${['auto', 'low', 'medium', 'high'].map((q) => `<option value="${q}" ${settings.quality === q ? 'selected' : ''}>${q.toUpperCase()}${q === 'auto' ? ` (${autoQuality()})` : ''}</option>`).join('')}</select>`)}
      ${opt('MUSIC', `<input type="range" min="0" max="1" step="0.05" value="${settings.music}" data-s="music">`)}
      ${opt('SOUND EFFECTS', `<input type="range" min="0" max="1" step="0.05" value="${settings.sfx}" data-s="sfx">`)}
      ${opt('MOTION BLUR', `<input type="checkbox" data-s="blur" ${settings.blur ? 'checked' : ''}>`)}
      ${opt('CAMERA SHAKE', `<input type="checkbox" data-s="shake" ${settings.shake ? 'checked' : ''}>`)}
      ${opt('CINEMATIC CAMERAS & REPLAY', `<input type="checkbox" data-s="cine" ${settings.cine ? 'checked' : ''}>`)}
    </div><div class="row">${btn('BACK', 'menu')}${btn('FULL SCREEN', 'full')}</div>`;
  } else if (name === 'pause') {
    el.innerHTML = `<h2>PAUSED</h2><div class="menu">${btn('RESUME', 'resume', 'primary')}${btn('RESTART RACE', 'restart')}${btn('FULL SCREEN', 'full')}${btn('MAIN MENU', 'menu')}</div>`;
  } else if (name === 'results') el.innerHTML = data;
  el.addEventListener('click', onClick);
  el.addEventListener('change', onSetting);
  el.addEventListener('input', onSetting);
  const first = el.querySelector('.btn.primary') || el.querySelector('.btn');
  if (first && !isTouch) first.focus();
}

function onSetting(e) {
  const k = e.target.dataset.s;
  if (!k) return;
  settings[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
  store.set('settings', settings);
  audio.setVolumes(settings.music, settings.sfx);
  if (k === 'quality' && e.type === 'change') { lights.sun.castShadow = QUALITY[qualityName()].shadows > 0; gfx.setQuality(qualityName()); }
}

function onClick(e) {
  const swatch = e.target.closest('[data-k]');
  if (swatch) {
    const p = players[selecting], k = swatch.dataset.k;
    (p.looks[p.char] ||= {})[k] = k === 'board' ? swatch.dataset.c.split(',') : swatch.dataset.c;
    store.set('players', players); audio.play('click'); refreshShowcase();
    swatch.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b === swatch));
    return;
  }
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  audio.start(); audio.play('click');
  const browse = $('#select')?.browse;
  if (a === 'menu') { if (state !== 'title' && state !== 'menu') toMenu(); else { state = 'menu'; show('menu'); } }
  else if (a === 'solo' || a === 'versus') { versus = a === 'versus'; selecting = 0; state = 'menu'; refreshShowcase(); show('select'); }
  else if (a === 'chars') { versus = false; selecting = 0; refreshShowcase(); show('select', { browse: true }); }
  else if (a === 'prev' || a === 'next') {
    const p = players[selecting]; p.char = (p.char + (a === 'next' ? 1 : CHARACTERS.length - 1)) % CHARACTERS.length;
    store.set('players', players); refreshShowcase(); show('select', { browse });
  } else if (a === 'confirm') {
    if (versus && selecting === 0) { selecting = 1; refreshShowcase(); show('select'); } else startRace();
  } else if (a === 'controls') show('controls');
  else if (a === 'settings') show('settings');
  else if (a === 'resume') togglePause();
  else if (a === 'restart') startRace();
  else if (a === 'continue') continueRace();
  else if (a === 'full') goFull();
}

function goFull() {
  const el = document.documentElement;
  try {
    const p = (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
    p?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch?.(() => {});
  } catch { /* not allowed here (for example on iPhone) */ }
}

addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && state === 'title') { e.preventDefault(); state = 'menu'; show('menu'); }
  else if ((e.code === 'ArrowDown' || e.code === 'ArrowUp') && state !== 'race') {
    const list = [...document.querySelectorAll('#ui .btn')];
    if (list.length) list[(list.indexOf(document.activeElement) + (e.code === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
  }
});

// gamepad navigation of menus
let padWas = {};
function padMenu(pads) {
  const p = pads[0];
  if (!p || state === 'race' || state === 'countdown') { padWas = {}; return; }
  const now = { up: p.buttons[12]?.pressed || p.axes[1] < -0.6, down: p.buttons[13]?.pressed || p.axes[1] > 0.6, left: p.buttons[14]?.pressed || p.axes[0] < -0.6, right: p.buttons[15]?.pressed || p.axes[0] > 0.6, ok: p.buttons[0]?.pressed };
  const list = [...document.querySelectorAll('#ui .btn')];
  const idx = list.indexOf(document.activeElement);
  const hit = (k) => now[k] && !padWas[k];
  if (list.length) {
    if (hit('down') || hit('right')) list[(idx + 1) % list.length].focus();
    if (hit('up') || hit('left')) list[(idx - 1 + list.length) % list.length].focus();
    if (hit('ok')) (idx >= 0 ? list[idx] : list[0]).click();
  }
  if (hit('ok') && state === 'replay') replay.t = 1e9;
  padWas = now;
}

// ---------------- race flow ----------------
function resetRig(rig) {
  rig.trail.clear(); rig.haz.reset(); rig.init = false; rig.shake = rig.flash = rig.cine = 0; rig.history = []; rig.rider.scarf.ready = false;
  rig.rider.clock = 0; rig.ava.spray.clear();
}

function startRace() {
  const n = versus ? 2 : 1;
  racers = [];
  for (let i = 0; i < 2; i++) {
    const rig = rigs[i];
    if (i < n) {
      const p = players[i];
      rig.rider.build(p.char, p.looks[p.char]);
      racers.push(new Racer(i, versus ? (i ? 2.2 : -2.2) : 0));
      resetRig(rig);
      if (!rig.loop) rig.loop = audio.makeLoop(versus ? (i ? 0.5 : -0.5) : 0);
      else if (rig.loop.pan.pan) rig.loop.pan.pan.value = versus ? (i ? 0.5 : -0.5) : 0;
    }
    rig.rider.setVisible(i < n);
  }
  spray.clear(); sparks.clear();
  state = 'countdown'; countdown = 3.6; raceClock = 0; endTimer = -1; replay = null; resultsShown = false;
  $('#replayUI').classList.add('hidden');
  if (document.activeElement) document.activeElement.blur();
  show(null); buildHud();
  if (isTouch && !document.fullscreenElement) goFull();
}

function toMenu() {
  state = 'menu'; racers = []; replay = null; endTimer = -1;
  audio.silenceLoops(); audio.intensity = 0;
  $('#count').innerHTML = ''; $('#replayUI').classList.add('hidden');
  demo = new Racer(0, 0); demo.time = 4; resetRig(rigs[0]);
  rigs[0].rider.setVisible(true); rigs[1].rider.setVisible(false);
  show('menu');
}

let pausedFrom = 'race';
function togglePause() {
  if (state === 'race' || state === 'countdown') { pausedFrom = state; state = 'pause'; audio.silenceLoops(); show('pause'); }
  else if (state === 'pause') { state = pausedFrom; show(null); }
}

function continueRace() {
  const r = racers[0];
  r.continueFromCheckpoint(); resetRig(rigs[0]);
  state = 'race'; endTimer = -1; resultsShown = false; replay = null; show(null);
}

function pop(i, text, sub = '') {
  const view = hud[i];
  if (!view) return;
  view.el.querySelector('.pop')?.remove();
  const d = document.createElement('div'); d.className = 'pop'; d.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
  view.el.appendChild(d); setTimeout(() => d.remove(), 1500);
}

const tmpCol = new THREE.Color();
function burst(p, n, color, speed, size, life, up = 1, sys = spray) {
  tmpCol.set(color);
  for (let i = 0; i < n; i++) sys.emit(p, V((Math.random() - 0.5) * speed, Math.random() * speed * up, (Math.random() - 0.5) * speed), tmpCol, size * (0.6 + Math.random()), life * (0.6 + Math.random() * 0.6), sys === spray ? size * 2 : 0, 0.85);
}

function handleEvents(r, rig) {
  const i = rig.i, p = rig.rider.group.position;
  for (const e of r.events) {
    if (e.type === 'jump') { audio.play('jump'); if (!e.natural) burst(p, 18, 0xdcebff, 6, 0.15, 0.6); }
    else if (e.type === 'land') {
      const k = clamp(e.impact / 16, 0, 1);
      audio.play('land', k); rig.shake = Math.max(rig.shake, 0.12 + k * 0.45);
      burst(p, 30 + k * 60 | 0, 0xdcebff, 7 + k * 9, 0.22, 0.8, 0.7);
      if (e.quality === 'clean') pop(i, e.label, '+SPEED');
      if (e.quality === 'sketchy') pop(i, 'SKETCHY LANDING');
      if (e.boost) { audio.play('boost'); rig.flash = 0.25; }
    } else if (e.type === 'slam') audio.play('boost');
    else if (e.type === 'crash') { audio.play('crash'); rig.shake = 0.8; rig.cine = 1.25; burst(p, 110, 0xdcebff, 13, 0.3, 1.1, 0.8); pop(i, e.kind === 'bad landing' ? 'BAD LANDING' : 'WIPEOUT!'); }
    else if (e.type === 'stumble' || e.type === 'scrape') { audio.play('stumble'); rig.shake = Math.max(rig.shake, 0.25); burst(p, 20, 0xdcebff, 6, 0.18, 0.5); }
    else if (e.type === 'smash') { audio.play('explode'); burst(p, 60, 0xff6ad5, 12, 0.15, 0.7, 1, sparks); }
    else if (e.type === 'railStart') { audio.play('rail', e.combo); pop(i, e.combo > 1 ? `RAIL COMBO ×${e.combo}` : 'RAIL GRIND', `+${150 * e.combo}`); burst(p, 30, 0x9ff8ff, 8, 0.07, 0.45, 1, sparks); }
    else if (e.type === 'checkpoint') {
      audio.play('checkpoint');
      let sub = fmtTime(e.time);
      if (best?.splits?.[e.index] != null) { const d = e.time - best.splits[e.index]; sub += `  ${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`; }
      pop(i, `CHECKPOINT ${e.index + 1}`, sub);
    } else if (e.type === 'fall') { audio.play('crash'); rig.trail.clear(); rig.haz.collapseT = -1; rig.init = false; rig.flash = 0.6; pop(i, 'INTO THE CREVASSE', 'BACK TO CHECKPOINT  +1.00'); }
    else if (e.type === 'iceFall') audio.play('crack');
    else if (e.type === 'finish') { audio.play('finish'); rig.flash = 0.4; rig.orbit = 0; const other = racers[1 - i]; pop(i, versus ? (other?.finished ? '2ND PLACE' : 'WINNER!') : 'FINISH!', fmtTime(e.time)); }
    else if (e.type === 'buried') { audio.play('buried'); rig.shake = 1.4; rig.flash = 0.5; pop(i, 'BURIED!', versus ? 'OUT OF THE RACE' : ''); }
  }
  r.events.length = 0;
}

function checkEnd(dt) {
  if (state !== 'race') return;
  const done = racers.every((r) => r.finished || r.buried);
  const firstDone = racers.some((r) => r.finished);
  if (endTimer < 0 && (done || (versus && firstDone))) endTimer = done ? 2.4 : 20;
  if (endTimer >= 0) {
    if (done) endTimer = Math.min(endTimer, 2.4);
    endTimer -= dt;
    if (endTimer <= 0) {
      const r = racers[0];
      if (!versus && r.finished && settings.cine && rigs[0].history.length > 60) startReplay();
      else results();
    }
  }
}

function results() {
  state = 'results'; resultsShown = true; audio.silenceLoops(); audio.intensity = 0;
  $('#replayUI').classList.add('hidden');
  const btn = (l, a, c = '') => `<button class="btn ${c}" data-a="${a}">${l}</button>`;
  let html;
  if (versus) {
    const [a, b] = racers;
    let w = null;
    if (a.finished && b.finished) w = a.finishTime <= b.finishTime ? 0 : 1;
    else if (a.finished) w = 0; else if (b.finished) w = 1; else w = a.s >= b.s ? 0 : 1;
    const row = (r, i) => `<tr><td><b>PLAYER ${i + 1}</b><br>${CHARACTERS[players[i].char].name}</td><td>${r.finished ? fmtTime(r.finishTime) : r.buried ? `Buried at ${r.s.toFixed(0)} m` : `Reached ${r.s.toFixed(0)} m`}</td><td>${r.score}</td></tr>`;
    html = `<h2>PLAYER ${w + 1} WINS!</h2><div class="panel"><table><tr><th>RIDER</th><th>FINISH TIME</th><th>STYLE</th></tr>${row(a, 0)}${row(b, 1)}</table></div><div class="row">${btn('REMATCH', 'restart', 'primary')}${btn('MAIN MENU', 'menu')}</div>`;
  } else {
    const r = racers[0];
    let pbText = '';
    if (r.finished) {
      const eligible = !r.assisted;
      const prev = best?.time;
      if (eligible && (!best || r.finishTime < best.time)) { best = { time: r.finishTime, splits: [...r.splits] }; store.set('best', best); pbText = prev ? `NEW PERSONAL BEST  −${(prev - r.finishTime).toFixed(2)}` : 'FIRST PERSONAL BEST SET'; }
      else pbText = !eligible ? 'Continued from a checkpoint, so not counted as a best' : `${(r.finishTime - prev).toFixed(2)} s behind your best`;
    }
    const splits = C.CHECKPOINTS.map((s, i) => `<tr><td>Checkpoint ${i + 1} · ${s} m</td><td>${r.splits[i] != null ? fmtTime(r.splits[i]) : '—'}</td></tr>`).join('');
    html = `<h2>${r.finished ? 'YOU OUTRAN THE MOUNTAIN' : 'BURIED BY THE AVALANCHE'}</h2>
      <div class="time">${r.finished ? fmtTime(r.finishTime) : `${r.s.toFixed(0)} / ${C.LENGTH} m`}</div><div class="delta">${pbText}</div>
      <div class="panel" style="max-width:420px"><table>${splits}<tr><td>Style score</td><td>${r.score}</td></tr><tr><td>Wipeouts</td><td>${r.crashes + r.falls}</td></tr></table></div>
      <div class="row">${r.finished ? '' : btn('CONTINUE FROM CHECKPOINT', 'continue', 'primary')}${btn('RACE AGAIN', 'restart', r.finished ? 'primary' : '')}${btn('MAIN MENU', 'menu')}</div>`;
  }
  show('results', html);
}

// ---------------- replay ----------------
const SNAP = ['s', 'd', 'y', 'v', 'head', 'vel', 'spin', 'grounded', 'crash', 'steer', 'charge', 'landComp', 'airTime', 'wobble', 'slamming', 'grab', 'brake', 'tuck', 'finished', 'surface', 'ava'];
function record(rig, r, dt) {
  const s = { dt, rail: !!r.rail };
  for (const k of SNAP) s[k] = r[k];
  rig.history.push(s);
  let total = 0, i = rig.history.length - 1;
  for (; i >= 0 && total < 6.5; i--) total += rig.history[i].dt;
  if (i > 0) rig.history.splice(0, i);
}
function startReplay() {
  state = 'replay';
  const h = rigs[0].history;
  replay = { frames: h, i: 0, t: 0, acc: 0, total: h.reduce((s, f) => s + f.dt, 0), ghost: { ...h[0] } };
  show(null); $('#hud').classList.add('hidden'); $('#touch').classList.add('hidden'); $('#pauseBtn').classList.add('hidden');
  $('#replayUI').classList.remove('hidden'); $('#count').innerHTML = '';
  rigs[0].trail.clear(); rigs[0].rider.scarf.ready = false;
}

// ---------------- placing riders, effects and cameras ----------------
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function placeRider(rig, r, dt, victory) {
  const R = rig.rider, g = R.group;
  const prev = rig.prevPos.copy(g.position);
  at(r.s, r.d, r.y, g.position);
  const hd = C.heading(r.s);
  let pitch;
  if (r.rail) pitch = Math.atan((C.railPoint(r.rail, r.s + 1).y - C.railPoint(r.rail, r.s - 1).y) / 2);
  else if (r.grounded && !r.crash) pitch = Math.atan((C.groundY(r.s + 0.7, r.d) - C.groundY(r.s - 0.7, r.d)) / 1.4);
  else pitch = clamp(Math.atan2(r.vy || 0, Math.max(10, r.v)) * 0.55, -0.55, 0.45);
  if (!isFinite(pitch) || Math.abs(pitch) > 0.9) pitch = -0.25;
  R.pose.pitch = damp(R.pose.pitch, pitch, r.grounded ? 18 : 5, dt);
  qa.setFromAxisAngle(V(0, 1, 0), -(hd + r.head));
  qb.setFromAxisAngle(V(1, 0, 0), R.pose.pitch);
  g.quaternion.copy(qa).multiply(qb);
  const t = R.tilt;
  if (r.crash > 0) {
    const k = 1.25 - r.crash, dir = R.char.crash % 2 ? -1 : 1;
    const env = Math.sin(clamp(k / 1.25, 0, 1) * Math.PI);
    t.position.y = env * (R.char.crash > 1 ? 1.0 : 0.55) + 0.1;
    const roll = k * (7 + R.char.crash) * dir;
    t.rotation.set(R.char.crash % 2 ? smooth(1.0, 1.25, k) * 0 + Math.sin(k * 5) * 0.6 : roll * (1 - smooth(0.85, 1.2, k)) % (Math.PI * 2), Math.sin(k * 6) * 0.8 * env, (R.char.crash % 2 ? roll : Math.sin(k * 7) * 0.7) * (1 - smooth(0.9, 1.2, k)));
  } else {
    t.position.y = 0;
    const rail = r.rail ? Math.PI / 2 * 0.55 : 0; // boardslide
    R.pose.roll = damp(R.pose.roll, rail, 8, dt);
    t.rotation.set(0, -r.spin + R.pose.roll, -R.pose.lean * 0.9);
  }
  R.animate(dt, { speed: r.v, steer: r.steer, charge: r.charge, landComp: r.landComp, grounded: r.grounded, airTime: r.airTime, grab: r.grab, slam: r.slamming, rail: !!r.rail, crash: r.crash > 0, wobble: r.wobble, brake: r.brake, tuck: r.tuck, victory });
  R.board.rotation.z = r.grounded && !r.crash ? -R.pose.lean * 0.12 : 0;
  R.body.position.y = r.rail ? 0.06 : -0.005;
  if (rig.init && dt > 0) { rig.vel.subVectors(g.position, prev).divideScalar(dt); if (rig.vel.length() > 90) rig.vel.set(0, 0, 0); } else rig.vel.set(0, 0, 0);
  R.updateScarf(Math.min(dt, 1 / 30), rig.vel);
}

const snowCol = new THREE.Color(0xdcebff), iceCol = new THREE.Color(0x9fdcff);
function riderFx(rig, r, dt) {
  const g = rig.rider.group;
  const fwd = V(0, 0, -1).applyQuaternion(g.quaternion), right = V(1, 0, 0).applyQuaternion(g.quaternion);
  const onSnow = r.grounded && !r.rail && !r.buried;
  const carve = clamp(Math.abs(r.steer) * 0.7 + r.brake + Math.abs(r.head - r.vel) * 2, 0, 1);
  const powder = r.surface === 'powder', ice = r.surface === 'ice';
  if (onSnow) {
    rig.trail.add(g.position, right, (powder ? 0.17 : 0.07) + carve * 0.2, ice ? 0.14 : powder ? 0.42 : 0.28);
    const rate = (r.v / 40) * (ice ? 25 : powder ? 180 : 70) * (0.25 + carve * 1.6);
    rig.acc = (rig.acc || 0) + rate * dt;
    const side = -Math.sign(r.steer || 1);
    while (rig.acc >= 1) {
      rig.acc--;
      const p = V().copy(g.position).addScaledVector(fwd, -0.3 - Math.random() * 0.6).addScaledVector(right, (Math.random() - 0.5) * 0.3 + side * carve * 0.2);
      const v = V().copy(fwd).multiplyScalar(r.v * (0.45 + Math.random() * 0.2)).addScaledVector(right, side * carve * (3 + Math.random() * 7) + (Math.random() - 0.5) * 3);
      v.y += 1 + Math.random() * (1.5 + carve * 5) * (powder ? 1.3 : 1);
      spray.emit(p, v, ice ? iceCol : snowCol, 0.06 + carve * 0.1, 0.35 + Math.random() * 0.4, powder ? 0.55 : 0.25, 0.55);
    }
  } else rig.trail.add(g.position, right, 0.1, 0);
  if (r.rail) {
    tmpCol.set([0x9ff8ff, 0xff8adf, 0xc0a0ff][r.rail.color]).multiplyScalar(2.6);
    for (let k = 0; k < Math.ceil(dt * 260); k++) {
      const p = V().copy(g.position).addScaledVector(fwd, (Math.random() - 0.5) * 0.8);
      const v = V().copy(fwd).multiplyScalar(r.v * (0.3 + Math.random() * 0.4)).addScaledVector(right, (Math.random() - 0.5) * 9);
      v.y += Math.random() * 6;
      sparks.emit(p, v, tmpCol, 0.035 + Math.random() * 0.06, 0.2 + Math.random() * 0.35);
    }
  }
  if (r.boost > 0 && Math.random() < 0.8) { tmpCol.set(0xff4fd0).multiplyScalar(2); sparks.emit(V().copy(g.position).setY(g.position.y + 0.3 + Math.random()), V().copy(fwd).multiplyScalar(r.v * 0.3), tmpCol, 0.12, 0.35); }
  return carve;
}

// a point circling the rider that never ends up inside the snow banks or walls
function orbitPoint(s, d, y, angle, radius, out) {
  const cs = s - Math.cos(angle) * radius, hw = C.halfWidth(cs) - 1;
  const cd = clamp(d + Math.sin(angle) * radius, -hw, hw);
  return at(cs, cd, Math.max(y - (C.baseY(s) - C.baseY(cs)), C.gapAt(cs, cd) ? -1e9 : C.groundY(cs, cd) + 1.2), out);
}

function updateCamera(rig, r, dt) {
  const cam = rig.camera, k = clamp(r.v / 45, 0, 1);
  const air = !r.grounded && !r.rail && !r.crash;
  const danger = clamp(1 - (r.gap - 8) / 30, 0, 1);
  let dist = 3.5 + k * 1.4, h = 1.95 + k * 0.25, side = 0, fov = 60 + k * k * 24 + (r.boost > 0 ? 8 : 0), ahead = 7;
  if (air && r.airTime > 0.25) {
    dist -= 0.6; side = Math.sin(Math.min(r.airTime, 1.4) * 1.6) * 1.2;
    if (settings.cine && !versus && r.airTime > 0.8) { side *= 2.4; h -= 0.5; ahead = 3; }
  }
  if (r.rail) { side = 1.3; dist -= 0.4; h -= 0.3; }
  if (rig.cine > 0 && settings.cine) { rig.cine -= dt; side = 3.6; dist = 3.6; h = 1.6; ahead = 1; fov = 58; }
  if (danger > 0 && !r.finished) { h += danger * 0.25; fov += danger * 4; }
  const aspectFix = cam.aspect < 1.2 ? 1.18 : cam.aspect > 2.4 ? 0.92 : 1;
  const want = V();
  let camS = r.s - dist * aspectFix, camD = r.d + side - Math.sin(r.vel) * dist * 0.7;
  const hw = C.halfWidth(camS) - 0.2;
  camD = clamp(camD, -hw, hw);
  let y = r.y + h - (C.baseY(r.s) - C.baseY(camS)) * -0.55;
  y = Math.max(y, C.baseY(camS) + 1.1, C.gapAt(camS, camD) ? -1e9 : C.groundY(camS, camD) + 1.1);
  if (camS > 1110 && camS < 1440) y = Math.min(y, C.baseY(camS) + 5.6);
  at(camS, camD, y, want);
  const look = at(r.s + ahead, r.d * 0.9, r.y + 0.75 - (C.baseY(r.s) - C.baseY(r.s + ahead)) * (air ? 0.35 : 0.7), V());
  if (r.buried) { at(r.ava + 24, 0, C.baseY(r.ava + 24) + 7, want); at(r.ava, 0, C.baseY(r.ava) + 3, look); fov = 62; }
  if (r.finished) {
    rig.orbit += dt;
    const a = rig.orbit * 0.6 + Math.PI, hd = 0;
    orbitPoint(r.s, r.d, r.y + 1.7, a, 4.5, want);
    at(r.s, r.d, r.y + 1, look); fov = 55; void hd;
  }
  if (!rig.init) { rig.pos.copy(want); rig.look.copy(look); rig.fov = fov; rig.init = true; }
  // follow tightly along the course, loosely sideways
  const lag = V().subVectors(want, rig.pos);
  const fdir = V(Math.sin(C.heading(r.s)), 0, -Math.cos(C.heading(r.s)));
  const along = lag.dot(fdir);
  rig.pos.addScaledVector(fdir, along * (1 - Math.exp(-(r.finished || r.buried ? 3 : 22) * dt)));
  lag.addScaledVector(fdir, -along);
  rig.pos.x += lag.x * (1 - Math.exp(-7 * dt)); rig.pos.z += lag.z * (1 - Math.exp(-7 * dt)); rig.pos.y += lag.y * (1 - Math.exp(-9 * dt));
  rig.look.lerp(look, 1 - Math.exp(-14 * dt));
  rig.fov = damp(rig.fov, fov, 4, dt);
  cam.position.copy(rig.pos);
  rig.shake = damp(rig.shake, 0, 5, dt);
  if (settings.shake) {
    const s = rig.shake * 0.35 + (r.finished ? 0 : danger * danger * 0.11) + (r.wobble || 0) * 0.012;
    cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s;
  }
  cam.lookAt(rig.look);
  cam.rotateZ(-r.steer * 0.035 * k + (air ? Math.sin(r.airTime * 2) * 0.025 : 0));
  cam.fov = rig.fov; cam.updateProjectionMatrix();
  return danger;
}

// ---------------- HUD ----------------
let hud = [];
function buildHud() {
  const root = $('#hud'); root.innerHTML = '';
  hud = racers.map((r, i) => {
    const el = document.createElement('div'); el.className = 'view' + (versus ? ' split' : '');
    el.innerHTML = `<div class="tl">${versus ? `<div class="who">PLAYER ${i + 1}</div>` : ''}<div class="lab">TIME</div><div class="time">00:00.00</div><div class="delta"></div></div>
      <div class="prog"><div class="bar"><i></i><em></em>${C.CHECKPOINTS.map((s) => `<u style="left:${(s / C.LENGTH) * 100}%"></u>`).join('')}</div><div class="lab dist"></div><div class="lab cp"></div></div>
      <div class="warn hidden"></div><div class="spd"><b>0</b><div class="lab">KM/H</div></div>`;
    root.appendChild(el);
    return { el, time: $('.time', el), delta: $('.delta', el), bar: $('.bar i', el), av: $('.bar em', el), dist: $('.dist', el), cp: $('.cp', el), warn: $('.warn', el), spd: $('.spd b', el) };
  });
  layoutHud();
}
const viewRects = () => (!versus || !racers.length ? [{ x: 0, y: 0, w: innerWidth, h: innerHeight }]
  : innerWidth >= innerHeight * 1.0 ? [{ x: 0, y: 0, w: innerWidth / 2 - 1, h: innerHeight }, { x: innerWidth / 2 + 1, y: 0, w: innerWidth / 2 - 1, h: innerHeight }]
    : [{ x: 0, y: 0, w: innerWidth, h: innerHeight / 2 - 1 }, { x: 0, y: innerHeight / 2 + 1, w: innerWidth, h: innerHeight / 2 - 1 }]);
function layoutHud() {
  const rects = viewRects();
  hud.forEach((h, i) => { const r = rects[i]; if (!r) return; Object.assign(h.el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); });
}
function updateHud() {
  racers.forEach((r, i) => {
    const h = hud[i]; if (!h) return;
    h.time.textContent = fmtTime(r.finished ? r.finishTime : r.time);
    h.spd.textContent = Math.round(r.v * 3.6);
    h.bar.style.width = clamp(r.s / C.LENGTH, 0, 1) * 100 + '%';
    h.av.style.width = clamp(r.ava / C.LENGTH, 0, 1) * 100 + '%';
    h.dist.textContent = `${Math.max(0, C.LENGTH - r.s).toFixed(0)} M TO GO`;
    h.cp.textContent = `CHECKPOINT ${r.checkpoint + 1}/${C.CHECKPOINTS.length}`;
    if (!versus && best?.splits && r.checkpoint >= 0 && best.splits[r.checkpoint] != null) {
      const d = r.splits[r.checkpoint] - best.splits[r.checkpoint];
      h.delta.textContent = `PB ${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`; h.delta.style.color = d <= 0 ? '#7dffb0' : '#ff7ab8';
    } else h.delta.textContent = !versus && best ? `PB ${fmtTime(best.time)}` : '';
    const gap = r.gap, near = !r.finished && !r.buried && gap < 34;
    h.warn.classList.toggle('hidden', !near);
    if (near) h.warn.textContent = `▲ AVALANCHE ${Math.max(0, gap).toFixed(0)} M ▲`;
  });
}

// ---------------- main loop ----------------
let last = performance.now(), slow = 0, frames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(raw, 1 / 20);
  const pads = Input.pollPads();
  padMenu(pads);
  // if the device cannot keep up, render fewer pixels
  if (settings.quality === 'auto' && state === 'race') {
    frames++; if (raw > 1 / 40) slow++;
    if (frames > 90) { if (slow > 60 && gfx.scaleDown > 0.55) { gfx.scaleDown *= 0.85; resize(); } frames = slow = 0; }
  }
  if (state !== 'pause') time += dt;

  if (state === 'countdown') {
    const before = Math.ceil(countdown - 0.6);
    countdown -= dt;
    const after = Math.ceil(countdown - 0.6);
    if (after !== before || countdown + dt >= 3.6) {
      if (after > 0 && after <= 3) { $('#count').innerHTML = `<span>${after}</span>`; audio.play('count'); }
    }
    if (countdown <= 0.6) { state = 'race'; $('#count').innerHTML = '<span>DROP!</span>'; audio.play('go'); setTimeout(() => { $('#count').innerHTML = ''; }, 900); }
  }

  const inMenu3d = state === 'menu' && $('#select');
  if (inMenu3d) return renderShowcase(dt);

  if (state === 'title' || state === 'menu') return renderDemo(dt);
  if (state === 'replay') return renderReplay(dt);

  const rects = viewRects();
  if (state === 'race') {
    // fixed small steps keep the physics identical at any frame rate
    const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
    racers.forEach((r, i) => {
      const inp = Input.readInput(i, versus, pads);
      for (let k = 0; k < steps; k++) { r.step(h, inp); if (r.events.length) handleEvents(r, rigs[i]); }
      if (!r.finished && !r.buried) record(rigs[i], r, dt); else if (r.finished && rigs[i].orbit < 1) record(rigs[i], r, dt);
    });
    checkEnd(dt);
    if (state !== 'race') return;
    audio.intensity = Math.max(...racers.map((r) => 0.3 + clamp(r.s / C.LENGTH, 0, 1) * 0.4 + clamp(1 - (r.gap - 8) / 40, 0, 1) * 0.4));
  }
  const frozen = state === 'pause';
  const vdt = frozen ? 0 : dt;
  const views = racers.map((r, i) => {
    const rig = rigs[i];
    rig.rider.setVisible(!r.buried);
    let carve = 0, danger = 0;
    if (!frozen) {
      placeRider(rig, r, vdt || 0.001, r.finished ? 1 : 0);
      carve = riderFx(rig, r, vdt);
      danger = updateCamera(rig, r, vdt);
      rig.haz.update(vdt, r, (f, p) => { audio.play('explode'); if (Math.abs(f.s - r.s) < 40) rig.shake = 0.5; burst(p, 40, 0xbfe4ff, 14, 0.25, 0.9); });
      rig.flash = damp(rig.flash, 0, 6, vdt);
      audio.updateLoop(rig.loop, { speed: r.v, grounded: r.grounded, carve, rail: !!r.rail, gap: r.gap, surface: r.surface, active: state === 'race' && !r.finished && !r.buried });
    } else danger = clamp(1 - (r.gap - 8) / 30, 0, 1);
    return { rig, r, danger };
  });
  if (!frozen) { spray.update(vdt); sparks.update(vdt); }
  updateHud();
  views.forEach(({ rig, r, danger }, i) => drawView(i, rig, r, rects[i], vdt, {
    blur: settings.blur && !frozen ? smooth(27, 48, r.v) * 0.8 + (r.boost > 0 ? 0.5 : 0) : 0,
    danger: r.finished ? 0 : danger * 0.8, flash: rig.flash, dof: r.finished ? 0.7 : 0,
  }));
  views.forEach(({ rig, r }, i) => drawMirror(i, rig, r, rects[i]));
}

// rear view that opens when the avalanche is close, so you can see it gaining
function drawMirror(i, rig, r, rect) {
  const open = !r.finished && !r.buried && r.gap < 32 && r.time > 1;
  hud[i]?.el.classList.toggle('mirroring', open);
  const warn = hud[i]?.warn;
  if (warn) warn.style.top = '';
  if (!open) return;
  const w = Math.min(rect.w * 0.34, 340), h = w * 0.36;
  const box = { x: rect.x + (rect.w - w) / 2, y: rect.y + Math.max(48, rect.h * 0.11), w, h };
  if (warn) warn.style.top = `${box.y - rect.y + h + 6}px`;
  const cam = rig.mirror || (rig.mirror = new THREE.PerspectiveCamera(48, 3, 0.3, 600));
  cam.layers.mask = rig.camera.layers.mask;
  at(r.s + 1, r.d * 0.6, r.y + 2.6, cam.position);
  cam.lookAt(at(r.ava - 6, 0, C.baseY(r.ava - 6) + 3.5));
  cam.scale.x = 1;
  gfx.render(i + 2, scene, cam, box, { time, exposure: 1, mirror: true });
}

function drawView(i, rig, r, rect, dt, fx) {
  const cam = rig.camera;
  world.cull(r.s, gfx.q.far);
  // each camera only simulates and draws its own slide
  rig.ava.update(dt, time, r.ava, r.gap, r.time > 0.5);
  lights.aim(rig.rider.group.position);
  const cave = smooth(1080, 1140, r.s) * (1 - smooth(1420, 1480, r.s));
  scene.fog.color.setRGB(lerp(0.0065, 0.018, cave), lerp(0.0100, 0.004, cave), lerp(0.055, 0.07, cave));
  sky.follow(cam, time); snow.update(cam, time);
  const scale = rect.h * gfx.ratio / (2 * Math.tan(cam.fov * Math.PI / 360));
  snow.mat.uniforms.scale.value = spray.mat.uniforms.scale.value = sparks.mat.uniforms.scale.value = rig.ava.spray.mat.uniforms.scale.value = scale;
  gfx.render(i, scene, cam, rect, { ...fx, time, exposure: lerp(0.86, 1.15, cave) });
}

function renderDemo(dt) {
  const r = demo, rig = rigs[0];
  const steps = Math.ceil(dt / (1 / 120));
  for (let k = 0; k < steps; k++) { r.ava = r.s - 46; r.avaV = r.v; r.step(dt / steps, botInput(r)); }
  r.events.length = 0;
  if (r.finished || r.s > C.LENGTH - 20) { demo = new Racer(0, 0); demo.time = 4; resetRig(rig); return; }
  placeRider(rig, r, dt, 0); riderFx(rig, r, dt);
  spray.update(dt); sparks.update(dt);
  rig.haz.update(dt, r, () => {});
  updateCamera(rig, r, dt);
  // slow orbit for a title-screen look
  const hd = C.heading(r.s), a = Math.sin(time * 0.22) * 1.1 + (state === 'menu' ? 0.5 : 0);
  const p = rig.rider.group.position, cam = rig.camera;
  cam.position.set(p.x - Math.sin(hd + a) * 5.5, p.y + 2.2 + Math.sin(time * 0.3) * 0.5, p.z + Math.cos(hd + a) * 5.5);
  cam.lookAt(p.x, p.y + 1, p.z); cam.fov = 58; cam.updateProjectionMatrix();
  drawView(0, rig, r, { x: 0, y: 0, w: innerWidth, h: innerHeight }, dt, { dof: state === 'menu' ? 0.9 : 0.25, blur: 0 });
}

function renderShowcase(dt) {
  const sh = showcase, R = sh.rider;
  sh.angle += dt * 0.45;
  R.group.position.set(0, 0.006, 0); R.group.rotation.set(0, sh.angle, 0);
  R.animate(dt, { grounded: true, speed: 0, victory: 0, portrait: true });
  R.updateScarf(Math.min(dt, 1 / 30), V(Math.sin(sh.angle) * 3.5, 0, Math.cos(sh.angle) * -0.5 - 2));
  const portrait = innerWidth < innerHeight;
  const z = 0.5 + 0.5 * Math.sin(time * 0.35);
  sh.camera.position.set(0, lerp(1.3, 1.5, z), (portrait ? 8.5 : lerp(5.6, 4.7, z)));
  sh.camera.lookAt(0, lerp(0.72, 0.85, z), 0);
  if (sh.fixed) { sh.camera.position.set(0.25, 1.5, 1.5); sh.camera.lookAt(0, 1.45, 0); }
  gfx.render(0, sh.scene, sh.camera, { x: 0, y: 0, w: innerWidth, h: innerHeight }, { time, exposure: 1.05 });
}

function renderReplay(dt) {
  const rig = rigs[0], rp = replay;
  rp.t += dt * 0.55; // slow motion
  while (rp.i < rp.frames.length - 1 && rp.acc < rp.t) rp.acc += rp.frames[++rp.i].dt;
  if (rp.t >= rp.total) { replay = null; $('#replayUI').classList.add('hidden'); $('#hud').classList.remove('hidden'); results(); return; }
  const f = rp.frames[rp.i];
  const rail = f.rail ? C.RAILS.find((x) => f.s >= x.s0 - 1 && f.s <= x.s1 + 1) : null;
  const r = { ...f, rail, gap: f.s - f.ava, boost: 0, vy: 0, buried: false, time: 10 };
  const sdt = dt * 0.55;
  placeRider(rig, r, sdt, f.finished ? 1 : 0); riderFx(rig, r, sdt);
  spray.update(sdt); sparks.update(sdt);
  // two trackside angles: a low pass-by and a high chase
  const cam = rig.camera, p = rig.rider.group.position, late = rp.t > rp.total * 0.55;
  if (!late) {
    const s = Math.min(C.END - 40, rp.frames[Math.floor(rp.frames.length * 0.6)].s);
    at(s, -6.5, C.groundY(s, -6.5) + 1.4, cam.position);
    cam.fov = clamp(2 * Math.atan(3 / cam.position.distanceTo(p)) * 180 / Math.PI, 14, 55);
  } else {
    orbitPoint(r.s, r.d, r.y + 2.4, 2.5 - (rp.t - rp.total * 0.55) * 0.5, 6, cam.position);
    cam.fov = 52;
  }
  cam.lookAt(p.x, p.y + 0.9, p.z); cam.updateProjectionMatrix();
  drawView(0, rig, r, { x: 0, y: 0, w: innerWidth, h: innerHeight }, sdt, { dof: 0.8, blur: 0 });
}

// test hook: lets the automated tests drive the game
window.__whiteout = {
  stats() { const i = gfx.renderer.info; i.autoReset = false; i.reset(); return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => { res({ calls: i.render.calls, tris: i.render.triangles }); i.autoReset = true; }))); },
  face(a) { showcase.angle = a; },
  close() { const c = showcase.camera; showcase.fixed = true; },
  ava(i, gap) { const r = racers[i]; r.ava = r.s - gap; r.avaV = 30; },
  finishNow() { const r = racers[0]; r.respawnAt(C.LENGTH - 90, 0); r.ava = r.s - 60; r.checkpoint = 5; rigs[0].init = false; },
  get state() { return state; }, get racers() { return racers; }, gfx: () => gfx,
  start(two = false) { versus = two; startRace(); countdown = 0.61; },
  warp(i, s, d = 0) { const r = racers[i]; r.respawnAt(s, d); r.ava = s - 45; r.checkpoint = C.CHECKPOINTS.filter((c) => c <= s).length - 1; rigs[i].init = false; rigs[i].rider.scarf.ready = false; },
};

try { init(); } catch (e) {
  const el = $('#err'); el.style.display = 'flex';
  el.textContent = 'This device could not start 3D graphics. Try an up-to-date Chrome, Safari or Edge. (' + e.message + ')';
  console.error(e);
}
void noInput;
