// Everything drawn on top of the globe in one 2D canvas: road ribbons, stop markers, the car.
import type { Mode } from '../timeline/geo';
import { Cam, clamp, frameAt, LL, project, pxToUnits, sphere, V3 } from './math';
import { pointOn, progress, Seg, Track } from './track';

const ORANGE = '#fdb52b';
const INK = '#10141f';
type Ctx = CanvasRenderingContext2D;

function trace(g: Ctx, c: Cam, pts: LL[]) {
  g.beginPath();
  let pen = false;
  for (const p of pts) {
    const s = project(c, sphere(p));
    if (!s.visible) { pen = false; continue; }
    if (pen) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y);
    pen = true;
  }
}

function ribbon(g: Ctx, c: Cam, pts: LL[], k: number, alpha: number, glow: boolean, mode: Mode) {
  if (pts.length < 2) return;
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round'; g.globalAlpha = alpha;
  const stroke = (style: string, w: number) => { g.strokeStyle = style; g.lineWidth = w * k; g.stroke(); };
  if (mode === 'flight') {
    if (glow) { g.save(); g.filter = 'blur(4px)'; trace(g, c, pts.map((p): LL => [p[0], p[1]])); stroke('rgba(0,0,0,.35)', 7); g.restore(); }
    trace(g, c, pts);
    if (glow) { stroke('rgba(120,150,255,.16)', 34); stroke('rgba(130,155,255,.30)', 20); }
    stroke('#8fa6ff', 9); stroke('#f2f4ff', 4);
    g.restore();
    return;
  }
  if (mode === 'walk') { // a trail of dots instead of a road
    trace(g, c, pts);
    if (glow) stroke('rgba(255,169,138,.18)', 30);
    stroke('rgba(16,20,31,.55)', 15);
    g.setLineDash([0.1, 15 * k]); stroke('#ffa98a', 9);
    g.restore();
    return;
  }
  const rgb = mode === 'train' ? '79,216,160' : mode === 'ferry' ? '94,200,232' : '253,181,43';
  trace(g, c, pts);
  if (glow) { stroke(`rgba(${rgb},.16)`, 38); stroke(`rgba(${rgb},.22)`, 28); }
  stroke(`rgb(${rgb})`, 20); stroke(INK, 12.5);
  g.lineCap = 'butt';
  g.setLineDash(mode === 'train' ? [5 * k, 8 * k] : [13 * k, 10 * k]);
  stroke('rgba(255,255,255,.92)', mode === 'train' ? 8 : 2.8);
  g.restore();
}

function marker(g: Ctx, x: number, y: number, home: boolean, k: number, alpha: number) {
  g.save();
  g.globalAlpha = alpha;
  const disc = (r: number, fill: string) => { g.beginPath(); g.arc(x, y, r * k, 0, 7); g.fillStyle = fill; g.fill(); };
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 10;
  disc(16.5, INK);
  g.shadowBlur = 0;
  disc(13, home ? ORANGE : '#fff');
  disc(5, INK);
  g.restore();
}

// ---- vehicles: a few convex solids, shaded per face, back faces culled, drawn back to front
type Pt = [l: number, w: number, h: number]; // forward, right, up; one unit is the vehicle's drawn size
type Faces = { top: string; left: string; right: string; front: string; back: string };

