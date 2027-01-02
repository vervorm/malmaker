<script>
  // Silhouet met sleeppunten (uit Vase Studio) en handvatten per punt, in het paneel of op het volledige scherm.
  // Bij een SVG of extrusie: enkel de omtrek tonen. Op volledig scherm werk je op een kopie; de 3D-vorm volgt bij Klaar.
  import { profielBeeld, vrijeLijn, polylijn, kader, zetPunten, vastleggen, metHandvatten, verplaatsPunt, zetHandvat, zetHoek, voegPuntToe, wisPunt, past, profielMaten, zetProfielMaat } from './profiel.js';
  let { basis, onbasis, uit = false, fout = '' } = $props();
  const PAD = 14, RASTER = [1, 5, 10, 50, 100, 500];
  let svg = $state(null), breed = $state(0), hoog = $state(0);
  let vol = $state(false), mislukt = $state(false);
  let concept = $state.raw(null), terug = $state.raw([]); // kopie op volledig scherm en de stappen ervoor
  let zicht = $state.raw(null);  // { px, cx, cy } in mm, enkel op volledig scherm; null = passend
  let keus = $state(-1);         // gekozen punt
  let sleep = $state.raw(null);  // { i, kant, start, punten, x, y, bewogen } of { schuif: true, ... }

  const b = $derived(vol ? concept : $state.snapshot(basis));
  const W = $derived(vol ? Math.max(200, breed) : 300), H = $derived(vol ? Math.max(150, hoog) : 210);
  const marge = $derived(vol ? 60 : PAD);
  const vrij = $derived(b.bron === 'vrij');
  const punten = $derived(sleep?.punten || b.punten);
  const grepen = $derived(vrij ? vastleggen(punten) : []);
  const fx = $derived(b.maten.b / 2), fy = $derived(b.maten.h);
  const lijnen = $derived.by(() => {
    if (vrij) { const R = polylijn(vrijeLijn(punten)).map(([x, y]) => [x * fx, y * fy]); return [[...R, ...R.map(([x, y]) => [-x, y]).reverse()]]; }
    try { return profielBeeld(b); } catch { return []; }
  });
  const pas = $derived.by(() => {
    const P = lijnen.flat();
    if (!P.length) return { px: 1, cx: 0, cy: 0 };
    if (vrij) for (const g of grepen) for (const [s, t] of [g.in, g.uit]) P.push([s * fx, t * fy], [-s * fx, t * fy]);
    const k = kader(P.slice(1).map((p, i) => [...P[i], ...p]));
    return { px: Math.min((W - 2 * marge) / ((k.x1 - k.x0) * (vrij ? 1.15 : 1)), (H - 2 * marge) / (k.y1 - k.y0)), cx: (k.x0 + k.x1) / 2, cy: (k.y0 + k.y1) / 2 };
  });
  const z = $derived(sleep?.zicht ?? (vol ? zicht : null) ?? pas);
  const X = (x) => W / 2 + (x - z.cx) * z.px;
  const Y = (y) => H / 2 - (y - z.cy) * z.px;
  const d = $derived(lijnen.map((l) => 'M' + l.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('L') + 'Z').join(''));
  const draai = $derived(vrij || b.wijze === 'roteren');
  const raster = $derived.by(() => {
    if (!vol) return null;
    const i = Math.max(0, RASTER.findIndex((s) => s * z.px >= 10)), fijn = RASTER[i], grof = RASTER[i + 1] || 1000;
    const rij = (lo, hi) => Array.from({ length: Math.floor(hi / fijn) - Math.ceil(lo / fijn) + 1 }, (_, k) => (Math.ceil(lo / fijn) + k) * fijn);
    return { grof, x: rij(z.cx - W / 2 / z.px, z.cx + W / 2 / z.px), y: rij(z.cy - H / 2 / z.px, z.cy + H / 2 / z.px) };
  });
  const r1 = (v) => Math.round(v * 10) / 10 + 0;
  const nl = (v) => String(r1(v)).replace('.', ',');
  const gekozen = $derived(vrij && !uit ? grepen[keus] : null);
  const kanten = $derived(gekozen ? [['in', 'vorige'], ['uit', 'volgende']].filter(([k]) => (k === 'in' ? keus > 0 : keus < grepen.length - 1)) : []);
  const pool = (k) => { const x = (gekozen[k][0] - gekozen.s) * fx, y = (gekozen[k][1] - gekozen.t) * fy; return { hoek: r1((Math.atan2(y, x) * 180) / Math.PI), lengte: r1(Math.hypot(x, y)) }; };

  // ---------- wijzigen ----------
  function zet(n) {
    if (!n || !past(n)) return false;
    if (!vol) return onbasis(n) !== false;
    terug = [...terug, concept]; concept = n; mislukt = false;
    return true;
  }
  const zetP = (P) => zet(zetPunten(b, P));
  function open() { concept = $state.snapshot(basis); terug = []; zicht = null; mislukt = false; vol = true; }
  function sluit() { sleep = null; vol = false; concept = null; terug = []; zicht = null; }
  function klaar() {
    if (!terug.length || onbasis(concept)) return sluit();
    mislukt = true; // bijvoorbeeld een afronding die niet meer past: blijven staan, niets kwijt
  }
  function ongedaan() { if (!terug.length || sleep) return; concept = terug.at(-1); terug = terug.slice(0, -1); mislukt = false; if (keus >= concept.punten.length) keus = -1; }
  const toon = (dlg) => { dlg.showModal(); };
  function toets(e) {
    e.stopPropagation();
    const veld = e.target.tagName === 'INPUT';
    if (e.key === 'Escape') { e.preventDefault(); if (veld) e.target.blur(); klaar(); }
    else if (veld) return;
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); ongedaan(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); wis(keus); }
  }

  // ---------- slepen ----------
  const plek = (e) => { const r = svg.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  function plaats(e, zi = z) { const [x, y] = plek(e); return { s: ((x - W / 2) / zi.px + zi.cx) / fx, t: ((H / 2 - y) / zi.px + zi.cy) / fy }; }
  function pak(e, i, kant = null) {
    if (uit || e.button) return;
    e.stopPropagation();
    keus = i;
    sleep = { i, kant, start: b.punten, punten: b.punten, zicht: z, x: e.clientX, y: e.clientY, bewogen: false };
  }
  function grond(e) {
    if (e.button) return;
    keus = -1;
    if (vol) { svg.setPointerCapture(e.pointerId); sleep = { schuif: true, zicht: z, van: z, x: e.clientX, y: e.clientY }; }
  }
  function beweeg(e) {
    if (!sleep) return;
    const dx = e.clientX - sleep.x, dy = e.clientY - sleep.y;
    if (sleep.schuif) { const v = sleep.van; sleep = { ...sleep, zicht: { ...v, cx: v.cx - dx / v.px, cy: v.cy + dy / v.px } }; return; }
    if (!sleep.bewogen) {
      if (!e.buttons) { sleep = null; return; }
      if (Math.hypot(dx, dy) < 3) return;
      svg.setPointerCapture(e.pointerId); // pas bij echt slepen: anders krijgt niet het punt maar de tekening de dubbelklik
    }
    const v = plaats(e), p = vastleggen(sleep.start)[sleep.i], o = sleep.kant ? { s: p[sleep.kant][0], t: p[sleep.kant][1] } : p;
    if (e.shiftKey) { // recht opzij of recht omhoog; een handvat ten opzichte van zijn punt
      const ref = sleep.kant ? p : o;
      if (Math.abs((v.s - ref.s) * fx) > Math.abs((v.t - ref.t) * fy)) v.t = ref.t; else v.s = ref.s;
    }
    const P = sleep.kant ? zetHandvat(sleep.start, sleep.i, sleep.kant, [v.s, v.t], b.maten) : verplaatsPunt(sleep.start, sleep.i, v);
    sleep = { ...sleep, bewogen: true, ...(past(zetPunten(b, P)) ? { punten: P } : {}) }; // kruist de lijn zichzelf: laatste goede stand houden
  }
  function los() {
    const s = sleep; sleep = null;
    if (s?.schuif) { zicht = s.zicht; return; }
    if (!s?.bewogen || s.punten === s.start) return;
    const oud = b, n = zetPunten(oud, s.punten);
    // de onderkant is altijd hoogte 0: het beeld blijft staan als de lijn lager komt
    const zakt = s.punten[s.i].t * oud.maten.h - n.punten[s.i].t * n.maten.h;
    if (zet(n) && vol) zicht = { ...s.zicht, cy: s.zicht.cy - zakt };
  }
  function erbij(e) {
    if (!vrij || uit) return;
    const n = voegPuntToe(b, plaats(e));
    if (n && zet(n.basis)) keus = n.i;
  }
  function wis(i) { if (!uit && vrij && i > 0 && i < b.punten.length - 1 && zet(wisPunt(b, i))) keus = -1; }

  // ---------- zoom ----------
  function zoom(f, x = W / 2, y = H / 2) {
    const px = Math.min(200, Math.max(0.1, z.px * f)), mx = (x - W / 2) / z.px + z.cx, my = (H / 2 - y) / z.px + z.cy;
    zicht = { px, cx: mx - (x - W / 2) / px, cy: my - (H / 2 - y) / px };
  }
  function wiel(el) {
    const f = (e) => { if (!vol) return; e.preventDefault(); if (!sleep) zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.003)), ...plek(e)); };
    el.addEventListener('wheel', f, { passive: false });
    return { destroy: () => el.removeEventListener('wheel', f) };
  }

  // ---------- intypen; een waarde die niet kan, springt terug ----------
  function typ(e, oud, f) {
    const el = e.currentTarget, v = Number(el.value);
    if (el.value.trim() && Number.isFinite(v) && v !== oud()) f(v);
    el.value = oud();
  }
  const typPunt = (k, v) => zetP(verplaatsPunt(b.punten, keus, { s: k === 's' ? v / b.maten.b : gekozen.s, t: k === 't' ? v / fy : gekozen.t }));
  function typHandvat(k, n) {
    const a = (n.hoek * Math.PI) / 180;
    if (n.lengte >= 0) zetP(zetHandvat(b.punten, keus, k, [gekozen.s + (Math.cos(a) * n.lengte) / fx, gekozen.t + (Math.sin(a) * n.lengte) / fy], b.maten));
  }
  function typMaat(k, v) { const maten = zetProfielMaat(b, k, v); if (maten) zet({ ...b, maten }); }
