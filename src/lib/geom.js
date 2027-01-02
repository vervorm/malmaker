// Kern van de malmaker: vorm analyseren, verlengen, maldelen en locks genereren.
// Draait zowel in de browser als in Node (tests). Vereist dat setOC() al gebeurd is.
import {
  makeBox, makeCylinder, makeSphere, measureVolume, measureArea, makeCompound,
  measureDistanceBetween, basicFaceExtrusion, draw, Vector, getOC, cast, makeFace, Plane,
} from 'replicad';
import { castAnalysis } from './mother.js';

export const AXES = ['x', 'y', 'z'];
const EPS = 1e-6;

// ---------- hulpfuncties ----------
export function bounds(shape) {
  const [[x0, y0, z0], [x1, y1, z1]] = shape.boundingBox.bounds;
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}
const r1 = (v) => Math.round(v * 10) / 10;
function boxAlong(axis, a, b, bb, pad = 1) {
  const lo = bb.min.map((v) => v - pad), hi = bb.max.map((v) => v + pad);
  lo[axis] = a; hi[axis] = b;
  return makeBox(lo, hi);
}
export function solidsOf(shape) {
  if (!shape) return [];
  try { const s = shape.solids; return s.length ? s : []; } catch { return []; }
}
function safeVol(s) { try { return measureVolume(s); } catch { return 0; } }

// ---------- analyse ----------
// Zoekt per as de zones waar de vorm prismatisch is (doorsnede constant),
// op basis van de normalen per vlak in de mesh.
export const MIN_ZONE = 3; // mm: smallere rechte stukken worden niet voorgesteld

// Normalen van een vlak bemonsteren (ook kleine sliver-vlakjes die de mesh mist).
function faceNormals(f) {
  const out = [];
  if (f.geomType === 'PLANE') { out.push(f.normalAt().toTuple()); return out; }
  for (const u of [0.02, 0.35, 0.65, 0.98]) for (const v of [0.02, 0.35, 0.65, 0.98]) {
    try { out.push(f.normalAt(f.pointOnSurface(u, v)).toTuple()); } catch { /* */ }
  }
  return out;
}

export function analyzeShape(shape) {
  const bb = bounds(shape);
  const mesh = shape.mesh({ tolerance: 0.2, angularTolerance: 0.2 });
  const faces = shape.faces.map((f) => {
    const [mn, mx] = f.boundingBox.bounds;
    return { lo: mn, hi: mx, normals: faceNormals(f) };
  });
  const axes = [0, 1, 2].map((a) => {
    const blocked = [];
    for (const f of faces) {
      const prism = f.normals.every((n) => Math.abs(n[a]) < 0.01);
      if (!prism) blocked.push([f.lo[a], f.hi[a]]);
    }
    blocked.sort((p, q) => p[0] - q[0]);
    const zones = [];
    let cur = bb.min[a];
    for (const [lo, hi] of blocked) {
      if (lo - cur > MIN_ZONE) zones.push([r1(cur), r1(lo)]);
      cur = Math.max(cur, hi);
    }
    if (bb.max[a] - cur > MIN_ZONE) zones.push([r1(cur), r1(bb.max[a])]);
    return { axis: a, min: bb.min[a], max: bb.max[a], zones };
  });
  return { bb, axes, mesh };
}

// Snappunten uit de B-rep: hoekpunten, middens van randen en middelpunten van bogen.
export function snapPoints(shape) {
  const pts = [];
  const seen = new Set();
  const add = (p, kind) => {
    const k = p.map((v) => Math.round(v * 100)).join(',');
    if (seen.has(k)) return; seen.add(k); pts.push({ p: p.map((v) => Math.round(v * 1000) / 1000), kind });
  };
  for (const e of shape.edges) {
    try {
      const a = e.startPoint.toTuple(), b = e.endPoint.toTuple(), m = e.pointAt(0.5).toTuple();
      add(a, 'hoekpunt'); add(b, 'hoekpunt');
      if (e.geomType === 'CIRCLE') {
        const q = e.pointAt(0.25).toTuple();
        const c = circumcenter(a, m, q) || circumcenter(a, q, e.pointAt(0.75).toTuple());
        if (c) add(c, 'middelpunt');
        add(m, 'midden rand');
      } else add(m, 'midden rand');
    } catch { /* */ }
  }
  return pts;
}
function circumcenter(a, b, c) {
  const ab = b.map((v, i) => v - a[i]), ac = c.map((v, i) => v - a[i]);
  const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
  const n2 = n[0] ** 2 + n[1] ** 2 + n[2] ** 2;
  if (n2 < 1e-9) return null;
  const ab2 = ab.reduce((s, v) => s + v * v, 0), ac2 = ac.reduce((s, v) => s + v * v, 0);
  const t1 = [n[1] * ab[2] - n[2] * ab[1], n[2] * ab[0] - n[0] * ab[2], n[0] * ab[1] - n[1] * ab[0]]; // n x ab
  const t2 = [ac[1] * n[2] - ac[2] * n[1], ac[2] * n[0] - ac[0] * n[2], ac[0] * n[1] - ac[1] * n[0]]; // ac x n
  return a.map((v, i) => v + (ab2 * t2[i] + ac2 * t1[i]) / (2 * n2));
}

// Oppervlakte van de doorsnede in vlak axis=pos (via een dunne schijf).
export function sectionArea(shape, axis, pos, t = 0.05) {
  const bb = bounds(shape);
  const slab = boxAlong(axis, pos - t / 2, pos + t / 2, bb, 5);
  const v = safeVol(shape.clone().intersect(slab));
  return v / t;
}

// Een snijvlak is geldig als de wand het vlak loodrecht kruist:
// de doorsnede verandert dan niet (eerste orde) rond het vlak.
export function checkPlane(shape, axis, pos) {
  const d = 0.5;
  const a0 = sectionArea(shape, axis, pos);
  if (a0 < 1) return { valid: false, area: a0, reason: 'vlak raakt de vorm niet' };
  const am = sectionArea(shape, axis, pos - d), ap = sectionArea(shape, axis, pos + d);
  const dev = Math.max(Math.abs(am - a0), Math.abs(ap - a0)) / a0;
  return { valid: dev < 0.004, area: a0, dev,
    reason: dev < 0.004 ? 'wand loodrecht op het vlak' : `wand niet loodrecht (${(dev * 100).toFixed(1)}% verschil)` };
}

// Voorstellen voor snijvlakken per as: prismatische zones en het midden van de vorm.
export function suggestPlanes(shape, analysis) {
  return analysis.axes.map((ax) => {
    const out = [];
    for (const [a, b] of ax.zones) {
      out.push({ kind: 'zone', zone: [a, b], cut: r1((a + b) / 2), valid: true,
        label: `zone ${a} … ${b} (${r1(b - a)} mm recht)` });
    }
    const mid = r1((ax.min + ax.max) / 2);
    const inZone = ax.zones.some(([a, b]) => mid >= a - EPS && mid <= b + EPS);
    if (!inZone) {
      const chk = checkPlane(shape, ax.axis, mid);
      out.push({ kind: 'plane', zone: [mid, mid], cut: mid, valid: chk.valid,
        label: `vlak door het midden (${mid})${chk.valid ? '' : ' – ' + chk.reason}` });
    }
    return out;
  });
}

// ---------- verlengen ----------
// Knip de vorm open in vlak axis=pos en voeg een recht stuk van lengte L toe.
export function stretch(shape, axis, pos, L) {
  if (!L) return shape;
  const bb = bounds(shape);
  const total = safeVol(shape);
  const lo = shape.clone().intersect(boxAlong(axis, bb.min[axis] - 1, pos, bb, 2));
  let hi = shape.clone().intersect(boxAlong(axis, pos, bb.max[axis] + 1, bb, 2));
  const vl = safeVol(lo);
  if (Math.abs(vl + safeVol(hi) - total) > total * 1e-3) {
    // OpenCascade faalt soms bij heel kleine vlakjes: probeer het andere stuk via aftrekken
    hi = shape.clone().cut(boxAlong(axis, bb.min[axis] - 1, pos, bb, 2));
    if (Math.abs(vl + safeVol(hi) - total) > total * 1e-3) {
      throw new Error(`OpenCascade kon de vorm niet snijden op ${'xyz'[axis]} = ${pos}. Kies een snijvlak iets verderop.`);
    }
  }
  const dir = [0, 0, 0]; dir[axis] = 1;
  const capFaces = hi.faces.filter((f) => {
    if (f.geomType !== 'PLANE') return false;
    const c = f.center.toTuple();
    if (Math.abs(c[axis] - pos) > 1e-3) return false;
    const n = f.normalAt().toTuple();
    return Math.abs(Math.abs(n[axis]) - 1) < 1e-6;
  });
  if (!capFaces.length) throw new Error(`geen doorsnede gevonden in het snijvlak ${'xyz'[axis]} = ${pos}`);
  const move = [0, 0, 0]; move[axis] = L;
  let res = lo.fuse(hi.translate(move));
  const vec = new Vector(move);
  for (const f of capFaces) res = res.fuse(basicFaceExtrusion(f, vec));
  try { res = res.simplify(); } catch { /* ok */ }
  return res;
}

// Dupliceer het stuk tussen a en b n keer (ingevoegd achter b). Werkt ook als dat stuk niet prismatisch is.
export function duplicate(shape, axis, a, b, n) {
  if (!n) return shape;
  const bb = bounds(shape);
  const total = safeVol(shape);
  const lo = shape.clone().intersect(boxAlong(axis, bb.min[axis] - 1, b, bb, 2));
  const hi = shape.clone().intersect(boxAlong(axis, b, bb.max[axis] + 1, bb, 2));
  const mid = shape.clone().intersect(boxAlong(axis, a, b, bb, 2));
  if (Math.abs(safeVol(lo) + safeVol(hi) - total) > total * 1e-3 || safeVol(mid) <= 0) {
    throw new Error(`OpenCascade kon de vorm niet snijden tussen ${'xyz'[axis]} = ${a} en ${b}. Verschuif een snijvlak iets.`);
  }
  const L = b - a;
  const mv = (d) => { const v = [0, 0, 0]; v[axis] = d; return v; };
  let res = lo;
  for (let k = 1; k <= n; k++) res = res.fuse(mid.clone().translate(mv(k * L)));
  res = res.fuse(hi.translate(mv(n * L)));
  try { res = res.simplify(); } catch { /* ok */ }
  return res;
}

