// Test van vormen uit een profiel: node scripts/test-profiel.mjs (het lezen van SVG zelf: scripts/e2e/profiel.mjs)
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const B = await import('../src/lib/basisvormen.js');
const P = await import('../src/lib/profiel.js');
const maak = (b) => { const s = B.maakBasis(b), [lo, hi] = s.boundingBox.bounds; return { s, v: R.measureVolume(s), d: lo.map((v, i) => hi[i] - v), lo }; };
const bij = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} ≠ ${b}`);
const poly = (dicht, ...p) => ({ dicht, s: p.slice(1).map((q, i) => [...p[i], ...q]).concat(dicht ? [[...p[p.length - 1], ...p[0]]] : []) });
const svg = (o, d = {}) => P.wijzigProfiel(P.profielUitSvg(P.kiesOmtrekken([].concat(o)), 'test'), d);

// vrij silhouet: maten kloppen, randen boven en onder
const vrij = P.nieuwVrij(), m0 = maak(vrij);
console.log('vrij', m0.d.map((v) => v.toFixed(2)).join(' × '));
[90, 90, 140].forEach((v, i) => bij(m0.d[i], v, 2e-3));
assert.deepEqual(B.randen(vrij).map((r) => r.key).sort(), ['boven', 'onder']);
for (const k of ['boven', 'onder']) assert.ok(maak({ ...vrij, rand: { [k]: 5 } }).v < m0.v);
assert.deepEqual(B.randenBijPunt(vrij, [0, 0, 140]), ['boven']);
assert.deepEqual(B.randenBijPunt(vrij, [0, 0, 0]), ['onder']);
bij(P.breedteOp(vrij.punten, 0.35), 1); bij(P.breedteOp(vrij.punten, 1), 0.74); bij(P.breedteOp(vrij.punten, 0), 0.72);
// breder gesleept punt: Ø volgt, de rest blijft even breed
const br = P.zetPunten(vrij, vrij.punten.map((p, i) => (i === 1 ? { ...p, s: 1.2 } : p)));
assert.equal(br.maten.b, 108); bij(br.punten[0].s * 108, 0.72 * 90);

// halve rechthoek met de as links, rechts en als heel silhouet
const half = poly(false, [0, 0], [30, 0], [30, 50], [0, 50]);
bij(maak(svg(half, { as: 'links' })).v, Math.PI * 900 * 50);
bij(maak(svg(poly(false, [0, 0], [-30, 0], [-30, 50], [0, 50]), { as: 'rechts' })).v, Math.PI * 900 * 50);
bij(maak(svg(poly(true, [-30, 0], [30, 0], [30, 50], [-30, 50]))).v, Math.PI * 900 * 50);
// losse lijnen in willekeurige volgorde en richting worden één omtrek
const los = P.kiesOmtrekken([poly(false, [30, 50], [30, 0]), poly(false, [0, 0], [30, 0]), poly(false, [0, 50], [30, 50]), poly(false, [0, 0], [0, 50])]);
assert.equal(los.length, 1); assert.ok(los[0].dicht);
// as raden
const trap = [[0, 0], [20, 0], [35, 40], [0, 60]];
assert.equal(P.raadAs(poly(true, ...trap)), 'links');
assert.equal(P.raadAs(poly(true, ...trap.map(([x, y]) => [-x, y]))), 'rechts');
assert.equal(P.raadAs(poly(false, [0, 0], [20, 0], [35, 40])), 'links');
assert.equal(P.raadAs(poly(true, [0, 0], [40, 0], [50, 60], [-10, 60])), 'midden');
// enkel een wandlijn: afstand tot as laat de tekening even breed
const wand = svg(poly(false, [0, 0], [10, 60]), { as: 'links' });
const w2 = { ...wand, maten: B.zetMaten(wand, 'a', 25) };
assert.equal(w2.maten.b, 70); bij(maak(w2).v, (Math.PI * 60 / 3) * (25 * 25 + 25 * 35 + 35 * 35));
// verhouding vast / vrij
assert.deepEqual((({ b, h }) => [b, h])(B.zetMaten(svg(half, { as: 'links' }), 'b', 120)), [120, 100]);
assert.deepEqual((({ b, h }) => [b, h])(B.zetMaten({ ...svg(half, { as: 'links' }), vast: false }, 'b', 120)), [120, 50]);
assert.equal(B.zetMaten(wand, 'b', 2), null);

// alle hoeken van een getrapt profiel, bol en hol
const trede = svg(poly(false, [0, 0], [40, 0], [40, 30], [25, 30], [25, 70], [0, 70]), { as: 'links' }), vt = maak(trede).v;
assert.equal(B.randen(trede).length, 4);
for (const r of B.randen(trede)) { const v = maak({ ...trede, rand: { [r.key]: 6 } }).v; assert.ok(r.pts[0][0] === 25 && r.pts[0][2] === 30 ? v > vt : v < vt, r.key); }
maak({ ...trede, rand: Object.fromEntries(B.randen(trede).map((r) => [r.key, 5])) });
assert.throws(() => maak({ ...trede, rand: { [B.randen(trede)[0].key]: 90 } }), /past niet/);

// extruderen: L-vorm en vorm met bogen
const L = svg(poly(true, [0, 0], [80, 0], [80, 30], [30, 30], [30, 60], [0, 60]), { wijze: 'extruderen' }), vl = maak(L);
bij(vl.v, (80 * 30 + 30 * 30) * 70); bij(vl.d[0], 80); bij(vl.d[1], 60);
assert.equal(B.randen(L).length, 18);
for (const r of B.randen(L)) assert.ok(Math.abs(maak({ ...L, rand: { [r.key]: 5 } }).v - vl.v) > 1, r.key);
assert.equal(B.randenBijPunt(L, [0, -20, 70]).length, 6);
maak({ ...L, rand: Object.fromEntries(B.randen(L).map((r) => [r.key, 4])) });
const k = 0.5522847498;
const cirkel = (r) => ({ dicht: true, s: [[r, 0, r, k * r, k * r, r, 0, r], [0, r, -k * r, r, -r, k * r, -r, 0], [-r, 0, -r, -k * r, -k * r, -r, 0, -r], [0, -r, k * r, -r, r, -k * r, r, 0]] });
const C = svg(cirkel(40), { wijze: 'extruderen' }), vc = maak(C);
bij(vc.v, Math.PI * 1600 * 70); assert.ok(vc.s.faces.some((f) => f.geomType === 'CYLINDRE' || f.geomType === 'CYLINDER'));
assert.equal(B.randen(C).length, 2); assert.ok(maak({ ...C, rand: { boven0: 6 } }).v < vc.v);
bij(maak(svg(cirkel(40))).v, (4 / 3) * Math.PI * 64000); // zelfde cirkel gedraaid = bol
const E = { ...C, vast: false }; E.maten = B.zetMaten(E, 'y', 50); // ovaal
bij(maak(E).v, Math.PI * 40 * 25 * 70); maak({ ...E, rand: { boven0: 5, onder0: 5 } });
// S-vormige lijn met béziers, gedraaid en rond
const S = svg({ dicht: false, s: [[0, 0, 25, 0], [25, 0, 60, 40, 5, 70, 30, 110], [30, 110, 0, 110]] }, { as: 'links' });
console.log('S', maak(S).d.map((v) => v.toFixed(2)).join(' × ')); maak({ ...S, rand: Object.fromEntries(B.randen(S).map((r) => [r.key, 4])) });
assert.throws(() => maak(svg(poly(true, [0, 0], [50, 50], [50, 0], [0, 50]), { wijze: 'extruderen' })), /kruist/);
// voet onder een afgeronde onderkant (Steven 1 jan 2027: 'de voet past niet' na afronden)
const V = await import('../src/lib/voet.js');
const voet = { on: true, h: 2, b: 3.5, rand: 2.5, hoek: 35 };
const vaas = { ...vrij, punten: [{ t: 0, s: 0.72 }, { t: 0.21, s: 1 }, { t: 1, s: 0.46 }], maten: { b: 80, a: 0, h: 140 } };
const ovaal = { ...E, maten: { ...E.maten } };
for (const [n, b, key] of [['vaas', vaas, 'onder'], ['svg-lijn', S, B.randen(S).find((r) => r.pts[0][2] === 0).key], ['ovaal', ovaal, 'onder0']]) for (const r of [0, 1, 3, 5, 8]) {
  const s = B.maakBasis({ ...b, rand: r ? { [key]: r } : {} }), m = V.addVoet(s, voet);
  bij(m.boundingBox.bounds[0][2], -2, 1e-2);
  // de naden gaan door het standvlak: symmetrisch en binnen de onderkant
  for (const as of V.voetNaden(s, voet)) { assert.equal(as.length, 2, `${n} R${r}`); assert.ok(Math.abs(as[0] + as[1]) < 0.1 || n !== 'vaas'); }
}
// bewaren en lezen
assert.deepEqual(B.leesBasis(JSON.parse(JSON.stringify({ ...L, rand: { s1: 5, onzin: 3 } }))), { ...L, rand: { s1: 5 } });
assert.deepEqual(B.leesBasis(JSON.parse(JSON.stringify(vrij))), vrij);
assert.equal(B.leesBasis({ id: 'profiel', bron: 'svg' }), null);
console.log('profiel ok');
