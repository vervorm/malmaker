import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file] >> nth=0', process.argv[2]);
await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForTimeout(800);
await page.click('.steps button >> nth=1'); await page.waitForTimeout(300);
await page.click('text=Gesloten + gietgat'); await page.waitForTimeout(300);
await page.click('text=Zelf kiezen'); await page.waitForTimeout(800);
for (const [x, y] of [[930, 420], [900, 470], [960, 440]]) {
  await page.mouse.move(x, y); await page.waitForTimeout(300);
  console.log('hover', x, y, await page.$eval('.pickmsg', e => e.textContent).catch(() => '-'));
}
await page.screenshot({ path: '/tmp/pourpick.png' });
await page.mouse.click(900, 470); await page.waitForTimeout(500);
console.log(await page.$$eval('.card p', ps => ps.map(p => p.textContent)));
console.log(logs.join('\n'));
await browser.close();
