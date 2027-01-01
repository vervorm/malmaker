// Gietbaarheid van een gipsdeel in een open siliconen moedermal, en de moedermal zelf.
//
// Een deel wordt gegoten met één zijde open (het gipsvlak). Bij het lossen gaat het deel
// recht omhoog uit de siliconen. Alles wat boven gipsmateriaal zit en onder het gipsvlak,
// is siliconen die moet buigen: een ondersnijding.
// We meten dat per richting met een raster van kolommen over de projectie van het deel.
import { makeBox, makeCylinder, measureArea, measureDistanceBetween, drawRectangle, draw } from 'replicad';

export const DIRS = [
  { a: 0, s: 1, label: '+X' }, { a: 0, s: -1, label: '−X' },
  { a: 1, s: 1, label: '+Y' }, { a: 1, s: -1, label: '−Y' },
  { a: 2, s: 1, label: '+Z' }, { a: 2, s: -1, label: '−Z' },
];

// mesh: replicad mesh {vertices, triangles}. Geeft per richting de ondersnijding.
export function castAnalysis(mesh, h = 1) {
  const V = mesh.vertices, T = mesh.triangles;
  const nT = T.length / 3;
  const res = [];
  for (const dir of DIRS) {
    const { a, s } = dir;
    const [u, v] = [0, 1, 2].filter((x) => x !== a);
    // bereik
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity, top = -Infinity;
    for (let i = 0; i < V.length; i += 3) {
      umin = Math.min(umin, V[i + u]); umax = Math.max(umax, V[i + u]);
      vmin = Math.min(vmin, V[i + v]); vmax = Math.max(vmax, V[i + v]);
      top = Math.max(top, s * V[i + a]);
    }
    const ou = umin + h * 0.5017, ov = vmin + h * 0.4983; // licht verschoven: geen treffers precies op randen
    const nu = Math.max(1, Math.ceil((umax - umin) / h)), nv = Math.max(1, Math.ceil((vmax - vmin) / h));
    const ev = new Array(nu * nv);
    const blockTri = new Uint8Array(nT);
    const triOf = new Array(nu * nv);
    for (let t = 0; t < nT; t++) {
      const i0 = T[3 * t] * 3, i1 = T[3 * t + 1] * 3, i2 = T[3 * t + 2] * 3;
      const p = [i0, i1, i2].map((i) => [V[i + u], V[i + v], s * V[i + a]]);
      // geometrische normaal (in u,v,up)
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      // up-component van e1×e2, met handedness van (u,v,a)
      const hand = ((v - u + 3) % 3 === 1 ? 1 : -1) * s;
      const nz = (e1[0] * e2[1] - e1[1] * e2[0]) * hand;
      const area2 = Math.abs(e1[0] * e2[1] - e1[1] * e2[0]);
      if (area2 < 1e-9) continue; // staand vlak (evenwijdig aan de losrichting)
      const up = nz > 0; // vlak kijkt naar boven = materiaal eronder (uittrede)
      const bu0 = Math.max(0, Math.floor((Math.min(p[0][0], p[1][0], p[2][0]) - ou) / h));
      const bu1 = Math.min(nu - 1, Math.ceil((Math.max(p[0][0], p[1][0], p[2][0]) - ou) / h));
      const bv0 = Math.max(0, Math.floor((Math.min(p[0][1], p[1][1], p[2][1]) - ov) / h));
      const bv1 = Math.min(nv - 1, Math.ceil((Math.max(p[0][1], p[1][1], p[2][1]) - ov) / h));
      const den = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]);
      for (let iu = bu0; iu <= bu1; iu++) {
        const x = ou + iu * h;
        for (let iv = bv0; iv <= bv1; iv++) {
          const y = ov + iv * h;
          const l0 = ((p[1][1] - p[2][1]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (y - p[2][1])) / den;
          const l1 = ((p[2][1] - p[0][1]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (y - p[2][1])) / den;
          const l2 = 1 - l0 - l1;
          if (l0 < 0 || l1 < 0 || l2 < 0) continue;
          const z = l0 * p[0][2] + l1 * p[1][2] + l2 * p[2][2];
          const k = iu * nv + iv;
          (ev[k] || (ev[k] = [])).push([z, up ? -1 : 1, t]);
        }
      }
    }
    let vol = 0, maxDepth = 0, cells = 0, openCells = 0;
    for (let k = 0; k < ev.length; k++) {
      const e = ev[k]; if (!e) continue;
      e.sort((x, y) => x[0] - y[0]);
      // segmenten materiaal: intrede (+1) .. uittrede (-1)
      let depth = 0, firstExit = null, matAfter = 0, lastExit = null, segStart = 0;
      const exits = [];
      for (const [z, d, t] of e) {
        if (d > 0) { if (depth === 0) segStart = z; depth++; }
        else if (depth > 0) {
          depth--;
          if (depth === 0) {
            if (firstExit === null) firstExit = z; else matAfter += z - segStart;
            lastExit = z; exits.push([z, t]);
          }
        }
      }
      if (firstExit === null) continue;
      cells++;
      if (top - lastExit < 0.05) openCells++;
      const block = Math.max(0, top - firstExit - matAfter);
      if (block > 0.05) {
        vol += block * h * h; maxDepth = Math.max(maxDepth, block);
        for (const [z, t] of exits) if (top - z > 0.05) blockTri[t] = 1;
      }
    }
    res.push({ ...dir, vol, maxDepth, open: cells ? openCells / cells : 0, area: cells * h * h, blockTri });
  }
  // beste richting: minste ondersnijding, bij gelijkheid het grootste open gipsvlak
  const sorted = [...res].sort((x, y) => (x.vol - y.vol) || (y.area - x.area));
  return { dirs: res, best: sorted[0] };
}

