// Patronen op gebogen wanden: een wand wordt een raster van punten met maten langs de bocht (mm).
// Daaruit komen de uitsparing en de gebogen plaat (siliconen mal), of het reliëf op de kern (printmal).
//   s = langs de bocht (beeld rechts), t = langs het profiel (beeld boven), n = in het gips.
import { assembleWire, loft, makeBSplineApproximation, makeBox, makeLine, makeVertex, measureArea, measureDistanceBetween, measureVolume } from 'replicad';
import { losVanCel } from './geom.js';
import { imageAxes } from './mother.js';
import { sampler, withNormals } from './pattern.js';

const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dirVec = (d) => { const v = [0, 0, 0]; v[d.a] = d.s; return v; };
const M = 64;                  // vakken per vlak in het raster
// een aansluitende afronding (torus, cilinder) onder 15 mm hoort niet bij de wand; een vrije lijn mag krapper buigen
const minStraal = (f) => (['TORUS', 'CYLINDRE', 'SPHERE'].includes(f.geomType) ? 15 : 5);

// rechthoekig raster (kolommen = s, rijen = t); klasse zodat Svelte er geen proxy van maakt
export class Wand {
  constructor(rows) {          // rows[j][i] = punt
    this.rows = rows; this.nu = rows[0].length; this.nv = rows.length;
    const len = (r) => r.slice(1).reduce((q, p, i) => q + dist(p, r[i]), 0);
    let ref = 0, best = -1;
    rows.forEach((r, j) => { const l = len(r); if (l > best + 1e-6) { best = l; ref = j; } });
    const cum = (ps) => { const c = new Float64Array(ps.length); for (let i = 1; i < ps.length; i++) c[i] = c[i - 1] + dist(ps[i], ps[i - 1]); return c; };
    this.s = cum(rows[ref]); this.t = cum(rows.map((r) => r[this.nu >> 1]));
    this.W = this.s[this.nu - 1]; this.H = this.t[this.nv - 1];
    this.smal = Math.min(...rows.map(len));
    // normaal uit de buurpunten; rechts × boven wijst in het gips (van de klei weg)
    this.N = rows.map((r, j) => r.map((_, i) => {
      const a = rows[j][Math.min(this.nu - 1, i + 1)], b = rows[j][Math.max(0, i - 1)], c = rows[Math.min(this.nv - 1, j + 1)][i], d = rows[Math.max(0, j - 1)][i];
      return norm(cross(add(a, b, -1), add(c, d, -1)));
    }));
  }
  toJSON() { return [this.W, this.H, this.rows[0][0], this.rows[this.nv - 1][this.nu - 1]]; }
  static zoek(c, x) { let a = 0, b = c.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (c[m] <= x) a = m; else b = m; } return [a, (x - c[a]) / (c[a + 1] - c[a])]; }
  // punt en normaal op (s, t) in mm; buiten de wand rechtdoor
  op(s, t) {
    const [i, f] = Wand.zoek(this.s, s), [j, g] = Wand.zoek(this.t, t);
    const w = [(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g];
    const mix = (A) => { const q = [A[j][i], A[j][i + 1], A[j + 1][i], A[j + 1][i + 1]]; return [0, 1, 2].map((k) => w[0] * q[0][k] + w[1] * q[1][k] + w[2] * q[2][k] + w[3] * q[3][k]); };
    return { p: mix(this.rows), n: norm(mix(this.N)) };
  }
  rug(s, t, th) { const q = this.op(s, t); return add(q.p, q.n, -th); }
  // t-waarde op de rug (dikte th) waar de onder- (kant -1) of bovenrand (+1) uitkomt: recht afgesneden, uc breder
  rugRand(s, t, kant, th, uc, up) {
    const q = this.op(s, t), doel = dot(q.p, up) + kant * uc, z = (v) => dot(this.rug(s, v, th), up);
    let a = t - 1.2 * th - uc, b = t + 1.2 * th + uc;
    if (Math.abs(dot(q.n, up)) > 0.7 || z(a) > doel || z(b) < doel) return t + kant * uc;
    for (let k = 0; k < 24; k++) { const m = (a + b) / 2; if (z(m) < doel) a = m; else b = m; }
    return (a + b) / 2;
  }
}