</script>

{#snippet tekening()}
  <svg class="profiel" class:vol bind:this={svg} use:wiel viewBox="0 0 {W} {H}" role="img" aria-label="Profiel" onpointerdown={grond} onpointermove={beweeg} onpointerup={los} onpointercancel={() => (sleep = null)} ondblclick={erbij}>
    {#if raster}
      {#each raster.x as x (x)}<line class="raster" class:grof={x % raster.grof === 0} x1={X(x)} x2={X(x)} y1="0" y2={H} />{/each}
      {#each raster.y as y (y)}<line class="raster" class:grof={y % raster.grof === 0} x1="0" x2={W} y1={Y(y)} y2={Y(y)} />{/each}
    {/if}
    <path class="omtrek" {d} />
    {#if draai}<line class="as" x1={X(0)} x2={X(0)} y1={vol ? 0 : PAD / 2} y2={vol ? H : H - PAD / 2} />{/if}
    {#if raster}
      {#each raster.x.filter((x) => x % raster.grof === 0) as x (x)}<text class="maat" x={X(x) + 3} y={H - 5}>{Math.abs(x)}</text>{/each}
      {#each raster.y.filter((y) => y % raster.grof === 0) as y (y)}<text class="maat" x="4" y={Y(y) - 3}>{y}</text>{/each}
    {/if}
    {#if gekozen}
      {#each kanten as [k] (k)}<line class="arm" x1={X(gekozen.s * fx)} y1={Y(gekozen.t * fy)} x2={X(gekozen[k][0] * fx)} y2={Y(gekozen[k][1] * fy)} />{/each}
    {/if}
    {#if vrij}
      {#each grepen as p, i}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <circle class="greep" class:on={i === keus && !uit} cx={X(p.s * fx)} cy={Y(p.t * fy)} r={vol ? 7 : 6} onpointerdown={(e) => pak(e, i)} ondblclick={(e) => { e.stopPropagation(); wis(i); }}><title>{`Ø ${nl(p.s * b.maten.b)} mm op ${nl(p.t * fy)} mm`}</title></circle>
      {/each}
    {/if}
    {#if gekozen}
      {#each kanten as [k] (k)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <circle class="handvat" cx={X(gekozen[k][0] * fx)} cy={Y(gekozen[k][1] * fy)} r={vol ? 6 : 5} onpointerdown={(e) => pak(e, keus, k)} ondblclick={(e) => e.stopPropagation()} />
      {/each}
    {/if}
  </svg>
{/snippet}

{#snippet punt()}
  {#if gekozen}
    {#if kanten.length === 2}
      <div class="toggle small">
        <button class:on={!gekozen.hoek} onclick={() => gekozen.hoek && zetP(zetHoek(b.punten, keus, false, b.maten))}>Vloeiend</button>
        <button class:on={gekozen.hoek} onclick={() => !gekozen.hoek && zetP(zetHoek(b.punten, keus, true, b.maten))}>Hoek</button>
      </div>
    {/if}
    <label>Ø punt<input type="number" step="1" value={r1(gekozen.s * b.maten.b)} onchange={(e) => typ(e, () => r1(gekozen.s * b.maten.b), (v) => typPunt('s', v))} /></label>
    {#if kanten.length === 2 || metHandvatten(punten)}<label>Hoogte punt<input type="number" step="1" value={r1(gekozen.t * fy)} onchange={(e) => typ(e, () => r1(gekozen.t * fy), (v) => typPunt('t', v))} /></label>{/if}
    {#if vol}
      {#each kanten as [k, naam] (k)}
        <label>Handvat {naam} mm<input type="number" min="0" step="1" value={pool(k).lengte} onchange={(e) => typ(e, () => pool(k).lengte, (v) => typHandvat(k, { ...pool(k), lengte: v }))} /></label>
        <label>Hoek °<input type="number" step="5" value={pool(k).hoek} onchange={(e) => typ(e, () => pool(k).hoek, (v) => typHandvat(k, { ...pool(k), hoek: v }))} /></label>
      {/each}
    {/if}
    {#if kanten.length === 2}<button class="ghost small" onclick={() => wis(keus)}>Punt weg</button>{/if}
  {/if}
{/snippet}

{#snippet recht()}<button class="ghost small" disabled={uit} onclick={() => { if (zetP([{ t: 0, s: 1 }, { t: 1, s: 1 }])) keus = -1; }}>Recht maken</button>{/snippet}

{#if vol}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <dialog class="profielvol" aria-label="Profiel" use:toon onkeydown={toets} oncancel={(e) => { e.preventDefault(); klaar(); }} onclose={sluit}>
    <div class="volbar">
      {#each profielMaten(b) as [k, label] (k)}<label>{label}<input type="number" min={k === 'a' ? 0 : 5} max="1000" step="5" value={b.maten[k]} onchange={(e) => typ(e, () => b.maten[k], (v) => typMaat(k, v))} /></label>{/each}
      {#if vrij}{@render recht()}{/if}
      <span class="ruimte"></span>
      <div class="toggle small"><button title="Uitzoomen" onclick={() => zoom(1 / 1.3)}>−</button><button onclick={() => (zicht = null)}>Passend</button><button title="Inzoomen" onclick={() => zoom(1.3)}>+</button></div>
      <button class="ghost small" disabled={!terug.length} onclick={ongedaan}>Ongedaan maken</button>
      <button class="ghost small" onclick={sluit}>Annuleren</button>
      <button class="klaar" onclick={klaar}>Klaar</button>
    </div>
    {#if mislukt}<div class="err">{fout}</div>{/if}
    <div class="volvlak" bind:clientWidth={breed} bind:clientHeight={hoog}>{@render tekening()}</div>
    {#if vrij}<div class="volbar onder">{@render punt()}</div>{/if}
  </dialog>
{:else}
  <div class="profielvak">
    {@render tekening()}
    <button class="groot" title="Volledig scherm" aria-label="Volledig scherm" disabled={uit} onclick={open}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg></button>
  </div>
  {#if vrij}<div class="profielbar puntbar">{@render punt()}{@render recht()}</div>{/if}
{/if}
