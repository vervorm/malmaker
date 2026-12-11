import { zipSync } from 'fflate';
import { partsList } from './geom.js';

const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

export async function exportZip({ pieces, variant, name, params }) {
  const files = {};
  const parts = partsList(pieces);
  const rows = [['onderdeel', 'aantal', 'breedte_mm', 'diepte_mm', 'hoogte_mm', 'volume_cm3', 'sleutels_M', 'groeven_F']];
  for (const p of parts) {
    files[`stl/${p.uid}.stl`] = await bytes(p.shape.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
    files[`step/${p.uid}.step`] = await bytes(p.shape.blobSTEP());
    rows.push([p.uid, p.count, ...p.dims, (p.volume / 1000).toFixed(1), p.keys?.m ?? 0, p.keys?.f ?? 0]);
  }
  files['stuklijst.csv'] = new TextEncoder().encode(rows.map((r) => r.join(';')).join('\n'));
  files['vorm-variant.step'] = await bytes(variant.blobSTEP());
  files['instellingen.json'] = new TextEncoder().encode(JSON.stringify(params, null, 2));
  const zip = zipSync(files, { level: 6 });
  download(new Blob([zip], { type: 'application/zip' }), `${name}-maldelen.zip`);
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
