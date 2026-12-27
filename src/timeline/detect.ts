// Turns position fixes into trips: runs of time away from home, the stops inside them, and how
// each leg was travelled. Exports are full of holes, so every guess is recorded as a flag that
// the review screen shows to the user.
import { Gazetteer, km, Mode } from './geo';
import type { Fix, Move, Timeline } from './parse';

const HOUR = 36e5;
export type Flag = 'start-assumed' | 'flight-inferred' | 'date-unsure' | 'mode-unsure' | 'future' | 'ends-away';
export type Place = { id: string; name: string; sub: string; lat: number; lon: number };
// t0 and t1 are the days shown, as wall-clock times
export type Leg = { id: string; from: string; to: string; mode: Mode; km: number; date: string; t0: number; t1: number; path: [lon: number, lat: number][] | null; flags: Flag[]; guess?: boolean }; // guess: Google gave no usable transport label
// start and end are local wall-clock times held as if they were UTC
export type Trip = { id: string; start: number; end: number; dates: string; legs: Leg[]; flags: Flag[]; score: number; nights: boolean };
export type Detection = { home: Place; homes: Place[]; homeMonths: { month: number; id: string }[]; places: Record<string, Place>; trips: Trip[]; first: number; last: number }; // first, last: wall clock too
export type Options = { awayKm: number; home?: { lat: number; lon: number }; now?: number };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const local = (f: { t: number; off: number }) => { const d = new Date(f.t + f.off * 6e4); return { d: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear() }; };
export function dateRange(a: { t: number; off: number }, b: { t: number; off: number }) {
  const x = local(a), y = local(b), end = `${y.d} ${MON[y.m]} ${y.y}`;
  if (x.y !== y.y) return `${x.d} ${MON[x.m]} ${x.y} – ${end}`;
  if (x.m !== y.m) return `${x.d} ${MON[x.m]} – ${end}`;
  return x.d === y.d ? end : `${x.d}–${end}`;
}
const speed = (a: Fix, b: Fix) => km(a.lat, a.lon, b.lat, b.lon) / Math.max((b.t - a.t) / HOUR, 1 / 60);

/** Drops visit edges that contradict logged points, then lone fixes that jump away and straight back. */
function clean(all: Fix[]) {
  // logged points are trusted most, then the ends of visits, then the ends of activities
  const logged = all.filter((q) => !q.edge), left = all.filter((q) => !q.edge || q.edge === 'leave'), solid = all.filter((q) => q.edge !== 'move');
  const seek = { p: 0, s: 0, l: 0 };
  const f = all.flatMap((e) => {
    if (!e.edge) return [e];
    const pts = e.edge === 'move' ? solid : e.edge === 'arrive' ? left : logged, key = e.edge === 'move' ? 's' : e.edge === 'arrive' ? 'l' : 'p';
    let p = seek[key];
    while (p < pts.length && pts[p].t < e.t) p++;
    seek[key] = p;
    let b0 = p - 1, b1 = p;
    while (b0 >= 0 && pts[b0].edge) b0--;
    while (b1 < pts.length && pts[b1].edge) b1++;
    const near = e.edge === 'arrive' ? [pts[b0], pts[b1], pts[p - 1], pts[p]] : [pts[p - 1], pts[p]]; // logged points outrank the rest
    const clash = near.find((q) => {
      if (!q || Math.abs(q.t - e.t) > 15 * 6e4) return false;
      const d = km(q.lat, q.lon, e.lat, e.lon);
      return d > 10 && d / Math.max(Math.abs(q.t - e.t) / HOUR, 1 / 60) > 250;
    });
    if (!clash) return [e];
    // an arrival stamped too early is still an arrival: move it to when they could have got there,
    // unless the phone logged them somewhere else in the meantime
    const far = km(clash.lat, clash.lon, e.lat, e.lon), t = clash.t + (far > 300 ? far / 700 + 1.5 : far / 45) * HOUR, after = pts.slice(p, p + 400).find((q) => !q.edge && q.t > clash.t + 6e5);
    return e.edge === 'arrive' && (!after || (after.t > t && km(e.lat, e.lon, after.lat, after.lon) < 250 * ((after.t - t) / HOUR + 0.1))) ? [{ ...e, t }] : [];
  }).sort((a, b) => a.t - b.t);
  const out: Fix[] = [];
  for (let i = 0; i < f.length; i++) {
    const a = out[out.length - 1], b = f[i];
    if (a) {
      // look just past any other fixes in the same instant
      let j = i + 1;
      while (j < f.length && km(f[j].lat, f[j].lon, b.lat, b.lon) < 5 && f[j].t - b.t < 6e4) j++;
      const c = f[j];
      const d = km(a.lat, a.lon, b.lat, b.lon);
      if (c && d > 15 && speed(a, b) > 400 && speed(b, c) > 400 && km(a.lat, a.lon, c.lat, c.lon) < d / 3) continue;
    }
    out.push(b);
  }
  return out;
}