// normaal in het midden van het vlak (niet in het zwaartepunt: dat ligt bij een bocht naast het vlak)
const normaal = (f) => norm(f.normalAt(f.pointOnSurface(0.5, 0.5)).toTuple());
// vlak van het maldeel -> rijen punten, rechts en boven zoals het beeld op de klei
// kant = 1: vlak van een maldeel (normaal wijst naar de klei); -1: vlak van de vorm zelf
function vlakRaster(face, up, kant = 1) {
  let g = Array.from({ length: M + 1 }, (_, j) => Array.from({ length: M + 1 }, (_, i) => { const p = face.pointOnSurface(i / M, j / M), q = p.toTuple(); p.delete(); return q; }));
  let A = 0;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const [a, b, c, d] = [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]];
    A += (Math.hypot(...cross(add(b, a, -1), add(c, a, -1))) + Math.hypot(...cross(add(c, a, -1), add(d, a, -1)))) / 2;
  }
  if (Math.abs(A - measureArea(face)) > 0.02 * A) return null; // rand volgt het raster niet
  const m = M / 2, tu = norm(add(g[m][m + 1], g[m][m - 1], -1)), tv = norm(add(g[m + 1][m], g[m - 1][m], -1));
  if (Math.abs(dot(tu, up)) > Math.abs(dot(tv, up))) g = g[0].map((_, i) => g.map((r) => r[i]));
  const v = add(g[m + 1][m], g[m - 1][m], -1);
  if (dot(v, up) < 0) g.reverse();
  const n = normaal(face).map((q) => -kant * q);   // in het gips = van de klei weg
  if (dot(add(g[m][m + 1], g[m][m - 1], -1), cross(up, n)) < 0) g.forEach((r) => r.reverse());
  return g;
}
const kolom = (g, i) => g.map((r) => r[i]);
const sluitAan = (a, b) => [0, 0.25, 0.5, 0.75, 1].every((f) => dist(a[Math.round(f * (a.length - 1))], b[Math.round(f * (b.length - 1))]) < 0.1);
// kleinste kromtestraal langs een rij punten
function straal(ps) {
  let r = Infinity;
  for (let i = 2; i < ps.length - 2; i += 2) {
    const a = add(ps[i], ps[i - 2], -1), b = add(ps[i + 2], ps[i], -1), h = Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b)))));
    if (h > 1e-4) r = Math.min(r, (Math.hypot(...a) + Math.hypot(...b)) / 2 / h);
  }
  return r;
}
const knik = (a, b, c) => Math.acos(Math.min(1, Math.max(-1, dot(norm(add(b, a, -1)), norm(add(c, b, -1))))));

