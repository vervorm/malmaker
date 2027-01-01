// Maakt testvormen: afgeronde kubus 110 (R5), cilinder Ø80 x 120 en stadion 160 x 80 (R5).
import fs from 'node:fs';
import { initNode } from './node-oc.mjs';
const R = await initNode();
fs.mkdirSync('voorbeelden', { recursive: true });
const cube = R.makeBox([-55, -55, 0], [55, 55, 70]).fillet(5);
fs.writeFileSync('voorbeelden/kubus-110x110x70-R5.step', Buffer.from(await cube.blobSTEP().arrayBuffer()));
const cyl = R.makeCylinder(40, 120, [0, 0, 0], [0, 0, 1]);
fs.writeFileSync('voorbeelden/cilinder-80x120.step', Buffer.from(await cyl.blobSTEP().arrayBuffer()));
const st = R.drawRoundedRectangle(160, 80, 39.9).sketchOnPlane('XY').extrude(60).fillet(5);
fs.writeFileSync('voorbeelden/stadion-160x80x60-R5.step', Buffer.from(await st.blobSTEP().arrayBuffer()));
console.log('ok');
