// Instelbare basisvormen (Steven 1 jan 2027): scherp van zichzelf, maten aanpasbaar, per rand af te ronden.
// Basis op z = 0, midden op de oorsprong. Een basis is gewone data: { id, maten: {...}, rand: { randnaam: straal } }.
import { makeBaseBox, makeCylinder, draw, measureVolume } from 'replicad';

export const BASISVORMEN = [
  { id: 'kubus', label: 'Kubus', maten: [['b', 'Breedte X', 100], ['d', 'Diepte Y', 100], ['h', 'Hoogte Z', 70]] },
  { id: 'cilinder', label: 'Cilinder', maten: [['dia', 'Diameter', 100], ['h', 'Hoogte Z', 80]] },
  { id: 'beker', label: 'Beker', maten: [['onder', 'Ø onder', 80], ['boven', 'Ø boven', 110], ['h', 'Hoogte Z', 90]] },
];
export const MAAT_MIN = 5, MAAT_MAX = 1000;
const defOf = (id) => BASISVORMEN.find((v) => v.id === id);
export const nieuweBasis = (id) => ({ id, maten: Object.fromEntries(defOf(id).maten.map(([k, , v]) => [k, v])), rand: {} });

// opgeslagen of geladen basis nakijken; null als het geen geldige basis is
export function leesBasis(b) {
  const def = b && defOf(b.id);
  if (!def) return null;
  const uit = nieuweBasis(b.id);
  for (const [k] of def.maten) { const v = Number(b.maten?.[k]); if (v >= MAAT_MIN && v <= MAAT_MAX) uit.maten[k] = v; }
  for (const { key } of randen(uit)) { const r = Number(b.rand?.[key]); if (r > 0) uit.rand[key] = r; }
  return uit;
}

// scherpe randen als punten in de ruimte; vlak = de twee vlakken die er samenkomen
export function randen({ id, maten: m }) {
  if (id === 'kubus') {
    const x = m.b / 2, y = m.d / 2, uit = [];
    for (const [zn, z] of [['onder', 0], ['boven', m.h]]) {
      uit.push({ key: `${zn}-voor`, vlak: [zn, 'voor'], pts: [[-x, -y, z], [x, -y, z]] });
      uit.push({ key: `${zn}-achter`, vlak: [zn, 'achter'], pts: [[-x, y, z], [x, y, z]] });
      uit.push({ key: `${zn}-links`, vlak: [zn, 'links'], pts: [[-x, -y, z], [-x, y, z]] });
      uit.push({ key: `${zn}-rechts`, vlak: [zn, 'rechts'], pts: [[x, -y, z], [x, y, z]] });
    }
    for (const [yn, py] of [['voor', -y], ['achter', y]]) for (const [xn, px] of [['links', -x], ['rechts', x]]) {
      uit.push({ key: `${yn}-${xn}`, vlak: [yn, xn], pts: [[px, py, 0], [px, py, m.h]] });
    }
    return uit;
  }
  const [ro, rb] = id === 'cilinder' ? [m.dia / 2, m.dia / 2] : [m.onder / 2, m.boven / 2];
  const cirkel = (r, z) => Array.from({ length: 97 }, (_, i) => [r * Math.cos((i * Math.PI) / 48), r * Math.sin((i * Math.PI) / 48), z]);
  return [
    { key: 'onder', vlak: ['onder', 'mantel'], pts: cirkel(ro, 0) },
    { key: 'boven', vlak: ['boven', 'mantel'], pts: cirkel(rb, m.h) },
  ];
}

