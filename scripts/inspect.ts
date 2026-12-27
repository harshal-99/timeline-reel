// npm run inspect -- <export.json> [awayKm] [year]   prints what the detector makes of a file
import { readFileSync } from 'node:fs';
import { inRange, listTrips, NO_EDITS, pickTrips, yearRange } from '../src/edits';
import { detect } from '../src/timeline/detect';
import { Gazetteer } from '../src/timeline/geo';
import { parseTimeline } from '../src/timeline/parse';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const g = new Gazetteer({ ...read('public/geo/cities.json'), airports: read('public/geo/airports.json') });
const tl = parseTimeline(read(process.argv[2]));
const range = process.argv[4] ? yearRange(+process.argv[4]) : null;
const d = inRange(detect(tl, g, { awayKm: Number(process.argv[3] ?? 25) }), range);
const trips = listTrips(d, { ...NO_EDITS, range }), pick = pickTrips(trips);
console.log(tl.format, tl.fixes.length, 'fixes; home', d.home.name, '; candidates', d.homes.map((h) => h.name).join(', '));
for (const t of trips) {
  console.log(`${pick.has(t.id) ? '*' : ' '} ${Math.round(t.legs.reduce((n, l) => n + l.km, 0))} km  ${t.flags.join(' ')}`);
  for (const l of t.legs) console.log(`     ${l.date.padEnd(24)} ${d.places[l.from].name} -> ${d.places[l.to].name}  ${l.mode} ${Math.round(l.km)} km ${l.path ? `track ${l.path.length}` : 'curve'} ${l.flags.join(' ')}`);
}
