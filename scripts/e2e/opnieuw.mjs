// Begin opnieuw / Haal terug: vite preview op poort 4173, daarna node scripts/e2e/opnieuw.mjs <uitmap> <terug|leeg> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'terug', step = 'voorbeelden/cilinder-80x120.step';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(150); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(400); };
const klik = async (t) => { await page.click(`button:text-is("${t}")`); await klaar(); };
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim());
// 1 vlakken, 2 maldelen, 3 moedermallen (de tab Patronen zit ertussen)
const stap = (n) => page.click(`.steps button >> nth=${n > 1 ? n : 0}`);
const wand = () => page.inputValue('label:has-text("Wanddikte") input');
const vlakken = () => page.$$eval('.plane', (r) => r.length);
const zetVlak = async () => { await page.click('.axis[data-a="0"] button:has-text("+ Vlak")'); await page.waitForTimeout(500); assert.equal(await vlakken(), 1); };
const leeg = async () => {
  assert.equal(await page.$('p.muted:has-text("Variant")'), null);
  assert.equal(await page.$('.axis'), null);
  assert.equal(await page.$$eval('.basisvormen .on', (b) => b.length), 0);
  assert.ok(await page.isDisabled('.steps button >> nth=2'));
  assert.deepEqual(await page.evaluate(() => { const v = window.__viewer; return [v.vormGroup, v.pieceGroup, v.planeGroup, v.dimGroup].map((g) => g?.children.length || 0); }), [0, 0, 0, 0]);
};
await page.goto('http://localhost:4173/?debug'); await klaar();
assert.equal(await page.$('header button'), null);                       // niets te wissen
if (deel === 'terug') {
// eigen kubus, herhaald, andere wand, met maldelen
await klik('Kubus');
await zetVlak(); await page.click('.stepper button >> nth=1'); await page.waitForTimeout(500);
const voor = await variant();
await stap(2); await page.fill('label:has-text("Wanddikte") input', '40');
await page.click('.topact button.primary'); await klaar();
const delen = await page.$$eval('tbody tr', (t) => t.length); assert.ok(delen > 0);
await page.screenshot({ path: uit + '/opnieuw-voor.png' });
await klik('Begin opnieuw'); await leeg();
await page.screenshot({ path: uit + '/opnieuw-leeg.png' });
// terughalen: alles staat er weer, ook de maldelen
await klik('Haal terug'); await klaar();
assert.equal(await wand(), '40'); assert.equal(await page.$$eval('tbody tr', (t) => t.length), delen);
await stap(1); await page.waitForTimeout(400); assert.equal(await variant(), voor);
} else {
// herladen: blijft leeg; kubus en instellingen zijn weer standaard
await klik('Kubus'); await zetVlak(); await page.click('.stepper button >> nth=1'); await page.waitForTimeout(500);
await stap(2); await page.fill('label:has-text("Wanddikte") input', '40'); await stap(1);
await klik('Begin opnieuw'); await page.reload(); await klaar(); await leeg();
await klik('Kubus'); assert.equal(await variant(), 'Variant: 100 × 100 × 70 mm'); assert.equal(await vlakken(), 0);
assert.equal(await page.evaluate(() => window.__viewer.planeGroup.children.length), 0);
await page.screenshot({ path: uit + '/opnieuw-kubus.png' });
await stap(2); assert.equal(await wand(), '35'); await stap(1);
// bestand met bewaard vlak: gewoon heropenen zet het terug, na Begin opnieuw niet (ook niet via een andere vorm)
const open = async () => { await page.setInputFiles('.drop input', step); await page.waitForSelector('.drop span:has-text("cilinder-80x120")'); await klaar(); };
await open(); assert.equal(await vlakken(), 0); await zetVlak();
await klik('Kubus'); await open(); assert.equal(await vlakken(), 1);
await klik('Begin opnieuw'); await leeg(); await open(); assert.equal(await vlakken(), 0); await zetVlak();
await klik('Kubus'); await klik('Begin opnieuw'); await open(); assert.equal(await vlakken(), 0);
// knop 'opnieuw' bij de snijvlakken: ook leeg
await zetVlak(); await klik('opnieuw'); assert.equal(await vlakken(), 0);
// gietrand: standaard 0; de oude 10 mm die nog bewaard staat verdwijnt eenmalig, een eigen keuze daarna blijft
const rand = async () => { await stap(2); const v = await page.inputValue('label:has-text("Gietrand") input'); await stap(1); return v; };
assert.equal(await rand(), '0');
await page.evaluate(() => { const st = JSON.parse(localStorage['malmaker:v1']); delete st.rim0; st.mal.rim = 10; localStorage['malmaker:v1'] = JSON.stringify(st); });
await page.reload(); await klaar(); assert.equal(await rand(), '0');
await stap(2); await page.fill('label:has-text("Gietrand") input', '10'); await page.waitForTimeout(300);
await page.reload(); await klaar(); await page.waitForTimeout(500); assert.equal(await page.inputValue('label:has-text("Gietrand") input'), '10');
// bestand laden en Begin opnieuw zetten de gietrand altijd op 0
await stap(1); await open(); assert.equal(await rand(), '0');
await stap(2); await page.fill('label:has-text("Gietrand") input', '10'); await page.waitForTimeout(300);
await klik('Begin opnieuw'); await klik('Kubus'); assert.equal(await rand(), '0');
// maldelen zonder enkel snijvlak mag niet vastlopen
await stap(2); await page.click('.topact button.primary'); await klaar(); console.log('zonder snijvlak:', await page.$$eval('tbody tr', (t) => t.length), 'delen', await page.$$eval('.err', (e) => e.map((q) => q.textContent)));
}
assert.deepEqual(logs, []);
console.log(deel, 'ok'); await browser.close();
