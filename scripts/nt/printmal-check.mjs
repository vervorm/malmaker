import opencascade from 'replicad-opencascadejs';
import { setOC, makeBox, makeCylinder } from 'replicad';
import { readFileSync } from 'node:fs';
const oc = await opencascade({ wasmBinary: readFileSync('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
setOC(oc);
const { printMold, DIRS } = await import('/home/claude/malmaker/src/lib/mother.js');
// testdeel: blok met een groef en een tand op de naden, holte = cilinderbult onderaan
let plain = makeBox([0,0,0],[60,40,50]).cut(makeCylinder(30,60,[30,-10,-10],[0,1,0]));
let shape = plain.clone().fuse(makeBox([60,15,25],[65,25,50])).cut(makeBox([-0.01,15,25],[5,25,50]));
const dir = DIRS.find(d=>d.a===2&&d.s===1);
const mm = printMold(shape, plain, dir, [[0,0,0],[60,40,50]], {});
import { measureVolume } from 'replicad';
const v = (s)=> s.faces.length ? measureVolume(s) : 0;
console.log('zf', mm.zf, 'size', mm.size, 'walls', mm.walls.map(w=>w.name), 'bottom', v(mm.bottom).toFixed(0));
for (const w of mm.walls) {
  let worst = 0;
  for (const d of [0.2, 1, 3, 6, 10]) { const mv = w.shape.clone().translate([w.n[0]*d, w.n[1]*d, 0]); worst = Math.max(worst, v(mv.intersect(mm.gips.clone()))); }
  console.log(w.name, 'vol', v(w.shape).toFixed(0), 'botsing bij uittrekken', worst.toFixed(2));
}
let wb = 0; for (const d of [0.2,1,3,10,30]) wb = Math.max(wb, v(mm.gips.clone().translate([0,0,d]).intersect(mm.bottom.clone())));
console.log('gips optillen uit bodem', wb.toFixed(2));
