// Printmal voor een cilinder met voet, recht en conisch: node scripts/e2e/printmal-voet.mjs (vite preview op 4173)
import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
async function run(naam, boven, voet, naden = true) {
  const p = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
  const idle = () => p.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 100000 });
  p.on('pageerror', (e) => console.log(naam, 'PAGEERR', e.message));
  await p.goto('http://localhost:4173/'); await idle();
  await p.click('button:has-text("Cilinder")'); await p.waitForSelector('.voet'); await idle();
  if (boven) { await p.locator('.basis input').nth(1).fill(boven); await p.keyboard.press('Enter'); await p.waitForTimeout(800); await idle(); }
  if (voet) { await p.click('.voet button:has-text("Ring")'); await p.waitForTimeout(1500); await idle(); }
  if (voet && !naden) { await p.click('.voetnaden button:has-text("Uit")'); await p.waitForTimeout(1000); await idle(); await p.screenshot({ path: `/tmp/pv1-${naam}.png` }); }
  await p.setInputFiles('input[accept=".json"]', { name: 'z.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ malmaker: 1, assen: [{ planes: [], raster: 50, extra: '' }, { planes: [], raster: 50, extra: '' }, { planes: [], raster: 50, extra: '10; 60' }], mal: { wall: 25, floor: 25, rim: 20, tgWidth: 15, motherKind: 'print' } })) });
  await p.waitForTimeout(1500); await idle();
  await p.click('.steps button >> nth=1'); await p.click('.topact button.primary'); await p.waitForSelector('table'); await idle();
  await p.click('.steps button >> nth=2'); await p.waitForTimeout(300); await p.click('.toggle button:has-text("Printmal")');
  await p.click('.topact button.primary'); await p.waitForTimeout(300); await idle(); await p.waitForTimeout(800);
  const rows = await p.$$eval('.mlist tbody tr', (t) => t.map((q) => q.innerText.replace(/\s+/g, ' ').trim() + (q.querySelector('.zwaar') ? ' NIET LOSBAAR' : '')));
  console.log(naam, '\n  ' + rows.join('\n  '), await p.$$eval('.err, .error', (e) => e.map((x) => x.textContent).join()));
  await p.screenshot({ path: `/tmp/pv-${naam}.png` });
}
await Promise.all([run('recht', null, false), run('recht-voet', null, true), run('conisch-voet', '130', true), run('recht-voet-ringen', null, true, false), run('conisch-voet-ringen', '130', true, false)]);
await browser.close();
