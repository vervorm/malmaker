const pw = await import('/opt/node-tools/node_modules/playwright/index.js'); const chromium = pw.chromium || pw.default.chromium;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const page = await browser.newPage();
page.on('console', m => console.log(m.type(), m.text().slice(0, 300))); page.on('pageerror', e => console.log('PAGEERR', e.message.slice(0, 300)));
await page.goto('file:///tmp/malmaker.html');
await page.waitForTimeout(20000);
console.log(await page.evaluate(() => document.querySelector('aside')?.innerText.slice(0, 400)));
await browser.close();
