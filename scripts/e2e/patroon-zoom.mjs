import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', e => console.log('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file] >> nth=0', process.argv[2]);
await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForTimeout(800);
await page.setInputFiles('input[accept=".json"]', process.argv[3]); await page.waitForTimeout(2500);
await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('table', { timeout: 240000 });
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 });
await page.click('.steps button >> nth=2'); await page.waitForTimeout(800);
await page.setInputFiles('input[accept="image/png,image/jpeg"]', process.argv[4]); await page.waitForTimeout(800);
const rows = await page.$$('table.mlist tbody tr');
for (const r of rows) { const t = await r.innerText(); if (/onder-vloer\t|boven-wand|onder-hoek/.test(t) && !/4M/.test(t)) { const cb = await r.$('input[type=checkbox]'); if (cb) await cb.check(); } }
await page.click('.topact button.primary'); await page.waitForSelector('table.mlist.computed', { timeout: 240000 });
await page.waitForTimeout(1000);
console.log(await page.$eval('table.mlist', t => t.innerText));
for (const n of ['gipsdeel','master (print)','kaderhelften']) await page.click(`.toolbar label:has-text("${n}") input`);
await page.mouse.move(1000, 560); for (let i=0;i<6;i++){ await page.mouse.wheel(0,-300); await page.waitForTimeout(100);} await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/md/patroon-zoom.png' });



await browser.close();
