// Opens the built game in headless Chromium, visits screens and saves screenshots.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const out = process.argv[2] || 'shots';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack || e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 400)); });
await page.goto('file://' + process.cwd() + '/dist/index.html');
await page.waitForTimeout(9000);
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png`, timeout: 90000 }); console.log('shot', name); };
await shot('01-title');
await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
await page.click('text=CHARACTERS', { timeout: 90000 }); await page.waitForTimeout(3500); await shot('02-select');
await page.click('text=DONE'); await page.waitForTimeout(800);
const at = async (name, s, d = 0, wait = 3500) => {
  await page.evaluate(([s, d]) => window.__whiteout.warp(0, s, d), [s, d]);
  await page.waitForTimeout(wait); await shot(name);
};
await page.evaluate(() => window.__whiteout.start(false));
await page.waitForTimeout(2500); await shot('03-start');
await at('04-icefall', 420);
await at('05-canyon', 760);
await at('06-cavern', 1180, -2);
await at('07-pass', 1500);
await at('08-final', 1850);
await at('09-finish', 2240);
await page.keyboard.press('Escape'); await page.waitForTimeout(800); await shot('10-pause');
await page.evaluate(() => window.__whiteout.start(true));
await page.waitForTimeout(6000); await shot('11-versus');
console.log('errors:', errors.length ? [...new Set(errors)].slice(0, 12).join('\n') : 'none');
await browser.close();
