// Plays every track from start to finish in the built game: solo (with unlocking and
// best times), split screen and practice. The computer rides, at 5x speed.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || 'shots';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; let failed = 0;
const check = (n, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} ${x}`); if (!ok) failed++; };
const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => errors.push(e.stack || e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await p.goto('file://' + process.cwd() + '/dist/index.html');
await p.waitForTimeout(6000);
await p.evaluate(() => localStorage.setItem('whiteout.settings', JSON.stringify({ quality: 'low', cine: false })));
await p.reload(); await p.waitForTimeout(6000);
const until = (fn, t = 400000) => p.waitForFunction(fn, null, { timeout: t, polling: 200 }).then(() => true, () => false);
const click = (sel) => p.click(sel, { timeout: 90000 });
const ev = (fn, a) => p.evaluate(fn, a);
const IDS = ['glacier', 'forest', 'inferno', 'city', 'apocalypse'];

await p.keyboard.press('Enter'); await click('text=SOLO TIME TRIAL');
await click('[data-a=trackNext]'); await p.waitForTimeout(2500);
check('a locked track cannot be selected', await p.locator('.card .btn.primary').isDisabled() && await p.locator('.facts .locked').count() === 1);
await click('[data-a=trackPrev]'); await p.waitForTimeout(2500);

for (const [i, id] of IDS.entries()) {
  // solo, chosen through the menus
  await until(() => !!document.querySelector('.card .btn.primary:not([disabled])'), 120000);
  check(`${id}: unlocked and selectable`, (await ev(() => window.__whiteout.trackId)) === id);
  await click('.card .btn.primary'); await click('text=DROP IN');
  await ev(() => window.__whiteout.autopilot(5));
  const done = await until(() => window.__whiteout.state === 'results' || window.__whiteout.state === 'replay');
  const r = await ev(() => { const r = window.__whiteout.racers[0]; return { finished: r.finished, t: r.finishTime, cp: r.checkpoint, falls: r.falls, crashes: r.crashes, s: r.s, best: window.__whiteout.bests[window.__whiteout.trackId]?.time, cleared: window.__whiteout.cleared }; });
  check(`${id}: solo run finishes`, done && r.finished && r.cp === 5, `time=${r.t?.toFixed(1)} s=${r.s.toFixed(0)} crashes=${r.crashes} falls=${r.falls}`);
  check(`${id}: best time saved and next track unlocked`, r.best > 30 && r.cleared === i + 1, `best=${r.best?.toFixed(1)} cleared=${r.cleared}`);
  await p.screenshot({ path: `${out}/${id}-results.png`, timeout: 90000 });
  if (i < IDS.length - 1) await click('text=NEXT TRACK'); else await click('text=MAIN MENU');
}

for (const id of IDS) {
  // split screen: both riders finish with separate checkpoints and pursuers
  await ev((id) => { window.__whiteout.autopilot(0); window.__whiteout.track(id); window.__whiteout.start(true); }, id);
  await until(() => window.__whiteout.state === 'race', 120000);
  await ev(() => window.__whiteout.warp(1, 420));
  const apart = await ev(() => { const [a, b] = window.__whiteout.racers; return a.checkpoint !== b.checkpoint && a.ava !== b.ava; });
  await p.screenshot({ path: `${out}/${id}-versus.png`, timeout: 90000 });
  await ev(() => window.__whiteout.autopilot(5));
  const done = await until(() => window.__whiteout.state === 'results');
  const rs = await ev(() => window.__whiteout.racers.map((r) => `${r.finished ? r.finishTime.toFixed(1) : 'caught@' + r.s.toFixed(0)}`));
  check(`${id}: split screen plays to a result`, done && apart && rs.some((x) => !x.startsWith('caught')), rs.join(' / '));
  // practice: no pursuer, checkpoint skipping
  await ev(() => { window.__whiteout.autopilot(0); window.__whiteout.start(false, true); });
  await until(() => window.__whiteout.state === 'race', 120000);
  await p.keyboard.press('Escape'); await click('text=SKIP TO NEXT CHECKPOINT');
  const pr = await ev(() => { const r = window.__whiteout.racers[0]; return { chase: r.chase, cp: r.checkpoint, gap: r.gap }; });
  check(`${id}: practice has no chase and can skip ahead`, !pr.chase && pr.cp === 0, `cp=${pr.cp}`);
}
console.log('errors:', errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'none');
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
