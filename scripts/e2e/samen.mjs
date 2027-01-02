// Maldelen samenvoegen en splitsen in de browser: vite preview op poort 4173, daarna
// node scripts/e2e/samen.mjs <uitmap> <eigen|herhalen> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire('/usr/local/lib/node_modules/')('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'eigen';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: deel === 'eigen' ? 2 : 1 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(300); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 }); await page.waitForTimeout(400); };
const rijen = () => page.$$eval('tbody tr', (t) => t.map((q) => `${q.children[2].textContent} x${q.children[3].textContent} ${q.querySelector('.cast')?.title || ''}`));
const aantal = async () => parseInt(await page.$eval('h2:text-is("Stuklijst") + p', (e) => e.textContent));
const maak = async () => { await page.click('.steps button >> nth=2'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 120000 }); await klaar(); await page.fill('input[type=range]', '45'); await page.dispatchEvent('input[type=range]', 'input'); await page.waitForTimeout(300); };
const aan = async () => { await page.click('.samen button:text-is("Aan")'); await page.waitForTimeout(200); };
// echt klikken: een pixel zoeken waar het deel rond (x, y) vooraan ligt
const klikDeel = async (x, y) => {
  const q = await page.evaluate(([x, y]) => {
    const v = window.__viewer, r = v.renderer.domElement.getBoundingClientRect(), ms = v.pieces.map((g) => g.userData.mesh), ndc = v.camera.position.clone().set(0, 0, 0);
    const in_ = (m) => { const g = m.userData.piece.mesh.vertices; let a = [1e9, 1e9], b = [-1e9, -1e9]; for (let i = 0; i < g.length; i += 3) for (const k of [0, 1]) { a[k] = Math.min(a[k], g[i + k]); b[k] = Math.max(b[k], g[i + k]); } return x > a[0] && x < b[0] && y > a[1] && y < b[1]; };
    for (let py = 20; py < r.height - 90; py += 12) for (let px = 20; px < r.width - 20; px += 12) {
      ndc.set(px / r.width * 2 - 1, 1 - py / r.height * 2, 0); v.raycaster.setFromCamera(ndc, v.camera);
      const h = v.raycaster.intersectObjects(ms, false)[0]; if (h && in_(h.object)) return [r.left + px, r.top + py];
    }
    return null;
  }, [x, y]);
  assert.ok(q, `deel rond ${x}, ${y} niet in beeld`);
  await page.mouse.click(...q); await page.waitForTimeout(200);
};
const voeg = async () => { await page.click('.samen button:has-text("Voeg samen")'); await klaar(); };
await page.goto('http://localhost:4173/?debug'); await klaar(); await page.click('button:text-is("Kubus")'); await klaar();
const laad = async (data) => { await page.setInputFiles('input[accept=".json"]', { name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) }); await klaar(); };
const as = (...pos) => ({ planes: pos.map((p) => ({ pos: p, count: 0 })), raster: 50, extra: '' });
if (deel === 'eigen') {
  // Stevens randgeval: rechts ronde hoeken R50, vlakken op Y ±40 die daar niet nodig zijn
  await laad({ malmaker: 1, basis: { id: 'kubus', maten: { b: 100, d: 100, h: 50 }, rand: { 'onder-voor': 5, 'onder-achter': 5, 'onder-links': 5, 'onder-rechts': 5, 'achter-links': 10, 'voor-links': 10, 'achter-rechts': 49.5, 'voor-rechts': 50 } },
    assen: [as(-40, 0.5), as(-40, 0, 40), as()], voet: { on: true, h: 2, b: 6, rand: 5, hoek: 45 } });
  await maak(); assert.equal(await aantal(), 12);
  await aan(); await klikDeel(75, -75);
  assert.ok(await page.isDisabled('.samen button:has-text("Voeg samen")')); assert.ok(await page.isDisabled('.samen button:text-is("Splits")'));
  await klikDeel(-75, 20); await page.click('.samen button:has-text("Voeg samen")'); await page.waitForTimeout(500);
  assert.match(await page.$eval('.samen .warn', (e) => e.textContent), /niet naast elkaar/); assert.equal(await aantal(), 12);
  await klikDeel(-75, 20); await klikDeel(75, -20); await page.screenshot({ path: `${uit}/samen-kiezen.png` });
  await voeg(); assert.equal(await aantal(), 11);
  await klikDeel(75, 75); await klikDeel(75, 20); await voeg(); assert.equal(await aantal(), 10);
  console.log((await rijen()).join('\n')); await page.screenshot({ path: `${uit}/samen-klaar.png` });
  // moedermallen, herladen en terug splitsen
  await page.click('.steps button >> nth=3'); await klaar(); await page.click('.topact button.primary'); await klaar(); assert.deepEqual(await page.$$eval('.err', (e) => e.map((q) => q.textContent)), []);
  await page.waitForTimeout(800); await page.reload(); await klaar(); await page.click('.steps button >> nth=2'); await klaar(); assert.equal(await aantal(), 10);
  await page.fill('input[type=range]', '45'); await page.dispatchEvent('input[type=range]', 'input');
  await aan(); await klikDeel(75, -75); await page.click('.samen button:text-is("Splits")'); await klaar(); assert.equal(await aantal(), 11);
} else {
  // bewaard in het bestand, herhaald, vlak verschoven, vlak toegevoegd
  const samen = { grid: [[-25, 25], [-25, 25], []], groepen: [[[1, 0, 0], [2, 0, 0]]] };
  await laad({ malmaker: 1, assen: [as(-25, 25), as(-25, 25), as()], samen });
  await maak(); assert.equal(await aantal(), 8);
  await page.click('.steps button >> nth=0'); await klaar(); await page.click('.axis[data-a="0"] button[aria-label="meer"]'); await klaar();
  await maak(); assert.equal(await aantal(), 11);                                   // 4x3 vakken, één samengevoegd
  await page.click('.steps button >> nth=0'); await klaar(); await page.click('.axis[data-a="0"] button[aria-label="minder"]'); await klaar();
  const pos = page.locator('.axis[data-a="0"] .plane input').nth(1); await pos.fill('30'); await pos.press('Enter'); await klaar();
  await maak(); assert.equal(await aantal(), 8);                                    // vlak verschoven: blijft
  await page.click('.steps button >> nth=0'); await klaar(); await page.click('.axis[data-a="2"] button:has-text("+ Vlak")'); await klaar();
  await maak(); assert.equal(await aantal(), 17); assert.match(await page.textContent('body'), /samenvoeging is vervallen/);
}
assert.deepEqual(logs, []); console.log(deel, 'ok'); await browser.close();
