export type Mode = 'car' | 'bus' | 'train' | 'flight' | 'ferry' | 'walk';
export type City = [name: string, lat: number, lon: number, pop: number, region: number];
export type GeoData = { regions: [admin: string, country: string][]; cities: City[]; alias?: Record<string, string>; airports: [iata: string, lat: number, lon: number][] };

const D = Math.PI / 180;
export function km(aLat: number, aLon: number, bLat: number, bLon: number) {
  const x = Math.sin(((bLat - aLat) * D) / 2) ** 2 + Math.cos(aLat * D) * Math.cos(bLat * D) * Math.sin(((bLon - aLon) * D) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)));
}

export type Named = { name: string; sub: string; lat: number; lon: number; pop: number; km: number; near: boolean };

/** Roughly how far a town of this size extends, in km. */
const reach = (pop: number) => Math.max(5, Math.min(34, 2.5 * (pop / 1e4) ** 0.4));

export class Gazetteer {
  private grid = new Map<string, City[]>();
  constructor(private d: GeoData) {
    for (const c of d.cities) {
      const k = `${Math.floor(c[1])},${Math.floor(c[2])}`;
      const g = this.grid.get(k);
      if (g) g.push(c); else this.grid.set(k, [c]);
    }
  }
  /** The place people would name: nearby, but a big city beats a closer suburb. */
  name(lat: number, lon: number, skip?: { lat: number; lon: number }, pull = 0.33, within = 80): Named | null {
    let best: City | null = null, score = Infinity, dist = 0;
    const span = Math.min(8, Math.ceil(1 / Math.max(0.15, Math.cos(lat * D))));
    for (let i = -1; i <= 1; i++) for (let j = -span; j <= span; j++) {
      const lonCell = ((Math.floor(lon) + j + 540) % 360) - 180;
      for (const c of this.grid.get(`${Math.floor(lat) + i},${lonCell}`) ?? []) {
        if (skip && km(c[1], c[2], skip.lat, skip.lon) < 1) continue;
        const k = km(lat, lon, c[1], c[2]);
        if (k > within) continue;
        const s = Math.max(k, 2.5) / Math.max(c[3], 1000) ** pull;
        if (s < score) { score = s; best = c; dist = k; }
      }
    }
    if (!best) return null;
    const [admin, country] = this.d.regions[best[4]];
    return { name: best[0], sub: admin && admin !== best[0] ? admin : country, lat: best[1], lon: best[2], pop: best[3], km: dist, near: dist > reach(best[3]) };
  }
  /** The big city this spot is part of, if any: Gurugram is Delhi and Thane is Mumbai to anyone visiting. */
  metro(lat: number, lon: number): Named | null {
    let best: City | null = null;
    for (const c of this.d.cities) {
      if (c[3] < 1e6) break; // sorted by population
      if (Math.abs(c[1] - lat) < 0.4 && km(lat, lon, c[1], c[2]) < Math.max(20, reach(c[3]))) { best = c; break; }
    }
    if (!best) return null;
    const [admin, country] = this.d.regions[best[4]];
    return { name: best[0], sub: admin && admin !== best[0] ? admin : country, lat: best[1], lon: best[2], pop: best[3], km: km(lat, lon, best[1], best[2]), near: false };
  }
  private index?: string[];
  /**
   * Places matching what someone typed, best guess first. Bigger places rank higher, but so do ones
   * near `around`: adding "Valencia" to a trip through Spain should not suggest Venezuela.
   */
  search(q: string, max = 12, around: { lat: number; lon: number }[] = []): { name: string; sub: string; lat: number; lon: number; where: string }[] {
    const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
    const { cities, alias = {} } = this.d;
    this.index ??= cities.map((c, i) => `|${fold(c[0])}${alias[i] ? `|${alias[i]}` : ''}`);
    const [want, ...hint] = fold(q).split(',').map((s) => s.trim()).filter(Boolean);
    if (!want || want.length < 2) return [];
    const found: { i: number; s: number }[] = [];
    const rank = (i: number, bonus: number) => {
      const c = cities[i], d = around.length ? Math.min(...around.map((a) => km(a.lat, a.lon, c[1], c[2]))) : 0;
      return Math.log10(c[3] + 1000) - 1.2 * Math.log10(1 + d / 100) + bonus;
    };
    this.index.forEach((n, i) => {
      if (n.startsWith(`|${want}|`) || n === `|${want}`) found.push({ i, s: rank(i, 1.2) });
      else if (n.startsWith(`|${want}`)) found.push({ i, s: rank(i, 0) });
      else if (n.includes(`|${want}`)) found.push({ i, s: rank(i, n.includes(`|${want}|`) || n.endsWith(`|${want}`) ? 0.9 : -0.8) });
      else if (n.includes(` ${want}`)) found.push({ i, s: rank(i, -1.2) });
    });
    // nothing obvious: allow a letter or two of difference
    if (found.length < 3 && want.length > 4) this.index.forEach((n, i) => { const own = n.slice(1).split('|')[0]; if (Math.abs(own.length - want.length) < 3 && !found.some((f) => f.i === i) && typos(own, want) <= (want.length > 7 ? 2 : 1)) found.push({ i, s: rank(i, -1.5) }); });
    return found.sort((a, b) => b.s - a.s).map(({ i }) => {
      const c = cities[i], [admin, country] = this.d.regions[c[4]];
      return { name: c[0], sub: admin && admin !== c[0] ? admin : country, lat: c[1], lon: c[2], where: [admin, country].filter(Boolean).join(', ') };
    }).filter((p) => hint.every((h) => fold(p.where).includes(h))).slice(0, max);
  }
  airport(lat: number, lon: number, within = 8) {
    return this.d.airports.some((a) => Math.abs(a[1] - lat) < 0.2 && km(lat, lon, a[1], a[2]) < within);
  }
}

/** Edit distance, giving up past 2. */
function typos(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > 2) return 3;
    row = next;
  }
  return row[b.length];
}
