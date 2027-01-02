// Gietbaarheid van een gipsdeel in een open siliconen moedermal, en de moedermal zelf.
//
// Een deel wordt gegoten met één zijde open (het gipsvlak). Bij het lossen gaat het deel
// recht omhoog uit de siliconen. Alles wat boven gipsmateriaal zit en onder het gipsvlak,
// is siliconen die moet buigen: een ondersnijding.
// We meten dat per richting met een raster van kolommen over de projectie van het deel.
import { wandUitsparing } from './gebogen.js';
import { makeBox, makeCylinder, measureArea, measureVolume, measureDistanceBetween, drawRectangle, draw } from 'replicad';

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
  // Meer wanden met een patroon: elk een eigen uitsparing. Eerst de vlakken zoeken, dan pas de master wijzigen.
  const patterns = [], lijst = (opts.patterns || []).filter((P) => P?.desc);
  const place = (v) => { const q = rotDir(v, dir); return [q[0] - (mn[0] + mx[0]) / 2, q[1] - (mn[1] + mx[1]) / 2, q[2] + base - mn[2]]; }; // ruimte van het deel -> op de bodem
  const vlakken = gips1.faces;
  for (const P of [...lijst.filter((q) => !q.desc.wand), ...lijst.filter((q) => q.desc.wand)]) {
    const mg = P.margin ?? 3, th = P.thick ?? 3, pc = P.clearance ?? 0.2, uc = Math.max(0, P.undercut ?? 0.5), ex = P.desc.extra || [0, 0, 0, 0];
    const mee = { on: P.on !== false, patId: P.patId, nr: P.nr };
    if (P.desc.wand) {
      // gebogen wand of zijwand: uitsparing evenwijdig met de wand; enkel onder en boven een achtersnede
      const { wand, up, pull, zij } = P.desc, o = { margin: mg, thick: th, clearance: pc, undercut: uc, up, pull, extra: ex };
      const v0 = measureVolume(m1), uit = orientDown(wandUitsparing(wand, o), dir).translate([-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, base - mn[2]]), vu = Math.abs(measureVolume(uit));
      m1 = m1.fuse(uit);
      const erbij = measureVolume(m1) - v0;   // een mislukte vereniging niet stil laten passeren
      if (!(erbij > 0.5 * vu && erbij < 1.01 * vu) || m1.solids.length !== 1) throw new Error('de uitsparing voor de patroonplaat lukt niet op deze wand');
      const r = 2 * (mg + pc);
      patterns.push({ wand, zij, maat: o, place, W: wand.W - r - ex[0] - ex[1], D: wand.H - r - ex[2] - ex[3], thick: th, undercut: uc, ...mee });
      continue;
    }
    const ds = P.desc;
    let best = null;
    for (const f of vlakken) {
      if (f.geomType !== 'PLANE') continue;
      const n = f.normalAt(f.center).toTuple();
      if (n[2] < 0.999) continue;
      const A = measureArea(f), [fa, fb] = f.boundingBox.bounds;
      const dims = [fb[0] - fa[0], fb[1] - fa[1]].sort((p, q) => p - q);
      if (Math.abs(f.center.z - base - ds.z) > 0.1 || Math.abs(A - ds.A) > 0.01 * ds.A + 1 || Math.abs(dims[0] - ds.dims[0]) > 0.3 || Math.abs(dims[1] - ds.dims[1]) > 0.3) continue;
      best = { A, fa, fb, z: f.center.z };
      break;
    }
    if (!best) continue;
    const ax = imageAxes(dir), rm = rotDir(ax.r, dir), um = rotDir(ax.up, dir);
    // extra rand [links, rechts, onder, boven] van het beeld -> zijden van de master
    const e = (k, s) => (Math.abs(rm[k]) > 0.5 ? ex[rm[k] * s > 0 ? 1 : 0] : ex[um[k] * s > 0 ? 3 : 2]);
    const x0 = best.fa[0] + mg + e(0, -1), x1 = best.fb[0] - mg - e(0, 1), y0 = best.fa[1] + mg + e(1, -1), y1 = best.fb[1] - mg - e(1, 1);
    if (!(x1 - x0 > 5 && y1 - y0 > 5)) continue;
    // achtersnede: de uitsparing wordt naar onder toe 'uc' breder, de siliconen houdt de plaat vast
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w0 = x1 - x0, d0 = y1 - y0;
    let bump;
    if (uc > 0) {
      bump = drawRectangle(w0, d0).sketchOnPlane('XY', [cx, cy, best.z - 0.01])
        .loftWith(drawRectangle(w0 + 2 * uc, d0 + 2 * uc).sketchOnPlane('XY', [cx, cy, best.z + th]));
    } else bump = makeBox([x0, y0, best.z - 0.01], [x1, y1, best.z + th]);
    if (P.on !== false) m1 = m1.fuse(bump);
    patterns.push({ cx, cy, W: w0 - 2 * pc, D: d0 - 2 * pc, z: best.z, thick: th, undercut: uc, ...mee, rDir: [rm[0], rm[1]], upDir: [um[0], um[1]] });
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
  const out = { masterOnPlate, frame, frameB, silMl: Math.round(silVol / 1000), size: [2 * ox, 2 * oy, kh], inner: [2 * px, 2 * py], H, Hm, sil, base, ribH: rh, copies: cnt, gips: [w1, d1, H], patterns: patterns.map((q) => ({ ...q, at, top: base + Hm + sil })).sort((p, q) => (p.nr ?? 0) - (q.nr ?? 0)) };
  if (opts.preview) {
    // siliconen mal: blok binnen het kader boven de bodem, min de master; omgedraaid (holte open naar boven)
    const silicone = makeBox([-px, -py, base], [px, py, kh]).cut(m);
    out.silicone = silicone.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, kh]);
    // gipsdeel zoals het gegoten wordt: open gipsvlak boven
    out.gipsUp = gips1.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Printmal: rechtstreeks gips gieten in een geprinte mal, zonder siliconen.