// Verschil in doorsnede tussen twee vlakken (0 = gelijk): bij dupliceren moet dat ~0 zijn, anders ontstaat een trede.
export function sectionDiff(shape, axis, a, b) {
  const bb = bounds(shape);
  const slab = (x) => safeVol(shape.clone().intersect(boxAlong(axis, x - 0.05, x + 0.05, bb, 2)));
  const A = slab(a), B = slab(b);
  return Math.abs(A - B) / Math.max(A, B, 1e-9);
}

// Plan per as. Eén snijvlak: herhalen = recht stuk van 'raster' invoegen in dat vlak.
// Twee of meer snijvlakken: herhalen = de ruimte tussen twee vlakken dupliceren (count op het eerste vlak).
export function axisPlan(cfg) {
  const R = cfg.raster;
  const planes = (cfg.planes || []).slice().sort((p, q) => p.pos - q.pos);
  const multi = planes.length >= 2;
  const ins = [];
  if (!multi) {
    for (const p of planes) if (p.count > 0) ins.push({ kind: 'stretch', at: p.pos, L: p.count * R, cut: p.pos, count: p.count, raster: R });
  } else {
    for (let k = 0; k < planes.length - 1; k++) {
      const a = planes[k].pos, b = planes[k + 1].pos;
      if (planes[k].count > 0 && b - a > EPS) ins.push({ kind: 'dup', at: b, a, b, n: planes[k].count, L: planes[k].count * (b - a) });
    }
  }
  const shift = (x, incl) => ins.reduce((t, q) => t + ((incl ? q.at <= x + EPS : q.at < x - EPS) ? q.L : 0), 0);
  const out = [];
  let zoneRaster = false;
  if (cfg.zone && !multi) {
    const [a, b] = cfg.zone;
    const a2 = a + shift(a, false), b2 = b + shift(b, true);
    const W = b2 - a2;
    const n = Math.floor(W / R + 1e-6);
    if (n > 0) {
      zoneRaster = true;
      const rest = W - n * R;
      const start = cfg.align === 'begin' ? a2 : cfg.align === 'einde' ? a2 + rest : a2 + rest / 2;
      for (let i = 0; i <= n; i++) out.push(r1(start + i * R + (cfg.offset || 0)));
    }
  }
  if (!multi) {
    for (const p of planes) {
      const inZone = zoneRaster && p.pos >= cfg.zone[0] - EPS && p.pos <= cfg.zone[1] + EPS;
      if (inZone) continue;
      const p2 = p.pos + shift(p.pos, false);
      for (let k = 0; k <= p.count; k++) out.push(r1(p2 + k * R));
    }
  } else {
    for (const p of planes) out.push(r1(p.pos + shift(p.pos, true)));
    for (const q of ins) for (let k = 0; k < q.n; k++) out.push(r1(q.b + shift(q.b, false) + k * (q.b - q.a)));
  }
  const seams = [...new Set([...out, ...(cfg.extra || [])])].sort((p, q) => p - q);
  return { multi, ins, seams, shift, toVariant: (x) => x + shift(x, multi) };
}

// Pas alle verlengingen/duplicaties toe (van hoog naar laag zodat posities kloppen).
export function makeVariant(shape, ops) {
  let s = shape;
  const sorted = [...ops].sort((p, q) => (q.at ?? q.cut) - (p.at ?? p.cut));
  for (const c of sorted) {
    if (c.kind === 'dup') s = duplicate(s, c.axis, c.a, c.b, c.n);
    else if (c.count > 0) s = stretch(s, c.axis, c.cut, c.count * c.raster);
  }
  return s;
}

// ---------- naden ----------
// Naden per as: herhaalzone opgedeeld in rasters, rest volgens uitlijning.
export function seamsForAxis(cfg) { return axisPlan(cfg).seams; }

// ---------- maldelen ----------
const LAYER_NAMES = (nLayers, closed) => Array.from({ length: nLayers }, (_, i) => {
  if (closed && i === nLayers - 1) return 'deksel';
  const last = closed ? nLayers - 2 : nLayers - 1;
  if (i === 0) return 'onder';
  if (i === last) return 'boven';
  return 'midden';
});

// naden die de mal echt snijden: binnen de vorm, of exact op een buitenvlak ervan
export function nadenIn(bb, seams) {
  const onB = (a, v) => Math.abs(v - bb.min[a]) < 0.01 || Math.abs(v - bb.max[a]) < 0.01;
  return [0, 1, 2].map((a) => [...new Set(seams[a].filter((v) => (v > bb.min[a] + 0.5 && v < bb.max[a] - 0.5) || onB(a, v)).map((v) => (onB(a, v) ? (Math.abs(v - bb.min[a]) < 0.01 ? bb.min[a] : bb.max[a]) : v)))].sort((x, y) => x - y));
}

