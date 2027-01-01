// Voet: een ring onder het vlakke ondervlak van de vorm. De ring wordt gelegd op de variant (na het herhalen),
// zodat hij altijd één doorlopende voet rond de hele vorm is en nooit mee gedupliceerd wordt.
import { getOC, cast, loft, makeFace, makeBox, makeCircle, assembleWire, measureVolume, measureArea } from 'replicad';
import { bounds, solidsOf } from './geom.js';

// maten van de voet in cube-v3 (Steven)
export const VOET_DEFAULTS = { on: false, h: 2, b: 6, rand: 2, hoek: 45 };
const DOWN = -0.999;
const vol = (s) => { try { return measureVolume(s); } catch { return 0; } };
const flare = (v) => v.h * Math.tan(Math.min(60, Math.max(0, v.hoek)) * Math.PI / 180);

const downFaces = (shape) => shape.faces.filter((f) => f.geomType === 'PLANE' && f.normalAt().toTuple()[2] < DOWN);
// vlak ondervlak op de onderkant van de vorm
function bottomFace(shape) {
  const z = bounds(shape).min[2];
  const fs = downFaces(shape).filter((f) => Math.abs(f.center.toTuple()[2] - z) < 1e-3);
  return fs.sort((a, b) => measureArea(b) - measureArea(a))[0] || null;
}
// Vlak binnen de buitenrand. Een afronding op een gebogen wand geeft een cirkel die OpenCascade als vrije kromme
// bewaart; daar kan het geen evenwijdige rand van maken, dus wordt het weer een echte cirkel.
function omtrekVlak(f) {
  const w = f.clone().outerWire(), E = w.edges;
  if (E.every((e) => e.geomType === 'CIRCLE' || e.geomType === 'LINE')) return makeFace(w);
  const P = E.flatMap((e) => Array.from({ length: 24 }, (_, i) => e.pointAt((i + 0.5) / 24).toTuple()));
  const [lo, hi] = f.boundingBox.bounds, c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], R = P.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]));
  const r = R.reduce((a, b) => a + b, 0) / R.length;
  if (Math.max(...R) - Math.min(...R) > 0.01) return makeFace(w);
  return makeFace(assembleWire([makeCircle(r, [...c, P[0][2]], [0, 0, 1])]));
}
const areaOf = (w) => measureArea(makeFace(w.clone()));
function offsetWire(face, d) {
  const OC = getOC();
  const mk = new OC.BRepOffsetAPI_MakeOffset(face.wrapped, OC.GeomAbs_JoinType.GeomAbs_Arc, false);
  try {
    mk.Perform(d, 0);
    const sh = cast(mk.Shape());
    const ws = sh.constructor.name === 'Wire' ? [sh] : sh.wires;
    return ws.length === 1 ? ws[0] : null; // leeg of uiteengevallen: geen ruimte
  } catch { return null; } finally { mk.delete(); }
}
// omtrek van het ondervlak, d naar binnen. Welke kant 'binnen' is hangt in OpenCascade af van de draairichting
// van de rand (omgekeerd bij een draaivorm): een inwaartse rand is altijd kleiner.
function inset(face, d) {
  if (d < 1e-6) return face.clone().outerWire();
  const A = measureArea(face);
  for (const s of [-1, 1]) { const w = offsetWire(face, s * d); if (w && areaOf(w) < A) return w; }
  return null;
}
// afgeknotte "kegel" tussen twee insprongen: d0 op de bodem van de vorm, d1 op h eronder
function taper(face, d0, d1, h) {
  const w0 = inset(face, d0), w1 = inset(face, d1);
  if (!w0 || !w1) return null;
  const [a0, am, a1] = [w0, inset(face, (d0 + d1) / 2), w1].map(areaOf);
  const s = loft([w0, w1.translate([0, 0, -h])], { ruled: true });
  const want = h * (a0 + 4 * am + a1) / 6, got = vol(s);
  if (Math.abs(got - want) > want * 2e-3) throw new Error(`voet: ${got.toFixed(1)} i.p.v. ${want.toFixed(1)}`);
  return s;
}

