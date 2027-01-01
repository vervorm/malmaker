// Test van de basisvormen: node scripts/test-basis.mjs
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const B = await import('../src/lib/basisvormen.js');
const vol = (b) => R.measureVolume(B.maakBasis(b));
const bij = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} ≠ ${b}`);
const q = 1 - Math.PI / 4;

// scherp, met de juiste maten
bij(vol(B.nieuweBasis('kubus')), 100 * 100 * 70);
bij(vol(B.nieuweBasis('cilinder')), Math.PI * 2500 * 80);
const conisch = () => ({ id: 'cilinder', maten: { onder: 80, boven: 110, h: 90 }, rand: {} });
bij(vol(conisch()), (Math.PI * 90 / 3) * (1600 + 2200 + 3025));
assert.equal(B.maakBasis(B.nieuweBasis('kubus')).faces.length, 6);

// elke rand apart: juiste rand, juiste straal
for (const maak of [() => B.nieuweBasis('kubus'), () => B.nieuweBasis('cilinder'), conisch]) for (const r of B.randen(maak())) {
  const b = maak(), id = b.id; b.rand[r.key] = 8;
  const v = vol(b), v0 = vol(maak());
  assert.ok(v < v0, `${id} ${r.key}`);
  if (id === 'kubus') bij(v0 - v, q * 64 * Math.hypot(...r.pts[0].map((c, i) => c - r.pts[1][i])));
}
// verschillende stralen op randen die elkaar raken, en alles rond
const mix = B.nieuweBasis('kubus'); mix.rand = { 'boven-voor': 5, 'boven-rechts': 12, 'voor-rechts': 20 };
console.log('gemengd', (vol(mix) / 1000).toFixed(1), 'cm³');
const alles = B.nieuweBasis('kubus'); for (const r of B.randen(alles)) alles.rand[r.key] = 5;
bij(vol(alles), 90 * 90 * 60 + 2 * 5 * (90 * 90 + 2 * 90 * 60) + Math.PI * 25 * (90 + 90 + 60) + (4 / 3) * Math.PI * 125);
// stadion: 4 staande randen net onder de halve breedte
const st = B.nieuweBasis('kubus'); st.maten = { b: 160, d: 80, h: 60 };
for (const k of ['voor-links', 'voor-rechts', 'achter-links', 'achter-rechts']) st.rand[k] = 39.9;
vol(st);
// te groot geeft altijd een fout, nooit een kapotte vorm
for (const [id, keys, r] of [['kubus', ['boven-voor'], 120], ['kubus', ['boven-voor', 'boven-achter'], 60], ['kubus', ['onder-voor', 'boven-voor'], 40], ['cilinder', ['boven'], 60], ['cilinder', ['boven', 'onder'], 45]]) {
  const b = B.nieuweBasis(id); for (const k of keys) b.rand[k] = r;
  assert.throws(() => vol(b), /past niet/, `${id} ${keys} R${r}`);
}
// punt op de vorm → randen
const k = B.nieuweBasis('kubus');
assert.equal(B.randenBijPunt(k, [10, 10, 70]).sort().join(), 'boven-achter,boven-links,boven-rechts,boven-voor');
assert.equal(B.randenBijPunt(k, [10, -50, 30]).length, 4);
assert.deepEqual(B.randenBijPunt(mix, [20, -48.5, 68.5]), ['boven-voor']);
assert.deepEqual(B.randenBijPunt(conisch(), [47.5, 0, 45]), ['onder', 'boven']);
assert.deepEqual(B.randenBijPunt(B.nieuweBasis('cilinder'), [10, 0, 80]), ['boven']);
// wisselen
assert.deepEqual(B.wisselRanden({}, ['a', 'b'], 5), { a: 5, b: 5 });
assert.deepEqual(B.wisselRanden({ a: 5 }, ['a', 'b'], 5), { a: 5, b: 5 });
assert.deepEqual(B.wisselRanden({ a: 5, b: 5, c: 3 }, ['a', 'b'], 5), { c: 3 });
// snijvlakken bewegen mee
const o = { min: -50, max: 50 }, n = { min: -80, max: 80 };
assert.deepEqual([0, -40, 45, 10].map((v) => B.verplaats(v, o, n)), [0, -70, 75, 10]);
// opgeslagen basis nakijken
assert.equal(B.leesBasis({ id: 'x' }), null); assert.equal(B.leesBasis(null), null);
assert.deepEqual(B.leesBasis({ id: 'cilinder', maten: { onder: -3, h: '40' }, rand: { boven: 4, onzin: 9 } }), { id: 'cilinder', maten: { onder: 100, boven: 100, h: 40 }, rand: { boven: 4 } });
console.log('basisvormen ok');
