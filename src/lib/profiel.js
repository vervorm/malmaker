// Vorm uit een profiel (Steven 1 jan 2027): een silhouet met sleeppunten zoals in Vase Studio, of een SVG.
// Roteren rond Z of extruderen langs Z. Een omtrek is { dicht, s: [stuk, ...] } in mm met y omhoog;
// een stuk is [x0,y0,x1,y1] (lijn) of [x0,y0,x1,y1,x2,y2,x3,y3] (kubische bézier). Geen DOM hier: draait ook in Node.
import { draw } from 'replicad';

const MIN = 5, MAX = 1000;
const HOEK = Math.cos((12 * Math.PI) / 180); // scherpere knik dan dit = hoek die je kan afronden
const van = (s) => [s[0], s[1]], tot = (s) => s.slice(-2);
const afst = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const rond = (v, n = 1e4) => Math.round(v * n) / n;
const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const keer = (s) => { const u = []; for (let i = s.length - 2; i >= 0; i -= 2) u.push(s[i], s[i + 1]); return u; };
const afbeelden = (s, f) => { const u = []; for (let i = 0; i < s.length; i += 2) u.push(...f(s[i], s[i + 1])); return u; };

export function puntOp(s, t) {
  if (s.length === 4) return mix(van(s), tot(s), t);
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]];
}
function splits(s, t) {
  const p = puntOp(s, t);
  if (s.length === 4) return [[...van(s), ...p], [...p, ...tot(s)]];
  const [A, B, C, D] = [0, 2, 4, 6].map((i) => [s[i], s[i + 1]]);
  const ab = mix(A, B, t), bc = mix(B, C, t), cd = mix(C, D, t), abc = mix(ab, bc, t), bcd = mix(bc, cd, t);
  return [[...A, ...ab, ...abc, ...p], [...p, ...bcd, ...cd, ...D]];
}
const lijnen = (s, n = 24) => (s.length === 4 ? [van(s), tot(s)] : Array.from({ length: n + 1 }, (_, i) => puntOp(s, i / n)));
export const polylijn = (segs) => { const n = Math.max(4, Math.min(24, Math.round(3000 / segs.length))); return segs.flatMap((s, i) => lijnen(s, n).slice(i ? 1 : 0)); };
// richting aan het begin of einde van een stuk (stuurpunten die samenvallen overslaan)
function richting(s, einde) {
  const q = einde ? keer(s) : s;
  for (let i = 2; i < q.length; i += 2) {
    const dx = q[i] - q[0], dy = q[i + 1] - q[1], l = Math.hypot(dx, dy);
    if (l > 1e-6) return einde ? [-dx / l, -dy / l] : [dx / l, dy / l];
  }
  return [0, 0];
}
export function kader(segs) {
  const P = polylijn(segs), x = P.map((p) => p[0]), y = P.map((p) => p[1]);
  const r = (f, v) => v.reduce((a, b) => f(a, b));
  return { x0: r(Math.min, x), x1: r(Math.max, x), y0: r(Math.min, y), y1: r(Math.max, y) };
}

