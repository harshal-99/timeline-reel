// All lettering, drawn on the canvas so that preview and export are the same pixels.
import type { Mode } from '../timeline/geo';
import { Cam, clamp, H, LL, nearLon, project, smooth, sphere, W } from './math';
import { INTRO, pointOn, progress, Track } from './track';

export const ORANGE = '#fdb52b';
const FACE = '"Bricolage Grotesque Variable", system-ui, sans-serif';
type Ctx = CanvasRenderingContext2D;
type Opt = { a?: number; color?: string; align?: CanvasTextAlign; tight?: boolean; weight?: number; shadow?: boolean; max?: number };
const fmt = (x: number) => Math.round(x).toLocaleString('en-IN');

/** Draws a line with its cap-height centred on y; shrinks to `max` px wide. Returns the width. */
function say(g: Ctx, s: string, x: number, y: number, size: number, o: Opt = {}) {
  const { a = 1, color = '#fff', align = 'center', tight = false, weight = tight ? 800 : 600, shadow = true, max } = o;
  if (a <= 0 || !s) return 0;
  g.save();
  const face = (px: number) => { g.font = `${weight} ${tight ? 'condensed ' : ''}${px}px ${FACE}`; };
  face(size);
  const w0 = g.measureText(s).width;
  if (max && w0 > max) { size *= max / w0; face(size); }
  g.globalAlpha = a; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = color;
  if (shadow) { g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 16; g.shadowOffsetY = 3; }
  g.fillText(s, x, y + size * 0.35);
  g.restore();
  return Math.min(w0, max ?? w0);
}
const round = (g: Ctx, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

export const MODE: Record<Mode, { label: string; one: string; many: string; color: string; icon: string }> = {
  car: { label: 'Road trip', one: 'road leg', many: 'road legs', color: ORANGE, icon: 'M18.9 6c-.2-.6-.8-1-1.4-1h-11c-.7 0-1.2.4-1.4 1L3 12v8c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1h12v1c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-8l-2.1-6zM6.5 16a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm11 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM5 11l1.5-4.5h11L19 11H5z' },
  bus: { label: 'Bus', one: 'bus', many: 'buses', color: ORANGE, icon: 'M4 16c0 .9.4 1.7 1 2.2V20c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1h8v1c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1.8c.6-.5 1-1.3 1-2.2V6c0-3.500-3.600-4-8-4s-8 .5-8 4v10zm3.500 1a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zm9 0a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM18 11H6V6h12v5z' },
  train: { label: 'Train', one: 'train', many: 'trains', color: '#4fd8a0', icon: 'M12 2c-4 0-8 .5-8 4v9.500C4 17.400 5.600 19 7.500 19L6 20.500v.5h12v-.5L16.500 19c1.900 0 3.500-1.600 3.500-3.500V6c0-3.500-3.600-4-8-4zM7.500 17a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zm3.500-7H6V6h5v4zm2 0V6h5v4h-5zm3.500 7a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3z' },
  flight: { label: 'Flight', one: 'flight', many: 'flights', color: '#9db1ff', icon: 'M21 16v-2l-8-5V3.500C13 2.700 12.300 2 11.500 2S10 2.700 10 3.500V9l-8 5v2l8-2.500V19l-2 1.500V22l3.500-1 3.500 1v-1.500L13 19v-5.500l8 2.500z' },
  walk: { label: 'On foot', one: 'walk', many: 'walks', color: '#ffa98a', icon: 'M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7' },
  ferry: { label: 'Ferry', one: 'ferry', many: 'ferries', color: '#5ec8e8', icon: 'M20 21c-1.400 0-2.800-.5-4-1.300-2.400 1.700-5.600 1.700-8 0C6.800 20.500 5.400 21 4 21H2v-2h2c1.400 0 2.800-.5 4-1.400 2.400 1.900 5.600 1.900 8 0 1.200.9 2.600 1.400 4 1.400h2v2h-2zM4 17.500L2.200 12.200 4 11.600V6c0-1.100.9-2 2-2h3V1h6v3h3c1.100 0 2 .9 2 2v5.600l1.800.6L20 17.500c-1.500 0-3-.8-4-2-2 2.400-6 2.400-8 0-1 1.200-2.500 2-4 2zM6 6v5l6-2 6 2V6H6z' },
};
const icons = new Map<Mode, Path2D>();
const icon = (m: Mode) => { if (!icons.has(m)) icons.set(m, new Path2D(MODE[m].icon)); return icons.get(m)!; };

const legsOn = (f: number, t: Track) => (t.segs.length ? clamp((f - INTRO + 30) / 25) * (1 - clamp((f - t.end + 14) / 22)) : 0);

/** Darkens the ground behind the header and counter; drawn under the routes. */
export function drawScrims(g: Ctx, t: Track, f: number) {
  const fill = (a: number, stops: [number, number][], rgb: string) => {
    if (a <= 0) return;
    const y0 = stops[0][0], y1 = stops[stops.length - 1][0], gr = g.createLinearGradient(0, y0, 0, y1);
    for (const [y, o] of stops) gr.addColorStop((y - y0) / (y1 - y0), `rgba(${rgb},${o})`);
    g.save(); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); g.restore();
  };
  const a = legsOn(f, t) * 0.9;
  fill(a, [[0, 0.62], [420, 0.3], [640, 0]], '6,9,20');
  fill(a, [[H, 0.92], [H - 420, 0.8], [H - 700, 0.42], [H - 960, 0]], '5,8,18');
  fill(smooth((f - t.end - 62) / 26), [[H, 0.94], [H - 500, 0.84], [H - 800, 0]], '4,7,18');
}