export function buildMold(vorm, opts) {
  const t0 = Date.now();
  const bb = bounds(vorm);
  const { wall, floor, closed, lid } = opts;
  const rim = !closed ? Math.max(0, opts.rim || 0) : 0;
  const lidLayer = closed; // gesloten: deksel = aparte laag bovenop (stroken over de volle buitenmaat)
  const omin = [bb.min[0] - wall, bb.min[1] - wall, bb.min[2] - floor];
  const omax = [bb.max[0] + wall, bb.max[1] + wall, bb.max[2] + (closed ? lid : rim)];
  let cavity = vorm.clone();
  if (rim > 0) {
    // gietrand: de bovenkant van de vorm recht omhoog doortrekken tot door de mal,
    // zodat het gips boven een afronding niet tot 0 mm uitloopt
    const cap = topCap(vorm, bb);
    for (const f of cap.faces) cavity = cavity.fuse(basicFaceExtrusion(f, new Vector([0, 0, rim + 1 + cap.drop])));
  }
  // gesloten: gietkraag (conisch) van de top van de vorm tot boven de mal = deel van de holte
  const stripAx = closed ? stripAxisFor(bb, opts) : 0; // stroken lopen langs deze as (van wand tot wand)
  const repAx = 1 - stripAx;                             // en worden herhaald langs deze as
  let pour = null, pourInfo = null, stopPart = null;
  const lockLog0 = [];
  if (closed) {
    const S = [bb.min[repAx], ...opts.seams[repAx].filter((v) => v > bb.min[repAx] + 0.5 && v < bb.max[repAx] - 0.5), bb.max[repAx]];
    const c = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
    // midden van de strook die het dichtst bij het midden van de vorm ligt
    let best = null;
    for (let i = 0; i < S.length - 1; i++) { const m = (S[i] + S[i + 1]) / 2; if (!best || Math.abs(m - c[repAx]) < Math.abs(best - c[repAx])) best = m; }
    const pp = [0, 0]; pp[stripAx] = c[stripAx]; pp[repAx] = best;
    // 'midden': exact in het midden van de vorm, ook als dat op een strooknaad valt (dan krijgt elke strook een half gat)
    pour = opts.pourAt ? [...opts.pourAt] : opts.pourMode === 'midden' ? [r1(c[0]), r1(c[1])] : pp;
    const zTop = omax[2];
    // hoogte van de vorm onder het gietgat (smalle kolom snijden)
    let z0 = bb.max[2];
    try { const col = vorm.clone().intersect(makeBox([pour[0] - 1, pour[1] - 1, bb.min[2] - 1], [pour[0] + 1, pour[1] + 1, bb.max[2] + 1])); z0 = bounds(col).max[2]; } catch {}
    // recht gietgat (Steven 12 dec: geen trechter): cilinder door het deksel, recht uit de siliconen
    const tanA = 0;
    const zb = bb.max[2];                       // onderkant deksel = bovenkant wanden
    const d = opts.pourD;
    const rB = d / 2;
    const rAt = (z) => rB + (z - zb) * tanA;
    // gietstrook mag niet in twee breken: bovenste diameter + 'pourRim' rand moet in de strook(en) passen
    const inner = opts.seams[repAx].filter((v) => v > bb.min[repAx] + 0.5 && v < bb.max[repAx] - 0.5);
    const onSeam = inner.some((v) => Math.abs(v - pour[repAx]) < 0.5);
    const sa = Math.max(omin[repAx], ...inner.filter((v) => v < pour[repAx] - 0.5));
    const sb = Math.min(omax[repAx], ...inner.filter((v) => v > pour[repAx] + 0.5));
    const rim = Math.max(2, opts.pourRim ?? 8);
    const dTop = r1(2 * rAt(zTop));
    const dMax = Math.max(6, Math.floor(2 * (Math.min(pour[repAx] - sa, sb - pour[repAx]) - rim)));
    pourInfo = { d, dTop, dMax, strip: [sa, sb], axis: repAx, split: onSeam };
    if (dTop > dMax) lockLog0.push(`let op: gietgat boven Ø${dTop} is groter dan Ø${dMax}; de gietstrook breekt in twee`);
    // kraag in de holte: van net onder de top van de vorm tot boven de mal
    const zk = z0 - 2;
    cavity = cavity.fuse(makeCylinder(rB, zb - zk + 0.01, [pour[0], pour[1], zk]));
    cavity = cavity.fuse(frustum(rB, rAt(zTop + 1), zTop + 1 - zb, [pour[0], pour[1], zb]));
    // gietstop: zelfde cilinder, rondom 'speling' kleiner, met kraag bovenop
    const cl = Math.max(0, opts.pourClearance ?? 0.5);
    const collarR = rAt(zTop) + Math.max(3, opts.stopCollar ?? 8);
    const stop = frustum(Math.max(1, rB - cl), rAt(zTop) - cl, zTop - zb, [pour[0], pour[1], zb])
      .fuse(makeCylinder(collarR, 5, [pour[0], pour[1], zTop]));
    stopPart = { name: 'gietstop', type: 'stop', shape: stop, layer: 99, cell: null };
  }
  let block = makeBox(omin, omax);
  const ch = Math.max(0, opts.chamfer || 0);
  if (ch > 0) {
    // 45° afschuining op de 4 staande buitenhoeken (hoekstukken, spanband)
    const h = omax[2] - omin[2] + 2;
    for (const [cx, cy, sx, sy] of [[omin[0], omin[1], 1, 1], [omax[0], omin[1], -1, 1], [omax[0], omax[1], -1, -1], [omin[0], omax[1], 1, -1]]) {
      const tri = draw([cx - sx, cy - sy]).lineTo([cx + sx * ch, cy - sy]).lineTo([cx - sx, cy + sy * ch]).close()
        .sketchOnPlane('XY', omin[2] - 1).extrude(h);
      block = block.cut(tri);
    }
  }
  let M = block.cut(cavity);
  const T = { holte: Date.now() - t0 }; let tl = Date.now(); const lap = (k) => { T[k] = Date.now() - tl; tl = Date.now(); };

  // naden binnen de vorm, of exact op een buitenvlak ervan (aangeklikt vlak)
  const [sx, sy, sz] = nadenIn(bb, opts.seams);
  const X = [omin[0], ...sx, omax[0]], Y = [omin[1], ...sy, omax[1]];
  const Z = [omin[2], ...new Set([...sz, ...(lidLayer ? [bb.max[2]] : [])]), omax[2]].sort((x, y) => x - y);
  const layerNames = LAYER_NAMES(Z.length - 1, lidLayer);

  const extras = [];
  const pieces = [];
  // onderste laag uit één deel (Steven 1 jan 2027, vaas): kan enkel als er een laagnaad boven ligt
  const floorOne = !!opts.floorOne && Z.length - 1 > (lidLayer ? 2 : 1) && (X.length > 2 || Y.length > 2);
  for (let k = 0; k < (opts.floorOnly ? 1 : Z.length - 1); k++) {
    const one = floorOne && k === 0;
    for (let i = 0; i < (one ? 1 : X.length - 1); i++) {
      for (let j = 0; j < (one ? 1 : Y.length - 1); j++) {
        const cell = [[X[i], Y[j], Z[k]], one ? [omax[0], omax[1], Z[1]] : [X[i + 1], Y[j + 1], Z[k + 1]]];
        const cellBox = makeBox(...cell);
        const part = M.clone().intersect(cellBox);
        const sols = solidsOf(part).filter((s) => safeVol(s) > 50);
        sols.forEach((s, n) => {
          const endX = i === 0 || i === X.length - 2, endY = j === 0 || j === Y.length - 2;
          let plan = endX && endY ? 'hoek' : endX || endY ? 'wand' : 'vloer';
          if (plan === 'vloer' && k > 0) plan = 'binnen';
          if (closed && k === Z.length - 2) plan = 'deksel';
          if (one) plan = 'bodem';
          pieces.push({ shape: s, layer: k, layerName: layerNames[k], i, j, n, plan,
            cell });
        });
      }
    }
  }

  mergeCrumbs(pieces, X, Y);
  lap('cellen');
  // vaste losrichting per deel (open gipsvlak = buitenkant van de mal)
  const lidK = closed ? Z.length - 2 : -1;
  for (const P of pieces) P.pull = pullFor(P, X, Y, lidK);
  const lockLog = [...lockLog0];
  if (opts.samen?.length) voegSamen(pieces, opts.samen, { min: omin, max: omax }, lockLog);
  for (const P of pieces) if (!P.pull) P.pull = bestPull(P.shape);

  // locks
  const keyOpts = { ...opts, outer: { min: omin, max: omax } };
  // tussen dekselcellen van dezelfde strook geen tand (die worden samengevoegd)
  if (opts.tongue) addSplines(pieces, X, Y, Z, M, { ...opts, outer: { min: omin, max: omax }, lidSkip: closed ? { k: Z.length - 2, axis: stripAx } : null }, lockLog);
  lap('locks');
  if (closed) {
    // dekselcellen met dezelfde index langs de herhaalas samenvoegen tot één strook
    const R = repAx === 0 ? X : Y;
    const strips = [];
    for (let n = 0; n < R.length - 1; n++) {
      const cells = pieces.filter((P) => P.layer === lidK && (repAx === 0 ? P.i : P.j) === n);
      if (!cells.length) continue;
      let sh = cells[0].shape;
      for (const c of cells.slice(1)) sh = sh.fuse(c.shape);
      try { sh = sh.simplify(); } catch {}
      let pl = cells[0].plain || cells[0].shape;
      for (const c of cells.slice(1)) pl = pl.fuse(c.plain || c.shape);
      const a = [omin[0], omin[1], Z[lidK]], b = [omax[0], omax[1], Z[lidK + 1]]; a[repAx] = R[n]; b[repAx] = R[n + 1];
      const km = cells.reduce((t, c) => ({ m: t.m + (c.keys?.m || 0), f: t.f + (c.keys?.f || 0) }), { m: 0, f: 0 });
      strips.push({ shape: sh, plain: pl, pull: { a: 2, s: 1 }, layer: lidK, layerName: 'deksel', i: repAx === 0 ? n : -1, j: repAx === 1 ? n : -1, n, plan: 'strook', cell: [a, b], keys: km });
      for (const c of cells) pieces.splice(pieces.indexOf(c), 1);
    }
    // losse stukken onder het deksel (vorm met bolle bovenkant): vastmaken aan de strook erboven
    const top = Z.length - 3;
    for (let q = pieces.length - 1; q >= 0; q--) {
      const P = pieces[q];
      if (P.layer !== top || (P.plan !== 'binnen' && P.plan !== 'vloer')) continue;
      // enkel stukken die niet op een onderliggend stuk rusten: geen contact met de laag eronder
      const zb = bounds(P.shape).min[2];
      if (zb <= Z[top] + 0.5) continue;
      const pb = bounds(P.shape);
      let bestS = null, ov = 0;
      for (const St of strips) { const o = Math.min(pb.max[repAx], St.cell[1][repAx]) - Math.max(pb.min[repAx], St.cell[0][repAx]); if (o > ov) { ov = o; bestS = St; } }
      if (bestS) { bestS.shape = bestS.shape.fuse(P.shape).simplify(); bestS.plain = (bestS.plain || bestS.shape).fuse(P.plain || P.shape); pieces.splice(q, 1); lockLog.push(`los stuk onder het deksel vastgemaakt aan strook ${bestS.n + 1}`); }
    }
    for (const St of strips) {
      const [a, b] = St.cell;
      const rr = (pourInfo?.d || opts.pourD) / 2;
      St.name = pour && pour[repAx] + rr > a[repAx] + 0.5 && pour[repAx] - rr < b[repAx] - 0.5 ? 'deksel-gietstrook' : 'deksel-strook';
    }
    if (pourInfo?.split) lockLog.push(`gietgat op de strooknaad ${'xy'[repAx]} = ${pour[repAx]}: elke strook heeft een half gat`);
    pieces.push(...strips);
    lockLog.push(`deksel: ${strips.length} stroken over de mal, langs ${'XY'[stripAx]}`);
  }
  let dovetails = [];
  if (opts.dovetail) dovetails = addDovetails(pieces, X, Y, Z, { min: omin, max: omax }, opts, lockLog);
  if (dovetails.length) extras.push(...dovetails);
  if (stopPart) extras.push(stopPart);

  for (const p of pieces) {
    if (p.plan !== 'strook') p.name = `${p.layerName}-${p.plan}${p.cellen ? '-samen' : ''}`;
    p.type = 'mal';
  }
  const all = [...pieces, ...extras.map((e) => ({ ...e, layerName: 'los', plan: e.type, type: e.type || 'stop' }))];
  lap('deksel');
  classify(all);
  lap('uniek');
  for (const p of all) if (p.fixedCount) p.count = p.fixedCount;
  return { pieces: all, grid: { X, Y, Z }, outer: { min: omin, max: omax }, pour, pourInfo, ms: Date.now() - t0, times: T, lockLog };
}

// ---------- kruimels ----------
// Snippers (< 1 cm³) in een binnenvak, bv. naast een ronde vorm waar twee naden elkaar net buiten de holte kruisen:
// vast aan het wandstuk ernaast, recht in de losrichting van die wand. Tegen de klok in, zodat de wanden gelijk blijven.
function mergeCrumbs(pieces, X, Y) {
  const cx = (X[0] + X[X.length - 1]) / 2, cy = (Y[0] + Y[Y.length - 1]) / 2;
  for (let q = pieces.length - 1; q >= 0; q--) {
    const P = pieces[q];
    if (P.plan !== 'binnen' || safeVol(P.shape) >= 1000) continue;
    const b = bounds(P.shape);
    const sx = (b.min[0] + b.max[0]) / 2 < cx ? -1 : 1, sy = (b.min[1] + b.max[1]) / 2 < cy ? -1 : 1;
    const dirs = sx === sy ? [[0, sy], [sx, 0]] : [[sx, 0], [0, sy]];
    for (const [di, dj] of dirs) {
      const W = pieces.find((w) => w.plan === 'wand' && w.layer === P.layer && w.i === P.i + di && w.j === P.j + dj && measureDistanceBetween(w.shape, P.shape) < 0.01);
      if (!W) continue;
      const res = W.shape.clone().fuse(P.shape.clone());
      if (solidsOf(res).length !== 1) continue;
      try { W.shape = res.simplify(); } catch { W.shape = res; }
      pieces.splice(q, 1);
      break;
    }
  }
}

