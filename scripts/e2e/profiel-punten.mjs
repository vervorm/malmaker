// Handvatten en volledig scherm van het profiel in de browser: vite preview op poort 4173, daarna node scripts/e2e/profiel-punten.mjs <uitmap>
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire('/usr/local/lib/node_modules/')('playwright');
const uit = process.argv[2] || '/tmp';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
page.setDefaultTimeout(20000);
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERR ' + e.message)); page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
const klaar = async () => { await page.waitForTimeout(200); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 60000 }); await page.waitForTimeout(300); };
const variant = () => page.$eval('p.muted:has-text("Variant")', (e) => e.textContent.trim().replace('Variant: ', ''));
const mid = async (s, i = 0) => { const b = await page.locator(s).nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const sleep = async ([x, y], dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); for (let k = 1; k <= 5; k++) await page.mouse.move(x + (dx * k) / 5, y + (dy * k) / 5); await page.mouse.up(); await page.waitForTimeout(150); };
const pad = () => page.$eval('.omtrek', (e) => e.getAttribute('d'));
const veld = (l) => page.locator(`.profielvol label:has-text("${l}") input`);
const foto = (n) => page.screenshot({ path: `${uit}/profiel-${n}.png` });
await page.goto('http://localhost:4173/?debug'); await klaar();
await page.click('button:text-is("Profiel")'); await klaar();

// in het paneel: punt kiezen verandert niets, handvat slepen wel
const v0 = await variant(), p0 = await pad();
await page.mouse.click(...await mid('.greep', 1)); assert.equal(await page.locator('.handvat').count(), 2); assert.equal(await pad(), p0);
await sleep(await mid('.handvat', 1), 20, 5); await klaar(); assert.notEqual(await pad(), p0); console.log('handvat in paneel', v0, '→', await variant());
await foto('paneel');

