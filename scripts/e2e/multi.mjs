const pw = await import('/opt/node-tools/node_modules/playwright/index.js'); const chromium = pw.chromium || pw.default.chromium;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file]', '/tmp/MALMAKER.step');
await page.waitForSelector('.axis', { timeout: 60000 });
await page.waitForTimeout(800);
async function findSnap(skip) {
  for (let x = 650; x < 1400; x += 10) for (let y = 180; y < 850; y += 10) {
    await page.mouse.move(x, y);
    const t = await page.evaluate(() => document.querySelector('.pickmsg b')?.textContent);
    if (t && !skip.includes(t)) return [x, y, t];
  }
}
// 3-punten: twee vlakken na elkaar
await page.click('text=Snijvlakken tekenen met 3 punten');
await page.waitForTimeout(500);
const used = [];
for (let n = 0; n < 6; n++) { const s = await findSnap(used); if (!s) break; used.push(s[2]); await page.mouse.click(s[0], s[1]); await page.waitForTimeout(600); console.log('klik', s[2], '|', await page.evaluate(() => document.querySelector('.pickmsg')?.textContent.slice(0, 120))); }
await page.click('text=Klaar');
await page.waitForTimeout(800);
console.log(await page.evaluate(() => [...document.querySelectorAll('.axis')].map(a => a.querySelector('b').textContent + ': ' + [...a.querySelectorAll('.plane input')].map(i => i.value).join(', ')).join(' | ')));
// stap + op het eerste vlak van X
await page.click('.axis >> nth=0 >> .plane >> nth=0 >> .stepper button >> nth=1');
await page.waitForTimeout(1500);
console.log(await page.evaluate(() => [...document.querySelectorAll('.muted')].map(e => e.textContent).join(' | ')));
await page.screenshot({ path: '/tmp/multi.png' });
console.log(logs.join('\n'));
await browser.close();
