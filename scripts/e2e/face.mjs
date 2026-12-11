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
if (!process.env.NOFACE) await page.click('text=Vlak aanklikken');
for (const [x, y] of [[930, 330], [930, 480], [800, 600], [1050, 600]]) {
  await page.mouse.click(x, y); await page.waitForTimeout(700);
  console.log(x, y, '→', await page.textContent('.pickmsg'));
}
await page.screenshot({ path: '/tmp/face.png' });
await page.click('text=Klaar');
console.log(await page.$$eval('.axis', els => els.map(e => [...e.querySelectorAll('.plane input')].map(i => i.value).join(' '))));
await page.click('text=gesloten + gietgat');
await page.click('button.primary');
await page.waitForSelector('table', { timeout: 240000 }); await page.waitForTimeout(800);
await page.fill('input[type=range]', '15'); await page.dispatchEvent('input[type=range]', 'input'); await page.waitForTimeout(500);
await page.click('.toolbar label >> nth=0'); await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/face-mal.png' });
console.log(logs.join('\n'));
await browser.close();
