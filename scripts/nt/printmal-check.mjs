// Controle printmal op echte maldelen: eerst de bodem weg, dan de wanden. Botsing, overlap en lek moeten 0 zijn,
// en in het open gipsvlak mag nooit een tand of groef zitten (dat vlak wordt afgestreken).
// Sneller: in delen tegelijk, bv. `for i in 0 1 2 3; do node scripts/nt/printmal-check.mjs $i 4 & done; wait`.
import opencascade from 'replicad-opencascadejs';
import { setOC, makeBox, makeCylinder, measureVolume } from 'replicad';
import { readFileSync } from 'node:fs';
setOC(await opencascade({ wasmBinary: readFileSync('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') }));
const { printMold, printMoldParts, lockFeatures } = await import('../../src/lib/mother.js');
const v = (s) => (s.faces.length ? measureVolume(s) : 0);
const los = (a, b, d) => { const [p, q] = a.boundingBox.bounds, [r, t] = b.boundingBox.bounds; return [0, 1, 2].some((k) => p[k] + d[k] > t[k] + 0.01 || q[k] + d[k] < r[k] - 0.01); };
const hit = (a, b, d) => los(a, b, d) ? 0 : v(a.clone().translate(d).intersect(b.clone()));
const [PART, OF] = [Number(process.argv[2] || 0), Number(process.argv[3] || 1)];
const fouten = [];
const RIBS = Number(process.env.RIBS || 1);
export function check(name, shape, plain, pull, vast) {
  const mm = printMold(shape, plain, pull, { ribs: RIBS });
  const D = [0.05, 0.5, 2, 5, 10, 40, 90, 170];
  const all = [['bodem', mm.bottom, [0, 0, -1]], ...mm.walls.map((w) => [w.name, w.shape, [...w.n, 0]])];
  const bots = all.map(([, s, d]) => Math.max(hit(s, mm.gips, [0, 0, 0]), ...D.map((k) => hit(s, mm.gips, d.map((q) => q * k)))));
  const res = all.map(([n, s], i) => `${n}:${bots[i].toFixed(1)}/${s.solids.length}`);
  // wanden onderling bij het openen (ribben op de naadflens mogen niet haken); bodem is dan al weg
  let haak = 0; for (const w of mm.walls) for (const o of mm.walls) if (o !== w) for (const k of [0.3, 1, 3]) haak = Math.max(haak, hit(w.shape, o.shape, [w.n[0] * k, w.n[1] * k, 0]));
  // delen van de mal onderling + dichtheid: holte in de mal = volume van het gips
  let over = 0; for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) over += hit(all[i][1], all[j][1], [0, 0, 0]);
  const [a, b] = mm.gips.boundingBox.bounds;
  let rest = makeBox([a[0], a[1], mm.base], [b[0], b[1], mm.size[2]]); for (const q of all) rest = rest.cut(q[1].clone());
  const inBox = v(mm.gips.clone().intersect(makeBox([a[0], a[1], mm.base], [b[0], b[1], mm.size[2]])));
  const lek = v(rest) - inBox, mis = [];
  const open = lockFeatures(shape, plain).filter((f) => f.a === mm.dir.a && f.s === mm.dir.s).length;
  if (mm.dir.ok && open) mis.push(`${open} slot(en) in het open gipsvlak`);
  if (mm.dir.ok && Math.max(...bots) > 5) mis.push('botst bij het lossen');
  if (mm.dir.ok && (haak > 1 || over > 1 || Math.abs(lek) > 5)) mis.push('haakt, overlapt of lekt');
  if (all.some(([, s]) => s.solids.length !== 1)) mis.push('printdeel bestaat uit losse stukken');
  if (printMoldParts(mm).some(([n]) => !/^(bodem|kaderhelft-x2|wand[+-][XY])$/.test(n))) mis.push('extra los stuk');
  if (mm.dir.ok === vast) mis.push(vast ? 'hoort niet losbaar te zijn' : 'hoort losbaar te zijn');
  // wand met liggende kern: in printstand staat de kern recht omhoog, de holtekant boven
  const plat = mm.walls.filter((w) => w.plat).map((w) => w.name);
  for (const n of plat) { const q = printMoldParts(mm).find(([m]) => m === `wand${n}`)[1].boundingBox.bounds; if (Math.abs(q[0][2]) > 0.01) mis.push(`wand${n} ligt niet op de printplaat`); }
  if (mis.length) fouten.push(`${title} ${name}: ${mis.join(', ')}`);
  console.log(mis.length ? 'FOUT' : 'ok  ', name.padEnd(17), 'open', mm.dir.label, mm.dir.ok ? 'ok' : 'NIET LOSBAAR', '| botsing/solids', res.join(' '), '| haakt', haak.toFixed(1), '| overlap', over.toFixed(1), '| lek', lek.toFixed(1), '| maat', mm.size.map(Math.round).join('×'), plat.length ? `| liggend printen: ${plat}` : '');
}
const { buildMold, partsList } = await import('../../src/lib/geom.js');
const { TESTVORMEN } = await import('./testvormen.mjs');
const BASE = { wall: 25, floor: 25, closed: false, lid: 25, rim: 20, pourD: 30, clearance: 0.25, tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45, fgFull: false,
  tgDist: 12, tgWidth: 15, tgHeight: 5, tgDraft: 45, chamfer: 0, pourAt: null, pourMode: 'strook', pourDraft: 5, lidAxis: 'auto', pourRim: 8, pourClearance: 0.5, stopCollar: 8 };
