// Sluiten de printdelen in gesloten stand op elkaar aan? Spleet = wat er buiten de ribspeling tussen de delen openblijft.
import opencascade from 'replicad-opencascadejs';
import { setOC, makeBox, measureVolume, measureDistanceBetween } from 'replicad';
import { readFileSync } from 'node:fs';
setOC(await opencascade({ wasmBinary: readFileSync('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') }));
const { printMold } = await import('../../src/lib/mother.js');
const { buildMold, partsList } = await import('../../src/lib/geom.js');
const { TESTVORMEN } = await import('../../src/lib/testvormen.js');
const B = { wall: 25, floor: 25, closed: false, lid: 25, rim: 20, clearance: 0.25, tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45, tgDist: 12, tgWidth: 15, tgHeight: 5, tgDraft: 45, chamfer: 0, pourAt: null, pourMode: 'strook', pourDraft: 5, lidAxis: 'auto' };
const v = (s) => (s.faces.length ? measureVolume(s) : 0);
for (const [id, seams] of [['cilinder', [[], [], [5, 75]]], ['cilinder', [[0], [0], [25, 55]]]]) {
  const r = buildMold(TESTVORMEN.find((t) => t.id === id).make(), { ...B, seams });
  for (const p of partsList(r.pieces)) {
    const mm = printMold(p.shape, p.plain, p.pull, { wall: 4, ribTol: 0, ribH: 0.2 });
    const [W, D, H] = mm.size, all = [mm.bottom, ...mm.walls.map((w) => w.shape)];
    const b = mm.bottom.boundingBox.bounds;
    // alles wat niet gevuld is in de mal, als losse holtes: enkel de gietholte en de buitenlucht mogen overblijven
    let rest = makeBox([b[0][0] - 5, b[0][1] - 5, -5], [b[1][0] + 5, b[1][1] + 5, H]);
    for (const q of all) rest = rest.cut(q.clone());
    console.log(id, p.uid, 'holtes', rest.solids.map((s) => Math.round(v(s) / 100) / 10 + ' cm3'), 'plaat', b.map((q) => q.map((x) => +x.toFixed(1)).join(',')), 'wanden', mm.walls.map((w) => w.name + ' ' + w.shape.boundingBox.bounds.map((q) => q.map((x) => +x.toFixed(1)).join(',')).join(' / ')));
  }
}
