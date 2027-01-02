// Stappenlijst los van de app: node scripts/test-stappen.mjs
import assert from 'node:assert/strict';
import { Stappen, MAX_STAPPEN, MAX_MALLEN } from '../src/lib/stappen.js';
const st = (v, mal = null) => ({ vinger: String(v), mal, hadMal: !!mal });
const s = new Stappen(); s.begin(st(0));
assert.equal(s.ga('terug'), null);
assert.ok(!s.leg(st(0), 1)); assert.equal(s.terug.length, 0);           // niets gewijzigd
s.leg(st(1), 1); s.leg(st(2), 2);
let r = s.ga('terug'); assert.deepEqual([r.stand.vinger, r.tab], ['1', 2]);
r = s.ga('vooruit'); assert.deepEqual([r.stand.vinger, r.tab], ['2', 2]);
s.ga('terug'); s.ga('terug'); assert.equal(s.nu.vinger, '0'); assert.equal(s.vooruit.length, 2);
s.leg(st(9), 1); assert.equal(s.vooruit.length, 0);                      // nieuwe wijziging: vooruit vervalt
for (let i = 10; i < 90; i++) s.leg(st(i, { i }), 1);
assert.equal(s.terug.length, MAX_STAPPEN);
const mallen = s.terug.filter((q) => q.stand.mal); assert.equal(mallen.length, MAX_MALLEN - 1);
assert.equal(s.terug.at(-1).stand.mal.i, 88); assert.ok(s.terug[0].stand.hadMal);
console.log('stappen ok');
