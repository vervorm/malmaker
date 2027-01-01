// Vlakken toevoegen, verplaatsen, verwijderen; 1 vlak extruderen, ruimte tussen 2 vlakken herhalen.
// vite preview op poort 4173, daarna node scripts/e2e/vlakken.mjs <uitmap> <cilinder|kubus|oud> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'cilinder';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(300); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(500); };
const klik = async (t) => { await page.click(`button:text-is("${t}")`); await klaar(); };
const as = (a) => page.locator(`.axis[data-a="${a}"]`);
const plus = async (a) => { await as(a).locator('button:has-text("+ Vlak")').click(); await klaar(); };
const vul = async (l, v) => { await l.fill(String(v)); await l.press('Enter'); await klaar(); };
const pos = (a) => as(a).locator('.plane input').evaluateAll((i) => i.map((e) => Number(e.value)));
const meer = async (a, n = 0) => { await as(a).locator('button[aria-label="meer"]').nth(n).click(); await klaar(); };
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim().replace('Variant: ', ''));
const naden = () => page.evaluate(() => window.__viewer.planeGroup.children.length);
const in3d = async (p) => {
  const [x, y] = await page.evaluate((p) => { const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }, p);
  await page.mouse.move(x, y); await page.waitForTimeout(100); await page.mouse.click(x, y); await klaar();
};
const mallen = async (naam) => {
  await page.click('.steps button >> nth=2'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar();
  const slecht = (await page.$$eval('tbody tr', (t) => t.map((q) => q.querySelector('.cast')?.title || ''))).filter((t) => !/^gietbaar/.test(t));
  console.log(naam, await page.$$eval('tbody tr', (t) => t.length), 'unieke delen;', slecht.length ? slecht : 'alles gietbaar');
  await page.screenshot({ path: `${uit}/vlakken-${naam}-mal.png` });
  await page.click('.steps button >> nth=0'); await klaar();
};
await page.goto('http://localhost:4173/?debug'); await klaar();
if (deel === 'cilinder') {
// Steven 1: cilinder, vlak op 0, extrude 25 mm x 2
await klik('Cilinder'); const d0 = await variant(); assert.deepEqual(await pos(0), []);
await plus(0); assert.deepEqual(await pos(0), [0]); assert.equal(await variant(), d0);
await vul(as(0).locator('.gap input'), 25); await meer(0); await meer(0);
assert.match(await variant(), /^150 × 100 × /); await page.screenshot({ path: `${uit}/vlakken-cilinder.png` });
await plus(1); await mallen('cilinder'); assert.match(await variant(), /^150 × 100 × /);
await page.waitForTimeout(800); await page.reload(); await klaar(); await page.click('.steps button >> nth=0'); await klaar(); assert.match(await variant(), /^150 × 100 × /);
} else if (deel === 'oud') {
// oud instellingenbestand: extra naden door de vorm worden vlakken met tussenruimte, op de buitenkant blijft het een naad
await klik('Kubus');
await page.setInputFiles('input[accept=".json"]', { name: 'z.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ malmaker: 1, assen: [{ planes: [], raster: 50, extra: '12; 38' }, { planes: [{ pos: 0, count: 2 }], raster: 30, extra: '' }, { planes: [], raster: 50, extra: '0' }] })) }); await klaar();
assert.deepEqual([await pos(0), await pos(1), await pos(2)], [[12, 38], [0], [0]]);
assert.equal(await variant(), '100 × 160 × 70 mm'); await meer(0); assert.equal(await variant(), '126 × 160 × 70 mm');
} else {
// Steven 2: afgeronde kubus, vlakken op -10 en 20, ruimte 2x
await klik('Kubus'); await klik('Randen afronden'); await in3d([0, 0, 70]); await klik('Klaar');
await plus(0); await vul(as(0).locator('.plane input').first(), -10); await plus(0);
await vul(as(0).locator('.plane input').nth(1), 20); assert.deepEqual(await pos(0), [-10, 20]);
assert.match(await as(0).locator('.gap').innerText(), /tussenruimte 30 mm/);
assert.equal(await variant(), '100 × 100 × 70 mm'); await meer(0); assert.equal(await variant(), '130 × 100 × 70 mm');
await page.screenshot({ path: `${uit}/vlakken-kubus.png` });
// punt aanklikken: hoekpunt van de verlengde vorm = buitenkant, wordt een naad die meeschuift
await as(0).locator('.ptbtn').nth(0).click(); await page.waitForTimeout(200); await page.click('button:text-is("Annuleer")');
await plus(2); assert.deepEqual(await pos(2), [35]);
await as(2).locator('.ptbtn').click(); await in3d([0, -50, 65]); console.log('Z na klik', await pos(2)); assert.ok(Math.abs((await pos(2))[0] - 65) < 1);
await vul(as(2).locator('.plane input'), 999); assert.deepEqual(await pos(2), [70]); assert.equal(await as(2).locator('.gap').count(), 0);
await vul(as(2).locator('.plane input'), 30); assert.deepEqual(await pos(2), [30]); assert.equal(await as(2).locator('.gap').count(), 1);
await vul(as(2).locator('.plane input'), ''); assert.deepEqual(await pos(2), [30]);
// naad op de buitenkant schuift mee met de herhaling
const n0 = await naden(); await plus(0); await vul(as(0).locator('.plane input').nth(1), -999); assert.deepEqual(await pos(0), [-50, -10, 20]);
await vul(as(0).locator('.plane input').first(), 50); assert.deepEqual(await pos(0), [-10, 20, 50]); assert.ok(await naden() > n0);
// verwijderen: maldelen weg, maat terug
await mallen('kubus');
await as(0).locator('.plane .x').nth(2).click(); await as(0).locator('.plane .x').nth(1).click(); await klaar();
assert.deepEqual(await pos(0), [-10]); assert.equal(await variant(), '100 × 100 × 70 mm');
}
assert.deepEqual(logs, []); console.log(deel, 'ok'); await browser.close();