// Opbouw zoals het siliconenkader: bodemplaat (met kern/holtevorm) + kader met onderflens en
// naadflenzen (klemranden) met driehoekribben. Niets rekt, dus elk printdeel moet vrij weg kunnen:
//  - geen tanden opzij: 2 gelijke L-helften, naad over de diagonaal, lossen schuin naar buiten;
//  - wel tanden opzij: 4 wanden, elk loodrecht op zijn eigen zijde;
//  - kern die niet met de bodem weg kan (gesloten ring, afschuining): vast aan de zijwand waar hij wel mee weg kan.
// Het open gipsvlak is altijd een zijde zonder tanden of groeven.
const voidShape = (s) => { try { return !s.faces.length; } catch { return true; } };
const solidsOf = (s) => (voidShape(s) ? [] : s.solids || [s]);

// tanden (M) en groeven (F) van een deel, met de zijde waar ze op zitten
export function lockFeatures(shape, plain) {
  const [mn, mx] = plain.boundingBox.bounds, out = [];
  for (const [kind, sh] of [['M', shape.clone().cut(plain.clone())], ['F', plain.clone().cut(shape.clone())]]) {
    for (const sol of solidsOf(sh)) {
      const [b0, b1] = sol.boundingBox.bounds, ext = [0, 1, 2].map((a) => b1[a] - b0[a]);
      if (ext[0] * ext[1] * ext[2] < 5) continue;
      let best = null;
      for (const a of [0, 1, 2]) for (const s of [1, -1]) {
        const over = s > 0 ? b1[a] - mx[a] : mn[a] - b0[a];       // > 0: steekt uit, 0: raakt de zijde
        if (kind === 'M' ? over < 0.3 : over < -0.3) continue;
        if (!best || ext[a] < best.d) best = { a, s, d: ext[a], over };
      }
      if (best) out.push({ kind, a: best.a, s: best.s, over: Math.max(0, best.over), solid: sol });
    }
  }
  return out;
}

const volOf = (s) => { try { return voidShape(s) ? 0 : measureVolume(s); } catch { return 0; } };
const opp = (p, q) => p.a === q.a && p.s === -q.s;