// De wand waar een vlak van het maldeel bij hoort: het vlak zelf en wat er vloeiend op aansluit
// (een vaas bestaat vaak uit meerdere vlakken boven elkaar). Een plat vlak blijft alleen. dir = losrichting.
// Met kant = -1 is shape een stuk van de vorm zelf; vorm is dan een functie die zegt welke vlakken meetellen.
export function leesWand(shape, fi, dir, vorm, kant = 1) {
  const faces = shape.faces, pull = dir ? dirVec(dir) : null, n0 = normaal(faces[fi]);
  const up = Math.abs(n0[2]) > 0.8 ? [0, 1, 0] : [0, 0, 1];
  const raakt = typeof vorm === 'function' ? vorm : (f) => { try { return measureDistanceBetween(f, vorm) < 0.05; } catch { return false; } };
  if (!raakt(faces[fi])) return { ok: false, msg: 'dit vlak raakt de vorm niet' };
  let g;
  try { g = vlakRaster(faces[fi], up, kant); } catch { g = null; }
  if (!g) return { ok: false, msg: 'vlak heeft geen vier zijden' };
  const ids = [fi];
  const buren = faces[fi].geomType === 'PLANE' ? [] : faces.map((f, i) => i).filter((i) => i !== fi && measureArea(faces[i]) > 20 && raakt(faces[i]));
  const ras = new Map();
  const van = (i) => { if (!ras.has(i)) { let q = null; try { q = vlakRaster(faces[i], up, kant); } catch { /* geen raster */ } ras.set(i, q); } return ras.get(i); };
  // eerst boven/onder, dan (als dat niets gaf) links/rechts
  const groei = (rand, lijn, plak) => {
    for (let door = true; door;) {
      door = false;
      for (const i of buren) {
        if (ids.includes(i)) continue;
        const q = van(i); if (!q) continue;
        for (const eind of [true, false]) {
          const A = eind ? [rand(g, -2), rand(g, -1)] : [rand(g, 1), rand(g, 0)], B = eind ? [rand(q, 0), rand(q, 1)] : [rand(q, -1), rand(q, -2)];
          const m = A[0].length >> 1;
          if (A[0].length !== B[0].length || !sluitAan(A[1], B[0]) || knik(A[0][m], A[1][m], B[1][m]) > 0.2 || straal(lijn(q)) < minStraal(faces[i])) continue;
          g = eind ? plak(g, q) : plak(q, g); ids.push(i); door = true; break;
        }
      }
    }
  };
  const at = (a, i) => a[i < 0 ? a.length + i : i];
  groei((q, i) => at(q, i), (q) => kolom(q, M / 2), (a, b) => [...a, ...b.slice(1)]);
  if (ids.length === 1) groei((q, i) => kolom(q, i < 0 ? q[0].length + i : i), (q) => q[M / 2], (a, b) => a.map((r, j) => [...r, ...b[j].slice(1)]));
  const wand = new Wand(g);
  const fout = pull ? wandLost(wand, pull) : '';
  // vlakke zijwand (hoekdeel): staat evenwijdig met de losrichting; het reliëf blijft recht en haakt dus
  if (fout === EVENWIJDIG && faces[fi].geomType === 'PLANE') return { ok: true, wand, ids, up, pull: null, zij: true };
  return fout ? { ok: false, msg: fout } : { ok: true, wand, ids, up, pull };
}
const EVENWIJDIG = 'staat evenwijdig met de losrichting';
// kan reliëf op deze wand in de losrichting weg? '' of de reden waarom niet
export function wandLost(wand, pull) {
  const cos = wand.N.flat().map((n) => dot(n, pull));
  if (Math.min(...cos) < -0.05) return 'gaat rond: snijd de vorm eerst over X of Y';
  return Math.max(...cos) < 0.05 ? EVENWIJDIG : '';
}

// hetzelfde vlak op een ander exemplaar van het maldeel (exemplaren zijn rond Z gedraaid): zelfde plaats en grootte
export function zelfdeVlak(shape, fi, dir, doel, doelDir) {
  if (shape === doel) return fi;
  const plek = (sh, f, d) => {
    const { r, up } = imageAxes(d), n = dirVec(d), [a, b] = sh.boundingBox.bounds, c = f.pointOnSurface(0.5, 0.5).toTuple().map((v, k) => v - (a[k] + b[k]) / 2);
    return [dot(c, r), dot(c, up), dot(c, n)];
  };
  const f = shape.faces[fi], A = measureArea(f), p = plek(shape, f, dir);
  let best = -1, q = Infinity;
  doel.faces.forEach((g, i) => {
    if (g.geomType !== f.geomType || Math.abs(measureArea(g) - A) > 0.01 * A + 1) return;
    const e = dist(plek(doel, g, doelDir), p); if (e < q) { q = e; best = i; }
  });
  return q < 1 || dir.a === 2 ? best : -1;
}

export function verplaatsMesh(m, f) {
  const V = new Float32Array(m.vertices.length);
  for (let i = 0; i < V.length; i += 3) V.set(f([m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]]), i);
  return withNormals({ vertices: V, triangles: m.triangles });
}
export const voegSamen = (a, b) => {
  const n = a.vertices.length / 3, V = new Float32Array(a.vertices.length + b.vertices.length), T = new Uint32Array(a.triangles.length + b.triangles.length);
  V.set(a.vertices); V.set(b.vertices, a.vertices.length); T.set(a.triangles); T.set(b.triangles.map((i) => i + n), a.triangles.length);
  return { vertices: V, triangles: T };
};
// losse plaat rechtop op haar onderrand, midden op de oorsprong; maat = [b, d, h]
// n = normaal van een vlakke zijwand: dan kijkt het reliëf naar voor
export function rechtop(m, up, n = null) {
  const g = up[2] ? m : verplaatsMesh(m, ([x, y, z]) => [x, -z, y]), nx = up[2] && n ? Math.round(n[0]) : 0;
  const q = nx ? verplaatsMesh(g, ([x, y, z]) => [y * nx, -x * nx, z]) : g, a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < q.vertices.length; i++) { const k = i % 3; a[k] = Math.min(a[k], q.vertices[i]); b[k] = Math.max(b[k], q.vertices[i]); }
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2]];
  return { ...verplaatsMesh(q, (p) => add(p, c, -1)), maat: b.map((v, k) => v - a[k]) };
}