export function drawText(g: Ctx, t: Track, c: Cam, f: number) {
  const { project: p, segs } = t;
  const at = (l: LL) => project(c, sphere(l));
  const title = 1 - clamp((f - 125) / 28);
  say(g, p.title[0], W / 2, 346, 112, { a: title, tight: true, max: 940 });
  say(g, p.title[1], W / 2, 466, 112, { a: title, tight: true, color: ORANGE, max: 940 });

  const on = legsOn(f, t);
  if (on > 0) {
    let i = segs.findIndex((s) => f < s.b + 16);
    if (i < 0) i = segs.length - 1;
    const s = segs[i], { leg } = s, u = progress(s, f), m = MODE[leg.mode], to = p.stops[leg.to];
    const dest = at(s.path[s.path.length - 1]), orig = at(s.path[0]), head = at(pointOn(s, u));
    // name on the far side of the stop, distance on the opposite side of the vehicle
    const above = dest.y <= orig.y;
    const nameOn = on * clamp((f - s.a - 14) / 16) * (1 - clamp((f - s.b - 4) / 12));
    if (dest.visible && nameOn > 0) {
      g.font = `800 condensed 68px ${FACE}`;
      const half = Math.max(g.measureText(to.name).width, to.sub.length * 17) / 2 + 40;
      const x = clamp(dest.x, Math.min(half, W / 2), Math.max(W - half, W / 2)), y = dest.y + (above ? -146 : 74);
      say(g, to.name, x, y, 68, { a: nameOn, tight: true, max: 960 });
      say(g, to.sub, x, y + 54, 36, { a: nameOn });
    }
    const kmOn = on * clamp((f - s.a - 8) / 14) * (1 - clamp((f - s.b + 4) / 10)), lift = leg.mode === 'flight' ? 24 : 0;
    if (head.visible) say(g, `+${fmt(s.km * u)} km`, clamp(head.x, 110, W - 110), head.y + (above ? 72 + lift : -72 - lift), 38, { a: kmOn, weight: 700 });

    g.save(); g.globalAlpha = on;
    g.font = `700 39px ${FACE}`;
    const w = g.measureText(m.label).width + 116, x0 = (W - w) / 2;
    round(g, x0, 268, w, 72, 36); g.fillStyle = '#0c1224'; g.fill(); g.strokeStyle = m.color; g.lineWidth = 3; g.stroke();
    g.translate(x0 + 28, 286); g.scale(1.5, 1.5); g.fillStyle = m.color; g.fill(icon(leg.mode));
    g.restore();
    say(g, m.label, x0 + 82, 304, 39, { a: on, align: 'left', weight: 700, shadow: false });
    say(g, leg.date, W / 2, 376, 37, { a: on });

    say(g, `${fmt(s.km0 + (f >= s.a ? s.km * u : 0))} km`, W / 2, 1326, 126, { a: on, tight: true });
    say(g, `Trip ${leg.trip} of ${t.trips}`, W / 2, 1414, 36, { a: on, color: '#cdd3ea' });
    const gap = t.trips > 14 ? 5 : 10, bw = (660 - gap * (t.trips - 1)) / t.trips;
    g.save(); g.globalAlpha = on;
    for (let k = 1; k <= t.trips; k++) {
      const own = segs.filter((q) => q.leg.trip === k), all = own.reduce((n, q) => n + q.km, 0);
      const done = own.reduce((n, q) => n + q.km * (f >= q.a ? progress(q, f) : 0), 0) / all, x = 210 + (k - 1) * (bw + gap);
      round(g, x, 1460, bw, 8, 4); g.fillStyle = 'rgba(255,255,255,.24)'; g.fill();
      if (done > 0) { g.save(); g.clip(); round(g, x, 1460, bw * done, 8, 4); g.fillStyle = ORANGE; g.fill(); g.restore(); }
    }
    g.restore();
  }

  const fin = f - t.end, e = smooth((fin - 62) / 26);
  if (e <= 0) return;
  say(g, p.title[1], W / 2, 325, 150, { a: e, tight: true, max: 800 });
  callouts(g, t, c, fin);
  const homeName = p.stops[p.home].name, away = t.stops.length - (t.stops.some((q) => q.id === p.home) ? 1 : 0);
  say(g, `${fmt(t.total * smooth((fin - 62) / 74))} km`, W / 2, 1333, 166, { a: e, tight: true, color: ORANGE, max: 960 });
  say(g, `${t.trips} ${t.trips === 1 ? 'trip' : 'trips'}, ${away} ${away === 1 ? 'place' : 'places'} from ${homeName}`, W / 2, 1462, 45, { a: e, weight: 700, max: 960 });
  const counts = (['flight', 'train', 'bus', 'ferry', 'car', 'walk'] as Mode[]).map((m) => [m, segs.filter((s) => s.leg.mode === m).length] as const).filter(([, n]) => n);
  say(g, counts.map(([m, n]) => `${n} ${n === 1 ? MODE[m].one : MODE[m].many}`).join(', '), W / 2, 1518, 37, { a: e, color: '#cdd3ea', max: 960 });
  const small = { a: e, weight: 500, color: '#98a1be', max: 980 };
  say(g, 'Imagery: NASA Blue Marble; Sentinel-2 cloudless (s2maps.eu) by EOX IT Services GmbH, contains', W / 2, 1572, 20, small);
  say(g, 'modified Copernicus Sentinel data 2016 and 2017. Place names: GeoNames', W / 2, 1598, 20, small);
}