// Kernstukken (wat binnen de buitenmaat van het deel vrij is) die met een zijwand mee weg gaan, omdat ze niet
// met de bodem los kunnen: [{ solid, dir }]. null als er een stuk is dat nergens recht weg kan.
function sideCores(cores, shape, open) {
  const [mn, mx] = shape.boundingBox.bounds;
  const vrij = (c, d) => [0.01, 0.1, 0.4, 0.8].every((k) => {
    const t = [0, 0, 0]; t[d.a] = d.s * k * (mx[d.a] - mn[d.a]);
    return volOf(c.clone().translate(t).intersect(shape.clone())) < 5;
  });
  const bodem = DIRS.find((q) => opp(q, open)), zij = DIRS.filter((q) => q.a !== open.a), out = [];
  for (const c of cores) {
    if (vrij(c, bodem)) continue;
    const dir = zij.find((q) => vrij(c, q));
    if (!dir) return null;
    out.push({ solid: c, dir });
  }
  return out;
}

// Open zijde voor de printmal. Dat vlak wordt afgestreken: er mag dus nooit een tand of groef in zitten.
// Niets rekt, dus de vorm zelf mag nergens vastzitten. Liefst gaat de hele kern met de bodem mee (en dan de
// losrichting van de siliconen mal); kan dat niet, dan ligt het deel op zijn kant en neemt een zijwand de kern mee.
export function printDir(shape, plain, pull, feats = lockFeatures(shape, plain)) {
  const an = castAnalysis(plain.mesh({ tolerance: 0.15, angularTolerance: 0.25 }));
  const [mn, mx] = plain.boundingBox.bounds;
  const locks = (d) => feats.filter((f) => f.a === d.a && f.s === d.s).length;
  const score = (d) => (d.vol > 200 ? 1e7 + d.vol : 0) + locks(d) * 1e5
    + (pull && d.a === pull.a && d.s === pull.s ? 0 : 10) + (mx[d.a] - mn[d.a]) * 0.01;
  const dirs = [...an.dirs].sort((x, y) => score(x) - score(y));
  const pick = (d, ok, side = []) => ({ ...DIRS.find((q) => q.a === d.a && q.s === d.s), vol: d.vol, ok, side });
  if (dirs[0].vol <= 200 && !locks(dirs[0])) return pick(dirs[0], true);
  const cores = solidsOf(makeBox(mn, mx).cut(plain.clone())).filter((c) => volOf(c) > 1);
  // laagste mal eerst
  for (const d of dirs.filter((q) => !locks(q)).sort((x, y) => (mx[x.a] - mn[x.a]) - (mx[y.a] - mn[y.a]) || score(x) - score(y))) {
    const side = sideCores(cores, shape, d);
    if (side) return pick(d, true, side);
  }
  return pick([...dirs].sort((x, y) => x.vol - y.vol)[0], false); // niet losbaar: de stand met de minste ondersnijding
}