let title = '', nr = 0;
const run = (naam, id, seams, o = {}, vast = []) => {
  if (nr++ % OF !== PART) return;
  title = naam;
  maldelen(() => buildMold(TESTVORMEN.find((t) => t.id === id).make(), { ...BASE, ...o, seams }), vast);
};
const maldelen = (maak, vast = []) => {
  if (process.env.CASE && !title.includes(process.env.CASE)) return;
  console.log('\n' + title);
  const r = maak();
  for (const p of partsList(r.pieces).filter((q) => q.type === 'mal').filter((_, i) => !process.env.BESTAND || i % OF === PART)) { try { check(p.uid, p.shape, p.plain, p.pull, vast.includes(p.uid)); } catch (e) { fouten.push(`${title} ${p.uid}`); console.log('FOUT', p.uid, e?.message || e); } }
};
// een eigen instellingenbestand met basisvorm: BESTAND=pad.malmaker.json (dan enkel dat bestand, delen verdeeld over OF)
if (process.env.BESTAND) {
  const { maakBasis, leesBasis } = await import('../../src/lib/basisvormen.js');
  const { axisPlan, makeVariant } = await import('../../src/lib/geom.js');
  const { addVoet } = await import('../../src/lib/voet.js');
  const j = JSON.parse(readFileSync(process.env.BESTAND, 'utf8')), vorm = maakBasis(leesBasis(j.basis));
  const plan = j.assen.map((a) => axisPlan({ ...a, extra: String(a.extra).split(/[;\s]+/).map((q) => parseFloat(q.replace(',', '.'))).filter((q) => !isNaN(q)) }));
  let s = makeVariant(vorm, plan.flatMap((q, axis) => q.ins.map((i) => ({ ...i, axis }))));
  if (j.voet?.on) s = addVoet(s, j.voet);
  title = 'eigen bestand';
  maldelen(() => buildMold(s, { ...j.mal, pourAt: null, seams: plan.map((q) => q.seams) }));
} else {
run('cilinder, enkel Z', 'cilinder', [[], [], [5, 75]]);
run('cilinder, kwarten', 'cilinder', [[0], [0], [25, 55]]);
run('kubus', 'kubus', [[-40, 40], [-40, 40], [10, 60]]);
run('beker, enkel Z', 'beker', [[], [], [5, 45]], {}, ['boven-hoek']);
run('stadion', 'stadion', [[-40, 0, 40], [0], [10, 40]]);
run('kubus gesloten', 'kubus', [[0], [0], [30]], { closed: true });
run('vaas, ringen op buik en hals', 'vaas', [[], [], [50, 100]], { rim: 0 });
run('vaas, ring over de buik heen', 'vaas', [[], [], [20, 80]], { rim: 0 }, ['boven-hoek', 'midden-hoek']);
run('vaas, doormidden', 'vaas', [[0], [], []], { rim: 0 });
run('vaas, doormidden in lagen', 'vaas', [[0], [], [50]], { rim: 0, ringKey: true });
run('vaas, doormidden op bodem uit één deel', 'vaas', [[0], [], [0]], { rim: 0, floorOne: true });
run('kubus op bodem uit één deel', 'kubus', [[0], [0], [0]], { floorOne: true });
run('cilinder gesloten, enkel Z', 'cilinder', [[], [], [40]], { closed: true });
run('kubus, dunne laag met afschuining', 'kubus', [[0], [0], [30, 49]], { rim: 0, chamfer: 15 });
run('kubus 3x3 met afschuining', 'kubus', [[-40, 40], [-40, 40], [10, 60]], { rim: 0, chamfer: 10 });
run('balk, enkel Z', 'balk', [[], [], [20, 40]], { rim: 0 });
}
console.log(fouten.length ? `\n${fouten.length} fout:\n  ${fouten.join('\n  ')}` : '\nprintmal ok');
if (fouten.length) process.exit(1);
