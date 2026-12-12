import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.goto('http://localhost:4173/?debug');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file] >> nth=0', process.argv[2]);
await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForTimeout(800);
await page.setInputFiles('input[accept=".json"]', process.argv[3]); await page.waitForTimeout(2500);
await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('table', { timeout: 240000 });
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 });
await page.click('.steps button >> nth=2'); await page.waitForTimeout(800);
console.log(await page.evaluate(() => {
  const v = window.__viewer; const out = [];
  for (const g of v.pieces) { const p = g.userData.mesh.userData.piece; if (p.uid !== 'boven-wand') continue;
    const m = p.mesh, n = [0,0,0]; n[p.pull.a] = -p.pull.s;
    const gs = m.faceGroups.map((fg) => { const q = m.triangles[fg.start]*3; return [fg.count, [m.normals[q], m.normals[q+1], m.normals[q+2]].map(x=>x.toFixed(2)).join(',')]; });
    out.push(JSON.stringify(p.pull) + ' n=' + n + ' ' + JSON.stringify(gs.filter(x => x[0] <= 12)));
    break; }
  return out.join('\n');
}));
await browser.close();
