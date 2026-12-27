// A made-up traveller living in Lisbon, in the iPhone export format. Used by the "try a sample"
// button and the tests, so nobody's real history ships with the app.
type P = [lat: number, lon: number];
const LIS: P = [38.7305, -9.1465], LISAIR: P = [38.774, -9.134], PORTO: P = [41.1496, -8.6109], EVORA: P = [38.571, -7.9135], LAGOS: P = [37.102, -8.6756];
const SEV: P = [37.3886, -5.9953], MADAIR: P = [40.4722, -3.5609], MAD: P = [40.4168, -3.7038], BCNAIR: P = [41.2974, 2.0833], BCN: P = [41.3874, 2.1686];
const g = (p: P) => `geo:${p[0].toFixed(6)},${p[1].toFixed(6)}`;
const visit = (a: string, b: string, p: P) => ({ startTime: `${a}:00.000+01:00`, endTime: `${b}:00.000+01:00`, visit: { hierarchyLevel: '0', topCandidate: { semanticType: 'Unknown', placeLocation: g(p) } } });
const move = (a: string, b: string, p: P, q: P, type: string, km = 0) => ({ startTime: `${a}:00.000+01:00`, endTime: `${b}:00.000+01:00`, activity: { start: g(p), end: g(q), distanceMeters: String(km * 1000), topCandidate: { type } } });

export const SAMPLE = [
  visit('2026-02-01T08:00', '2026-02-20T08:10', LIS),
  move('2026-02-20T08:10', '2026-02-20T11:20', LIS, PORTO, 'in train', 336),
  visit('2026-02-20T11:20', '2026-02-22T17:00', PORTO),
  move('2026-02-22T17:00', '2026-02-22T20:15', PORTO, LIS, 'in train', 336),
  visit('2026-02-22T20:15', '2026-04-11T09:00', LIS),
  move('2026-04-11T09:00', '2026-04-11T10:35', LIS, EVORA, 'in passenger vehicle', 134),
  visit('2026-04-11T10:35', '2026-04-11T18:00', EVORA),
  move('2026-04-11T18:00', '2026-04-11T19:40', EVORA, LIS, 'in passenger vehicle', 134),
  visit('2026-04-11T19:40', '2026-06-05T06:00', LIS),
  visit('2026-06-05T06:30', '2026-06-05T07:50', LISAIR),
  visit('2026-06-05T09:20', '2026-06-05T09:50', MADAIR), // the flight itself is unlabelled, as is common
  visit('2026-06-05T10:30', '2026-06-08T09:00', MAD),
  move('2026-06-08T09:00', '2026-06-08T11:45', MAD, BCN, 'in train', 620),
  visit('2026-06-08T11:45', '2026-06-12T14:00', BCN),
  visit('2026-06-12T14:40', '2026-06-12T16:30', BCNAIR),
  visit('2026-06-12T18:30', '2026-06-12T18:50', LISAIR),
  visit('2026-06-12T19:20', '2026-08-14T08:00', LIS),
  move('2026-08-14T08:00', '2026-08-14T11:10', LIS, LAGOS, 'in passenger vehicle', 300),
  visit('2026-08-14T11:10', '2026-08-17T09:00', LAGOS),
  move('2026-08-17T09:00', '2026-08-17T12:00', LAGOS, SEV, 'in bus', 300),
  visit('2026-08-17T12:00', '2026-08-19T10:00', SEV),
  move('2026-08-19T10:00', '2026-08-19T15:00', SEV, LIS, 'in bus', 460),
  visit('2026-08-19T15:00', '2026-10-01T08:00', LIS),
];