// Extra vrije rand [links, rechts, onder, boven] waar een andere wand met patroon aan dezelfde hoek van de klei zit:
// de uitsparingen gaan daar allebei 'thick' diep de hoek in en zouden elkaar anders raken.
// draai = kwartslagen rond 'midden' die ook tellen (andere exemplaren van hetzelfde deel)
export const GEEN_RAND = [0, 0, 0, 0];
export function hoekRanden(w, anderen, thick, margin, draai = [0], midden = null) {
  const a = w.nu - 1, b = w.nv - 1, rij = (q, j) => q.rows[j].map((p, i) => [p, q.N[j][i]]), kol = (q, i) => q.rows.map((r, j) => [r[i], q.N[j][i]]);
  const c = w.op(w.W / 2, w.H / 2).p, rand = [kol(w, 0)[b >> 1], kol(w, a)[b >> 1], rij(w, 0)[a >> 1], rij(w, b)[a >> 1]], extra = [0, 0, 0, 0];
  for (const o of anderen) for (const k of draai) {
    if (o === w && !k) continue;
    const co = [1, 0, -1, 0][k], si = [0, 1, 0, -1][k], rot = ([x, y, z]) => [x * co - y * si, x * si + y * co, z];
    const plek = (p) => (k ? add(rot(add(p, midden, -1)), midden) : p);
    const lijnen = [kol(o, 0), kol(o, o.nu - 1), rij(o, 0), rij(o, o.nv - 1)].map((l) => l.map(([p, n]) => [plek(p), k ? rot(n) : n]));
    rand.forEach(([p, n], e) => {
      let d = Infinity, m = null;
      for (const l of lijnen) for (let i = 1; i < l.length; i++) {
        const u = add(l[i][0], l[i - 1][0], -1), f = Math.min(1, Math.max(0, dot(add(p, l[i - 1][0], -1), u) / (dot(u, u) || 1))), q = dist(p, add(l[i - 1][0], u, f));
        if (q < d) { d = q; m = l[i][1]; }
      }
      // enkel aan een uitspringende hoek van meer dan 30°
      if (d < thick + 2 && dot(n, m) < 0.87 && dot(m, add(c, p, -1)) < 0) extra[e] = Math.max(extra[e], thick + Math.max(0, 2 - margin) - d);
    });
  }
  return extra.map((v) => Math.round(v * 100) / 100);
}
// het patroonvlak binnen de wand: rand m vrij, plus de extra rand aan een hoek
export const binnen = (w, m, [a, b, c, d] = GEEN_RAND) => [m + a, w.W - m - b, m + c, w.H - m - d];

// past een uitsparing van dikte th in deze wand? (bocht niet krapper dan de plaat dik is)
export function wandPast(wand, th, inset, e = GEEN_RAND) {
  if (wand.smal - 2 * inset - e[0] - e[1] < 5 || wand.H - 2 * inset - e[2] - e[3] < 5) return 'vlak te smal voor een plaat';
  const r = wand.rows, st = Math.max(1, Math.floor(wand.nu / 24)), sv = Math.max(1, Math.floor(wand.nv / 24));
  for (let j = 0; j + sv < wand.nv; j += sv) for (let i = 0; i + st < wand.nu; i += st) {
    const o = (a, b) => add(r[b][a], wand.N[b][a], -(th + 1)), p = o(i, j);
    if (dot(add(o(i + st, j), p, -1), add(r[j][i + st], r[j][i], -1)) <= 0 || dot(add(o(i, j + sv), p, -1), add(r[j + sv][i], r[j][i], -1)) <= 0) return 'bocht te krap voor de plaatdikte';
  }
  return '';
}

// hoogste punt van de uitsparing, gemeten vanaf het open gipsvlak
export function wandHoogte(wand, shape, dir, th, inset, extra) {
  const [s0, s1, t0, t1] = binnen(wand, inset, extra);
  const [a, b] = shape.boundingBox.bounds, open = dir.s > 0 ? b[dir.a] : a[dir.a];
  let h = 0;
  for (let j = 0; j <= 12; j++) for (let i = 0; i <= 24; i++) {
    const q = wand.op(s0 + (s1 - s0) * i / 24, t0 + (t1 - t0) * j / 12);
    h = Math.max(h, dir.s * (open - add(q.p, q.n, -th)[dir.a]));
  }
  return h;
}

