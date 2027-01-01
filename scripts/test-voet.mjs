// Controle van de voet: past op elke vorm, blijft één ring na herhalen, en wordt herkend in een STEP.
// node scripts/test-voet.mjs [bestand.step met voet]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initNode } from './node-oc.mjs';
const R = await initNode();
const G = await import('../src/lib/geom.js');
const F = await import('../src/lib/voet.js');
const V = (o) => ({ ...F.VOET_DEFAULTS, on: true, ...o });
const box = (r) => R.drawRoundedRectangle(100, 80, r).sketchOnPlane('XY').extrude(60);
const shapes = {
  scherp: R.makeBaseBox(100, 100, 70), kubusR5: R.makeBaseBox(100, 100, 70).fillet(5),
  cilinder: R.makeCylinder(50, 80, [0, 0, 0]), cilinderR5: R.makeCylinder(50, 80, [0, 0, 0]).fillet(5),
  beker: R.draw([0, 0]).hLineTo(40).lineTo([55, 90]).hLineTo(0).close().sketchOnPlane('XZ').revolve([0, 0, 1]),
  stadion: R.drawRoundedRectangle(160, 80, 39.9).sketchOnPlane('XY').extrude(60), r5: box(5), r12: box(12),
  L: R.draw([0, 0]).hLine(100).vLine(40).hLine(-60).vLine(60).hLine(-40).close().sketchOnPlane('XY').extrude(50),
};
for (const [naam, s] of Object.entries(shapes)) for (const o of [{}, { h: 5, b: 6, rand: 8, hoek: 20 }, { h: 5, b: 6, rand: 0, hoek: 0 }]) {
  const v = V(o), z = F.addVoet(s, v);
  assert.ok(Math.abs(G.bounds(z).min[2] + v.h) < 0.01, `${naam}: hoogte`);
  const T = F.splitVoet(z);
  // zonder inspringing en flank is er geen trede aan de buitenkant; herkennen mag maar hoeft niet
  if (o.rand !== 0) { assert.ok(T, `${naam}: herkend`); for (const k of ['h', 'b', 'rand', 'hoek']) assert.ok(Math.abs(T.voet[k] - v[k]) < 0.1, `${naam}: ${k} ${T.voet[k]}`); }
}
assert.throws(() => F.addVoet(R.makeSphere(40), V()), /vlakke onderkant/);
assert.throws(() => F.addVoet(shapes.scherp, V({ rand: 60 })), /past niet/);
for (const s of Object.values(shapes)) assert.equal(F.splitVoet(s), null);

// herhalen: 2 vlakken dwars door de voet, 2x gedupliceerd -> één ring, geen dwarsbalken
const k = shapes.kubusR5, ops = [{ kind: 'dup', at: 38, axis: 0, a: -38, b: 38, n: 2, L: 152 }];
const lang = F.addVoet(G.makeVariant(k, ops), V());
const ring = lang.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center.z + 2) < 1e-3);
assert.equal(ring.length, 1); assert.equal(ring[0].clone().innerWires().length, 1);
console.log('voet ok');

if (process.argv[2]) {
  const s = G.solidsOf(await R.importSTEP(new Blob([fs.readFileSync(process.argv[2])])))[0];
  console.log('herkend:', JSON.stringify(F.splitVoet(s)?.voet));
}