// ---------- samenvoegen (Steven 2 jan 2027) ----------
// groepen: lijsten van vakken [i, j, laag] die samen één blok worden. Bodem uit één deel en deksel doen niet mee.
function voegSamen(pieces, groepen, outer, log) {
  const rang = ['hoek', 'wand', 'vloer', 'binnen'];
  for (const g of groepen) {
    const ps = pieces.filter((P) => rang.includes(P.plan) && g.some(([i, j, k]) => P.i === i && P.j === j && P.layer === k));
    if (ps.length < 2) continue;
    let sh = ps[0].shape.clone();
    for (const q of ps.slice(1)) sh = sh.fuse(q.shape.clone());
    try { sh = sh.simplify(); } catch {}
    if (solidsOf(sh).length !== 1) { log.push(`samenvoegen: ${ps.map((q) => q.plan).join(' + ')} raken elkaar niet`); continue; }
    const lagen = [...new Set([...ps].sort((p, q) => p.layer - q.layer).map((q) => q.layerName))];
    const N = { ...ps[0], shape: sh, cellen: ps.map((q) => [q.i, q.j, q.layer]), vakken: ps.map((q) => q.cell),
      layer: Math.min(...ps.map((q) => q.layer)), layerName: lagen.join('-'), plan: rang.find((n) => ps.some((q) => q.plan === n)),
      cell: [[0, 1, 2].map((a) => Math.min(...ps.map((q) => q.cell[0][a]))), [0, 1, 2].map((a) => Math.max(...ps.map((q) => q.cell[1][a])))] };
    N.pull = pullSamen(sh, ps, outer);
    for (const q of ps) pieces.splice(pieces.indexOf(q), 1);
    pieces.push(N);
  }
}
// open gipsvlak van een samengevoegd blok: liefst een richting van de delen zelf, anders een andere buitenkant;
// de onderkant enkel als het opzij echt niet lukt (meer dan 2 cm³ ondersnijding)
function pullSamen(sh, ps, outer) {
  const b = bounds(sh), dirs = castAnalysis(sh.mesh({ tolerance: 0.15, angularTolerance: 0.25 })).dirs;
  const vol = (d) => dirs.find((q) => q.a === d.a && q.s === d.s).vol;
  const buiten = (d) => Math.abs(d.s < 0 ? b.min[d.a] - outer.min[d.a] : b.max[d.a] - outer.max[d.a]) < 0.5;
  const eigen = ps.map((q) => q.pull).filter(Boolean), zij = [{ a: 0, s: -1 }, { a: 0, s: 1 }, { a: 1, s: -1 }, { a: 1, s: 1 }];
  const opzij = [...eigen.filter((d) => d.a !== 2), ...zij].filter(buiten), verticaal = [{ a: 2, s: -1 }, { a: 2, s: 1 }].filter(buiten);
  const beste = (l) => l.reduce((m, d) => (!m || vol(d) < vol(m) - 20 ? d : m), null);
  const o = beste(opzij), v = beste(verticaal);
  const d = o && (vol(o) <= 2000 || !v || vol(v) >= vol(o)) ? o : v;
  return d ? { a: d.a, s: d.s } : null;
}

// ---------- losrichting ----------
// wand/hoek: buitenkant open (hoek: de Y-buitenkant), vloer: onderkant open, deksel: bovenkant open
function pullFor(P, X, Y, lidK) {
  if (P.layer === lidK) return { a: 2, s: 1 };
  if (P.plan === 'bodem') return { a: 2, s: -1 };
  const nx = X.length - 2, ny = Y.length - 2;
  const endX = P.i === 0 || P.i === nx, endY = P.j === 0 || P.j === ny;
  // maar in één richting gesneden: de helft/het eindstuk lost recht van de staande naad weg
  if (ny === 0 && nx > 0 && endX) return { a: 0, s: P.i === 0 ? -1 : 1 };
  if (nx === 0 && ny > 0 && endY) return { a: 1, s: P.j === 0 ? -1 : 1 };
  // hoeken: open vlak draait mee rond het midden (tegen de klok), zodat de 4 hoeken echt hetzelfde blok zijn
  if (endX && endY) {
    const sx = P.i === 0 ? -1 : 1, sy = P.j === 0 ? -1 : 1;
    if (sx < 0 && sy < 0) return { a: 1, s: -1 };
    if (sx > 0 && sy < 0) return { a: 0, s: 1 };
    if (sx > 0 && sy > 0) return { a: 1, s: 1 };
    return { a: 0, s: -1 };
  }
  if (endY) return { a: 1, s: P.j === 0 ? -1 : 1 };
  if (endX) return { a: 0, s: P.i === 0 ? -1 : 1 };
  if (P.layer === 0) return { a: 2, s: -1 };
  return null;
}
// losrichting van een cel (stap 1, voor er maldelen zijn): i, j, layer = plaats, nx, ny, nz = aantal cellen. null = niet vast
export function losVanCel({ i, j, layer, nx, ny, nz, floorOne }) {
  const bodem = floorOne && nz > 1 && layer === 0 && (nx > 1 || ny > 1);
  return pullFor({ i, j, layer, plan: bodem ? 'bodem' : '' }, new Array(nx + 1), new Array(ny + 1), -1);
}
function bestPull(shape) {
  const r = castAnalysis(shape.mesh({ tolerance: 0.2, angularTolerance: 0.3 }));
  return { a: r.best.a, s: r.best.s };
}

