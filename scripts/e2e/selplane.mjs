import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.evaluate(() => localStorage.clear());
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file] >> nth=0', process.argv[2]);
await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForTimeout(1000);
let hits = 0;
for (const [x, y] of [[930, 200], [700, 300], [930, 470], [1150, 300], [930, 700]]) {
  await page.mouse.click(x, y); await page.waitForTimeout(400);
  const t = await page.$eval('.selinfo', e => e.textContent).catch(() => null);
  console.log(x, y, '→', t, await page.$$eval('.plane.sel', e => e.length));
  if (t) hits++;
}
await page.screenshot({ path: '/tmp/selplane.png' });
// rij aanklikken
await page.click('.axis[data-a="2"] .plane span >> nth=0'); await page.waitForTimeout(400);
console.log('rij →', await page.$eval('.selinfo', e => e.textContent).catch(() => null));
await page.screenshot({ path: '/tmp/selplane2.png' });
console.log(logs.join('\n'));
await browser.close();