export function printMold(shape, plain, pull, opts = {}) {
  const wt = opts.wall ?? 5, base = opts.base ?? 3, fl = opts.flange ?? 20, ft = Math.max(3, opts.flangeT ?? wt);
  const tol = Math.max(0, opts.ribTol ?? 0.2), g0 = tol * Math.SQRT2;
  const nr = Math.max(1, Math.round(opts.ribs ?? 1)), ribAt = Array.from({ length: nr }, (_, i) => fl * (i + 1) / (nr + 1)); // ribben verdeeld over de flens
  const rh = Math.max(0.2, Math.min(opts.ribH ?? 1, ft * 0.8 - g0, fl / (2 * (nr + 1)) - g0)), gh = rh + g0;
  const wf = lockFeatures(shape, plain), dir = printDir(shape, plain, pull, wf);
  const flip = (s) => orientDown(s, dir).rotate(180, [0, 0, 0], [1, 0, 0]);
  const p0 = flip(plain), [mn, mx] = p0.boundingBox.bounds;
  // zijde van elke tand/groef in de stand van de mal
  const turn = (v) => { const r = rotDir(v, dir); return [r[0], -r[1], -r[2]]; };
  const feats0 = wf.map((f) => { const v = [0, 0, 0]; v[f.a] = f.s; return { ...f, n: turn(v).map(Math.round) }; });
  const over = (n) => Math.max(0, ...feats0.filter((f) => f.kind === 'M' && f.n.every((v, k) => v === n[k])).map((f) => f.over));
  const bt = base + over([0, 0, -1]);                       // bodemplaat: dikte onder een eventuele tand
  const t = [-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, bt - mn[2]];
  const gips = flip(shape).translate(t), body = p0.translate(t);
  const feats = feats0.map((f) => ({ ...f, solid: flip(f.solid).translate(t) }));
  const at = (kind, n) => feats.filter((f) => f.kind === kind && f.n.every((v, k) => v === n[k]));
  const cx = (mx[0] - mn[0]) / 2, cy = (mx[1] - mn[1]) / 2, top = bt + mx[2] - mn[2];
  const ox1 = cx + over([1, 0, 0]) + wt, ox0 = -cx - over([-1, 0, 0]) - wt, oy1 = cy + over([0, 1, 0]) + wt, oy0 = -cy - over([0, -1, 0]) - wt;
  const box = (x0, y0, z0, x1, y1, z1) => makeBox([x0, y0, z0], [x1, y1, z1]);
  const prism = (pts, z0, z1) => { let d = draw(pts[0]); for (const q of pts.slice(1)) d = d.lineTo(q); return d.close().sketchOnPlane('XY', z0).extrude(z1 - z0); };
  const inside = () => box(-cx, -cy, bt, cx, cy, top);

  // bodem: plaat + alles wat binnen de buitenmaat van het deel vrij is (kern, holtevorm)
  let bottom = box(ox0 - fl, oy0 - fl, 0, ox1 + fl, oy1 + fl, bt);
  // kernstukken die met een zijwand mee gaan, in de stand van de mal
  const side = dir.side.map(({ solid, dir: d }) => { const e = [0, 0, 0]; e[d.a] = d.s; return { n: turn(e).map(Math.round), solid: flip(solid).translate(t) }; });
  let core = inside().cut(body.clone());
  for (const c of side) core = core.cut(c.solid.clone());
  if (!voidShape(core)) bottom = bottom.fuse(core);
  for (const f of at('F', [0, 0, -1])) bottom = bottom.fuse(f.solid.clone());
  for (const f of at('M', [0, 0, -1])) bottom = bottom.cut(f.solid.clone());
  // driehoekrib rondom op de plaat, groef onder de flens
  const ring = (r, h) => {
    const R = (d, z) => drawRectangle(ox1 - ox0 + 2 * (r + d), oy1 - oy0 + 2 * (r + d)).translate((ox0 + ox1) / 2, (oy0 + oy1) / 2).sketchOnPlane('XY', z);
    return R(h, bt).loftWith(R(0, bt + h), { ruled: true }).cut(R(-h, bt).loftWith(R(0, bt + h), { ruled: true }));
  };
  for (const r of ribAt) bottom = bottom.fuse(ring(r, rh));

  // kader
  const sides = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]];
  const four = sides.some((n) => at('M', n).length || at('F', n).length) || side.length > 0;
  const corners = [[1, 1, ox1, oy1], [-1, 1, ox0, oy1], [-1, -1, ox0, oy0], [1, -1, ox1, oy0]];
  const q = Math.SQRT1_2, used = four ? [0, 1, 2, 3] : [0, 2];
  let frame = box(ox0, oy0, bt, ox1, oy1, top).fuse(box(ox0 - fl, oy0 - fl, bt, ox1 + fl, oy1 + fl, bt + ft));
  for (const k of used) {                                     // naadflens over de diagonaal
    const [sx, sy, X, Y] = corners[k], e = Math.max(Math.abs(X) - cx, Math.abs(Y) - cy) + fl, w = ft * q;
    const A = [sx * cx, sy * cy], B = [sx * (cx + e), sy * (cy + e)], o = [-sy * w, sx * w];
    const strip = prism([[A[0] + o[0], A[1] + o[1]], [B[0] + o[0], B[1] + o[1]], [B[0] - o[0], B[1] - o[1]], [A[0] - o[0], A[1] - o[1]]], bt, top);
    frame = frame.fuse(strip.intersect(box(ox0 - fl, oy0 - fl, bt, ox1 + fl, oy1 + fl, top)));
  }
  frame = frame.cut(inside());
  for (const r of ribAt) frame = frame.cut(ring(r, gh));
  for (const n of sides) for (const f of at('M', n)) frame = frame.cut(f.solid.clone());
  // staande rib op de naadflens: driehoek van 45°, zoals op de bodem. De naad loopt over de diagonaal, dus is een
  // ruit met het hart op de naad (halve diagonaal h) een vierkant evenwijdig aan X en Y; elke kant toont de helft.
  const rib = (k, r, h) => {
    const [sx, sy, X, Y] = corners[k], e = Math.max(Math.abs(X) - cx, Math.abs(Y) - cy) + r, c = [sx * (cx + e), sy * (cy + e)], m = h * q;
    return box(c[0] - m, c[1] - m, bt + ft, c[0] + m, c[1] + m, top);
  };
  const F = 2000, C = corners.map(([sx, sy]) => [sx * cx, sy * cy]), far = (k) => [C[k][0] + corners[k][0] * F, C[k][1] + corners[k][1] * F];
  const parts = four
    ? [['+X', [1, 0], 3, 0, []], ['+Y', [0, 1], 0, 1, []], ['-X', [-1, 0], 1, 2, []], ['-Y', [0, -1], 2, 3, []]]
    : [['helft', [-1, 1], 0, 2, [1]], ['helft-2', [1, -1], 2, 0, [3]]];
  const walls = [];
  for (const [name, n, from, to, mid] of parts) {
    // sector tussen twee hoeken (tegen de klok), binnenkant valt in het deel
    const poly = four ? [C[from], far(from), far(to), C[to]] : [C[from], far(from), ...mid.map(far), far(to), C[to]];
    let w = frame.clone().intersect(prism(poly, -1, top + 1));
    for (const s of sides) if (four && s[0] === n[0] && s[1] === n[1]) for (const f of at('F', s)) w = w.fuse(f.solid.clone());
    const kern = four ? side.filter((c) => c.n[0] === n[0] && c.n[1] === n[1]) : [];
    for (const c of kern) w = w.fuse(c.solid.clone());
    for (const r of ribAt) w = w.fuse(rib(from, r, rh).intersect(frame.clone())).cut(rib(to, r, gh));
    const l = Math.hypot(...n);
    walls.push({ name, n: n.map((v) => v / l), shape: w, plat: kern.some((c) => overhang(c.solid)) });
  }
  // ruimte van het deel -> printmal; zijkern: de holtevorm zit daar (deels) aan een wand in plaats van aan de bodem
  const place = (v) => turn(v).map((q, k) => q + t[k]);
  return { kind: 'print', place, zijkern: side.length > 0, dir, gips, bottom, walls, four, size: [ox1 - ox0 + 2 * fl, oy1 - oy0 + 2 * fl, top], base: bt };
}

