import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTrack } from '../src/engine/track';
import { SAMPLE } from '../src/sample';
import { dateRange, detect } from '../src/timeline/detect';
import { Gazetteer } from '../src/timeline/geo';
import { parseTimeline, TimelineError } from '../src/timeline/parse';
import * as E from '../src/edits';
import { buildProject, Edits, listTrips, NO_EDITS } from '../src/edits';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const g = new Gazetteer({ ...read('public/geo/cities.json'), airports: read('public/geo/airports.json') });
const run = (raw: unknown, awayKm = 25) => detect(parseTimeline(raw), g, { awayKm, now: Date.parse('2026-12-01') });
const story = (d: ReturnType<typeof run>) => d.trips.map((t) => [d.places[t.legs[0].from].name, ...t.legs.map((l) => `${l.mode}:${d.places[l.to].name}`)].join(' '));

// the same journey in the other two export shapes
const at = (s: string) => s.replace('geo:', '').split(',').map(Number);
const android = { semanticSegments: SAMPLE.map((s: any) => {
  const deg = (x: string) => ({ latLng: at(x).map((n) => `${n}°`).join(', ') });
  return s.visit
    ? { ...s, visit: { topCandidate: { placeLocation: deg(s.visit.topCandidate.placeLocation) } } }
    : { ...s, activity: { ...s.activity, start: deg(s.activity.start), end: deg(s.activity.end), topCandidate: { type: s.activity.topCandidate.type.toUpperCase().replaceAll(' ', '_') } } };
}) };
const takeout = { timelineObjects: SAMPLE.map((s: any) => {
  const e7 = (x: string) => ({ latitudeE7: Math.round(at(x)[0] * 1e7), longitudeE7: Math.round(at(x)[1] * 1e7) });
  const duration = { startTimestamp: s.startTime, endTimestamp: s.endTime };
  return s.visit
    ? { placeVisit: { location: e7(s.visit.topCandidate.placeLocation), duration } }
    : { activitySegment: { startLocation: e7(s.activity.start), endLocation: e7(s.activity.end), duration, distance: +s.activity.distanceMeters, activityType: s.activity.topCandidate.type.toUpperCase().replaceAll(' ', '_') } };
}) };

const EXPECTED = [
  'Lisbon train:Porto train:Lisbon',
  'Lisbon car:Évora car:Lisbon',
  'Lisbon flight:Madrid train:Barcelona flight:Lisbon',
  'Lisbon car:Lagos bus:Sevilla bus:Lisbon',
];

