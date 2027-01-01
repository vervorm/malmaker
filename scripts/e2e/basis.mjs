// Basisvormen in de browser: vite preview op poort 4173, daarna node scripts/e2e/basis.mjs <uitmap> <kubus|cilinder|conisch|wissel> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'kubus';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(400); };
const maat = async (label, v) => { const i = page.locator(`.basis label:has-text("${label}") input`); await i.fill(String(v)); await i.press('Enter'); await klaar(); };
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim());
const groepen = () => page.$$eval('.rondrij', (r) => r.map((e) => e.querySelector('input').value + ':' + e.children[2].textContent));
const vlakken = () => page.$$eval('.plane input', (r) => r.map((e) => e.value));
// typen zoals een gebruiker
const typ = async (v) => { await page.locator('.rondrij input').first().click({ clickCount: 3 }); await page.keyboard.type(String(v)); await page.keyboard.press('Enter'); await page.waitForTimeout(500); };
// wereldpunt naar schermpunt
const klik = async (p) => {
  const [x, y] = await page.evaluate((p) => {
    const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera);
    return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height];
  }, p);
  await page.mouse.move(x, y); await page.waitForTimeout(80); await page.mouse.click(x, y); await page.waitForTimeout(500);
};
await page.goto('http://localhost:4173/?debug'); await klaar();
const maldelen = async (naam) => {
  await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar();
  const fout = (await page.$$eval('tbody tr', (t) => t.map((q) => q.querySelector('.cast')?.title || ''))).filter((t) => !/^gietbaar/.test(t));
  console.log(naam, await page.$$eval('tbody tr', (t) => t.length), 'unieke delen;', fout.length ? fout : 'alles gietbaar');
  await page.click('.steps button >> nth=0'); await page.waitForTimeout(400);
};
// de app plaatst zelf geen snijvlakken: per as het eerste voorstel op een rechte wand kiezen
const stelVlakken = async (assen = [0, 1, 2]) => { for (const a of assen) { const o = page.locator(`.axis[data-a="${a}"] select option:has-text("recht")`); if (await o.count()) { await page.selectOption(`.axis[data-a="${a}"] select`, await o.first().getAttribute('value')); await page.waitForTimeout(400); } } };
if (deel === 'kubus') {
await page.click('.basisvormen button:has-text("Kubus")'); await klaar();
assert.equal(await variant(), 'Variant: 100 × 100 × 70 mm');
assert.deepEqual(await vlakken(), []); await stelVlakken();
await page.click('.plane .stepper button >> nth=1'); await page.waitForTimeout(400);
assert.equal(await variant(), 'Variant: 150 × 100 × 70 mm');
await maat('Breedte X', 140); await maat('Hoogte Z', 90);
assert.equal(await variant(), 'Variant: 190 × 100 × 90 mm');           // herhaling blijft staan
console.log('vlakken', await vlakken());
await page.click('text=Randen afronden'); await page.waitForTimeout(400);
await klik([0, -50, 90]); assert.deepEqual(await groepen(), ['5:1 rand']);      // één rand
await klik([0, -50, 90]); assert.deepEqual(await groepen(), []);                // nog eens = terug scherp
await klik([0, 0, 90]); assert.deepEqual(await groepen(), ['5:4 randen']);      // bovenvlak
await page.fill('.rondbar input', '20'); await klik([70, -50, 40]);              // staande rand, andere straal
assert.deepEqual(await groepen(), ['5:4 randen', '20:1 rand']);
await page.mouse.move(700, 850); await page.screenshot({ path: uit + '/basis-kubus.png' });
// iso: dezelfde klik moet ook raak zijn
await page.click('button:text-is("iso")'); await page.waitForTimeout(300);
await klik([70, 50, 40]); assert.deepEqual(await groepen(), ['5:4 randen', '20:2 randen']);
await page.click('button:text-is("perspectief")');
await maat('Hoogte Z', 6);                                                      // past niet bij R5+... blijft op 90 of lukt
console.log('hoogte 6 →', await variant(), await page.$$eval('.err', (e) => e.map((q) => q.textContent)));
await maat('Hoogte Z', 90);
await typ(200);
assert.match(await page.$eval('.err', (e) => e.textContent), /past niet/);
assert.deepEqual(await groepen(), ['5:4 randen', '20:2 randen']);
await typ(8);
assert.deepEqual(await groepen(), ['8:4 randen', '20:2 randen']);
// herladen: alles terug (wachten tot de browser echt bewaard heeft; met softwarerendering duurt dat langer)
const t0 = Date.now();
const bewaard = () => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('malmaker', 1); r.onsuccess = () => { const q = r.result.transaction('bestanden').objectStore('bestanden').get('laatste'); q.onsuccess = () => { r.result.close(); res(q.result.basis?.rand['boven-voor']); }; }; }));
while (await bewaard() !== 8 && Date.now() - t0 < 10000) await page.waitForTimeout(100);
console.log('bewaard na', Date.now() - t0, 'ms');
await page.reload(); await klaar();
assert.equal(await variant(), 'Variant: 190 × 100 × 90 mm'); assert.deepEqual(await groepen(), ['8:4 randen', '20:2 randen']);
// maldelen uit de afgeronde en herhaalde vorm
await maldelen('kubus');
}
if (deel === 'wissel') {
await page.click('.basisvormen button:has-text("Kubus")'); await klaar(); await page.click('text=Randen afronden'); await page.waitForTimeout(400); await klik([0, 0, 70]);
// wisselen bewaart de stand, eigen bestand verbergt de basis
  await page.click('.basisvormen button:has-text("Cilinder")'); await klaar(); assert.deepEqual(await groepen(), []);
await page.click('.basisvormen button:has-text("Kubus")'); await klaar();
assert.deepEqual(await groepen(), ['5:4 randen']);
await page.setInputFiles('input[type=file] >> nth=0', 'voorbeelden/cilinder-80x120.step'); await klaar();
await page.waitForSelector('.basis', { state: 'detached', timeout: 20000 }); await klaar(); assert.equal(await variant(), 'Variant: 80 × 80 × 120 mm');
await page.waitForTimeout(1500); await page.reload(); await klaar(); assert.equal(await variant(), 'Variant: 80 × 80 × 120 mm');
assert.equal(await page.locator('.basis').count(), 0);
}
for (const [n, v, punt] of [['cilinder', 100, [0, -50, 80]], ['conisch', 130, [0, -65, 80]]].filter(([n]) => n === deel)) {
  await page.click(`.basisvormen button:has-text("Cilinder")`); await klaar(); await maat('Ø boven', v);
  await page.click('text=Randen afronden'); await page.waitForTimeout(400); await klik(punt);
  assert.deepEqual(await groepen(), ['5:1 rand'], n);
  await page.screenshot({ path: `${uit}/basis-${n.toLowerCase()}.png` });
  await page.click('.rondbar button'); // klaar met afronden
  for (const a of [0, 1]) { await page.selectOption(`.axis[data-a="${a}"] select`, { index: 1 }); await page.waitForTimeout(400); }
  await stelVlakken([2]); await maldelen(n);
}
console.log('fouten:', logs.length ? logs.join('\n') : 'geen');
await browser.close();