// heeft een kernstuk aan een staande wand vlakken die steiler dan 45° overhangen? (het eindvlak tegen de wand telt niet)
function overhang(solid) {
  const { vertices: V, triangles: T } = solid.mesh({ tolerance: 0.2, angularTolerance: 0.3 });
  const P = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]];
  for (let k = 0; k < T.length; k += 3) {
    const [a, b, c] = [P(T[k]), P(T[k + 1]), P(T[k + 2])], u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
    if (l > 1 && n[2] / l < -0.75) return true;
  }
  return false;
}

// printdelen met naam, in printstand: bodem en kader rechtop op de flens; een wand met een liggende kern
// op zijn rug (op de flensranden), zodat de kern recht omhoog staat.
export function printMoldParts(mm) {
  const r = [['bodem', mm.bottom.clone()]];
  const down = (w) => {
    let s = w.shape.clone();
    if (w.plat) s = w.n[0] ? s.rotate(w.n[0] > 0 ? 90 : -90, [0, 0, 0], [0, 1, 0]) : s.rotate(w.n[1] > 0 ? -90 : 90, [0, 0, 0], [1, 0, 0]);
    return s.translate([0, 0, -s.boundingBox.bounds[0][2]]);
  };
  if (mm.four) for (const w of mm.walls) r.push([`wand${w.name}`, down(w)]);
  else r.push(['kaderhelft-x2', down(mm.walls[0])]);
  return r;
}
