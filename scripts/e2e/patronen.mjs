// Tab Patronen: vlakken kiezen, snijvlak verplaatsen, zelfde maldeel aan vier zijden, terughalen, gesloten ring.
// vite preview op poort 4173, daarna node scripts/e2e/patronen.mjs <uitmap> <kubus|ring|terug>
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const [uit = '/tmp', deel = 'kubus'] = process.argv.slice(2), png = 'voorbeelden/patroon-stippen.png';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(200); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(500); };
const tab = async (n) => { await page.click(`.steps button >> nth=${n - 1}`); await page.waitForTimeout(500); };
const klik = async (p) => {
  const [x, y] = await page.evaluate((p) => { const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }, p);
  await page.mouse.move(x, y); await page.mouse.click(x, y); await page.waitForTimeout(700);
};
const rijen = () => page.$$eval('table.walls tbody tr', (r) => r.map((q) => q.children[1].innerText + ' ' + q.querySelector('select').selectedOptions[0].text));
const getekend = () => page.evaluate(() => window.__viewer.patGroup?.children.length || 0);
const alarm = () => page.locator('.alarm').allTextContents();
const maak = async () => { await tab(3); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar(); await tab(4); };
const as = (...p) => ({ planes: p.map((pos) => ({ pos, count: 0 })) });
const laad = async (basis, assen) => { await page.setInputFiles('input[accept=".json"]', { name: 't.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ malmaker: 1, basis, assen, mal: { wall: 25, floor: 25 } })) }); await klaar(); };
await page.goto('http://localhost:4173/?debug'); await klaar();
assert.ok(await page.isDisabled('.steps button >> nth=1'));
if (deel === 'ring') {
  await laad({ id: 'cilinder', maten: { onder: 80, boven: 80, h: 100 }, rand: {} }, [as(), as(), as(0)]);
  await tab(2); await page.setInputFiles('input[accept="image/png,image/jpeg"]', png); await page.waitForTimeout(500);
  await klik([28, -28, 30]); assert.match((await page.locator('p.warn').allTextContents()).join(), /Vlak 1: gaat rond/);
  await maak(); console.log(await alarm()); assert.match((await alarm()).join(), /vlak 1/);
} else {
  await laad({ id: 'kubus', maten: { b: 100, d: 100, h: 70 }, rand: {} }, [as(-30, 30), as(-30, 30), as(20)]);
  await tab(2); await page.setInputFiles('input[accept="image/png,image/jpeg"]', png); await page.waitForTimeout(500);
  await klik([0, -50, 40]); await klik([50, 0, 40]); await klik([20, -50, 45]);   // laatste = opnieuw vlak 1, achter een snijvlak door
  let r = await rijen(); console.log(r); assert.equal(r.length, 2); assert.ok(r.every((q) => q.endsWith('patroon-stippen'))); assert.equal(await getekend(), 2);
  // tweede vlak blanco, blijft staan na een andere tab
  await page.selectOption('table.walls select >> nth=1', ''); await tab(1); assert.equal(await getekend(), 2);
  // snijvlak verplaatsen: vlak 1 wordt smaller
  await page.locator('.axis[data-a="0"] .plane input[type=number]').first().fill('-20'); await page.keyboard.press('Tab'); await klaar();
  await tab(2); r = await rijen(); console.log(r); assert.equal(r.length, 2); assert.match(r[0], /^43,6/); assert.match(r[1], /blanco$/);
  await page.screenshot({ path: `${uit}/patronen-${deel}.png` });
  if (deel === 'kubus') {
    await maak(); assert.deepEqual(await alarm(), []); assert.equal(await getekend(), 0);
    await page.click('.topact button.primary'); await page.waitForSelector('table.mlist.computed', { timeout: 240000 }); await klaar();
    assert.ok(await page.$('label:has-text("patroon")')); await page.screenshot({ path: `${uit}/patronen-mal.png` });
  } else {
    await page.click('button:text-is("Begin opnieuw")'); await klaar(); assert.equal(await getekend(), 0);
    await page.click('button:text-is("Haal terug")'); await klaar(); await tab(2); assert.deepEqual(await rijen(), r); assert.equal(await getekend(), 2);
    await page.click('table.walls tbody button >> nth=0'); await page.waitForTimeout(300); assert.equal((await rijen()).length, 1); assert.equal(await getekend(), 1);
  }
}
assert.deepEqual(logs, []); console.log(deel, 'ok'); await browser.close();
