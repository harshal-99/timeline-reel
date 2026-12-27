import { Gazetteer, GeoData } from '../timeline/geo';
import { parseTimeline, Timeline, TimelineError } from '../timeline/parse';

let geo: Promise<Gazetteer> | null = null;
const loadGeo = () => (geo ??= Promise.all(['cities', 'airports'].map((n) => fetch(`${import.meta.env.BASE_URL}geo/${n}.json`).then((r) => { if (!r.ok) throw new Error(`${n}: ${r.status}`); return r.json(); })))
  .then(([c, airports]) => new Gazetteer({ ...c, airports } as GeoData)).catch((e) => { geo = null; throw e; }));

export type Opened = { tl: Timeline; gaz: Gazetteer; name: string };
/** Reads an export and gets the gazetteer ready. Throws TimelineError with a message fit to show. */
export async function openTimeline(read: () => Promise<unknown>, name: string): Promise<Opened> {
  const gaz = await loadGeo();
  let raw: unknown;
  try { raw = await read(); } catch { throw new TimelineError('This file isn’t valid JSON. Pick the Timeline.json file itself, not a zip or a screenshot.'); }
  return { tl: parseTimeline(raw), gaz, name };
}
