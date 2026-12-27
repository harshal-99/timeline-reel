// Everything the user changes, kept apart from what was detected so detection can be re-run.
import type { Project, ReelLeg, Stop } from './engine/project';
import { dateRange, Detection, Flag, Leg, Place, Trip } from './timeline/detect';
import { km, Mode } from './timeline/geo';

export type ETrip = { id: string; start: number; end: number; dates: string; legs: Leg[]; flags: Flag[]; score: number; nights: boolean; state: 'found' | 'edited' | 'added' };
export type Range = { from: number; to: number }; // wall-clock days, inclusive
export type Edits = {
  range: Range | null;             // null: the whole file
  on: Set<string>;                 // trips in the video
  hidden: Set<string>;             // places never to show
  names: Record<string, string>;   // by place id
  trips: Record<string, ETrip>;    // trips the user changed or added
  places: Record<string, Place>;   // places the user searched for
  title: [string, string] | null;  // null: written from the dates
};
export const NO_EDITS: Edits = { range: null, on: new Set(), hidden: new Set(), names: {}, trips: {}, places: {}, title: null };

const DAY = 864e5;
const utc = (t: number) => ({ t, off: 0 });
export const dayLabel = (from: number, to = from) => dateRange(utc(from), utc(to));
const MONTH = (t: number) => new Date(t).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const YEAR = (t: number) => new Date(t).getUTCFullYear();
export const yearRange = (y: number): Range => ({ from: Date.UTC(y, 0, 1), to: Date.UTC(y, 11, 31) });

/** The same trips, told from wherever home was for most of these dates. */
export function inRange(d: Detection, r: Range | null): Detection {
  if (!r) return d;
  const m = (t: number) => { const x = new Date(t); return x.getUTCFullYear() * 12 + x.getUTCMonth(); }, n = new Map<string, number>();
  for (const h of d.homeMonths) if (h.month >= m(r.from) && h.month <= m(r.to)) n.set(h.id, (n.get(h.id) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1])[0];
  return top ? { ...d, home: d.places[top[0]] } : d;
}
export const placeOf = (d: Detection, e: Edits, id: string): Place => e.places[id] ?? d.places[id];
export const nameOf = (d: Detection, e: Edits, id: string) => e.names[id]?.trim() || placeOf(d, e, id).name;

/** Detected trips with the user's versions swapped in, inside the chosen dates, oldest first. */
export function listTrips(d: Detection, e: Edits): ETrip[] {
  const found = d.trips.map((t): ETrip => e.trips[t.id] ?? { ...t, state: 'found' });
  const added = Object.values(e.trips).filter((t) => t.state === 'added');
  const r = e.range;
  return [...found, ...added].filter((t) => !r || (t.start < r.to + DAY && t.end >= r.from)).sort((a, b) => a.start - b.start);
}
/** Which trips to start with. A year with plenty of nights away can do without the day trips. */
export const pickTrips = (trips: ETrip[], max = 12) => new Set((trips.filter((t) => t.nights).length > 5 ? trips.filter((t) => t.nights) : [...trips]).sort((a, b) => b.score - a.score).slice(0, max).map((t) => t.id));

/** Exports can hold a decade: open on the latest year that has a few trips in it. */
export function openingRange(d: Detection): Range | null {
  const years = [...new Set(d.trips.map((t) => YEAR(t.start)))].sort((a, b) => b - a);
  if (d.last - d.first < 400 * DAY || years.length < 2) return null;
  return yearRange(years.find((y) => d.trips.filter((t) => YEAR(t.start) === y).length >= 3) ?? years[0]);
}

export function autoTitle(d: Detection, trips: ETrip[], range: Range | null): [string, string] {
  const a = range?.from ?? d.first, b = range?.to ?? d.last;
  if (YEAR(a) === YEAR(b) && b - a > 300 * DAY) return ['Everywhere I went in', `${YEAR(a)}`];
  if (!trips.length) return ['Everywhere I went', ''];
  const s = trips[0].start, t = Math.max(...trips.map((q) => q.end));
  if (YEAR(s) !== YEAR(t)) return ['Everywhere I went', `${MONTH(s)} ${YEAR(s)} – ${MONTH(t)} ${YEAR(t)}`];
  return ['Everywhere I went in', MONTH(s) === MONTH(t) ? `${MONTH(s)} ${YEAR(s)}` : `${MONTH(s)} – ${MONTH(t)} ${YEAR(t)}`];
}

// ---- changing one trip. Every function returns a new trip.
export const stopsOf = (t: ETrip) => (t.legs.length ? [t.legs[0].from, ...t.legs.map((l) => l.to)] : []);
type Look = (id: string) => Place;
const measure = (from: Place, to: Place, mode: Mode) => km(from.lat, from.lon, to.lat, to.lon) * (mode === 'flight' ? 1 : 1.2);

function settle(t: ETrip, legs: Leg[]): ETrip {
  const start = Math.min(...legs.map((l) => l.t0)), end = Math.max(...legs.map((l) => l.t1));
  const flags = [...new Set(legs.flatMap((l) => l.flags))];
  if (t.flags.includes('ends-away') && legs[legs.length - 1].to === t.legs[t.legs.length - 1].to) flags.push('ends-away');
  return { ...t, legs, start, end, dates: dayLabel(start, end), flags, state: t.state === 'added' ? 'added' : 'edited' };
}
/** What a changed leg was probably travelled by: nobody flies 40 km or drives across an ocean. */
const likely = (mode: Mode, d: number): Mode => (mode === 'flight' && d < 400) || (mode === 'walk' && d > 60) ? 'car' : mode !== 'flight' && mode !== 'ferry' && d > 1500 ? 'flight' : mode;