// afstand van een punt tot elk scherp vlak
function vlakAfstanden({ id, maten: m }, [x, y, z]) {
  const uit = { onder: Math.abs(z), boven: Math.abs(m.h - z) };
  if (id === 'kubus') return { ...uit, links: Math.abs(x + m.b / 2), rechts: Math.abs(x - m.b / 2), voor: Math.abs(y + m.d / 2), achter: Math.abs(y - m.d / 2) };
  const [ro, rb] = id === 'cilinder' ? [m.dia / 2, m.dia / 2] : [m.onder / 2, m.boven / 2];
  const s = (rb - ro) / m.h;
  return { ...uit, mantel: Math.abs(Math.hypot(x, y) - ro - s * z) / Math.hypot(1, s) };
}
// welke randen horen bij een aangeklikt punt op de vorm: alle randen van dat vlak, of de afgeronde rand zelf
export function randenBijPunt(basis, p) {
  const d = vlakAfstanden(basis, p), [[vlak, a]] = Object.entries(d).sort((q, r) => q[1] - r[1]);
  const R = randen(basis);
  // marge voor de mesh van een ronde mantel (koorden) en afgeronde klikpunten
  if (a > 0.3) {
    const op = R.filter((r) => basis.rand[r.key]).sort((q, r) => d[q.vlak[0]] + d[q.vlak[1]] - d[r.vlak[0]] - d[r.vlak[1]])[0];
    if (op) return [op.key];
  }
  return R.filter((r) => r.vlak.includes(vlak)).map((r) => r.key);
}
// randen aan- of uitzetten: staan ze allemaal al op deze straal, dan gaan ze terug naar scherp
export function wisselRanden(rand, keys, r) {
  const uit = { ...rand }, weg = keys.every((k) => uit[k] === r);
  for (const k of keys) if (weg) delete uit[k]; else uit[k] = r;
  return uit;
}

function scherp({ id, maten: m }) {
  if (id === 'kubus') return makeBaseBox(m.b, m.d, m.h);
  if (id === 'cilinder') return makeCylinder(m.dia / 2, m.h, [0, 0, 0]);
  return draw([0, 0]).hLineTo(m.onder / 2).lineTo([m.boven / 2, m.h]).hLineTo(0).close().sketchOnPlane('XZ').revolve([0, 0, 1]);
}
const PAST_NIET = 'De afronding past niet op deze maten';
export function maakBasis(basis) {
  const s = scherp(basis), R = randen(basis).filter((r) => basis.rand[r.key]);
  if (!R.length) return s;
  const rond = basis.id !== 'kubus';
  const straal = (e) => {
    if (rond) {
      if (e.geomType !== 'CIRCLE') return null;
      const z = e.pointAt(0.5).z;
      const r = R.find((q) => Math.abs(q.pts[0][2] - z) < 1e-3);
      return r ? basis.rand[r.key] : null;
    }
    const p = e.pointAt(0.5).toTuple();
    const r = R.find((q) => q.pts[0].every((v, i) => Math.abs((v + q.pts[1][i]) / 2 - p[i]) < 1e-3));
    return r ? basis.rand[r.key] : null;
  };
  const v0 = measureVolume(s);
  let uit;
  try { uit = s.fillet(straal); } catch { throw new Error(PAST_NIET); }
  // OpenCascade geeft bij een te grote straal soms een kapotte vorm in plaats van een fout
  const v1 = measureVolume(uit), [lo, hi] = uit.boundingBox.bounds, [lo0, hi0] = scherp(basis).boundingBox.bounds;
  const buiten = lo.some((v, i) => v < lo0[i] - 0.1) || hi.some((v, i) => v > hi0[i] + 0.1);
  if (uit.solids.length !== 1 || !(v1 > 0) || Math.abs(v1 - v0) < 1e-6 || buiten) throw new Error(PAST_NIET);
  return uit.solids[0];
}

// snijvlak of naad laten meebewegen als een maat wijzigt: de afstand tot het dichtste ijkpunt (begin, midden, einde) blijft gelijk
export function verplaats(pos, oud, nieuw) {
  if (Math.abs(oud.min - nieuw.min) < 1e-6 && Math.abs(oud.max - nieuw.max) < 1e-6) return pos;
  const ijk = (q) => [(q.min + q.max) / 2, q.min, q.max];
  const A = ijk(oud), B = ijk(nieuw);
  let k = 0;
  A.forEach((v, i) => { if (Math.abs(pos - v) < Math.abs(pos - A[k]) - 1e-6) k = i; });
  return Math.round((B[k] + pos - A[k]) * 1000) / 1000;
}