// uitsparing als volume (in de ruimte van het maldeel), rand mg vrij: doorsneden langs de bocht, samen geloft
export function wandUitsparing(w, { margin, thick, undercut, up, extra }) {
  const [s0, s1, t0, t1] = binnen(w, margin, extra);
  const ns = Math.max(4, Math.ceil(w.N[0].slice(1).reduce((q, n, i) => q + Math.acos(Math.min(1, dot(n, w.N[0][i]))), 0) / (Math.PI / 16)));
  const nt = Math.max(2, Math.min(40, Math.ceil((t1 - t0) / 3)));
  const recht = (ps) => ps.every((p) => { const d = norm(add(ps[ps.length - 1], ps[0], -1)), q = add(p, ps[0], -1); return Math.hypot(...add(q, d, -dot(q, d))) < 0.005; });
  const lijnen = (ps) => (ps.alleRecht ? makeLine(ps[0], ps[ps.length - 1]) : makeBSplineApproximation([...ps], { tolerance: 0.005, degMax: 5, degMin: 3 }));
  const sec = Array.from({ length: ns + 1 }, (_, i) => {
    const s = s0 + (s1 - s0) * i / ns, voor = [], rug = [];
    for (let j = 0; j <= nt; j++) { const q = w.op(s, t0 + (t1 - t0) * j / nt); voor.push(add(q.p, q.n, 0.3)); }   // 0,3 mm in het gips: vlakken vallen nooit samen
    const a = w.rugRand(s, t0, -1, thick, undercut, up), b = w.rugRand(s, t1, 1, thick, undercut, up);
    for (let j = 0; j <= nt; j++) rug.push(w.rug(s, a + (b - a) * j / nt, thick));
    return [voor, rug.reverse()];
  });
  for (const k of [0, 1]) { const r = sec.every((q) => recht(q[k])); for (const q of sec) q[k].alleRecht = r; }
  const wires = sec.map(([v, r]) => assembleWire([lijnen(v), makeLine(v[v.length - 1], r[0]), lijnen(r), makeLine(r[r.length - 1], v[0])]));
  const vol = loft(wires, { ruled: false });
  if (!(Math.abs(measureVolume(vol)) > 1)) throw new Error('uitsparing mislukt');
  return vol;
}