/** Place names down both sides of the final map, each tied to its dot by a thin line. */
function callouts(g: Ctx, t: Track, c: Cam, fin: number) {
  const home = t.project.stops[t.project.home];
  const km = (id: string) => t.segs.reduce((n, s) => n + (s.leg.to === id || s.leg.from === id ? 1 : 0), 0);
  let list = t.stops.filter((q) => q.id === home.id || !/^Near /.test(q.name) || t.stops.length <= 14);
  if (list.length > 14) list = [home, ...list.filter((q) => q.id !== home.id).sort((a, b) => km(b.id) - km(a.id)).slice(0, 13)];
  const pts = list.map((q) => ({ q, s: project(c, sphere([nearLon(q.lon, home.lon), q.lat])) })).filter((q) => q.s.visible).sort((a, b) => a.s.x - b.s.x);
  const cut = Math.ceil(pts.length / 2);
  let order = 0;
  for (const side of ['left', 'right'] as const) {
    const col = (side === 'left' ? pts.slice(0, cut) : pts.slice(cut)).sort((a, b) => a.s.y - b.s.y);
    const step = Math.min(66, 700 / Math.max(1, col.length)), ys = col.map((q) => q.s.y);
    // push labels apart, then recentre each crowded run on its dots
    for (let n = 0; n < 60; n++) for (let i = 1; i < ys.length; i++) { const d = step - (ys[i] - ys[i - 1]); if (d > 0) { ys[i - 1] -= d / 2; ys[i] += d / 2; } }
    const over = Math.max(0, (ys[ys.length - 1] ?? 0) - 1170), under = Math.min(0, (ys[0] ?? 999) - 470);
    col.forEach(({ q, s }, i) => {
      const o = clamp((fin - 112 - order++ * 5) / 16), y = ys[i] - over - under, dir = side === 'left' ? -1 : 1;
      if (o <= 0) return;
      g.font = `700 40px ${FACE}`;
      const w = Math.min(g.measureText(q.name).width, 300);
      const edge = side === 'left' ? 56 + w : W - 56 - w;                           // text hugging the margin
      const x = side === 'left' ? Math.max(edge, s.x - 170) : Math.min(edge, s.x + 170); // or nearer the dot
      const x1 = x - dir * 12, x0 = s.x + dir * 18;
      g.save(); g.globalAlpha = 0.6 * o; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, s.y); g.lineTo(x0 + (x1 - x0) * o, s.y + (y - s.y) * o); g.stroke(); g.restore();
      say(g, q.name, x, y, 40, { a: o, align: side === 'left' ? 'right' : 'left', weight: 700, max: 300 });
    });
  }
}