/**
 * Keeps one believable traveller. An account can have a second device left at home, and Google
 * sometimes logs a spot thousands of km away for an hour. Both show up as jumps no plane could
 * make. Cut the fixes into short pieces, then keep the chain of pieces that is physically
 * possible and has the most movement in it, so only the hours that clash are lost.
 */
function onePerson(all: Fix[]): Fix[] {
  const can = (a: Fix, b: Fix) => { const d = km(a.lat, a.lon, b.lat, b.lon); return d < 80 || d < 1000 * ((b.t - a.t) / HOUR + 0.1); };
  if (all.every((x, i) => !i || can(all[i - 1], x))) return all;
  const cell = (x: Fix, n: number) => `${Math.round(x.lat * n)},${Math.round(x.lon * n)}`;
  // a spot reached by an impossible jump, in a part of the world with no other movement, is a glitch
  const region = new Map<string, Set<string>>(), visits = new Map<string, number>();
  for (const x of all) { const r = cell(x, 1); if (!region.has(r)) region.set(r, new Set()); region.get(r)!.add(cell(x, 100)); visits.set(r, (visits.get(r) ?? 0) + 1); }
  const f = all.filter((x, i) => {
    if (region.get(cell(x, 1))!.size > 2) return true;
    let a = i, b = i;
    while (a > 0 && km(all[a - 1].lat, all[a - 1].lon, x.lat, x.lon) < 80) a--;
    while (b < all.length - 1 && km(all[b + 1].lat, all[b + 1].lon, x.lat, x.lon) < 80) b++;
    return !((a > 0 && !can(all[a - 1], all[a])) || (b < all.length - 1 && !can(all[b], all[b + 1])));
  });
  const main = [...visits].sort((a, b) => b[1] - a[1])[0][0]; // where a forgotten device would be
  const pieces: Fix[][] = [];
  for (const x of f) { const p = pieces[pieces.length - 1]; if (p && can(p[p.length - 1], x) && x.t - p[p.length - 1].t < 2 * HOUR && x.t - p[0].t < 6 * HOUR) p.push(x); else pieces.push([x]); }
  const worth = pieces.map((p) => (1 + new Set(p.map((x) => cell(x, 100))).size) * (cell(p[0], 1) === main ? 0.7 : 1));
  const best = [...worth], from = worth.map(() => -1);
  for (let i = 1; i < pieces.length; i++) for (let j = i - 1; j >= Math.max(0, i - 150); j--) {
    const p = pieces[j];
    if (best[j] + worth[i] > best[i] && can(p[p.length - 1], pieces[i][0])) { best[i] = best[j] + worth[i]; from[i] = j; }
  }
  const out: Fix[][] = [];
  for (let i = best.reduce((m, x, k) => (x > best[m] ? k : m), 0); i >= 0; i = from[i]) out.push(pieces[i]);
  return out.reverse().flat();
}

const monthOf = (wall: number) => { const d = new Date(wall); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
/** Home for each month. A new place becomes home only after leading for three months running. */
function homeByMonth(f: Fix[]) {
  const spots: { lat: number; lon: number }[] = [], hours = new Map<number, Map<number, number>>();
  let last = 0;
  for (let i = 0; i + 1 < f.length; i++) {
    const a = f[i], b = f[i + 1];
    if (km(a.lat, a.lon, b.lat, b.lon) > 3) continue;
    if (!spots[last] || km(spots[last].lat, spots[last].lon, a.lat, a.lon) > 12) last = spots.findIndex((q) => km(q.lat, q.lon, a.lat, a.lon) < 12);
    if (last < 0) last = spots.push({ lat: a.lat, lon: a.lon }) - 1;
    // a recorded stay counts in full, month by month; a silence between two points only up to ten days
    const stay = a.edge === 'arrive' && b.edge === 'leave', stop = stay ? b.t : Math.min(b.t, a.t + 240 * HOUR);
    for (let t = a.t; t < stop; ) {
      const d = new Date(t + a.off * 6e4), next = Math.min(stop, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1) - a.off * 6e4), m = monthOf(t + a.off * 6e4);
      if (!hours.has(m)) hours.set(m, new Map());
      hours.get(m)!.set(last, (hours.get(m)!.get(last) ?? 0) + (next - t) / HOUR);
      t = next;
    }
  }
  const m0 = monthOf(f[0].t + f[0].off * 6e4), m1 = monthOf(f[f.length - 1].t + f[f.length - 1].off * 6e4);
  const lead: number[] = [];
  for (let m = m0; m <= m1; m++) {
    const sum = new Map<number, number>();
    for (const k of [m - 1, m, m + 1]) for (const [s, h] of hours.get(k) ?? []) sum.set(s, (sum.get(s) ?? 0) + h * (k === m ? 1 : 0.6));
    lead.push([...sum].sort((a, b) => b[1] - a[1])[0]?.[0] ?? lead[lead.length - 1] ?? -1);
  }
  const runs: [spot: number, n: number][] = [];
  for (const s of lead) { const r = runs[runs.length - 1]; if (r && r[0] === s) r[1]++; else runs.push([s, 1]); }
  const top = [...runs].sort((a, b) => b[1] - a[1])[0][0];
  let cur = runs.find(([s, n]) => s >= 0 && n >= 3)?.[0] ?? top;
  return { m0, months: runs.flatMap(([s, n]) => { if (s >= 0 && n >= 3) cur = s; return Array.from({ length: n }, () => spots[cur] ?? f[0]); }) };
}

