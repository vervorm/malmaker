<script>
  import { onMount, tick, untrack } from 'svelte';
  import { importSTEP, importSTL, makeVertex, measureDistanceBetween, measureVolume } from 'replicad';
  import { initOC } from './lib/occ.js';
  import { Viewer } from './lib/viewer.js';
  import * as G from './lib/geom.js';
  import { exportZip, exportPlates, download } from './lib/export.js';
  import * as S from './lib/samen.js';
  import { Stappen } from './lib/stappen.js';
  import { castAnalysis, motherMold, printMold, motherEstimate, wallInfo, DIRS } from './lib/mother.js';
  import { loadHeightmap, patternPlate, translateMesh } from './lib/pattern.js';
  import { vormVlak, vormRelief, leesWand, wandPast, wandHoogte, wandPlaat, wandLost, kernRelief, zelfdeVlak, verplaatsMesh, rechtop } from './lib/gebogen.js';
  import { saveLast, loadLast } from './lib/lastfile.js';
  import { BASISVORMEN, MAAT_MIN, MAAT_MAX, nieuweBasis, leesBasis, randen, randenBijPunt, wisselRanden, maakBasis, verplaats, matenVan, zetMaten, naamVan } from './lib/basisvormen.js';
  import { profielUitSvg, wijzigProfiel, zetPunten, kader } from './lib/profiel.js';
  import { leesSvg } from './lib/svg.js';
  import ProfielEditor from './lib/ProfielEditor.svelte';
  import { VOET_DEFAULTS, addVoet, splitVoet, voetNaden } from './lib/voet.js';

  const AX = ['X', 'Y', 'Z'];
  const AXC = ['#e5484d', '#30a46c', '#0090ff'];

  // OpenCascade-objecten bewust NIET reactief (geen proxy rond WASM-objecten)
  let solids = [];
  let base = null;
  let variant = null;
  let moldPieces = [];
  let viewer;
  let viewEl;

  let ocReady = $state(false);
  let hasBase = $state(false);
  let busy = $state('OpenCascade laden…');
  let error = $state('');
  let fileName = $state('');
  let solidList = $state([]);
  let solidIdx = $state(-1);
  let zones = [[], [], []]; // per as: stukken waar de wand recht loopt
  let axisInfo = $state([null, null, null]);
  let axes = $state([0, 1, 2].map(() => newAxis()));
  let variantInfo = $state(null);
  let voet = $state({ ...VOET_DEFAULTS }); // per vorm; base is altijd de vorm zonder voet
  let voetFout = $state('');
  let body = null; // variant zonder voet
  let picking = $state(false);
  let pickRij = $state(''); // as:vlak waarvoor een punt aangeklikt wordt
  let pickMsg = $state('');

  const MOLD_DEFAULTS = {
    bed: 420, wall: 35, floor: 30, closed: false, lid: 25, rim: 0, pourD: 30, clearance: 0.3,
    keys: true, keyD: 8, keyH: 4, keyDraft: 5, keyMinDist: 10,
    tongue: true, fgWidth: 20, fgHeight: 5, fgDraft: 45, fgFull: false, tgDist: 12, tgWidth: 20, tgHeight: 5, tgDraft: 45, ringTeeth: 4, ringKey: false, floorOne: false,
    dovetail: false, dtLen: 30, dtWaist: 8, dtEnd: 14, dtDepth: 4,
    chamfer: 0, pourAt: null, pourMode: 'strook', pourDraft: 5, lidAxis: 'auto', pourRim: 8, pourClearance: 0.5, stopCollar: 8,
    motherExport: true, motherKind: 'sil', pmWall: 4, pmBase: 3, pmFlange: 20, motherSil: 10, motherBase: 2, motherWall: 2, motherFlange: 25, motherRibs: 1, motherRibH: 1, motherRibTol: 0.2, motherCopiesBy: {},
    patThick: 3, patMargin: 3, patClear: 0.2, patUnder: 0.5,
  };
  // ---------- instellingen bewaren (browser) ----------
  const STORE = 'malmaker:v1';
  const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
  const writeStore = (st) => { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch {} };
  const saved0 = readStore();
  // gietrand is standaard 0 (Steven 1 jan 2027): de oude standaard van 10 mm die nog bewaard staat eenmalig weghalen
  if (!saved0.rim0) { if (saved0.mal?.rim === 10) saved0.mal.rim = 0; saved0.rim0 = true; writeStore(saved0); }
  // oude moedermal-instellingen (los kader) vervangen door de nieuwe standaard (bodem + 2 kaderhelften)
  function migrateMal(m0) {
    const m = { ...(m0 || {}) };
    if (m.motherFlange == null) { delete m.motherSil; delete m.motherBase; delete m.motherWall; }
    if (m.motherRibs == null) delete m.motherFlange;
    delete m.motherCopies;
    return m;
  }
  let mold = $state({ ...MOLD_DEFAULTS, ...migrateMal(saved0.mal), pourAt: null });
  let shapeKey = '';
  let restoredMsg = $state('');
  let selPlane = $state(null); // {key, kind, a, k?, pos}
  let parts = $state([]);
  let moldInfo = $state(null);
  // in X en/of Y nergens gesneden: gesloten ringen of halve schalen
  const gesneden = (a) => axes[a].planes.length > 0 || !!axes[a].extra.trim() || (voet.on && !!axes[a].voet);
  let ringMal = $derived(!gesneden(0) || !gesneden(1));
  let bodemKan = $derived(gesneden(2) && (gesneden(0) || gesneden(1))); // onderste laag kan één deel zijn
  let moldStale = $state(false);
  let explode = $state(0);
  let showVorm = $state(true);
  let showMold = $state(true);
  let secAxis = $state(null), secT = $state(50), secFlip = $state(false);
  let isoView = $state(false);
  let showDims = $state(true);
  let vormBB = $state(null);
  // maatlijnen: stap 1 de vorm, stap 2 de mal (buitenmaat + kettingmaten per naad)
  function dimList() {
    const out = [], f = (v) => fmt(v);
    const chain = (vals, axis, at, tick, ts) => {
      for (let i = 0; i < vals.length - 1; i++) {
        const a = [...at], b = [...at]; a[axis] = vals[i]; b[axis] = vals[i + 1];
        if (vals[i + 1] - vals[i] > 0.5) out.push({ a, b, text: f(vals[i + 1] - vals[i]), tick, size: ts });
      }
    };
    if (step >= 2 && moldOuter && moldInfo?.grid && view !== 'master') {
      const { min, max } = moldOuter, { X, Y, Z } = moldInfo.grid;
      const S = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]), ts = Math.max(4, S * 0.035), e = ts * 1.4;
      chain(X, 0, [0, min[1] - e, min[2]], [0, 1, 0], ts);
      chain([min[0], max[0]], 0, [0, min[1] - 2.4 * e, min[2]], [0, 1, 0], ts);
      chain(Y, 1, [max[0] + e, 0, min[2]], [1, 0, 0], ts);
      chain([min[1], max[1]], 1, [max[0] + 2.4 * e, 0, min[2]], [1, 0, 0], ts);
      chain(Z, 2, [min[0] - e, min[1], 0], [1, 0, 0], ts);
      chain([min[2], max[2]], 2, [min[0] - 2.4 * e, min[1], 0], [1, 0, 0], ts);
    } else if (step < 2 && vormBB) {
      const { min, max } = vormBB;
      const S = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]), ts = Math.max(4, S * 0.035), e = ts * 1.4;
      chain([min[0], max[0]], 0, [0, min[1] - e, min[2]], [0, 1, 0], ts);
      chain([min[1], max[1]], 1, [max[0] + e, 0, min[2]], [1, 0, 0], ts);
      chain([min[2], max[2]], 2, [min[0] - e, min[1], 0], [1, 0, 0], ts);
    }
    return out;
  }
  $effect(() => { const on = showDims, st = step, mo = moldOuter, mi = moldInfo, vb = vormBB, vw = view; untrack(() => viewer?.setDims(on ? dimList() : [])); });
  $effect(() => { const v = isoView; untrack(() => viewer?.setIso(v)); });
  $effect(() => { const a = secAxis, t = secT, f = secFlip; untrack(() => viewer?.setSection(a, t / 100, f)); });
  let selected = $state('');
  let showZones = $state(true);
  let showUndercut = $state(true);
  let view = $state('mal'); // 'mal' | 'master'
  let gapWarn = $state({});
  let step = $state(1); // 1 vlakken · 1.5 patronen · 2 maldelen · 3 moedermallen
  async function goStep(n) {
    if (n === step) return;
    legStap();
    saveLast({ step: n });
    if (step === 3 && view === 'master') closeMasters();
    rondModus = false;
    if (picking) cancelPick();   // naar een andere stap = klaar met punten/vlakken aanduiden
    step = n;
    // stap 1 = vlakken: maldelen weg, vlakken en zones terug; stap 2/3 = maldelen tonen
    showMold = n >= 2;
    if (variant) refreshVariant(false);
    if (n === 3) koppelVelden();
    // moedermallen al berekend voor deze maldelen: meteen terug tonen
    if (n === 3 && masterCache?.key === motherKey()) await openMasters();
  }
  let hiddenUids = $state([]);
  let hiddenRoles = $state([]);
  let masterRows = $state([]);
  let moldOuter = null;
  let masterCache = null; // {key, rows:[{uid, dir, mm}]}
  const ROLES = [['gips', 'gipsdeel'], ['printmal', 'printmal'], ['master', 'master (print)'], ['kader', 'kaderhelften'], ['siliconen', 'siliconen mal'], ['patroon', 'patroon'], ['maat', 'maten']];

  function keyFor(i) {
    const b = G.bounds(solids[i]);
    return `${fileName}|${i}|` + [0, 1, 2].map((a) => Math.round(b.max[a] - b.min[a])).join('x');
  }
  // vormspecifiek: snijvlakken, herhalingen, naden en gietgatpositie
  function shapeSettings() {
    return { assen: $state.snapshot(axes), voet: $state.snapshot(voet), samen: $state.snapshot(samen), gietgat: mold.pourAt ? [...mold.pourAt] : null };
  }
  const leesSamen = (d) => (Array.isArray(d?.groepen) && Array.isArray(d.grid) && d.grid.length === 3 ? { grid: d.grid, groepen: d.groepen } : { grid: null, groepen: [] });
  function applyAxes(saved) {
    axes = [0, 1, 2].map((a) => {
      const ax = { ...newAxis(), ...(saved[a] || {}) };
      ax.planes = (ax.planes || []).map((p) => ({ ...newPlane(p.pos), count: p.count || 0 }));
      ax.planes.forEach((pl) => validate(a, pl));
      return ax;
    });
    // oude 'extra naden' door de vorm zijn nu gewone vlakken (niet bij een verlengde vorm: daar tellen ze in de verlengde maat)
    axes.forEach((ax, a) => {
      if (ax.planes.some((p) => p.count)) return;
      const door = naden(ax).filter((v) => !opRand(a, v));
      if (!door.length) return;
      zetNaden(ax, naden(ax).filter((v) => opRand(a, v)));
      door.forEach((v) => addPlaneAt(a, v));
    });
  }
  // automatisch bewaren bij elke wijziging
  $effect(() => {
    const m = $state.snapshot(mold);
    untrack(() => { const st = readStore(); delete m.pourAt; st.mal = m; writeStore(st); });
  });
  $effect(() => {
    const ss = shapeSettings();
    untrack(() => {
      if (!shapeKey) return;
      const st = readStore(); st.vormen = st.vormen || {};
      st.vormen[shapeKey] = { ...ss, t: Date.now() };
      // niet onbeperkt groeien: hou de 40 recentste vormen
      const keys = Object.keys(st.vormen).sort((a, b) => st.vormen[b].t - st.vormen[a].t);
      for (const k of keys.slice(40)) delete st.vormen[k];
      writeStore(st);
    });
  });
  function saveSettingsFile() {
    const data = { malmaker: 1, bestand: fileName, ...(basis ? { basis: $state.snapshot(basis) } : {}), ...shapeSettings(), mal: $state.snapshot(mold) };
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${fileName || 'mal'}.malmaker.json`);
  }
  const loadSettingsFile = (file) => file && alsStap(() => leesInstellingen(file));
  async function leesInstellingen(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.mal) mold = { ...MOLD_DEFAULTS, ...migrateMal(data.mal) };
      mold.pourAt = null;
      const bv = leesBasis(data.basis);
      if (bv) await openBasis(bv);
      if (data.voet) voet = { ...VOET_DEFAULTS, ...data.voet };
      if (data.assen && hasBase) { applyAxes(data.assen); samen = leesSamen(data.samen); clearMold(); refreshVariant(); }
      restoredMsg = `Instellingen geladen uit ${file.name}` + (data.bestand && data.bestand !== fileName ? ` (gemaakt voor ${data.bestand})` : '');
    } catch (e) { error = 'Instellingen laden mislukt: ' + (e.message || e); }
  }
  function resetMold() { mold = { ...MOLD_DEFAULTS, pourAt: mold.pourAt }; }
  function resetAxes() { const st = readStore(); if (st.vormen) delete st.vormen[shapeKey]; writeStore(st); shapeKey = ''; selectSolid(solidIdx); }

  function selectPlane(sp, scroll = false) {
    selPlane = sp && selPlane?.key === sp.key && scroll ? null : sp;
    viewer?.highlightPlane(selPlane?.key);
    if (selPlane && scroll) {
      setTimeout(() => document.querySelector(selPlane.kind === 'cut' ? '.plane.sel' : `.axis[data-a="${selPlane.a}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);
    }
  }
  function newAxis() {
    return { planes: [], raster: 50, extra: '', voet: false }; // raster = afstand per extrusie; extra = naden op de buitenkant
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function work(label, fn) {
    busy = label; error = '';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))); // zeker dat de melding getekend is vóór het rekenwerk
    await sleep(40);
    try { return await fn(); }
    catch (e) { console.error(e); error = `${label.replace('…', '')} mislukt: ${e?.message || e}`; }
    finally { busy = ''; }
  }

  onMount(() => {
    viewer = new Viewer(viewEl);
    if (location.search.includes('debug')) window.__viewer = viewer;
    viewer.onSelect = (p, hit) => { if (samenModus && step === 2) { kiesDeel(p); return; } selected = p ? p.uid : ''; viewer.highlight(selected); viewer.markUndercuts(selected, showUndercut ? undercutOf : null); };
    viewer.onPlane = (pd) => selectPlane(pd ? { key: pd.key, kind: pd.kind, a: pd.kind === 'cut' ? pd.a : pd.axis, k: pd.k, pos: pd.pos } : null, true);
    initOC().then(async () => { ocReady = true; busy = ''; await alsStap(restoreLast); stappen.begin(neem()); telStappen(); }).catch((e) => { busy = ''; error = 'OpenCascade kon niet laden: ' + e.message; });
  });

  // ---------- bestand ----------
  async function onFile(file, restore = null) {
    if (!file) return;
    if (/\.svg$/i.test(file.name)) return onSvg(file);
    const data = restore ? restore.data : await file.arrayBuffer();
    if (!restore) await saveLast({ name: file.name, data, basis: null, solid: null, mold: false, step: 1 });
    await work('STEP-bestand inlezen…', async () => {
      const ext = file.name.toLowerCase().split('.').pop();
      const shape = ext === 'stl' ? await importSTL(file) : await importSTEP(file);
      solids = G.solidsOf(shape);
      if (!solids.length) throw new Error('geen volumelichaam (solid) gevonden in het bestand');
      fileName = file.name.replace(/\.[^.]+$/, ''); bron = { name: file.name, data };
      basis = null; rondModus = false; if (!restore) velden = [];
      if (!restore) mold.rim = 0; // nieuw bestand: gietrand altijd terug op 0 (Steven 1 jan 2027); herladen houdt de eigen keuze
      solidList = solids.map((s, i) => {
        const b = G.bounds(s);
        const d = [0, 1, 2].map((a) => Math.round((b.max[a] - b.min[a]) * 10) / 10);
        return { i, label: `#${i + 1}: ${d.join(' × ')} mm`, vol: measureVolume(s) };
      }).sort((a, b) => b.vol - a.vol);
      const want = restore?.solid;
      selectSolid(want != null && solids[want] ? want : solidList[0].i);
    });
  }
  // SVG: draaien rond de geraden as; lukt dat niet, dan extruderen
  async function onSvg(file) {
    let b;
    error = '';
    try {
      b = profielUitSvg(leesSvg(await file.text()), file.name.replace(/\.[^.]+$/, ''), $state.snapshot(basisPer.profiel));
    } catch (e) { error = 'SVG inlezen mislukt: ' + (e.message || e); return; }
    try { maakBasis(b); } catch { b = { ...b, wijze: 'extruderen' }; }
    await alsStap(async () => { if (await openBasis(b)) mold.rim = 0; }); // nieuw bestand, zoals bij een STEP
  }
  // herladen: laatste vorm opnieuw inlezen, en de maldelen opnieuw genereren als die er waren
  async function restoreLast() {
    const L = await loadLast();
    const bv = leesBasis(L?.basis);
    if (bv) await openBasis(bv, L);
    else if (L?.data) await onFile(new File([L.data], L.name), L);
    if (!hasBase) return;
    if (L.mold) { step = 2; showMold = true; await generate(); if (moldInfo && L.step === 3) goStep(3); }
    else if (L.step === 2 || L.step === 1.5) goStep(L.step);
  }

  // ---------- begin opnieuw (Steven 1 jan 2027): alles leeg; terug te halen tot er een nieuwe vorm is ----------
  let kanTerug = $state(false);
  function wisVormen(st, namen) {
    for (const k of Object.keys(st.vormen || {})) if (namen.some((n) => k.startsWith(n + '|'))) delete st.vormen[k];
  }
  async function beginOpnieuw() {
    if (!hasBase || busy) return;
    legStap();
    busy = 'Leegmaken…';
    await alsStap(async () => {
      await saveLast({}); // wachten tot alles wat nog bewaard moest worden er staat
      if (stappen.nu) stappen.nu.store = readStore();
      // bewaarde snijvlakken van deze vorm en van de basisvormen vergeten; de volgende vorm start ook leeg
      const st = readStore();
      wisVormen(st, [fileName, ...BASISVORMEN.map((v) => v.id), ...Object.values(basisPer).map(naamVan)]); st.leeg = true; writeStore(st);
      maakLeeg();
      kanTerug = true; busy = '';
    });
    if (stappen.nu) stappen.nu.store = readStore();
  }
  function maakLeeg() {
    if (picking) cancelPick();
    clearTimeout(timer); timer = null;
    shapeKey = '';
    for (const k of Object.keys(basisPer)) delete basisPer[k];
    clearMold();
    bron = { name: null, data: null };
    saveLast({ ...bron, basis: null, solid: null, mold: false, step: 1 });
    hasBase = false; base = variant = body = null; solids = []; solidList = []; solidIdx = -1;
    fileName = ''; basis = null; rondModus = false; rondR = 5;
    zones = [[], [], []]; axisInfo = [null, null, null]; axes = [0, 1, 2].map(() => newAxis()); samen = leesSamen();
    voet = { ...VOET_DEFAULTS }; voetFout = ''; mold = { ...MOLD_DEFAULTS };
    variantInfo = null; vormBB = null; moldOuter = null; gapWarn = {}; selPlane = null;
    patterns = []; activePat = null; velden = []; selVeld = null; hiddenUids = []; hiddenRoles = []; masterRows = [];
    secAxis = null; secT = 50; secFlip = false; explode = 0; showVorm = true; showMold = false; step = 1;
    error = restoredMsg = pickMsg = wallMsg = plateMsg = '';
    viewer.setVorm(null); viewer.setPlanes([], null); viewer.setZones([], null); viewer.setRanden(null);
  }
  async function haalTerug() { while (!hasBase && nTerug && !busy) await stapTerug(); }

  // ---------- ongedaan maken (Steven 2 jan 2027): elke wijziging van vorm, vlakken, patronen en malinstellingen is een stap ----------
  // Een stand bewaart ook de vormen en de maldelen zelf: teruggaan is tonen, niet opnieuw rekenen.
  const stappen = new Stappen();
  let nTerug = $state(0), nVooruit = $state(0);
  let blok = 0;            // > 0: meerdere wijzigingen die samen één stap zijn
  let mal = null;          // de getoonde maldelen, zie toonMal
  let bron = { name: null, data: null }; // bestand zoals het bewaard wordt voor herladen
  const telStappen = () => { nTerug = stappen.terug.length; nVooruit = stappen.vooruit.length; };
  // wat telt als wijziging; afgeleide gegevens (geldigheid, rasters, maldelen) niet
  const vinger = () => JSON.stringify([hasBase, fileName, solidIdx, solidList, basis, voet, samen.groepen, mold,
    axes.map((ax) => [ax.planes.map((p) => [p.pos, p.count]), ax.raster, ax.extra, ax.voet]),
    patterns.map((q) => [q.id, q.name, q.fit, q.tile, q.depth, q.uitloop]), velden.map((v) => [v.id, v.patId, v.punt])]);
  function neem() {
    return untrack(() => ({
      vinger: vinger(), hasBase, kanTerug, solids, solidList: $state.snapshot(solidList), solidIdx, base, zones, axisInfo: $state.snapshot(axisInfo), shapeKey, bron, fileName,
      basis: $state.snapshot(basis), basisPer: { ...basisPer }, axes: $state.snapshot(axes), voet: $state.snapshot(voet), samen: $state.snapshot(samen), mold: $state.snapshot(mold),
      patterns: patterns.map((q) => ({ ...q })), activePat, velden: velden.map((v) => ({ ...v })), mal, hadMal: !!mal, masterCache,
    }));
  }
  function legStap(tab = step) { if (!blok && stappen.nu) { stappen.leg(neem(), tab); telStappen(); } }
  // gevolg van de vorige wijziging (maldelen gemaakt of vervallen): zelfde stap
  function volgStap() { if (!blok && stappen.nu) stappen.nu = { ...neem(), store: stappen.nu.store }; }
  async function alsStap(fn) {
    const tab = step;
    blok++;
    try { return await fn(); } finally { blok--; legStap(tab); }
  }
  $effect(() => { vinger(); void busy; untrack(() => { if (!busy && !aanHetTypen()) legStap(); }); });

  // een getal dat nog ingetypt wordt is pas een stap als het veld klaar is
  let veldNu = null; // { el, waarde, vinger } bij het begin van het typen
  const tekstveld = (el) => el?.matches?.('input:not([type=checkbox]):not([type=range]):not([type=file])');
  const aanHetTypen = () => tekstveld(document.activeElement) && veldNu?.el === document.activeElement && veldNu.el.value !== veldNu.waarde;
  const merkVeld = (el) => { veldNu = tekstveld(el) ? { el, waarde: el.value, vinger: vinger() } : null; };
  async function veldKlaar(e) { legStap(); await tick(); if (document.activeElement === e.target) merkVeld(e.target); }
  async function toets(e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const k = e.key.toLowerCase(), vooruit = (k === 'z' && e.shiftKey) || (k === 'y' && e.ctrlKey);
    if (k !== 'z' && !vooruit) return;
    e.preventDefault();
    // getypt maar nog niet toegepast: enkel het veld terugzetten
    if (aanHetTypen() && vinger() === veldNu.vinger) { if (!vooruit) veldNu.el.value = veldNu.waarde; return; }
    await (vooruit ? stapVooruit() : stapTerug());
    await tick(); merkVeld(document.activeElement);
  }
  const stapTerug = () => wisselStap('terug');
  const stapVooruit = () => wisselStap('vooruit');
  async function wisselStap(kant) {
    if (busy || blok || !stappen.nu) return;
    if (timer) { clearTimeout(timer); refreshVariant(); } // laatste wijziging eerst afwerken
    legStap();
    const van = stappen.nu, r = stappen.ga(kant);
    if (!r) return;
    telStappen();
    blok++;
    try { await herstel(r.stand, r.tab, van); } finally { blok--; volgStap(); }
  }
  async function herstel(s, tab, van) {
    if (s.store && (!s.hasBase || !van.hasBase)) writeStore(s.store); // over Begin opnieuw heen: ook de bewaarde vlakken van andere vormen
    if (picking) cancelPick();
    clearTimeout(timer); timer = null;
    error = restoredMsg = pickMsg = wallMsg = plateMsg = samenMsg = ''; selPlane = null;
    const kopie = structuredClone({ axes: s.axes, voet: s.voet, samen: s.samen, mold: s.mold, basis: s.basis });
    const maten = () => { patterns = s.patterns.map((q) => ({ ...q })); activePat = s.activePat; mold = kopie.mold; for (const k of Object.keys(basisPer)) delete basisPer[k]; Object.assign(basisPer, s.basisPer); };
    if (!s.hasBase) { maakLeeg(); maten(); kanTerug = s.kanTerug; return; }
    const anderMal = s.mal !== mal || (s.hadMal && !s.mal), naar = tab === 3 && !s.hadMal ? 2 : tab;
    rondModus = rondModus && naar === 1 && !!s.basis && s.basis.id === basis?.id;
    if (view === 'master' && (anderMal || naar !== 3)) { view = 'mal'; viewer.showMother(false); }
    maten();
    solids = s.solids; solidList = s.solidList; solidIdx = s.solidIdx; base = s.base; zones = s.zones; axisInfo = s.axisInfo; fileName = s.fileName; bron = s.bron; basis = kopie.basis;
    axes = kopie.axes; voet = kopie.voet; samen = kopie.samen; velden = s.velden.map((v) => ({ ...v })); if (!velden.some((v) => v.id === selVeld)) selVeld = null;
    hasBase = true; kanTerug = false; shapeKey = s.shapeKey;
    step = naar; showMold = naar >= 2;
    if (anderMal) { clearMold(); if (s.mal) toonMal(s.mal); }
    saveLast({ ...s.bron, basis: s.basis, solid: s.solidIdx, mold: s.hadMal, step: naar });
    refreshVariant(false);
    if (s.fileName !== van.fileName || !van.hasBase) viewer.fit(naar >= 2 && moldOuter ? moldOuter : G.bounds(variant));
    if (s.hadMal && !s.mal) await generate(false); // te lang geleden om de maldelen zelf nog bij te houden
    else if (mal) koppelVelden();
    masterCache = s.masterCache;
    if (naar === 3 && masterCache?.key === motherKey()) await openMasters();
  }

  // ---------- basisvormen (Steven 1 jan 2027): scherp, maten instelbaar, randen aanklikken om af te ronden ----------
  let basis = $state(null);       // { id, maten, rand } of null bij een eigen bestand
  let rondModus = $state(false);  // randen aanklikken
  let rondR = $state(5);
  const basisPer = {};            // laatste stand per basisvorm, om heen en weer te kunnen wisselen
  let svgKiezer = $state(null);
  let rondGroepen = $derived.by(() => {
    const g = new Map(), er = basis ? randen($state.snapshot(basis)).map((r) => r.key) : [];
    for (const [k, r] of Object.entries(basis?.rand || {}).filter(([k]) => er.includes(k))) g.set(r, [...(g.get(r) || []), k]);
    return [...g].sort((p, q) => p[0] - q[0]);
  });
  async function kiesBasis(id) {
    if (basis?.id === id) return;
    await openBasis(basisPer[id] || nieuweBasis(id));
  }
  async function openBasis(b, restore = null) {
    return work('Basisvorm maken…', async () => {
      const s = maakBasis(b);
      if (!restore) await saveLast({ name: `${naamVan(b)}.step`, data: null, basis: b, solid: 0, mold: false, step: 1 });
      if (!restore) velden = [];
      solids = [s]; solidList = [{ i: 0, label: '#1' }];
      fileName = naamVan(b); bron = { name: `${fileName}.step`, data: null }; basis = b; basisPer[b.id] = b; rondModus = false;
      selectSolid(0);
      return true;
    });
  }
  // maat of afronding gewijzigd: vorm opnieuw maken, snijvlakken en herhalingen blijven staan
  function wijzigBasis(nieuw) {
    error = '';
    let s;
    try { s = maakBasis(nieuw); } catch (e) { error = e.message || String(e); return; }
    basis = nieuw; basisPer[nieuw.id] = nieuw;
    solids = [s]; base = s;
    const an = G.analyzeShape(base), oud = axisInfo;
    zones = an.axes.map((a) => a.zones);
    axisInfo = an.axes.map((a) => ({ min: a.min, max: a.max }));
    axes.forEach((ax, a) => {
      const nu = axisInfo[a], planes = [];
      for (const pl of ax.planes) {
        const pos = verplaats(pl.pos, oud[a], nu);
        if (pos <= nu.min + 0.5 || pos >= nu.max - 0.5 || planes.some((q) => Math.abs(q.pos - pos) < 0.05)) continue;
        const np = { ...newPlane(pos), count: pl.count }; validate(a, np); planes.push(np);
      }
      setPlanes(a, planes);
      if (ax.extra.trim()) ax.extra = ax.extra.split(/[;, ]+/).filter(Boolean).map((v) => (Number.isFinite(Number(v)) ? verplaats(Number(v), oud[a], nu) : v)).join('; ');
    });
    shapeKey = keyFor(0); bron = { name: `${naamVan(nieuw)}.step`, data: null };
    saveLast({ ...bron, basis: $state.snapshot(nieuw), solid: 0 });
    clearMold();
    refreshVariant();
  }
  function zetMaat(k, el) {
    const v = Math.round(Number(el.value) * 100) / 100;
    const b = $state.snapshot(basis), maten = el.value.trim() && v !== b.maten[k] ? zetMaten(b, k, v) : null;
    if (maten) wijzigBasis({ ...b, maten });
    el.value = basis.maten[k]; // geweigerde waarde terugzetten
  }
  // profiel: andere bron, wijze, as of omtrek is een andere vorm; punten slepen is dezelfde vorm met een andere lijn
  async function zetProfiel(d) {
    const b = $state.snapshot(basis);
    if (Object.entries(d).every(([k, v]) => b[k] === v)) return;
    if (d.bron === 'svg' && !b.omtrekken.length) { svgKiezer.click(); return; }
    if (rondModus) wisselRondModus();
    await openBasis(wijzigProfiel(b, d));
  }
  const omtrekNaam = (o, i) => { const k = kader($state.snapshot(o).s); return `#${i + 1}: ${[k.x1 - k.x0, k.y1 - k.y0].map((v) => Math.round(v * 10) / 10).join(' × ')}`; };
  const zetRand = (rand) => wijzigBasis({ ...$state.snapshot(basis), rand });
  function klikRanden(keys) {
    const r = Math.round(Number(rondR) * 100) / 100;
    if (r > 0 && keys.length) zetRand(wisselRanden($state.snapshot(basis).rand, keys, r));
  }
  function zetGroep(keys, el, r0) {
    const r = Math.round(Number(el.value) * 100) / 100, rand = { ...$state.snapshot(basis).rand };
    if (r > 0 && r !== r0) { for (const k of keys) rand[k] = r; zetRand(rand); }
    if (el.isConnected) el.value = basis.rand[keys[0]] ?? r0;
  }
  function wisGroep(keys) {
    const rand = { ...$state.snapshot(basis).rand };
    for (const k of keys) delete rand[k];
    zetRand(rand);
  }
  function wisselRondModus() {
    if (picking) cancelPick();
    rondModus = !rondModus;
    refreshVariant(false);
  }
  function toonRanden() {
    if (!rondModus || !basis) { viewer.setRanden(null); return; }
    const b = $state.snapshot(basis);
    viewer.setRanden(randen(b).map((r) => ({ ...r, aan: !!b.rand[r.key] })), (p) => randenBijPunt(b, p), klikRanden);
  }

  function onDrop(e) { e.preventDefault(); onFile(e.dataTransfer.files[0]); }

  function selectSolid(i) {
    solidIdx = i;
    saveLast({ solid: i });
    // zit er al een voet in de STEP, dan wordt dat de voet van de app
    const eigen = basis ? null : splitVoet(solids[i]); // een basisvorm wordt telkens opnieuw gemaakt: voet in het profiel blijft vorm
    base = eigen ? eigen.base : solids[i];
    voet = { ...VOET_DEFAULTS, ...(eigen?.voet || {}) };
    hasBase = true;
    const an = G.analyzeShape(base);
    zones = an.axes.map((a) => a.zones);
    axisInfo = an.axes.map((a) => ({ min: a.min, max: a.max }));
    axes = [0, 1, 2].map(() => newAxis()); // geen vlak vooraf plaatsen: Steven kiest ze zelf (1 jan 2027)
    shapeKey = '';
    const key = keyFor(i);
    const st = readStore();
    if (st.leeg) { // eerste vorm na Begin opnieuw: ook geen bewaarde vlakken van vroeger
      delete st.leeg; wisVormen(st, [fileName]); writeStore(st);
    }
    const prev = st.vormen?.[key];
    mold.pourAt = null; restoredMsg = '';
    if (prev?.voet) voet = { ...VOET_DEFAULTS, ...prev.voet };
    samen = leesSamen(prev?.samen);
    if (prev?.assen) {
      applyAxes(prev.assen);
      mold.pourAt = null;
      restoredMsg = 'Snijvlakken en naden van de vorige keer teruggezet.';
    }
    shapeKey = key;
    pickMsg = '';
    clearMold();
    viewer.fit(an.bb);
    refreshVariant();
  }

  function newPlane(pos, valid = true, note = '') { return { pos, count: 0, valid, note }; }
  function validate(a, pl) {
    if (zones[a].some((z) => pl.pos >= z[0] - 1e-6 && pl.pos <= z[1] + 1e-6)) { pl.valid = true; pl.note = ''; return; }
    const chk = G.checkPlane(base, a, pl.pos);
    pl.valid = chk.valid; pl.note = chk.valid ? '' : chk.reason;
  }
  // ---------- vlakken (Steven 1 jan 2027): toevoegen, verplaatsen, verwijderen ----------
  // Een vlak op de buitenkant snijdt de vorm niet: dat is enkel een naad en staat in ax.extra.
  const naden = (ax) => ax.extra.split(/[;, ]+/).filter(Boolean).map(Number).filter(Number.isFinite);
  const zetNaden = (ax, list) => { ax.extra = [...new Set(list)].sort((p, q) => p - q).join('; '); };
  const opRand = (a, pos) => pos <= axisInfo[a].min + 0.5 || pos >= axisInfo[a].max - 0.5;
  function randPos(a, pos) {
    const { min, max } = axisInfo[a], onder = vormBB?.min[a] ?? min; // met voet ligt de onderkant lager dan de vorm
    const v = pos >= max - 0.5 ? max : Math.abs(pos - onder) < Math.abs(pos - min) ? onder : min;
    return Math.round(v * 1000) / 1000;
  }
  // false = daar ligt al een vlak
  function addPlaneAt(a, pos, count = 0) {
    const ax = axes[a];
    if (opRand(a, pos)) {
      const v = randPos(a, pos), l = naden(ax);
      if (l.includes(v)) return false;
      zetNaden(ax, [...l, v]); return true;
    }
    if (ax.planes.some((p) => Math.abs(p.pos - pos) < 0.05)) return false;
    const pl = { ...newPlane(pos), count }; validate(a, pl);
    setPlanes(a, [...ax.planes, pl]);
    return true;
  }
  // nieuw vlak: in het midden, of in het midden van de grootste vrije ruimte als daar al een vlak ligt
  function nieuwVlak(a) {
    const { min, max } = axisInfo[a], r = (v) => Math.round(v * 10) / 10;
    if (!addPlaneAt(a, r((min + max) / 2))) {
      const q = [min, ...axes[a].planes.map((p) => p.pos), max];
      let b = 1; for (let i = 2; i < q.length; i++) if (q[i] - q[i - 1] > q[b] - q[b - 1] + 1e-6) b = i;
      if (!addPlaneAt(a, r((q[b - 1] + q[b]) / 2))) return;
    }
    selPlane = null; changed();
  }
  function verplaatsVlak(a, k, pos) {
    const ax = axes[a], pl = ax.planes[k];
    if (!Number.isFinite(pos) || pos === pl.pos || ax.planes.some((p, i) => i !== k && Math.abs(p.pos - pos) < 0.05)) return false;
    if (opRand(a, pos)) { addPlaneAt(a, pos); removePlane(a, k); return true; }
    pl.pos = pos; validate(a, pl); setPlanes(a, ax.planes); changed();
    return true;
  }
  function verplaatsNaad(a, v, pos) {
    const ax = axes[a];
    if (!Number.isFinite(pos) || pos === v || !addPlaneAt(a, pos)) return false;
    removeNaad(a, v); return true;
  }
  function removePlane(a, k) { selPlane = null; setPlanes(a, axes[a].planes.filter((_, i) => i !== k)); changed(); }
  function removeNaad(a, v) { selPlane = null; zetNaden(axes[a], naden(axes[a]).filter((q) => q !== v)); changed(); }
  const getal = (el) => (el.value.trim() ? Math.round(Number(el.value) * 1000) / 1000 : NaN);
  function zetAfstand(ax, el) {
    const v = getal(el);
    if (v > 0) { ax.raster = v; changed(); } else el.value = ax.raster;
  }

  // ---------- punt op de vorm aanklikken voor een vlak ----------
  let hoverSnap = $state('');
  function startPick(rij, a, zet) {
    if (!base || !variant) return;
    if (rondModus) wisselRondModus();
    if (picking) cancelPick();
    picking = true; pickRij = rij; hoverSnap = '';
    pickMsg = 'Klik een punt op de vorm.';
    viewer.showPieces(false);
    viewer.setSnaps(G.snapPoints(variant));
    viewer.onHover = (sp) => { hoverSnap = sp ? `${sp.kind}: ${sp.p.map((v) => +v.toFixed(2)).join(', ')}` : ''; };
    viewer.onPick = (p) => { cancelPick(); zet(toBase(a, Math.round(p[a] * 100) / 100)); };
  }
  function startPourPick() {
    if (!variant) return;
    picking = true; hoverSnap = '';
    pickMsg = 'Klik op de bovenkant: groen = vrij punt, roze = snappunt (Shift = niet snappen).';
    viewer.showPieces(false);
    viewer.pickPlaneZ = G.bounds(variant).max[2];
    viewer.setSnaps(G.snapPoints(variant));
    viewer.onHover = (sp) => { hoverSnap = sp ? `${sp.kind}: ${sp.p.map((v) => +v.toFixed(2)).join(', ')}` : ''; };
    viewer.onPick = (p) => {
      cancelPick();
      mold.pourAt = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
      pickMsg = `Gietgat op x = ${mold.pourAt[0]}, y = ${mold.pourAt[1]}. Genereer de maldelen opnieuw.`;
    };
  }
  function cancelPick() {
    picking = false; pickRij = ''; pickMsg = ''; viewer.onPick = null; viewer.pickPlaneZ = null; viewer.onHover = null; hoverSnap = '';
    viewer.setPickPoints([]); viewer.setSnaps([]); viewer.showPieces(showMold);
  }
  // punten worden op de getoonde variant gekozen: terugrekenen naar de basisvorm
  function toBase(a, posV) {
    let shift = 0;
    for (const q of planOf(a).ins) {
      const start = q.at + shift;
      if (posV <= start) break;
      if (posV < start + q.L) return q.kind === 'dup' ? Math.round((q.a + ((posV - start) % (q.b - q.a))) * 1000) / 1000 : q.at; // in een tussengevoegd stuk
      shift += q.L;
    }
    return Math.round((posV - shift) * 1000) / 1000;
  }
  // positie van een basis-snijvlak in de getoonde variant
  function toVariant(a, pos) {
    return planOf(a).toVariant(pos);
  }
  // ---------- variant ----------
  let timer = null;
  function changed() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; refreshVariant(); }, 120);
  }
  // ---------- variaties (Steven 14 dec): per as +0..+3 herhalingen, met de maat van de vorm ----------
  // herhaalbare elementen per as: 1 vlak = extruderen over de ingestelde afstand; 2+ vlakken = elke ruimte tussen twee vlakken
  function repElems(a) {
    const ax = axes[a], ps = [...ax.planes].sort((p, q) => p.pos - q.pos);
    if (!ps.length) return [];
    if (ps.length < 2) return ps.map((pl) => ({ pl, L: ax.raster }));
    return ps.slice(0, -1).map((pl, k) => ({ pl, L: ps[k + 1].pos - pl.pos }));
  }
  let varAxes = $derived([0, 1, 2].map((a) => {
    const el = repElems(a);
    if (!el.length || !axisInfo[a]) return null;
    const cs = new Set(el.map((e) => e.pl.count));
    return { a, step: el.reduce((t, e) => t + e.L, 0), base: axisInfo[a].max - axisInfo[a].min + (a === 2 && voet.on ? voet.h || 0 : 0), cur: cs.size === 1 ? [...cs][0] : -1 };
  }).filter(Boolean));
  function setVariation(a, k) {
    for (const e of repElems(a)) e.pl.count = k;
    changed();
  }
  const VAR_N = [0, 1, 2, 3];
  const vdim = (v, k) => fmt(v.base + k * v.step);
  function planOf(a, noRep = false) {
    const ax = axes[a];
    const cfg = { raster: ax.raster, planes: ax.planes.map((p) => ({ pos: p.pos, count: noRep ? 0 : p.count })) };
    // een naad op de bovenkant/rechterkant schuift mee met de verlenging
    const L = G.axisPlan(cfg).ins.reduce((t, q) => t + q.L, 0), max = axisInfo[a]?.max;
    return G.axisPlan({ ...cfg, extra: naden(ax).map((v) => (Math.abs(v - max) < 0.01 ? Math.round((v + L) * 1000) / 1000 : v)) });
  }
  // naden door het standvlak van de voet: enkel op de assen waar Steven ze koos (1 jan 2027), en waar er nog geen ligt
  let voetKan = $state([[], []]); // per as (X, Y): plaatsen waar nog geen naad door de voet loopt
  function metVoetNaden(shape, seams) {
    if (!voet.on || voetFout || !axes.some((ax) => ax.voet)) return seams;
    voetNaden(shape, $state.snapshot(voet), seams).forEach((n, a) => { if (axes[a].voet && n.length) seams[a] = [...seams[a], ...n].sort((p, q) => p - q); });
    return seams;
  }
  function cutsAndSeams() {
    const cuts = [], seams = [];
    axes.forEach((ax, a) => {
      const pl = planOf(a);
      seams.push(pl.seams);
      for (const q of pl.ins) cuts.push({ ...q, axis: a });
    });
    if (body) metVoetNaden(body, seams);
    return { cuts, seams };
  }
  // 1 vlak: extruderen; 2+ vlakken: ruimte ertussen dupliceren. Bij wisselen tellers op 0.
  function setPlanes(a, list) {
    const ax = axes[a];
    const was = ax.planes.length >= 2, now = list.length >= 2;
    list = list.slice().sort((p, q) => p.pos - q.pos);
    if (was !== now) list.forEach((p) => (p.count = 0));
    ax.planes = list;
  }
  function refreshVariant(markStale = true) {
    if (!base) return;
    try {
      error = '';
      body = null;
      const { cuts, seams } = cutsAndSeams();
      // snijvlakken gewijzigd: oude maldelen horen niet meer bij deze variant
      if (markStale && moldPieces.length) clearMold();
      variant = body = G.makeVariant(base, cuts); voetFout = '';
      // de voet komt na het herhalen: één ring rond de hele variant
      if (voet.on) try { variant = addVoet(variant, $state.snapshot(voet)); } catch (e) { voetFout = e?.message || 'lukt niet met deze maten'; }
      voetKan = voet.on && !voetFout ? voetNaden(body, $state.snapshot(voet), seams) : [[], []];
      metVoetNaden(body, seams);
      gapWarn = {};
      for (const c of cuts) if (c.kind === 'dup') { const d = G.sectionDiff(base, c.axis, c.a, c.b); if (d > 0.01) gapWarn[`${c.axis}:${c.a}`] = Math.round(d * 100); }
      // bij het afronden de basisvorm zelf tonen, zonder herhalingen en vlakken
      const toon = rondModus ? base : variant;
      const bb = G.bounds(variant), tb = G.bounds(toon);
      vormBB = { min: [...tb.min], max: [...tb.max] };
      const m = toon.mesh({ tolerance: 0.1, angularTolerance: 0.2 });
      const e = toon.meshEdges({ tolerance: 0.1, angularTolerance: 0.2 });
      viewer.setVorm(m, e, { opacity: moldPieces.length && showMold ? 0.35 : 1 });
      const planes = [];
      seams.forEach((s, a) => s.forEach((pos) => { if ((pos > bb.min[a] + 0.5 && pos < bb.max[a] - 0.5) || Math.abs(pos - bb.min[a]) < 0.01 || Math.abs(pos - bb.max[a]) < 0.01) planes.push({ axis: a, pos, kind: 'seam', key: `n${a}:${pos}` }); }));
      axes.forEach((ax, a) => ax.planes.forEach((p, k) => planes.push({ axis: a, pos: toVariant(a, p.pos), kind: 'cut', key: `c${a}:${k}`, a, k })));
      viewer.setPlanes(rondModus || (moldPieces.length && showMold) ? [] : planes, bb);
      toonRanden();
      if (selPlane && !planes.some((q) => q.key === selPlane.key)) { selPlane = null; }
      viewer.highlightPlane(selPlane?.key);
      viewer.setZones([], bb);
      variantInfo = {
        dims: [0, 1, 2].map((a) => Math.round((bb.max[a] - bb.min[a]) * 10) / 10),
        seams: seams.map((s, a) => s.filter((p) => (p > bb.min[a] + 0.5 && p < bb.max[a] - 0.5) || Math.abs(p - bb.min[a]) < 0.01 || Math.abs(p - bb.max[a]) < 0.01)),
      };
      if (moldPieces.length && markStale) moldStale = true;
      legStap();
      if (markStale || veldBodem !== !!mold.floorOne) herleesVelden(seams);
      volgStap();
    } catch (e) {
      console.error(e); error = 'Verlengen mislukt: ' + (e.message || e);
    }
  }

  // ---------- mal ----------
  function clearMold() {
    mal = null;
    moldPieces = []; parts = []; moldInfo = null; moldStale = false; selected = ''; keuze = []; samenModus = false; samenMsg = ''; view = 'mal'; masterCache = null; patFaces = {};
    viewer?.setPieces([], null);
    saveLast({ mold: false });
  }
  const palette = (i) => `hsl(${(i * 47) % 360}, 38%, ${60 + (i % 3) * 7}%)`;

  // lagen (behalve het deksel) met meer dan één deel en geen enkele horizontale lock (Steven 14 dec)
  function layersWithoutHLocks(pieces) {
    const by = new Map();
    for (const p of pieces) if (p.type === 'mal' && p.layerName && p.layerName !== 'deksel') by.set(p.layerName, [...(by.get(p.layerName) || []), p]);
    const out = [];
    for (const [name, ps] of by) {
      const loose = ps.filter((p) => !p.hLocks).length;
      if (ps.length > 1 && loose) out.push({ name, all: loose === ps.length, loose, n: ps.length });
    }
    return out;
  }
  // ---------- maldelen samenvoegen (Steven 2 jan 2027) ----------
  let samen = $state({ grid: null, groepen: [] }); // vakken van de basisvorm die samen één blok zijn (zie lib/samen.js)
  let samenModus = $state(false);
  let keuze = $state([]);      // aangeklikte maldelen: index in moldPieces
  let samenMsg = $state('');
  const cellenVan = (p) => p.cellen || [[p.i, p.j, p.layer]];
  let keuzeSamen = $derived(keuze.some((i) => moldPieces[i]?.cellen));
  function zetSamenModus(aan) {
    samenModus = aan; keuze = []; samenMsg = ''; selected = '';
    viewer.markUndercuts('', null); viewer.highlight('');
  }
  function kiesDeel(p) {
    if (!p) return;
    samenMsg = '';
    if (!['hoek', 'wand', 'vloer', 'binnen'].includes(moldPieces[p.idx]?.plan)) { samenMsg = 'Dit deel kan niet samengevoegd worden.'; return; }
    keuze = keuze.includes(p.idx) ? keuze.filter((i) => i !== p.idx) : [...keuze, p.idx];
    viewer.markUndercuts('', null); viewer.highlightDelen(keuze);
  }
  // vaknummers van de variant in de basisvorm; past bewaarde samenvoegingen aan als er naden bijkwamen of wegvielen
  function samenVakken(seams) {
    const voetNu = $state.snapshot(voet), basisNaden = metVoetNaden(base, [0, 1, 2].map((a) => planOf(a, true).seams));
    const grid = G.nadenIn(G.bounds(variant), seams), gridB = G.nadenIn(G.bounds(addVoet(base, voetNu)), basisNaden);
    if (samen.groepen.length && samen.grid) {
      const g = S.pasAan($state.snapshot(samen.groepen), samen.grid, gridB);
      if (g.length < samen.groepen.length) samenMsg = 'Vlakken gewijzigd: een samenvoeging is vervallen.';
      samen = { grid: gridB, groepen: g };
    }
    return { lab: S.vakken(grid, gridB, toBase), gridB };
  }
  async function voegDelenSamen() {
    const { lab, gridB } = samenVakken(cutsAndSeams().seams);
    const cellen = keuze.flatMap((i) => cellenVan(moldPieces[i]));
    const groepen = S.voegToe($state.snapshot(samen.groepen), cellen.map((c) => S.vakVan(lab, c)));
    const heeft = (g, c) => g.some((q) => q.join() === c.join());
    if (!S.groepenInVariant(lab, groepen).some((g) => cellen.every((c) => heeft(g, c)))) { samenMsg = 'Deze delen liggen niet naast elkaar, of zijn herhalingen van hetzelfde deel.'; return; }
    await herbouw({ grid: gridB, groepen }, cellen[0]);
  }
  async function splitsDelen() {
    const { lab, gridB } = samenVakken(cutsAndSeams().seams);
    const cellen = keuze.map((i) => moldPieces[i]).filter((p) => p.cellen).flatMap(cellenVan).map((c) => S.vakVan(lab, c));
    await herbouw({ grid: gridB, groepen: S.splits($state.snapshot(samen.groepen), cellen) });
  }
  // het nieuwe deel meteen kiezen: de gietbaarheid staat dan onder de stuklijst
  const herbouw = (nieuw, cel = null) => alsStap(() => bouwSamen(nieuw, cel));
  async function bouwSamen(nieuw, cel) {
    const oud = samen;
    samen = nieuw; keuze = []; samenMsg = ''; selected = '';
    await generate(false);
    if (error) { samen = oud; return; }
    const p = cel && moldPieces.find((q) => q.cellen?.some((c) => c.join() === cel.join()));
    if (cel && !p) { samen = oud; await generate(false); samenMsg = 'Deze delen raken elkaar niet.'; return; }
    if (p) selectPart(p.uid);
  }
  async function generate(passend = true) {
    if (!variant) return;
    legStap();
    await work('Maldelen en locks genereren…', async () => {
      if (voetFout) throw new Error('voet: ' + voetFout);
      const { seams } = cutsAndSeams();
      const groepen = samen.groepen.length ? S.groepenInVariant(samenVakken(seams).lab, $state.snapshot(samen.groepen)) : [];
      const res = G.buildMold(variant, { ...mold, pourAt: null, seams, samen: groepen });
      // vloer enkel in 3M+1F-delen: extra vloer uit één stuk (4M) voor de mal zonder herhaling
      let extra = null;
      const floors = res.pieces.filter((p) => p.plan === 'vloer');
      if (floors.length && floors.every((p) => (p.keys?.f || 0) > 0) && base) {
        const r2 = G.buildMold(addVoet(base, $state.snapshot(voet)), { ...mold, closed: false, floorOnly: true, pourAt: null, seams: metVoetNaden(base, [0, 1, 2].map((a) => planOf(a, true).seams)).map((q, a) => { return a < 2 && q.length > 2 ? [q[0], q[q.length - 1]] : q; }) });
        const f = r2.pieces.find((p) => p.plan === 'vloer');
        if (f && !(f.keys?.f)) Object.assign(f, { uid: 'onder-vloer-4M', count: 1, group: res.pieces.reduce((g, q) => Math.max(g, q.group || 0), 0) + 1, extra: true }), extra = f;
      }
      const pieces = extra ? [...res.pieces, extra] : res.pieces;
      const { X, Y, Z } = res.grid;
      const c = [(res.outer.min[0] + res.outer.max[0]) / 2, (res.outer.min[1] + res.outer.max[1]) / 2];
      const half = [(res.outer.max[0] - res.outer.min[0]) / 2, (res.outer.max[1] - res.outer.min[1]) / 2];
      const list = res.pieces.map((p, idx) => {
        const b = G.bounds(p.shape);
        const pc = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
        const k = p.type === 'stop' ? Z.length : p.type === 'kern' ? Z.length + 1 : p.type === 'slot' ? -1.5 : p.layer;
        return {
          idx, uid: p.uid, color: palette(p.group), pull: p.pull, plain: p.plain && p.plain !== p.shape ? p.plain : null,
          mesh: p.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 }),
          edges: p.shape.meshEdges({ tolerance: 0.15, angularTolerance: 0.25 }),
          dir: [(pc[0] - c[0]) / half[0], (pc[1] - c[1]) / half[1], k * 0.8],
        };
      });
      const lijst = G.partsList(pieces).map((p) => {
        const item = list.find((q) => q.uid === p.uid)
          || { mesh: p.shape.mesh({ tolerance: 0.15, angularTolerance: 0.25 }), pull: p.pull, plain: p.plain && p.plain !== p.shape ? p.plain : null };
        let cast = null;
        if (p.type === 'mal') {
          const d = undercutOf(item.mesh, item);
          const r = { dirs: [d] };
          const piece0 = pieces.find((q) => q.uid === p.uid);
          let why = '';
          if (d.vol >= 20) {
            // waar zit het? bereik langs de losrichting van de blokkerende vlakken
            const V = d.mesh.vertices, T = d.mesh.triangles; let lo = Infinity, hi = -Infinity;
            for (let t = 0; t < d.blockTri.length; t++) if (d.blockTri[t]) for (let k = 0; k < 3; k++) { const v = V[T[3 * t + k] * 3 + d.a]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
            why = mold.chamfer > 0 && piece0.plan === 'hoek' && d.maxDepth <= mold.chamfer + 0.5
              ? `de afschuining van ${mold.chamfer} mm geeft een siliconen lip; zet de afschuining op 0`
              : `voeg een naad toe rond ${AX[d.a]} = ${Math.round((lo + hi) / 2)} mm`;
          }
          cast = d.vol < 20
            ? { level: 'ok', text: 'gietbaar', dir: d.label, side: sideName(piece0, d, res.outer) }
            : { level: 'zwaar', text: `niet gietbaar: ondersnijding ${d.vol < 100 ? Math.round(d.vol) + " mm³" : (d.vol / 1000).toFixed(1) + " cm³"}, tot ${d.maxDepth.toFixed(0)} mm diep`, why, dir: d.label, side: sideName(piece0, d, res.outer) };
        }
        return { uid: p.uid, count: p.count, dims: p.dims, vol: p.volume, volume: p.volume, type: p.type, pull: p.pull, keys: p.keys, cast, color: palette(pieces.find((q) => q.uid === p.uid).group) };
      });
      const info = { total: res.pieces.length, unique: lijst.length, ms: res.ms, log: res.lockLog, grid: { X, Y, Z }, pour: res.pourInfo, noH: layersWithoutHLocks(res.pieces) };
      toonMal({ pieces, list, c, outer: { min: res.outer.min, max: res.outer.max }, parts: lijst, info });
      if (passend) viewer.fit(moldOuter);
      saveLast({ mold: true });
      koppelVelden();
      volgStap();
    });
  }
  // berekende maldelen tonen; ongedaan maken toont zo eerdere maldelen zonder te rekenen
  function toonMal(m) {
    mal = m;
    moldPieces = m.pieces; moldOuter = m.outer; parts = m.parts; moldInfo = m.info; moldStale = false;
    patFaces = {}; keuze = []; view = 'mal'; masterCache = null;
    viewer.setPieces(m.list, m.c);
    viewer.setExplode(explode);
    viewer.showPieces(showMold);
    viewer.setVormOpacity(showMold ? 0.35 : 1);
    viewer.setPlanes([], null);
  }

  // patronen (hoogtekaarten) en patroonwanden (per uniek maldeel één wand)
  let patterns = $state([]);           // [{id, name, preview, hm, fit, tile, depth, uitloop}]
  let velden = $state([]);             // vlakken van de vorm met een patroon: [{id, punt, n, patId, ...vormVlak}]
  let selVeld = $state(null);
  let patFaces = $state({});           // per maldeel, volgt uit velden: uid -> {desc (siliconen: plat vlak of gebogen wand), krom (raster van de wand), plat, patId, ids, mark: [{idx, start, count}]}
  let veldFouten = $state([]);
  let wallMsg = $state('');
  let activePat = $state(null);
  let patSeq = 0;
  const patById = (id) => patterns.find((q) => q.id === id);
  async function addPattern(file) {
    if (!file) return;
    try {
      const hm = await loadHeightmap(file);
      const p = { id: ++patSeq, name: file.name.replace(/\.[^.]+$/, ''), preview: hm.preview, hm, fit: true, tile: 40, depth: 1.5, uitloop: true };
      patterns = [...patterns, p];
      activePat = p.id;
      velden = velden.map((v) => (v.id === selVeld && v.patId == null ? { ...v, patId: p.id } : v));
    } catch (e) { error = 'Hoogtekaart laden mislukt: ' + (e.message || e); }
  }
  function removePattern(id) {
    patterns = patterns.filter((q) => q.id !== id);
    velden = velden.map((v) => (v.patId === id ? { ...v, patId: null } : v));
    if (activePat === id) activePat = patterns[0]?.id ?? null;
  }
  function showFaceMarks() { viewer?.markFaces(Object.values(patFaces).flatMap((f) => f.mark)); }
  // ---------- tab Patronen: vlakken tussen de snijvlakken aanklikken ----------
  let veldSeq = 0, veldBodem = false;
  function leesVeld(punt, n, seams = cutsAndSeams().seams) {
    try { return vormVlak(variant, seams, $state.snapshot(punt), n && $state.snapshot(n), !!mold.floorOne); } catch (e) { console.error(e); return { ok: false, msg: 'geen bruikbaar vlak' }; }
  }
  function klikVlak(punt, n) {
    const v = leesVeld(punt, n), oud = v.ok && velden.find((q) => q.sleutel === v.sleutel);
    wallMsg = v.ok ? '' : v.msg;
    if (!v.ok) return;
    if (oud) { selVeld = oud.id; if (activePat != null) velden = velden.map((q) => (q === oud ? { ...q, patId: activePat } : q)); return; }
    velden = [...velden, { ...v, id: ++veldSeq, punt, patId: activePat }]; selVeld = veldSeq;
  }
  // vorm of snijvlakken gewijzigd: dezelfde plaatsen opnieuw opzoeken
  function herleesVelden(seams) {
    veldBodem = !!mold.floorOne;
    if (!velden.length || !variant) return;
    const al = new Set();
    velden = velden.map((v) => ({ ...v, ...leesVeld(v.punt, v.n, seams) })).filter((v) => v.ok && !al.has(v.sleutel) && al.add(v.sleutel));
  }
  const inset = () => (mold.motherKind === 'print' ? 0 : (mold.patMargin || 0) + (mold.patClear || 0));
  // patroon op de vorm tonen, zoals het op de klei komt
  const veldCache = new Map();
  function tekenVelden() {
    if (!viewer) return;
    if (step >= 2 || rondModus || !hasBase) { viewer.setPatronen([]); return; }
    const print = mold.motherKind === 'print', lijst = [], houd = new Set();
    for (const v of velden) {
      const P = patById(v.patId), rand = Math.min(inset(), v.wand.smal / 2 - 1, v.wand.H / 2 - 1);
      const k = JSON.stringify([v.sleutel, v.wand, v.pull, rand, print, P && [P.id, P.fit, P.tile, P.depth, P.uitloop]]); houd.add(k);
      if (!veldCache.has(k)) veldCache.set(k, vormRelief(v.wand, P ? P.hm : null, P && { fit: P.fit, tile: P.tile || 40, depth: P.depth || 0, uitloop: print || P.uitloop, vanafHoek: v.plat && !print }, v.plat ? null : v.pull && [...v.pull], Math.max(0, rand)));
      lijst.push({ mesh: veldCache.get(k), color: v.id === selVeld ? '#d9822b' : '#e0b04a' });
    }
    for (const k of veldCache.keys()) if (!houd.has(k)) veldCache.delete(k);
    viewer.setPatronen(lijst);
  }
  let veldTimer;
  $effect(() => {
    void [step, rondModus, hasBase, velden, selVeld, mold.motherKind, mold.patMargin, mold.patClear, ...patterns.flatMap((q) => [q.fit, q.tile, q.depth, q.uitloop])];
    clearTimeout(veldTimer); veldTimer = setTimeout(() => untrack(tekenVelden), 60);
  });
  $effect(() => { const aan = step === 1.5 && !busy; untrack(() => { if (viewer) viewer.onVlak = aan ? klikVlak : null; }); });

  // ---------- van vlak naar maldeel: welk deel maakt dit vlak van de vorm? ----------
  function koppelVelden() {
    patFaces = {}; veldFouten = [];
    if (!moldPieces.length) return;
    velden.forEach((v, nr) => {
      const c = v.wand.op(v.wand.W / 2, v.wand.H / 2).p, pt = makeVertex(c);
      let idx = -1, fi = -1, best = 0.2;
      moldPieces.forEach((p, i) => {
        if (p.type !== 'mal' || p.extra) return;
        const b = G.bounds(p.shape); if ([0, 1, 2].some((k) => c[k] < b.min[k] - 0.2 || c[k] > b.max[k] + 0.2)) return;
        p.shape.faces.forEach((f, j) => { const d = measureDistanceBetween(pt, f); if (d < best) { best = d; idx = i; fi = j; } });
      });
      const m = idx < 0 ? 'hoort bij geen enkel maldeel' : koppel(idx, fi, v.patId);
      if (m) veldFouten = [...veldFouten, `vlak ${nr + 1}: ${m}`];
    });
    showFaceMarks();
  }
  // geeft '' of de reden waarom het niet kan
  function koppel(idx, fi, patId) {
    const piece = moldPieces[idx], face = piece.shape.faces[fi], mesh = viewer.pieces[idx].userData.mesh.userData.piece.mesh;
    const dir = DIRS.find((q) => q.a === piece.pull.a && q.s === piece.pull.s), rand = (mold.patMargin || 0) + (mold.patClear || 0), plat = face.geomType === 'PLANE';
    const inf = plat ? wallInfo(face, piece.shape, dir, variant, rand) : null;
    // het eerste exemplaar van dit maldeel is het deel waar de mal voor gemaakt wordt: daar het raster nemen
    const rep = moldPieces.find((q) => q.uid === piece.uid), repDir = DIRS.find((q) => q.a === rep.pull.a && q.s === rep.pull.s);
    let krom, hier;
    try {
      const ri = zelfdeVlak(piece.shape, fi, dir, rep.shape, repDir);
      krom = ri < 0 ? { ok: false, msg: 'vlak niet teruggevonden' } : leesWand(rep.shape, ri, repDir, variant);
      hier = rep === piece ? krom : leesWand(piece.shape, fi, dir, variant);
    } catch { krom = { ok: false, msg: 'geen bruikbaar vlak' }; }
    if (!krom.ok) return `${piece.uid}: ${krom.msg}`;
    const mark = (hier?.ok ? hier.ids : [fi]).map((i) => ({ idx, start: mesh.faceGroups[i].start, count: mesh.faceGroups[i].count }));
    const ids = [...krom.ids].sort((a, b) => a - b).join(), al = patFaces[piece.uid];
    if (al) {
      if (al.ids !== ids) return `${piece.uid} heeft al een patroon op een ander vlak`;
      patFaces = { ...patFaces, [piece.uid]: { ...al, patId: al.patId ?? patId, mark: [...al.mark, ...mark] } };
      return '';
    }
    let desc = inf?.ok ? inf.desc : null;
    if (!plat && !wandPast(krom.wand, mold.patThick || 0, rand)) desc = { ...krom, z: wandHoogte(krom.wand, rep.shape, repDir, mold.patThick || 0, mold.patMargin || 0) - (mold.patThick || 0) };
    patFaces = { ...patFaces, [piece.uid]: { desc, krom, plat, patId, ids, mark } };
    return '';
  }
  // zichtbaar patroonvlak: bij de siliconen mal blijft er rond de plaat een rand vrij, bij de printmal niet
  const patMaat = (v) => fmt(v - 2 * inset());
  const heeftGebogen = $derived(velden.some((v) => !v.plat));
  const FLAT = { w: 2, h: 2, v: new Float32Array(4) };
  // plaat met patroon patId (null/onbekend = blanco, vlak gelijk met de wand)
  function plateMesh(pt, patId = pt.patId) {
    const P = patById(patId);
    if (pt.wand) return wandPlaat(pt.wand, P ? P.hm : null, P, pt.maat);   // in de ruimte van het maldeel
    return patternPlate(pt.W, pt.D, P ? P.hm : FLAT, { base: pt.thick, depth: P ? P.depth : 0, tileW: P ? P.tile : 40, fit: P ? P.fit : true, undercut: pt.undercut || 0, rDir: pt.rDir, upDir: pt.upDir, res: P ? undefined : Math.max(pt.W, pt.D) });
  }
  // alle platen voor een wand: elk toegevoegd patroon + 1 blanco
  function allPlates(pt) {
    const los = (id) => (pt.wand ? rechtop(plateMesh(pt, id), pt.maat.up) : plateMesh(pt, id));
    return [...patterns.map((q) => ({ name: q.name || `patroon-${q.id}`, mesh: los(q.id) })), { name: 'blanco', mesh: los(null) }];
  }
  // printmal: reliëf op de kern van de bodem, in de ruimte van de mal. null als het op dit deel niet kan
  function kernFout(uid, mm) {
    const k = patFaces[uid]?.krom;
    if (!k) return 'dit vlak kan niet in de printmal';
    if (!mm.dir.ok) return 'niet losbaar';
    if (mm.zijkern) return 'de holtevorm zit aan een zijwand';
    return wandLost(k.wand, losVec(mm.dir));
  }
  const losVec = (d) => [0, 1, 2].map((k) => (k === d.a ? d.s : 0));
  function kernMesh(uid, mm, patId) {
    const P = patById(patId);
    return P && patFaces[uid] && !kernFout(uid, mm) ? verplaatsMesh(kernRelief(patFaces[uid].krom.wand, P.hm, P, losVec(mm.dir)), mm.place) : null;
  }
  const kernReliefs = (uid, mm) => (patFaces[uid] ? patterns.map((q) => ({ name: q.name || `patroon-${q.id}`, mesh: kernMesh(uid, mm, q.id) })).filter((q) => q.mesh) : []);
  const fmt = (v) => (Math.round(v * 10) / 10).toString().replace('.', ',');
  function copiesOf(uid) { return Math.max(1, Math.round(mold.motherCopiesBy?.[uid] || 1)); }
  function setCopies(uid, v) { mold.motherCopiesBy = { ...(mold.motherCopiesBy || {}), [uid]: Math.max(1, Math.min(12, Math.round(Number(v) || 1))) }; }
  function estOf(p) {
    if (mold.motherKind === 'print') {
      const r = masterRows.find((q) => q.uid === p.uid && q.print);
      return r ? { side: r.side, size: r.size, ml: '', bad: !r.ok } : { side: '', size: [], ml: '' };
    }
    const e = motherEstimate(p.dims, p.pull, p.volume, copiesOf(p.uid), { sil: mold.motherSil, wall: mold.motherWall, flange: mold.motherFlange, base: mold.motherBase, extraH: patFaces[p.uid]?.desc ? patFaces[p.uid].desc.z + (mold.patThick || 0) - p.dims[p.pull.a] : 0 });
    return { side: DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s)?.label, size: e.size.map(Math.round), ml: e.silMl };
  }
  function motherKey() { return [moldPieces.length, moldInfo?.ms, mold.motherKind, mold.pmWall, mold.pmBase, mold.pmFlange, mold.motherSil, mold.motherBase, mold.motherWall, mold.motherFlange, mold.motherRibs, mold.motherRibH, mold.motherRibTol, JSON.stringify(mold.motherCopiesBy || {}), JSON.stringify(Object.entries(patFaces).map(([u, f]) => [u, f.desc])), mold.patThick, mold.patMargin, mold.patClear, mold.patUnder].join('|'); }
  // waarom het patroon op dit deel niet kan ('' = kan wel)
  function patFout(uid, mm) {
    const f = patFaces[uid];
    if (!f) return '';
    if (mm.kind === 'print') return kernFout(uid, mm);
    return f.desc ? (f.plat ? '' : plaatFout(f)) : 'hier past geen patroonplaat';
  }
  const plaatFout = (f) => (f.desc?.wand ? wandPast(f.desc.wand, mold.patThick || 0, (mold.patMargin || 0) + (mold.patClear || 0)) : '');
  function computeMasters() {
    const key = motherKey();
    if (masterCache?.key === key) return masterCache.rows;
    const rows = [];
    for (const p of G.partsList(moldPieces).filter((q) => q.type === 'mal')) {
      const r = { best: DIRS.find((q) => q.a === p.pull.a && q.s === p.pull.s) };
      if (mold.motherKind === 'print') {
        const mm = printMold(p.shape, p.plain, p.pull, { wall: mold.pmWall, base: mold.pmBase, flange: mold.pmFlange, ribs: mold.motherRibs, ribH: mold.motherRibH, ribTol: mold.motherRibTol });
        rows.push({ uid: p.uid, dir: mm.dir, mm, count: p.count });
        continue;
      }
      const mm = motherMold(p.master || p.shape, r.best, { sil: mold.motherSil, base: mold.motherBase, wall: mold.motherWall, flange: mold.motherFlange, ribs: mold.motherRibs, ribH: mold.motherRibH, ribTol: mold.motherRibTol, copies: copiesOf(p.uid), pieceVolume: p.volume, preview: true,
        pattern: patFaces[p.uid]?.desc && !plaatFout(patFaces[p.uid]) ? { desc: patFaces[p.uid].desc, patId: patFaces[p.uid].patId, margin: mold.patMargin, thick: mold.patThick, clearance: mold.patClear, undercut: mold.patUnder } : null });
      rows.push({ uid: p.uid, dir: r.best, mm, count: p.count });
    }
    masterCache = { key, rows };
    if (!blok && stappen.nu) stappen.nu.masterCache = masterCache;
    return rows;
  }
  async function openMasters() {
    if (!moldInfo) return;
    koppelVelden();
    await work('Masters en siliconen mallen berekenen…', async () => {
      const rows = computeMasters();
      const pk = mold.motherKind === 'print' ? 30 : 0;
      const colW = Math.max(...rows.map((r) => r.mm.size[0])) + 40 + pk;
      const rowD = Math.max(...rows.map((r) => r.mm.size[1])) + 50 + pk;
      const items = [];
      let hasPlates = false, lowY = 0;
      const msh = (sh) => ({ mesh: sh.mesh({ tolerance: 0.2, angularTolerance: 0.3 }), edges: sh.meshEdges({ tolerance: 0.2, angularTolerance: 0.3 }) });
      // onderdelen naast elkaar (X); per onderdeel van voor naar achter: gipsdeel, master + kader, siliconen mal
      rows.forEach((r, i) => {
        const x = i * colW, color = parts.find((q) => q.uid === r.uid)?.color || '#c8b89a';
        items.push({ uid: r.uid, role: 'label', label: `${r.uid} ×${r.count} · open ${r.dir.label}`, labelAt: [-colW * 0.45, 0, 0], labelW: colW * 0.95, pos: [x, rowD * 0.75, 0] });
        if (r.mm.kind === 'print') {
          const mm = r.mm, gap = 0, ts = Math.max(6, colW * 0.08), e = ts * 0.8;
          items.push({ uid: r.uid, role: 'gips', color, ...msh(mm.gips), pos: [x, 0, 0] });
          items.push({ uid: r.uid, role: 'printmal', color: '#7d8fa6', ...msh(mm.bottom), pos: [x, -rowD, 0] });
          const inMal = patFaces[r.uid]?.patId ?? null, rel = kernMesh(r.uid, mm, inMal);
          if (rel) items.push({ uid: r.uid, role: 'patroon', color: '#e0b04a', mesh: rel, pos: [x, -rowD, 0] });
          // de andere bodems (elk patroon + blanco) los eronder
          if (patFaces[r.uid] && patterns.length && !kernFout(r.uid, mm)) [...patterns.map((q) => q.id), null].filter((id) => id !== inMal).forEach((id, k) => {
            const pos = [x, -(2 + k) * rowD, 0], los = kernMesh(r.uid, mm, id);
            items.push({ uid: r.uid, role: 'label', label: id == null ? 'bodem blanco' : `bodem ${patById(id).name}`, labelAt: [-colW * 0.45, 0, 0], labelW: colW * 0.95, pos: [x, pos[1] + mm.size[1] / 2 + 10, 0] });
            items.push({ uid: r.uid, role: 'printmal', color: '#7d8fa6', ...msh(mm.bottom), pos });
            if (los) items.push({ uid: r.uid, role: 'patroon', color: '#e0b04a', mesh: los, pos });
            lowY = Math.min(lowY, pos[1] - 0.6 * rowD);
          });
          for (const w of mm.walls) items.push({ uid: r.uid, role: 'printmal', color: '#9aa9bd', ...msh(w.shape), pos: [x, -rowD, 0], off: [...w.n, 0] });
          const [ow, od, oh] = mm.size;
          items.push({ uid: r.uid, role: 'maat', pos: [x, -rowD, 0], dims: [
            { a: [-ow / 2, -od / 2 - gap - e, 0], b: [ow / 2, -od / 2 - gap - e, 0], text: fmt(ow), tick: [0, 1, 0], size: ts },
            { a: [ow / 2 + gap + e, -od / 2, 0], b: [ow / 2 + gap + e, od / 2, 0], text: fmt(od), tick: [1, 0, 0], size: ts },
            { a: [ow / 2 + gap + e, -od / 2 - gap, 0], b: [ow / 2 + gap + e, -od / 2 - gap, oh], text: fmt(oh), tick: [1, 0, 0], size: ts }] });
          return;
        }
        items.push({ uid: r.uid, role: 'gips', color, ...msh(r.mm.gipsUp), pos: [x, 0, 0] });
        items.push({ uid: r.uid, role: 'master', color: '#7d8fa6', ...msh(r.mm.masterOnPlate), pos: [x, -rowD, 0] });
        items.push({ uid: r.uid, role: 'kader', color: '#9a9a9a', opacity: 0.35, ...msh(r.mm.frame), pos: [x, -rowD, 0] });
        items.push({ uid: r.uid, role: 'kader', color: '#b4b4b4', opacity: 0.35, ...msh(r.mm.frameB), pos: [x, -rowD, 0] });
        items.push({ uid: r.uid, role: 'siliconen', color: '#ef9fb3', opacity: 0.9, ...msh(r.mm.silicone), pos: [x, -2 * rowD, 0] });
        // maataanduidingen ter controle
        {
          const mm = r.mm, n1 = (v) => fmt(v), ts = Math.max(6, colW * 0.08), e = ts * 0.8;
          const [gw, gd, gh] = mm.gips, [ow, od, kh] = mm.size, [iw, id] = mm.inner;
          const dimX = (w, y, z, t) => ({ a: [-w / 2, y, z], b: [w / 2, y, z], text: t, tick: [0, 1, 0], size: ts });
          const dimY = (d, x, z, t) => ({ a: [x, -d / 2, z], b: [x, d / 2, z], text: t, tick: [1, 0, 0], size: ts });
          const dimZ = (x, y, z0, z1, t) => ({ a: [x, y, z0], b: [x, y, z1], text: t, tick: [1, 0, 0], size: ts });
          items.push({ uid: r.uid, role: 'maat', pos: [x, 0, 0], dims: [dimX(gw, -gd / 2 - e, 0, n1(gw)), dimY(gd, gw / 2 + e, 0, n1(gd)), dimZ(gw / 2 + e, -gd / 2, 0, gh, n1(gh))] });
          items.push({ uid: r.uid, role: 'maat', pos: [x, -rowD, 0], dims: [dimX(ow, -od / 2 - e, 0, n1(ow)), dimY(od, ow / 2 + e, 0, n1(od)), dimX(iw, -id / 2, kh + e, n1(iw)), dimZ(ow / 2 + e, -od / 2, 0, kh, n1(kh))] });
          const sh = mm.Hm + mm.sil;
          items.push({ uid: r.uid, role: 'maat', pos: [x, -2 * rowD, 0], dims: [dimX(iw, -id / 2 - e, 0, n1(iw)), dimY(id, iw / 2 + e, 0, n1(id)), dimZ(iw / 2 + e, -id / 2, 0, sh, n1(sh)), dimZ(-iw / 2 - e, -id / 2, 0, mm.sil, 'sil ' + n1(mm.sil))] });
        }
        // patroonplaten in hun uitsparing in de (omgedraaide) siliconen mal
        const pt = r.mm.pattern;
        const pm = pt?.on ? plateMesh(pt) : null;
        if (pm) {
          const leg = (o) => (pt.wand ? verplaatsMesh(pm, (v) => { const q = pt.place(v); return [q[0] + o[0], -(q[1] + o[1]), pt.top - q[2]]; }) : translateMesh(pm, [pt.cx + o[0], -(pt.cy + o[1]), pt.top - pt.z - pt.thick]));
          for (const o of pt.at) items.push({ uid: r.uid, role: 'patroon', color: '#e0b04a', mesh: leg(o), pos: [x, -2 * rowD, 0] });
          // alle platen los eronder (elk patroon + blanco), reliëf naar boven
          const ps = allPlates(pt), [pw, pd, ph] = pt.wand ? ps.at(-1).mesh.maat : [pt.W, pt.D, pt.thick], stap = pd + (pt.wand ? 4 * Math.max(0, ...patterns.map((q) => q.depth)) : 2 * (pt.undercut || 0)) + 6;
          lowY = Math.min(lowY, -3 * rowD + rowD * 0.3 - (ps.length - 1) * stap - pd / 2);
          { const ts = Math.max(5, colW * 0.06), y0 = -3 * rowD + rowD * 0.3, e = ts * 1.2;
            items.push({ uid: r.uid, role: 'maat', pos: [x, y0, 0], dims: [
              { a: [-pw / 2, pd / 2 + e, 0], b: [pw / 2, pd / 2 + e, 0], text: fmt(pw), tick: [0, 1, 0], size: ts },
              { a: [pw / 2 + e, -pd / 2, 0], b: [pw / 2 + e, pd / 2, 0], text: fmt(pd), tick: [1, 0, 0], size: ts },
              { a: [-pw / 2 - e, pd / 2, 0], b: [-pw / 2 - e, pd / 2, ph], text: fmt(ph), tick: [1, 0, 0], size: ts }] }); }
          ps.forEach((q, k) => items.push({ uid: r.uid, role: 'patroon', color: q.name === 'blanco' ? '#cfc6b4' : '#e0b04a', mesh: q.mesh, pos: [x, -3 * rowD + rowD * 0.3 - k * stap, 0] }));
          hasPlates = true;
        }
      });
      // printdelen zonder siliconen mal (gietstop): rechts erbij, in de rij van de masters
      const prints = G.partsList(moldPieces).filter((q) => q.type === 'stop' || q.type === 'kern');
      prints.forEach((p, k) => {
        const x = (rows.length + k) * colW, bb = G.bounds(p.shape);
        const c = [0, 1].map((a) => (bb.min[a] + bb.max[a]) / 2);
        const sh = p.shape.clone().translate([-c[0], -c[1], -bb.min[2]]);
        items.push({ uid: p.uid, role: 'label', label: `${p.uid} ×${p.count} · direct printen`, labelAt: [-colW * 0.45, 0, 0], labelW: colW * 0.95, pos: [x, rowD * 0.75, 0] });
        items.push({ uid: p.uid, role: 'master', color: p.type === 'kern' ? '#d08a3c' : '#5f8f6f', ...msh(sh), pos: [x, -rowD, 0] });
      });
      viewer.setMother(items);
      viewer.setHidden(new Set(hiddenUids), new Set(hiddenRoles));
      masterRows = [...rows.map((r) => ({ uid: r.uid, side: r.dir.label, ml: r.mm.silMl ?? '', print: r.mm.kind === 'print', pat: patFout(r.uid, r.mm), ok: r.dir.ok !== false, size: r.mm.size.map(Math.round) })),
        ...prints.map((p) => ({ uid: p.uid, side: 'print', ml: '–', size: p.dims.map(Math.round) }))];
      view = 'master';
      viewer.fit({ min: [-colW / 2, hasPlates ? Math.min(-3.2 * rowD, lowY) : mold.motherKind === 'print' ? Math.min(-1.6 * rowD, lowY) : -2.5 * rowD, 0], max: [(rows.length + prints.length - 0.5) * colW, rowD, Math.max(...rows.map((r) => r.mm.size[2]))] }, 0.75);
    });
  }
  function closeMasters() {
    view = 'mal';
    viewer.showMother(false);
    if (moldOuter) viewer.fit(moldOuter);
  }
  function toggleUid(uid) { hiddenUids = hiddenUids.includes(uid) ? hiddenUids.filter((u) => u !== uid) : [...hiddenUids, uid]; }
  function toggleRole(r) { hiddenRoles = hiddenRoles.includes(r) ? hiddenRoles.filter((u) => u !== r) : [...hiddenRoles, r]; }
  $effect(() => { const h = new Set(hiddenUids), rr = new Set(hiddenRoles); untrack(() => viewer?.setHidden(h, rr)); });

  $effect(() => { viewer?.setExplode(explode); });
  $effect(() => { showZones; showMold; untrack(() => { if (viewer && variant) refreshVariant(false); }); });
  $effect(() => {
    if (!viewer) return;
    const m = view === 'master';
    viewer.showMother(m);
    if (m) { viewer.showPieces(false); viewer.showVorm(false); viewer.setPlanes([], null); viewer.setZones([], null); return; }
    viewer.showPieces(showMold);
    viewer.showVorm(showVorm);
    viewer.setVormOpacity(moldInfo && showMold ? 0.35 : 1);
  });

  let plateMsg = $state('');
  async function doPlates() {
    await work('Printplaten maken…', async () => {
      const r = await exportPlates({ pieces: moldPieces.filter((p) => !p.extra), name: fileName || 'mal', bed: mold.bed || 420 });
      plateMsg = `${r.plates} printpla${r.plates === 1 ? 'at' : 'ten'} van ${mold.bed} × ${mold.bed}` + (r.tooBig.length ? `; te groot: ${r.tooBig.join(', ')}` : '');
    });
  }
  async function doExport() {
    await work('Exporteren…', async () => {
      const { seams } = cutsAndSeams();
      await exportZip({ pieces: moldPieces, variant, name: fileName || 'mal',
        mother: mold.motherExport ? { kind: mold.motherKind, sil: mold.motherSil, base: mold.motherBase, wall: mold.motherWall, flange: mold.motherFlange, ribs: mold.motherRibs, ribH: mold.motherRibH, ribTol: mold.motherRibTol, reliefs: kernReliefs, copiesBy: $state.snapshot(mold.motherCopiesBy), plates: allPlates, rows: computeMasters() } : null,
        params: { bestand: fileName, assen: $state.snapshot(axes), voet: $state.snapshot(voet), naden: seams, mal: $state.snapshot(mold) } });
    });
  }
  async function exportVariant() {
    if (variant) download(variant.blobSTEP(), `${fileName}-variant.step`);
  }
  // ondersnijding door de vorm (zonder tand/groef: die zijn open aan de buitenkant en de siliconen pelt ervan los)
  function undercutOf(m, it) {
    const mesh = it.plain ? it.plain.mesh({ tolerance: 0.15, angularTolerance: 0.25 }) : m;
    return { ...castAnalysis(mesh).dirs.find((q) => q.a === it.pull.a && q.s === it.pull.s), mesh };
  }
  function selectPart(uid) { keuze = []; selected = selected === uid ? '' : uid; viewer.highlight(selected); viewer.markUndercuts(selected, showUndercut ? undercutOf : null); }
  // open zijde in woorden: buitenkant / holtekant / boven / onder
  function sideName(piece, dir, outer) {
    const b = G.bounds(piece.shape);
    const { a, s } = dir;
    if (a === 2) return s > 0 ? 'bovenkant open' : 'onderkant open';
    const atOuter = s > 0 ? Math.abs(b.max[a] - outer.max[a]) < 0.5 : Math.abs(b.min[a] - outer.min[a]) < 0.5;
    const atOther = s > 0 ? Math.abs(b.min[a] - outer.min[a]) < 0.5 : Math.abs(b.max[a] - outer.max[a]) < 0.5;
    return atOuter ? 'buitenkant open' : atOther ? 'holtekant open' : `naadkant ${dir.label} open`;
  }
