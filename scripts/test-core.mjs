import fs from 'node:fs';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const file = process.argv[2];
const counts = JSON.parse(process.argv[3] || '[0,0,0]');
const closed = process.argv[4] === 'closed';
const shape = (await R.importSTEP(new Blob([fs.readFileSync(file)]))).solids[0];
let t = Date.now();
const an = G.analyzeShape(shape);
console.log('zones', JSON.stringify(an.axes.map(a => a.zones)), Date.now() - t, 'ms');
const sug = G.suggestPlanes(shape, an);
sug.forEach((s, a) => console.log('xyz'[a], s.map(x => x.label + (x.valid ? '' : ' [ongeldig]')).join(' ; ')));
const cfg = [0, 1, 2].map(a => {
  const s = sug[a].find(x => x.valid);
  if (!s) return { zone: null, planes: [], raster: 50, extra: [] };
  return { zone: s.kind === 'zone' ? s.zone : null, planes: [{ pos: s.cut, count: counts[a] }], raster: 50, align: a === 2 ? 'begin' : 'midden', offset: 0, extra: [] };
});
t = Date.now();
const variant = G.makeVariant(shape, cfg.flatMap((c, a) => c.planes.filter(p => p.count).map(p => ({ axis: a, cut: p.pos, count: p.count, raster: c.raster }))));
console.log('variant bb', JSON.stringify(G.bounds(variant)), 'vol', R.measureVolume(variant).toFixed(0), Date.now() - t, 'ms');
const EX = process.env.EXTRA ? JSON.parse(process.env.EXTRA) : [[], [], []];
const seams = cfg.map((c, a) => G.seamsForAxis({ ...c, extra: EX[a] }));
console.log('naden', JSON.stringify(seams));
t = Date.now();
const mold = G.buildMold(variant, { wall: 35, floor: 30, closed, lid: 25, rim: 10, lidLayer: false, pourD: 30, clearance: 0.3, seams, keys: true, keyD: 8, keyH: 4, keyDraft: 5, keyMinDist: 10, tongue: true, tgWidth: 20, tgHeight: 5, tgDraft: 45, pourMax: !!process.env.PMAX, dovetail: false, chamfer: Number(process.env.CH ?? 10), pourMode: process.env.PM || "strook", ...(process.env.POUR ? { pourAt: JSON.parse(process.env.POUR) } : {}) });
console.log('mal', mold.pieces.length, 'stukken in', mold.ms, 'ms');
for (const p of G.partsList(mold.pieces)) console.log(' ', p.uid.padEnd(22), 'x' + p.count, p.dims.join('×'), Math.round(p.volume), p.keys ? JSON.stringify(p.keys) : '', p.shape ? '' : '');
mold.lockLog.slice(0, 8).forEach(l => console.log('  lock:', l));
if (process.env.CHECK) {
  let clash = 0;
  const mal = mold.pieces.filter(p => p.type === 'mal');
  for (let a = 0; a < mal.length; a++) for (let b = a + 1; b < mal.length; b++) {
    try { const v = R.measureVolume(mal[a].shape.clone().intersect(mal[b].shape.clone())); if (v > 1) { clash++; const bb = G.bounds(mal[a].shape.clone().intersect(mal[b].shape.clone())); console.log('  CLASH', mal[a].name, mal[a].i, mal[a].j, mal[a].layer, mal[b].name, mal[b].i, mal[b].j, mal[b].layer, v.toFixed(1), JSON.stringify(bb).replace(/\.\d+/g, '')); } } catch {}
  }
  for (const p of mal.filter(p => p.layerName === 'deksel')) { const b = G.bounds(p.shape); console.log('  ', p.name, b.min.map(Math.round), b.max.map(Math.round), Math.round(R.measureVolume(p.shape))); }
  console.log('  pour', JSON.stringify(mold.pour), JSON.stringify(mold.pourInfo), 'clash', clash);
  const st = mold.pieces.find(p => p.name === 'gietstop');
  if (st) { console.log('  stop', JSON.stringify(G.bounds(st.shape))); for (const p of mal) { const v = R.measureVolume(st.shape.clone().intersect(p.shape.clone())); if (v > 0.01) console.log('  STOP CLASH', p.name, v.toFixed(2)); } }
  const gs = mal.filter(p => p.name === 'deksel-gietstrook'); console.log('  gietstrook solids', gs.length);
}
