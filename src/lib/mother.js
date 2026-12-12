// Gietbaarheid van een gipsdeel in een open siliconen moedermal, en de moedermal zelf.
//
// Een deel wordt gegoten met één zijde open (het gipsvlak). Bij het lossen gaat het deel
// recht omhoog uit de siliconen. Alles wat boven gipsmateriaal zit en onder het gipsvlak,
// is siliconen die moet buigen: een ondersnijding.
// We meten dat per richting met een raster van kolommen over de projectie van het deel.
import { makeBox, makeCylinder } from 'replicad';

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

// Moedermal in 3 printdelen (ontwerp Steven): bodem met de master erop en 2 identieke kaderhelften.
// Kaderhelft = dunne wand + flens onderaan (ligt op de bodem) + flens op de naad (deelvlak x = 0).
// Afdichting: halfronde rib (straal r) op de bodem in het midden van de onderflens, groef in het kader;
// op de naad rib aan de ene kant, groef aan de andere: helft B = helft A 180° gedraaid.
// Siliconen tot 'sil' mm rond en boven de master; het kader is meteen de buitenkant van de siliconen.
export function motherMold(shape, dir, opts = {}) {
  const sil = opts.sil ?? 10, base = opts.base ?? 2, wt = opts.wall ?? 2, fl = opts.flange ?? 13;
  const r = Math.min(opts.bead ?? 1, base * 0.6, wt * 0.6, fl / 4);
  let m = orientDown(shape, dir);
  const [mn, mx] = m.boundingBox.bounds;
  m = m.translate([-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, base - mn[2]]);
  const W = mx[0] - mn[0], D = mx[1] - mn[1], H = mx[2] - mn[2];
  const px = W / 2 + sil, py = D / 2 + sil;            // binnenmaat kader = siliconenblok
  const ox = px + wt + fl, oy = py + wt + fl;          // buitenmaat bodem en flenzen
  const kh = base + H + sil;                           // bovenkant kader
  const dx = px + wt + fl / 2, dy = py + wt + fl / 2;  // hartlijn ribben
  const L = kh - base;
  // rib/groef-ring op z = base (4 cilinders, hoeken overlappen)
  const ring = () => makeCylinder(r, 2 * dx + 2 * r, [-dx - r, dy, base], [1, 0, 0])
    .fuse(makeCylinder(r, 2 * dx + 2 * r, [-dx - r, -dy, base], [1, 0, 0]))
    .fuse(makeCylinder(r, 2 * dy + 2 * r, [dx, -dy - r, base], [0, 1, 0]))
    .fuse(makeCylinder(r, 2 * dy + 2 * r, [-dx, -dy - r, base], [0, 1, 0]));
  const plate = makeBox([-ox, -oy, 0], [ox, oy, base]).fuse(ring());
  const masterOnPlate = plate.fuse(m);
  // kaderhelft (x <= 0)
  const inner = () => makeBox([-px, -py, base - 1], [px, py, kh + 1]);
  let frame = makeBox([-px - wt, -py - wt, base], [px + wt, py + wt, kh])      // wand
    .fuse(makeBox([-ox, -oy, base], [ox, oy, base + wt]))                     // onderflens
    .fuse(makeBox([-wt, -oy, base], [wt, oy, kh]))                            // naadflenzen
    .cut(inner())
    .intersect(makeBox([-ox - 1, -oy - 1, base - 1], [0, oy + 1, kh + 1]));
  frame = frame.fuse(makeCylinder(r, L, [0, dy, base]))                       // rib op de naad
    .cut(makeCylinder(r, L + 2, [0, -dy, base - 1]))                          // groef op de naad
    .cut(ring());                                                             // groef onderaan
  const frameB = frame.clone().rotate(180, [0, 0, 0], [0, 0, 1]);
  const silVol = (2 * px) * (2 * py) * (H + sil) - (opts.pieceVolume ?? 0);
  const out = { masterOnPlate, frame, frameB, silMl: Math.round(silVol / 1000), size: [2 * ox, 2 * oy, kh], H, base };
  if (opts.preview) {
    // siliconen mal: blok binnen het kader boven de bodem, min de master; omgedraaid (holte open naar boven)
    const silicone = makeBox([-px, -py, base], [px, py, base + H + sil]).cut(m);
    out.silicone = silicone.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H + sil]);
    // gipsdeel zoals het gegoten wordt: open gipsvlak boven
    out.gipsUp = m.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H]);
  }
  return out;
}
