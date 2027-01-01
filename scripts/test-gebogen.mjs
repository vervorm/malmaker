// Patronen op gebogen wanden: uitsparing, losse plaat en reliëf op de printmal-kern. node scripts/test-gebogen.mjs
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const B = await import('../src/lib/basisvormen.js');
const { motherMold, printMold, printDir, DIRS } = await import('../src/lib/mother.js');
const { leesWand, wandPast, wandPlaat, kernRelief, reliefOp } = await import('../src/lib/gebogen.js');
const { TESTVORMEN } = await import('./nt/testvormen.mjs');
const BASE = { wall: 25, floor: 25, closed: false, lid: 25, rim: 0, pourD: 30, clearance: 0.25, tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45,
  tgDist: 12, tgWidth: 15, tgHeight: 5, tgDraft: 45, chamfer: 0, pourMode: 'strook', lidAxis: 'auto' };
const fouten = [];
const test = (naam, fn) => { const t = Date.now(); try { const r = fn(); console.log('ok  ', naam, r ?? '', `${Date.now() - t} ms`); } catch (e) { fouten.push(naam); console.log('FOUT', naam, '\n    ', e.message || e); } };
const deel = (vorm, seams, o = {}) => G.partsList(G.buildMold(vorm, { ...BASE, ...o, seams }).pieces).filter((p) => p.type === 'mal').sort((a, b) => b.volume - a.volume)[0];
const dirOf = (p) => DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s);
// grootste vlak van een soort dat op de vorm ligt
const pak = (p, vorm, vlak = false) => p.shape.faces.map((f, i) => [i, f]).filter(([, f]) => (f.geomType === 'PLANE') === vlak && R.measureDistanceBetween(f, vorm) < 0.05)
  .sort((a, b) => R.measureArea(b[1]) - R.measureArea(a[1]))[0][0];