describe('detect', () => {
  it.each([['iPhone', SAMPLE], ['Android', android], ['Takeout', takeout]])('finds the same trips in an %s export', (format, raw) => {
    expect(parseTimeline(raw).format).toBe(format);
    expect(story(run(raw))).toEqual(EXPECTED);
  });
  it('marks unlabelled flights as inferred', () => {
    const legs = run(SAMPLE).trips[2].legs;
    expect(legs.map((l) => l.flags.includes('flight-inferred'))).toEqual([true, false, true]);
  });
  it('places are town centres or a coarse grid, never recorded points', () => {
    const cities = new Set(read('public/geo/cities.json').cities.map((c: number[]) => `${c[1]},${c[2]}`));
    const onGrid = (n: number) => Math.abs(n * 20 - Math.round(n * 20)) < 1e-6;
    for (const p of Object.values(run(SAMPLE).places)) expect(cities.has(`${p.lat},${p.lon}`) || (onGrid(p.lat) && onGrid(p.lon))).toBe(true);
  });
  it('says "By" when the journey itself was not recorded', () => {
    const gap = SAMPLE.filter((s: any) => !(s.activity && s.startTime.startsWith('2026-02-22'))).map((s: any) =>
      s.visit && s.startTime.startsWith('2026-02-20') ? { ...s, endTime: '2026-02-20T13:00:00.000+01:00' } : s);
    expect(run(gap).trips[0].legs[1].date).toMatch(/^By 22 Feb 2026/);
  });
  it('flags planned travel', () => {
    const d = detect(parseTimeline(SAMPLE), g, { awayKm: 25, now: Date.parse('2026-08-01') });
    expect(d.trips.map((t) => t.flags.includes('future'))).toEqual([false, false, false, true]);
  });
  it('keeps a day out that skirts the distance limit as one trip', () => {
    const day = '2026-03-10T', p = (h: string, lat: number, lon: number) => ({ startTime: `${day}${h}:00.000+01:00`, endTime: `${day}${h}:30.000+01:00`, timelinePath: [{ point: `geo:${lat},${lon}`, durationMinutesOffsetFromStartTime: '0' }] });
    // out past Torres Vedras, a long stop 20 km from home, out again, then back
    const out = [p('09:00', 38.73, -9.14), p('10:00', 39.09, -9.26), p('11:00', 38.91, -9.14), p('14:00', 38.91, -9.14), p('15:00', 39.09, -9.26), p('16:30', 38.73, -9.14)];
    expect(run([...SAMPLE, ...out]).trips).toHaveLength(5);
  });
  it('keeps a journey home that Google stamped too early', () => {
    const at = (t: string, lat: number, lon: number) => ({ startTime: `2026-03-10T${t}:00.000+01:00`, endTime: `2026-03-10T${t}:30.000+01:00`, timelinePath: [{ point: `geo:${lat},${lon}`, durationMinutesOffsetFromStartTime: '0' }] });
    // last seen 40 km out at 13:40, and "home" from the very same minute; nothing more until the next night
    const raw = [...SAMPLE.filter((s: any) => !(s.visit && s.startTime.startsWith('2026-02-22'))), at('10:00', 38.73, -9.14), at('13:40', 39.09, -9.26),
      { startTime: '2026-03-10T13:40:20.000+01:00', endTime: '2026-04-11T09:00:00.000+01:00', visit: { topCandidate: { placeLocation: 'geo:38.7305,-9.1465' } } }];
    const t = run(raw).trips[1];
    expect([t.dates, t.legs.length]).toEqual(['10 Mar 2026', 2]);
  });
  it('counts a place where the phone woke up just before leaving', () => {
    const at = (d: string, lat: number, lon: number) => ({ startTime: `2026-03-${d}:00.000+01:00`, endTime: `2026-03-${d}:30.000+01:00`, timelinePath: [{ point: `geo:${lat},${lon}`, durationMinutesOffsetFromStartTime: '0' }] });
    const raw = [...SAMPLE, at('10T09:00', 38.73, -9.14), at('12T12:00', 38.571, -7.9135), at('12T12:50', 38.58, -8.0), at('12T13:30', 38.52, -8.89), at('12T17:00', 38.52, -8.89), at('12T18:00', 38.73, -9.14)];
    expect(story(run(raw))[1]).toBe('Lisbon car:Évora car:Setúbal car:Lisbon');
  });
  describe('messy real-world exports', () => {
    const at = (t: string, lat: number, lon: number) => ({ startTime: `${t}:00.000+01:00`, endTime: `${t}:30.000+01:00`, timelinePath: [{ point: `geo:${lat},${lon}`, durationMinutesOffsetFromStartTime: '0' }] });
    const hh = (n: number) => String(n).padStart(2, '0');
    it('ignores a second device left at home while travelling', () => {
      const tablet = Array.from({ length: 60 }, (_, i) => at(`2026-06-${hh(6 + Math.floor(i / 12))}T${hh((i % 12) * 2)}:07`, 38.7305, -9.1465));
      const phone = Array.from({ length: 60 }, (_, i) => at(`2026-06-${hh(6 + Math.floor(i / 12))}T${hh((i % 12) * 2)}:03`, i < 30 ? 40.41 + (i % 7) / 60 : 41.38 + (i % 7) / 60, i < 30 ? -3.7 : 2.17));
      expect(run([...SAMPLE, ...tablet, ...phone]).trips).toHaveLength(4);
    });
    it('ignores an hour on another continent', () => {
      expect(story(run([...SAMPLE, at('2026-03-10T10:00', 38.73, -9.14), at('2026-03-10T10:05', 5.36, -4.01), at('2026-03-10T11:30', 5.36, -4.01), at('2026-03-10T12:10', 38.73, -9.14)]))).toEqual(EXPECTED);
    });
    it('follows someone who moves house', () => {
      const v = (a: string, b: string, lat: number, lon: number) => ({ startTime: `${a}T08:00:00.000+01:00`, endTime: `${b}T08:00:00.000+01:00`, visit: { topCandidate: { placeLocation: `geo:${lat},${lon}` } } });
      const moved = [v('2023-01-05', '2023-12-28', 38.73, -9.146), v('2024-01-02', '2024-12-20', 41.387, 2.168)];
      const d = detect(parseTimeline(moved), g, { awayKm: 25 });
      expect([2023, 2024].map((y) => E.inRange(d, E.yearRange(y)).home.name)).toEqual(['Lisbon', 'Barcelona']);
      expect(story(d)).toEqual(['Lisbon flight:Barcelona']); // the move itself is the only trip
    });
  });
  it('does not invent a flight when an activity is stamped with the wrong start', () => {
    const v = (a: string, b: string, lat: number, lon: number) => ({ startTime: `${a}:00.000+01:00`, endTime: `${b}:00.000+01:00`, visit: { topCandidate: { placeLocation: `geo:${lat},${lon}` } } });
    // Porto until 20:13, then a drive said to begin at that same minute 200 km further south
    const raw = [...SAMPLE, v('2026-03-10T08:00', '2026-03-10T20:13', 41.15, -8.61), { startTime: '2026-03-10T20:13:00.000+01:00', endTime: '2026-03-11T07:00:00.000+01:00', activity: { start: 'geo:39.2,-8.9', end: 'geo:38.73,-9.14', distanceMeters: '60000', topCandidate: { type: 'in passenger vehicle' } } }];
    expect(story(run(raw))[1]).toBe('Lisbon car:Porto bus:Lisbon'); // overnight, so probably a coach
  });
  it('treats suburbs as the city, and leaves out local outings and halts on the way', () => {
    const v = (a: string, b: string, lat: number, lon: number) => ({ startTime: `2026-03-${a}:00.000+01:00`, endTime: `2026-03-${b}:00.000+01:00`, visit: { topCandidate: { placeLocation: `geo:${lat},${lon}` } } });
    const madrid = [v('10T14:00', '11T09:00', 40.41, -3.7), v('11T10:30', '11T14:00', 40.63, -3.99), v('11T15:00', '12T10:00', 40.41, -3.7), v('12T11:00', '13T09:00', 40.3, -3.73)]; // city, a day in the hills, city, Getafe
    const halt = v('10T10:30', '10T11:20', 38.88, -6.97); // Badajoz, on the road from Lisbon
    expect(story(run([...SAMPLE.map((s: any) => s), v('10T06:00', '10T08:00', 38.73, -9.146), halt, ...madrid, v('13T12:30', '13T13:00', 38.9, -6.98), v('13T15:30', '13T20:00', 38.73, -9.146)]))[1]).toBe('Lisbon car:Madrid car:Lisbon');
  });
  it('recognises a long walk', () => {
    const legs = [['2026-03-10T07:00', '2026-03-10T14:00', 38.7305, -9.1465, 38.98, -9.06], ['2026-03-11T08:00', '2026-03-11T15:00', 38.98, -9.06, 38.7305, -9.1465]] as const;
    const walk = legs.map(([a, b, x, y, u, v]) => ({ startTime: `${a}:00.000+01:00`, endTime: `${b}:00.000+01:00`, activity: { start: `geo:${x},${y}`, end: `geo:${u},${v}`, distanceMeters: '31000', topCandidate: { type: 'walking' } } }));
    expect(run([...SAMPLE, ...walk]).trips[1].legs.map((l) => l.mode)).toEqual(['walk', 'walk']);
  });
  it('ignores a single impossible jump', () => {
    const jump = { startTime: '2026-03-10T10:00:00.000+01:00', endTime: '2026-03-10T10:01:00.000+01:00', timelinePath: [{ point: 'geo:48.85,2.35', durationMinutesOffsetFromStartTime: '0' }] };
    const near = (m: number) => ({ ...jump, timelinePath: [{ point: 'geo:38.73,-9.14', durationMinutesOffsetFromStartTime: String(m) }] });
    expect(story(run([...SAMPLE, near(-5), jump, near(5)]))).toEqual(EXPECTED);
  });
});