// ---------- omtrekken opkuisen ----------
const recht = (s) => {
  if (s.length === 4) return true;
  const a = van(s), b = tot(s), l = afst(a, b);
  return l > 1e-9 && [2, 4].every((i) => Math.abs((s[i] - a[0]) * (b[1] - a[1]) - (s[i + 1] - a[1]) * (b[0] - a[0])) / l < 1e-3);
};
// lege stukken weg, rechte béziers worden lijnen, lijnen in elkaars verlengde worden één lijn
function kuis(segs, dicht) {
  const u = [];
  for (let s of segs) {
    if (u.length) s = [...tot(u[u.length - 1]), ...s.slice(2)];
    if (recht(s)) s = [...van(s), ...tot(s)];
    if (s.length === 4 ? afst(van(s), tot(s)) < 1e-3 : Math.max(...lijnen(s).map((p) => afst(p, van(s)))) < 1e-3) continue;
    const v = u[u.length - 1];
    if (v?.length === 4 && s.length === 4) {
      const a = richting(v), b = richting(s);
      if (a[0] * b[0] + a[1] * b[1] > 1 - 1e-8) { u[u.length - 1] = [...van(v), ...tot(s)]; continue; }
    }
    u.push(s);
  }
  if (dicht && u.length) {
    const a = van(u[0]), l = u[u.length - 1];
    if (afst(a, tot(l)) > 1e-2) u.push([...tot(l), ...a]); else u[u.length - 1] = [...l.slice(0, -2), ...a];
  }
  return u;
}
// losse stukken waarvan de uiteinden op elkaar liggen (typisch voor een export uit CAD) aan elkaar rijgen
export function rijg(omtrekken, tol = 0.02) {
  const klaar = [], open = [];
  for (const o of omtrekken) {
    if (!o.s.length) continue;
    (o.dicht || (o.s.length > 1 && afst(van(o.s[0]), tot(o.s[o.s.length - 1])) < tol) ? klaar : open).push(o.s);
  }
  const dicht = klaar.map((s) => ({ dicht: true, s }));
  while (open.length) {
    let c = open.shift(), door = true;
    while (door && afst(van(c[0]), tot(c[c.length - 1])) > tol) {
      door = false;
      for (let i = 0; i < open.length && !door; i++) {
        const q = open[i], om = q.slice().reverse().map(keer), a = van(c[0]), b = tot(c[c.length - 1]);
        for (const k of [q, om]) {
          if (afst(b, van(k[0])) < tol) { c = [...c, ...k]; door = true; } else if (afst(a, tot(k[k.length - 1])) < tol) { c = [...k, ...c]; door = true; }
          if (door) { open.splice(i, 1); break; }
        }
      }
    }
    dicht.push({ dicht: c.length > 1 && afst(van(c[0]), tot(c[c.length - 1])) < tol, s: c });
  }
  return dicht.map((o) => ({ dicht: o.dicht, s: kuis(o.s, o.dicht).map((s) => s.map((v) => rond(v))) })).filter((o) => o.s.length);
}
// bruikbare omtrekken, grootste eerst; een los horizontaal of verticaal lijntje is geen profiel
export function kiesOmtrekken(omtrekken, blad = null) {
  const isBlad = (k) => blad && Math.abs(k.x1 - k.x0 - blad[0]) < 0.01 * blad[0] && Math.abs(k.y1 - k.y0 - blad[1]) < 0.01 * blad[1];
  return rijg(omtrekken).map((o) => ({ o, k: kader(o.s) }))
    .filter(({ k }) => k.x1 - k.x0 > 0.05 && k.y1 - k.y0 > 0.05)
    .map((q) => ({ ...q, g: (q.k.x1 - q.k.x0) * (q.k.y1 - q.k.y0), b: isBlad(q.k) && q.o.s.length === 4 ? 1 : 0 }))
    .sort((p, q) => p.b - q.b || q.g - p.g).slice(0, 30).map((q) => q.o);
}

