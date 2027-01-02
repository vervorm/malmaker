// Maldelen samenvoegen (Steven 2 jan 2027): twee of meer buren worden één blok.
// Bewaard per vak van de basisvorm (index langs X, Y, Z tussen de naden), zodat het ook klopt als de vorm herhaald wordt.
const key = (c) => c.join();
const half = (c) => c.findIndex((v) => v % 1);

// vaknummer in de basisvorm voor elk vak van de variant; een geëxtrudeerd stuk in vlak n krijgt n + 0.5
export function vakken(grid, gridBasis, naarBasis) {
  return grid.map((g, a) => Array.from({ length: g.length + 1 }, (_, i) => {
    if (!g.length) return 0;
    const x = naarBasis(a, i === 0 ? g[0] - 1 : i === g.length ? g[i - 1] + 1 : (g[i - 1] + g[i]) / 2);
    const op = gridBasis[a].findIndex((v) => Math.abs(v - x) < 0.01);
    return op >= 0 ? op + 0.5 : gridBasis[a].filter((v) => v < x).length;
  }));
}
export const vakVan = (lab, c) => c.map((i, a) => lab[a][i]);

function samen(groepen, p, q) {
  if (key(p) === key(q)) return true;
  if (groepen.some((g) => g.some((c) => key(c) === key(p)) && g.some((c) => key(c) === key(q)))) return true;
  const h = half(p) >= 0 ? half(p) : half(q);
  if (h < 0) return false;
  // geëxtrudeerd stuk: volgt zijn buren als die aan beide kanten hetzelfde samengevoegd zijn
  const rond = (c, f) => c.map((v, a) => (a === h ? f(v) : v));
  return samen(groepen, rond(p, Math.floor), rond(q, Math.floor)) && samen(groepen, rond(p, Math.ceil), rond(q, Math.ceil));
}
// vakken van de variant die samen één maldeel zijn (enkel groepen van 2 of meer)
export function groepenInVariant(lab, groepen) {
  if (!groepen.length) return [];
  const n = lab.map((l) => l.length), cellen = [], ouder = new Map();
  for (let k = 0; k < n[2]; k++) for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) { cellen.push([i, j, k]); ouder.set(key([i, j, k]), key([i, j, k])); }
  const top = (k) => { while (ouder.get(k) !== k) k = ouder.get(k); return k; };
  for (const c of cellen) for (const a of [0, 1, 2]) {
    if (c[a] + 1 >= n[a]) continue;
    const d = [...c]; d[a]++;
    const p = vakVan(lab, c), q = vakVan(lab, d);
    // twee herhalingen van hetzelfde vak blijven altijd aparte maldelen
    if (p[a] !== q[a] && samen(groepen, p, q)) ouder.set(top(key(d)), top(key(c)));
  }
  const g = new Map();
  for (const c of cellen) { const t = top(key(c)); g.set(t, [...(g.get(t) || []), c]); }
  return [...g.values()].filter((l) => l.length > 1);
}
export function voegToe(groepen, cellen) {
  const ks = new Set(cellen.map(key)), raakt = groepen.filter((g) => g.some((c) => ks.has(key(c))));
  const m = new Map([...raakt.flat(), ...cellen].map((c) => [key(c), c]));
  return [...groepen.filter((g) => !raakt.includes(g)), [...m.values()]];
}
export function splits(groepen, cellen) {
  const ks = new Set(cellen.flatMap((c) => [c.map(Math.floor), c.map(Math.ceil), c]).map(key));
  return groepen.filter((g) => !g.some((c) => ks.has(key(c))));
}
// naden toegevoegd of verwijderd: een groep blijft enkel als al zijn vakken nog dezelfde grenzen hebben.
// Evenveel naden (een vlak verschoven): alles blijft.
export function pasAan(groepen, oud, nieuw) {
  const map = oud.map((o, a) => {
    const w = nieuw[a];
    if (o.length === w.length) return (i) => i;
    const grens = (g, i) => [i === 0 ? -Infinity : g[i - 1], i === g.length ? Infinity : g[i]];
    const gelijk = (p, q) => p === q || Math.abs(p - q) < 0.01;
    return (i) => {
      if (i % 1) { const r = w.findIndex((v) => gelijk(v, o[Math.floor(i)])); return r < 0 ? null : r + 0.5; }
      const [l, h] = grens(o, i);
      for (let j = 0; j <= w.length; j++) { const [p, q] = grens(w, j); if (gelijk(l, p) && gelijk(h, q)) return j; }
      return null;
    };
  });
  return groepen.map((g) => g.map((c) => c.map((v, a) => map[a](v)))).filter((g) => g.every((c) => c.every((v) => v !== null)));
}
