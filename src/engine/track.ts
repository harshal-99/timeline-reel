// Timing and camera path for a whole reel. Everything is a pure function of the frame number.
import { camera, clamp, D2R, dot, fit, FPS, LL, lerp, mad, mul, nearLon, Pose, R_KM, smooth, sphere } from './math';
import type { Project, ReelLeg } from './project';

export const INTRO = 235;
export const FINALE = 390;
const MAX_SECONDS = 80;
export type Seg = { a: number; b: number; km: number; km0: number; path: LL[]; cum: number[]; leg: ReelLeg };

// Evenly spaced and lightly smoothed: raw track geometry jitters at ribbon width.
function smoothPath(p: LL[], passes: number): LL[] {
  const cum = [0];
  for (let k = 1; k < p.length; k++) cum.push(cum[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]));
  const N = 260, tot = cum[cum.length - 1];
  let j = 0;
  let q: LL[] = Array.from({ length: N + 1 }, (_, i) => {
    const t = (i / N) * tot;
    while (j < p.length - 2 && cum[j + 1] < t) j++;
    const u = clamp((t - cum[j]) / (cum[j + 1] - cum[j] || 1));
    return [lerp(p[j][0], p[j + 1][0], u), lerp(p[j][1], p[j + 1][1], u)];
  });
  for (let n = 0; n < passes; n++) q = q.map((c, i) => (i === 0 || i === N ? c : [(q[i - 1][0] + 2 * c[0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * c[1] + q[i + 1][1]) / 4]));
  return q;
}

export type IsSea = (lon: number, lat: number) => boolean;
function legPath(l: ReelLeg, A: LL, B: LL, isSea?: IsSea): LL[] {
  const a = sphere(A), b = sphere(B), w = Math.acos(clamp(dot(a, b), -1, 1));
  if (l.mode === 'flight') { // great circle on a raised arc
    const path = Array.from({ length: 121 }, (_, i): LL => {
      const u = i / 120, p = mad(mul(a, Math.sin((1 - u) * w) / Math.sin(w)), b, Math.sin(u * w) / Math.sin(w));
      return [Math.atan2(p[1], p[0]) / D2R, Math.asin(clamp(p[2], -1, 1)) / D2R, Math.min(0.22, 0.17 * w) * Math.sin(Math.PI * u)];
    });
    return unwrap(path, A[0]);
  }
  if (l.path && l.path.length > 1) return smoothPath(unwrap(l.path, A[0]), 14);
  // no usable recording: a gentle S-curve, bending the same way there and back
  const flip = l.from < l.to ? 1 : -1, k = Math.cos(A[1] * D2R);
  const dx = (B[0] - A[0]) * k, dy = B[1] - A[1];
  const curve = (size: number) => Array.from({ length: 121 }, (_, i): LL => {
    const u = i / 120, s = (Math.sin(Math.PI * u) + 0.35 * Math.sin(2 * Math.PI * u) * flip) * size * flip;
    return [A[0] + (B[0] - A[0]) * u - (dy * s) / k, A[1] + dy * u + dx * s];
  });
  // on land, take the gentlest bend that stays out of the water
  const options = [0.08, -0.08, 0.03, -0.16, 0.16, 0.26, -0.26, 0.4, -0.4].map(curve);
  if (!isSea || l.mode === 'ferry') return options[0];
  const wet = options.map((c) => c.filter((q) => isSea(q[0], q[1])).length);
  return options[wet.indexOf(Math.min(...wet))];
}
function unwrap(p: LL[], ref: number): LL[] {
  let r = ref;
  return p.map((q) => { r = nearLon(q[0], r); return [r, q[1], q[2]]; });
}

export function pointOn(s: Seg, u: number): LL {
  const t = clamp(u) * s.cum[s.cum.length - 1];
  let i = 0;
  while (i < s.cum.length - 2 && s.cum[i + 1] < t) i++;
  const v = clamp((t - s.cum[i]) / (s.cum[i + 1] - s.cum[i] || 1)), p = s.path[i], q = s.path[i + 1];
  return [lerp(p[0], q[0], v), lerp(p[1], q[1], v), lerp(p[2] ?? 0, q[2] ?? 0, v)];
}
// gentle start and stop, constant speed between
export const progress = (s: Seg, f: number) => {
  const x = clamp((f - s.a) / (s.b - s.a)), e = 0.16;
  const y = x < e ? (x * x) / (2 * e) : x > 1 - e ? 1 - e - ((1 - x) ** 2) / (2 * e) : x - e / 2;
  return y / (1 - e);
};