// volledig scherm
await page.click('button[aria-label="Volledig scherm"]'); await page.waitForTimeout(300);
const vak = await page.locator('.profielvol').boundingBox(); assert.deepEqual([vak.width, vak.height], [1400, 900]);
const v1 = await variant();
await page.mouse.click(...await mid('.greep', 2)); await sleep(await mid('.handvat', 0), 60, 20);
await page.click('button:text-is("Hoek")'); await sleep(await mid('.handvat', 1), 70, 40); await foto('volledig');
assert.equal(await variant(), v1); // 3D wacht op Klaar
await veld('Ø punt').fill('50'); await veld('Ø punt').press('Enter'); assert.equal(await veld('Ø punt').inputValue(), '50');
await veld('Hoek °').nth(1).fill('90'); await veld('Hoek °').nth(1).press('Enter'); assert.equal(await veld('Hoek °').nth(1).inputValue(), '90');
// ongedaan: knop en toets
const p1 = await pad(); await sleep(await mid('.greep', 1), 30, 0); assert.notEqual(await pad(), p1); await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
assert.equal(await veld('Ø').first().inputValue(), String(await page.$eval('.profielvol label input', (e) => e.value)));
// punt erbij op de lijn en weer weg
const n = await page.locator('.greep').count(), g0 = await mid('.greep', 0), g1 = await mid('.greep', 1);
await page.mouse.dblclick((g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2); await page.waitForTimeout(150); assert.equal(await page.locator('.greep').count(), n + 1);
await page.keyboard.press('Delete'); await page.waitForTimeout(100); assert.equal(await page.locator('.greep').count(), n);
// zoom rond de muis, schuiven, passend
const q = await mid('.greep', 1); await page.mouse.move(...q); await page.mouse.wheel(0, -200); await page.waitForTimeout(100);
const q2 = await mid('.greep', 1); assert.ok(Math.hypot(q[0] - q2[0], q[1] - q2[1]) < 2, `zoom ${q} ${q2}`);
await sleep([200, 700], 50, -30); const q3 = await mid('.greep', 1); assert.ok(Math.abs(q3[0] - q2[0] - 50) < 2 && Math.abs(q3[1] - q2[1] + 30) < 2);
await page.click('button:text-is("Passend")');
// Klaar zet de vorm; Annuleren laat alles zoals het was; Esc = Klaar
await veld('Hoogte Z').fill('160'); await veld('Hoogte Z').press('Enter'); await page.click('button:text-is("Klaar")'); await klaar();
const v2 = await variant(); console.log('na Klaar', v2, await page.$$eval('.err', (e) => e.map((x) => x.textContent))); assert.match(v2, /× 160 mm/);
await page.click('button[aria-label="Volledig scherm"]'); await veld('Hoogte Z').fill('100'); await veld('Hoogte Z').press('Enter'); await page.click('button:text-is("Annuleren")'); await klaar(); assert.equal(await variant(), v2);
await page.click('button[aria-label="Volledig scherm"]'); await veld('Hoogte Z').fill('120'); await veld('Hoogte Z').press('Enter'); await page.keyboard.press('Escape'); await klaar(); assert.match(await variant(), /× 120 mm/); assert.equal(await page.locator('.profielvol').count(), 0);
// afronding die niet meer past: het scherm blijft open met de melding, Annuleren geeft de oude vorm terug
await page.click('button:text-is("Recht maken")'); await klaar();
const laad = async (basis) => { await page.setInputFiles('input[accept*="json"]', { name: 'p.malmaker.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ malmaker: 1, basis: { id: 'profiel', bron: 'vrij', ...basis } })) }); await klaar(); };
await laad({ punten: [{ t: 0, s: 1 }, { t: 1, s: 1 }], maten: { b: 100, a: 0, h: 100 }, rand: { boven: 20 } });
const v3 = await variant(); await page.click('button[aria-label="Volledig scherm"]'); await veld('Ø').first().fill('30'); await veld('Ø').first().press('Enter'); await page.click('button:text-is("Klaar")'); await klaar();
assert.equal(await page.locator('.profielvol .err').count(), 1); console.log('melding:', await page.textContent('.profielvol .err')); await page.click('button:text-is("Annuleren")'); await klaar(); assert.equal(await variant(), v3);
// uitstaande rand: gietbaar. Zakt de rand naar buiten, dan is er echt een ondersnijding en zegt de app dat.
const pt = (s, t, i, u) => ({ s, t, in: i, uit: u }), eind = pt(0.8, 1, [0.95, 1], [0.8, 1]), voet = pt(0.7, 0, [0.7, 0], [0.7, 0.3]);
for (const [naam, goed, a, c] of [['uitstaand', true, pt(0.7, 0.8, [0.65, 0.7], [0.72, 0.84]), pt(1, 0.88, [0.95, 0.85], [1.05, 0.91])], ['zakkend', false, pt(0.7, 0.85, [0.65, 0.7], [0.72, 0.93]), pt(1, 0.85, [0.9, 0.78], [1.1, 0.92])]]) {
  await laad({ punten: [voet, a, c, eind], maten: { b: 110, a: 0, h: 120 }, rand: {} });
  await page.click('.axis[data-a="0"] button:has-text("+ Vlak")'); await page.waitForTimeout(500);
  await page.click('.steps button >> nth=2'); await page.click('.topact button.primary'); await page.waitForSelector('tbody tr'); await klaar();
  const c1 = await page.$$eval('tbody tr', (t) => t.map((q) => q.querySelector('.cast')?.title || '')); console.log(naam, c1); await foto(naam);
  assert.equal(c1.every((q) => /^gietbaar/.test(q)), goed);
  await page.click('.steps button >> nth=0'); await page.waitForSelector('.omtrek');
}
const store = () => pad(); const s1 = await store();
await page.waitForTimeout(1500); await page.reload(); await klaar(); await page.click('.steps button >> nth=0'); await page.waitForSelector('.omtrek'); assert.equal(await store(), s1);
await foto('klaar');
// SVG: volledig scherm toont de omtrek zonder punten
await page.setInputFiles('.drop input', 'voorbeelden/profiel-schaal.svg'); await klaar();
await page.click('button[aria-label="Volledig scherm"]'); await page.waitForTimeout(300); assert.equal(await page.locator('.greep').count(), 0); await foto('svg'); await page.keyboard.press('Escape');
console.log('profiel-punten ok', logs); await browser.close();
