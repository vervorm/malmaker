const pw = await import('/opt/node-tools/node_modules/playwright/index.js'); const chromium = pw.chromium || pw.default.chromium;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('pageerror', e => logs.push('PAGEERR ' + e.message)); page.on('console', m => { if (m.type()==='error') logs.push(m.text()); });
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file]', '/tmp/MALMAKER.step');
await page.waitForSelector('.axis', { timeout: 60000 });
await page.waitForTimeout(800);
const state = () => page.evaluate(() => [...document.querySelectorAll('.axis')].map(a => a.querySelector('b').textContent + ': ' + [...a.querySelectorAll('.plane')].map(p => p.querySelector('input').value + p.querySelector('.stepper b').textContent).join(', ')).join(' | ') + ' || ' + document.querySelector('aside .muted')?.textContent + ' || ' + (document.querySelector('.err')?.textContent || ''));
console.log('start', await state());
await page.click('.axis >> nth=1 >> .plane >> nth=0 >> .stepper button >> nth=1');
await page.waitForTimeout(1500);
console.log('y+1', await state());
await page.click('.axis >> nth=1 >> .ptbtn');
await page.waitForTimeout(500);
let found;
for (let x = 650; x < 1400 && !found; x += 10) for (let y = 180; y < 850 && !found; y += 10) { await page.mouse.move(x, y); const t = await page.evaluate(() => document.querySelector('.pickmsg b')?.textContent); if (t) found = [x, y, t]; }
console.log('snap', found);
if (found) { await page.mouse.click(found[0], found[1]); await page.waitForTimeout(1200); }
console.log('na punt', await state());
console.log(await page.evaluate(() => [...document.querySelectorAll('aside p')].map(p => p.textContent).filter(t => t.includes('nijvlak')).join(' / ')));
console.log(logs.join('\n'));
await browser.close();