// reliëfhoogte op (s, t): passend = beeld over de hele plaat, anders herhalen met een heel aantal per maldeel,
// zodat het patroon op de naad aansluit op het volgende deel
export function reliefOp(w, hm, { fit, tile, depth, vanafHoek }, [s0, s1, t0, t1]) {
  const f = sampler(hm, !fit);
  if (fit) return (s, t) => depth * f((s - s0) / (s1 - s0), (t - t0) / (t1 - t0));
  if (vanafHoek) return (s, t) => depth * f((s - s0) / tile, (t - t0) / (tile * hm.h / hm.w)); // vlakke plaat (siliconen): zie patternPlate
  const th = tile * hm.h / hm.w, nu = Math.max(1, Math.round(w.W / tile)), heel = w.H / th >= 0.75, nv = heel ? Math.max(1, Math.round(w.H / th)) : w.H / th;
  return (s, t) => depth * f(nu * s / w.W, nv * t / w.H);
}
// Uitlopend: volle diepte tot 45° van de losrichting, daarna afnemend tot nul op 80° (vlak bij de naad).
// Het reliëf staat haaks op de wand; wat dan nog zou haken krijgt een schuinere flank aan de naadkant.
const C45 = Math.SQRT1_2, C80 = 0.17;
function uitlopen(P, N, D, pull) {
  const nv = P.length, nu = P[0].length, lang = (a, b) => Math.hypot(...add(a, b, -1));
  for (let j = 1; j < nv - 1; j++) for (let i = 1; i < nu - 1; i++) {
    const n = N[j][i], c = Math.max(0, dot(n, pull)), af = add(add([0, 0, 0], n, c), pull, -1), l = Math.hypot(...af);   // af = langs de wand naar beneden
    let d = D[j][i] * Math.min(1, Math.max(0, (c - C80) / (C45 - C80)));
    // langs de rand van de plaat begint het reliëf niet steiler dan de losrichting
    if (d > 0 && l > 1e-3) for (const q of [P[j][0], P[j][nu - 1], P[0][i], P[nv - 1][i]]) {
      const a = lang(q, P[j][i]), k = dot(add(q, P[j][i], -1), af) / (a * l || 1);
      if (k > 0.05) d = Math.min(d, 0.85 * a / k * c / l);
    }
    D[j][i] = d;
  }
}
// Hoe diep elk punt van het oppervlak (raster van punten) in de schaduw ligt, gezien vanuit de losrichting (mm).
// ruim = aantal rastercellen dat een punt zijdelings onder een overhang mag liggen zonder mee te tellen
export function schaduw(X, pull, h = 0.15, start = 0, ruim = 0) {
  const ax = pull.findIndex((v) => Math.abs(v) > 0.5), sg = Math.sign(pull[ax]), [u, v] = [0, 1, 2].filter((k) => k !== ax);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const r of X) for (const p of r) { u0 = Math.min(u0, p[u]); u1 = Math.max(u1, p[u]); v0 = Math.min(v0, p[v]); v1 = Math.max(v1, p[v]); }
  u0 -= h * (1 + start); v0 -= h * (1 + start);
  const nu = Math.ceil((u1 - u0) / h) + 2, nv = Math.ceil((v1 - v0) / h) + 2, Z = new Float32Array(nu * nv).fill(-Infinity);
  const drie = (a, b, c) => {
    const x = [a, b, c].map((p) => (p[u] - u0) / h), y = [a, b, c].map((p) => (p[v] - v0) / h), z = [a, b, c].map((p) => sg * p[ax]);
    const den = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2]); if (Math.abs(den) < 1e-9) return;
    for (let i = Math.ceil(Math.min(...x)); i <= Math.max(...x); i++) for (let j = Math.ceil(Math.min(...y)); j <= Math.max(...y); j++) {
      const l0 = ((y[1] - y[2]) * (i - x[2]) + (x[2] - x[1]) * (j - y[2])) / den, l1 = ((y[2] - y[0]) * (i - x[2]) + (x[0] - x[2]) * (j - y[2])) / den, l2 = 1 - l0 - l1;
      if (l0 < 0 || l1 < 0 || l2 < 0) continue;
      const q = l0 * z[0] + l1 * z[1] + l2 * z[2]; if (q > Z[i * nv + j]) Z[i * nv + j] = q;
    }
  };
  for (let j = 0; j < X.length - 1; j++) for (let i = 0; i < X[0].length - 1; i++) { const [a, b, c, d] = [X[j][i], X[j][i + 1], X[j + 1][i + 1], X[j + 1][i]]; drie(a, b, c); drie(a, c, d); }
  return X.map((r) => r.map((p) => {
    const i = Math.floor((p[u] - u0) / h), j = Math.floor((p[v] - v0) / h);
    let m = Infinity;
    for (let a = Math.max(0, i - ruim); a <= Math.min(nu - 1, i + 1 + ruim); a++) for (let b = Math.max(0, j - ruim); b <= Math.min(nv - 1, j + 1 + ruim); b++) m = Math.min(m, Z[a * nv + b]);
    return Math.max(0, m - sg * p[ax]);
  }));
}

// stappen met een smal randje (0,05 mm) waar het reliëf op nul begint
const stappen = (a, b, d) => { const n = Math.max(2, Math.ceil((b - a) / d)); return [a, ...Array.from({ length: n + 1 }, (_, i) => a + 0.05 + (b - a - 0.1) * i / n), b]; };

// gesloten mesh tussen het reliëf (voor) en een grover raster (achter)
function schil(voor, achter) {
  const V = [], T = [], kop = (g, om) => {
    const o = V.length / 3, nx = g[0].length;
    for (const r of g) for (const p of r) V.push(...p);
    for (let j = 0; j < g.length - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = o + j * nx + i, b = a + 1, c = b + nx, d = a + nx;
      if (om) T.push(a, c, b, a, d, c); else T.push(a, b, c, a, c, d);
    }
    const ny = g.length, r = [[], [], [], []];   // onder, rechts, boven, links (rondgaand)
    for (let i = 0; i < nx; i++) { r[0].push(o + i); r[2].push(o + (ny - 1) * nx + nx - 1 - i); }
    for (let j = 0; j < ny; j++) { r[1].push(o + j * nx + nx - 1); r[3].push(o + (ny - 1 - j) * nx); }
    return r;
  };
  const A = kop(voor, false), B = kop(achter, true);
  for (let k = 0; k < 4; k++) {
    const a = A[k], b = B[k]; let i = 0, j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
      if (j >= b.length - 1 || (i < a.length - 1 && (i + 1) / (a.length - 1) <= (j + 1) / (b.length - 1))) { T.push(a[i], b[j], a[i + 1]); i++; }
      else { T.push(a[i], b[j], b[j + 1]); j++; }
    }
  }
  return withNormals({ vertices: new Float32Array(V), triangles: new Uint32Array(T) });
}