export function buildTrack(p: Project, isSea?: IsSea) {
  // ---- legs, with longitudes running on continuously from home
  let ref = p.stops[p.home].lon, km0 = 0;
  const segs: Seg[] = p.legs.map((leg) => {
    const A = p.stops[leg.from], B = p.stops[leg.to];
    const a: LL = [nearLon(A.lon, ref), A.lat], b: LL = [nearLon(B.lon, a[0]), B.lat];
    const path = legPath(leg, a, b, isSea);
    ref = path[path.length - 1][0];
    const cum = [0];
    for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot((path[k][0] - path[k - 1][0]) * Math.cos(path[k][1] * D2R), path[k][1] - path[k - 1][1]));
    const s: Seg = { a: 0, b: 0, km: leg.km, km0, path, cum, leg };
    km0 += leg.km;
    return s;
  });

  // ---- timing: long reels squeeze every leg rather than running on
  const legF = (km: number) => clamp(60 + 3.4 * Math.sqrt(km), 66, 190);
  const gapF = (i: number) => {
    const n = segs[i + 1];
    // a bigger change of scale between two legs gets a longer pause to travel through
    return n ? (n.leg.trip === segs[i].leg.trip ? 22 : 32) + 17 * Math.min(4, Math.abs(Math.log(n.km / segs[i].km))) : 36;
  };
  const want = segs.reduce((s, q, i) => s + legF(q.km) + gapF(i), 0);
  const squeeze = Math.max(0.5, Math.min(1, (MAX_SECONDS * FPS - INTRO - FINALE) / Math.max(want, 1)));
  const gaps: number[] = [];
  let f = INTRO;
  segs.forEach((s, i) => {
    s.a = f; s.b = f + Math.round(legF(s.km) * squeeze);
    gaps.push(Math.round(Math.max(18, gapF(i) * squeeze)));
    f = s.b + gaps[i];
  });
  const end = f, duration = end + FINALE;

  // ---- camera
  let bear = 0;
  const legPose = segs.map((s, i) => {
    if (i && s.leg.trip !== segs[i - 1].leg.trip) bear = [0, -14, 10, 0, 16, -20, 12, -8][s.leg.trip % 8];
    const far = s.km > 400;
    return fit(s.path, far ? lerp(54, 26, clamp((s.km - 1500) / 5000)) : 44, far ? 0 : bear, [190, 650, 890, 1050]);
  });
  const home = p.stops[p.home];
  const seen = [...new Set(p.legs.flatMap((l) => [l.from, l.to]))].map((id) => p.stops[id]);
  const all = (seen.length ? seen : [home]).map((q): LL => [nearLon(q.lon, home.lon), q.lat]);
  const spanKm = Math.max(...all.map((q) => Math.acos(clamp(dot(sphere(q), sphere([home.lon, home.lat])), -1, 1)) * R_KM));
  const finalPose = fit(all.length > 1 ? all : [[home.lon - 0.5, home.lat - 0.5], [home.lon + 0.5, home.lat + 0.5]], lerp(50, 12, clamp((spanKm - 1200) / 5000)), 0, [330, 600, 750, 1110]);
  const globe: Pose = { lon: home.lon - 19, lat: clamp(home.lat - 34, -30, 30), ld: Math.log(4.09), tilt: 0, bearing: 0, cy: 1108 };

  // Step through the leg poses, leaning a little toward the vehicle, then smooth the whole curve.
  const KEYS = ['lon', 'lat', 'ld', 'tilt', 'bearing', 'cy'] as const;
  const raw = Array.from({ length: duration }, (_, n) => {
    if (!segs.length) return finalPose;
    let i = segs.findIndex((s, k) => n < s.b + gaps[k] / 2);
    if (i < 0) i = segs.length - 1;
    const h = pointOn(segs[i], progress(segs[i], n)), q = legPose[i], k = segs[i].km > 4000 ? 0.4 : 0.22;
    return { ...q, lon: lerp(q.lon, h[0], k), lat: lerp(q.lat, h[1], k) };
  });
  const cols = KEYS.map((k) => {
    let v = raw.map((q) => q[k]);
    for (let pass = 0; pass < 3; pass++) {
      const r = squeeze < 0.75 ? 14 : 17, acc = [0];
      for (const x of v) acc.push(acc[acc.length - 1] + x);
      v = v.map((_, i) => { const a = Math.max(0, i - r), b = Math.min(duration, i + r + 1); return (acc[b] - acc[a]) / (b - a); });
    }
    return v;
  });
  const poseAt = (n: number): Pose => {
    const at = (j: number) => { const x = clamp(n, 0, duration - 1), i = Math.floor(x); return lerp(cols[j][i], cols[j][Math.min(duration - 1, i + 1)], x - i); };
    const q = Object.fromEntries(KEYS.map((k, j) => [k, at(j)])) as Pose;
    const mix = (a: Pose, b: Pose, u: number, v = u) => Object.fromEntries(KEYS.map((k) => [k, lerp(a[k], b[k], k === 'ld' || k === 'tilt' ? v : u)])) as Pose;
    if (n < INTRO) {
      const t = (n - 45) / (INTRO - 45);
      return mix({ ...globe, lon: globe.lon + n * 0.02 }, q, smooth(t * 1.15), smooth(t));
    }
    if (n > end - 20) {
      const to = { ...finalPose, lon: nearLon(finalPose.lon, q.lon), ld: finalPose.ld - clamp((n - end) / FINALE) * 0.03 };
      return mix(q, to, smooth((n - end + 20) / 120));
    }
    return q;
  };
  return {
    project: p, segs, end, duration, total: km0, trips: segs.length ? segs[segs.length - 1].leg.trip : 0, stops: seen, legPose, finalPose, poseAt,
    cameraAt: (n: number) => camera(poseAt(n)),
    legAt: (n: number) => segs.findIndex((s, k) => n < s.b + gaps[k] / 2),
  };
}
export type Track = ReturnType<typeof buildTrack>;
