// Patroon op een gebogen wand in de browser: vite preview op poort 4173, daarna
// node scripts/e2e/gebogen.mjs <uitmap> <vaas|cilinder|kubus> <siliconen|print> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const [uit = '/tmp', vorm = 'vaas', soort = 'siliconen', png = 'voorbeelden/patroon-stippen.png'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(400); };
await page.goto('http://localhost:4173/?debug'); await klaar();
const as = (...p) => ({ planes: p.map((pos) => ({ pos, count: 0 })) });
const data = vorm === 'vaas'
  ? { malmaker: 1, basis: { id: 'profiel', bron: 'vrij', punten: [{ t: 0, s: 0.72 }, { t: 0.35, s: 1 }, { t: 0.78, s: 0.6 }, { t: 1, s: 0.74 }], maten: { b: 90, a: 0, h: 140 }, rand: {} }, assen: [as(0), as(), as(0)], mal: { wall: 25, floor: 25, floorOne: true } }
  : vorm === 'kubus' ? { malmaker: 1, basis: { id: 'kubus', maten: { b: 100, d: 100, h: 70 }, rand: {} }, assen: [as(-30, 30), as(-30, 30), as(20)], mal: { wall: 25, floor: 25 } }
  : { malmaker: 1, basis: { id: 'cilinder', maten: { onder: 80, boven: 80, h: 100 }, rand: {} }, assen: [as(0), as(0), as()], mal: { wall: 25, floor: 25 } };
await page.setInputFiles('input[accept=".json"]', { name: 't.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) }); await klaar();
// tab Patronen: echt klikken op de vorm, op twee plaatsen in hetzelfde vlak = één vlak
await page.click('.steps button >> nth=1'); await page.waitForTimeout(500);
if (soort === 'print') { await page.click('button:has-text("Printmal")'); await page.waitForTimeout(300); }
const klik = async (p) => {
  const [x, y] = await page.evaluate((p) => { const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }, p);
  await page.mouse.move(x, y); await page.mouse.click(x, y); await page.waitForTimeout(900);
};
const plek = { vaas: [[33, -30, 50], [35, -20, 40]], cilinder: [[30, -26, 50], [20, -34, 60]], kubus: [[0, -50, 40], [10, -50, 50]] }[vorm];
await klik(plek[0]); assert.equal(await page.locator('table.walls tbody tr').count(), 1);
await page.setInputFiles('input[accept="image/png,image/jpeg"]', png); await page.waitForTimeout(600);   // het gekozen vlak krijgt het eerste patroon
const rij = page.locator('.patrow').first();
await rij.locator('label:has-text("passend") input').uncheck(); await rij.locator('label:has-text("breedte") input').fill('32');
await klik(plek[1]); assert.equal(await page.locator('table.walls tbody tr').count(), 1);
console.log(await page.$eval('table.walls tbody', (t) => t.innerText.replace(/\s+/g, ' ')), '| gekozen:', await page.$eval('table.walls select', (q) => q.selectedOptions[0].text));
assert.equal(await page.$eval('table.walls select', (q) => q.selectedOptions[0].text), 'patroon-stippen');
const uitloop = rij.locator('label:has-text("uitlopend") input');
if (vorm === 'kubus') assert.equal(await uitloop.count(), 0); else { assert.equal(await uitloop.isChecked(), true); assert.equal(await uitloop.isDisabled(), soort === 'print'); }
await page.screenshot({ path: `${uit}/${vorm}-${soort}-wand.png` });
await page.click('.steps button >> nth=2'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar();
await page.click('.steps button >> nth=3'); await page.waitForTimeout(700);
assert.equal(await page.locator('.alarm').count(), 0, String(await page.locator('.alarm').allTextContents()));
const uid = await page.evaluate(() => { const v = window.__viewer; return v.pieces.find((g) => v._faceMarks.some((m) => m.parent === g)).userData.mesh.userData.piece.uid; });
console.log('maldeel', uid);
await page.click('.topact button.primary'); await page.waitForSelector('table.mlist.computed', { timeout: 240000 }); await klaar();
assert.equal(await page.locator('.alarm').count(), 0, String(await page.locator('.alarm').allTextContents()));
await page.screenshot({ path: `${uit}/${vorm}-${soort}-alles.png` });
// in beeld: enkel de siliconen mal met plaat, of de bodem met patroon
const n = await page.evaluate(([soort, uid]) => {
  const v = window.__viewer, c = v.camera, rol = soort === 'print' ? ['patroon', 'printmal'] : ['patroon', 'siliconen'];
  let doel = null, n = 0;
  const y0 = Math.max(...v.motherItems.filter((g) => g.userData.uid === uid && g.userData.role === rol[1]).map((g) => g.position.y));   // enkel de mal, niet de losse bodems
  for (const g of v.motherItems) { g.visible = (soort !== 'print' || g.position.y === y0) && g.userData.uid === uid && rol.includes(g.userData.role) && !g.userData.off; if (g.visible) n++; if (g.visible && g.userData.role === rol[1]) doel = g; }
  doel.updateMatrixWorld(true); const m = doel.children[0]; m.geometry.computeBoundingSphere(); const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld), k = s.radius;
  v.controls.target.copy(s.center); c.position.set(s.center.x + k * 1.2, s.center.y - 1.9 * k, s.center.z + k * 1.7); c.up.set(0, 0, 1); v.controls.update(); return n;
}, [soort, uid]);
if (soort === 'print') assert.equal(await page.evaluate((uid) => window.__viewer.motherItems.filter((g) => g.userData.uid === uid && g.userData.role === 'printmal' && !g.userData.off).length, uid), 2, 'bodem met patroon + blanco');
assert.ok(n >= 2, 'patroon staat niet in beeld'); await page.waitForTimeout(600);
await page.screenshot({ path: `${uit}/${vorm}-${soort}-mal.png` });
const dl = page.waitForEvent('download', { timeout: 240000 });
await page.click('button:has-text("Exporteer")');
const pad = await (await dl).path(), files = unzipSync(new Uint8Array(readFileSync(pad)));
assert.ok(files[soort === 'print' ? `printmal/${uid}-bodem-blanco.stl` : `moedermal/${uid}-patroonplaat-blanco-x1.stl`], 'blanco in de export');
const pat = Object.keys(files).filter((n) => /patroon/.test(n)).map((n) => `${n} ${(files[n].length / 1e6).toFixed(1)} MB`);
console.log(pat.join('\n'));
assert.ok(pat.length >= (soort === 'print' ? 1 : 2));
assert.deepEqual(logs, []);
await browser.close();