// ---------- doorlopende tand-en-groef ----------
// Trapeziumprofiel dat over de hele naad loopt, evenwijdig aan de losrichting van de buren.
// Zo groeit elk deel enkel naar zijn open gipsvlak toe en komt het recht uit de siliconen.
function spline(q, n, t, p, nSign, pFrom, pTo, w, wt, h, e) {
  // profiel in het vlak (t, n), uitgetrokken langs p van pFrom tot pTo
  const unit = (a) => { const v = [0, 0, 0]; v[a] = 1; return v; };
  const xDir = unit(t), normal = unit(p);
  const yDir = [normal[1] * xDir[2] - normal[2] * xDir[1], normal[2] * xDir[0] - normal[0] * xDir[2], normal[0] * xDir[1] - normal[1] * xDir[0]];
  const f = yDir[n] * nSign; // +1: sketch-y wijst naar de kant van de buur
  const origin = [...q]; origin[p] = pFrom;
  const pts = [[-w / 2, -e], [w / 2, -e], [wt / 2, h], [-wt / 2, h]].map(([x, y]) => [x, y * f]);
  let d = draw(pts[0]); for (const pt of pts.slice(1)) d = d.lineTo(pt);
  return d.close().sketchOnPlane(new Plane(origin, xDir, normal)).extrude(pTo - pFrom);
}
function addSplines(pieces, X, Y, Z, M, opts, log) {
  const { tgWidth = 20, tgHeight = 5, tgDraft = 45, tgDist = 12, clearance = 0.3, wall = 35, floor = 30, lid = 25, outer } = opts;
  const w = tgWidth, h = tgHeight, wt = Math.max(1, w - 2 * h * Math.tan(tgDraft * Math.PI / 180));
  const byCell = new Map();
  const cellenVan = (p) => p.cellen || [[p.i, p.j, p.layer]];
  for (const p of pieces) for (const [i, j, l] of cellenVan(p)) { const k = `${l},${i},${j}`; byCell.set(k, [...(byCell.get(k) || []), p]); }
  const ops = new Map();
  const op = (p) => { if (!ops.has(p)) ops.set(p, { fuse: [], cut: [] }); return ops.get(p); };
  const inner = (P) => P.plan === 'vloer' || P.plan === 'binnen';
  const splines = [];
  const cx = (X[0] + X[X.length - 1]) / 2, cy = (Y[0] + Y[Y.length - 1]) / 2;
  // mal die in X en/of Y nergens gesneden is (gesloten ring, of enkel doormidden): een naad loopt dan langs meerdere zijden
  // van de mal. Dan een tand per buitenzijde i.p.v. één per paar buren (Steven 1 jan 2027).
  const ringN = X.length === 2 || Y.length === 2 ? (opts.ringTeeth ?? 4) : 1;
  const PT = { faces: 0, tong: 0, groove: 0, cutprev: 0, apply: 0 }; let pt = Date.now(); const plap = (k) => { PT[k] += Date.now() - pt; pt = Date.now(); };
  // buitenzijden waar een naad uitkomt; bij 2 tanden twee zijden tegenover elkaar, zo ver mogelijk uit elkaar
  const ringSides = (axis, lo, hi, B) => {
    const at = (a) => [[-1, lo[a] - outer.min[a]], [1, hi[a] - outer.max[a]]].filter(([, d]) => Math.abs(d) < 0.5).map(([ps]) => ({ p: a, ps, side: true }));
    const long = X[X.length - 1] - X[0] > Y[Y.length - 1] - Y[0] + 0.01 ? [0, 1] : [1, 0];
    const per = long.filter((a) => a !== axis).map(at);
    const sides = ringN >= 4 ? per.flat() : per.find((l) => l.length === 2) || per.flat().slice(0, 2);
    // één mogelijke stand: één tand per laagnaad uit het midden
    if (opts.ringKey && axis === 2 && B.i === 0 && B.j === 0 && sides.length) sides[0].shift = true;
    return sides;
  };
  // verschuiving langs de zijde: een tandbreedte, zonder de tand om de hoek of de rand van het deel te raken
  const keyShift = (t, lo, hi, tag) => {
    const rand = (v, v0) => (Math.abs(v - v0) < 0.5 ? Math.max(w / 2 + 2, wall - tgDist) : 0) + 3 + w / 2;
    const mid = (lo[t] + hi[t]) / 2, up = hi[t] - rand(hi[t], outer.max[t]) - mid, dn = mid - lo[t] - rand(lo[t], outer.min[t]);
    const d = Math.min(w, Math.max(up, dn));
    if (d < 5) { log.push(`${tag}: te weinig plaats om een tand uit het midden te zetten`); return 0; }
    return up >= dn ? d : -d;
  };
  // één tand-en-groef op een naad: p = richting waarin de tand loopt, ps = kant (±) waar hij open is
  const place = (A, B, axis, pos, lo, hi, { p, ps, side, shift }, tag) => {
    const o = [0, 1, 2].filter((v) => v !== axis), t = o.find((a) => a !== p);
    if (hi[t] - lo[t] < w + 6) { log.push(`${tag}: te smal voor een tand (${r1(hi[t] - lo[t])} mm)`); return; }
    const q = [0, 0, 0]; q[axis] = pos; q[t] = r1((lo[t] + hi[t]) / 2) + (shift ? keyShift(t, lo, hi, tag) : 0);
    // M/F: bij lagen krijgt het onderste stuk de tand; vloer/binnen tegen wand: binnenstuk; anders tegen de klok
    // M/F-regel (Steven): tand altijd 'rechts' (van buiten bekeken, dus tegen de klok rond het midden) en naar boven; groef volgt.
    // Zo zijn alle hoeken en alle wanden van een ring hetzelfde blok, gedraaid.
    let sign = 1;
    // gesloten mal (Steven 12 dec): het dak (dekselstroken) draagt de tand, de wanden de groef
    if (axis === 2 && opts.lidSkip && B.layer === opts.lidSkip.k) sign = -1;
    if (axis !== 2) {
      if (inner(A) !== inner(B)) { if (inner(B)) sign = -1; }
      else { const c = [0, 0, 0]; c[axis] = pos; for (const a of o) c[a] = (lo[a] + hi[a]) / 2; if (side) c[p] = ps > 0 ? hi[p] : lo[p]; const tg = [-(c[1] - cy), c[0] - cx]; if (tg[axis] < -1e-6) sign = -1; }
    }
    const [Mp, Fp] = sign > 0 ? [A, B] : [B, A];
    try {
      // over de volle celdiepte in de losrichting: de groef heeft nergens een bodem
      // tand en groef open aan het open gipsvlak (buitenkant), met ronde kop op 'tgDist' van de holte
      const thick = p === 2 ? (ps < 0 ? floor : lid) : wall;
      // staande naad aan een vloer (losrichting onder): de tand ligt HORIZONTAAL langs de naad (Steven 13 dec),
      // zodat de vloer niet naar onder uit de mal valt; de siliconen rekt over tand/groef bij het lossen
      if (p === 2 && ps < 0 && axis !== 2) {
        // eigen instellingen voor de vloertand (Steven 13 dec): breedte (hoogte in Z), hoogte, flank, volle lengte
        const fw = opts.fgWidth ?? w, fh = opts.fgHeight ?? h, fd = opts.fgDraft ?? tgDraft, full = !!opts.fgFull;
        const avail = thick - tgDist;                      // ruimte tussen onderkant en 'tgDist' onder de holte
        const mg = fh + clearance + 1;                     // vrij van de hoek (kruisende tanden)
        const half = (hi[t] - lo[t]) / 2 - (full ? 0 : mg); // halve lengte vanaf het midden van de naad
        const wH = Math.min(fw, avail - 3, full ? Infinity : 2 * half); // korte naad / dunne vloer: smallere tand
        if (wH < 5) { log.push(`${tag}: te weinig plaats voor een horizontale tand`); return; }
        const zc = outer.min[2] + 1.5 + wH / 2 + Math.max(0, (avail - 3 - wH) / 2);
        const mid = [...q]; mid[2] = zc;
        const nDir = [0, 0, 0]; nDir[axis] = sign;
        const e = 0.5 * Math.tan(fd * Math.PI / 180);
        const wTop = (ww, hh) => Math.max(1, ww - 2 * hh * Math.tan(fd * Math.PI / 180));
        let tongue, groove;
        if (full) {
          // recht profiel over de volle naad (open aan beide einden)
          tongue = spline(mid, axis, 2, t, sign, lo[t], hi[t], wH + 2 * e, wTop(wH + 2 * e, fh + 0.5), fh, 0.5);
          groove = spline(mid, axis, 2, t, sign, lo[t], hi[t], wH + 2 * clearance, wTop(wH + 2 * clearance, fh + clearance), fh + clearance, 0.01);
        } else {
          const uP = [0, 0, 0]; uP[t] = 1;
          const b0 = mid.map((v, i) => v - nDir[i] * 0.5);
          tongue = rib2(b0, uP, nDir, half + e, wH + 2 * e, fh + 0.5, fd);
          groove = rib2(mid.map((v, i) => v - nDir[i] * 0.01), uP, nDir, half + clearance, wH + 2 * clearance, fh + clearance + 0.01, fd);
        }
        tongue = tongue.intersect(M.clone())
          .intersect(makeBox(Mp.cell[0].map((v, a) => (a === axis ? v - fh - 1 : v)), Mp.cell[1].map((v, a) => (a === axis ? v + fh + 1 : v))));
        let tg = tongue;
        for (const prev of splines) if (prev.Fp === Fp && prev.Mp !== Mp) { try { tg = tg.cut(prev.groove.clone()); } catch {} }
        splines.push({ Mp, Fp, groove });
        op(Mp).fuse.push(tg); if (axis !== 2) { Mp.hLocks = (Mp.hLocks || 0) + 1; Fp.hLocks = (Fp.hLocks || 0) + 1; }
        op(Fp).cut.push(groove);
        return;
      }
      const L = Math.max(w / 2 + 2, thick - tgDist);
      const o0 = [...q]; o0[p] = ps > 0 ? outer.max[p] : outer.min[p];
      const uDir = [0, 0, 0]; uDir[p] = -ps;              // van de buitenkant naar binnen
      const nDir = [0, 0, 0]; nDir[axis] = sign;          // naar de buur met de groef
      const e = 0.5 * Math.tan(tgDraft * Math.PI / 180);   // overlap 0,5 mm onder het naadvlak: breedte/lengte compenseren
      const b0 = o0.map((v, i) => v - nDir[i] * 0.5);
      const tongue = rib(b0, uDir, nDir, -2, L + e, w + 2 * e, h + 0.5, tgDraft).intersect(M.clone())
        .intersect(makeBox(Mp.cell[0].map((v, a) => (a === axis ? v - h - 1 : v)), Mp.cell[1].map((v, a) => (a === axis ? v + h + 1 : v))));
      plap('tong');
      const groove = rib(o0.map((v, i) => v - nDir[i] * 0.01), uDir, nDir, -2, L + clearance, w + 2 * clearance, h + clearance + 0.01, tgDraft);
      // kruisende tanden in dezelfde buurcel: de latere tand wijkt voor de groef van de eerdere
      plap('groove');
      let tg = tongue;
      for (const prev of splines) if (prev.Fp === Fp && prev.Mp !== Mp) { try { tg = tg.cut(prev.groove.clone()); } catch {} }
      plap('cutprev');
      splines.push({ Mp, Fp, groove });
      op(Mp).fuse.push(tg); if (axis !== 2) { Mp.hLocks = (Mp.hLocks || 0) + 1; Fp.hLocks = (Fp.hLocks || 0) + 1; }
      op(Fp).cut.push(groove);
    } catch (e) { log.push(`${tag}: tand mislukt (${e.message || e})`); }
  };
  // elk paar buren één keer; een samengevoegd blok kan over meerdere vakken aan dezelfde buur raken
  const paren = [];
  for (const A of pieces) for (const [ai, aj, ak] of cellenVan(A)) {
    // een bodem uit één deel ligt onder alle cellen van de laag erboven
    const nb = A.plan === 'bodem' ? [...byCell.keys()].map((k) => k.split(',').map(Number)).filter(([l]) => l === 1).map(([, i, j]) => [2, i, j, 1, Z[1]])
      : [[0, ai + 1, aj, ak, X[ai + 1]], [1, ai, aj + 1, ak, Y[aj + 1]], [2, ai, aj, ak + 1, Z[ak + 1]]];
    for (const [axis, i, j, k, pos] of nb) for (const B of byCell.get(`${k},${i},${j}`) || []) {
      if (B === A) continue;
      if (!A.cellen && !B.cellen) { paren.push({ A, B, axis, pos }); continue; }
      const G0 = [X, Y, Z], ca = [ai, aj, ak], cb = [i, j, k];
      // contactvlak tussen deze twee vakken; aansluitende contactvlakken van hetzelfde paar horen samen
      let vak = [0, 1, 2].map((a) => (a === axis ? [-Infinity, Infinity] : A.plan === 'bodem' ? [G0[a][cb[a]], G0[a][cb[a] + 1]] : [G0[a][ca[a]], G0[a][ca[a] + 1]]));
      for (let q = paren.length - 1; q >= 0; q--) {
        const P = paren[q];
        if (P.A !== A || P.B !== B || P.axis !== axis || P.pos !== pos || [0, 1, 2].some((a) => P.vak[a][0] > vak[a][1] + 0.01 || P.vak[a][1] < vak[a][0] - 0.01)) continue;
        vak = vak.map((v, a) => [Math.min(v[0], P.vak[a][0]), Math.max(v[1], P.vak[a][1])]); paren.splice(q, 1);
      }
      paren.push({ A, B, axis, pos, vak });
    }
  }
  {
    {
      for (const { A, B, axis, pos, vak } of paren) {
        if (opts.lidSkip && axis === opts.lidSkip.axis && A.layer === opts.lidSkip.k && B.layer === opts.lidSkip.k) continue;
        if (opts.floorOnly && A.plan !== 'vloer' && B.plan !== 'vloer') continue; // enkel de vloer nodig
        pt = Date.now(); const fa = facesOnPlane(A.shape, axis, pos, 1), fb = facesOnPlane(B.shape, axis, pos, -1); plap('faces');
        if (!fa.length || !fb.length) continue;
        const o = [0, 1, 2].filter((v) => v !== axis);
        const rect = (fs) => {
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          for (const f of fs) {
            let [mn, mx] = f.boundingBox.bounds;
            if (vak) { mn = mn.map((v, a) => Math.max(v, vak[a][0])); mx = mx.map((v, a) => Math.min(v, vak[a][1])); if (o.some((a) => mx[a] - mn[a] < 0.1)) continue; }
            for (const a of o) { lo[a] = Math.min(lo[a], mn[a]); hi[a] = Math.max(hi[a], mx[a]); }
          }
          return [lo, hi];
        };
        const [la, ha] = rect(fa), [lb, hb] = rect(fb);
        const lo = [0, 0, 0], hi = [0, 0, 0];
        for (const a of o) { lo[a] = Math.max(la[a], lb[a]); hi[a] = Math.min(ha[a], hb[a]); }
        if (vak && o.some((a) => !(hi[a] - lo[a] > 0.1))) continue;
        const tag = `naad ${'xyz'[axis]}=${r1(pos)} (${A.name || A.plan}/${B.name || B.plan})`;
        if (ringN > 1 && (axis === 2 || !(opts.lidSkip && A.layer === opts.lidSkip.k))) {
          for (const s of ringSides(axis, lo, hi, B)) place(A, B, axis, pos, lo, hi, s, tag);
          continue;
        }
        // open gipsvlak op de naad? dan kan daar niets
        if ((A.pull.a === axis && A.pull.s > 0) || (B.pull.a === axis && B.pull.s < 0)) { log.push(`${tag}: valt op een open gipsvlak, geen tand`); continue; }
        const sideA = A.pull.a !== axis, sideB = B.pull.a !== axis;
        let p, ps = 0; // ps: aan welke kant (±) van p ligt het open gipsvlak
        if (vak) {
          // samengevoegd blok: de tand begint aan een buitenkant die de naad echt raakt, liefst het open gipsvlak van een van beide
          const raakt = (d) => d.a !== axis && Math.abs(d.s < 0 ? lo[d.a] - outer.min[d.a] : hi[d.a] - outer.max[d.a]) < 0.5;
          const alle = [0, 1].flatMap((a) => [{ a, s: -1 }, { a, s: 1 }]), eigen = [A.pull, B.pull].sort((u, v) => (u.a === 2) - (v.a === 2));
          const d = [...eigen, ...alle, { a: 2, s: -1 }].find(raakt);
          if (!d) { log.push(`${tag}: raakt geen buitenkant, geen tand`); continue; }
          p = d.a; ps = d.s;
        } else if (sideA && sideB) {
          if (A.pull.a !== B.pull.a) { log.push(`${tag}: buren hebben een andere losrichting, geen tand`); continue; }
          p = A.pull.a; ps = A.pull.s;
        } else if (sideA) { p = A.pull.a; ps = A.pull.s; }
        else if (sideB) { p = B.pull.a; ps = B.pull.s; }
        else {
          // beide buren hebben hier hun achterkant: tand vanaf een buitenkant die de naad raakt (eerst staand, dan onder/boven)
          const cand = [...o.filter((a) => a !== 2), ...o.filter((a) => a === 2)];
          for (const a of cand) {
            if (Math.abs(lo[a] - outer.min[a]) < 0.5) { p = a; ps = -1; break; }
            if (Math.abs(hi[a] - outer.max[a]) < 0.5) { p = a; ps = 1; break; }
          }
          if (p === undefined) { log.push(`${tag}: raakt geen buitenkant, geen tand`); continue; }
        }
        place(A, B, axis, pos, lo, hi, { p, ps }, tag);
      }
    }
  }
  for (const [p, { fuse, cut }] of ops) {
    if (!p.plain) p.plain = p.shape;
    // eerst tanden, dan groeven: een groef mag nooit door een tand weer dichtgaan
    let s = p.shape;
    // in één bewerking (compound) i.p.v. tand per tand: veel sneller; enkel als de gereedschappen elkaar niet raken
    const apart = (list) => {
      const bs = list.map((x) => x.boundingBox.bounds);
      for (let u = 0; u < bs.length; u++) for (let v = u + 1; v < bs.length; v++)
        if ([0, 1, 2].every((a) => bs[u][0][a] < bs[v][1][a] + 0.01 && bs[v][0][a] < bs[u][1][a] + 0.01)) return false;
      return true;
    };
    const apply = (sh, list, how) => {
      if (!list.length) return sh;
      if (list.length > 1 && apart(list)) { try { return sh[how](makeCompound(list)); } catch {} }
      for (const x of list) sh = sh[how](x);
      return sh;
    };
    s = apply(s, fuse, 'fuse');
    s = apply(s, cut, 'cut');
    p.shape = s;
    p.keys = { m: fuse.length, f: cut.length };
  }
  PT.apply = Date.now() - pt;
  if (typeof process !== 'undefined' && process.env?.PROF) console.log('splines', JSON.stringify(PT));
}