/** Where the most time was spent, as up to four candidate towns. */
function findHomes(f: Fix[], g: Gazetteer) {
  const spots: { lat: number; lon: number; h: number }[] = [];
  for (let i = 0; i + 1 < f.length; i++) {
    const a = f[i], b = f[i + 1];
    if (km(a.lat, a.lon, b.lat, b.lon) > 3) continue;
    const h = Math.min((b.t - a.t) / HOUR, 24 * 10);
    const s = spots.find((q) => km(q.lat, q.lon, a.lat, a.lon) < 12);
    if (s) s.h += h; else spots.push({ lat: a.lat, lon: a.lon, h });
  }
  spots.sort((a, b) => b.h - a.h);
  return spots.slice(0, 4).map((s) => ({ ...s, named: g.name(s.lat, s.lon) }));
}

/** Whether a stretch of time includes the small hours, local time. */
const nightIn = (t0: number, t1: number, off: number) => { const w = t0 + off * 6e4, three = Math.floor(w / 864e5) * 864e5 + 3 * HOUR; return (three >= w ? three : three + 864e5) <= t1 + off * 6e4; };

// end: a flight, train, bus or ferry began or finished here
type Node = { end?: boolean; pop: number; f0: Fix; f1: Fix; lat: number; lon: number; dwell: number; must: boolean; place?: string };

const mostCommon = (v: string[]) => { const n = new Map<string, number>(); for (const x of v) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0][0]; };

