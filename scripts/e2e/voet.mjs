// Voet in de app: aanzetten, herhalen met 2 vlakken, genereren, herladen; en herkennen in cube-v3.
// node scripts/e2e/voet.mjs [map met cube-v3.step + cube-v3.malmaker.json]   (vite preview op 4173)
import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const idle = (p) => p.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 });
async function open() {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.goto('http://localhost:4173/'); await idle(page); return page;
}
const voet = (p) => p.$$eval('.voet input', (i) => i.map((x) => x.value).join('/'));
const dims = (p) => p.$eval('section p.muted:has-text("Variant"), section p.muted', (e) => e.textContent);
const fout = (p) => p.$$eval('.error, .err', (e) => e.map((x) => x.textContent).join());
const gen = async (p, naam) => {
  await p.click('.steps button >> nth=1'); await p.click('.topact button.primary'); await p.waitForSelector('table', { timeout: 240000 }); await idle(p);
  const casts = await p.$$eval('tbody tr', (t) => t.map((q) => q.innerText.replace(/\s+/g, ' ') + ' | ' + (q.querySelector('.cast')?.title || '')));
  console.log(naam, casts.length, 'uniek\n  ' + casts.join('\n  ')); await p.waitForTimeout(500);
};
// de app plaatst zelf geen snijvlakken: per as het eerste voorstel op een rechte wand kiezen
const stelVlakken = async (p, assen = [0, 1, 2]) => { for (const a of assen) { const o = p.locator(`.axis[data-a="${a}"] select option:has-text("recht")`); if (await o.count()) { await p.selectOption(`.axis[data-a="${a}"] select`, await o.first().getAttribute('value')); await p.waitForTimeout(400); } } };
// de app legt zelf geen naden door de voet: kiezen bij X en Y
const kiesNaden = async (p) => { for (const a of [0, 1]) { await p.selectOption(`.axis[data-a="${a}"] select`, 'voet'); await p.waitForTimeout(800); } if (await p.locator('.voetnaad').count() !== 2) throw new Error('naden door de voet niet gekozen'); };
async function kubus() {
  const p = await open();
  await p.click('button:has-text("Kubus")'); await p.waitForSelector('.voet'); await idle(p);
  await p.click('.voet button:has-text("Ring")'); await p.waitForTimeout(1500);
  await stelVlakken(p);
  const x = p.locator('.axis[data-a="0"]');
  await x.locator('.plane input').fill('-25'); await x.locator('.plane input').press('Tab'); await p.waitForTimeout(800);
  await x.locator('select').selectOption({ index: 1 }); await p.waitForTimeout(800);
  console.log('vlakken X', await x.locator('.plane input').evaluateAll((i) => i.map((q) => q.value)));
  await x.locator('.gap button').last().click(); await p.waitForTimeout(2000);
  console.log('kubus', await voet(p), await dims(p), 'fout:', await fout(p));
  await p.screenshot({ path: '/tmp/voet1.png' });
  await p.reload(); await idle(p); await p.waitForSelector('.voet'); await p.waitForTimeout(1500);
  console.log('na herladen', await voet(p), await dims(p));
  await p.locator('.voet input').nth(2).fill('90'); await p.locator('.voet input').nth(2).press('Tab'); await p.waitForTimeout(1500);
  await p.screenshot({ path: '/tmp/voet-fout.png' });
  await p.locator('.voet input').nth(2).fill('2'); await p.locator('.voet input').nth(2).press('Tab'); await p.waitForTimeout(1500);
  if (await p.locator('.voetnaad').count()) throw new Error('naden door de voet staan er vanzelf');
  await gen(p, 'kubus zonder naden door de voet');
  await p.click('.steps button >> nth=0'); await p.waitForTimeout(600); await kiesNaden(p);
  await p.screenshot({ path: '/tmp/voet-naden.png' });
  await gen(p, 'kubus +1');
  await p.screenshot({ path: '/tmp/voet2.png' });
}
async function v3(map) {
  const p = await open();
  await p.setInputFiles('input[type=file] >> nth=0', `${map}/cube-v3.step`); await p.waitForSelector('.axis'); await idle(p);
  const aanwezig = await p.$('.voet'); if (aanwezig) console.log('v3 herkend', await voet(p), await dims(p));
  await p.setInputFiles('input[accept=".json"]', `${map}/cube-v3.malmaker.json`); await p.waitForTimeout(2500);
  await gen(p, 'cube-v3');
}
async function rond(naam) {
  const p = await open();
  if (naam === 'Stadion') await p.setInputFiles('input[type=file] >> nth=0', 'voorbeelden/stadion-160x80x60-R5.step');
  else await p.click(`button:has-text("${naam === 'Conisch' ? 'Cilinder' : naam}")`);
  if (naam === 'Conisch') { await p.locator('.basis input').nth(1).fill('130'); await p.keyboard.press('Enter'); await p.waitForTimeout(800); }
  await p.waitForSelector('.voet'); await idle(p);
  await p.click('.voet button:has-text("Ring")'); await p.waitForTimeout(2000);
  await stelVlakken(p); await kiesNaden(p); await gen(p, naam + ' met voet');
  await p.screenshot({ path: `/tmp/voet-${naam}.png` });
}
await Promise.all([...(process.env.ENKEL && process.env.ENKEL !== 'rond' ? [] : ['Cilinder', 'Conisch', 'Stadion'].map(rond)), process.env.ENKEL ? null : kubus(), process.argv[2] && process.env.ENKEL !== 'rond' ? v3(process.argv[2]) : null]);
await browser.close();