// ---------- vrij silhouet: breedte op elke hoogte, vloeiend door de punten (monotone spline, zoals in Vase Studio) ----------
export const VRIJ = [{ t: 0, s: 0.72 }, { t: 0.35, s: 1 }, { t: 0.78, s: 0.6 }, { t: 1, s: 0.74 }];
function hellingen(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1].s - p[i].s) / (p[i + 1].t - p[i].t));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], q = a * a + b * b;
    if (q > 9) { const k = 3 / Math.sqrt(q); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  return m;
}
// Een punt is { t, s } (de lijn loopt vanzelf vloeiend) of { t, s, in: [s, t], uit: [s, t], hoek } met eigen handvatten:
// in = naar het vorige punt, uit = naar het volgende. Ofwel alle punten hebben handvatten, ofwel geen enkel.
export const metHandvatten = (punten) => punten.every((p) => p.in && p.uit);
export function vastleggen(punten) {
  if (metHandvatten(punten)) return punten;
  const m = hellingen(punten), n = punten.length;
  return punten.map((p, i) => {
    const w = [i ? (p.t - punten[i - 1].t) / 3 : 0, i < n - 1 ? (punten[i + 1].t - p.t) / 3 : 0];
    return { t: p.t, s: p.s, in: [p.s - m[i] * w[0], p.t - w[0]], uit: [p.s + m[i] * w[1], p.t + w[1]] };
  });
}
// stukken in [halve breedte 0..1, hoogte 0..1]
export function vrijeLijn(punten) {
  if (metHandvatten(punten)) return punten.slice(1).map((q, i) => { const p = punten[i], s = [p.s, p.t, ...p.uit, ...q.in, q.s, q.t]; return recht(s) ? [p.s, p.t, q.s, q.t] : s; });
  const m = hellingen(punten);
  return punten.slice(1).map((q, i) => {
    const p = punten[i], w = (q.t - p.t) / 3;
    const s = [p.s, p.t, p.s + m[i] * w, p.t + w, q.s - m[i + 1] * w, q.t - w, q.s, q.t];
    return recht(s) ? [p.s, p.t, q.s, q.t] : s;
  });
}
export const breedteOp = (punten, t) => {
  const i = Math.max(0, Math.min(punten.length - 2, punten.findIndex((p) => p.t > t) - 1 + (t >= 1 ? punten.length : 0)));
  const m = hellingen(punten), p = punten[i], q = punten[i + 1], w = q.t - p.t, x = (t - p.t) / w;
  return puntOp([0, p.s, 0, p.s + (m[i] * w) / 3, 0, q.s - (m[i + 1] * w) / 3, 0, q.s], x)[1];
};
// echte grenzen van de lijn: een bocht kan voorbij de punten komen
function grenzen(segs) {
  const g = [[Infinity, -Infinity], [Infinity, -Infinity]];
  for (const s of segs) {
    const T = [0, 1];
    if (s.length === 8) for (const o of [0, 1]) {
      const [p, q, u, v] = [s[o], s[o + 2], s[o + 4], s[o + 6]], a = v - 3 * u + 3 * q - p, b = 2 * (u - 2 * q + p), c = q - p, D = b * b - 4 * a * c;
      if (Math.abs(a) < 1e-9) { if (Math.abs(b) > 1e-9) T.push(-c / b); } else if (D >= 0) T.push((-b + Math.sqrt(D)) / (2 * a), (-b - Math.sqrt(D)) / (2 * a));
    }
    for (const x of T) if (x >= 0 && x <= 1) puntOp(s, x).forEach((v, o) => { g[o][0] = Math.min(g[o][0], v); g[o][1] = Math.max(g[o][1], v); });
  }
  return g;
}
// breedste plaats van de lijn is altijd 1 en ze loopt van hoogte 0 tot 1, zodat Ø en hoogte de echte buitenmaten blijven
export function zetPunten(basis, punten, rand = basis.rand) {
  const [[, f], [t0, t1]] = grenzen(vrijeLijn(punten)), g = t1 - t0;
  const S = (s) => rond(s / f, 1e5), T = (t) => rond((t - t0) / g, 1e5);
  const P = punten.map((p) => ({ t: T(p.t), s: S(p.s), ...(p.in ? { in: [S(p.in[0]), T(p.in[1])], uit: [S(p.uit[0]), T(p.uit[1])] } : {}), ...(p.hoek ? { hoek: true } : {}) }));
  const over = Object.fromEntries(Object.entries(rand).filter(([k]) => k[0] !== 'p' || P[k.slice(1)]?.hoek));
  return { ...basis, punten: P, rand: over, maten: { ...basis.maten, b: klem(rond(basis.maten.b * f, 10)), h: klem(rond(basis.maten.h * g, 10)) } };
}