function kit(g: Ctx, c: Cam, at: LL, dir: LL, size: number) {
  const L = frameAt(at), o = sphere(at), s = size * pxToUnits(project(c, o).z);
  const h = Math.atan2(dir[0] * Math.cos(at[1] * (Math.PI / 180)), dir[1]);
  const mix = (a: V3, b: V3, ca: number, cb: number): V3 => [a[0] * ca + b[0] * cb, a[1] * ca + b[1] * cb, a[2] * ca + b[2] * cb];
  const fw = mix(L.north, L.east, Math.cos(h), Math.sin(h)), side = mix(L.north, L.east, -Math.sin(h), Math.cos(h));
  const P = ([l, w, u]: Pt) => project(c, [0, 1, 2].map((i) => o[i] + (fw[i] * l + side[i] * w + L.up[i] * u) * s) as V3);
  const poly = (pts: Pt[], fill: string, cull = true) => {
    const q = pts.map(P);
    let area = 0;
    q.forEach((a, i) => { const b = q[(i + 1) % q.length]; area += a.x * b.y - b.x * a.y; });
    if (cull && area < 0) return; // back face
    g.beginPath(); q.forEach((a, i) => (i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y))); g.closePath();
    g.fillStyle = fill; g.strokeStyle = fill; g.lineWidth = 1.6; g.lineJoin = 'round'; g.fill(); g.stroke();
  };
  // solid from [x0,x1] x +-w at height z0 up to [t0,t1] x +-tw at height z1
  const box = (x0: number, x1: number, w: number, z0: number, t0: number, t1: number, tw: number, z1: number, col: Faces, off = 0) => { // off: shift to the right
    const A: Pt = [x0, off - w, z0], B: Pt = [x1, off - w, z0], C: Pt = [x1, off + w, z0], D: Pt = [x0, off + w, z0];
    const a: Pt = [t0, off - tw, z1], b: Pt = [t1, off - tw, z1], cc: Pt = [t1, off + tw, z1], d: Pt = [t0, off + tw, z1];
    poly([D, A, a, d], col.back); poly([A, B, b, a], col.left); poly([C, D, d, cc], col.right); poly([B, C, cc, b], col.front); poly([d, a, b, cc], col.top);
  };
  const flat = (x0: number, x1: number, w0: number, w1: number, z: number, fill: string) => poly([[x0, w0, z], [x1, w0, z], [x1, w1, z], [x0, w1, z]], fill, false);
  const shadow = (l: number, w: number) => { g.save(); g.filter = 'blur(7px)'; flat(-l - 0.03, l, -w - 0.05, w + 0.1, 0, 'rgba(0,0,0,.6)'); g.restore(); };
  const wheels = (xs: number[], w: number) => { for (const x of xs) for (const y of [-w, w]) tyre(x, y); };
  const tyre = (x: number, y: number) => {
    const q = (dx: number, dy: number, u: number): Pt => [x + dx, y + dy, u], k = 0.035;
    poly([q(-0.08, -k, 0), q(0.08, -k, 0), q(0.07, -k, 0.16), q(-0.07, -k, 0.16)], TYRE.left);
    poly([q(0.08, k, 0), q(-0.08, k, 0), q(-0.07, k, 0.16), q(0.07, k, 0.16)], TYRE.right);
    poly([q(-0.08, k, 0), q(-0.08, -k, 0), q(-0.07, -k, 0.16), q(-0.07, k, 0.16)], TYRE.back);
    poly([q(0.08, -k, 0), q(0.08, k, 0), q(0.07, k, 0.16), q(0.07, -k, 0.16)], TYRE.front);
  };
  return { poly, box, flat, shadow, wheels };
}
const TYRE: Faces = { top: '#15181f', left: '#0b0d12', right: '#1c2029', front: '#15181f', back: '#15181f' };
const PAINT: Faces = { top: '#ffb52e', left: '#d98a12', right: '#f0a01f', front: '#e4951a', back: '#c67c0e' };
const GLASS: Faces = { top: '#ffffff', left: '#1a2233', right: '#26314a', front: '#2b3a58', back: '#1a2233' };

