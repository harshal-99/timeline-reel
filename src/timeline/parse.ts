// Reads every Google Timeline export shape we know of into one list of position fixes.
//   iPhone  : [ {startTime, endTime, visit|activity|timelinePath} ]  with "geo:lat,lon"
//   Android : { semanticSegments: [...] }                            with "12.3°, 45.6°"
//   Takeout : { timelineObjects: [ {placeVisit|activitySegment} ] }  with E7 integers (before 2024)
import type { Mode } from './geo';

// off = local UTC offset in minutes; edge = start or end of a visit or activity, which Google often
// rounds or guesses, as opposed to a point the phone actually logged
export type Fix = { t: number; lat: number; lon: number; off: number; edge?: 'arrive' | 'leave' | 'move' };
export type Move = { t0: number; t1: number; mode: Mode; a: Fix; b: Fix; km: number };
export type Timeline = { fixes: Fix[]; moves: Move[]; format: 'iPhone' | 'Android' | 'Takeout' };

export class TimelineError extends Error { name = 'TimelineError'; }

const MODES: [RegExp, Mode][] = [
  [/FLY|FLIGHT/, 'flight'], [/BUS/, 'bus'], [/FERRY|BOAT|SAIL/, 'ferry'], [/WALK|FOOT|RUNNING|HIK/, 'walk'], [/TRAIN|RAIL|SUBWAY|TRAM|METRO/, 'train'],
];
const modeOf = (s: unknown): Mode => MODES.find(([r]) => r.test(String(s ?? '').toUpperCase()))?.[1] ?? 'car';

function latLng(v: any): [number, number] | null {
  if (!v) return null;
  if (typeof v === 'object') {
    if (v.latitudeE7 != null) return [v.latitudeE7 / 1e7, v.longitudeE7 / 1e7];
    if (v.latE7 != null) return [v.latE7 / 1e7, v.lngE7 / 1e7];
    return latLng(v.latLng ?? v.point);
  }
  const m = String(v).match(/-?\d+(?:\.\d+)?/g);
  if (!m || m.length < 2) return null;
  const p: [number, number] = [+m[0], +m[1]];
  return Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && (p[0] || p[1]) ? p : null;
}

function offsetOf(s: string): number | null {
  const m = /([+-])(\d\d):?(\d\d)$/.exec(s);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : null;
}

export function parseTimeline(raw: unknown): Timeline {
  const o = raw as any;
  const old = Array.isArray(o?.timelineObjects);
  const segs: any[] | null = Array.isArray(o) ? o : old ? o.timelineObjects : Array.isArray(o?.semanticSegments) ? o.semanticSegments : null;
  if (Array.isArray(o?.locations)) throw new TimelineError('This is Records.json, the raw location log. Export Timeline from your phone instead (steps below).');
  if (!segs) throw new TimelineError('This doesn’t look like a Google Maps Timeline export.');

  const fixes: (Omit<Fix, 'off'> & { off: number | null })[] = [];
  const moves: Move[] = [];
  const add = (time: string | number, p: [number, number] | null, base?: string, edge?: Fix['edge']) => {
    if (!p) return null;
    const t = typeof time === 'number' ? time : Date.parse(time);
    if (!Number.isFinite(t)) return null;
    const f = { t, lat: p[0], lon: p[1], off: offsetOf(typeof time === 'string' ? time : base ?? ''), edge };
    fixes.push(f);
    return f;
  };

  for (const s of segs) {
    if (!s || typeof s !== 'object') continue;
    const v = s.visit ?? s.placeVisit, a = s.activity ?? s.activitySegment;
    const du = v?.duration ?? a?.duration;
    const t0 = s.startTime ?? du?.startTimestamp, t1 = s.endTime ?? du?.endTimestamp;
    if (v) {
      const c = v.topCandidate ?? {}, p = latLng(c.placeLocation ?? v.location);
      add(t0, p, undefined, 'arrive'); add(t1, p, undefined, 'leave');
    } else if (a) {
      const x = add(t0, latLng(a.start ?? a.startLocation), undefined, 'move'), y = add(t1, latLng(a.end ?? a.endLocation), undefined, 'move');
      if (x && y) moves.push({ t0: x.t, t1: y.t, mode: modeOf(a.topCandidate?.type ?? a.activityType), a: x as Fix, b: y as Fix, km: Number(a.distanceMeters ?? a.distance ?? 0) / 1000 });
      for (const q of a.simplifiedRawPath?.points ?? []) add(q.timestamp ?? Number(q.timestampMs), latLng(q));
    }
    for (const q of s.timelinePath ?? []) {
      const at = q.time ?? (q.durationMinutesOffsetFromStartTime != null ? Date.parse(t0) + Number(q.durationMinutesOffsetFromStartTime) * 6e4 : null);
      if (at != null) add(at, latLng(q.point ?? q), t0);
    }
  }
  if (fixes.length < 2) throw new TimelineError('This export has no locations in it.');

  fixes.sort((x, y) => x.t - y.t);
  // UTC-only entries borrow the offset of the closest earlier entry that states one
  let off = fixes.find((f) => f.off)?.off ?? -new Date(fixes[0].t).getTimezoneOffset();
  for (const f of fixes) { if (f.off) off = f.off; else f.off = off; }
  moves.sort((x, y) => x.t0 - y.t0);

  return { fixes: fixes as Fix[], moves, format: Array.isArray(o) ? 'iPhone' : old ? 'Takeout' : 'Android' };
}