// ---------- punten bewerken; alles geeft nieuwe punten terug en laat de oude staan ----------
const MIN_GAT = 0.02, S_MIN = 0.05, S_MAX = 3;
const perkS = (s) => Math.min(S_MAX, Math.max(S_MIN, s));
const pos0 = (s) => Math.max(0, s); // een handvat voorbij de draaias zou de lijn erover kunnen trekken
export function verplaatsPunt(punten, i, { s, t }) {
  const p = punten[i], n = { ...p, s: perkS(s) };
  if (p.in) {
    const ds = n.s - p.s, dt = t - p.t;
    Object.assign(n, { t, in: [pos0(p.in[0] + ds), p.in[1] + dt], uit: [pos0(p.uit[0] + ds), p.uit[1] + dt] });
  } else if (i && i < punten.length - 1) n.t = Math.min(punten[i + 1].t - MIN_GAT, Math.max(punten[i - 1].t + MIN_GAT, t));
  return punten.map((q, j) => (j === i ? n : q));
}
// kant: 'in' of 'uit'. Bij een vloeiend punt draait het andere handvat mee en houdt het zijn lengte in mm.
export function zetHandvat(punten, i, kant, [s, t], maten) {
  const P = vastleggen(punten), p = P[i], n = { ...p, [kant]: [pos0(s), t] };
  if (!p.hoek && i && i < P.length - 1) {
    const ander = kant === 'in' ? 'uit' : 'in', fx = maten.b / 2, fy = maten.h;
    const d = [(n[kant][0] - p.s) * fx, (n[kant][1] - p.t) * fy], l = Math.hypot(...d);
    const o = Math.hypot((p[ander][0] - p.s) * fx, (p[ander][1] - p.t) * fy);
    if (l > 1e-6) {
      const ux = -d[0] / l / fx, k = ux < 0 ? Math.min(o, -p.s / ux) : o; // inkorten aan de as: richting blijft gelijk
      n[ander] = [pos0(p.s + ux * k), p.t - (d[1] / l / fy) * k];
    }
  }
  return P.map((q, j) => (j === i ? n : q));
}
export function zetHoek(punten, i, hoek, maten) {
  const P = vastleggen(punten).map((p) => ({ ...p })), p = P[i];
  if (hoek) { p.hoek = true; return P; }
  delete p.hoek;
  const fx = maten.b / 2, fy = maten.h, v = (q) => [(q[0] - p.s) * fx, (q[1] - p.t) * fy];
  const a = v(p.in), b = v(p.uit), A = v([P[i - 1].s, P[i - 1].t]), B = v([P[i + 1].s, P[i + 1].t]);
  // handvatten op een hoop krijgen opnieuw een derde van de afstand tot de buur
  const la = Math.hypot(...a) > 0.1 ? Math.hypot(...a) : Math.hypot(...A) / 3, lb = Math.hypot(...b) > 0.1 ? Math.hypot(...b) : Math.hypot(...B) / 3;
  const een = (q, r) => { const u = Math.hypot(...q) > 0.1 ? q : r, l = Math.hypot(...u) || 1; return [u[0] / l, u[1] / l]; };
  const ea = een(a, A), eb = een(b, B);
  let r = [eb[0] - ea[0], eb[1] - ea[1]], l = Math.hypot(...r);
  if (l < 1e-6) { r = [-ea[1], ea[0]]; l = 1; }
  p.uit = [pos0(p.s + ((r[0] / l) * lb) / fx), p.t + ((r[1] / l) * lb) / fy];
  return zetHandvat(P.map((q, j) => (j === i ? { ...q, in: [pos0(p.s - ((r[0] / l) * la) / fx), p.t - ((r[1] / l) * la) / fy] } : q)), i, 'uit', p.uit, maten);
}
const schuif = (rand, van, d) => Object.fromEntries(Object.entries(rand).flatMap(([k, r]) => {
  if (k[0] !== 'p') return [[k, r]];
  const j = Number(k.slice(1));
  return d < 0 && j === van ? [] : [[`p${j >= van ? j + d : j}`, r]];
}));
// punt op de lijn, het dichtst bij de aangeklikte plaats; null als daar al een punt ligt
export function voegPuntToe(b, { s, t }) {
  const P = b.punten, fx = b.maten.b / 2, fy = b.maten.h;
  let i, nieuw;
  if (!metHandvatten(P)) {
    if (t <= 0 || t >= 1 || P.some((p) => Math.abs(p.t - t) < MIN_GAT)) return null;
    i = P.findIndex((p) => p.t > t); nieuw = P.toSpliced(i, 0, { t, s: breedteOp(P, t) });
  } else {
    let best = { d: Infinity };
    vrijeLijn(P).forEach((_, j) => {
      const c = [P[j].s, P[j].t, ...P[j].uit, ...P[j + 1].in, P[j + 1].s, P[j + 1].t];
      for (let k = 1; k < 200; k++) { const q = puntOp(c, k / 200), d = Math.hypot((q[0] - s) * fx, (q[1] - t) * fy); if (d < best.d) best = { d, j, c, x: k / 200, q }; }
    });
    const { j, c, x, q } = best;
    if ([P[j], P[j + 1]].some((p) => Math.hypot((p.s - q[0]) * fx, (p.t - q[1]) * fy) < 0.5)) return null;
    const [l, r] = splits(c, x);
    i = j + 1;
    nieuw = P.map((p, k) => (k === j ? { ...p, uit: l.slice(2, 4) } : k === i ? { ...p, in: r.slice(4, 6) } : p)).toSpliced(i, 0, { s: q[0], t: q[1], in: l.slice(4, 6), uit: r.slice(2, 4) });
  }
  return { i, basis: zetPunten({ ...b, rand: {} }, nieuw, schuif(b.rand, i, 1)) };
}
export const wisPunt = (b, i) => zetPunten({ ...b, rand: {} }, b.punten.toSpliced(i, 1), schuif(b.rand, i, -1));
export function past(b) { try { omtrekVan(b); return true; } catch { return false; } }

