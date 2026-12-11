import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
let pw; try { pw = require('playwright'); } catch { pw = await import(process.env.PW); }
const { chromium } = pw;
const [file, counts, closed, out] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const logs = []; page.on('console', m => logs.push(m.type() + ': ' + m.text())); page.on('pageerror', e => logs.push('PAGEERR ' + e.message));
await page.goto('file:///tmp/malmaker.html');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file]', file);
await page.waitForSelector('.axis', { timeout: 60000 });
if (process.env.XSEL) { const sel = await page.$$('.axhead select'); await sel[0].selectOption(process.env.XSEL); await page.waitForTimeout(500); }
const c = JSON.parse(counts || '[0,0,0]');
const axes = await page.$$('.axis');
for (let a = 0; a < 3; a++) for (let k = 0; k < c[a]; k++) { const b = await axes[a].$$('.stepper button'); if (b[1]) await b[1].click(); }
await page.waitForTimeout(1500);
await page.screenshot({ path: out + '-vorm.png' });
if (closed === 'closed') await page.click('text=gesloten + gietgat');
await page.click('button.primary');
await page.waitForSelector('table', { timeout: 240000 });
await page.waitForTimeout(800);
await page.screenshot({ path: out + '-mal.png' });
await page.fill('input[type=range]', '25'); await page.dispatchEvent('input[type=range]', 'input');
await page.waitForTimeout(800);
await page.screenshot({ path: out + '-uiteen.png' });
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('text=Exporteer STL')]);
await dl.saveAs(out + '.zip');
console.log(logs.filter(l => !l.includes('Statistics')).slice(-15).join('\n'));
await browser.close();