// beoordeling voor de stuklijst
export function grade(best) {
  if (best.vol < 20) return { level: 'ok', text: 'geen ondersnijding' };
  if (best.vol < 3000) return { level: 'licht', text: `lichte ondersnijding ${(best.vol / 1000).toFixed(1)} cm³ (siliconen buigt)` };
  return { level: 'zwaar', text: `ondersnijding ${(best.vol / 1000).toFixed(1)} cm³` };
}

// Leg het deel met de open zijde (richting dir) naar onder op de bodem: z = 0 naar beneden.
export function orientDown(shape, dir) {
  const { a, s } = dir;
  let sh = shape.clone();
  if (a === 2 && s > 0) sh = sh.rotate(180, [0, 0, 0], [1, 0, 0]);
  if (a === 0) sh = sh.rotate(s > 0 ? 90 : -90, [0, 0, 0], [0, 1, 0]);
  if (a === 1) sh = sh.rotate(s > 0 ? -90 : 90, [0, 0, 0], [1, 0, 0]);
  return sh;
}

// richting (vector) draaien zoals orientDown het deel draait
export function rotDir(v, dir) {
  const [x, y, z] = v, { a, s } = dir;
  if (a === 2) return s > 0 ? [x, -y, -z] : [x, y, z];
  if (a === 0) { const t = (s > 0 ? 90 : -90) * Math.PI / 180, c = Math.round(Math.cos(t)), n = Math.round(Math.sin(t)); return [x * c + z * n, y, -x * n + z * c]; }
  const t = (s > 0 ? -90 : 90) * Math.PI / 180, c = Math.round(Math.cos(t)), n = Math.round(Math.sin(t));
  return [x, y * c - z * n, y * n + z * c];
}
// beeldassen op de klei (van buiten bekeken): 'up' = wereld Z (vloer: Y), 'r' = up × n met n = losrichting
export function imageAxes(dir) {
  const n = [0, 0, 0]; n[dir.a] = dir.s;
  const up = dir.a === 2 ? [0, 1, 0] : [0, 0, 1];
  const r = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  return { r, up };
}
// aangeklikt vlak van een maldeel: geschikt als patroonvlak? (vlak, aan de holtekant, op de vorm, rechthoekig)
export function wallInfo(face, shape, dir, vorm, inset = 0) {
  if (face.geomType !== 'PLANE') return { ok: false, msg: 'geen vlak' };
  const nn = face.normalAt(face.center).toTuple();
  if (nn[dir.a] * dir.s > -0.999) return { ok: false, msg: 'kies een vlak aan de holtekant' };
  let d = 1; try { d = measureDistanceBetween(face, vorm); } catch {}
  if (d > 0.05) return { ok: false, msg: 'dit vlak raakt de vorm niet' };
  const [fa, fb] = face.boundingBox.bounds, ax = [0, 1, 2].filter((k) => k !== dir.a);
  const A = measureArea(face), R = (fb[ax[0]] - fa[ax[0]]) * (fb[ax[1]] - fa[ax[1]]);
  if (A < 0.95 * R) return { ok: false, msg: 'vlak is niet rechthoekig' };
  const [sa, sb] = shape.boundingBox.bounds;
  const open = dir.s > 0 ? sb[dir.a] : sa[dir.a];
  const ext = [0, 1, 2].map((k) => fb[k] - fa[k]);
  const { r, up } = imageAxes(dir);
  const ia = (v) => v.findIndex((q) => Math.abs(q) > 0.5);
  const w0 = ext[[0, 1, 2].filter((k) => k !== dir.a).find((k) => Math.abs(imageAxes(dir).r[k]) > 0.5)] - 2 * inset;
  const h0 = ext[[0, 1, 2].filter((k) => k !== dir.a).find((k) => Math.abs(imageAxes(dir).up[k]) > 0.5)] - 2 * inset;
  if (w0 < 5 || h0 < 5) return { ok: false, msg: 'vlak te smal voor een plaat' };
  return { ok: true, desc: { z: Math.abs(face.center.toTuple()[dir.a] - open), A, dims: ax.map((k) => ext[k]).sort((p, q) => p - q) },
    w: ext[ia(r)] - 2 * inset, h: ext[ia(up)] - 2 * inset };
}