describe('parseTimeline', () => {
  it('explains files it cannot use', () => {
    expect(() => parseTimeline({ locations: [] })).toThrow(/Records\.json/);
    expect(() => parseTimeline({ a: 1 })).toThrow(TimelineError);
    expect(() => parseTimeline([])).toThrow(/no locations/);
  });
});

describe('buildProject', () => {
  const d = run(SAMPLE), id = (n: string) => Object.values(d.places).find((p) => p.name === n)!.id;
  const edits = (x: Partial<Edits> = {}): Edits => ({ ...NO_EDITS, on: new Set(d.trips.map((t) => t.id)), ...x });
  it('leaves no trace of a hidden place', () => {
    const p = buildProject(d, edits({ hidden: new Set([id('Madrid'), id('Porto')]) }));
    expect(JSON.stringify(p)).not.toMatch(/Madrid|Porto/);
    expect(p.legs.every((l) => p.stops[l.from] && p.stops[l.to])).toBe(true);
    expect(new Set(p.legs.map((l) => l.trip)).size).toBe(3); // Porto was a whole trip
    expect(p.legs.filter((l) => l.trip === 2).map((l) => [p.stops[l.from].name, p.stops[l.to].name])).toEqual([['Lisbon', 'Barcelona'], ['Barcelona', 'Lisbon']]);
  });
  it('builds a finite reel from any selection', () => {
    for (const on of [new Set<string>(), new Set([d.trips[2].id]), edits().on]) {
      const t = buildTrack(buildProject(d, edits({ on })));
      for (let f = 0; f < t.duration; f += 7) expect(Object.values(t.poseAt(f)).every(Number.isFinite)).toBe(true);
    }
  });
});

