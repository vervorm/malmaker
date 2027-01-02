// Twee patronen op één hoekdeel. vite preview op poort 4173, daarna
// node scripts/e2e/meer.mjs <uitmap> <sil|print|tegen> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const [uit = '/tmp', soort = 'sil'] = process.argv.slice(2), png = 'voorbeelden/patroon-stippen.png';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(200); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(500); };
const tab = async (n) => { await page.click(`.steps button >> nth=${n - 1}`); await page.waitForTimeout(500); };
const klik = async (p) => {
  const [x, y] = await page.evaluate((p) => { const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }, p);
  await page.mouse.move(x, y); await page.mouse.click(x, y); await page.waitForTimeout(700);
};
const rijen = () => page.$$eval('table.walls tbody tr', (r) => r.map((q) => q.children[1].innerText));
const teksten = (s) => page.locator(s).allTextContents();
const as = (...p) => ({ planes: p.map((pos) => ({ pos, count: 0 })) });
await page.goto('http://localhost:4173/?debug'); await klaar();
await page.setInputFiles('input[accept=".json"]', { name: 't.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ malmaker: 1, basis: { id: 'kubus', maten: { b: 100, d: 100, h: 70 }, rand: {} }, assen: [as(0), soort === 'tegen' ? as() : as(0), as()], mal: { wall: 25, floor: 25 } })) }); await klaar();
await tab(2); await page.setInputFiles('input[accept="image/png,image/jpeg"]', png); await page.waitForTimeout(500);
if (soort === 'print') await page.click('button:has-text("Printmal")');
if (soort === 'tegen') {
  // voorkant van de ene helft; de achterkant kan de camera niet zien, dus van de andere kant kijken
  await klik([25, -50, 40]);
  await page.evaluate(() => { const v = window.__viewer; v.camera.position.y *= -1; v.controls.update(); }); await page.waitForTimeout(500);
  await klik([25, 50, 40]);
  assert.equal((await rijen()).length, 2);
} else {
  // twee kanten rond dezelfde hoek
  await klik([25, -50, 40]); let r = await rijen(); console.log(r); assert.deepEqual(r, [soort === 'print' ? '50 × 70' : '43,6 × 63,6']);
  await klik([50, -25, 40]); r = await rijen(); console.log(r); assert.deepEqual(r, soort === 'print' ? ['50 × 70', '50 × 70'] : ['40,6 × 63,6', '40,6 × 63,6']);
}
console.log('tab Patronen:', await teksten('p.warn'));
if (soort === 'sil') assert.deepEqual(await teksten('p.warn'), []);
await page.screenshot({ path: `${uit}/meer-${soort}-wand.png` });
await tab(3); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar(); await tab(4);
const voor = await teksten('.alarm'); console.log('koppelen:', voor);
if (soort === 'tegen') assert.match(voor.join(), /recht ertegenover/); else assert.deepEqual(voor, []);
await page.click('.topact button.primary'); await page.waitForSelector('table.mlist.computed', { timeout: 240000 }); await klaar();
const na = await teksten('.alarm'); console.log('berekend:', na);
if (soort === 'sil') assert.deepEqual(na, []);
if (soort === 'print') assert.match(na.join(), /geen patroon op vlak \d, /);
await page.screenshot({ path: `${uit}/meer-${soort}-alles.png` });
if (soort !== 'tegen') {
  const dl = page.waitForEvent('download', { timeout: 240000 }); await page.click('button:has-text("Exporteer")');
  const files = Object.keys(unzipSync(new Uint8Array(readFileSync(await (await dl).path())))).filter((n) => /patroon|blanco/.test(n)).sort(); console.log(files.join('\n'));
  assert.equal(files.length, soort === 'print' ? 2 : 4);
  // inzoomen op de siliconen mal met de platen, of de bodem met patroon
  await page.evaluate((rol) => { const v = window.__viewer; let d = null;
    const y0 = Math.max(...v.motherItems.filter((g) => g.userData.role === rol).map((g) => g.position.y));
    for (const g of v.motherItems) { g.visible = [rol, 'patroon'].includes(g.userData.role) && g.position.y === y0 && !g.userData.off; if (g.visible && g.userData.role === rol) d = g; }
    d.updateMatrixWorld(true); const m = d.children[0]; m.geometry.computeBoundingSphere(); const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld), k = s.radius, c = v.camera;
    v.controls.target.copy(s.center); c.position.set(s.center.x + k * 1.2, s.center.y - 1.3 * k, s.center.z + k * 2.2); c.up.set(0, 0, 1); v.controls.update(); }, soort === 'print' ? 'printmal' : 'siliconen');
  await page.waitForTimeout(600); await page.screenshot({ path: `${uit}/meer-${soort}-mal.png` });
}
assert.deepEqual(logs, []); console.log(soort, 'ok'); await browser.close();