function car(k: ReturnType<typeof kit>) {
  k.shadow(0.55, 0.28);
  k.wheels([-0.32, 0.31], 0.24);
  k.box(-0.52, 0.52, 0.25, 0.07, -0.5, 0.49, 0.235, 0.25, PAINT);
  for (const w of [-0.21, 0.11]) {
    k.poly([[0.522, w, 0.15], [0.522, w + 0.1, 0.15], [0.512, w + 0.1, 0.21], [0.512, w, 0.21]], '#fff6d8');
    k.poly([[-0.522, w + 0.1, 0.15], [-0.522, w, 0.15], [-0.51, w, 0.21], [-0.51, w + 0.1, 0.21]], '#d6352b');
  }
  k.box(-0.44, 0.2, 0.222, 0.25, -0.36, 0.06, 0.185, 0.42, GLASS);
  k.flat(-0.33, 0.03, -0.16, 0.16, 0.424, '#eef1f6');
}
function bus(k: ReturnType<typeof kit>) {
  k.shadow(0.66, 0.24);
  k.wheels([-0.4, 0.42], 0.185);
  k.box(-0.64, 0.64, 0.2, 0.06, -0.64, 0.64, 0.2, 0.2, PAINT);
  k.box(-0.64, 0.64, 0.2, 0.2, -0.63, 0.62, 0.19, 0.36, GLASS);
  k.box(-0.63, 0.62, 0.195, 0.36, -0.62, 0.61, 0.18, 0.4, { top: '#ffffff', left: '#d5dae4', right: '#e6eaf1', front: '#dfe4ec', back: '#cfd5e0' });
  for (const x of [-0.42, 0.14]) k.box(x, x + 0.26, 0.1, 0.4, x + 0.02, x + 0.24, 0.085, 0.43, { top: '#e3e7ee', left: '#b9c0cd', right: '#c8ceda', front: '#c3cad6', back: '#aeb6c4' });
}
function coach(k: ReturnType<typeof kit>, lead: boolean) {
  k.shadow(0.5, 0.2);
  const nose = lead ? 0.4 : 0.48;
  k.box(-0.48, 0.48, 0.17, 0.05, -0.48, 0.48, 0.17, 0.19, { top: '#23407c', left: '#1b3263', right: '#2b4d94', front: '#1f3a72', back: '#172b56' });
  k.box(-0.48, 0.48, 0.17, 0.19, -0.48, nose + 0.03, 0.165, 0.29, GLASS);
  k.box(-0.48, nose + 0.03, 0.17, 0.29, -0.47, nose, 0.14, 0.36, { top: '#ffffff', left: '#d5dae4', right: '#e6eaf1', front: '#dfe4ec', back: '#cfd5e0' });
  k.flat(-0.4, nose - 0.08, -0.05, 0.05, 0.363, '#dde2ea');
}
/** A walker with a backpack; `f` drives the stride. */
function walker(k: ReturnType<typeof kit>, f: number) {
  k.shadow(0.2, 0.16);
  const swing = Math.sin(f * 0.2) * 0.17, tone = (top: string, side: string, front: string): Faces => ({ top, left: side, right: front, front, back: side });
  const trousers = tone('#2b3a5c', '#1b2540', '#26345a'), coat = tone('#ff9d76', '#cf6a45', '#f08a62'), skin = tone('#8a5a3c', '#6e452d', '#9c6847');
  k.box(-swing - 0.06, -swing + 0.08, 0.05, 0, -0.06, 0.07, 0.05, 0.34, trousers, -0.08);
  k.box(swing - 0.06, swing + 0.08, 0.05, 0, -0.06, 0.07, 0.05, 0.34, trousers, 0.08);
  k.box(-0.24, -0.1, 0.12, 0.38, -0.22, -0.1, 0.11, 0.66, tone('#3f7f8c', '#2a5a64', '#377280'));
  k.box(-0.1, 0.1, 0.15, 0.32, -0.09, 0.1, 0.17, 0.7, coat);
  k.box(-0.08, 0.09, 0.08, 0.72, -0.08, 0.09, 0.08, 0.9, skin);
  k.box(-0.1, 0.1, 0.09, 0.87, -0.09, 0.08, 0.08, 0.95, tone('#fdb52b', '#c67c0e', '#e4951a'));
}
function boat(k: ReturnType<typeof kit>) {
  k.flat(-0.95, -0.5, -0.06, 0.06, 0, 'rgba(255,255,255,.35)'); // wake
  k.poly([[-0.5, -0.2, 0.02], [0.25, -0.2, 0.02], [0.6, 0, 0.02], [0.25, 0.2, 0.02], [-0.5, 0.2, 0.02]], '#1d5f7a', false);
  k.poly([[-0.5, -0.2, 0.12], [0.25, -0.2, 0.12], [0.6, 0, 0.14], [0.25, 0.2, 0.12], [-0.5, 0.2, 0.12]], '#ffffff', false);
  k.box(-0.4, 0.2, 0.13, 0.12, -0.38, 0.14, 0.12, 0.24, GLASS);
  k.box(-0.26, -0.12, 0.05, 0.24, -0.25, -0.13, 0.045, 0.38, { top: '#ffd27a', left: '#d98a12', right: '#f0a01f', front: '#e4951a', back: '#c67c0e' });
}
function plane(k: ReturnType<typeof kit>, shade = false) {
  const col = (x: string) => (shade ? 'rgba(0,0,0,.42)' : x);
  for (const m of [-1, 1]) {
    k.poly([[-0.36, 0.02 * m, 0.02], [-0.45, 0.19 * m, 0.03], [-0.51, 0.19 * m, 0.03], [-0.47, 0.02 * m, 0.02]], col(m < 0 ? '#cdd4e0' : '#dfe4ed'), false);
    if (!shade) k.poly([[0.13, 0.15 * m, -0.05], [0.13, 0.21 * m, -0.05], [-0.03, 0.21 * m, -0.05], [-0.03, 0.15 * m, -0.05]], '#7d879b', false);
    k.poly([[0.15, 0.04 * m, 0], [-0.13, 0.52 * m, 0.03], [-0.2, 0.52 * m, 0.03], [-0.1, 0.04 * m, 0]], col(m < 0 ? '#d3d9e4' : '#e9edf4'), false);
    if (!shade) k.poly([[-0.045, 0.11 * m, 0.012], [-0.17, 0.5 * m, 0.032], [-0.2, 0.5 * m, 0.032], [-0.1, 0.11 * m, 0.012]], '#aab3c3', false);
  }
  const hull = (r: number, h: number): Pt[] => [[0.52, 0, h], [0.49, 0.03 * r, h], [0.42, 0.055 * r, h], [-0.28, 0.055 * r, h], [-0.52, 0.014 * r, h], [-0.52, -0.014 * r, h], [-0.28, -0.055 * r, h], [0.42, -0.055 * r, h], [0.49, -0.03 * r, h]];
  k.poly(hull(1, 0), col('#b9c1d0'), false);
  if (shade) return;
  k.poly(hull(0.84, 0.045), '#ffffff', false);
  k.poly([[0.455, -0.026, 0.047], [0.455, 0.026, 0.047], [0.425, 0.034, 0.047], [0.425, -0.034, 0.047]], '#26314a', false);
  k.poly([[-0.34, 0, 0.045], [-0.47, 0, 0.2], [-0.54, 0, 0.2], [-0.5, 0, 0.045]], '#8fa6ff', false);
}

