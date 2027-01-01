// Controle printmal op echte maldelen: eerst bodem en brug weg, dan de wanden. Botsing moet 0 zijn.
import opencascade from 'replicad-opencascadejs';
import { setOC, makeBox, makeCylinder, measureVolume } from 'replicad';
import { readFileSync } from 'node:fs';
setOC(await opencascade({ wasmBinary: readFileSync('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') }));
const { printMold } = await import('../../src/lib/mother.js');
const v = (s) => (s.faces.length ? measureVolume(s) : 0);
const hit = (a, b, d) => v(a.clone().translate(d).intersect(b.clone()));
const RIBS = Number(process.env.RIBS || 1);
export function check(name, shape, plain, pull) {
  const mm = printMold(shape, plain, pull, { ribs: RIBS });
  const D = [0.05, 0.5, 2, 5, 10, 40, 90];
  const all = [['bodem', mm.bottom, [0, 0, -1]], ...mm.bridges.map((b) => ['brug', b, [0, 0, 1]]), ...mm.walls.map((w) => [w.name, w.shape, [...w.n, 0]])];
  const res = all.map(([n, s, d]) => `${n}:${Math.max(hit(s, mm.gips, [0, 0, 0]), ...D.map((k) => hit(s, mm.gips, d.map((q) => q * k)))).toFixed(1)}/${s.solids.length}`);
  // wanden onderling bij het openen (ribben op de naadflens mogen niet haken); bodem is dan al weg
  let haak = 0; for (const w of mm.walls) for (const o of mm.walls) if (o !== w) for (const k of [0.3, 1, 3]) haak = Math.max(haak, hit(w.shape, o.shape, [w.n[0] * k, w.n[1] * k, 0]));
  // delen van de mal onderling + dichtheid: holte in de mal = volume van het gips
  let over = 0; for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) over += hit(all[i][1], all[j][1], [0, 0, 0]);
  const [a, b] = mm.gips.boundingBox.bounds;
  let rest = makeBox([a[0], a[1], mm.base], [b[0], b[1], mm.size[2]]); for (const q of all) rest = rest.cut(q[1].clone());
  const inBox = v(mm.gips.clone().intersect(makeBox([a[0], a[1], mm.base], [b[0], b[1], mm.size[2]])));
  console.log(name.padEnd(14), 'open', mm.dir.label, mm.dir.ok ? 'ok' : 'NIET LOSBAAR', '| botsing/solids', res.join(' '), '| haakt', haak.toFixed(1), '| overlap', over.toFixed(1), '| lek', (v(rest) - inBox).toFixed(1), '| maat', mm.size.map(Math.round).join('×'));
}
const { buildMold, partsList } = await import('../../src/lib/geom.js');
const { TESTVORMEN } = await import('./testvormen.mjs');
const BASE = { wall: 25, floor: 25, closed: false, lid: 25, rim: 20, pourD: 30, clearance: 0.25, tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45, fgFull: false,
  tgDist: 12, tgWidth: 15, tgHeight: 5, tgDraft: 45, chamfer: 0, pourAt: null, pourMode: 'strook', pourDraft: 5, lidAxis: 'auto', pourRim: 8, pourClearance: 0.5, stopCollar: 8 };
const run = (title, id, seams, o = {}) => {
  if (process.env.CASE && !title.includes(process.env.CASE)) return;
  console.log('\n' + title);
  const r = buildMold(TESTVORMEN.find((t) => t.id === id).make(), { ...BASE, ...o, seams });
  for (const p of partsList(r.pieces).filter((q) => q.type === 'mal')) { try { check(p.uid, p.shape, p.plain, p.pull); } catch (e) { console.log(p.uid, 'FOUT', e?.message || e); } }
};
run('cilinder, enkel Z', 'cilinder', [[], [], [5, 75]]);
run('cilinder, kwarten', 'cilinder', [[0], [0], [25, 55]]);
run('kubus', 'kubus', [[-40, 40], [-40, 40], [10, 60]]);
run('beker, enkel Z', 'beker', [[], [], [5, 45]]);
run('stadion', 'stadion', [[-40, 0, 40], [0], [10, 40]]);
run('kubus gesloten', 'kubus', [[0], [0], [30]], { closed: true });
run('vaas, ringen op buik en hals', 'vaas', [[], [], [50, 100]], { rim: 0 });
run('vaas, ring over de buik heen', 'vaas', [[], [], [20, 80]], { rim: 0 });
run('vaas, doormidden', 'vaas', [[0], [], []], { rim: 0 });
run('vaas, doormidden in lagen', 'vaas', [[0], [], [50]], { rim: 0, ringKey: true });
run('vaas, doormidden op bodem uit één deel', 'vaas', [[0], [], [0]], { rim: 0, floorOne: true });
run('kubus op bodem uit één deel', 'kubus', [[0], [0], [0]], { floorOne: true });