// ---------- basis { id: 'profiel', bron, wijze, as, vast, keus, naam, omtrekken, punten, maten, rand } ----------
const klem = (v) => Math.min(MAX, Math.max(MIN, v));
export const wijzeVan = (b) => (b.bron === 'svg' ? b.wijze : 'roteren');
export const nieuwVrij = () => ({ id: 'profiel', bron: 'vrij', wijze: 'roteren', as: 'midden', vast: true, keus: 0, naam: '', omtrekken: [], punten: VRIJ.map((p) => ({ ...p })), maten: { b: 90, a: 0, h: 140 }, rand: {} });
export function profielMaten(b) {
  if (wijzeVan(b) === 'extruderen') return [['x', 'Breedte X'], ['y', 'Diepte Y'], ['z', 'Hoogte Z']];
  return [['b', 'Ø'], ...(b.bron === 'svg' && b.as !== 'midden' ? [['a', 'Afstand tot as']] : []), ['h', 'Hoogte Z']];
}
// eigen maten uit de tekening
function eigenMaten(b) {
  const k = kader(b.omtrekken[b.keus].s), w = k.x1 - k.x0, h = k.y1 - k.y0;
  const schaal = (...v) => { const g = Math.max(...v), l = Math.min(...v); return g > MAX ? MAX / g : l < MIN ? Math.min(MIN / l, MAX / g) : 1; };
  const d = b.as === 'midden' ? w : 2 * w, f = schaal(d, h), e = schaal(w, h);
  return { b: klem(rond(d * f, 100)), a: 0, h: klem(rond(h * f, 100)), x: klem(rond(w * e, 100)), y: klem(rond(h * e, 100)), z: b.maten?.z || 70 };
}
const symmetrisch = (o) => {
  const k = kader(o.s), P = polylijn(o.s), c = k.x0 + k.x1, tol = 0.01 * Math.max(k.x1 - k.x0, k.y1 - k.y0);
  const naar = (p) => Math.min(...P.slice(1).map((q, i) => opStuk(p, P[i], q)));
  return P.every((p) => naar([c - p[0], p[1]]) < tol);
};
function opStuk(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}
// waar ligt de draaias? een symmetrisch silhouet: midden; anders de kant met de rechte staande lijn of het open uiteinde
export function raadAs(o) {
  if (symmetrisch(o)) return 'midden';
  const k = kader(o.s), tol = 0.005 * (k.x1 - k.x0), kant = { links: k.x0, rechts: k.x1 };
  const score = (x) => (o.dicht
    ? o.s.filter((s) => s.length === 4 && Math.abs(s[0] - x) < tol && Math.abs(s[2] - x) < tol).reduce((t, s) => t + Math.abs(s[3] - s[1]), 0)
    : [van(o.s[0]), tot(o.s[o.s.length - 1])].filter((p) => Math.abs(p[0] - x) < tol).length);
  return score(kant.rechts) > score(kant.links) ? 'rechts' : 'links';
}
export function profielUitSvg(omtrekken, naam, vorige = null) {
  const b = { ...nieuwVrij(), ...(vorige ? { punten: vorige.punten } : {}), bron: 'svg', naam, omtrekken };
  return wijzigProfiel(b, { keus: 0, as: raadAs(omtrekken[0]) });
}
// andere omtrek, as, bron of wijze: maten uit de tekening en afrondingen die niet meer passen weg
export function wijzigProfiel(b, d) {
  const n = { ...b, ...d };
  if (d.bron && d.bron !== b.bron) { // heen en weer wisselen houdt de maten en afrondingen van elke bron
    n.stand = { ...b.stand, [b.bron]: { maten: b.maten, rand: b.rand } }; n.rand = {};
    if (n.stand[d.bron]) return { ...n, ...n.stand[d.bron] };
  }
  if (d.keus !== undefined || d.as !== undefined || (d.bron === 'svg' && b.bron !== 'svg')) {
    n.maten = eigenMaten(n); n.rand = {};
  } else if (d.bron === 'vrij' && b.bron !== 'vrij') n.maten = nieuwVrij().maten;
  return n;
}
export function zetProfielMaat(b, k, v) {
  const m = { ...b.maten }, oud = m[k], f = v / oud;
  if (!(k === 'a' ? v >= 0 && v <= MAX / 2 : v >= MIN && v <= MAX)) return null;
  if (k === 'a') m.b = rond(m.b + 2 * (v - oud), 100); // de tekening zelf houdt haar maat
  else if (b.bron === 'svg' && b.vast && k !== 'z') for (const q of ['b', 'a', 'h'].includes(k) ? ['b', 'a', 'h'] : ['x', 'y']) m[q] = rond(m[q] * f, 100);
  m[k] = v;
  return profielMaten(b).every(([q]) => (q === 'a' ? m.a < m.b / 2 : m[q] >= MIN && m[q] <= MAX)) ? m : null;
}
export function leesProfiel(b) {
  const uit = nieuwVrij(), getal = (v) => typeof v === 'number' && Number.isFinite(v);
  const paar = (v) => Array.isArray(v) && v.length === 2 && v.every(getal) && v[0] >= 0;
  const H = Array.isArray(b.punten) ? b.punten : [];
  const P = H.filter((p) => getal(p?.t) && getal(p?.s) && p.s > 0 && p.t >= 0 && p.t <= 1).sort((p, q) => p.t - q.t);
  if (P.length > 1 && P[0].t === 0 && P[P.length - 1].t === 1 && P.every((p, i) => !i || p.t > P[i - 1].t)) uit.punten = P.map(({ t, s }) => ({ t, s }));
  if (H.length > 1 && H.every((p) => getal(p?.t) && getal(p?.s) && p.s > 0 && paar(p.in) && paar(p.uit))) { // eigen handvatten: volgorde van de punten telt, niet de hoogte
    const eigen = H.map((p) => ({ t: p.t, s: p.s, in: [...p.in], uit: [...p.uit], ...(p.hoek ? { hoek: true } : {}) }));
    if (past({ ...uit, punten: eigen })) uit.punten = eigen;
  }
  uit.omtrekken = (Array.isArray(b.omtrekken) ? b.omtrekken : []).filter((o) => Array.isArray(o?.s) && o.s.length && o.s.every((s) => Array.isArray(s) && (s.length === 4 || s.length === 8) && s.every(getal))).map((o) => ({ dicht: !!o.dicht, s: o.s }));
  uit.naam = typeof b.naam === 'string' ? b.naam : '';
  if (b.bron === 'svg' && !uit.omtrekken.length) return null;
  if (b.bron === 'svg') {
    uit.bron = 'svg'; uit.keus = uit.omtrekken[b.keus] ? b.keus : 0;
    uit.wijze = b.wijze === 'extruderen' ? 'extruderen' : 'roteren';
    uit.as = ['links', 'midden', 'rechts'].includes(b.as) ? b.as : 'midden'; uit.vast = b.vast !== false;
    uit.maten = eigenMaten(uit);
  }
  for (const k of Object.keys(uit.maten)) { const v = Number(b.maten?.[k]); if (k === 'a' ? v >= 0 : v >= MIN && v <= MAX) uit.maten[k] = v; }
  if (uit.maten.a >= uit.maten.b / 2) uit.maten.a = 0;
  return uit;
}