export function detect(tl: Timeline, g: Gazetteer, opt: Options): Detection {
  const fixes = onePerson(clean(tl.fixes));
  const at = (t: number) => { let a = 0, b = fixes.length; while (a < b) { const m = (a + b) >> 1; if (fixes[m].t < t) a = m + 1; else b = m; } return a; };
  const between = (a: number, b: number) => fixes.slice(at(a), at(b + 1)); // both ends included
  const now = opt.now ?? Date.now();
  const places: Record<string, Place> = {};
  const pops: Record<string, number> = {};
  const slug = (p: Omit<Place, 'id'>) => `${p.name}|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}`;
  const put = (p: Omit<Place, 'id'>): Place => (places[slug(p)] ??= { ...p, id: slug(p) });
  // Everything downstream uses these town-centre points, never the recorded ones.
  const placeFor = (lat: number, lon: number, notHome?: Place): Place => {
    // an airport belongs to the big city it serves, not the suburb beside it
    const pull = g.airport(lat, lon, 4) ? 0.6 : undefined;
    // visitors say Delhi, not Gurugram; people who live there know the difference
    const big = g.metro(lat, lon), lived = months.find((h) => km(h.lat, h.lon, lat, lon) < 12);
    if (lived && !opt.home) return asTown(lived);
    if (big && !(notHome && g.metro(notHome.lat, notHome.lon)?.name === big.name)) { const r = put({ name: big.name, sub: big.sub, lat: big.lat, lon: big.lon }); pops[r.id] = big.pop; return r; }
    let n = g.name(lat, lon, undefined, pull);
    if (n && notHome && km(n.lat, n.lon, notHome.lat, notHome.lon) < 2) n = g.name(lat, lon, notHome, pull) ?? n;
    if (n && pull && n.km < 45) n.near = false;
    if (n?.near) { const known = g.name(lat, lon, notHome, 0.5, 20) ?? n; n = { ...known, near: true }; }
    if (!n) return put({ name: `${Math.abs(lat).toFixed(0)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(0)}°${lon < 0 ? 'W' : 'E'}`, sub: '', lat: +lat.toFixed(1), lon: +lon.toFixed(1) });
    const r = n.near ? put({ name: `Near ${n.name}`, sub: n.sub, lat: Math.round(lat * 20) / 20, lon: Math.round(lon * 20) / 20 }) : put({ name: n.name, sub: n.sub, lat: n.lat, lon: n.lon });
    pops[r.id] = n.near ? 0 : n.pop;
    return r;
  };

  const found = findHomes(fixes, g);
  const asTown = (p: { lat: number; lon: number }): Place => { const n = g.name(p.lat, p.lon); return n ? put({ name: n.name, sub: n.sub, lat: n.lat, lon: n.lon }) : placeFor(p.lat, p.lon); };
  // people move, so home depends on the month unless the user has said where it is
  const { m0, months } = homeByMonth(fixes);
  const towns = new Map<object, Place>();
  const homeAt = (f: Fix) => {
    const raw = opt.home ?? months[Math.max(0, Math.min(months.length - 1, monthOf(f.t + f.off * 6e4) - m0))];
    if (!towns.has(raw)) towns.set(raw, asTown(raw));
    return { raw, town: towns.get(raw)! };
  };
  const homeMonths = months.map((_, i) => ({ month: m0 + i, id: homeAt({ ...fixes[0], t: Date.UTC(Math.floor((m0 + i) / 12), (m0 + i) % 12, 15), off: 0 }).town.id }));
  const home = places[mostCommon(homeMonths.map((m) => m.id))];
  const homes = [...new Map([home, ...homeMonths.map((m) => places[m.id]).reverse(), ...found.map(asTown)].map((p) => [p.id, p])).values()].slice(0, 6);
  const fromHome = (f: Fix) => { const h = homeAt(f); return Math.min(km(f.lat, f.lon, h.raw.lat, h.raw.lon), km(f.lat, f.lon, h.town.lat, h.town.lon)); };

  // hops between fixes that must have been flown, or that Google labelled as public transport
  const hops: { a: Fix; b: Fix; mode: Mode; km: number; inferred: boolean }[] = [];
  for (const m of tl.moves) if (m.mode !== 'car' && m.mode !== 'walk' && km(m.a.lat, m.a.lon, m.b.lat, m.b.lon) > 30) hops.push({ a: m.a, b: m.b, mode: m.mode, km: m.km, inferred: false });
  // phones left on in the air log points at airliner speed: join them into one flight
  const airborne = new Set<Fix>();
  for (let i = 0; i + 1 < fixes.length; i++) {
    let j = i, slow = 0, last = i;
    while (j + 1 < fixes.length && slow < 3 && fixes[j + 1].t - fixes[j].t < 3 * HOUR) {
      const v = km(fixes[j].lat, fixes[j].lon, fixes[j + 1].lat, fixes[j + 1].lon) / Math.max((fixes[j + 1].t - fixes[j].t) / HOUR, 1 / 120);
      j++;
      if (v > 260 && km(fixes[j - 1].lat, fixes[j - 1].lon, fixes[j].lat, fixes[j].lon) > 8) { slow = 0; last = j; } else if (last === i) break; else slow++;
    }
    const a = fixes[i], b = fixes[last];
    if (last > i + 1 && km(a.lat, a.lon, b.lat, b.lon) > 200 && speed(a, b) > 180 && !hops.some((q) => q.a.t <= b.t && q.b.t >= a.t)) {
      hops.push({ a, b, mode: 'flight', km: 0, inferred: true });
      for (let k = i + 1; k < last; k++) airborne.add(fixes[k]);
      i = last - 1;
    }
  }
  for (let i = 0; i + 1 < fixes.length; i++) {
    const a = fixes[i], b = fixes[i + 1], d = km(a.lat, a.lon, b.lat, b.lon), h = (b.t - a.t) / HOUR;
    if (d < 200 || hops.some((q) => q.a.t < b.t - 6e4 && q.b.t > a.t + 6e4)) continue; // touching is fine: that is a connection
    const fast = d > 300 && h < 30 && d / Math.max(h, 0.5) > 170;
    if (fast || (h < 24 && g.airport(a.lat, a.lon, 4) && g.airport(b.lat, b.lon, 4) && (d / h > 60 || g.airport(a.lat, a.lon, 1) || g.airport(b.lat, b.lon, 1)))) hops.push({ a, b, mode: 'flight', km: 0, inferred: true });
  }

  const trips: Trip[] = [];
  for (let i = 0; i < fixes.length; ) {
    if (fromHome(fixes[i]) <= opt.awayKm) { if (i) moved(fixes[i - 1], fixes[i]); i++; continue; }
    let j = i;
    // starts beyond the limit, but ends only well inside it, so wandering along the edge is one trip
    while (j + 1 < fixes.length && fromHome(fixes[j + 1]) > opt.awayKm / 2) j++;
    const t = buildTrip(i, j);
    if (t) trips.push(t);
    i = j + 1;
  }

  /** Moved house with nothing recorded in between: the journey is one leg from the old home to the new. */
  function moved(a: Fix, b: Fix) {
    const p = homeAt(a).town, q = homeAt(b).town;
    if (p === q || km(a.lat, a.lon, b.lat, b.lon) <= opt.awayKm || fromHome(a) > opt.awayKm) return;
    const node = (f: Fix, t: Place): Node => ({ pop: 0, f0: f, f1: f, lat: t.lat, lon: t.lon, dwell: 0, must: true, place: t.id });
    const l = leg(node(a, p), node(b, q), false);
    if (l) trips.push({ id: `t${b.t}`, start: l.t0, end: l.t1, dates: l.date, legs: [l], flags: l.flags, score: km(p.lat, p.lon, q.lat, q.lon), nights: true });
  }

  function buildTrip(i: number, j: number): Trip | null {
    const before = fixes[i - 1], after = fixes[j + 1], away = fixes.slice(i, j + 1).filter((f) => !airborne.has(f));
    if (!away.length) return null;
    const home = homeAt(before ?? away[0]).town, back = after ? homeAt(after).town : home; // these differ when someone moves house
    const reach = (n: Node) => Math.min(km(n.lat, n.lon, home.lat, home.lon), km(n.lat, n.lon, back.lat, back.lon));
    // 1. runs of fixes that stay within 12 km of where the run began
    const runs: Node[] = [];
    away.forEach((f, k) => {
      const r = runs[runs.length - 1], next = away[k + 1] ?? after;
      const prev = away[k - 1] ?? before;
      // appearing somewhere out of nowhere, or going quiet there, means time was spent there
      const quiet = next ? Math.max(0, next.t - f.t - (km(f.lat, f.lon, next.lat, next.lon) / 38) * HOUR) : 0; // minus the drive itself
      const popped = !!prev && km(prev.lat, prev.lon, f.lat, f.lon) > 15 && (speed(prev, f) > 400
        // first sign of life after a long silence, and not already on the move
        || (f.t - prev.t > 6 * HOUR && quiet > HOUR / 3));
      const end = hops.some((h) => Math.abs(h.a.t - f.t) < 1000 && km(h.a.lat, h.a.lon, f.lat, f.lon) < 2 || Math.abs(h.b.t - f.t) < 1000 && km(h.b.lat, h.b.lon, f.lat, f.lon) < 2)
        // last seen at an airport with a long way to go
        || (!!next && g.airport(f.lat, f.lon, 1.5) && km(f.lat, f.lon, next.lat, next.lon) > 300);
      const must = popped || end;
      if (r && km(r.lat, r.lon, f.lat, f.lon) < 12) { r.f1 = f; r.dwell = f.t - r.f0.t + quiet; r.must ||= must; r.end ||= end; }
      else runs.push({ pop: 0, f0: f, f1: f, lat: f.lat, lon: f.lon, dwell: quiet, must, end });
    });
    // 2. real stops: two hours or more, or an end of a flight, train, bus or ferry
    let nodes = runs.filter((r) => r.must || r.dwell >= 2 * HOUR);
    if (!nodes.length) nodes = [runs.reduce((a, b) => (reach(b) > reach(a) ? b : a))];
    for (const n of nodes) { n.place = placeFor(n.lat, n.lon, home).id; n.pop = pops[n.place] ?? 0; }
    const reachKm = Math.max(12, Math.min(25, Math.max(...nodes.map(reach)) * 0.06));
    const plain = (id?: string) => places[id!]?.name.replace(/^Near /, '');
    // how much a stop deserves to name its cluster: time spent, and how well known the town is
    const worth = (n: Node) => Math.sqrt(1 + n.dwell / HOUR) * Math.max(n.pop, 2000) ** 0.3;
    // a train or bus that Google lost halfway isn't a stop: drop its last known spot in the countryside
    nodes = nodes.filter((n, k) => {
      const p = places[n.place!], from = nodes[k - 1] ?? home, to = nodes[k + 1] ?? (after ? back : null);
      if (!to || nodes.length < 2 || !p.name.startsWith('Near ') || n.f1.t - n.f0.t > HOUR) return true;
      const on = km(n.lat, n.lon, to.lat, to.lon);
      return on < 300 || km(from.lat, from.lon, n.lat, n.lon) + on > 1.15 * km(from.lat, from.lon, to.lat, to.lon);
    });
    // 3. one town, one stop; an airport or station folds into the city it serves
    const night = (n: Node) => nightIn(n.f0.t, n.f0.t + n.dwell, n.f0.off);
    let merged: Node[] = [];
    for (const n of nodes) {
      const m = merged[merged.length - 1];
      const across = m && hops.some((h) => h.a.t >= m.f0.t - 1000 && h.b.t <= n.f1.t + 1000 && km(h.a.lat, h.a.lon, h.b.lat, h.b.lon) > 60 && km(h.b.lat, h.b.lon, n.lat, n.lon) < 15 && km(h.a.lat, h.a.lon, m.lat, m.lon) < 15);
      if (m && !across && (m.place === n.place || (plain(m.place) === plain(n.place) && km(m.lat, m.lon, n.lat, n.lon) < 40) || km(m.lat, m.lon, n.lat, n.lon) < ((m.must && g.airport(m.lat, m.lon, 12)) || (n.must && g.airport(n.lat, n.lon, 12)) ? 45 : night(m) && night(n) ? 12 : reachKm))) {
        // you land in the big city, even if the hotel is up the coast
        const landed = [m, n].some((x) => months.some((h) => km(h.lat, h.lon, x.lat, x.lon) < 12)) ? undefined : [m, n].find((x) => x.end && x.pop >= 1e6 && g.airport(x.lat, x.lon, 4));
        const keep = landed ?? (worth(n) > worth(m) ? n : m);
        merged[merged.length - 1] = { ...keep, f0: m.f0, f1: n.f1, dwell: m.dwell + n.dwell, must: m.must || n.must, end: m.end || n.end };
      } else merged.push(n);
    }
    // the airport you leave from or land at is part of home, not a stop
    const gate = (n: Node, p: Place) => merged.length > 1 && !night(n) && g.airport(n.lat, n.lon, 4) && km(n.lat, n.lon, p.lat, p.lon) < 45;
    if (gate(merged[0], home)) merged.shift();
    if (after && gate(merged[merged.length - 1], back)) merged.pop();
    // 4. pauses that aren't worth a line in the story, unless they are all there is
    for (let k = 0; merged.length > 1 && k < merged.length; k++) {
      const n = merged[k], m = merged[k - 1], o = merged[k + 1], from = m ?? { ...home, place: home.id }, to = o ?? (after ? { ...back, place: back.id } : null);
      if (n.end || !to || n.f1.t - n.f0.t > 3 * HOUR && !(m && o && m.place === o.place) || (n.pop > 5e5 && n.dwell > 4 * HOUR)) continue;
      // a day out from the same bed
      const outing = m && o && m.place === o.place && !night(n) && km(m.lat, m.lon, n.lat, n.lon) < 45;
      // a halt along the way: no night there, or nothing but silence to suggest one
      const direct = km(from.lat, from.lon, to.lat, to.lon);
      const halt = from.place !== to.place && km(from.lat, from.lon, n.lat, n.lon) + km(n.lat, n.lon, to.lat, to.lon) < 1.2 * direct && (!night(n) || n.f1.t - n.f0.t < HOUR);
      if (outing) { merged = [...merged.slice(0, k - 1), { ...m, f1: o.f1, dwell: o.f1.t - m.f0.t + o.dwell, end: m.end || o.end }, ...merged.slice(k + 2)]; k = -1; }
      else if (halt) { merged = merged.toSpliced(k, 1); k = -1; }
    }
    const legs: Leg[] = [];
    const H = (f: Fix | undefined, p: Place): Node | null => (f ? { pop: 0, f0: f, f1: f, lat: p.lat, lon: p.lon, dwell: 0, must: true, place: p.id } : null);
    const first = H(before, home) ?? H({ ...away[0] }, home)!;
    const chain: Node[] = [first, ...merged, ...(after ? [H(after, back)!] : [])];
    for (let k = 1; k < chain.length; k++) {
      const l = leg(chain[k - 1], chain[k], !before && k === 1);
      if (l) legs.push(l);
    }
    // someone who flew out to a far city and has no recorded way home most likely flew back
    legs.forEach((l, k) => {
      const A = chain[k], B = chain[k + 1], p = places[l.from], q = places[l.to];
      if (legs.length === chain.length - 1 && l.guess && l.to === back.id && !l.path && l.mode !== 'flight' && km(p.lat, p.lon, q.lat, q.lon) > 350 && legs.slice(0, k).some((x) => x.mode === 'flight' && x.to === l.from)) legs[k] = leg(A, B, false, true)!;
    });
    if (!legs.length) return null;
    const flags = [...new Set(legs.flatMap((l) => l.flags))];
    if (!after) flags.push('ends-away');
    const far = Math.max(...merged.map(reach));
    const start = (before ?? away[0]).t;
    const z = after ?? away[away.length - 1], wall = (f: Fix) => f.t + f.off * 6e4;
    return { id: `t${away[0].t}`, start: wall(away[0]), end: wall(z), dates: dateRange(away[0], z), legs, flags, nights: nightIn(away[0].t, away[away.length - 1].t, z.off) || nightIn(away[0].t, z.t, z.off) && z.t - away[0].t < 20 * HOUR, score: far * (1 + merged.length * 0.3) + Math.min(5, (away[away.length - 1].t - start) / HOUR / 24) * 20 };
  }

  function leg(A: Node, B: Node, assumed: boolean, flew = false): Leg | null {
    if (A.place === B.place) return null;
    const a = A.f1, b = B.f0, p = places[A.place!], q = places[B.place!], direct = km(p.lat, p.lon, q.lat, q.lon);
    const flags: Flag[] = [];
    // how it was travelled: whichever labelled hop covers most of the way, otherwise by road
    let mode: Mode = 'car', given = 0;
    let best = 0;
    if (flew) { mode = 'flight'; flags.push('flight-inferred'); }
    else     for (const h of hops) {
      if (h.a.t < A.f0.t - 1000 || h.b.t > B.f1.t + 1000) continue;
      const d = km(h.a.lat, h.a.lon, h.b.lat, h.b.lon);
      if (d > best && d > direct * 0.25) { best = d; mode = h.mode; given = h.km; if (h.inferred) flags.push('flight-inferred'); }
    }
    if (mode !== 'flight') { const x = flags.indexOf('flight-inferred'); if (x >= 0) flags.splice(x, 1); }
    // on foot only if walking covers most of the way; strolls at either end don't count
    if (mode === 'car' && direct < 80) {
      const walked = tl.moves.filter((m) => m.mode === 'walk' && m.t0 >= A.f0.t && m.t1 <= B.f1.t).reduce((n, m) => n + km(m.a.lat, m.a.lon, m.b.lat, m.b.lon), 0);
      if (walked > direct * 0.6) mode = 'walk';
    }
    // the recorded track, if it has no big holes
    let path: [number, number][] | null = null, len = 0, dense = false;
    if (mode !== 'flight') {
      const mid = between(a.t, b.t).filter((f) => km(f.lat, f.lon, p.lat, p.lon) > 4 && km(f.lat, f.lon, q.lat, q.lon) > 4);
      const pts = [p, ...mid, q];
      let hole = 0;
      for (let k = 1; k < pts.length; k++) { const d = km(pts[k - 1].lat, pts[k - 1].lon, pts[k].lat, pts[k].lon); len += d; hole = Math.max(hole, d); }
      const track = hole < Math.max(8, direct * 0.22) && len < direct * 2.2 + 20;
      // a few points along the way still beat an invented curve
      if (track || (mid.length > 1 && hole < direct * 0.6 && len < direct * 1.7)) path = pts.map((f) => [f.lon, f.lat]);
      if (!track) len *= 1.08;
      dense = track;
    }
    // a long silent stretch that touches an airport was almost certainly a flight
    // unless the silence is one night long, which is what a sleeper bus or train looks like
    const gap = (b.t - a.t) / HOUR, overnight = gap > 9 && gap < 36;
    const move = tl.moves.find((m) => m.t0 >= A.f0.t - 6e4 && m.t1 <= B.f1.t + 6e4 && m.t1 - m.t0 < 36 * HOUR && km(m.a.lat, m.a.lon, p.lat, p.lon) < Math.max(20, direct * 0.35) && km(m.b.lat, m.b.lon, q.lat, q.lon) < Math.max(20, direct * 0.35) && km(m.a.lat, m.a.lon, m.b.lat, m.b.lon) > direct * 0.6);
    const t0 = move?.t0 ?? a.t, t1 = move?.t1 ?? b.t, through = t1 - t0 < 24 * HOUR && nightIn(t0, t1 - HOUR, b.off);
    const mid = between(a.t, b.t).filter((f) => km(f.lat, f.lon, p.lat, p.lon) > 4 && km(f.lat, f.lon, q.lat, q.lon) > 4);
    const flown = mid.length < 1500 && mid.some((x, i) => mid.slice(i + 1).some((y) => { const d = km(x.lat, x.lon, y.lat, y.lon); return d > 150 && d / Math.max((y.t - x.t) / HOUR, 0.1) > 200; }));
    // Google also fills a flight in with a ruler-straight line between the airports
    const ruled = dense && len < direct * 1.03 + 8 && g.airport(a.lat, a.lon, 25) && g.airport(b.lat, b.lon, 35);
    if (mode === 'car' && direct > 250 && (flown || ruled)) { mode = 'flight'; path = null; flags.push('flight-inferred'); }
    // Google calls every road journey a passenger vehicle; a long one through the night is usually a sleeper bus
    if (mode === 'car' && !best && direct > 180 && direct < 1300 && through) { mode = direct < 1000 ? 'bus' : 'train'; flags.push('mode-unsure'); }
    const clear = (f: Fix) => Math.min(km(f.lat, f.lon, p.lat, p.lon), km(f.lat, f.lon, q.lat, q.lon)) > direct * 0.12;
    const logged = mid.filter(clear).length > 1; // seen on the ground, well away from either end
    if (mode === 'car' && !logged && direct > 900) { mode = 'flight'; flags.push('flight-inferred'); }
    if (mode === 'car' && !logged && direct > 500 && !overnight && (g.airport(a.lat, a.lon, 12) || g.airport(b.lat, b.lon, 12))) { mode = 'flight'; flags.push('flight-inferred'); }
    const dist = mode === 'flight' ? direct : path ? len : given > direct * 0.95 && given < direct * 2.5 ? given : direct * 1.2;
    if (mode === 'flight') path = null;
    if (mode === 'car' && !dense && direct > 350) flags.push('mode-unsure');
    // when it happened. A flight has one date; otherwise Google's own times for the journey are best
    if (assumed) flags.push('start-assumed');
    if (b.t > now) flags.push('future');
    let from: { t: number; off: number }, to: { t: number; off: number } = b, unsure = false;
    if (mode === 'flight') {
      const hour = new Date(b.t + b.off * 6e4).getUTCHours();
      if (gap > 20 && g.airport(a.lat, a.lon, 1.5)) from = to = a; // last seen at the departure airport
      else { from = to = { t: b.t - (hour < 5 && gap > hour ? 5 * HOUR : 0), off: b.off }; unsure = gap > 36 && b.edge !== 'arrive' && !g.airport(b.lat, b.lon, 1.5); }
    } else if (move) { from = { t: move.t0, off: a.off }; to = { t: move.t1, off: b.off }; }
    else {
      // when the first stretch of the journey was logged, that is when it began
      const set = tl.moves.find((m) => m.t0 >= a.t - 6e4 && m.t0 < b.t && b.t - m.t0 < 40 * HOUR && km(m.a.lat, m.a.lon, p.lat, p.lon) < 20 && km(m.a.lat, m.a.lon, m.b.lat, m.b.lon) > direct * 0.2)?.t0 ?? (mid.length && b.t - mid[0].t < 40 * HOUR ? mid[0].t : null);
      // a long silence between the two ends only tells us "by"
      const seen = between(Math.max(a.t + 1, b.t - 14 * HOUR), b.t - 1).find((f) => km(f.lat, f.lon, p.lat, p.lon) > 4 && km(f.lat, f.lon, q.lat, q.lon) > 4);
      unsure = !seen && (gap > 36 || (mode === 'car' && direct > 25 && speed(a, b) > 300));
      if (set != null) unsure = false;
      from = set != null ? { t: set, off: a.off } : seen && gap > 18 ? seen : gap < 18 ? { t: Math.max(a.t, b.t - (dist / 35 + 2) * HOUR), off: a.off } : a;
    }
    if (assumed) { from = to; unsure = false; }
    if (unsure) { from = to; flags.push('date-unsure'); }
    const date = `${unsure ? 'By ' : ''}${dateRange(from, to)}`;
    const wall = (f: { t: number; off: number }) => f.t + f.off * 6e4;
    return { id: `${a.t}-${b.t}-${B.place}`, from: p.id, to: q.id, mode, km: dist, date, t0: wall(from), t1: wall(to), path, flags, guess: !best };
  }

  return { home, homes, homeMonths, places, trips, first: fixes[0].t + fixes[0].off * 6e4, last: fixes[fixes.length - 1].t + fixes[fixes.length - 1].off * 6e4 };
}
