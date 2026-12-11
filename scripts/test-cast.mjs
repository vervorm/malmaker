// gietbaarheid per uniek deel + moedermal: node scripts/test-cast.mjs <step> '[nx,ny,nz]' [closed]
import { initNode } from './node-oc.mjs';
import fs from 'node:fs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const Mo = await import('../src/lib/mother.js');
const [file, counts = '[0,0,0]', cl] = process.argv.slice(2);
const shape = G.solidsOf(await R.importSTEP(new Blob([fs.readFileSync(file)])))[0];
const an = G.analyzeShape(shape), sug = G.suggestPlanes(shape, an), c = JSON.parse(counts);
const cfg = [0, 1, 2].map(a => { let best = -1, w = 20; sug[a].forEach((s, i) => { if (s.kind === 'zone' && s.zone[1] - s.zone[0] >= w) { w = s.zone[1] - s.zone[0]; best = i; } }); const s = sug[a][best];
  return s ? { zone: s.zone, planes: [{ pos: s.cut, count: c[a] }], raster: 50, align: a === 2 ? 'begin' : 'midden', offset: 0, extra: [] } : { zone: null, planes: [], raster: 50, extra: [] }; });
const variant = G.makeVariant(shape, cfg.flatMap((q, a) => q.planes.filter(p => p.count).map(p => ({ axis: a, cut: p.pos, count: p.count, raster: 50 }))));
const mold = G.buildMold(variant, { wall: 35, floor: 30, closed: cl === 'closed', lid: 25, rim: 10, pourD: 30, seams: cfg.map(q => G.seamsForAxis(q)), keys: false, tongue: true, tgWidth: 20, tgHeight: 5, tgDraft: 45, tgDist: 12, chamfer: 10, clearance: 0.3 });
let t = Date.now();
for (const p of G.partsList(mold.pieces).filter(p => p.type === 'mal')) {
  const mesh = p.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 });
  const r = Mo.castAnalysis(mesh);
  console.log(p.uid.padEnd(20), r.best.label, Mo.grade(r.best).text.padEnd(40), r.dirs.map(d => d.label + ':' + (d.vol / 1000).toFixed(1)).join(' '));
}
console.log('analyse', Date.now() - t, 'ms');
const p0 = G.partsList(mold.pieces).find(p => p.type === 'mal');
const r0 = Mo.castAnalysis(p0.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 }));
t = Date.now();
const mm = Mo.motherMold(p0.shape, r0.best, { pieceVolume: p0.volume });
console.log('moedermal', p0.uid, mm.size.map(Math.round), mm.silMl, 'ml', Date.now() - t, 'ms', JSON.stringify(G.bounds(mm.masterOnPlate)));