// ---------- omtrek op maat ----------
const AS_FOUT = 'Het profiel past niet bij deze as';
// het deel rechts van x = 0
function rechterhelft(segs) {
  const delen = [[]];
  for (const s of segs) {
    const T = [0];
    const X = (t) => puntOp(s, t)[0];
    const n = s.length === 4 ? 1 : 64;
    for (let i = 0; i < n; i++) {
      let a = i / n, b = (i + 1) / n;
      const fa = X(a), fb = X(b);
      if (fa * fb >= 0) { if (Math.abs(fa) < 1e-9 && i) T.push(a); continue; }
      for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (X(m) * fa > 0) a = m; else b = m; }
      T.push((a + b) / 2);
    }
    T.push(1);
    let rest = s, t0 = 0;
    for (let i = 1; i < T.length; i++) {
      let st = rest;
      if (T[i] < 1) [st, rest] = splits(rest, (T[i] - t0) / (1 - t0));
      const mid = X((t0 + T[i]) / 2); t0 = T[i];
      if (mid > 1e-6) delen[delen.length - 1].push(st); else if (delen[delen.length - 1].length) delen.push([]);
    }
  }
  return delen.filter((d) => d.length);
}
const opAs = (p) => Math.abs(p[0]) < 1e-3;
// gesloten omtrek in mm: [straal, z] bij roteren, [x, y] bij extruderen
const gemaakt = new Map();
export function omtrekVan(b) {
  const sleutel = JSON.stringify([b.bron, wijzeVan(b), b.as, b.keus, b.maten, b.bron === 'svg' ? b.omtrekken[b.keus] : b.punten]);
  if (!gemaakt.has(sleutel)) { if (gemaakt.size > 20) gemaakt.clear(); gemaakt.set(sleutel, bouwOmtrek(b)); }
  return gemaakt.get(sleutel);
}
function bouwOmtrek(b) {
  const m = b.maten;
  let segs;
  if (b.bron !== 'svg') segs = vrijeLijn(b.punten).map((s) => afbeelden(s, (x, y) => [(x * m.b) / 2, y * m.h]));
  else {
    const o = b.omtrekken[b.keus], k = kader(o.s);
    if (b.wijze === 'extruderen') {
      const c = (k.x0 + k.x1) / 2, d = (k.y0 + k.y1) / 2, fx = m.x / (k.x1 - k.x0), fy = m.y / (k.y1 - k.y0);
      segs = kuis(o.s.map((s) => afbeelden(s, (x, y) => [(x - c) * fx, (y - d) * fy])), true);
      kijkNa(segs); return segs;
    }
    const as = b.as === 'links' ? k.x0 : b.as === 'rechts' ? k.x1 : (k.x0 + k.x1) / 2, t = b.as === 'rechts' ? -1 : 1;
    const a = b.as === 'midden' ? 0 : m.a, w = b.as === 'midden' ? (k.x1 - k.x0) / 2 : k.x1 - k.x0;
    segs = o.s.map((s) => afbeelden(s, (x, y) => [t * (x - as), y - k.y0]));
    if (b.as === 'midden') {
      const d = rijg(rechterhelft(segs).map((s) => ({ dicht: false, s })));
      if (d.length !== 1) throw new Error(AS_FOUT);
      segs = d[0].s;
    }
    segs = segs.map((s) => afbeelden(s, (x, y) => [a + (x * (m.b / 2 - a)) / w, (y * m.h) / (k.y1 - k.y0)]));
  }
  // open lijn: sluiten langs de as
  const p = van(segs[0]), q = tot(segs[segs.length - 1]);
  if (afst(p, q) > 1e-2) {
    if (p[1] > q[1]) { segs = segs.slice().reverse().map(keer); p.splice(0, 2, ...van(segs[0])); q.splice(0, 2, ...tot(segs[segs.length - 1])); }
    for (const e of [[0, q[1]], [0, p[1]], p]) { const l = tot(segs[segs.length - 1]); if (afst(l, e) > 1e-3) segs.push([...l, ...e]); }
  }
  segs = kuis(segs.map((s) => afbeelden(s, (x, y) => [Math.abs(x) < 1e-3 ? 0 : x, y])), true);
  kijkNa(segs); return segs;
}
// een omtrek die zichzelf kruist geeft geen volume
function kijkNa(segs) {
  if (segs.length > 800) throw new Error(`Het profiel heeft te veel punten (${segs.length})`);
  const P = polylijn(segs), n = P.length - 1;
  const z = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let opp = 0;
  for (let i = 0; i < n; i++) {
    opp += (P[i][0] * P[i + 1][1] - P[i + 1][0] * P[i][1]) / 2;
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const a = P[i], b = P[i + 1], c = P[j], d = P[j + 1];
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])) continue;
      if (z(a, b, c) * z(a, b, d) < -1e-9 && z(c, d, a) * z(c, d, b) < -1e-9) throw new Error('Het profiel kruist zichzelf');
    }
  }
  if (Math.abs(opp) < 1) throw new Error('Het profiel omsluit geen oppervlak');
}

