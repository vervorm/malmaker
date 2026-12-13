import { zipSync } from 'fflate';
import { partsList } from './geom.js';
import { castAnalysis, motherMold, DIRS } from './mother.js';
import { meshSTL } from './pattern.js';

const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

export async function exportZip({ pieces, variant, name, params, mother = null }) {
  const files = {};
  const parts = partsList(pieces);
  const rows = [['onderdeel', 'aantal', 'breedte_mm', 'diepte_mm', 'hoogte_mm', 'volume_cm3', 'sleutels_M', 'groeven_F', 'open_zijde', 'siliconen_ml']];
  for (const p of parts) {
    files[`stl/${p.uid}.stl`] = await bytes(p.shape.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
    files[`step/${p.uid}.step`] = await bytes(p.shape.blobSTEP());
    let extra = ['', ''];
    if (mother && p.type === 'mal') {
      const cached = mother.rows?.find((q) => q.uid === p.uid);
      const r = cached ? { best: cached.dir } : { best: { ...DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s), vol: 0 } };
      const mm = cached ? cached.mm : motherMold(p.master || p.shape, r.best, { ...mother, copies: mother.copiesBy?.[p.uid] || 1, pieceVolume: p.volume });
      files[`moedermal/${p.uid}-bodem-met-master.stl`] = await bytes(mm.masterOnPlate.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
      if (mm.silicone) files[`moedermal/${p.uid}-siliconen-ter-controle.stl`] = await bytes(mm.silicone.blobSTL({ binary: true, tolerance: 0.1, angularTolerance: 0.3 }));
      files[`moedermal/${p.uid}-kaderhelft-x2.stl`] = await bytes(mm.frame.clone().translate([0, 0, -mm.base]).blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
      if (mm.pattern && mother.plates) {
        const safe = (t) => String(t).trim().replace(/[^\w.-]+/g, '_') || 'patroon';
        const used = new Set();
        for (const q of mother.plates(mm.pattern)) {
          let n = safe(q.name); while (used.has(n)) n += '_'; used.add(n);
          if (q.mesh) files[`moedermal/${p.uid}-patroonplaat-${n}-x${mm.pattern.at.length}.stl`] = meshSTL(q.mesh);
        }
      }
      extra = [r.best.label, mm.silMl];
    }
    rows.push([p.uid, p.count, ...p.dims, (p.volume / 1000).toFixed(1), p.keys?.m ?? 0, p.keys?.f ?? 0, ...extra]);
  }
  files['stuklijst.csv'] = new TextEncoder().encode(rows.map((r) => r.join(';')).join('\n'));
  files['vorm-variant.step'] = await bytes(variant.blobSTEP());
  files['instellingen.json'] = new TextEncoder().encode(JSON.stringify(params, null, 2));
  const zip = zipSync(files, { level: 6 });
  download(new Blob([zip], { type: 'application/zip' }), `${name}-maldelen.zip`);
}

// in een Claude-artifact mag de pagina zelf niet downloaden: dan via de downloads-capability
let dlNs;
async function claudeDownloads() {
  if (dlNs !== undefined) return dlNs;
  dlNs = null;
  try { if (window.claude?.use && window.parent !== window) dlNs = await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 4000))]); } catch { dlNs = null; }
  return dlNs;
}
export async function download(blob, filename) {
  const ns = await claudeDownloads();
  if (ns) {
    try { await ns.save({ filename, data: blob }); } catch (e) { if (e?.code !== 'declined') console.warn('download', e?.code, e?.message); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