function vehicle(g: Ctx, c: Cam, s: Seg, u: number, mode: Mode, alpha: number, f: number) {
  const at = pointOn(s, u), dirAt = (v: number): LL => { const a = pointOn(s, v - 0.035), b = pointOn(s, v + 0.035); return [b[0] - a[0], b[1] - a[1]]; };
  g.save();
  g.globalAlpha = alpha;
  if (mode === 'flight') {
    g.save(); g.filter = 'blur(5px)'; plane(kit(g, c, [at[0], at[1]], dirAt(u), 140), true); g.restore();
    plane(kit(g, c, at, dirAt(u), 165));
  } else if (mode === 'train') {
    // three coaches, each following the line on its own
    const z = project(c, sphere(at)).z, step = ((82 * pxToUnits(z)) / (Math.PI / 180)) / s.cum[s.cum.length - 1];
    const v = clamp(u, 2 * step, 1);
    [0, 1, 2].map((n) => ({ n, v: v - n * step, y: project(c, sphere(pointOn(s, v - n * step))).y })).sort((a, b) => a.y - b.y)
      .forEach((q) => coach(kit(g, c, pointOn(s, q.v), dirAt(q.v), 82), q.n === 0));
  } else if (mode === 'walk') walker(kit(g, c, at, dirAt(u), 105), f);
  else (mode === 'bus' ? bus : mode === 'ferry' ? boat : car)(kit(g, c, at, dirAt(u), 100));
  g.restore();
}

/** Routes, stops and the moving vehicle. */
export function drawOverlay(g: Ctx, t: Track, c: Cam, f: number) {
  const fin = clamp((f - t.end) / 60), home = t.project.home;
  const cur = t.segs.findIndex((s) => f < s.b + 12);
  const key = (s: Seg) => [s.leg.from, s.leg.to].sort().join() + s.leg.mode;
  // a repeat journey replaces the older ribbon on the same road instead of stacking on it
  const latest = new Map<string, number>();
  t.segs.forEach((s, i) => { if (f >= s.b) latest.set(key(s), i); });
  t.segs.forEach((s, i) => {
    if (f < s.b || i === cur || latest.get(key(s)) !== i) return;
    const fresh = 1 - clamp((f - s.b - 12) / 24), strong = Math.max(fresh, fin);
    ribbon(g, c, s.path, 0.62 + 0.38 * fresh - 0.1 * fin, 0.6 + 0.4 * strong, strong > 0.5, s.leg.mode);
  });
  if (cur >= 0 && f >= t.segs[cur].a) {
    const s = t.segs[cur], u = progress(s, f), d = u * s.cum[s.cum.length - 1];
    ribbon(g, c, [...s.path.filter((_, k) => s.cum[k] < d), pointOn(s, u)], 1, 1, true, s.leg.mode);
  }
  // stops: home from the start, others once the journey toward them has begun
  const live = cur >= 0 ? [t.segs[cur].leg.from, t.segs[cur].leg.to] : [];
  for (const p of t.stops) {
    const first = t.segs.find((s) => s.leg.to === p.id || s.leg.from === p.id);
    const a = p.id === home ? clamp((f - 195) / 25) : clamp((f - (first?.a ?? 0) - 6) / 14);
    const q = project(c, sphere([p.lon, p.lat]));
    if (a > 0 && q.visible) marker(g, q.x, q.y, p.id === home, live.includes(p.id) ? 1 : fin > 0 ? 1 - 0.28 * fin : 0.72, a);
  }
  if (cur >= 0) {
    const s = t.segs[cur], alpha = clamp((f - s.a + 16) / 12) * (1 - clamp((f - s.b + 2) / 12));
    if (alpha > 0) vehicle(g, c, s, progress(s, f), s.leg.mode, alpha, f);
  }
}
