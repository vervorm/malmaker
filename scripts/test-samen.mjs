// Maldelen samenvoegen: vaknummers, herhalen, en de blokken zelf (volume, tanden, geen overlap, open gipsvlak).
// node scripts/test-samen.mjs
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js'), S = await import('../src/lib/samen.js');
const { castAnalysis } = await import('../src/lib/mother.js');
// ---------- vakken ----------
const B = [[-40, 0], [0], []], id = (a, x) => x;
assert.deepEqual(S.vakken(B, B, id), [[0, 1, 2], [0, 1], [0]]);
const g = S.voegToe([], [[1, 0, 0], [2, 0, 0]]);
assert.deepEqual(S.groepenInVariant([[0, 1, 2], [0, 1], [0]], g), [[[1, 0, 0], [2, 0, 0]]]);
// vak 1 drie keer: enkel de laatste kopie zit aan vak 2 vast
assert.deepEqual(S.groepenInVariant([[0, 1, 1, 1, 2], [0, 1], [0]], g), [[[3, 0, 0], [4, 0, 0]]]);
// samengevoegd over Y blijft in elke kopie en in een geëxtrudeerd stuk samengevoegd
const gy = S.voegToe(S.voegToe([], [[0, 0, 0], [0, 1, 0]]), [[1, 0, 0], [1, 1, 0]]);
assert.equal(S.groepenInVariant([[0, 0.5, 0.5, 1], [0, 1], [0]], gy).length, 4);
assert.equal(S.voegToe(gy, [[0, 1, 0], [1, 1, 0]]).length, 1);
assert.equal(S.splits(gy, [[1, 0, 0]]).length, 1);
assert.deepEqual(S.pasAan(g, B, [[-40, 0, 20], [0], []]), []);                         // vak 2 is doorgesneden
assert.deepEqual(S.pasAan(g, B, [[-60, -40, 0], [0], []]), [[[2, 0, 0], [3, 0, 0]]]);  // nummers schuiven op
assert.deepEqual(S.pasAan(g, B, [[-30, 5], [0], []]), g);                               // vlak verschoven
// ---------- blokken ----------
const mal = { wall: 35, floor: 30, closed: false, lid: 25, rim: 0, pourD: 30, clearance: 0.3, tongue: true, tgWidth: 20, tgHeight: 5, tgDraft: 45, tgDist: 12, fgWidth: 20, fgHeight: 5, fgDraft: 45, chamfer: 0 };
const vorm = R.makeBaseBox(100, 100, 50), v = (s) => R.measureVolume(s);
const maak = (samen, seams = [[-25, 25], [-25, 25], []], o = {}) => G.buildMold(vorm, { ...mal, ...o, seams, samen });
const los = maak([]), totaal = (m) => m.pieces.filter((p) => p.type === 'mal').reduce((t, p) => t + v(p.plain || p.shape), 0);
for (const [naam, samen, pull, seams, o] of [
  ['hoek + wand', [[[0, 0, 0], [1, 0, 0]]], [1, -1]],
  ['hele zijde', [[[0, 0, 0], [1, 0, 0], [2, 0, 0]]], [1, -1]],
  ['L: wand, hoek, wand', [[[1, 0, 0], [0, 0, 0], [0, 1, 0]]], [1, -1]],
  ['C: rond drie zijden', [[[1, 0, 0], [0, 0, 0], [0, 1, 0], [0, 2, 0], [1, 2, 0]]], [0, -1]],
  ['hele ring', [[[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0], [2, 1, 0], [0, 2, 0], [1, 2, 0], [2, 2, 0]]], [2, -1]],
  ['vloer + wand', [[[1, 1, 0], [1, 0, 0]]], [1, -1]],
  ['twee groepen', [[[0, 0, 0], [1, 0, 0]], [[2, 2, 0], [1, 2, 0]]], [1, -1]],
  ['twee lagen', [[[0, 0, 0], [0, 0, 1]]], [1, -1], [[-25, 25], [-25, 25], [20]]],
  ['gesloten', [[[0, 0, 0], [1, 0, 0]]], [1, -1], undefined, { closed: true }],
]) {
  const m = maak(samen, seams, o), ref = seams || o ? maak([], seams, o) : los, P = m.pieces.filter((p) => p.cellen);
  assert.equal(P.length, samen.length, naam);
  assert.equal(m.pieces.length, ref.pieces.length - samen.reduce((t, q) => t + q.length - 1, 0), naam);
  assert.ok(Math.abs(totaal(m) - totaal(ref)) < 50, `${naam}: volume`);
  assert.deepEqual([P[0].pull.a, P[0].pull.s], pull, naam);
  const uc = castAnalysis((P[0].plain || P[0].shape).mesh({ tolerance: 0.2, angularTolerance: 0.3 })).dirs.find((d) => d.a === pull[0] && d.s === pull[1]).vol;
  assert.ok(uc < 20, `${naam}: ondersnijding ${uc}`);
  // elke buur van het blok heeft een tand, één vast stuk, en niets overlapt
  for (const p of m.pieces) { if (p.type !== 'mal') continue; assert.equal(G.solidsOf(p.shape).length, 1, `${naam}: ${p.name}`); assert.ok(p.keys.m + p.keys.f > 0, `${naam}: ${p.name} zonder tand`); }
  for (const p of P) for (const q of m.pieces) if (q !== p && q.type === 'mal') { const ov = v(p.shape.clone().intersect(q.shape.clone())); assert.ok(ov < 1, `${naam}: overlap ${ov} met ${q.name}`); }
  console.log(naam, 'ok', P.map((p) => `${p.name} ${p.keys.m}/${p.keys.f}`).join(', '), m.lockLog.join('; '));
}