// Moedermal in 3 printdelen (ontwerp Steven): bodem met de master erop en 2 identieke kaderhelften.
// Kaderhelft = dunne wand + flens onderaan (ligt op de bodem) + flens op de naad (deelvlak x = 0).
// Afdichting: 'ribs' driehoekige ribben (45°, hoogte rh) verdeeld over de flens: ring op de bodem met groef
// in het kader; op de naad ribben aan de ene kant, groeven aan de andere: helft B = helft A 180° gedraaid.
// Groef = rib + 'tol' speling loodrecht op de schuine flanken.
// Siliconen tot 'sil' mm rond en boven de master; het kader is meteen de buitenkant van de siliconen.
function diamond(h, len, at, axis) {
  // vierkante staaf, 45° gedraaid: doorsnede ruit met halve diagonaal h, hartlijn door 'at' langs 'axis'
  const a = h * Math.SQRT2;
  let b = makeBox([-a / 2, -a / 2, 0], [a / 2, a / 2, len]).rotate(45, [0, 0, 0], [0, 0, 1]);
  if (axis === 0) b = b.rotate(90, [0, 0, 0], [0, 1, 0]);
  if (axis === 1) b = b.rotate(-90, [0, 0, 0], [1, 0, 0]);
  return b.translate(at);
}
// raster van 'cnt' masters (w1 × d1) met 'gap' ertussen
export function gridLayout(w1, d1, cnt, gap) {
  let cols = Math.ceil(Math.sqrt(cnt)), rows = Math.ceil(cnt / cols);
  if (w1 > d1 && cols > rows) [cols, rows] = [rows, cols]; // lange kant van het deel in de korte richting van het raster
  return { cols, rows, W: cols * w1 + (cols - 1) * gap, D: rows * d1 + (rows - 1) * gap };
}
// snelle schatting zonder geometrie: maat kader en siliconen (ml) uit de bounding box van het deel
export function motherEstimate(dims, pull, volume, cnt, o = {}) {
  const sil = o.sil ?? 10, wt = o.wall ?? 2, fl = o.flange ?? 25, base = o.base ?? 2;
  const a = pull.a, H = dims[a];
  const [w1, d1] = a === 0 ? [dims[2], dims[1]] : a === 1 ? [dims[0], dims[2]] : [dims[0], dims[1]];
  const { W, D } = gridLayout(w1, d1, cnt, o.gap ?? sil);
  const px = W / 2 + sil, py = D / 2 + sil;
  const He = H + Math.max(0, o.extraH ?? 0);
  return { size: [2 * (px + wt + fl), 2 * (py + wt + fl), base + He + sil], silMl: Math.round(((2 * px) * (2 * py) * (He + sil) - cnt * volume) / 1000) };
}
export function motherMold(shape, dir, opts = {}) {
  const sil = opts.sil ?? 10, base = opts.base ?? 2, wt = opts.wall ?? 2, fl = opts.flange ?? 25;
  const n = Math.max(1, Math.round(opts.ribs ?? 1)), tol = Math.max(0, opts.ribTol ?? 0.2);
  const g0 = tol * Math.SQRT2;                              // extra diepte groef
  const rh = Math.max(0.2, Math.min(opts.ribH ?? 1, base * 0.8, wt * 0.8 - g0, fl / (2 * (n + 1)) - g0));
  const gh = rh + g0;
  let m1 = orientDown(shape, dir);
  let gips1 = null;
  const [mn, mx] = m1.boundingBox.bounds;
  m1 = m1.translate([-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, base - mn[2]]);
  const w1 = mx[0] - mn[0], d1 = mx[1] - mn[1], H = mx[2] - mn[2];
  gips1 = m1;
  // patroonvlak: grootste rechthoekige vlak aan de holtekant (ligt op de vorm, kijkt naar boven).
  // De master krijgt daar een verhoging (rand 'margin' vrij, dikte 'thick'): de uitsparing voor de patroonplaat.
  let pattern = null;
  if (opts.pattern?.desc) {
    const P = opts.pattern, mg = P.margin ?? 3, th = P.thick ?? 3, pc = P.clearance ?? 0.2, uc = Math.max(0, P.undercut ?? 0.5);
    const ds = P.desc;
    let best = null;
    for (const f of m1.faces) {
      if (f.geomType !== 'PLANE') continue;
      const n = f.normalAt(f.center).toTuple();
      if (n[2] < 0.999) continue;
      const A = measureArea(f), [fa, fb] = f.boundingBox.bounds;
      const dims = [fb[0] - fa[0], fb[1] - fa[1]].sort((p, q) => p - q);
      if (Math.abs(f.center.z - base - ds.z) > 0.1 || Math.abs(A - ds.A) > 0.01 * ds.A + 1 || Math.abs(dims[0] - ds.dims[0]) > 0.3 || Math.abs(dims[1] - ds.dims[1]) > 0.3) continue;
      best = { A, fa, fb, z: f.center.z };
      break;
    }
    if (best) {
      const x0 = best.fa[0] + mg, x1 = best.fb[0] - mg, y0 = best.fa[1] + mg, y1 = best.fb[1] - mg;
      if (x1 - x0 > 5 && y1 - y0 > 5) {
        // achtersnede: de uitsparing wordt naar onder toe 'uc' breder, de siliconen houdt de plaat vast
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w0 = x1 - x0, d0 = y1 - y0;
        let bump;
        if (uc > 0) {
          bump = drawRectangle(w0, d0).sketchOnPlane('XY', [cx, cy, best.z - 0.01])
            .loftWith(drawRectangle(w0 + 2 * uc, d0 + 2 * uc).sketchOnPlane('XY', [cx, cy, best.z + th]));
        } else bump = makeBox([x0, y0, best.z - 0.01], [x1, y1, best.z + th]);
        if (P.on !== false) m1 = m1.fuse(bump);
        const ax = imageAxes(dir), rm = rotDir(ax.r, dir), um = rotDir(ax.up, dir);
        pattern = { cx, cy, W: w0 - 2 * pc, D: d0 - 2 * pc, z: best.z, thick: th, undercut: uc, on: P.on !== false, patId: P.patId,
          rDir: [rm[0], rm[1]], upDir: [um[0], um[1]] };
      }
    }
  }
  // meerdere masters in één siliconen mal: raster, 'gap' siliconen tussen de masters
  const cnt = Math.max(1, Math.round(opts.copies ?? 1)), gap = opts.gap ?? sil;
  const { cols, W, D } = gridLayout(w1, d1, cnt, gap);
  let m = null;
  const at = [];
  for (let k = 0; k < cnt; k++) {
    const c = k % cols, r = Math.floor(k / cols);
    const off = [-W / 2 + w1 / 2 + c * (w1 + gap), -D / 2 + d1 / 2 + r * (d1 + gap), 0];
    at.push(off);
    const t = m1.clone().translate(off);
    m = m ? m.fuse(t) : t;
  }
  const px = W / 2 + sil, py = D / 2 + sil;            // binnenmaat kader = siliconenblok
  const ox = px + wt + fl, oy = py + wt + fl;          // buitenmaat bodem en flenzen
  // master incl. verhoging voor de patroonplaat: siliconen 'sil' boven het hoogste punt
  const Hm = Math.max(H, m1.boundingBox.bounds[1][2] - base);
  const kh = base + Hm + sil;                          // bovenkant kader
  const L = kh - base;
  const off = Array.from({ length: n }, (_, i) => wt + fl * (i + 1) / (n + 1)); // hartlijnen vanaf binnenkant wand
  // ribben/groeven-ring op z = base (4 staven per rib, hoeken overlappen)
  const ring = (h) => {
    let r = null;
    for (const o of off) {
      const dx = px + o, dy = py + o;
      for (const sh of [diamond(h, 2 * dx + 2 * h, [-dx - h, dy, base], 0), diamond(h, 2 * dx + 2 * h, [-dx - h, -dy, base], 0),
        diamond(h, 2 * dy + 2 * h, [dx, -dy - h, base], 1), diamond(h, 2 * dy + 2 * h, [-dx, -dy - h, base], 1)]) r = r ? r.fuse(sh) : sh;
    }
    return r;
  };
  const plate = makeBox([-ox, -oy, 0], [ox, oy, base]).fuse(ring(rh));
  const masterOnPlate = plate.fuse(m);
  // kaderhelft (x <= 0)
  let frame = makeBox([-px - wt, -py - wt, base], [px + wt, py + wt, kh])      // wand
    .fuse(makeBox([-ox, -oy, base], [ox, oy, base + wt]))                     // onderflens
    .fuse(makeBox([-wt, -oy, base], [wt, oy, kh]))                            // naadflenzen
    .cut(makeBox([-px, -py, base - 1], [px, py, kh + 1]))
    .intersect(makeBox([-ox - 1, -oy - 1, base - 1], [0, oy + 1, kh + 1]));
  for (const o of off) frame = frame.fuse(diamond(rh, L, [0, py + o, base], 2));          // ribben op de naad
  for (const o of off) frame = frame.cut(diamond(gh, L + 2, [0, -py - o, base - 1], 2));  // groeven op de naad
  frame = frame.cut(ring(gh));                                                            // groeven onderaan
  const frameB = frame.clone().rotate(180, [0, 0, 0], [0, 0, 1]);
  const silVol = (2 * px) * (2 * py) * (Hm + sil) - cnt * (opts.pieceVolume ?? 0);
  const out = { masterOnPlate, frame, frameB, silMl: Math.round(silVol / 1000), size: [2 * ox, 2 * oy, kh], inner: [2 * px, 2 * py], H, Hm, sil, base, ribH: rh, copies: cnt, gips: [w1, d1, H], pattern: pattern && { ...pattern, at, top: base + Hm + sil } };
  if (opts.preview) {
    // siliconen mal: blok binnen het kader boven de bodem, min de master; omgedraaid (holte open naar boven)
    const silicone = makeBox([-px, -py, base], [px, py, kh]).cut(m);
    out.silicone = silicone.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, kh]);
    // gipsdeel zoals het gegoten wordt: open gipsvlak boven
    out.gipsUp = gips1.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H]);
  }
  return out;
}

