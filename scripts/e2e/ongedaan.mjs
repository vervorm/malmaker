// Ongedaan maken: vite preview op poort 4173, daarna node scripts/e2e/ongedaan.mjs <uitmap> <vorm|mal|patroon> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire('/usr/local/lib/node_modules/')('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'vorm';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(300); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 }); await page.waitForTimeout(300); };
const terug = async () => { await page.keyboard.press('Meta+z'); await klaar(); };
const vooruit = async () => { await page.keyboard.press('Meta+Shift+z'); await klaar(); };
const klik = async (t) => { await page.click(`button:text-is("${t}")`); await klaar(); };
const tab = (n) => page.click(`.steps button >> nth=${n}`).then(klaar);
const opTab = () => page.$$eval('.steps button', (b) => b.findIndex((q) => q.classList.contains('on')));
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim());
const vlakken = () => page.$$eval('.plane', (r) => r.length);
const delen = () => page.$$eval('tbody tr', (t) => t.length);
const uitKnop = (l) => page.isDisabled(`button[aria-label="${l}"]`);
const veld = (l) => page.locator(`label:has-text("${l}") input`).first();
const plusX = async () => { await page.click('.axis[data-a="0"] button:has-text("+ Vlak")'); await klaar(); };
await page.goto('http://localhost:4173/?debug'); await page.waitForSelector('button:text-is("Kubus"):enabled'); await klaar(); await klik('Kubus');
if (deel === 'vorm') {
  await plusX(); await page.click('.stepper button >> nth=1'); await klaar();
  const lang = await variant(); assert.notEqual(lang, 'Variant: 100 × 100 × 70 mm');
  await terug(); assert.equal(await variant(), 'Variant: 100 × 100 × 70 mm'); assert.equal(await vlakken(), 1);
  await terug(); assert.equal(await vlakken(), 0);
  await vooruit(); await vooruit(); assert.equal(await variant(), lang); assert.ok(await uitKnop('Opnieuw uitvoeren'));
  await page.screenshot({ path: `${uit}/ongedaan.png` });
  // maat in een veld: één stap, ook met de cursor nog in het veld; half getypt: enkel het veld terug
  const b = page.locator('.maten input').first(); const was = await b.inputValue();
  await b.fill('150'); await b.press('Enter'); await klaar(); const breed = await variant();
  await b.fill('17'); await terug(); assert.equal(await b.inputValue(), '150'); assert.equal(await variant(), breed);
  await terug(); assert.equal(await b.inputValue(), was); assert.equal(await variant(), lang);
  // afronding: modus blijft aan
  await klik('Randen afronden');
  const p = await page.evaluate(() => { const r = window.__viewer.renderer.domElement.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; });
  for (let i = 0; i < 60 && !(await page.$('.rondrij')); i++) { await page.mouse.move(p[0] + (i % 10 - 5) * 31, p[1] + (Math.floor(i / 10) - 3) * 47); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(60); }
  assert.ok(await page.$('.rondrij')); await klaar();
  await terug(); assert.equal(await page.$('.rondrij'), null); assert.ok(await page.$('button:text-is("Klaar")'));
  await vooruit(); assert.ok(await page.$('.rondrij')); await klik('Klaar');
  // andere vorm en Begin opnieuw
  await klik('Cilinder'); await terug(); assert.equal(await variant(), lang); assert.equal(await vlakken(), 1);
  await page.setInputFiles('.drop input', 'voorbeelden/cilinder-80x120.step'); await page.waitForSelector('.drop span:has-text("cilinder-80x120")'); await klaar(); const cil = await variant();
  await klik('Begin opnieuw'); assert.equal(await page.$('.axis'), null); await terug(); assert.equal(await variant(), cil);
  await page.waitForTimeout(500); await page.reload(); await page.waitForSelector('.axis'); await klaar(); assert.equal(await variant(), cil);   // herladen volgt wat er staat
  assert.ok(await uitKnop('Ongedaan maken'));
} else if (deel === 'mal') {
  await plusX(); await tab(2); await page.click('.topact button.primary'); await klaar(); const n = await delen(); assert.ok(n > 0);
  // wanddikte typen = één stap
  await veld('Wanddikte').fill('4'); await veld('Wanddikte').fill('40'); await page.keyboard.press('Tab'); await klaar();
  await page.click('.topact button.primary'); await klaar(); const dik = await page.textContent('tbody');
  await terug(); assert.equal(await veld('Wanddikte').inputValue(), '35'); const dun = await page.textContent('tbody'); assert.notEqual(dun, dik);
  await vooruit(); assert.equal(await veld('Wanddikte').inputValue(), '40'); assert.equal(await page.textContent('tbody'), dik);
  await veld('Wanddikte').fill('50'); await terug(); assert.equal(await veld('Wanddikte').inputValue(), '40'); // cursor nog in het veld
  // vlak erbij: maldelen weg; terug vanuit een andere tab: naar Vlakken, en de maldelen staan er weer
  await tab(0); await page.click('.axis[data-a="1"] button:has-text("+ Vlak")'); await klaar(); await tab(2); assert.equal(await delen(), 0);
  await terug(); assert.equal(await opTab(), 0); assert.equal(await vlakken(), 1);
  await tab(2); assert.equal(await page.textContent('tbody'), dik);
  // moedermallen
  await tab(3); await page.click('.topact button.primary'); await klaar();
  await veld('Siliconen dikte').fill('15'); await page.keyboard.press('Tab'); await klaar();
  await tab(0); await terug(); assert.equal(await opTab(), 3); assert.equal(await veld('Siliconen dikte').inputValue(), '10');
  assert.ok(await page.evaluate(() => window.__viewer.motherGroup.visible));
  // samenvoegen
  await tab(2); await page.click('.samen button:text-is("Aan")');
  const los = await page.textContent('h2:text-is("Stuklijst") + p');
  await page.evaluate(() => { const v = window.__viewer, p = v.pieces.map((g) => g.userData.mesh.userData.piece).filter((q) => /wand|hoek/.test(q.uid)); window.__p = p; });
  const k = await page.evaluate(() => { const v = window.__viewer, i = (g) => { const m = g.userData.mesh.userData.piece.mesh.vertices; let a = 0, b = 0; for (let j = 0; j < m.length; j += 3) { a += m[j]; b += m[j + 1]; } return [a, b]; }; const c = v.pieces.map(i); let best = null, d = 1e99; c.forEach((p, x) => c.forEach((q, y) => { if (x < y) { const e = Math.hypot(p[0] - q[0], p[1] - q[1]); if (e < d) { d = e; best = [x, y]; } } })); return best; });
  for (const i of k) await page.evaluate((j) => { const v = window.__viewer, q = v.pieces[j].userData.mesh.userData.piece; v.onSelect(q, {}); }, i);
  await klaar(); await page.click('.samen button:has-text("Voeg samen")'); await klaar();
  const vast = await page.textContent('h2:text-is("Stuklijst") + p');
  console.log(los, '|', vast); assert.notEqual(vast, los);
  await terug(); assert.equal(await page.textContent('h2:text-is("Stuklijst") + p'), los);
  await vooruit(); assert.equal(await page.textContent('h2:text-is("Stuklijst") + p'), vast);
} else {
  await tab(1); await page.setInputFiles('.drop.small input', 'voorbeelden/patroon-stippen.png'); await klaar();
  await page.evaluate(() => window.__viewer.onVlak([50, 0, 35], [1, 0, 0])); await klaar();
  const rij = () => page.$$eval('.walls tbody tr', (t) => t.length); assert.equal(await rij(), 1);
  const diepte = page.locator('.patrow label:has-text("diepte") input'); await diepte.fill('2.5'); await page.keyboard.press('Tab'); await klaar();
  await terug(); assert.equal(await diepte.inputValue(), '1.5');
  await terug(); assert.equal(await rij(), 0);
  await terug(); assert.equal(await page.$('.patrow'), null);
  await vooruit(); await vooruit(); await vooruit(); assert.equal(await diepte.inputValue(), '2.5'); assert.equal(await rij(), 1);
  // patroon wissen en terug: ook het vlak heeft het weer
  await page.click('.patrow button'); await klaar(); await terug(); assert.notEqual(await page.$eval('.walls select', (e) => e.value), '');
  await tab(0); await terug(); assert.equal(await opTab(), 1);
}
assert.deepEqual(logs, []); console.log(deel, 'ok'); await browser.close();