export function makeVoet(shape, v) {
  const plain = { ...VOET_DEFAULTS, ...v };
  const f0 = bottomFace(shape);
  if (!f0) throw new Error('de vorm heeft geen vlakke onderkant');
  const face = omtrekVlak(f0);
  const t = flare(plain), { h, b, rand } = plain;
  if (!(h > 0 && b > 0 && rand >= 0)) throw new Error('hoogte en breedte moeten groter zijn dan 0');
  const outer = taper(face, rand, rand + t, h);
  if (!outer) throw new Error('de voet past niet op de onderkant');
  const inner = taper(face, rand + 2 * t + b, rand + t + b, h);
  return inner ? outer.cut(inner) : outer;
}
// De holte binnen de ring zit voor een wand- of hoekstuk (los naar buiten) achter de voet: niet gietbaar.
// Daarom loopt er aan elke zijde een naad door het standvlak: buitenkant van de voet in de wand, binnenkant in de vloer.
// Geeft per as (X, Y) de naden die nog ontbreken naast 'seams'; een eigen naad in het standvlak telt mee.
export function voetNaden(shape, v, seams = [[], []]) {
  const none = [[], []];
  if (!v?.on) return none;
  const f0 = bottomFace(shape);
  if (!f0) return none;
  const t = flare(v), a = v.rand + t, b = a + v.b;
  if (!inset(omtrekVlak(f0), b + t)) return none; // volle voet: geen holte
  const [mn, mx] = f0.boundingBox.bounds;
  const at = (d) => [0, 1].map((x) => [mn[x] + d, mx[x] - d]);
  // ronde hoek: ligt het kruispunt van de naden naast de vorm, dan naar de binnenrand van het standvlak
  const z = bounds(shape).max[2];
  const mid = at((a + b) / 2);
  const hit = (x, y) => vol(shape.clone().intersect(makeBox([x - 0.1, y - 0.1, mn[2]], [x + 0.1, y + 0.1, z]))) > 0;
  const pos = [0, 1].every((i) => [0, 1].every((j) => hit(mid[0][i], mid[1][j]))) ? mid : at(b);
  const r = (q) => Math.round(q * 100) / 100;
  return [0, 1].map((x) => [0, 1].filter((i) => {
    const lo = i ? mx[x] - b : mn[x] + a, hi = i ? mx[x] - a : mn[x] + b;
    return !seams[x].some((q) => q >= lo - 0.01 && q <= hi + 0.01);
  }).map((i) => r(pos[x][i])));
}
export function addVoet(shape, v) {
  if (!v?.on) return shape;
  const voet = makeVoet(shape, v);
  const want = vol(shape) + vol(voet);
  const res = shape.clone().fuse(voet);
  if (solidsOf(res).length !== 1 || Math.abs(vol(res) - want) > 1 + vol(voet) * 1e-2) throw new Error('de voet kon niet aan de vorm vastgemaakt worden');
  return res;
}

// Herkent een voetring die al in de vorm zit (STEP uit CAD): geeft de vorm zonder voet + de maten van de voet.
// Enkel als de nagemaakte voet dezelfde is als het origineel; anders null en blijft de vorm zoals hij is.
export function splitVoet(shape) {
  try {
    const bb = bounds(shape), z = bb.min[2];
    const zs = downFaces(shape).map((f) => f.center.toTuple()[2]).filter((q) => q > z + 0.2);
    if (!zs.length) return null;
    const zf = Math.min(...zs), h = zf - z;
    if (h > (bb.max[2] - z) / 3) return null;
    const foot0 = bottomFace(shape);
    if (!foot0) return null;
    const slab = (a, b) => makeBox([bb.min[0] - 1, bb.min[1] - 1, a], [bb.max[0] + 1, bb.max[1] + 1, b]);
    let body = shape.clone().intersect(slab(zf, bb.max[2] + 1));
    try { body = body.simplify(); } catch { /* ok */ }
    const orig = shape.clone().intersect(slab(z - 1, zf));
    const under = bottomFace(body);
    if (!under || solidsOf(body).length !== 1) return null;
    const x0 = (o) => o.boundingBox.bounds[0][0];
    const A = x0(under), B = x0(orig), C = x0(foot0);
    const inner = foot0.clone().innerWires();
    const r2 = (v) => Math.round(v * 100) / 100;
    if (inner.length !== 1) return null;
    const v = { on: true, h: r2(h), rand: r2(B - A), b: r2(x0(inner[0]) - C), hoek: r2(Math.atan2(C - B, h) * 180 / Math.PI) };
    const made = makeVoet(body, v), V = vol(orig);
    if (Math.abs(vol(made) - V) > V * 0.01 || Math.abs(vol(made.intersect(orig)) - V) > V * 0.01) return null;
    return { base: solidsOf(body)[0], voet: v };
  } catch { return null; }
}