</script>

<svelte:window onkeydown={toets} onfocusin={(e) => merkVeld(e.target)} onchange={veldKlaar} />

<div class="app">
  <aside>
    <header>
      <h1>Malmaker</h1>
      <p>Van STEP-vorm naar modulaire gipsmaldelen <span class="ver">{__APP_VERSION__}</span></p>
      {#if hasBase}<button class="ghost small" disabled={!!busy} onclick={beginOpnieuw}>Begin opnieuw</button>
      {:else if kanTerug}<button class="ghost small" disabled={!!busy} onclick={haalTerug}>Haal terug</button>{/if}
      {#if hasBase || nTerug || nVooruit}<span class="stappen"><button class="ghost small" disabled={!nTerug || !!busy} onclick={stapTerug} title="Ongedaan maken (⌘Z)" aria-label="Ongedaan maken">↶</button><button class="ghost small" disabled={!nVooruit || !!busy} onclick={stapVooruit} title="Opnieuw (⇧⌘Z)" aria-label="Opnieuw uitvoeren">↷</button></span>{/if}
    </header>

    <nav class="steps">
      <button class:on={step === 1} onclick={() => goStep(1)}><b>1</b> Vlakken</button>
      <button class:on={step === 1.5} disabled={!hasBase || !!busy} onclick={() => goStep(1.5)}><b>2</b> Patronen</button>
      <button class:on={step === 2} disabled={!hasBase || !!busy} onclick={() => goStep(2)}><b>3</b> Maldelen</button>
      <button class:on={step === 3} disabled={!moldInfo || moldStale || !!busy} onclick={() => goStep(3)}><b>4</b> Moedermallen</button>
    </nav>
    {#if step === 2}
      <div class="topact">
        <button class="primary" disabled={!!busy} onclick={generate}>{moldInfo ? 'Maldelen opnieuw genereren' : 'Maldelen genereren'}</button>
        {#if moldStale}<p class="warn">De variant is gewijzigd; genereer de maldelen opnieuw.</p>{/if}
        {#if moldInfo?.noH?.length && !moldStale}
          <div class="alarm">{#each moldInfo.noH as w}<div><b>⚠</b> {w.all ? `Laag ${w.name}: geen horizontale locks, de ${w.n} delen houden elkaar zijdelings niet vast` : `Laag ${w.name}: ${w.loose} van ${w.n} delen zonder horizontale lock`}</div>{/each}</div>
        {/if}
      </div>
    {:else if step === 3 && moldInfo}
      <div class="topact">
        <button class="primary" disabled={!!busy} onclick={openMasters}>{mold.motherKind === 'print' ? (view === 'master' ? 'Printmallen opnieuw berekenen' : 'Printmallen berekenen') : view === 'master' ? 'Masters opnieuw berekenen' : 'Masters en siliconen mallen berekenen'}</button>
      </div>
    {/if}
    {#if step === 1}
    <section>
      <h2>Vorm</h2>
      <label class="drop" ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
        <input type="file" accept=".step,.stp,.stl,.svg" disabled={!ocReady} onchange={(e) => { onFile(e.currentTarget.files[0]); e.currentTarget.value = ''; }} />
        <span>{fileName && !basis ? fileName : 'Kies of sleep een STEP-bestand of SVG-profiel (STL als noodoptie)'}</span>
      </label>
      <div class="toggle basisvormen">
        {#each BASISVORMEN as t}<button class:on={basis?.id === t.id} disabled={!ocReady || !!busy} onclick={() => kiesBasis(t.id)}>{t.label}</button>{/each}
      </div>
      {#if basis}
        <div class="card basis">
          {#if basis.id === 'profiel'}
            <div class="profielbar">
              <div class="toggle small">
                <button class:on={basis.bron === 'vrij'} disabled={!!busy} onclick={() => zetProfiel({ bron: 'vrij' })}>Vrij</button>
                <button class:on={basis.bron === 'svg'} disabled={!!busy} onclick={() => zetProfiel({ bron: 'svg' })}>SVG</button>
              </div>
              {#if basis.bron === 'svg'}
                <div class="toggle small">
                  <button class:on={basis.wijze === 'roteren'} disabled={!!busy} onclick={() => zetProfiel({ wijze: 'roteren' })}>Roteren</button>
                  <button class:on={basis.wijze === 'extruderen'} disabled={!!busy} onclick={() => zetProfiel({ wijze: 'extruderen' })}>Extruderen</button>
                </div>
              {/if}
            </div>
            <input type="file" accept=".svg,image/svg+xml" hidden bind:this={svgKiezer} onchange={(e) => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (f) onSvg(f); }} />
            {#if basis.bron === 'svg'}
              <div class="svgnaam"><span title={basis.naam}>{basis.naam}.svg</span><button class="ghost small" disabled={!!busy} onclick={() => svgKiezer.click()}>Ander bestand…</button></div>
              {#if basis.omtrekken.length > 1}
                <label class="row">Omtrek
                  <select value={basis.keus} disabled={!!busy} onchange={async (e) => { const el = e.currentTarget; await zetProfiel({ keus: Number(el.value) }); el.value = basis.keus; }}>
                    {#each basis.omtrekken as o, i}<option value={i}>{omtrekNaam(o, i)}</option>{/each}
                  </select>
                </label>
              {/if}
            {/if}
            <ProfielEditor {basis} uit={!!busy || rondModus} onpunten={(p) => wijzigBasis(zetPunten($state.snapshot(basis), p))} />
            {#if basis.bron === 'vrij'}
              <div class="profielbar"><button class="ghost small" disabled={!!busy || rondModus} onclick={() => wijzigBasis(zetPunten($state.snapshot(basis), [{ t: 0, s: 1 }, { t: 1, s: 1 }]))}>Recht maken</button></div>
            {:else}
              <div class="profielbar">
                {#if basis.wijze === 'roteren'}
                  <span>As</span>
                  <div class="toggle small">
                    {#each ['links', 'midden', 'rechts'] as as}<button class:on={basis.as === as} disabled={!!busy} onclick={() => zetProfiel({ as })}>{as}</button>{/each}
                  </div>
                {/if}
                <label class="row vast"><input type="checkbox" checked={basis.vast} onchange={(e) => { basis = { ...$state.snapshot(basis), vast: e.currentTarget.checked }; basisPer.profiel = basis; saveLast({ basis: $state.snapshot(basis) }); }} />Verhouding vast</label>
              </div>
            {/if}
          {/if}
          <div class="maten">
            {#each matenVan(basis) as [k, label] (basis.id + k)}<label>{label}<input type="number" min={k === 'a' ? 0 : MAAT_MIN} max={MAAT_MAX} step="5" value={basis.maten[k]} onchange={(e) => zetMaat(k, e.currentTarget)} /></label>{/each}
          </div>
          <div class="rondbar">
            <button class:on={rondModus} onclick={wisselRondModus}>{rondModus ? 'Klaar' : 'Randen afronden'}</button>
            {#if rondModus}<label class="row">R<input type="number" min="0.5" step="1" bind:value={rondR} /></label>{/if}
          </div>
          {#each rondGroepen as [r, keys] (r)}
            <div class="rondrij"><span>R</span><input type="number" min="0.5" step="1" value={r} onchange={(e) => zetGroep(keys, e.currentTarget, r)} /><span>{keys.length} {keys.length === 1 ? 'rand' : 'randen'}</span><button class="ghost x" title="Terug naar scherp" onclick={() => wisGroep(keys)}>✕</button></div>
          {/each}
        </div>
      {/if}
      {#if solidList.length > 1}
        <label class="row">Lichaam
          <select value={solidIdx} onchange={(e) => selectSolid(Number(e.currentTarget.value))}>
            {#each solidList as s}<option value={s.i}>{s.label}</option>{/each}
          </select>
        </label>
      {/if}
      <div class="pickbar">
        <span></span>
        <span>
          <button disabled={!hasBase} onclick={saveSettingsFile} title="Snijvlakken, naden en malinstellingen als .json bewaren">Bewaar…</button>
          <label class="btnlike" title="Een .malmaker.json of instellingen.json uit een export laden">Laad…<input type="file" accept=".json" hidden onchange={(e) => { loadSettingsFile(e.currentTarget.files[0]); e.currentTarget.value = ''; }} /></label>
        </span>
      </div>
      {#if restoredMsg}<p class="muted">{restoredMsg}</p>{/if}
      {#if variantInfo}
        <p class="muted">Variant: {variantInfo.dims.join(' × ')} mm</p>
      {/if}
    </section>
    {/if}

    {#if hasBase}
      {#if step === 1}
      <div class="card voet">
        <div class="cardhead">
          <h3>Voet</h3>
          <div class="toggle small">
            <button class:on={!voet.on} onclick={() => { voet.on = false; axes.forEach((ax) => (ax.voet = false)); changed(); }}>Geen</button>
            <button class:on={voet.on} onclick={() => { voet.on = true; changed(); }}>Ring</button>
          </div>
        </div>
        {#if voet.on}
          <div class="grid2">
            <label>Hoogte (mm)<input type="number" min="0.5" step="0.5" bind:value={voet.h} onchange={changed} /></label>
            <label title="Breedte van het vlak waarop de vorm staat">Breedte onderaan (mm)<input type="number" min="0.5" step="0.5" bind:value={voet.b} onchange={changed} /></label>
            <label title="Van de rand van het vlakke ondervlak tot de voet">Afstand tot rand (mm)<input type="number" min="0" step="0.5" bind:value={voet.rand} onchange={changed} /></label>
            <label>Hoek flank (°)<input type="number" min="0" max="60" step="5" bind:value={voet.hoek} onchange={changed} /></label>
          </div>
          {#if voetFout}<p class="warn">Voet: {voetFout}.</p>{/if}
          {#if [0, 1].some((a) => !axes[a].voet && voetKan[a]?.length)}<button class="small" onclick={() => { for (const a of [0, 1]) if (voetKan[a]?.length) axes[a].voet = true; changed(); }}>+ Naden door de voet</button>{/if}
        {/if}
      </div>
      <section>
        <h2 class="hrow">Vlakken <button class="ghost small" onclick={resetAxes} title="Alle vlakken van deze vorm wissen">opnieuw</button></h2>
        {#snippet rij(a, pos, key, zet, weg)}
          <span>vlak</span>
          <input type="number" step="0.5" value={pos} onchange={(e) => { if (!zet(getal(e.currentTarget))) e.currentTarget.value = pos; }} /><span class="mm">mm</span>
          <button class="ptbtn" class:on={pickRij === key} title="Punt op de vorm aanklikken" onpointerdown={(e) => e.stopPropagation()} onclick={() => (pickRij === key ? cancelPick() : startPick(key, a, zet))}>⌖</button>
          <button class="ghost x" title="Vlak verwijderen" onpointerdown={(e) => e.stopPropagation()} onclick={() => { if (picking) cancelPick(); weg(); }}>✕</button>
        {/snippet}
        {#snippet naadrij(a, v)}
          <div class="plane naad">{@render rij(a, v, `n${a}:${v}`, (p) => verplaatsNaad(a, v, p), () => removeNaad(a, v))}</div>
        {/snippet}
        {#snippet teller(pl, basis)}
          <span class="stepper">×
            <button aria-label="minder" disabled={!pl.count} onclick={() => { pl.count = Math.max(0, pl.count - 1); changed(); }}>−</button>
            <b>{pl.count + basis}</b>
            <button aria-label="meer" onclick={() => { pl.count += 1; changed(); }}>+</button>
          </span>
        {/snippet}
        {#if picking}<div class="pickbar"><span class="pickmsg">{pickMsg}{#if hoverSnap}<br /><b>{hoverSnap}</b>{/if}</span><button class="ghost" onclick={cancelPick}>Annuleer</button></div>{/if}

        {#each axes as ax, a}
          {@const rand = naden(ax)}
          <div class="axis" data-a={a} style="--c:{AXC[a]}">
            <div class="axhead">
              <b>{AX[a]}</b>
              <button class="small plus" onclick={() => { if (picking) cancelPick(); nieuwVlak(a); }}>+ Vlak</button>
            </div>
            {#each rand.filter((v) => v <= axisInfo[a]?.min + 0.5) as v (v)}{@render naadrij(a, v)}{/each}
            {#each ax.planes as pl, k}
              {@const volgend = ax.planes[k + 1]}
              <div class="plane" class:sel={selPlane?.key === `c${a}:${k}`} onpointerdown={() => selectPlane({ key: `c${a}:${k}`, kind: 'cut', a, k })}>
                {@render rij(a, pl.pos, `c${a}:${k}`, (p) => verplaatsVlak(a, k, p), () => removePlane(a, k))}
              </div>
              {#if ax.planes.length === 1}
                <div class="gap">
                  <label>extruderen <input type="number" min="1" step="5" value={ax.raster} onchange={(e) => zetAfstand(ax, e.currentTarget)} /> mm</label>
                  {@render teller(pl, 0)}
                </div>
                {#if pl.count && !pl.valid}<p class="warn">Vlak {pl.pos}: {pl.note}. Het geëxtrudeerde stuk sluit hier niet zonder knik aan.</p>{/if}
              {:else if volgend}
                <div class="gap">
                  <span>tussenruimte {Math.round((volgend.pos - pl.pos) * 10) / 10} mm</span>
                  {@render teller(pl, 1)}
                </div>
                {#if pl.count && gapWarn[`${a}:${pl.pos}`]}<p class="warn">De doorsnede in vlak {pl.pos} en {volgend.pos} verschilt {gapWarn[`${a}:${pl.pos}`]}%: de herhaalde ruimte sluit niet naadloos aan (trede).</p>{/if}
              {/if}
            {/each}
            {#each rand.filter((v) => !(v <= axisInfo[a]?.min + 0.5)) as v (v)}{@render naadrij(a, v)}{/each}
            {#if voet.on && ax.voet}
              <div class="voetnaad"><span>naden door de voet{voetKan[a]?.length ? `: ${voetKan[a].join(' en ')}` : ''}</span><button class="ghost x" title="Naden door de voet verwijderen" onclick={() => { ax.voet = false; changed(); }}>✕</button></div>
            {/if}
          </div>
        {/each}
        {#if varAxes.length}
          {@const g = varAxes.slice(0, 2)}
          {@const z = varAxes[2]}
          <div class="card variaties">
            <h3>Variaties</h3>
            {#if z}
              <div class="toggle small"><span class="vlab">{AX[z.a]}</span>{#each VAR_N as k}<button class:on={z.cur === k} onclick={() => setVariation(z.a, k)}>+{k} · {vdim(z, k)}</button>{/each}</div>
            {/if}
            {#if g.length === 1}
              <div class="vgrid" style="grid-template-columns: auto repeat(4, 1fr)">
                <span class="vlab">{AX[g[0].a]}</span>
                {#each VAR_N as k}<button class:on={g[0].cur === k} onclick={() => setVariation(g[0].a, k)}><b>+{k}</b>{vdim(g[0], k)}</button>{/each}
              </div>
            {:else}
              <div class="vgrid" style="grid-template-columns: auto repeat(4, 1fr)">
                <span class="vlab">{AX[g[0].a]} \ {AX[g[1].a]}</span>
                {#each VAR_N as k}<span class="vlab">+{k}</span>{/each}
                {#each VAR_N as i}
                  <span class="vlab">+{i}</span>
                  {#each VAR_N as j}
                    <button class:on={g[0].cur === i && g[1].cur === j} title={`${AX[g[0].a]} ${vdim(g[0], i)} × ${AX[g[1].a]} ${vdim(g[1], j)} mm`} onclick={() => { for (const e of repElems(g[0].a)) e.pl.count = i; setVariation(g[1].a, j); }}>{vdim(g[0], i)}×{vdim(g[1], j)}</button>
                  {/each}
                {/each}
              </div>
            {/if}
          </div>
        {/if}
        <button class="ghost" onclick={exportVariant}>Variant als STEP</button>
        <button class="next" onclick={() => goStep(1.5)}>Volgende: patronen →</button>
      </section>
      {/if}

      {#if step === 1.5}
      <section>
        <div class="card">
          <h3>Patronen</h3>
          {#each patterns as q (q.id)}
            <div class="patrow" class:on={activePat === q.id} onclick={() => (activePat = q.id)} role="presentation">
              <img class="hm" src={q.preview} alt="" />
              <input class="pname" bind:value={q.name} />
              <label class="mini">diepte<input type="number" min="0.2" step="0.1" bind:value={q.depth} /></label>
              <label class="mini"><input type="checkbox" bind:checked={q.fit} /> passend</label>
              {#if !q.fit}<label class="mini">breedte<input type="number" min="2" step="1" bind:value={q.tile} /></label>{/if}
              {#if heeftGebogen}<label class="mini" title={mold.motherKind === 'print' ? 'Printmal: altijd uitlopend' : 'Diepte loopt uit naar de naad op gebogen wanden'}>
                {#if mold.motherKind === 'print'}<input type="checkbox" checked disabled />{:else}<input type="checkbox" bind:checked={q.uitloop} />{/if} uitlopend</label>{/if}
              <button class="ghost small" onclick={(e) => { e.stopPropagation(); removePattern(q.id); }}>✕</button>
            </div>
          {/each}
          <label class="drop small">
            <input type="file" accept="image/png,image/jpeg" onchange={(e) => { addPattern(e.currentTarget.files[0]); e.currentTarget.value = ''; }} />
            <span>+ patroon (PNG, wit = hoog op de klei)</span>
          </label>
        </div>
        <div class="card">
          <h3>Vlakken met patroon</h3>
          {#if wallMsg}<p class="warn">{wallMsg}</p>{/if}
          {#each velden as v, i (v.id)}{#if v.vast}<p class="warn">Vlak {i + 1}: {v.vast}</p>{/if}{/each}
          {#if velden.length}
            <table class="walls">
              <thead><tr><th>Vlak</th><th title="Breedte × hoogte van het patroonvlak op de klei (mm)">B × H (mm)</th><th>Patroon</th><th></th></tr></thead>
              <tbody>
                {#each velden as v, i (v.id)}
                  <tr class:on={selVeld === v.id} onclick={() => (selVeld = v.id)}><td>{i + 1}</td><td><b>{patMaat(v.wand.W)} × {patMaat(v.wand.H)}</b></td>
                    <td><select value={v.patId ?? ''} onchange={(e) => { const id = Number(e.currentTarget.value) || null; velden = velden.map((q) => (q.id === v.id ? { ...q, patId: id } : q)); }}>
                      <option value="">blanco</option>
                      {#each patterns as q}<option value={q.id}>{q.name}</option>{/each}
                    </select></td>
                    <td><button class="ghost small" onclick={(e) => { e.stopPropagation(); velden = velden.filter((q) => q.id !== v.id); }}>✕</button></td></tr>
                {/each}
              </tbody>
            </table>
          {:else}<p class="muted">Klik een vlak aan op de vorm.</p>{/if}
        </div>
        <div class="card">
          <div class="cardhead"><h3>Plaat</h3>
            <div class="toggle small">
              <button class:on={mold.motherKind !== 'print'} onclick={() => (mold.motherKind = 'sil')}>Siliconen</button>
              <button class:on={mold.motherKind === 'print'} onclick={() => (mold.motherKind = 'print')}>Printmal</button>
            </div>
          </div>
          {#if mold.motherKind !== 'print'}
          <div class="grid2">
            <label>Plaatdikte<input type="number" min="1" step="0.5" bind:value={mold.patThick} /></label>
            <label>Rand<input type="number" min="0" step="0.5" bind:value={mold.patMargin} /></label>
            <label title="Plaat rondom zoveel kleiner dan de uitsparing">Speling plaat<input type="number" min="0" step="0.05" bind:value={mold.patClear} /></label>
            <label title="Uitsparing en plaat worden naar onder toe zoveel breder: de siliconen houdt de plaat vast">Achtersnede<input type="number" min="0" step="0.1" bind:value={mold.patUnder} /></label>
          </div>
          {/if}
        </div>
        <button class="next" onclick={() => goStep(2)}>Volgende: malinstellingen →</button>
      </section>
      {/if}

      {#if step === 2}
      <section>
        {#if moldInfo}
          <div class="card samen">
            <div class="cardhead">
              <h3>Samenvoegen</h3>
              <div class="toggle small">
                <button class:on={!samenModus} onclick={() => zetSamenModus(false)}>Uit</button>
                <button class:on={samenModus} disabled={moldStale} onclick={() => zetSamenModus(true)}>Aan</button>
              </div>
            </div>
            {#if samenModus}
              <div class="platerow">
                <button class="primary" disabled={keuze.length < 2 || !!busy || moldStale} onclick={voegDelenSamen}>Voeg samen ({keuze.length})</button>
                <button disabled={!keuzeSamen || !!busy || moldStale} onclick={splitsDelen}>Splits</button>
              </div>
              {#if samenMsg}<p class="warn">{samenMsg}</p>{/if}
            {/if}
          </div>
        {/if}
        <h2 class="hrow">Malinstellingen <button class="ghost small" onclick={resetMold} title="Alle malinstellingen terug naar de standaardwaarden">standaard</button></h2>
        <div class="card">
          <h3>Mal</h3>
          <div class="grid2">
            <label>Wanddikte (mm)<input type="number" bind:value={mold.wall} /></label>
            <label>Vloerdikte (mm)<input type="number" bind:value={mold.floor} /></label>
            <label title="45° afschuining op de staande buitenhoeken">Afschuining hoeken (mm)<input type="number" min="0" step="1" bind:value={mold.chamfer} /></label>
          </div>
          {#if bodemKan}
          <div class="cardhead">
            <h4>Bodem uit één deel</h4>
            <div class="toggle small">
              <button class:on={!mold.floorOne} onclick={() => (mold.floorOne = false)}>Uit</button>
              <button class:on={mold.floorOne} onclick={() => (mold.floorOne = true)}>Aan</button>
            </div>
          </div>
          {/if}
          {#if mold.chamfer > 0}<p class="warn">Een afschuining maakt de hoekstukken niet gietbaar in een open siliconen mal (siliconen lip boven de schuine kant).</p>{/if}
        </div>

        <div class="card">
          <div class="cardhead">
            <h3>Bovenkant</h3>
            <div class="toggle" role="radiogroup">
              <button class:on={!mold.closed} onclick={() => (mold.closed = false)}>Open</button>
              <button class:on={mold.closed} onclick={() => (mold.closed = true)}>Gesloten + gietgat</button>
            </div>
          </div>
          {#if !mold.closed}
            <div class="grid2">
              <label title="De opening loopt recht omhoog door; 0 = mal stopt gelijk met de vorm">Gietrand boven de vorm (mm)<input type="number" min="0" step="1" bind:value={mold.rim} /></label>
            </div>
          {:else}
            <div class="grid2">
              <label>Dekseldikte (mm)<input type="number" bind:value={mold.lid} /></label>
              <label>Stroken lopen langs<select bind:value={mold.lidAxis}><option value="auto">auto (kortste maat)</option><option value="x">X</option><option value="y">Y</option></select></label>
            </div>
            <h4>Gietgat</h4>
            <div class="toggle small">
              <button class:on={!mold.pourAt && mold.pourMode !== 'midden'} onclick={() => { mold.pourAt = null; mold.pourMode = 'strook'; }}>Midden strook</button>
              <button class:on={!mold.pourAt && mold.pourMode === 'midden'} onclick={() => { mold.pourAt = null; mold.pourMode = 'midden'; }}>Midden mal</button>
            </div>
            {#if moldInfo?.pour?.split}<p class="muted small">Verdeeld over 2 stroken (elk een half gat).</p>{/if}
            <div class="grid2">
              <label>Diameter (mm)<input type="number" bind:value={mold.pourD} /></label>
              <label title="Minimale rand gips naast het gat in de gietstrook">Min. rand (mm)<input type="number" min="2" step="1" bind:value={mold.pourRim} /></label>
            </div>
            {#if moldInfo?.pour}<p class="muted small">Max Ø{moldInfo.pour.dMax} mm</p>{/if}
            {#if moldInfo?.pour && moldInfo.pour.dTop > moldInfo.pour.dMax}<p class="warn">Gietgat Ø{moldInfo.pour.dTop} is te groot: max Ø{moldInfo.pour.dMax} mm, anders breekt het deksel in twee.</p>{/if}
            <h4>Gietstop</h4>
            <div class="grid2">
              <label title="Speling rondom tussen gietstop en gietgat">Speling (mm)<input type="number" min="0" step="0.1" bind:value={mold.pourClearance} /></label>
              <label title="Hoeveel de kraag rondom over het gat uitsteekt">Kraag (mm)<input type="number" min="3" step="1" bind:value={mold.stopCollar} /></label>
            </div>
          {/if}
        </div>

        <div class="card">
          <div class="cardhead">
            <h3>Locks</h3>
            <div class="toggle small">
              <button class:on={mold.tongue} onclick={() => (mold.tongue = true)}>Tand-en-groef</button>
              <button class:on={!mold.tongue} onclick={() => (mold.tongue = false)}>Geen</button>
            </div>
          </div>
          {#if mold.tongue}
            <div class="grid2">
              <label>Breedte tand (mm)<input type="number" step="0.5" bind:value={mold.tgWidth} /></label>
              <label>Hoogte tand (mm)<input type="number" step="0.5" bind:value={mold.tgHeight} /></label>
              <label>Hoek tandflank (°)<input type="number" min="0" max="45" step="0.5" bind:value={mold.tgDraft} /></label>
              <label title="De tand stopt op deze afstand van de vorm en komt nooit in de holte">Afstand tot holte (mm)<input type="number" min="3" step="0.5" bind:value={mold.tgDist} /></label>
              <label title="Speling tussen tand en groef">Speling (mm)<input type="number" step="0.05" bind:value={mold.clearance} /></label>
            </div>
            {#if ringMal}
              <div class="cardhead">
                <h4>Tanden per naad</h4>
                <div class="toggle small">
                  {#each [1, 2, 4] as n}<button class:on={mold.ringTeeth === n} onclick={() => (mold.ringTeeth = n)}>{n}</button>{/each}
                </div>
              </div>
              {#if mold.ringTeeth > 1}
              <div class="cardhead">
                <h4>Eén mogelijke stand</h4>
                <div class="toggle small">
                  <button class:on={!mold.ringKey} onclick={() => (mold.ringKey = false)}>Uit</button>
                  <button class:on={mold.ringKey} onclick={() => (mold.ringKey = true)}>Aan</button>
                </div>
              </div>
              {/if}
            {/if}
            <div class="cardhead">
              <h4>Vloertand (horizontaal)</h4>
              <div class="toggle small">
                <button class:on={!mold.fgFull} onclick={() => (mold.fgFull = false)}>Kort</button>
                <button class:on={mold.fgFull} onclick={() => (mold.fgFull = true)}>Volle lengte</button>
              </div>
            </div>
            <div class="grid2">
              <label>Breedte tand (mm)<input type="number" min="5" step="0.5" bind:value={mold.fgWidth} /></label>
              <label>Hoogte tand (mm)<input type="number" min="1" step="0.5" bind:value={mold.fgHeight} /></label>
              <label>Hoek tandflank (°)<input type="number" min="0" max="45" step="0.5" bind:value={mold.fgDraft} /></label>
            </div>
          {/if}
        </div>

      </section>
      {/if}

      {#if moldInfo && step >= 2}
        <section>
          {#if step === 2}
          <h2>Stuklijst</h2>
          <p class="muted">{moldInfo.total} maldelen, {moldInfo.unique} unieke ({(moldInfo.ms / 1000).toFixed(1)} s) · gips totaal <b>{(parts.filter((q) => q.type === 'mal').reduce((t, q) => t + q.volume * q.count, 0) / 1e6).toFixed(2)} l</b></p>
          <table>
            <thead><tr><th></th><th></th><th>Onderdeel</th><th>×</th><th>Maat (mm)</th><th title="Volume per stuk">cm³</th><th>M/F</th><th title="Gietbaarheid in een open siliconen moedermal">Giet</th></tr></thead>
            <tbody>
              {#each parts as p}
                <tr class:sel={selected === p.uid} onclick={() => selectPart(p.uid)}>
                  <td><button class="eye" class:off={hiddenUids.includes(p.uid)} title="Tonen / verbergen" onclick={(e) => { e.stopPropagation(); toggleUid(p.uid); }}>{hiddenUids.includes(p.uid) ? '◌' : '👁'}</button></td>
                  <td><i style="background:{p.color}"></i></td><td>{p.uid}</td><td>{p.count}</td>
                  <td>{p.dims.join('×')}</td><td>{Math.round(p.volume / 1000)}</td><td>{p.keys ? `${p.keys.m}/${p.keys.f}` : ''}</td>
                  <td>{#if p.cast}<span class="cast {p.cast.level}" title="{p.cast.text}; {p.cast.side} ({p.cast.dir}){p.cast.why ? '. ' + p.cast.why : ''}"></span>{/if}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if samenMsg && !samenModus}<p class="warn">{samenMsg}</p>{/if}
          {#if selected && parts.find((q) => q.uid === selected)?.cast}
            {@const sc = parts.find((q) => q.uid === selected).cast}
            <p class="selinfo" style="--c:{sc.level === 'ok' ? '#30a46c' : sc.level === 'licht' ? '#f5a623' : '#e5484d'}">{selected}: {sc.side} ({sc.dir}), {sc.text}.{#if sc.why}{" "}Oplossing: {sc.why}.{/if}{#if sc.level !== 'ok' && showUndercut}{" "}Rood = waar de siliconen het deel vasthoudt.{/if}</p>
          {/if}
          <label class="row small"><input type="checkbox" bind:checked={showUndercut} onchange={() => viewer.markUndercuts(selected, showUndercut ? undercutOf : null)} /> Ondersnijdingen rood tonen</label>
          {#if moldInfo.log.length}
            <details><summary>{moldInfo.log.length} naden zonder sleutel</summary>
              <ul>{#each moldInfo.log as l}<li>{l}</li>{/each}</ul>
            </details>
          {/if}
            <button class="primary" onclick={doExport}>Exporteer STL + STEP + stuklijst (zip)</button>
            <div class="platerow">
              <button onclick={doPlates}>Alle blokken op printplaat (STL)</button>
              <label>Plaat (mm)<input type="number" min="100" step="10" bind:value={mold.bed} /></label>
            </div>
            {#if plateMsg}<p class="muted">{plateMsg}</p>{/if}
            <button class="next" onclick={() => goStep(3)}>Volgende: moedermallen →</button>
          {:else if step === 3}
          <h2>Moedermallen</h2>
          <label class="row"><input type="checkbox" bind:checked={mold.motherExport} /> Moedermallen meeëxporteren</label>
          {#if mold.motherExport}
            <div class="toggle">
              <button class:on={mold.motherKind !== 'print'} onclick={() => (mold.motherKind = 'sil')}>Siliconen</button>
              <button class:on={mold.motherKind === 'print'} onclick={() => (mold.motherKind = 'print')}>Printmal</button>
            </div>
          {/if}
          {#if mold.motherExport && mold.motherKind === 'print'}
            <div class="grid2">
              <label>Wand<input type="number" min="1" step="0.5" bind:value={mold.pmWall} /></label>
              <label>Bodem<input type="number" min="1" step="0.5" bind:value={mold.pmBase} /></label>
              <label>Flens<input type="number" min="8" step="1" bind:value={mold.pmFlange} /></label>
              <label>Ribben<input type="number" min="1" max="6" step="1" bind:value={mold.motherRibs} /></label>
              <label>Rib hoogte<input type="number" min="0.4" step="0.1" bind:value={mold.motherRibH} /></label>
              <label>Speling rib<input type="number" min="0" step="0.05" bind:value={mold.motherRibTol} /></label>
            </div>
          {:else if mold.motherExport}
            <div class="grid2">
              <label title="Siliconen rondom en boven de master">Siliconen dikte<input type="number" min="3" step="1" bind:value={mold.motherSil} /></label>
              <label>Bodem<input type="number" min="1.5" step="0.5" bind:value={mold.motherBase} /></label>
              <label>Wand kader<input type="number" min="1" step="0.2" bind:value={mold.motherWall} /></label>
              <label>Flens<input type="number" min="5" step="1" bind:value={mold.motherFlange} /></label>
              <label>Ribben<input type="number" min="1" max="6" step="1" bind:value={mold.motherRibs} /></label>
              <label>Rib hoogte<input type="number" min="0.4" step="0.1" bind:value={mold.motherRibH} /></label>
              <label>Speling rib<input type="number" min="0" step="0.05" bind:value={mold.motherRibTol} /></label>
            </div>
          {/if}
          {#if veldFouten.length}<div class="alarm">{#each veldFouten as f}<div><b>⚠</b> Patroon op {f}</div>{/each}</div>{/if}
          {#if view === 'master' && masterRows.some((q) => q.pat)}
            <div class="alarm">{#each masterRows.filter((q) => q.pat) as q}<div><b>⚠</b> {q.uid}: geen patroon, {q.pat}</div>{/each}</div>
          {/if}
          {#if mold.motherKind === 'print' && view === 'master' && masterRows.some((q) => q.print && !q.ok)}
            <div class="alarm">{#each masterRows.filter((q) => q.print && !q.ok) as q}<div><b>⚠</b> {q.uid}: niet losbaar uit een printmal</div>{/each}</div>
          {/if}
          <table class="mlist" class:computed={view === 'master'}>
            <thead><tr><th></th><th>Onderdeel</th><th>×</th>{#if mold.motherKind !== 'print'}<th title="Stuks per siliconen mal">/mal</th>{/if}<th>open</th><th title="Buitenmaat kader (mm)">kader</th>{#if mold.motherKind !== 'print'}<th title="Siliconen (ml)">ml</th>{/if}</tr></thead>
            <tbody>
              {#each parts as p}
                {@const r = p.type === 'mal' ? estOf(p) : null}
                <tr>
                  <td><button class="eye" class:off={hiddenUids.includes(p.uid)} onclick={() => toggleUid(p.uid)}>{hiddenUids.includes(p.uid) ? '◌' : '👁'}</button></td>
                  <td><i style="background:{p.color}"></i> {p.uid}</td><td>{p.count}</td>
                  {#if mold.motherKind !== 'print'}<td>{#if p.type === 'mal'}<input class="num" type="number" min="1" max="12" step="1" value={copiesOf(p.uid)} onchange={(e) => setCopies(p.uid, e.currentTarget.value)} />{:else}–{/if}</td>{/if}
                  <td>{#if r?.bad}<span class="cast zwaar" title="Niet losbaar uit een printmal: ondersnijding"></span>{/if} {r ? r.side : 'print'}</td><td>{r ? r.size.slice(0, 2).join('×') : ''}</td>{#if mold.motherKind !== 'print'}<td>{r ? r.ml : ''}</td>{/if}
                  
                </tr>
              {/each}
            </tbody>
            {#if mold.motherKind !== 'print'}<tfoot><tr><td colspan="6">siliconen totaal</td><td><b>{parts.filter((q) => q.type === 'mal').reduce((t, q) => t + estOf(q).ml, 0)}</b></td></tr></tfoot>{/if}
          </table>
            <button class="primary" onclick={doExport}>Exporteer STL + STEP + stuklijst (zip)</button>
            <button class="ghost" onclick={() => goStep(2)}>← Terug naar de maldelen</button>
          {/if}
        </section>
      {/if}
    {/if}
    {#if error}<p class="err">{error}</p>{/if}
  </aside>

  <main>
    <div class="view" bind:this={viewEl}></div>
    {#if step === 2 && view !== 'master' && moldInfo?.noH?.length && !moldStale}
      <div class="alarm over">{#each moldInfo.noH as w}<div><b>⚠</b> {w.all ? `Laag ${w.name}: geen horizontale locks, de ${w.n} delen houden elkaar zijdelings niet vast` : `Laag ${w.name}: ${w.loose} van ${w.n} delen zonder horizontale lock`}</div>{/each}</div>
    {/if}
    <div class="toolbar">
      {#if view !== 'master'}
        <label><input type="checkbox" bind:checked={showVorm} /> vorm</label>
      {/if}
      {#if view === 'master'}
        {#each ROLES.filter(([r]) => (mold.motherKind === 'print' ? ['gips', 'printmal', 'patroon', 'maat'] : ROLES.map((q) => q[0]).filter((q) => q !== 'printmal')).includes(r)) as [r, name]}<label><input type="checkbox" checked={!hiddenRoles.includes(r)} onchange={() => toggleRole(r)} /> {name}</label>{/each}
        {#if mold.motherKind === 'print'}<label class="slider">uiteen <input type="range" min="0" max="80" bind:value={explode} /></label>{/if}
      {:else if moldInfo && step >= 2}
        <label><input type="checkbox" bind:checked={showMold} /> maldelen</label>
        <label class="slider">uiteen <input type="range" min="0" max="80" bind:value={explode} /></label>
      {/if}
      {#if view !== 'master'}<label><input type="checkbox" bind:checked={showDims} /> maten</label>{/if}
      <span class="sec">
        <button class:on={!isoView} onclick={() => (isoView = false)}>perspectief</button><button class:on={isoView} onclick={() => (isoView = true)}>iso</button>
      </span>
      {#if moldInfo || step < 2}
        <span class="sec">sectie
          {#each [[null, '–'], [0, 'X'], [1, 'Y'], [2, 'Z']] as [a, nm]}<button class:on={secAxis === a} onclick={() => (secAxis = a)}>{nm}</button>{/each}
          {#if secAxis !== null}
            <input type="range" min="0" max="100" step="0.5" bind:value={secT} />
            <button title="Andere helft tonen" onclick={() => (secFlip = !secFlip)}>⇄</button>
          {/if}
        </span>
      {/if}
      {#if selected}<span class="tag">{selected}</span>{/if}
    </div>
    {#if busy}<div class="busy"><div class="card"><div class="spinner"></div><b>{busy}</b>{#if busy.startsWith('Maldelen')}<span>Snijden, locks zetten en unieke delen zoeken. Dit duurt enkele seconden tot een halve minuut; de app reageert even niet.</span>{:else if busy.startsWith('Masters')}<span>Masters en siliconen mallen per uniek deel berekenen…</span>{/if}</div></div>{/if}
  </main>
</div>
