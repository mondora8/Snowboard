// Draw calls and triangles per rendered frame along the course.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack || e.message));
await page.goto('file://' + process.cwd() + '/dist/index.html');
await page.waitForTimeout(6000);
for (const id of ['glacier', 'forest', 'inferno', 'city', 'apocalypse']) {
await page.evaluate((id) => { window.__whiteout.track(id); window.__whiteout.start(false); }, id);
await page.waitForFunction(() => window.__whiteout.state === 'race', null, { timeout: 90000 });
for (const s of [60, 450, 900, 1200, 1600, 1900, 2200]) {
  await page.evaluate((s) => window.__whiteout.warp(0, s, 0), s);
  await page.waitForTimeout(700);
  const r = await page.evaluate(() => window.__whiteout.stats());
  console.log(`${id} s=${s}: ${(r.calls / 2).toFixed(0)} draw calls, ${(r.tris / 2000).toFixed(0)}k triangles per frame`);
}
}
if (process.argv[2]) await page.screenshot({ path: process.argv[2], timeout: 90000 });
console.log('errors:', errors.join('\n') || 'none');
await browser.close();