// stroken overspannen de kortste binnenmaat (tenzij lidAxis 'x' of 'y' gekozen is)
function stripAxisFor(bb, opts) {
  if (opts.lidAxis === 'x') return 0;
  if (opts.lidAxis === 'y') return 1;
  return (bb.max[0] - bb.min[0]) <= (bb.max[1] - bb.min[1]) ? 0 : 1;
}
function frustum(rBot, rTop, h, at) {
  return draw([0, 0]).hLineTo(rBot).lineTo([rTop, h]).hLineTo(0).close()
    .sketchOnPlane('XZ').revolve([0, 0, 1]).translate(at);
}

// Bovenste doorsnede van de vorm: vlakke bovenvlakken, of anders een doorsnede net onder de top.
function topCap(vorm, bb) {
  const z = bb.max[2];
  const flat = vorm.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center.toTuple()[2] - z) < 1e-3 && f.normalAt().toTuple()[2] > 0.999);
  if (flat.length) return { faces: flat, drop: 0 };
  const drop = Math.min(1, (bb.max[2] - bb.min[2]) * 0.01);
  const lo = vorm.clone().intersect(makeBox([bb.min[0] - 1, bb.min[1] - 1, bb.min[2] - 1], [bb.max[0] + 1, bb.max[1] + 1, z - drop]));
  const faces = lo.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center.toTuple()[2] - (z - drop)) < 1e-3 && f.normalAt().toTuple()[2] > 0.999);
  return { faces, drop };
}

// ---------- offset van een vlakke doorsnede (OpenCascade 2D-offset) ----------
function offsetFace(face, d) {
  const OC = getOC();
  const mk = new OC.BRepOffsetAPI_MakeOffset(face.wrapped, OC.GeomAbs_JoinType.GeomAbs_Arc, false);
  mk.Perform(d, 0);
  const sh = cast(mk.Shape());
  mk.delete();
  const wires = sh.constructor.name === 'Wire' ? [sh] : sh.wires;
  return wires.map((w) => makeFace(w));
}
function sectionFaces(vorm, bb, z) {
  if (z >= bb.max[2] - 1e-3) return topCap(vorm, bb).faces;
  const lo = vorm.clone().intersect(makeBox([bb.min[0] - 1, bb.min[1] - 1, bb.min[2] - 1], [bb.max[0] + 1, bb.max[1] + 1, z]));
  return lo.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center.toTuple()[2] - z) < 1e-3 && f.normalAt().toTuple()[2] > 0.999);
}
function band(face, d0, d1, z, h) {
  const up = new Vector([0, 0, h]);
  let out = null;
  for (const f of offsetFace(face, d1)) { const e = basicFaceExtrusion(f, up); out = out ? out.fuse(e) : e; }
  if (!out) return null;
  for (const f of offsetFace(face, d0)) out = out.cut(basicFaceExtrusion(f, up));
  return out.translate([0, 0, z - face.center.toTuple()[2]]);
}

// ---------- tand-en-groef tussen lagen ----------
// Een ring op vaste afstand van de holte: tand boven op het onderste stuk, groef (met speling) in het bovenste.
function addTongues(pieces, vorm, bb, X, Y, Z, outer, opts, log) {
  const { tgDist = 12, tgWidth = 6, tgHeight = 3, clearance = 0.3 } = opts;
  for (let k = 1; k < Z.length - 1; k++) {
    const z = Z[k];
    let faces;
    try { faces = sectionFaces(vorm, bb, z); } catch { faces = []; }
    if (!faces.length) { log.push(`tand-en-groef: geen doorsnede op z=${z}`); continue; }
    let male = null, female = null;
    try {
      for (const f of faces) {
        const m = band(f, tgDist, tgDist + tgWidth, z, tgHeight);
        const fe = band(f, tgDist - clearance, tgDist + tgWidth + clearance, z, tgHeight + clearance);
        male = male ? male.fuse(m) : m; female = female ? female.fuse(fe) : fe;
      }
    } catch (e) { log.push(`tand-en-groef op z=${z} mislukt: ${e.message || e}`); continue; }
    // binnen de buitenkant houden
    const inset = makeBox([outer.min[0] + 3, outer.min[1] + 3, z - 1], [outer.max[0] - 3, outer.max[1] - 3, z + tgHeight + 2]);
    male = male.intersect(inset.clone()); female = female.intersect(inset);
    const below = pieces.filter((p) => p.layer === k - 1), above = pieces.filter((p) => p.layer === k);
    for (const A of below) {
      const [c0, c1] = A.cell;
      const part = male.clone().intersect(makeBox([c0[0], c0[1], z - 1], [c1[0], c1[1], z + tgHeight + 1]));
      if (safeVol(part) < 1) continue;
      if (measureDistanceBetween(part, A.shape) > 0.01) continue;
      A.shape = A.shape.fuse(part);
      A.tongue = (A.tongue || 0) + 1;
    }
    for (const B of above) {
      const [c0, c1] = B.cell;
      const part = female.clone().intersect(makeBox([c0[0], c0[1], z - 1], [c1[0], c1[1], z + tgHeight + 2]));
      if (safeVol(part) < 1) continue;
      if (measureDistanceBetween(part, B.shape) > 0.01) continue;
      B.shape = B.shape.cut(part);
      B.groove = (B.groove || 0) + 1;
    }
  }
}

