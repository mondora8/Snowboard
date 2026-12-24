// Functional checks with real key presses, a fake gamepad and touch.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || 'shots';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; let failed = 0;
const check = (n, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} ${x}`); if (!ok) failed++; };
const open = async (opts, init) => {
  const page = await (await browser.newContext(opts)).newPage();
  if (init) await page.addInitScript(init);
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); });
  await page.goto('file://' + process.cwd() + '/dist/index.html');
  await page.waitForTimeout(6000);
  return page;
};
const until = (p, fn, t = 90000) => p.waitForFunction(fn, null, { timeout: t, polling: 50 }).then(() => true, () => false);
const R = (p, i = 0) => p.evaluate((i) => { const r = window.__whiteout.racers[i]; return r && { s: r.s, d: r.d, v: r.v, grounded: r.grounded, buried: r.buried, finished: r.finished, time: r.time, gap: r.gap, checkpoint: r.checkpoint }; }, i);
const state = (p) => p.evaluate(() => window.__whiteout.state);
const click = (p, text) => p.click(`text=${text}`, { timeout: 90000 });

let p = await open({ viewport: { width: 960, height: 540 } });
await p.keyboard.press('Enter'); await click(p, 'CONTROLS'); await p.screenshot({ path: `${out}/controls.png`, timeout: 90000 }); await click(p, 'BACK');
await click(p, 'SETTINGS'); await p.selectOption('select[data-s=quality]', 'low'); await p.screenshot({ path: `${out}/settings.png`, timeout: 90000 }); await click(p, 'BACK');
await click(p, 'SOLO TIME TRIAL'); await p.click('.card .btn.primary', { timeout: 90000 }); await click(p, 'DROP IN');
check('solo race starts after the countdown', await until(p, () => window.__whiteout.state === 'race'));
let a = await R(p);
await p.keyboard.down('KeyD'); await p.waitForTimeout(1500); await p.keyboard.up('KeyD');
let b = await R(p);
check('D steers right', b.d > a.d + 0.5, `${a.d.toFixed(2)} -> ${b.d.toFixed(2)}`);
await p.keyboard.down('Space'); await p.waitForTimeout(900); await p.keyboard.up('Space');
check('Space jumps', await until(p, () => window.__whiteout.racers[0].grounded === false, 20000));
await p.keyboard.press('Escape');
check('Esc pauses', (await state(p)) === 'pause');
a = await R(p); await p.waitForTimeout(1000); b = await R(p);
check('nothing moves while paused', a.s === b.s && a.time === b.time);
await click(p, 'RESTART RACE');
check('restart resets the run', await until(p, () => window.__whiteout.state === 'race') && (await R(p)).s < 60);
await until(p, () => window.__whiteout.racers[0].time > 3.5);
await p.evaluate(() => { window.__whiteout.warp(0, 720); window.__whiteout.ava(0, 3); });
check('avalanche buries a caught rider', await until(p, () => window.__whiteout.state === 'results'));
await click(p, 'CONTINUE FROM CHECKPOINT');
a = await R(p);
check('continue resumes at the checkpoint', (await state(p)) === 'race' && !a.buried && a.s >= 700 && a.s < 780 && a.gap > 50, `s=${a.s.toFixed(0)} gap=${a.gap.toFixed(0)}`);
await p.keyboard.press('Escape'); await click(p, 'MAIN MENU');
await click(p, '2-PLAYER VERSUS'); await p.click('.card .btn.primary', { timeout: 90000 }); await click(p, 'NEXT PLAYER'); await click(p, 'DROP IN');
check('versus starts', await until(p, () => window.__whiteout.state === 'race') && !!(await R(p, 1)));
await p.keyboard.down('KeyD'); await p.keyboard.down('ArrowLeft'); await p.waitForTimeout(1500); await p.keyboard.up('KeyD'); await p.keyboard.up('ArrowLeft');
a = await R(p, 0); b = await R(p, 1);
check('players steer independently', a.d > -2.2 && b.d < 2.2, `p1 d=${a.d.toFixed(2)} p2 d=${b.d.toFixed(2)}`);
await until(p, () => window.__whiteout.racers[0].time > 3.5);
await p.evaluate(() => { window.__whiteout.warp(0, 1100); window.__whiteout.ava(0, 2); window.__whiteout.warp(1, 2260); });
await until(p, () => window.__whiteout.racers[0].buried && window.__whiteout.racers[1].finished, 40000);
a = await R(p, 0); b = await R(p, 1);
check('each rider has their own avalanche and result', a.buried && !b.buried && b.finished, `p1 buried=${a.buried} p2 finished=${b.finished}`);
await p.screenshot({ path: `${out}/versus-mid.png`, timeout: 90000 });
check('versus results appear', await until(p, () => window.__whiteout.state === 'results'));
await p.screenshot({ path: `${out}/versus-results.png`, timeout: 90000 });
await p.context().close();

// gamepad
p = await open({ viewport: { width: 640, height: 360 } }, () => {
  window.__pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  navigator.getGamepads = () => [window.__pad];
});
await p.evaluate(() => window.__whiteout.start(false)); await until(p, () => window.__whiteout.state === 'race');
a = await R(p); await p.evaluate(() => { window.__pad.axes[0] = 1; }); await p.waitForTimeout(1500);
b = await R(p); check('gamepad stick steers', b.d > a.d + 0.4, `${a.d.toFixed(2)} -> ${b.d.toFixed(2)}`);
await p.evaluate(() => { window.__pad.axes[0] = 0; window.__pad.buttons[9].pressed = true; }); await p.waitForTimeout(500);
check('gamepad Start pauses', (await state(p)) === 'pause');
await p.context().close();

// gamepad access forbidden (embedded pages): the game must keep running
p = await open({ viewport: { width: 640, height: 360 } }, () => { navigator.getGamepads = () => { throw new Error('SecurityError'); }; });
await p.evaluate(() => window.__whiteout.start(false));
check('runs when gamepads are blocked', await until(p, () => window.__whiteout.state === 'race' && window.__whiteout.racers[0].s > 20));
await p.context().close();

// touch
p = await open({ ...devices['Pixel 7 landscape'] });
await p.evaluate(() => window.__whiteout.start(false)); await until(p, () => window.__whiteout.state === 'race');
const cdp = await p.context().newCDPSession(p);
const box = await p.locator('#steerpad').boundingBox();
a = await R(p);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width - 5, y: box.y + box.height / 2 }] });
await p.waitForTimeout(2000);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
b = await R(p); check('touch pad steers', b.d > a.d + 0.4, `${a.d.toFixed(2)} -> ${b.d.toFixed(2)}`);
const jb = await p.locator('#tJump').boundingBox();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: jb.x + jb.width / 2, y: jb.y + jb.height / 2 }] });
await p.waitForTimeout(900);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
check('touch JUMP jumps', await until(p, () => window.__whiteout.racers[0].grounded === false, 20000));
await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.waitForTimeout(800);
await p.setViewportSize({ width: 412, height: 915 }); await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/portrait.png`, timeout: 90000 });
check('portrait shows the rotate hint', await p.locator('#rotate').isVisible());

console.log('errors:', errors.length ? [...new Set(errors)].slice(0, 12).join('\n') : 'none');
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
