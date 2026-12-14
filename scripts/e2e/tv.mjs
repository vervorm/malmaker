import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
for (const n of ['Stadion 160×80', 'Beker (conisch)']) {
  await page.click(`.testvormen button:has-text("${n}")`);
  await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 60000 }); await page.waitForTimeout(800);
  console.log(n, await page.$eval('.drop span', e => e.textContent));
}
await page.screenshot({ path: '/tmp/tv.png' });
await page.click('.steps button >> nth=1'); await page.click('.topact button.primary');
await page.waitForSelector('table', { timeout: 240000 }); await page.waitForTimeout(800);
console.log(await page.$eval('section .muted', e=>e.textContent).catch(()=>''));
const rows = await page.$$eval('tbody tr', trs => trs.map(t => t.querySelector('.cast')?.title || ''));
console.log(rows.filter(r => !/^gietbaar/.test(r)).join('\n') || 'alles gietbaar');
await page.screenshot({ path: '/tmp/tv2.png' });
console.log(logs.join('\n'));
await browser.close();