const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a.reduce((q, v, i) => q + v * b[i], 0);
// gesloten (elke rand twee keer, tegengesteld) en positief volume
function dicht({ vertices: V, triangles: T }) {
  const P = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]], key = new Map(), id = [];
  for (let i = 0; i < V.length / 3; i++) { const k = P(i).map((v) => Math.round(v * 1e4)).join(); if (!key.has(k)) key.set(k, i); id.push(key.get(k)); }
  const e = new Map(); let vol = 0;
  for (let t = 0; t < T.length; t += 3) {
    const q = [T[t], T[t + 1], T[t + 2]], [a, b, c] = q.map(P); vol += dot(a, cross(b, c)) / 6;
    for (let k = 0; k < 3; k++) { const x = id[q[k]], y = id[q[(k + 1) % 3]]; if (x === y) continue; const s = x < y ? 1 : -1, kk = x < y ? x * 1e7 + y : y * 1e7 + x; e.set(kk, (e.get(kk) || 0) + s); }
  }
  assert.equal([...e.values()].filter((v) => v).length, 0, 'mesh is niet gesloten');
  assert.ok(vol > 0, 'mesh staat binnenstebuiten');
  return vol;
}
// reliëfkant (eerste helft van de mesh): oppervlak dat van de losrichting weg kijkt = haakt
function haakt({ vertices: V, triangles: T }, pull, n) {
  let A = 0;
  for (let t = 0; t < 3 * n; t += 3) {
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]].map((i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]]), q = dot(cross(sub(b, a), sub(c, a)), pull) / 2;
    if (q < -1e-5) A -= q;
  }
  return A;
}
const hm = { w: 64, h: 64, v: Float32Array.from({ length: 4096 }, (_, k) => (Math.hypot((k % 64) - 31.5, (k >> 6) - 31.5) < 16 ? 1 : 0)) }; // stip, steile flanken
const pat = { fit: false, tile: 12, depth: 1.5, uitloop: true };
const MAAT = { margin: 3, thick: 3, clearance: 0.2, undercut: 0.5 };
const kegel = B.nieuweBasis('cilinder'); kegel.maten.boven = 70; kegel.rand = { onder: 8 };
const cil = R.makeCylinder(40, 100), vrij = B.maakBasis(B.nieuweBasis('profiel')), vaas = TESTVORMEN.find((t) => t.id === 'vaas').make();
const gevallen = [
  ['cilinder in helften', cil, [[0], [], []], { W: Math.PI * 40, H: 100, n: 1 }],
  ['cilinder in vier', cil, [[0], [0], []], { W: Math.PI * 20, H: 100, n: 1 }],
  ['kegel in vier, afronding niet mee', B.maakBasis(kegel), [[0], [0], []], { n: 1 }],
  ['vrije vaas in helften', vrij, [[0], [], [0]], { n: 3, H: 140 }, { floorOne: true }],
  ['testvaas in helften', vaas, [[0], [], []], { n: 3 }],
  ['stadion in vier', TESTVORMEN.find((t) => t.id === 'stadion').make(), [[-40, 0, 40], [0], []], {}],
];
const [PART, OF] = [Number(process.argv[2] || 0), Number(process.argv[3] || 1)];   // sneller: in delen tegelijk, bv. 0 3, 1 3, 2 3
for (const [naam, vorm, seams, eis, o] of gevallen.filter((_, i) => i % OF === PART)) {
  const p = deel(vorm, seams, o), dir = dirOf(p), w = leesWand(p.shape, pak(p, vorm), dir, vorm);
  test(`${naam}: wand`, () => {
    assert.ok(w.ok, w.msg);
    if (eis.W) assert.ok(Math.abs(w.wand.W - eis.W) < 0.1, `W ${w.wand.W}`);
    if (eis.H) assert.ok(w.wand.H > eis.H - 0.1, `H ${w.wand.H}`);
    if (eis.n) assert.equal(w.ids.length, eis.n);
    assert.equal(wandPast(w.wand, 3, 3.2), '');
    return `${w.wand.W.toFixed(1)} × ${w.wand.H.toFixed(1)}, ${w.ids.length} vlak(ken)`;
  });
  if (!w.ok) continue;
  const o2 = { ...MAAT, up: w.up, pull: w.pull };
  test(`${naam}: uitsparing in de siliconen mal, plaat past erin`, () => {
    const mm = motherMold(p.master || p.shape, dir, { pattern: { desc: w, ...MAAT }, preview: true, pieceVolume: p.volume });
    const leeg = motherMold(p.master || p.shape, dir, { pieceVolume: p.volume });
    const d = R.measureVolume(mm.masterOnPlate) - R.measureVolume(leeg.masterOnPlate), A = (w.wand.W - 6) * (w.wand.H - 6);
    assert.equal(mm.masterOnPlate.solids.length, 1); assert.equal(mm.silicone.solids.length, 1);
    assert.ok(d > 0.6 * 3 * A * (w.wand.smal / w.wand.W) && d < 1.3 * 3 * A, `verhoging ${d.toFixed(0)} mm³, vlak ${A.toFixed(0)} mm²`);
    const glad = dicht(wandPlaat(w.wand, null, null, o2));
    assert.ok(glad < d && glad > 0.9 * d, `plaat ${glad.toFixed(0)}, uitsparing ${d.toFixed(0)}`);
    return `verhoging ${d.toFixed(0)}, plaat ${glad.toFixed(0)} mm³`;
  });
  test(`${naam}: reliëf`, () => {
    const a = wandPlaat(w.wand, hm, pat, o2), b = wandPlaat(w.wand, hm, { ...pat, uitloop: false }, o2), g = dicht(wandPlaat(w.wand, null, null, o2));
    const va = dicht(a) - g, vb = dicht(b) - g;
    const voor = (m) => haakt(m, w.pull, Math.floor(m.triangles.length / 3 * 0.8));
    assert.ok(va > 0 && vb > va, `uitlopend ${va}, even diep ${vb}`);
    assert.ok(voor(a) < 1, `uitlopend haakt: ${voor(a).toFixed(2)} mm²`);
    assert.ok(voor(b) > 5, 'even diep hoort aan de naad te haken');
    return `uitlopend ${va.toFixed(0)}, even diep ${vb.toFixed(0)} mm³, haakt ${voor(a).toFixed(2)} / ${voor(b).toFixed(0)} mm², ${a.triangles.length / 3} driehoeken`;
  });
  test(`${naam}: printmal`, () => {
    const mm = printMold(p.shape, p.plain, p.pull), pull = [0, 0, 0]; pull[mm.dir.a] = mm.dir.s;
    if (!mm.dir.ok || mm.zijkern) return 'niet via de bodem';
    const k = kernRelief(w.wand, hm, pat, pull); dicht(k);
    assert.ok(haakt(k, pull, Math.floor(k.triangles.length / 3 * 0.8)) < 1);
    // op zijn plaats: wandpunten liggen op de kern van de bodem
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.3], [0.9, 0.8]]) { const q = w.wand.op(w.wand.W * x, w.wand.H * y).p; assert.ok(R.measureDistanceBetween(R.makeVertex(mm.place(q)), mm.bottom) < 0.05, 'patroon ligt naast de kern'); }
    return 'op de kern';
  });
}
test('herhalend patroon sluit aan over de naad', () => {
  const p = deel(cil, [[0], [0], []]), w = leesWand(p.shape, pak(p, cil), dirOf(p), cil).wand;
  const f = reliefOp(w, hm, { ...pat, tile: 13 }, [3, w.W - 3, 3, w.H - 3]);
  for (let t = 1; t < 99; t += 3.7) for (const d of [0.5, 2, 5]) assert.ok(Math.abs(f(w.W - d, t) - f(2 * w.W - d, t)) < 1e-6 && Math.abs(f(w.W + d, t) - f(d, t)) < 1e-6, 'sprong op de naad');
});
test('gesloten ring wordt geweigerd', () => {
  const p = deel(cil, [[], [], [50]]), w = leesWand(p.shape, pak(p, cil), { a: 2, s: 1 }, cil);
  assert.equal(w.ok, false); return w.msg;
});
if (fouten.length) { console.log(`\n${fouten.length} fout`); process.exit(1); }
