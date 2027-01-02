// Meer dan één patroon per maldeel: hoekdelen met een zijwand, extra rand aan de hoek, platen raken elkaar niet.
// node scripts/test-meer.mjs
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const { motherMold, DIRS, wallInfo } = await import('../src/lib/mother.js');
const { leesWand, hoekRanden, wandPast, wandPlaat, wandHoogte, vormVlak } = await import('../src/lib/gebogen.js');
const mal = { wall: 25, floor: 25, closed: false, lid: 25, rim: 0, pourD: 30, clearance: 0.25, tongue: true, tgWidth: 15, tgHeight: 5, tgDraft: 45, tgDist: 12, fgWidth: 20, fgHeight: 5, fgDraft: 45, chamfer: 0 };
const th = 3, mg = 3, pc = 0.2, uc = 0.5, v = (s) => R.measureVolume(s);
const scherp = R.makeBaseBox(100, 100, 80), rond = scherp.clone().fillet(5, (e) => e.inDirection('Z'));
const hm = { w: 64, h: 64, v: Float32Array.from({ length: 4096 }, (_, k) => (Math.hypot((k % 64) - 31.5, (k >> 6) - 31.5) < 16 ? 1 : 0)) };
const volMesh = ({ vertices: V, triangles: T }) => { let q = 0; for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => V.slice(3 * T[t + k], 3 * T[t + k] + 3)); q += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return q; };
for (const [naam, vorm, seams, aantal, extra] of [
  ['scherpe hoek, 2 wanden', scherp, [[0], [0], []], 2, 3],
  ['hoek R5, 2 wanden', rond, [[0], [0], []], 2, 0],
  ['scherpe hoek, 2 wanden + vloer (voetplaat)', scherp, [[0], [0], []], 3, 3],
  ['halve kubus, voorkant + 1 zijkant', scherp, [[0], [], []], 2, 3],
]) {
  const p = G.partsList(G.buildMold(vorm, { ...mal, seams }).pieces).find((q) => q.type === 'mal' && q.uid.includes('hoek')), dir = DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s);
  const W = p.shape.faces.map((f, i) => [f, i]).filter(([f]) => f.geomType === 'PLANE' && R.measureArea(f) > 1500 && R.measureDistanceBetween(f, vorm) < 0.05)
    .map(([f, i]) => ({ ...leesWand(p.shape, i, dir, vorm), inf: wallInfo(f, p.shape, dir, vorm, mg + pc) })).filter((w) => w.ok).sort((a, b) => !!a.zij - !!b.zij);
  assert.ok(W.length >= aantal && !W[0].zij && W[1].zij, `${naam}: ${W.length} wanden`);
  const zijwanden = W.slice(1).sort((a, b) => Math.abs(a.wand.N[0][0][2]) - Math.abs(b.wand.N[0][0][2])), L = [W[0], ...zijwanden].slice(0, aantal), alle = L.map((w) => w.wand);
  const E = L.map((w) => hoekRanden(w.wand, alle, th, mg)); console.log(naam, JSON.stringify(E));
  for (const e of E) { assert.equal(Math.max(...e), extra, naam); }
  const patterns = L.map((w, k) => ({ nr: k + 1, margin: mg, thick: th, clearance: pc, undercut: uc, desc: k ? { ...w, extra: E[k], z: wandHoogte(w.wand, p.shape, dir, th, mg, E[k]) - th } : { ...w.inf.desc, extra: E[k] } }));
  for (const [k, w] of L.entries()) assert.equal(wandPast(w.wand, th, mg + pc, E[k]), '');
  const t0 = Date.now(), leeg = motherMold(p.master || p.shape, dir, { pieceVolume: p.volume }), mm = motherMold(p.master || p.shape, dir, { patterns, pieceVolume: p.volume, preview: true });
  assert.equal(mm.patterns.length, aantal); assert.equal(mm.masterOnPlate.solids.length, 1); assert.equal(mm.silicone.solids.length, 1);
  // de uitsparingen overlappen niet: samen precies zoveel als elk apart
  const erbij = v(mm.masterOnPlate) - v(leeg.masterOnPlate), apart = patterns.reduce((t, q) => t + v(motherMold(p.master || p.shape, dir, { patterns: [q], pieceVolume: p.volume }).masterOnPlate) - v(leeg.masterOnPlate), 0);
  assert.ok(Math.abs(erbij - apart) < 0.5, `${naam}: uitsparingen raken, ${erbij} / ${apart}`);
  for (const q of mm.patterns.filter((q) => q.wand)) {
    const glad = volMesh(wandPlaat(q.wand, null, null, q.maat)), vlak = q.W * q.D * th;
    assert.ok(Math.abs(glad - vlak) < 0.05 * vlak, `plaat ${glad} / ${vlak}`);
    const pat = { fit: true, tile: 40, depth: 1.5, uitloop: true, vanafHoek: true }, rel = volMesh(wandPlaat(q.wand, hm, pat, q.maat)) - glad, moet = 1.5 * q.W * q.D * hm.v.reduce((a, b) => a + b) / 4096;
    assert.ok(Math.abs(rel - moet) < 0.03 * moet, `reliëf niet overal even diep: ${rel} / ${moet}`);
  }
  console.log('  ok', Date.now() - t0, 'ms, uitsparingen', erbij.toFixed(0), 'mm³');
}
// voorbeeld in de tab Patronen: hetzelfde hoekdeel, maar elk vlak op een ander exemplaar aangeklikt
const S = [[0], [0], []], a = vormVlak(scherp, S, [-25, -50, 40]), b = vormVlak(scherp, S, [25, -50, 40]), c = vormVlak(scherp, [[], [0], []], [0, -50, 40]);
assert.ok(a.zij !== b.zij && a.plat && a.cel !== b.cel);
const e = [a, b].map((q) => hoekRanden(q.wand, [a.wand, b.wand], th, mg, q.draai, [0, 0, 40])); console.log(JSON.stringify(e));
assert.deepEqual(e, [[3, 0, 0, 0], [0, 3, 0, 0]]);
assert.deepEqual(hoekRanden(a.wand, [a.wand], th, mg, a.draai, [0, 0, 40]), [0, 0, 0, 0]);
assert.deepEqual(hoekRanden(c.wand, [c.wand], th, mg, c.draai, [0, 0, 40]), [0, 0, 0, 0]);
console.log('alles ok');
