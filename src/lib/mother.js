// Gietbaarheid van een gipsdeel in een open siliconen moedermal, en de moedermal zelf.
//
// Een deel wordt gegoten met één zijde open (het gipsvlak). Bij het lossen gaat het deel
// recht omhoog uit de siliconen. Alles wat boven gipsmateriaal zit en onder het gipsvlak,
// is siliconen die moet buigen: een ondersnijding.
// We meten dat per richting met een raster van kolommen over de projectie van het deel.
import { makeBox } from 'replicad';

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

// Moedermal: bodemplaat met de master erop (open gipsvlak tegen de bodem) en een los kader
// dat rond de bodemplaat schuift. Siliconen giet je tot 'sil' mm boven de master.
export function motherMold(shape, dir, opts = {}) {
  const sil = opts.sil ?? 8, base = opts.base ?? 3, wt = opts.wall ?? 2.4, cl = opts.clearance ?? 0.3;
  let m = orientDown(shape, dir);
  const [mn, mx] = m.boundingBox.bounds;
  m = m.translate([-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, base - mn[2]]);
  const W = mx[0] - mn[0], D = mx[1] - mn[1], H = mx[2] - mn[2];
  const px = W / 2 + sil, py = D / 2 + sil;
  const plate = makeBox([-px, -py, 0], [px, py, base]);
  const masterOnPlate = plate.fuse(m);
  const ix = px + cl, iy = py + cl, kh = base + H + sil;
  const frame = makeBox([-ix - wt, -iy - wt, 0], [ix + wt, iy + wt, kh]).cut(makeBox([-ix, -iy, -1], [ix, iy, kh + 1]));
  const silVol = (2 * px) * (2 * py) * (H + sil) - (opts.pieceVolume ?? 0);
  const out = { masterOnPlate, frame, silMl: Math.round(silVol / 1000), size: [2 * (ix + wt), 2 * (iy + wt), kh], H };
  if (opts.preview) {
    // siliconen mal: blok binnen het kader boven de bodem, min de master; omgedraaid (holte open naar boven)
    const silicone = makeBox([-px, -py, base], [px, py, base + H + sil]).cut(m);
    out.silicone = silicone.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H + sil]);
    // gipsdeel zoals het gegoten wordt: open gipsvlak boven
    out.gipsUp = m.rotate(180, [0, 0, 0], [1, 0, 0]).translate([0, 0, base + H]);
  }
  return out;
}
