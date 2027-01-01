<script>
  // Silhouet met sleeppunten, overgenomen uit Vase Studio. Bij een SVG of extrusie: enkel de omtrek tonen.
  import { profielBeeld, vrijeLijn, polylijn, breedteOp, kader } from './profiel.js';
  let { basis, onpunten, uit = false } = $props();
  const W = 300, H = 210, PAD = 14, MIN_GAT = 0.02;
  let svg = $state(null);
  let sleep = $state.raw(null); // { i, punten, px }: schaal blijft vast tijdens het slepen
  const vrij = $derived(basis.bron === 'vrij');
  const punten = $derived(sleep?.punten || basis.punten);
  const lijnen = $derived.by(() => {
    if (vrij) { const R = polylijn(vrijeLijn(punten)).map(([x, y]) => [(x * basis.maten.b) / 2, y * basis.maten.h]); return [[...R, ...R.map(([x, y]) => [-x, y]).reverse()]]; }
    try { return profielBeeld($state.snapshot(basis)); } catch { return []; }
  });
  const k = $derived(lijnen.length ? kader(lijnen.flatMap((l) => l.slice(1).map((p, i) => [...l[i], ...p]))) : { x0: -1, x1: 1, y0: 0, y1: 1 });
  const px = $derived(sleep?.px ?? Math.min((W - 2 * PAD) / ((k.x1 - k.x0) * (vrij ? 1.15 : 1)), (H - 2 * PAD) / (k.y1 - k.y0)));
  const X = (x) => W / 2 + (vrij ? x : x - (k.x0 + k.x1) / 2) * px;
  const Y = (y) => H / 2 - (y - (k.y0 + k.y1) / 2) * px;
  const d = $derived(lijnen.map((l) => 'M' + l.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('L') + 'Z').join(''));
  const draai = $derived(vrij || basis.wijze === 'roteren');
  const nl = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

  function plaats(e) {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    return { s: Math.min(3, Math.max(0.05, ((x - W / 2) / px) * 2 / basis.maten.b)), t: Math.min(1, Math.max(0, ((H / 2 - y) / px + (k.y0 + k.y1) / 2) / basis.maten.h)) };
  }
  function pak(e, i) {
    if (uit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    sleep = { i, punten: $state.snapshot(basis.punten), px, x: e.clientX, y: e.clientY, bewogen: false };
  }
  function beweeg(e) {
    if (!sleep || (!sleep.bewogen && Math.hypot(e.clientX - sleep.x, e.clientY - sleep.y) < 3)) return;
    const v = plaats(e), P = sleep.punten.map((p) => ({ ...p })), i = sleep.i;
    P[i].s = v.s;
    if (i && i < P.length - 1) P[i].t = Math.min(P[i + 1].t - MIN_GAT, Math.max(P[i - 1].t + MIN_GAT, v.t));
    sleep = { ...sleep, punten: P, bewogen: true };
  }
  function los() { const s = sleep; sleep = null; if (s?.bewogen) onpunten(s.punten); }
  function erbij(e) {
    const { t } = plaats(e), P = $state.snapshot(basis.punten);
    if (!vrij || uit || P.some((p) => Math.abs(p.t - t) < MIN_GAT)) return;
    onpunten([...P, { t, s: breedteOp(P, t) }].sort((p, q) => p.t - q.t));
  }
  function weg(e, i) { e.stopPropagation(); if (!uit && i && i < basis.punten.length - 1) onpunten($state.snapshot(basis.punten).filter((_, j) => j !== i)); }
</script>

<svg class="profiel" bind:this={svg} viewBox="0 0 {W} {H}" role="img" aria-label="Profiel" onpointermove={beweeg} onpointerup={los} onpointercancel={() => (sleep = null)} ondblclick={erbij}>
  <path class="omtrek" {d} />
  {#if draai}<line class="as" x1={X(0)} x2={X(0)} y1={PAD / 2} y2={H - PAD / 2} />{/if}
  {#if vrij}
    {#each punten as p, i}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle class="greep" cx={X((p.s * basis.maten.b) / 2)} cy={Y(p.t * basis.maten.h)} r="6" onpointerdown={(e) => pak(e, i)} ondblclick={(e) => weg(e, i)}><title>{`Ø ${nl(p.s * basis.maten.b)} mm op ${nl(p.t * basis.maten.h)} mm`}</title></circle>
    {/each}
  {/if}
</svg>
