// SVG-bestand → omtrekken voor een profiel, in mm met y omhoog. Gebruikt de DOMParser van de browser.
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { kiesOmtrekken } from './profiel.js';

const MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, q: 0.25 };
const lengte = (v) => { const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(v || ''); return m ? { n: Number(m[1]), e: m[2].toLowerCase() } : null; };

// mm per tekeneenheid
function schaalVan(root, tekst) {
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const b = lengte(root.getAttribute('width')), h = lengte(root.getAttribute('height'));
  // Illustrator rekent in punten en schrijft geen eenheid
  const px = /Adobe Illustrator/i.test(tekst) ? MM.pt : MM.px;
  const mm = (l) => (l && l.n > 0 && l.e !== '%' ? l.n * (l.e === 'px' || !l.e ? px : MM[l.e] || px) : null);
  const geldig = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  const S = geldig ? [[mm(b), vb[2]], [mm(h), vb[3]]].filter(([l]) => l).map(([l, v]) => l / v) : [];
  const schaal = S.length ? Math.min(...S) : px; // zoals een browser: passend in het blad
  return { schaal, blad: geldig ? [vb[2] * schaal, vb[3] * schaal] : mm(b) && mm(h) ? [mm(b), mm(h)] : null };
}
// ellipsboog → béziers van hoogstens een kwart
function boog(c) {
  const vol = 2 * Math.PI;
  let d = c.aEndAngle - c.aStartAngle;
  const gelijk = Math.abs(d) < Number.EPSILON;
  while (d < 0) d += vol; while (d > vol) d -= vol;
  if (d < Number.EPSILON) d = gelijk ? 0 : vol;
  if (c.aClockwise && !gelijk) d = d === vol ? -vol : d - vol;
  const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2) - 1e-6)), st = d / n, k = (4 / 3) * Math.tan(st / 4);
  const co = Math.cos(c.aRotation), si = Math.sin(c.aRotation);
  const wereld = (x, y) => [c.aX + x * co - y * si, c.aY + x * si + y * co];
  return Array.from({ length: n }, (_, i) => {
    const a = c.aStartAngle + i * st, b = a + st, rx = c.xRadius, ry = c.yRadius;
    return [...wereld(rx * Math.cos(a), ry * Math.sin(a)), ...wereld(rx * (Math.cos(a) - k * Math.sin(a)), ry * (Math.sin(a) + k * Math.cos(a))),
      ...wereld(rx * (Math.cos(b) + k * Math.sin(b)), ry * (Math.sin(b) - k * Math.cos(b))), ...wereld(rx * Math.cos(b), ry * Math.sin(b))];
  });
}
function stukken(c) {
  if (c.isLineCurve) return [[c.v1.x, c.v1.y, c.v2.x, c.v2.y]];
  if (c.isCubicBezierCurve) return [[c.v0.x, c.v0.y, c.v1.x, c.v1.y, c.v2.x, c.v2.y, c.v3.x, c.v3.y]];
  if (c.isQuadraticBezierCurve) {
    const { v0: a, v1: b, v2: d } = c;
    return [[a.x, a.y, a.x + (2 / 3) * (b.x - a.x), a.y + (2 / 3) * (b.y - a.y), d.x + (2 / 3) * (b.x - d.x), d.y + (2 / 3) * (b.y - d.y), d.x, d.y]];
  }
  if (c.isEllipseCurve) return boog(c);
  const P = c.getPoints(16); return P.slice(1).map((p, i) => [P[i].x, P[i].y, p.x, p.y]);
}
const onzichtbaar = (n) => { for (let e = n; e?.getAttribute; e = e.parentNode) if (e.getAttribute('display') === 'none' || /display\s*:\s*none/.test(e.getAttribute('style') || '')) return true; return false; };

export function leesSvg(tekst) {
  const doc = new DOMParser().parseFromString(tekst, 'image/svg+xml'), root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.nodeName.toLowerCase().replace(/^.*:/, '') !== 'svg') throw new Error('geen geldig SVG-bestand');
  const { schaal, blad } = schaalVan(root, tekst);
  const lader = new SVGLoader(); lader.defaultDPI = 96;
  const lijst = [];
  for (const p of lader.parse(tekst).paths) {
    const node = p.userData?.node;
    if (!node || node.closest('clipPath, mask, pattern, marker') || onzichtbaar(node)) continue;
    for (const sp of p.subPaths) {
      const s = sp.curves.flatMap(stukken).map((q) => q.map((v, i) => (i % 2 ? -v : v) * schaal));
      if (s.length && s.every((q) => q.every(Number.isFinite))) lijst.push({ dicht: !!sp.autoClose || /^(polygon|circle|ellipse|rect)$/.test(node.nodeName), s });
    }
  }
  const uit = kiesOmtrekken(lijst, blad);
  if (!uit.length) throw new Error(doc.querySelector('text') ? 'enkel tekst gevonden, geen lijnen' : 'geen lijnen gevonden');
  return uit;
}
