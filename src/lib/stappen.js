// Ongedaan maken: standen vóór en na de huidige. Elke overgang onthoudt de tab waar de wijziging gebeurde.
export const MAX_STAPPEN = 50, MAX_MALLEN = 10; // maldelen nemen veel geheugen: enkel de dichtste standen houden ze bij

export class Stappen {
  nu = null; terug = []; vooruit = []; // [{ stand, tab }], laatste = dichtst bij nu
  begin(stand) { this.nu = stand; this.terug = []; this.vooruit = []; }
  // true als het een nieuwe stap is
  leg(stand, tab) {
    const nieuw = stand.vinger !== this.nu.vinger;
    if (nieuw) {
      this.terug.push({ stand: this.nu, tab });
      if (this.terug.length > MAX_STAPPEN) this.terug.shift();
      this.vooruit = [];
    } else if (this.nu.store) stand.store = this.nu.store;
    this.nu = stand;
    if (nieuw) this.#ruim();
    return nieuw;
  }
  // kant: 'terug' of 'vooruit'; geeft de stand om te tonen en de tab van de wijziging, of null
  ga(kant) {
    const r = this[kant].pop();
    if (!r) return null;
    this[kant === 'terug' ? 'vooruit' : 'terug'].push({ stand: this.nu, tab: r.tab });
    this.nu = r.stand;
    this.#ruim();
    return r;
  }
  #ruim() {
    const mallen = new Set([this.nu.mal]);
    for (let i = 1; i <= Math.max(this.terug.length, this.vooruit.length); i++) for (const l of [this.terug, this.vooruit]) {
      const s = l.at(-i)?.stand;
      if (!s?.mal || mallen.has(s.mal)) continue;
      if (mallen.size < MAX_MALLEN) mallen.add(s.mal); else { s.mal = null; s.masterCache = null; }
    }
  }
}