/** Lays the trip out again over a new list of stops, reusing `like[i]` for how and when leg i went. */
function relay(t: ETrip, stops: string[], like: Leg[], look: Look): ETrip {
  const legs = like.map((l, i): Leg => {
    const from = stops[i], to = stops[i + 1];
    if (l.from === from && l.to === to) return l;
    const a = look(from), b = look(to), mode = likely(l.mode, km(a.lat, a.lon, b.lat, b.lon));
    return { ...l, id: `${l.id}~${from}~${to}`, from, to, mode, path: null, km: measure(a, b, mode), flags: l.flags.filter((f) => f === 'future') };
  }).filter((l) => l.from !== l.to); // the same place twice in a row is one stop
  return legs.length ? settle(t, legs) : t;
}
/** Whether taking a stop out still leaves somewhere to go. */
export const canRemove = (t: ETrip, i: number) => { const s = stopsOf(t).toSpliced(i, 1); return s.some((x, k) => k > 0 && x !== s[k - 1]); };
export const setStop = (t: ETrip, i: number, id: string, look: Look) => relay(t, stopsOf(t).map((s, k) => (k === i ? id : s)), t.legs, look);
export function addStop(t: ETrip, after: number, id: string, look: Look) {
  const s = stopsOf(t), l = t.legs[Math.min(after, t.legs.length - 1)];
  return relay(t, s.toSpliced(after + 1, 0, id), t.legs.toSpliced(after, 0, { ...l, id: `${l.id}+` }), look);
}
export function removeStop(t: ETrip, i: number, look: Look) {
  if (t.legs.length < 2 || !canRemove(t, i)) return t;
  return relay(t, stopsOf(t).toSpliced(i, 1), t.legs.toSpliced(Math.min(i, t.legs.length - 1), 1), look);
}
export function moveStop(t: ETrip, i: number, by: 1 | -1, look: Look) {
  const s = stopsOf(t), j = i + by;
  if (j < 0 || j >= s.length) return t;
  [s[i], s[j]] = [s[j], s[i]];
  return relay(t, s, t.legs, look);
}
export function setMode(t: ETrip, i: number, mode: Mode, look: Look) {
  return settle(t, t.legs.map((l, k) => (k !== i ? l : {
    ...l, mode, km: l.path && mode !== 'flight' ? l.km : measure(look(l.from), look(l.to), mode), flags: l.flags.filter((f) => f !== 'flight-inferred' && f !== 'mode-unsure'),
  })));
}
export const setDates = (t: ETrip, i: number, r: Range) => settle(t, t.legs.map((l, k) => (k !== i ? l : { ...l, t0: r.from, t1: r.to, date: dayLabel(r.from, r.to), flags: l.flags.filter((f) => f !== 'date-unsure' && f !== 'start-assumed') })));

export function newTrip(home: Place, to: Place, mode: Mode, r: Range): ETrip {
  const leg = (a: Place, b: Place, t: number): Leg => ({ id: `new-${t}-${b.id}`, from: a.id, to: b.id, mode, km: measure(a, b, mode), date: dayLabel(t), t0: t, t1: t, path: null, flags: [] });
  return { id: `new-${Date.now()}`, start: r.from, end: r.to, dates: dayLabel(r.from, r.to), legs: [leg(home, to, r.from), leg(to, home, r.to)], flags: [], score: 1e9, nights: true, state: 'added' };
}

// ---- the video
/** A trip's legs once hidden places are taken out and their two legs joined. */
export function shownLegs(t: ETrip, home: string, e: Edits): Leg[] {
  const out: Leg[] = [];
  let open: Leg | null = null;
  for (const l of t.legs) {
    const cur: Leg = open ? { ...l, id: `${open.id}+${l.id}`, from: open.from, km: open.km + l.km, path: null, mode: open.km > l.km ? open.mode : l.mode } : l;
    if (cur.to !== home && e.hidden.has(cur.to)) { open = cur; continue; }
    open = null;
    if (cur.from !== cur.to && (cur.from === home || !e.hidden.has(cur.from))) out.push(cur);
  }
  return out;
}

export function buildProject(d: Detection, e: Edits): Project {
  const trips = listTrips(d, e).filter((t) => e.on.has(t.id));
  const legs: ReelLeg[] = [], stops: Record<string, Stop> = {};
  const use = (id: string) => { stops[id] = { ...placeOf(d, e, id), name: nameOf(d, e, id) }; };
  use(d.home.id);
  let n = 0;
  for (const t of trips) {
    const own = shownLegs(t, d.home.id, e);
    if (!own.length) continue;
    n++;
    for (const l of own) { use(l.from); use(l.to); legs.push({ trip: n, tripId: t.id, from: l.from, to: l.to, mode: l.mode, km: Math.max(1, l.km), date: l.date, path: l.mode === 'flight' ? null : l.path }); }
  }
  return { title: e.title ?? autoTitle(d, trips, e.range), home: d.home.id, stops, legs };
}
