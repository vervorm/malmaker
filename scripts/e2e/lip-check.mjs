import { initNode } from '/home/claude/malmaker/scripts/node-oc.mjs';
import fs from 'node:fs';
const R = await initNode();
const G = await import('/home/claude/malmaker/src/lib/geom.js');
const M = await import('/home/claude/malmaker/src/lib/mother.js');
const [f, cfgf, closed, lip] = process.argv.slice(2);
const shape = G.solidsOf(await R.importSTEP(new Blob([fs.readFileSync(f)])))[0];
const J = JSON.parse(fs.readFileSync(cfgf));
const seams = J.assen.map(q => G.seamsForAxis({ ...q, extra: [] }));
const m = G.buildMold(shape, { ...J.mal, tongue: true, tgDist: 12, tgWidth: 20, tgHeight: 5, tgDraft: 45, clearance: 0.3, closed: closed === 'closed', seams, lip: lip === 'lip', lipT: 6, lipW: 10 });
console.log(m.pieces.length, 'stukken', m.ms, 'ms'); console.log(m.lockLog.filter(l=>/lip|holte|vloer/.test(l)).join('\n'));
const vorm = shape;
for (const p of G.partsList(m.pieces)) {
  const bb = p.shape.boundingBox.bounds;
  let ca = ""; try { const d = M.castAnalysis(p.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 })).dirs.find(q => q.a === p.pull.a && q.s === p.pull.s); ca = "onders " + d.vol.toFixed(0); } catch (e) { ca = "ca? " + e.message; }
  console.log(p.uid, p.count, 'zmin', bb[0][2].toFixed(1), 'vol', (p.volume/1000).toFixed(1), 'keys', JSON.stringify(p.keys), ca);
}