const voidShape = (s) => { try { return !s.faces.length; } catch { return true; } };
// Printmal: rechtstreeks gips gieten in een geprinte mal, zonder siliconen.
// Open zijde boven. Bodem = plaat + alles onder de tanden/groeven (met de holtevorm);
// 4 wanden (verstek 45°) dragen de tand/groef-negatieven en gaan loodrecht op hun naad open.
export function printMold(shape, plain, dir, cell, opts = {}) {
  const wt = opts.wall ?? 4, base = opts.base ?? 3, ins = opts.inset ?? 7;
  const flip = (s) => orientDown(s, dir).rotate(180, [0, 0, 0], [1, 0, 0]);
  let g = flip(shape);
  const [mn, mx] = g.boundingBox.bounds;
  const t = [-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, base - mn[2]];
  g = g.translate(t);
  const H = mx[2] - mn[2], top = base + H;
  const bx = [mn[0] + t[0], mx[0] + t[0]], by = [mn[1] + t[1], mx[1] + t[1]];
  let c0 = [bx[0], by[0]], c1 = [bx[1], by[1]];
  if (cell) {
    const [a, b] = flip(makeBox(cell[0], cell[1])).boundingBox.bounds;
    c0 = [a[0] + t[0], a[1] + t[1]]; c1 = [b[0] + t[0], b[1] + t[1]];
  }
  const X0 = bx[0] - wt, X1 = bx[1] + wt, Y0 = by[0] - wt, Y1 = by[1] + wt;
  const block = makeBox([X0, Y0, 0], [X1, Y1, top]);
  const mold = block.cut(g.clone());
  // hoogte waar de wanden beginnen: net onder de laagste tand/groef
  let zf = null;
  if (plain && plain !== shape) {
    const p = flip(plain).translate(t);
    for (const f of [g.clone().cut(p.clone()), p.cut(g.clone())]) {
      if (!voidShape(f)) zf = Math.min(zf ?? Infinity, f.boundingBox.bounds[0][2] - 1);
    }
  }
  let ix0 = c0[0] + ins, ix1 = c1[0] - ins, iy0 = c0[1] + ins, iy1 = c1[1] - ins;
  if (ix1 - ix0 < 2) { const m = (c0[0] + c1[0]) / 2; ix0 = m - 1; ix1 = m + 1; }
  if (iy1 - iy0 < 2) { const m = (c0[1] + c1[1]) / 2; iy0 = m - 1; iy1 = m + 1; }
  if (zf == null) {
    // geen tanden: wanden beginnen boven de mal die onder het deel zit langs de naden
    const inner = makeBox([ix0, iy0, -1], [ix1, iy1, top + 1]);
    const strip = mold.clone().intersect(makeBox([c0[0], c0[1], base - 0.01], [c1[0], c1[1], top + 1])).cut(inner);
    zf = voidShape(strip) ? base : strip.boundingBox.bounds[1][2];
  }
  zf = Math.max(base, Math.min(zf, top - 2));
  const botReg = makeBox([X0 - 1, Y0 - 1, -1], [X1 + 1, Y1 + 1, zf]).fuse(makeBox([ix0, iy0, -1], [ix1, iy1, top + 1]));
  const bottom = mold.clone().intersect(botReg.clone());
  const ring = mold.cut(botReg);
  const F = 1e4, h = top + 2;
  const prism = (pts) => { let d = draw(pts[0]); for (const q of pts.slice(1)) d = d.lineTo(q); return d.close().sketchOnPlane('XY', -1).extrude(h); };
  const sectors = [
    ['+X', [1, 0], [[ix1, iy0], [ix1 + F, iy0 - F], [ix1 + F, iy1 + F], [ix1, iy1]]],
    ['+Y', [0, 1], [[ix1, iy1], [ix1 + F, iy1 + F], [ix0 - F, iy1 + F], [ix0, iy1]]],
    ['−X', [-1, 0], [[ix0, iy1], [ix0 - F, iy1 + F], [ix0 - F, iy0 - F], [ix0, iy0]]],
    ['−Y', [0, -1], [[ix0, iy0], [ix0 - F, iy0 - F], [ix1 + F, iy0 - F], [ix1, iy0]]],
  ];
  const walls = [];
  for (const [name, n, pts] of sectors) {
    try {
      const w = ring.clone().intersect(prism(pts));
      if (!voidShape(w)) walls.push({ name, n, shape: w });
    } catch { /* geen materiaal in deze sector */ }
  }
  return { kind: 'print', gips: g, bottom, walls, size: [X1 - X0, Y1 - Y0, top], zf, base };
}
