import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', e => console.log('PAGEERR ' + e.message));
await page.goto('http://localhost:4173/?debug');
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 });
await page.setInputFiles('input[type=file] >> nth=0', process.argv[2]);
await page.waitForSelector('.axis', { timeout: 60000 }); await page.waitForTimeout(800);
await page.setInputFiles('input[accept=".json"]', process.argv[3]); await page.waitForTimeout(2500);
await page.click('.steps button >> nth=1'); await page.click('.topact button.primary'); await page.waitForSelector('table', { timeout: 240000 });
await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240000 });
await page.click('.steps button >> nth=2'); await page.waitForTimeout(800);
await page.setInputFiles('input[accept="image/png,image/jpeg"]', process.argv[4]); await page.waitForTimeout(800);
await page.setInputFiles('input[accept="image/png,image/jpeg"]', process.argv[4]); await page.waitForTimeout(800);
await page.click('button:has-text("Wand aanduiden")');
// schermpositie van het midden van een driehoek in het holtevlak (normaal ≈ -pull) van een stuk met uid
async function clickWall(uid) {
  const pt = await page.evaluate(([uid]) => {
    const v = window.__viewer; const r = v.renderer.domElement.getBoundingClientRect();
    const meshes = v.pieces.map((g) => g.userData.mesh);
    for (const g of v.pieces) {
      const p = g.userData.mesh.userData.piece; if (p.uid !== uid) continue;
      const m = p.mesh, n = [0, 0, 0]; n[p.pull.a] = -p.pull.s;
      g.updateMatrixWorld();
      const area = (fg) => { let A = 0; const V = m.vertices, T = m.triangles; for (let t = fg.start; t < fg.start + fg.count; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; const u = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]], w = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]]; A += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; } return A; };
      for (const fg of [...m.faceGroups].sort((x, y) => area(y) - area(x))) {
        const i0 = m.triangles[fg.start] * 3;
        let flat = true;
        for (let t = fg.start; t < fg.start + fg.count; t++) { const q = m.triangles[t] * 3; if (m.normals[q] * n[0] + m.normals[q + 1] * n[1] + m.normals[q + 2] * n[2] < 0.999) { flat = false; break; } }
        if (!flat || fg.count < 6) continue;
        for (let t = fg.start; t < fg.start + fg.count; t += 3) for (let bi = 1; bi < 8; bi++) for (let bj = 1; bj < 8 - bi; bj++) {
          const wts = [bi / 8, bj / 8, 1 - bi / 8 - bj / 8];
          const c = [0, 0, 0];
          for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) c[d] += m.vertices[m.triangles[t + k] * 3 + d] * wts[k];
          const w = g.userData.mesh.position.clone().set(c[0], c[1], c[2]).applyMatrix4(g.matrixWorld);
          const s = w.clone().project(v.camera);
          v.raycaster.setFromCamera({ x: s.x, y: s.y }, v.camera);
          const h = v.raycaster.intersectObjects(meshes, false)[0];
          if (h && h.object === g.userData.mesh && h.faceIndex * 3 >= fg.start && h.faceIndex * 3 < fg.start + fg.count)
            return [r.left + (s.x + 1) / 2 * r.width, r.top + (1 - s.y) / 2 * r.height];
        }
      }
    }
    return null;
  }, [uid]);
  if (!pt) { console.log('geen zichtbaar holtevlak', uid); return; }
  await page.mouse.click(pt[0], pt[1]); await page.waitForTimeout(600);
  console.log(uid, '| msg:', await page.$eval('.card p.warn', e => e.textContent).catch(() => ''), '| rijen:', await page.$$eval('table.walls tbody tr', r => r.length).catch(() => 0));
}
await clickWall('onder-vloer');
await clickWall('boven-wand');
await clickWall('onder-hoek');
console.log(await page.$eval('table.walls', t => t.innerText).catch(() => 'geen tabel'));
console.log('msg', await page.$eval('.card p.warn', e => e.textContent).catch(() => ''));
await page.screenshot({ path: '/tmp/md/wand.png' });
await page.click('button:has-text("Klaar")');
await page.click('.topact button.primary'); await page.waitForSelector('table.mlist.computed', { timeout: 240000 }); await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/md/wand2.png' });
await page.evaluate(() => { const v = window.__viewer; const it = v.motherItems.filter((g) => g.userData.uid === 'boven-wand'); const x = it[0].position.x; const ys = it.map((g) => g.position.y); v.fit({ min: [x - 70, Math.min(...ys) - 40, 0], max: [x + 70, Math.max(...ys) + 20, 60] }, 0.9); });
await page.waitForTimeout(800); await page.screenshot({ path: '/tmp/md/wand3.png' });
const dl = page.waitForEvent('download', { timeout: 240000 });
await page.click('button:has-text("Exporteer")');
await (await dl).saveAs('/tmp/md/out3.zip');
await browser.close();