// hm = null: glad. pat = { fit, tile, depth, uitloop }
// voorkant van het reliëf. pull = losrichting bij uitlopend, null = overal even diep.
// glad = verplaatsing waar geen reliëf is; binnen = punten blijven binnen de wand (naast de naad zit een ander deel)
export function voorkant(w, hm, pat, box, pull, { max = 150000, glad = 0, binnen: klem = false } = {}) {
  const [s0, s1, t0, t1] = box, d = hm ? Math.max(0.25, Math.sqrt((s1 - s0) * (t1 - t0) / max)) : 2;
  const S = stappen(s0, s1, d), Q = stappen(t0, t1, d), h0 = hm ? reliefOp(w, hm, pat, box) : () => 0;
  // gemiddelde over de rastercel: geen trapjes op schuine en ronde randen
  const e = d / 3, h = (s, t) => { let q = 0; for (const a of [-e, 0, e]) for (const b of [-e, 0, e]) q += h0(Math.min(s1, Math.max(s0, s + a)), Math.min(t1, Math.max(t0, t + b))); return q / 9; };
  const P = [], N = [], D = Q.map((t, j) => {
    const r = S.map((s) => w.op(s, t)); P.push(r.map((q) => q.p)); N.push(r.map((q) => q.n));
    return S.map((s, i) => (i && j && i < S.length - 1 && j < Q.length - 1 ? h(s, t) : 0));
  });
  if (hm && pull) uitlopen(P, N, D, pull);
  let X = P.map((r, j) => r.map((p, i) => add(p, N[j][i], D[j][i])));
  if (klem) {
    const a = [0, 1, 2].map((k) => P.reduce((q, r) => r.reduce((m, p) => Math.min(m, p[k]), q), Infinity)), b = [0, 1, 2].map((k) => P.reduce((q, r) => r.reduce((m, p) => Math.max(m, p[k]), q), -Infinity));
    X = X.map((r) => r.map((p) => p.map((v, k) => (pull && Math.abs(pull[k]) > 0.5 ? v : Math.min(b[k], Math.max(a[k], v))))));
  }
  // wat in de schaduw ligt optillen; een opgetild punt kan zijn buren bedekken, dus enkele keren
  const op = X.map((r) => r.map(() => false));
  if (hm && pull) for (let keer = 0, diepst = 1; keer < 5 && diepst > 0.05; keer++) {
    const S = schaduw(X, pull, 0.15, keer * 0.23); diepst = 0;
    X = X.map((r, j) => r.map((p, i) => { const z = S[j][i]; if (z < 0.02) return p; diepst = Math.max(diepst, z); op[j][i] = true; return add(p, pull, z); }));
  }
  return X.map((r, j) => r.map((p, i) => (D[j][i] > 0.02 || op[j][i] || !glad ? p : add(P[j][i], N[j][i], glad))));
}

// losse gebogen plaat voor in de uitsparing van de siliconen mal (in de ruimte van het maldeel)
export function wandPlaat(w, hm, pat, { margin, clearance, thick, undercut, up, pull, extra }) {
  const box = binnen(w, margin + clearance, extra), voor = voorkant(w, hm, pat, box, pat?.uitloop === false ? null : pull);
  const nx = Math.max(8, Math.ceil((box[1] - box[0]) / 1.5)), ny = Math.max(4, Math.ceil((box[3] - box[2]) / 1.5));
  const kol = Array.from({ length: nx + 1 }, (_, i) => { const s = box[0] + (box[1] - box[0]) * i / nx; return [s, w.rugRand(s, box[2], -1, thick, undercut, up), w.rugRand(s, box[3], 1, thick, undercut, up)]; });
  const achter = Array.from({ length: ny + 1 }, (_, j) => kol.map(([s, a, b]) => w.rug(s, a + (b - a) * j / ny, thick)));
  return schil(voor, achter);
}

