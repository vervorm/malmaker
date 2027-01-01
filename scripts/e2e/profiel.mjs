// Profiel (sleeppunten en SVG) in de browser: vite preview op poort 4173, daarna node scripts/e2e/profiel.mjs <uitmap> <vrij|roteren|extruderen|svg|voet> (delen kunnen tegelijk)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const uit = process.argv[2] || '/tmp', deel = process.argv[3] || 'vrij';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(200); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 }); await page.waitForTimeout(400); };
const klik = async (t) => { await page.click(`button:text-is("${t}")`); await klaar(); };
const maat = async (label, v) => { const i = page.locator(`.basis .maten label:has-text("${label}") input`); await i.fill(String(v)); await i.press('Enter'); await klaar(); };
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim().replace('Variant: ', ''));
const groepen = () => page.$$eval('.rondrij', (r) => r.map((e) => e.querySelector('input').value + ':' + e.children[2].textContent));
const fout = () => page.$$eval('.err', (e) => e.map((q) => q.textContent).join());
const svg = async (naam, inhoud) => { await page.setInputFiles('.drop input', inhoud ? { name: naam, mimeType: 'image/svg+xml', buffer: Buffer.from(inhoud) } : `voorbeelden/${naam}`); await klaar(); };
const in3d = async (p) => {
  const [x, y] = await page.evaluate((p) => { const v = window.__viewer, c = v.renderer.domElement.getBoundingClientRect(), q = v.camera.position.clone().set(...p).project(v.camera); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }, p);
  await page.mouse.move(x, y); await page.waitForTimeout(80); await page.mouse.click(x, y); await page.waitForTimeout(600);
};
const foto = (n) => page.screenshot({ path: `${uit}/profiel-${n}.png` });
const mallen = async (naam, assen) => {
  for (const a of assen) { const s = `.axis[data-a="${a}"] select`, o = page.locator(`${s} option:has-text("recht")`); if (await o.count()) await page.selectOption(s, await o.first().getAttribute('value')); else await page.selectOption(s, { index: 1 }); await page.waitForTimeout(500); }
  await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar();
  const slecht = (await page.$$eval('tbody tr', (t) => t.map((q) => q.querySelector('.cast')?.title || ''))).filter((t) => !/^gietbaar/.test(t));
  console.log(naam, await page.$$eval('tbody tr', (t) => t.length), 'unieke delen;', slecht.length ? slecht : 'alles gietbaar', await fout());
  await foto(naam + '-maldelen');
  await page.click('.steps button >> nth=2'); await klaar(); await page.click('.topact button.primary'); await klaar();
  console.log(naam, 'moedermallen', await fout() || 'ok'); await foto(naam + '-moedermallen');
  await page.click('.steps button >> nth=0'); await page.waitForTimeout(400);
};
await page.goto('http://localhost:4173/?debug'); await klaar();
if (deel === 'vrij') {
  await klik('Profiel'); assert.equal(await variant(), '90 × 90 × 140 mm'); assert.equal(await page.locator('.plane').count(), 0);
  const greep = async (i) => { const b = await page.locator('.greep').nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  // breedste punt naar buiten: Ø groeit
  let [x, y] = await greep(1);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 8, y - 5, { steps: 4 }); await page.mouse.move(x + 16, y - 10, { steps: 4 }); await page.mouse.up(); await klaar();
  const v = await variant(); console.log('na slepen', v); assert.ok(parseFloat(v) > 95);
  // punt erbij en weer weg
  const a = await greep(1), b = await greep(2);
  await page.mouse.dblclick((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await klaar(); assert.equal(await page.locator('.greep').count(), 5);
  const c = await greep(2); await page.mouse.dblclick(...c); await klaar(); assert.equal(await page.locator('.greep').count(), 4); assert.equal(await variant(), v);
  await maat('Ø', 100); await maat('Hoogte', 150); assert.equal(await variant(), '100 × 100 × 150 mm');
  await klik('Randen afronden'); await in3d([0, 0, 150]); assert.deepEqual(await groepen(), ['5:1 rand']); await foto('vrij'); await klik('Klaar');
  await page.waitForTimeout(1500); await page.reload(); await klaar(); assert.equal(await variant(), '100 × 100 × 150 mm'); assert.deepEqual(await groepen(), ['5:1 rand']);
  await mallen('vrij', [0, 1, 2]);
  await klik('Recht maken'); assert.equal(await page.locator('.greep').count(), 2);
}
if (deel === 'roteren') {
  await svg('profiel-schaal.svg'); console.log(await variant(), await fout()); assert.equal(await variant(), '150 × 150 × 60 mm');
  await klik('Randen afronden'); await in3d([0, -75, 60]); assert.deepEqual(await groepen(), ['5:1 rand']); assert.equal(await variant(), '147.9 × 147.9 × 60 mm'); await foto('roteren'); await in3d([0, 0, 60]); assert.deepEqual(await groepen(), []); await klik('Klaar');
  await maat('Ø', 100); assert.equal(await variant(), '100 × 100 × 40 mm');
  await page.click('.vast input'); await maat('Hoogte', 60); assert.equal(await variant(), '100 × 100 × 60 mm');
  await page.waitForTimeout(1500); await page.reload(); await klaar(); assert.equal(await variant(), '100 × 100 × 60 mm');
  await mallen('roteren', [0, 1]);
  await klik('Vrij'); await klik('SVG'); assert.equal(await variant(), '100 × 100 × 60 mm');
  await klik('Kubus'); await klik('Profiel'); assert.equal(await variant(), '100 × 100 × 60 mm');
  await klik('Begin opnieuw'); assert.equal(await page.locator('.basis').count(), 0); await klik('Haal terug'); await klaar(); assert.equal(await variant(), '100 × 100 × 60 mm');
}
if (deel === 'extruderen') {
  await svg('profiel-omtrek.svg'); await klik('Extruderen'); console.log(await variant(), await fout());
  assert.equal(await variant(), '120 × 110 × 70 mm'); assert.equal(await page.locator('.basis select option').count(), 3); // blad staat achteraan
  await klik('Randen afronden'); await in3d([-20, 0, 70]); await page.fill('.rondbar input', '12'); await in3d([-60, -55, 35]);
  console.log(await groepen()); await foto('extruderen'); await klik('Klaar');
  // naden door de binnenhoek van de L
  for (const [a, v] of [[0, -10], [1, '-25; -20']]) { await page.click(`.axis[data-a="${a}"] summary`).catch(() => {}); const i = page.locator(`.axis[data-a="${a}"] label:has-text("xtra") input`); await i.fill(String(v)); await i.press('Enter'); await page.waitForTimeout(500); }
  await mallen('extruderen', [2]);
}
if (deel === 'svg') {
  const S = (kop, in_) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${kop}>${in_}</svg>`;
  const t = async (naam, kop, in_, w, wijze = 'Extruderen') => { await svg(naam + '.svg', S(kop, in_)); if (wijze) await klik(wijze); const v = (await variant()); assert.equal(v, w, `${naam}: ${v} ${await fout()}`); console.log(naam, v); };
  const mm = 'width="200mm" height="200mm" viewBox="0 0 200 200"';
  await t('cirkel', mm, '<circle cx="100" cy="100" r="30"/>', '60 × 60 × 70 mm');
  await t('bol', mm, '<circle cx="100" cy="100" r="30"/>', '60 × 60 × 60 mm', 'Roteren');
  await t('ovaal-gedraaid', mm, '<ellipse cx="100" cy="100" rx="40" ry="20" transform="rotate(90 100 100)"/>', '40 × 80 × 70 mm');
  await t('px', 'width="384" height="384"', '<rect x="10" y="10" width="192" height="96" rx="20"/>', '50.8 × 25.4 × 70 mm');
  await t('illustrator', 'viewBox="0 0 400 400"', '<!-- Generator: Adobe Illustrator 29 --><polygon points="0,0 283.465,0 283.465,141.732 0,141.732"/>', '100 × 50 × 70 mm');
  await t('boog-path', mm, '<path d="M50 50h60a20 20 0 0 1 20 20v40h-80z"/>', '80 × 60 × 70 mm');
  await t('boog-spiegel', mm, '<g transform="translate(200 0) scale(-1 1)"><path d="M50 50h60a20 20 0 0 1 20 20v40h-80z"/></g>', '80 × 60 × 70 mm');
  await t('losse-lijnen', mm, '<line x1="10" y1="10" x2="90" y2="10"/><line x1="90" y1="60" x2="90" y2="10"/><path d="M10 10V60"/><polyline points="10,60 90,60"/>', '80 × 50 × 70 mm');
  await t('verborgen', mm, '<g style="display:none"><rect width="150" height="150"/></g><rect width="50" height="50"/>', '50 × 50 × 70 mm');
  const was = await variant();
  for (const [n, i, m] of [['leeg', '', /geen lijnen/], ['tekst', '<text>hallo</text>', /enkel tekst/]]) { await svg(n + '.svg', S(mm, i)); assert.match(await fout(), m); assert.equal(await variant(), was); }
  await svg('kapot.svg', 'geen svg'); assert.match(await fout(), /geen geldig/);
  // bewaren en laden van instellingen
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Bewaar…")')]); const pad = uit + '/profiel.malmaker.json'; await dl.saveAs(pad);
  await klik('Kubus'); await page.setInputFiles('input[accept=".json"]', pad); await klaar(); assert.equal(await variant(), was);
}
if (deel === 'voet') { // afgeronde onderkant met een voetring, doormidden gesneden met naden door de voet
  const ax = { planes: [{ pos: 0, count: 0 }], voet: true };
  const data = { malmaker: 1, basis: { id: 'profiel', bron: 'vrij', punten: [{ t: 0, s: 0.72 }, { t: 0.21, s: 1 }, { t: 1, s: 0.46 }], maten: { b: 80, a: 0, h: 140 }, rand: {} }, voet: { on: true, h: 2, b: 3.5, rand: 2.5, hoek: 35 }, assen: [ax, ax, { planes: [{ pos: 29.4, count: 0 }] }] };
  await page.setInputFiles('input[accept=".json"]', { name: 'v.malmaker.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) }); await klaar();
  assert.equal(await variant(), '80 × 80 × 142 mm');
  await klik('Randen afronden'); await page.evaluate(() => { const v = window.__viewer; v.camera.position.set(60, -250, -120); v.controls?.update(); }); await page.waitForTimeout(300);
  await in3d([0, 0, 0]); assert.deepEqual(await groepen(), ['5:1 rand']); await klik('Klaar');
  assert.equal(await page.locator('.voet .warn').count(), 0); assert.equal(await variant(), '80 × 80 × 142 mm'); await foto('voet');
  await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr', { timeout: 240000 }); await klaar();
  const t = await page.$$eval('tbody tr', (r) => r.map((q) => q.querySelector('.cast')?.title || '')); console.log('voet', t.length, 'unieke delen;', t.filter((q) => !/^gietbaar/.test(q)), await fout()); await foto('voet-maldelen');
}
console.log('fouten:', logs.length ? logs.join('\n') : 'geen');
await browser.close();