// ---------- tand-en-groef: rechte tand met ronde kop, open aan de buitenkant ----------
// Op elke naad tussen twee maldelen: de tand loopt loodrecht op de buitenwand naar binnen
// en eindigt rond op afstand van de holte. Zo is hij in een open siliconen moedermal te gieten.
function obround(u0, L, w) {
  const r = w / 2;
  return draw([u0, -r]).hLineTo(L - r).threePointsArcTo([L - r, r], [L, 0]).hLineTo(u0).close();
}
// obround met ronde koppen aan beide kanten, gecentreerd op 0 (halve lengte L)
function obround2(L, w) {
  const r = w / 2, a = Math.max(0.05, L - r);
  return draw([-a, -r]).hLineTo(a).threePointsArcTo([a, r], [a + r, 0]).hLineTo(-a).threePointsArcTo([-a, -r], [-a - r, 0]).close();
}
function rib2(origin, uDir, nDir, L, w, h, draftDeg) {
  const wTop = Math.max(1, w - 2 * h * Math.tan(draftDeg * Math.PI / 180));
  const pl0 = new Plane(origin, uDir, nDir);
  const pl1 = new Plane(origin.map((v, i) => v + nDir[i] * h), uDir, nDir);
  return obround2(L, w).sketchOnPlane(pl0).loftWith(obround2(L - (w - wTop) / 2, wTop).sketchOnPlane(pl1));
}
function rib(origin, uDir, nDir, u0, L, w, h, draftDeg) {
  const wTop = Math.max(1, w - 2 * h * Math.tan(draftDeg * Math.PI / 180));
  const pl0 = new Plane(origin, uDir, nDir);
  const pl1 = new Plane(origin.map((v, i) => v + nDir[i] * h), uDir, nDir);
  const s0 = obround(u0, L, w).sketchOnPlane(pl0);
  const s1 = obround(u0, L - (w - wTop) / 2, wTop).sketchOnPlane(pl1);
  return s0.loftWith(s1);
}
function addRibs(pieces, X, Y, Z, outer, opts, log) {
  const { tgWidth = 20, tgHeight = 5, tgDraft = 45, tgDist = 12, wall = 35, clearance = 0.3 } = opts;
  const L = Math.max(tgWidth, Math.min(wall - tgDist, opts.tgLen || wall - tgDist));
  const byCell = new Map();
  for (const p of pieces) { const k = `${p.layer},${p.i},${p.j}`; byCell.set(k, [...(byCell.get(k) || []), p]); }
  const ops = new Map();
  const op = (p) => { if (!ops.has(p)) ops.set(p, { fuse: [], cut: [] }); return ops.get(p); };
  const inner = (P) => P.plan === 'vloer' || P.plan === 'plaat' || P.plan === 'binnen';
  for (const A of pieces) {
    const nb = [[0, A.i + 1, A.j, A.layer, X[A.i + 1]], [1, A.i, A.j + 1, A.layer, Y[A.j + 1]], [2, A.i, A.j, A.layer + 1, Z[A.layer + 1]]];
    for (const [axis, i, j, k, pos] of nb) {
      for (const B of byCell.get(`${k},${i},${j}`) || []) {
        if (opts.lidSkip && axis === opts.lidSkip.axis && A.layer === opts.lidSkip.k && B.layer === opts.lidSkip.k) continue;
        const fa = facesOnPlane(A.shape, axis, pos, 1), fb = facesOnPlane(B.shape, axis, pos, -1);
        if (!fa.length || !fb.length) continue;
        const o = [0, 1, 2].filter((v) => v !== axis);
        const rect = (fs) => {
          const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
          for (const f of fs) { const [mn, mx] = f.boundingBox.bounds; o.forEach((a, n) => { lo[n] = Math.min(lo[n], mn[a]); hi[n] = Math.max(hi[n], mx[a]); }); }
          return [lo, hi];
        };
        const [la, ha] = rect(fa), [lb, hb] = rect(fb);
        const lo = [Math.max(la[0], lb[0]), Math.max(la[1], lb[1])], hi = [Math.min(ha[0], hb[0]), Math.min(ha[1], hb[1])];
        // welke buitenkanten raakt dit contactvlak? (alleen staande buitenwanden)
        let placed = 0;
        // eerst staande buitenwanden; raakt de naad er geen, dan de onderkant (vloer)
        const order = [...[0, 1].filter((n) => o[n] !== 2).map((n) => [n, [-1, 1]]), ...[0, 1].filter((n) => o[n] === 2).map((n) => [n, [-1]])];
        for (const [n, sides] of order) {
          const ax = o[n];
          if (ax === 2 && placed) continue;
          const t = 1 - n, tax = o[t];
          for (const side of sides) {
            const edge = side < 0 ? outer.min[ax] : outer.max[ax];
            const touches = side < 0 ? Math.abs(lo[n] - edge) < 0.5 : Math.abs(hi[n] - edge) < 0.5;
            if (!touches) continue;
            const span = hi[t] - lo[t];
            if (span < tgWidth + 8) { log.push(`naad ${'xyz'[axis]}=${pos}: te smal voor tand`); continue; }
            // positie: midden van het contact (bij lagen: midden van de laag)
            const q = [0, 0, 0]; q[axis] = pos; q[ax] = edge; q[tax] = r1((lo[t] + hi[t]) / 2);
            const u = [0, 0, 0]; u[ax] = -side; // van de buitenkant naar binnen
            // M/F-regel zoals bij de sleutels
            let sign = 1;
            if (axis !== 2) {
              if (inner(A) !== inner(B)) { if (inner(B)) sign = -1; }
              else {
                const cx = (outer.min[0] + outer.max[0]) / 2, cy = (outer.min[1] + outer.max[1]) / 2;
                const tg = [-(q[1] - cy), q[0] - cx];
                if (tg[axis] < -1e-6) sign = -1;
              }
            }
            const nv = [0, 0, 0]; nv[axis] = sign;
            const [Mp, Fp] = sign > 0 ? [A, B] : [B, A];
            const Lr = ax === 2 ? Math.max(tgWidth, Math.min(L, (opts.floor || 30) - tgDist)) : L;
            try {
              op(Mp).fuse.push(rib(q, u, nv, 0, Lr, tgWidth, tgHeight, tgDraft));
              op(Fp).cut.push(rib(q.map((v, i) => v - nv[i] * 0.01), u, nv, -2, Lr + clearance, tgWidth + 2 * clearance, tgHeight + clearance + 0.01, tgDraft));
              placed++;
            } catch (e) { log.push(`tand op ${'xyz'[axis]}=${pos} mislukt: ${e.message || e}`); }
          }
        }
        if (!placed && axis === 2) log.push(`laagnaad z=${pos} (${A.layer}/${A.i}/${A.j}): geen buitenwand, geen tand`);
      }
    }
  }
  for (const [p, { fuse, cut }] of ops) {
    let s = p.shape;
    if (!p.plain) p.plain = p.shape; // zonder tand/groef: voor de gietbaarheidscheck
    for (const f of fuse) s = s.fuse(f);
    for (const c of cut) s = s.cut(c);
    p.shape = s;
    p.keys = { m: fuse.length, f: cut.length };
  }
}

// ---------- zwaluwstaartsloten (vlinders) aan de buitenkant ----------
// Uitsparing over elke naad aan de buitenkant; de vlinder zelf is een los printdeel.
function butterfly(len, waist, end, depth) {
  // in XY, lange as langs X, gecentreerd in 0
  const L = len / 2;
  return draw([-L, -end / 2]).lineTo([0, -waist / 2]).lineTo([L, -end / 2]).lineTo([L, end / 2])
    .lineTo([0, waist / 2]).lineTo([-L, end / 2]).close().sketchOnPlane('XY').extrude(depth);
}
function addDovetails(pieces, X, Y, Z, outer, opts, log) {
  const { dtLen = 30, dtWaist = 8, dtEnd = 14, dtDepth = 4, clearance = 0.3 } = opts;
  const pocket = butterfly(dtLen, dtWaist, dtEnd, dtDepth + 0.5);
  const spots = []; // {p, rot:[axis,angle][], normal}
  // staande naden: buitenvlakken aan voor- en achterkant / links en rechts, midden van elke laag
  for (let k = 0; k < Z.length - 1; k++) {
    const zc = (Z[k] + Z[k + 1]) / 2;
    if (Z[k + 1] - Z[k] < dtEnd + 6) { log.push(`laag ${k + 1}: te laag voor een zwaluwstaartslot`); continue; }
    for (const x of X.slice(1, -1)) {
      spots.push({ p: [x, outer.min[1], zc], face: 'y-' }); spots.push({ p: [x, outer.max[1], zc], face: 'y+' });
    }
    for (const y of Y.slice(1, -1)) {
      spots.push({ p: [outer.min[0], y, zc], face: 'x-' }); spots.push({ p: [outer.max[0], y, zc], face: 'x+' });
    }
  }
  // onder de vloer: over elke naad, midden van elk vak
  for (const x of X.slice(1, -1)) for (let j = 0; j < Y.length - 1; j++) spots.push({ p: [x, (Y[j] + Y[j + 1]) / 2, outer.min[2]], face: 'z-x' });
  for (const y of Y.slice(1, -1)) for (let i = 0; i < X.length - 1; i++) spots.push({ p: [(X[i] + X[i + 1]) / 2, y, outer.min[2]], face: 'z-y' });

  const place = (shape, spot) => {
    // basisvorm: in XY, diepte langs +Z vanaf z=0. Draai zodat de diepte de mal in gaat.
    let s = shape.clone();
    switch (spot.face) {
      case 'y-': s = s.rotate(-90, [0, 0, 0], [1, 0, 0]); break;            // +Z -> +Y, lange as X
      case 'y+': s = s.rotate(90, [0, 0, 0], [1, 0, 0]); break;             // +Z -> -Y
      case 'x-': s = s.rotate(90, [0, 0, 0], [0, 1, 0]).rotate(90, [0, 0, 0], [1, 0, 0]); break; // diepte +X, lange as Y
      case 'x+': s = s.rotate(-90, [0, 0, 0], [0, 1, 0]).rotate(90, [0, 0, 0], [1, 0, 0]); break;
      case 'z-x': break;                                                     // diepte +Z, lange as X
      case 'z-y': s = s.rotate(90, [0, 0, 0], [0, 0, 1]); break;            // lange as Y
    }
    return s.translate(spot.p);
  };
  let n = 0;
  for (const sp of spots) {
    const P = place(pocket, sp);
    let hits = 0;
    for (const p of pieces) {
      const [c0, c1] = p.cell;
      // alleen stukken die aan deze plek grenzen
      if (sp.p[0] < c0[0] - dtLen || sp.p[0] > c1[0] + dtLen || sp.p[1] < c0[1] - dtLen || sp.p[1] > c1[1] + dtLen || sp.p[2] < c0[2] - dtLen || sp.p[2] > c1[2] + dtLen) continue;
      if (measureDistanceBetween(P, p.shape) > 0.01) continue;
      const before = safeVol(p.shape);
      const cut = p.shape.cut(P.clone());
      if (before - safeVol(cut) > 1) { p.shape = cut; hits++; p.dovetails = (p.dovetails || 0) + 1; }
    }
    if (hits >= 2) n++;
  }
  if (!n) return [];
  // het losse slot: vlinder met speling, iets minder dik dan de uitsparing diep is
  const key = draw([-(dtLen / 2 - clearance), -(dtEnd / 2 - clearance)])
    .lineTo([0, -(dtWaist / 2 - clearance)]).lineTo([dtLen / 2 - clearance, -(dtEnd / 2 - clearance)])
    .lineTo([dtLen / 2 - clearance, dtEnd / 2 - clearance]).lineTo([0, dtWaist / 2 - clearance])
    .lineTo([-(dtLen / 2 - clearance), dtEnd / 2 - clearance]).close().sketchOnPlane('XY').extrude(dtDepth - clearance);
  return [{ name: 'zwaluwstaartslot', type: 'slot', shape: key, layer: -1, cell: null, fixedCount: n }];
}

// ---------- locks ----------
// Afgeknotte kegel langs +Z, basis op z=0.
function keyCone(r, h, draftDeg) {
  const top = Math.max(0.5, r - h * Math.tan(draftDeg * Math.PI / 180));
  return draw([0, 0]).hLineTo(r).lineTo([top, h]).hLineTo(0).close()
    .sketchOnPlane('XZ').revolve([0, 0, 1]);
}
function orientKey(shape, axis, sign, p) {
  let s = shape;
  if (axis === 0) s = s.rotate(90, [0, 0, 0], [0, 1, 0]);
  if (axis === 1) s = s.rotate(-90, [0, 0, 0], [1, 0, 0]);
  if (sign < 0) { const m = [0, 0, 0]; m[axis] = 1; s = s.mirror(m, [0, 0, 0]); }
  return s.translate(p);
}

function facesOnPlane(shape, axis, pos, sign) {
  return shape.faces.filter((f) => {
    if (f.geomType !== 'PLANE') return false;
    const c = f.center.toTuple();
    if (Math.abs(c[axis] - pos) > 1e-3) return false;
    const n = f.normalAt().toTuple();
    return Math.abs(n[axis] - sign) < 1e-6;
  });
}

