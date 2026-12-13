import { zipSync } from 'fflate';
import { partsList, bounds } from './geom.js';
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

// Alle blokken van de mal (elk exemplaar), rechtop zoals in de mal, verdeeld over printplaten van bed × bed mm.
// Eenvoudige rijen-verdeling (grootste eerst), elk blok mag 90° draaien. Eén STL per plaat.
export function layoutPlates(pieces, bed = 420, gap = 5, margin = 5) {
  const items = pieces.map((p) => {
    const b = bounds(p.shape);
    return { p, b, w: b.max[0] - b.min[0], d: b.max[1] - b.min[1], h: b.max[2] - b.min[2] };
  }).sort((u, v) => Math.max(v.w, v.d) - Math.max(u.w, u.d));
  const plates = [], tooBig = [];
  const room = bed - 2 * margin;
  const newPlate = () => { const pl = { rows: [], items: [] }; plates.push(pl); return pl; };
  for (const it of items) {
    // lange kant langs X: minder rijdiepte
    it.rot = it.d > it.w;
    const w = it.rot ? it.d : it.w, d = it.rot ? it.w : it.d;
    if (w > room || d > room) { tooBig.push(it.p.uid); continue; }
    let placed = false;
    for (const pl of plates) {
      for (const r of pl.rows) {
        if (d <= r.d + 0.01 && r.x + w <= room + 0.01) { it.at = [margin + r.x, margin + r.y]; r.x += w + gap; pl.items.push(it); placed = true; break; }
      }
      if (placed) break;
      const used = pl.rows.reduce((t, r) => Math.max(t, r.y + r.d + gap), 0);
      if (used + d <= room + 0.01) { const r = { y: used, d, x: w + gap }; pl.rows.push(r); it.at = [margin, margin + used]; pl.items.push(it); placed = true; break; }
    }
    if (!placed) { const pl = newPlate(); pl.rows.push({ y: 0, d, x: w + gap }); it.at = [margin, margin]; pl.items.push(it); }
  }
  return { plates, tooBig };
}
export async function exportPlates({ pieces, name, bed = 420 }) {
  const { plates, tooBig } = layoutPlates(pieces, bed);
  const files = {};
  const lines = [`printplaat ${bed} x ${bed} mm, ${plates.length} plaat/platen`];
  plates.forEach((pl, k) => {
    const chunks = [];
    let n = 0;
    for (const it of pl.items) {
      let sh = it.p.shape.clone();
      if (it.rot) sh = sh.rotate(90, [0, 0, 0], [0, 0, 1]);
      const b = bounds(sh);
      const m = sh.mesh({ tolerance: 0.05, angularTolerance: 0.2 });
      chunks.push(meshSTL(m, [it.at[0] - b.min[0], it.at[1] - b.min[1], -b.min[2]]));
      n++;
    }
    // STL's samenvoegen tot één bestand
    const tri = chunks.reduce((t, c) => t + new DataView(c.buffer).getUint32(80, true), 0);
    const out = new Uint8Array(84 + 50 * tri);
    new DataView(out.buffer).setUint32(80, tri, true);
    let o = 84;
    for (const c of chunks) { out.set(c.subarray(84), o); o += c.length - 84; }
    files[`printplaat-${k + 1}.stl`] = out;
    lines.push(`plaat ${k + 1}: ${n} blokken: ${pl.items.map((it) => it.p.uid).join(', ')}`);
  });
  if (tooBig.length) lines.push(`te groot voor de plaat: ${tooBig.join(', ')}`);
  files['printplaten.txt'] = new TextEncoder().encode(lines.join('\n'));
  const zip = zipSync(files, { level: 6 });
  download(new Blob([zip], { type: 'application/zip' }), `${name}-printplaten.zip`);
  return { plates: plates.length, tooBig };
}
