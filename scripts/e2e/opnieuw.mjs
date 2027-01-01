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
const stap = (n) => page.click(`.steps button >> nth=${n - 1}`);
const wand = () => page.inputValue('label:has-text("Wanddikte") input');
const leeg = async () => {
  assert.equal(await page.$('p.muted:has-text("Variant")'), null);
  assert.equal(await page.$('.axis'), null);
  assert.equal(await page.$$eval('.basisvormen .on', (b) => b.length), 0);
  assert.ok(await page.isDisabled('.steps button >> nth=1'));
  assert.deepEqual(await page.evaluate(() => { const v = window.__viewer; return [v.vormGroup, v.pieceGroup, v.planeGroup, v.dimGroup].map((g) => g?.children.length || 0); }), [0, 0, 0, 0]);
};
await page.goto('http://localhost:4173/?debug'); await klaar();
assert.equal(await page.$('header button'), null);                       // niets te wissen
if (deel === 'terug') {
// eigen kubus, herhaald, andere wand, met maldelen
await klik('Kubus');
await page.click('.plane .stepper button >> nth=1'); await page.waitForTimeout(500);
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
await klik('Kubus'); await page.click('.plane .stepper button >> nth=1'); await page.waitForTimeout(500);
await stap(2); await page.fill('label:has-text("Wanddikte") input', '40'); await stap(1);
await klik('Begin opnieuw'); await page.reload(); await klaar(); await leeg();
await klik('Kubus'); assert.equal(await variant(), 'Variant: 100 × 100 × 70 mm');
await stap(2); assert.equal(await wand(), '35'); await stap(1);
// hetzelfde bestand twee keer na elkaar kiezen
for (let i = 0; i < 2; i++) { await page.setInputFiles('.drop input', step); await klaar(); await variant(); await klik('Begin opnieuw'); await leeg(); }
}
assert.deepEqual(logs, []);
console.log(deel, 'ok'); await browser.close();