// reliëf op de kern van de printmal: gaat 0,6 mm de kern in, altijd uitlopend. Waar geen reliëf is ligt het
// 0,3 mm onder het kernvlak, zodat er geen twee vlakken samenvallen. pull = losrichting van de printmal
export function kernRelief(w, hm, pat, pull) {
  const box = [0, w.W, 0, w.H], voor = voorkant(w, hm, pat, box, pull, { max: 250000, glad: -0.3, binnen: true });
  const nx = Math.max(8, Math.ceil(w.W / 1.5)), ny = Math.max(4, Math.ceil(w.H / 1.5));
  const achter = Array.from({ length: ny + 1 }, (_, j) => Array.from({ length: nx + 1 }, (_, i) => { const q = w.op(w.W * i / nx, w.H * j / ny); return add(q.p, q.n, -0.6); }));
  return schil(voor, achter);
}

// voorbeeld op de vorm (stap 1). rand = vrije rand van de plaat [links, rechts, onder, boven]; zonder patroon een dun vlak als markering
export function vormRelief(w, hm, pat, pull, rand = GEEN_RAND) {
  const box = binnen(w, 0, rand), voor = voorkant(w, hm, pat, box, pat?.uitloop === false ? null : pull, { max: 150000, glad: hm ? -0.3 : 0.1 });
  const ny = voor.length, nx = voor[0].length, V = [], T = [];
  for (const r of voor) for (const p of r) V.push(...p);
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; T.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
  return withNormals({ vertices: new Float32Array(V), triangles: new Uint32Array(T) });
}

// Het vlak van de vorm rond een aangeklikt punt, begrensd door de snijvlakken. n = normaal bij het klikken (of null).
// Geeft { ok, wand, ids, up, pull, dir, plat, sleutel, n }.
export function vormVlak(vorm, seams, punt, n, floorOne = false) {
  const bb = vorm.boundingBox.bounds, cel = [0, 1, 2].map((a) => {
    const g = [bb[0][a] - 1, ...seams[a].filter((v) => v > bb[0][a] + 0.5 && v < bb[1][a] - 0.5).sort((x, y) => x - y), bb[1][a] + 1];
    let i = 0; while (i < g.length - 2 && g[i + 1] < punt[a]) i++;
    return { i, n: g.length - 1, van: g[i], tot: g[i + 1] };
  });
  const deel = vorm.clone().intersect(makeBox(cel.map((c) => c.van), cel.map((c) => c.tot))), faces = deel.faces;
  // snijkanten zijn geen wand van de vorm
  const snede = (f) => { if (f.geomType !== 'PLANE') return false; const c = f.pointOnSurface(0.5, 0.5).toTuple(), m = normaal(f); return cel.some((q, a) => Math.abs(m[a]) > 0.999 && (Math.abs(c[a] - q.van) < 0.01 || Math.abs(c[a] - q.tot) < 0.01)); };
  const v = makeVertex(punt), mag = faces.map((f) => !snede(f));
  let fi = -1, best = Infinity;
  faces.forEach((f, i) => {
    if (!mag[i]) return;
    const d = measureDistanceBetween(v, f); if (d >= best - 1e-4) return;
    if (n && f.geomType === 'PLANE' && dot(normaal(f), n) < 0.7) return;
    best = d; fi = i;
  });
  if (fi < 0) return { ok: false, msg: 'geen vlak' };
  const w = leesWand(deel, fi, null, (f) => !snede(f), -1);
  if (!w.ok) return w;
  const dir = losVanCel({ i: cel[0].i, j: cel[1].i, layer: cel[2].i, nx: cel[0].n, ny: cel[1].n, nz: cel[2].n, floorOne });
  const vast = dir ? wandLost(w.wand, dirVec(dir)) : '', pull = dir && !vast ? dirVec(dir) : null;
  const plat = faces[fi].geomType === 'PLANE';
  return { ...w, pull, vast, plat, zij: plat && vast === EVENWIJDIG, cel: cel.map((c) => c.i).join(), draai: cel[0].n > 1 && cel[1].n > 1 ? [0, 1, 2, 3] : cel[0].n > 1 || cel[1].n > 1 ? [0, 2] : [0], sleutel: [...cel.map((c) => c.i), ...[...w.ids].sort((a, b) => a - b)].join(), n: w.wand.op(w.wand.W / 2, w.wand.H / 2).n };
}
