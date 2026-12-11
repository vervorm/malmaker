// Maakt testvormen: afgeronde kubus 110 (R5) en cilinder Ø80 x 120.
import fs from 'node:fs';
import { initNode } from './node-oc.mjs';
const R = await initNode();
fs.mkdirSync('voorbeelden', { recursive: true });
const cube = R.makeBox([-55, -55, 0], [55, 55, 70]).fillet(5);
fs.writeFileSync('voorbeelden/kubus-110x110x70-R5.step', Buffer.from(await cube.blobSTEP().arrayBuffer()));
const cyl = R.makeCylinder(40, 120, [0, 0, 0], [0, 0, 1]);
fs.writeFileSync('voorbeelden/cilinder-80x120.step', Buffer.from(await cyl.blobSTEP().arrayBuffer()));
console.log('ok');
