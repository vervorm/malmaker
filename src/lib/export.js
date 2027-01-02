import { zipSync } from 'fflate';
import { partsList, bounds } from './geom.js';
import { castAnalysis, motherMold, printMoldParts, DIRS } from './mother.js';
import { meshSTL } from './pattern.js';
import { voegSamen } from './gebogen.js';

// bestandsnamen voor patronen, elk één keer
const namen = () => { const used = new Set(); return (t) => { let n = String(t).trim().replace(/[^\w.-]+/g, '_') || 'patroon'; while (used.has(n)) n += '_'; used.add(n); return n; }; };
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

export async function exportZip({ pieces, variant, name, params, mother = null }) {
  const files = {};
  const parts = partsList(pieces);
  const rows = [['onderdeel', 'aantal', 'breedte_mm', 'diepte_mm', 'hoogte_mm', 'volume_cm3', 'sleutels_M', 'groeven_F', 'open_zijde', 'siliconen_ml']];
  for (const p of parts) {
    files[`stl/${p.uid}.stl`] = await bytes(p.shape.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
    files[`step/${p.uid}.step`] = await bytes(p.shape.blobSTEP());
    let extra = ['', ''];
    if (mother?.kind === 'print' && p.type === 'mal') {
      const mm = mother.rows.find((q) => q.uid === p.uid).mm;
      const reliefs = mother.reliefs?.(p.uid, mm) || [], naam = namen();
      for (const [n, sh] of printMoldParts(mm)) files[`printmal/${p.uid}-${n === 'bodem' && reliefs.length ? `bodem-${naam('blanco')}` : n}.stl`] = await bytes(sh.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
      // per patroon een eigen bodem: de bodem en het reliëf overlappen, de slicer voegt ze samen
      if (reliefs.length) {
        const bodem = mm.bottom.mesh({ tolerance: 0.05, angularTolerance: 0.2 });
        for (const q of reliefs) files[`printmal/${p.uid}-bodem-${naam(q.name)}.stl`] = meshSTL(voegSamen(bodem, q.mesh));
      }
      extra = [mm.dir.label, ''];
    } else if (mother && p.type === 'mal') {
      const cached = mother.rows?.find((q) => q.uid === p.uid);
      const r = cached ? { best: cached.dir } : { best: { ...DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s), vol: 0 } };
      const mm = cached ? cached.mm : motherMold(p.master || p.shape, r.best, { ...mother, copies: mother.copiesBy?.[p.uid] || 1, pieceVolume: p.volume });
      files[`moedermal/${p.uid}-bodem-met-master.stl`] = await bytes(mm.masterOnPlate.blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
      if (mm.silicone) files[`moedermal/${p.uid}-siliconen-ter-controle.stl`] = await bytes(mm.silicone.blobSTL({ binary: true, tolerance: 0.1, angularTolerance: 0.3 }));
      files[`moedermal/${p.uid}-kaderhelft-x2.stl`] = await bytes(mm.frame.clone().translate([0, 0, -mm.base]).blobSTL({ binary: true, tolerance: 0.05, angularTolerance: 0.2 }));
      // per wand met patroon een eigen stel platen
      for (const pt of mother.plates ? mm.patterns : []) {
        const naam = namen(), vlak = mm.patterns.length > 1 ? `vlak${pt.nr}-` : '';
        for (const q of mother.plates(pt)) {
          const n = naam(q.name);
          if (q.mesh) files[`moedermal/${p.uid}-patroonplaat-${vlak}${n}-x${pt.at.length}.stl`] = meshSTL(q.mesh);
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

// Alle blokken van de mal (elk exemplaar), rechtop en NIET gedraaid (zoals in de mal), verdeeld over printplaten van bed × bed mm.
// Rijen (grootste eerst), rijbreedte zodat het geheel ongeveer vierkant is; het geheel ligt in het midden van de plaat.
export function layoutPlates(pieces, bed = 420, gap = 10, margin = 5) {
  const items = pieces.map((p) => {
    const b = bounds(p.shape);
    return { p, b, w: b.max[0] - b.min[0], d: b.max[1] - b.min[1] };
  }).sort((u, v) => v.d - u.d || v.w - u.w);
  const room = bed - 2 * margin, tooBig = [], plates = [];
  const fit = items.filter((it) => { if (it.w > room || it.d > room) { tooBig.push(it.p.uid); return false; } return true; });
  let rest = fit;
  while (rest.length) {
    // rijbreedte: ongeveer vierkant, maar nooit breder dan de plaat
    const area = rest.reduce((t, it) => t + (it.w + gap) * (it.d + gap), 0);
    const rowW = Math.min(room, Math.max(...rest.map((it) => it.w), Math.sqrt(area) * 1.05));
    const rows = [], left = [];
    let y = 0;
    for (const it of rest) {
      let r = rows.find((q) => q.x + it.w <= rowW + 0.01);
      if (!r) {
        if (y + it.d > room + 0.01) { left.push(it); continue; }
        r = { y, d: it.d, x: 0, items: [] }; rows.push(r); y += it.d + gap;
      }
      it.at = [r.x, r.y]; r.x += it.w + gap; r.items.push(it);
    }
    const placed = rows.flatMap((r) => r.items);
    if (!placed.length) { tooBig.push(...left.map((it) => it.p.uid)); break; }
    // in het midden van de plaat; elke rij apart gecentreerd
    const W = Math.max(...rows.map((r) => r.x - gap)), H = y - gap;
    const ox = (bed - W) / 2, oy = (bed - H) / 2;
    for (const r of rows) { const dx = (W - (r.x - gap)) / 2; for (const it of r.items) it.at = [ox + dx + it.at[0], oy + it.at[1]]; }
    plates.push({ items: placed });
    rest = left;
  }
  return { plates, tooBig };
}
export async function exportPlates({ pieces, name, bed = 420 }) {
  const { plates, tooBig } = layoutPlates(pieces, bed);
  const outs = [];
  plates.forEach((pl, k) => {
    const chunks = [];
    let n = 0;
    for (const it of pl.items) {
      let sh = it.p.shape.clone();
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
    outs.push(out);
  });
  // enkel de printplaat zelf (STL), geen zip (Steven 13 dec); meer platen = meer STL's
  for (let k = 0; k < outs.length; k++) {
    await download(new Blob([outs[k]], { type: 'model/stl' }), outs.length === 1 ? `${name}-printplaat.stl` : `${name}-printplaat-${k + 1}.stl`);
  }
  return { plates: plates.length, tooBig };
}
