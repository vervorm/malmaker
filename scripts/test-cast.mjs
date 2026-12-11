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
let t0 = Date.now();
const mold = G.buildMold(variant, { wall: 35, floor: 30, closed: cl === 'closed', lid: 25, rim: 10, pourD: 30, seams: cfg.map(q => G.seamsForAxis(q)), keys: false, tongue: true, tgWidth: 20, tgHeight: 5, tgDraft: 45, tgDist: 12, chamfer: 10, clearance: 0.3 });
console.log('mal', mold.pieces.length, 'stukken', Date.now() - t0, 'ms'); mold.lockLog.slice(0, 12).forEach(l => console.log('  log:', l));
let t = Date.now();
for (const p of G.partsList(mold.pieces).filter(p => p.type === 'mal')) {
  const mesh = p.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 });
  const r = Mo.castAnalysis(mesh);
  const d = r.dirs.find(d => d.a === p.pull.a && d.s === p.pull.s);
  console.log(p.uid.padEnd(20), 'los', d.label, 'onders.', (d.vol / 1000).toFixed(2), 'cm³  max', d.maxDepth.toFixed(1), 'mm  keys', JSON.stringify(p.keys));
}
console.log('analyse', Date.now() - t, 'ms');
const p0 = G.partsList(mold.pieces).find(p => p.type === 'mal');
const r0 = Mo.castAnalysis(p0.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 }));
t = Date.now();
const mm = Mo.motherMold(p0.shape, r0.best, { pieceVolume: p0.volume });
console.log('moedermal', p0.uid, mm.size.map(Math.round), mm.silMl, 'ml', Date.now() - t, 'ms', JSON.stringify(G.bounds(mm.masterOnPlate)));
