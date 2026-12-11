import opencascade from 'replicad-opencascadejs';
import * as R from 'replicad';
export async function initNode() {
  const OC = await opencascade({ locateFile: () => new URL('../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url).pathname });
  R.setOC(OC); return R;
}
