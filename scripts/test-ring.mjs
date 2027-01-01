// Tanden bij mallen die maar in één richting gesneden zijn (gesloten ringen, doormidden gesneden vaas).
// node scripts/test-ring.mjs
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const BASE = { wall: 25, floor: 25, closed: false, lid: 25, rim: 0, pourD: 30, clearance: 0.25, tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45,
  tgDist: 12, tgWidth: 15, tgHeight: 5, tgDraft: 45, chamfer: 0, pourMode: 'strook', lidAxis: 'auto' };
const cil = () => R.makeCylinder(50, 80, [0, 0, 0]);
const mal = (vorm, seams, o = {}) => G.buildMold(vorm, { ...BASE, ...o, seams }).pieces.filter((p) => p.type === 'mal');
const vol = (s) => (s.faces.length ? R.measureVolume(s) : 0);
const samen = (a, b) => vol(a.clone().intersect(b.clone()));
const mf = (p) => `${p.keys.m}m${p.keys.f}f`;
const tanden = (p) => G.solidsOf(p.shape.clone().cut(p.plain.clone())).filter((s) => vol(s) > 20).map((s) => G.bounds(s));
const geenBotsing = (ps, naam) => { for (let a = 0; a < ps.length; a++) for (let b = 0; b < a; b++) assert.ok(samen(ps[a].shape, ps[b].shape) < 1, `${naam}: ${ps[a].name} botst met ${ps[b].name}`); };
const fouten = [];
const test = (naam, fn) => { try { fn(); console.log('ok  ', naam); } catch (e) { fouten.push(naam); console.log('FOUT', naam, '\n    ', e.message); } };

test('gesloten ringen: standaard 4 tanden per naad, onderste draagt de tand', () => {
  const ps = mal(cil(), [[], [], [20, 60]]);
  assert.deepEqual(ps.map(mf), ['4m0f', '4m4f', '0m4f']);
  geenBotsing(ps, 'ringen');
});
test('tand in het midden van elke zijde, open aan de buitenkant en vrij van de holte', () => {
  const t = tanden(mal(cil(), [[], [], [40]])[0]);
  assert.equal(t.length, 4);
  for (const b of t) {
    const a = [0, 1].find((k) => Math.max(-b.min[k], b.max[k]) > 74.9);   // zijde waar de tand uitkomt (buitenmaat ±75)
    assert.notEqual(a, undefined, 'tand komt niet uit aan de buitenkant');
    assert.ok(Math.abs(b.min[1 - a] + b.max[1 - a]) < 0.1, 'tand staat niet in het midden');
    assert.ok(Math.min(Math.abs(b.min[a]), Math.abs(b.max[a])) >= 50 + 12 - 0.1, 'tand te dicht bij de holte');
  }
});
test('aantal instelbaar: 2 tegenover elkaar, of 1', () => {
  const twee = mal(R.makeBaseBox(160, 80, 80), [[], [], [40]], { ringTeeth: 2 });
  assert.deepEqual(twee.map(mf), ['2m0f', '0m2f']);
  assert.deepEqual(tanden(twee[0]).map((b) => Math.sign(Math.round(b.min[0] + b.max[0]))).sort(), [-1, 1]); // op de korte kanten, zo ver mogelijk uit elkaar
  assert.deepEqual(mal(cil(), [[], [], [40]], { ringTeeth: 1 }).map(mf), ['1m0f', '0m1f']);
});
test('één mogelijke stand: gedraaide ring past niet, juiste stand wel', () => {
  for (const ringTeeth of [2, 4]) for (const ringKey of [false, true]) {
    const [o, b] = mal(cil(), [[], [], [40]], { ringTeeth, ringKey });
    assert.ok(samen(o.shape, b.shape) < 1);
    for (const h of ringTeeth === 4 ? [90, 180, 270] : [180]) {
      const v = samen(o.shape, b.shape.clone().rotate(h, [0, 0, 0], [0, 0, 1]));
      assert.ok(ringKey ? v > 100 : v < 1, `${ringTeeth} tanden, stand ${ringKey}, ${h}°: overlap ${v.toFixed(1)}`);
    }
  }
});
test('gesloten mal: deksel draagt 4 tanden', () => {
  const ps = mal(cil(), [[], [], [40]], { closed: true });
  assert.equal(mf(ps.find((p) => p.plan === 'strook')), '4m0f');
  geenBotsing(ps, 'gesloten');
});
test('doormidden gesneden: tand aan beide kanten, twee gelijke helften', () => {
  for (const seams of [[[0], [], []], [[], [0], []]]) {
    const ps = mal(cil(), seams);
    assert.deepEqual(ps.map(mf), ['1m1f', '1m1f']);
    assert.equal(new Set(ps.map((p) => p.uid)).size, 1);
    geenBotsing(ps, 'helften');
  }
});
test('helften in lagen: tanden op elke buitenzijde, geen botsing', () => {
  const ps = mal(cil(), [[0], [], [40]], { ringKey: true });
  assert.deepEqual(ps.filter((p) => p.layer === 0).map(mf), ['4m1f', '4m1f']);
  geenBotsing(ps, 'helften in lagen');
});
test('modulaire mal (X én Y gesneden) verandert niet', () => {
  const S = [[-20, 20], [0], [40]], k = () => R.makeBaseBox(100, 100, 80);
  const v = (o) => mal(k(), S, o).map((p) => `${p.name} ${mf(p)} ${vol(p.shape).toFixed(1)}`);
  assert.deepEqual(v({ ringTeeth: 4, ringKey: true }), v({ ringTeeth: 1, ringKey: false }));
});
if (fouten.length) { console.log(`${fouten.length} fout`); process.exit(1); }
console.log('ring ok');
