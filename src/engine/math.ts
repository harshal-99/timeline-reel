// Sphere geometry and the camera. Sphere radius is 1; pixels are 1080x1920.
export const FPS = 60;
export const W = 1080;
export const H = 1920;
export const F = 3045; // focal length in px (35 degree vertical field of view)
export const R_KM = 6371;
export const D2R = Math.PI / 180;

export type V3 = [number, number, number];
export type LL = [lon: number, lat: number, alt?: number]; // alt in sphere radii

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mad = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (x: number) => { const c = clamp(x); return c * c * c * (c * (c * 6 - 15) + 10); };
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const sphere = ([lon, lat, alt = 0]: LL): V3 => mul([Math.cos(lat * D2R) * Math.cos(lon * D2R), Math.cos(lat * D2R) * Math.sin(lon * D2R), Math.sin(lat * D2R)], 1 + alt);
export const frameAt = ([lon, lat]: LL) => {
  const a = lon * D2R, b = lat * D2R;
  return {
    up: sphere([lon, lat]),
    east: [-Math.sin(a), Math.cos(a), 0] as V3,
    north: [-Math.sin(b) * Math.cos(a), -Math.sin(b) * Math.sin(a), Math.cos(b)] as V3,
  };
};
/** The same longitude, written within 180 degrees of `ref`, so paths can cross the date line. */
export const nearLon = (lon: number, ref: number) => lon - 360 * Math.round((lon - ref) / 360);

/** Looks at (lon,lat) from ld = ln(distance), tilted from straight down, drawn at screen height cy. */
export type Pose = { lon: number; lat: number; ld: number; tilt: number; bearing: number; cy: number };
export type Cam = { pos: V3; right: V3; up: V3; fwd: V3; cx: number; cy: number; c: number; look: { lon: number; lat: number; d: number } };

export function camera(p: Pose): Cam {
  const g = frameAt([p.lon, p.lat]);
  const b = p.bearing * D2R, t = p.tilt * D2R, d = Math.exp(p.ld);
  const ahead = mad(mul(g.north, Math.cos(b)), g.east, Math.sin(b));
  const right = mad(mul(g.east, Math.cos(b)), g.north, -Math.sin(b));
  const fwd = mad(mul(g.up, -Math.cos(t)), ahead, Math.sin(t));
  const up = mad(mul(ahead, Math.cos(t)), g.up, Math.sin(t));
  // c = |pos|^2 - 1 in double precision; the shader would lose it to rounding
  return { pos: mad(g.up, fwd, -d), right, up, fwd, cx: W / 2, cy: p.cy, c: 2 * d * Math.cos(t) + d * d, look: { lon: p.lon, lat: p.lat, d } };
}
export function project(c: Cam, p: V3) {
  const v = mad(p, c.pos, -1);
  const z = dot(v, c.fwd);
  return { x: c.cx + (F * dot(v, c.right)) / z, y: c.cy - (F * dot(v, c.up)) / z, z, visible: z > 0 && dot(p, c.pos) > 0.9999 };
}
export const pxToUnits = (z: number) => z / F;

/** Closest pose that keeps `pts` inside the screen box [x0, y0, x1, y1]. */
export function fit(pts: LL[], tilt: number, bearing: number, [x0, y0, x1, y1]: [number, number, number, number]): Pose {
  const cy = (y0 + y1) / 2;
  const range = (k: 0 | 1) => { const v = pts.map((p) => p[k]); return [Math.min(...v), Math.max(...v)]; };
  const [lo0, lo1] = range(0), [la0, la1] = range(1);
  const P: Pose = { lon: (lo0 + lo1) / 2, lat: clamp((la0 + la1) / 2, -65, 65), ld: 0, tilt, bearing, cy };
  const span = Math.hypot((lo1 - lo0) * Math.cos(P.lat * D2R), la1 - la0) * D2R;
  const MIN = Math.log(0.004), MAX = Math.log(4.2);
  P.ld = clamp(Math.log((span * F) / (x1 - x0) + 1e-6), MIN, MAX);
  if (span > 1.5) return { ...P, ld: MAX, tilt: 0 }; // about a quarter of the globe: show all of it
  const V = pts.map(sphere);
  for (let n = 0; n < 80; n++) {
    const c = camera(P), q = V.map((v) => project(c, v)).filter((s) => s.z > 0);
    if (!q.length) break;
    const xs = q.map((s) => s.x), ys = q.map((s) => s.y);
    const a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys);
    const deg = Math.exp(P.ld) / F / D2R, B = bearing * D2R;
    const dx = ((a + b) / 2 - (x0 + x1) / 2) * deg, dy = (-((t + u) / 2 - cy) * deg) / Math.cos(tilt * D2R);
    P.lon += ((dx * Math.cos(B) + dy * Math.sin(B)) / Math.cos(P.lat * D2R)) * 0.45;
    P.lat = clamp(P.lat + (dy * Math.cos(B) - dx * Math.sin(B)) * 0.45, -80, 80);
    P.ld = clamp(P.ld + Math.log(Math.max((b - a) / (x1 - x0), (u - t) / (y1 - y0), 0.05)) * 0.45, MIN, MAX);
  }
  return P;
}