// ---------- hoeken en randen ----------
// scherpe hoekpunten (index van het stuk dat er begint) en de vloeiende stukken ertussen
function delen(segs) {
  const n = segs.length, hoek = [];
  segs.forEach((s, i) => { const a = richting(segs[(i + n - 1) % n], true), c = richting(s); if (a[0] * c[0] + a[1] * c[1] < HOEK) hoek.push(i); });
  const ketting = []; // per stuk: index van de ketting (= hoek waar ze begint)
  let nu = hoek.length ? hoek[hoek.length - 1] : 0;
  for (let i = 0; i < n; i++) { if (hoek.includes(i)) nu = i; ketting[i] = nu; }
  return { hoek, ketting };
}
// vrij silhouet: onder en boven zijn het eerste en laatste punt, een hoek ertussen is p + nummer van het punt
function draaiKey(b, segs, i) {
  if (b.bron === 'svg') return `r${i}`;
  const d = b.punten.map((p) => afst(van(segs[i]), [(p.s * b.maten.b) / 2, p.t * b.maten.h])), j = d.indexOf(Math.min(...d));
  return j === 0 ? 'onder' : j === d.length - 1 ? 'boven' : `p${j}`;
}
export function profielRanden(b) {
  let segs; try { segs = omtrekVan(b); } catch { return []; }
  const { hoek, ketting } = delen(segs), uit = [], n = segs.length;
  if (wijzeVan(b) === 'roteren') {
    for (const i of hoek) {
      const [r, z] = van(segs[i]);
      if (r < 1e-2) continue;
      uit.push({ key: draaiKey(b, segs, i), i, stukken: [(i + n - 1) % n, i], pts: Array.from({ length: 97 }, (_, k) => [r * Math.cos((k * Math.PI) / 48), r * Math.sin((k * Math.PI) / 48), z]) });
    }
    return uit;
  }
  const h = b.maten.z;
  for (const k of [...new Set(ketting)]) {
    const st = [...ketting.keys()].filter((i) => ketting[i] === k).sort((p, q) => ((p - k + n) % n) - ((q - k + n) % n));
    const P = polylijn(st.map((i) => segs[i]));
    for (const [nm, z] of [['onder', 0], ['boven', h]]) uit.push({ key: `${nm}${k}`, kap: nm, stukken: st, pts: P.map((p) => [...p, z]) });
  }
  for (const i of hoek) uit.push({ key: `s${i}`, i, stukken: [(i + n - 1) % n, i], pts: [[...van(segs[i]), 0], [...van(segs[i]), h]] });
  return uit;
}
const totStuk = (p, s) => { const L = lijnen(s, 48); let d = Infinity; for (let i = 1; i < L.length; i++) d = Math.min(d, opStuk(p, L[i - 1], L[i])); return d; };
// zonderAs: de lijn op de draaias is geen vlak van de vorm
const dichtste = (p, segs, zonderAs = false) => segs.reduce((m, s, i) => { const d = zonderAs && s[0] === 0 && tot(s)[0] === 0 ? Infinity : totStuk(p, s); return d < m.d ? { d, i } : m; }, { d: Infinity, i: -1 });
// aangeklikt punt → alle randen van dat vlak, of de afgeronde rand zelf
export function profielRandenBijPunt(b, [x, y, z]) {
  const segs = omtrekVan(b), R = profielRanden(b), { ketting } = delen(segs), draai = wijzeVan(b) === 'roteren';
  const p = draai ? [Math.hypot(x, y), z] : [x, y], zij = dichtste(p, segs, draai);
  const kap = draai ? null : [['onder', Math.abs(z)], ['boven', Math.abs(b.maten.z - z)]].sort((q, r) => q[1] - r[1])[0];
  if (Math.min(zij.d, kap ? kap[1] : Infinity) > 0.3) {
    const d = (r) => (r.i !== undefined ? afst(p, van(segs[r.i])) : Math.hypot(Math.min(...r.stukken.map((i) => totStuk(p, segs[i]))), r.kap === 'onder' ? z : b.maten.z - z));
    const op = R.filter((r) => b.rand[r.key]).sort((q, r) => d(q) - d(r))[0];
    if (op) return [op.key];
  }
  if (kap && kap[1] < zij.d) return R.filter((r) => r.kap === kap[0]).map((r) => r.key);
  const k = ketting[zij.i];
  return R.filter((r) => r.stukken.some((i) => ketting[i] === k)).map((r) => r.key);
}