describe('editing trips', () => {
  const d = run(SAMPLE), id = (n: string) => Object.values(d.places).find((p) => p.name === n)!.id;
  const spain = listTrips(d, NO_EDITS)[2]; // Lisbon, Madrid, Barcelona, Lisbon
  const paris = { id: 'paris', ...g.search('paris')[0] };
  const look = (p: string) => (p === 'paris' ? paris : d.places[p]);
  const names = (t: E.ETrip) => E.stopsOf(t).map((p) => look(p).name);
  const joined = (t: E.ETrip) => t.legs.every((l, i) => i === 0 || t.legs[i - 1].to === l.from);

  it('replaces, adds, moves and removes stops without breaking the route', () => {
    const swapped = E.setStop(spain, 1, 'paris', look), more = E.addStop(spain, 1, 'paris', look);
    expect(names(swapped)).toEqual(['Lisbon', 'Paris', 'Barcelona', 'Lisbon']);
    expect(names(more)).toEqual(['Lisbon', 'Madrid', 'Paris', 'Barcelona', 'Lisbon']);
    expect(names(E.moveStop(more, 2, 1, look))).toEqual(['Lisbon', 'Madrid', 'Barcelona', 'Paris', 'Lisbon']);
    expect(names(E.removeStop(more, 1, look))).toEqual(['Lisbon', 'Paris', 'Barcelona', 'Lisbon']);
    expect(names(E.removeStop(spain, 3, look))).toEqual(['Lisbon', 'Madrid', 'Barcelona']); // no journey home
    for (const t of [swapped, more, E.moveStop(more, 2, 1, look), E.removeStop(more, 1, look)]) expect(joined(t)).toBe(true);
    expect(swapped.legs[0].km).toBeGreaterThan(1300);
  });
  it('gives a new nearby stop a sensible way to get there', () => {
    const near = { id: 'sitges', ...g.search('sitges')[0] }, l2 = (p: string) => (p === 'sitges' ? near : look(p));
    expect(E.addStop(spain, 2, 'sitges', l2).legs.map((l) => l.mode)).toEqual(['flight', 'train', 'car', 'flight']);
  });
  it('never leaves a trip with nowhere to go, or the same place twice in a row', () => {
    const porto = listTrips(d, NO_EDITS)[0]; // Lisbon, Porto, Lisbon
    expect(E.canRemove(porto, 1)).toBe(false);
    expect(E.removeStop(porto, 1, look)).toBe(porto);
    expect(names(E.moveStop(porto, 1, -1, look))).toEqual(['Porto', 'Lisbon']);
    expect(names(E.setStop(spain, 1, id('Barcelona'), look))).toEqual(['Lisbon', 'Barcelona', 'Lisbon']);
  });
  it('clears a warning once the user answers it', () => {
    expect(spain.legs[0].flags).toContain('flight-inferred');
    expect(E.setMode(spain, 0, 'train', look).legs[0].flags).toEqual([]);
  });
  it('new dates change the label and the order', () => {
    const t = E.setDates(E.setDates(E.setDates(spain, 0, { from: Date.UTC(2026, 0, 3), to: Date.UTC(2026, 0, 4) }), 1, { from: Date.UTC(2026, 0, 5), to: Date.UTC(2026, 0, 5) }), 2, { from: Date.UTC(2026, 0, 9), to: Date.UTC(2026, 0, 9) });
    expect([t.legs[0].date, t.dates]).toEqual(['3–4 Jan 2026', '3–9 Jan 2026']);
    expect(listTrips(d, { ...NO_EDITS, trips: { [t.id]: t } })[0].id).toBe(t.id);
  });
  it('adds a trip that was never recorded', () => {
    const t = E.newTrip(d.home, paris, 'flight', { from: Date.UTC(2026, 6, 1), to: Date.UTC(2026, 6, 4) });
    const e: Edits = { ...NO_EDITS, trips: { [t.id]: t }, places: { paris }, on: new Set([t.id]) };
    const p = buildProject(d, e);
    expect(p.legs.map((l) => [p.stops[l.from].name, p.stops[l.to].name, l.date])).toEqual([['Lisbon', 'Paris', '1 Jul 2026'], ['Paris', 'Lisbon', '4 Jul 2026']]);
  });
  it('filters by date, keeping trips that overlap either end', () => {
    const inside = (from: string, to: string) => listTrips(d, { ...NO_EDITS, range: { from: Date.parse(from), to: Date.parse(to) } }).map((t) => t.dates);
    expect(inside('2026-04-11', '2026-04-11')).toEqual(['11 Apr 2026']);
    expect(inside('2026-02-22', '2026-06-05')).toHaveLength(3);
    expect(inside('2026-03-01', '2026-03-31')).toEqual([]);
  });
  it('names a full year by itself', () => expect(E.autoTitle(d, listTrips(d, NO_EDITS), E.yearRange(2026))).toEqual(['Everywhere I went in', '2026']));
});