function addKeys(pieces, vorm, X, Y, Z, opts, log) {
  const vb = bounds(vorm);
  const center = [(vb.min[0] + vb.max[0]) / 2, (vb.min[1] + vb.max[1]) / 2];
  const { keyD, keyH, keyDraft, keyMinDist, clearance } = opts;
  const r = keyD / 2;
  const male = keyCone(r, keyH, keyDraft);
  const female = keyCone(r + clearance, keyH + clearance, keyDraft);
  const probe = (p) => makeSphere(0.05).translate(p);
  const ops = new Map(); // piece -> {fuse:[], cut:[]}
  const op = (p) => { if (!ops.has(p)) ops.set(p, { fuse: [], cut: [] }); return ops.get(p); };

  // kandidaatpaar: twee stukken die elkaar raken op een naadvlak
  const pairs = [];
  const byCell = new Map();
  for (const p of pieces) byCell.set(`${p.layer},${p.i},${p.j}`, [...(byCell.get(`${p.layer},${p.i},${p.j}`) || []), p]);
  for (const p of pieces) {
    const nb = [[0, p.i + 1, p.j, p.layer, X[p.i + 1]], [1, p.i, p.j + 1, p.layer, Y[p.j + 1]], [2, p.i, p.j, p.layer + 1, Z[p.layer + 1]]];
    for (const [axis, i, j, k, pos] of nb) {
      for (const q of byCell.get(`${k},${i},${j}`) || []) pairs.push([p, q, axis, pos]);
    }
  }
  for (const [A, B, axis, pos] of pairs) {
    if (opts.tongue) continue; // tand-en-groef vervangt de sleutels
    const fa = facesOnPlane(A.shape, axis, pos, 1), fb = facesOnPlane(B.shape, axis, pos, -1);
    if (!fa.length || !fb.length) continue;
    const o = [0, 1, 2].filter((v) => v !== axis);
    // overlap van de bounding boxes van de contactvlakken
    const rect = (fs) => {
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      for (const f of fs) { const [mn, mx] = f.boundingBox.bounds; o.forEach((a, n) => { lo[n] = Math.min(lo[n], mn[a]); hi[n] = Math.max(hi[n], mx[a]); }); }
      return [lo, hi];
    };
    const [la, ha] = rect(fa), [lb, hb] = rect(fb);
    const lo = [Math.max(la[0], lb[0]), Math.max(la[1], lb[1])], hi = [Math.min(ha[0], hb[0]), Math.min(ha[1], hb[1])];
    const m = r + 2;
    if (hi[0] - lo[0] < 2 * m || hi[1] - lo[1] < 2 * m) { log.push(`${A.layer}/${A.i}/${A.j}→${axis}: naad te smal voor sleutel`); continue; }
    // raster van kandidaatpunten, kies het punt het verst van de holte
    const G = 5, cands = [];
    for (let u = 0; u < G; u++) for (let v = 0; v < G; v++) {
      const q = [0, 0, 0]; q[axis] = pos;
      q[o[0]] = lo[0] + m + (hi[0] - lo[0] - 2 * m) * (G === 1 ? 0.5 : u / (G - 1));
      q[o[1]] = lo[1] + m + (hi[1] - lo[1] - 2 * m) * (G === 1 ? 0.5 : v / (G - 1));
      cands.push(q);
    }
    const scored = [];
    const om = opts.dovetail ? (opts.dtDepth || 4) + r + 3 : 0;
    for (const q of cands) {
      if (om && opts.outer && o.some((ax) => ax !== 2 && (q[ax] - opts.outer.min[ax] < om || opts.outer.max[ax] - q[ax] < om))) continue;
      if (om && opts.outer && q[2] - opts.outer.min[2] < om) continue;
      const pr = probe(q);
      const onA = fa.some((f) => measureDistanceBetween(pr, f) < 0.01);
      const onB = onA && fb.some((f) => measureDistanceBetween(pr, f) < 0.01);
      if (!onB) continue;
      const dv = measureDistanceBetween(pr, vorm);
      if (dv < r + keyMinDist) continue;
      scored.push({ q, d: Math.round(dv * 2) / 2 });
    }
    if (!scored.length) { log.push(`${A.name || A.layer}: geen plaats voor sleutel op naad ${'xyz'[axis]}=${pos}`); continue; }
    // langste richting: 2 sleutels als de naad lang is
    const long = Math.max(hi[0] - lo[0], hi[1] - lo[1]) > 70;
    const midC = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
    const dir = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 1;
    const groups = long ? [scored.filter((s) => s.q[o[dir]] < midC[dir]), scored.filter((s) => s.q[o[dir]] >= midC[dir])] : [scored];
    for (const g of groups) {
      if (!g.length) continue;
      // grootste afstand; bij gelijke afstand het punt dichtst bij het midden van de groep
      const best = Math.max(...g.map((s) => s.d));
      const top = g.filter((s) => s.d >= best - 0.5);
      const gc = [0, 1].map((n) => top.reduce((acc, s) => acc + s.q[o[n]], 0) / top.length);
      top.sort((s1, s2) => Math.hypot(s1.q[o[0]] - gc[0], s1.q[o[1]] - gc[1]) - Math.hypot(s2.q[o[0]] - gc[0], s2.q[o[1]] - gc[1]));
      const q = top[0].q.map(r1);
      // M/F-regel: tussen lagen zit de tand boven op het onderste stuk.
      // Rondom: M wijst tegen de wijzers van de klok in (gezien van boven),
      // zodat gedraaide stukken identiek zijn.
      let sign = 1;
      const inner = (P) => P.plan === 'vloer' || P.plan === 'plaat' || P.plan === 'binnen';
      if (axis !== 2 && inner(A) !== inner(B)) {
        // binnenstuk (vloer/deksel) krijgt de tand, wandstuk de groef
        if (inner(B)) sign = -1;
      } else if (axis !== 2) {
        const t = [-(q[1] - center[1]), q[0] - center[0]];
        if (t[axis] < -1e-6) sign = -1;
      }
      const [Mp, Fp] = sign > 0 ? [A, B] : [B, A];
      op(Mp).fuse.push(orientKey(male.clone(), axis, sign, q));
      op(Fp).cut.push(orientKey(female.clone(), axis, sign, q));
    }
  }
  for (const [p, { fuse, cut }] of ops) {
    let s = p.shape;
    for (const f of fuse) s = s.fuse(f);
    for (const c of cut) s = s.cut(c);
    if (!p.plain) p.plain = p.shape;
    p.shape = s;
    p.keys = { m: fuse.length, f: cut.length };
  }
}

// ---------- unieke stukken ----------
function classify(pieces) {
  const groups = new Map();
  for (const p of pieces) {
    const b = bounds(p.shape);
    const dims = [0, 1, 2].map((a) => r1(b.max[a] - b.min[a]));
    const vol = safeVol(p.shape);
    const area = (() => { try { return measureArea(p.shape); } catch { return 0; } })();
    p.dims = dims; p.volume = vol;
    // draaiing rond Z (90°) telt als hetzelfde stuk: grondvlakmaten gesorteerd
    const plan = [dims[0], dims[1]].sort((a, b) => a - b);
    const k = p.keys ? `${p.keys.m}m${p.keys.f}f` : '';
    const sig = `${p.name}|${plan.join('x')}x${dims[2]}|${Math.round(vol)}|${Math.round(area)}|${k}`;
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(p);
  }
  // echte controle: een lid hoort enkel bij de groep als het door draaien rond Z (0/90/180/270°) samenvalt
  const ctr = (sh) => { const b = bounds(sh); return [0, 1, 2].map((a) => (b.min[a] + b.max[a]) / 2); };
  // snelle vingerafdruk: per vlak oppervlakte + middelpunt t.o.v. het midden van de bounding box
  const fpCache = new Map();
  const fp = (sh) => {
    if (fpCache.has(sh)) return fpCache.get(sh);
    let r = null;
    try {
      const c = ctr(sh);
      r = sh.faces.map((f) => { const m = f.center; return [measureArea(f), m.x - c[0], m.y - c[1], m.z - c[2]]; });
    } catch {}
    fpCache.set(sh, r); return r;
  };
  const key = (list, ang) => list.map(([A, x, y, z]) => {
    const [u, v] = ang === 90 ? [-y, x] : ang === 180 ? [-x, -y] : ang === 270 ? [y, -x] : [x, y];
    return `${Math.round(A)}|${Math.round(u * 2)}|${Math.round(v * 2)}|${Math.round(z * 2)}`;
  }).sort().join(';');
  const quick = (ref, sh) => {
    const a = fp(ref), b = fp(sh);
    if (!a || !b || a.length !== b.length) return false;
    const ka = key(a, 0);
    return [0, 90, 180, 270].some((ang) => key(b, ang) === ka);
  };
  const congruent = (ref, sh) => {
    if (quick(ref, sh)) return true;
    const v = safeVol(ref), cr = ctr(ref);
    for (const ang of [0, 90, 180, 270]) {
      try {
        let t = sh.clone(); const c = ctr(t);
        if (ang) t = t.rotate(ang, c, [0, 0, 1]);
        const c2 = ctr(t); t = t.translate(cr.map((x, a) => x - c2[a]));
        if (safeVol(ref.clone().intersect(t)) > v * 0.995) return true;
      } catch {}
    }
    return false;
  };
  const split = [];
  for (const [, ps] of groups) {
    const subs = [];
    for (const p of ps) {
      const g = subs.find((sg) => congruent(sg[0].shape, p.shape));
      if (g) g.push(p); else subs.push([p]);
    }
    split.push(...subs);
  }
  let idx = 0;
  const byName = {};
  for (const ps of split) {
    const base = ps[0].name;
    byName[base] = (byName[base] || 0) + 1;
    const id = `${base}${byName[base] > 1 ? '-' + String.fromCharCode(96 + byName[base]) : ''}`;
    ps.forEach((p) => { p.uid = id; p.group = idx; p.count = ps.length; });
    idx++;
  }
}

export function partsList(pieces) {
  const m = new Map();
  for (const p of pieces) if (!m.has(p.uid)) m.set(p.uid, { uid: p.uid, count: p.count, dims: p.dims, volume: p.volume, shape: p.shape, plain: p.plain || p.shape, master: p.master || null, type: p.type, keys: p.keys, pull: p.pull, cell: p.cell || null });
  return [...m.values()].sort((a, b) => a.uid.localeCompare(b.uid));
}
