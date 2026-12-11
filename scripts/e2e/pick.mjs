const pw = await import('/opt/node-tools/node_modules/playwright/index.js'); const chromium = pw.chromium || pw.default.chromium;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file]', '/tmp/MALMAKER.step');
await page.waitForSelector('.axis', { timeout: 60000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: '/tmp/mm-zones.png' });
// punt-knop X
await page.click('.axis >> nth=0 >> .ptbtn');
await page.waitForTimeout(800);
// beweeg muis over canvas zoek een snap
let found = null;
for (let x = 700; x < 1400 && !found; x += 12) for (let y = 200; y < 800 && !found; y += 12) {
  await page.mouse.move(x, y);
  const t = await page.evaluate(() => document.querySelector('.pickmsg b')?.textContent);
  if (t) found = [x, y, t];
}
console.log('snap', found);
await page.screenshot({ path: '/tmp/mm-pick.png' });
if (found) { await page.mouse.click(found[0], found[1]); await page.waitForTimeout(1200); }
console.log(await page.evaluate(() => [...document.querySelectorAll('.muted')].map(e => e.textContent).join(' | ')));
await page.screenshot({ path: '/tmp/mm-after.png' });
console.log(logs.join('\n'));
await browser.close();