it('search prefers places near the trip and knows other spellings', () => {
  const spain = [{ lat: 41.39, lon: 2.17 }], india = [{ lat: 21.1, lon: 79 }];
  expect(g.search('valencia', 5, spain)[0].where).toMatch(/Spain/);
  expect(g.search('val', 5, spain)[0].where).toMatch(/Spain/);
  expect(g.search('bangalore', 5, india)[0].name).toBe('Bengaluru');
  expect(g.search('alibaug', 5, india)[0].name).toBe('Alibag');
  expect(g.search('dharamshala', 5, india)[0].name).toBe('Dharamsala');
  expect(g.search('new york', 5, india)[0].name).toMatch(/^New York/);
  expect(g.search('zzzzqq')).toEqual([]);
});

it('search ignores accents and accepts a region', () => {
  expect(g.search('evora')[0].name).toBe('Évora');
  expect(g.search('paris, texas')[0].where).toBe('Texas, United States');
});

it('dateRange', () => {
  const f = (s: string) => ({ t: Date.parse(s), off: 330 });
  expect(dateRange(f('2026-01-22T20:00Z'), f('2026-01-22T21:00Z'))).toBe('23 Jan 2026');
  expect(dateRange(f('2026-01-31T10:00Z'), f('2026-02-01T10:00Z'))).toBe('31 Jan – 1 Feb 2026');
});