// ---------- vorm ----------
// bézier die een cirkelboog is (zo schrijven de meeste tekenprogramma's ronde hoeken): echte boog
function isBoog(s) {
  if (s.length === 4) return false;
  const [a, b, c] = [0, 0.5, 1].map((t) => puntOp(s, t)), d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-6) return false;
  const q = (p) => p[0] * p[0] + p[1] * p[1];
  const o = [(q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d];
  const r = afst(o, a);
  return r < 1e4 && [0.15, 0.3, 0.7, 0.85].every((t) => Math.abs(afst(o, puntOp(s, t)) - r) < Math.max(4e-4 * r, 1e-3));
}
export function profielScherp(b) {
  const segs = omtrekVan(b);
  let pen = draw(van(segs[0]));
  for (const s of segs) {
    if (s.length === 4) pen = pen.lineTo(tot(s));
    else if (isBoog(s)) pen = pen.threePointsArcTo(tot(s), puntOp(s, 0.5));
    else pen = pen.cubicBezierCurveTo(tot(s), [s[2], s[3]], [s[4], s[5]]);
  }
  const t = pen.close();
  return wijzeVan(b) === 'roteren' ? t.sketchOnPlane('XZ').revolve([0, 0, 1]) : t.sketchOnPlane('XY').extrude(b.maten.z);
}
// straal voor een rand van de OpenCascade-vorm, of null
export function profielStraal(b) {
  const segs = omtrekVan(b), R = profielRanden(b).filter((r) => b.rand[r.key]), { hoek, ketting } = delen(segs);
  const bij = (key) => (R.some((r) => r.key === key) ? b.rand[key] : null);
  const hoekBij = (p) => hoek.find((i) => afst(p, van(segs[i])) < 5e-3);
  if (wijzeVan(b) === 'roteren') return (e) => {
    if (e.geomType !== 'CIRCLE') return null;
    const p = e.pointAt(0.3).toTuple(), i = hoekBij([Math.hypot(p[0], p[1]), p[2]]);
    return i === undefined ? null : bij(draaiKey(b, segs, i));
  };
  return (e) => {
    const p = e.pointAt(0.2).toTuple(), q = e.pointAt(0.8).toTuple(), m = e.pointAt(0.5).toTuple();
    if (Math.abs(p[2] - q[2]) > 1e-3) { const i = hoekBij(m); return i === undefined ? null : bij(`s${i}`); }
    return bij(`${m[2] < b.maten.z / 2 ? 'onder' : 'boven'}${ketting[dichtste(m, segs).i]}`);
  };
}
// omtrek om te tonen in het paneel: polylijnen in mm
export function profielBeeld(b) {
  const P = polylijn(omtrekVan(b));
  return wijzeVan(b) === 'roteren' ? [P, P.map(([x, y]) => [-x, y])] : [P];
}
