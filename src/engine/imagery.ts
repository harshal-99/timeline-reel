// Chooses and fetches the satellite tiles a reel needs: a sharp patch for each leg's view and a
// coarser one around it for the horizon. Requests show the tile server roughly where the trips
// were, and nothing else.
import { camera, clamp, D2R, dot, F, H, mad, Pose, V3, W } from './math';
import type { Track } from './track';

export type Patch = { key: string; z: number; x0: number; y0: number; nx: number; ny: number; size: number };
const URL_ = (z: number, y: number, x: number) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
export const mercX = (lon: number) => lon / 360 + 0.5;
export const mercY = (lat: number) => 0.5 - Math.atanh(Math.sin(clamp(lat, -85, 85) * D2R)) / (2 * Math.PI);

/** Mercator bounds of the ground seen between two screen rows. */
function footprint(p: Pose, top: number, bottom: number) {
  const c = camera(p), xs: number[] = [], ys: number[] = [];
  for (const sx of [0, W / 2, W]) for (const sy of [top, (top + bottom) / 2, bottom]) {
    let d: V3 = mad(mad(c.fwd, c.right, (sx - c.cx) / F), c.up, (c.cy - sy) / F);
    const n = Math.hypot(...d); d = [d[0] / n, d[1] / n, d[2] / n];
    const b = dot(c.pos, d), disc = b * b - c.c;
    if (disc < 0) continue;
    const q = mad(c.pos, d, c.c / (-b + Math.sqrt(disc)));
    const lon = Math.atan2(q[1], q[0]) / D2R;
    xs.push(mercX(lon - 360 * Math.round((lon - p.lon) / 360))); ys.push(mercY(Math.asin(clamp(q[2], -1, 1)) / D2R));
  }
  return xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : null;
}

/** `lite` halves the image detail, for phones and tablets with little memory to spare. */
export function planPatches(t: Track, lite = false) {
  const patches: Patch[] = [];
  const claim = (p: Pose, dz: number, top: number, bottom: number, maxTiles: number) => {
    const b = footprint(p, top, bottom);
    if (!b) return -1;
    let z = clamp(Math.floor(Math.log2((2 * Math.PI * Math.cos(p.lat * D2R) * F) / (256 * Math.exp(p.ld))) + 0.25) - dz - (lite ? 1 : 0), 0, 14);
    if (z < 5) return -1; // the bundled world image is already as sharp
    for (; z >= 5; z--) {
      const n = 2 ** z, x0 = Math.floor(b.x0 * n), y0 = Math.max(0, Math.floor(b.y0 * n)), nx = Math.ceil(b.x1 * n) - x0, ny = Math.min(n, Math.ceil(b.y1 * n)) - y0;
      if (nx > 16 || ny > 16 || nx * ny > maxTiles) continue;
      const k = patches.findIndex((q) => q.z >= z && q.z <= z + 1 && x0 / n >= q.x0 / q.size - 1e-9 && (x0 + nx) / n <= (q.x0 + q.nx) / q.size + 1e-9 && y0 / n >= q.y0 / q.size - 1e-9 && (y0 + ny) / n <= (q.y0 + q.ny) / q.size + 1e-9);
      if (k >= 0) return k;
      patches.push({ key: `${z}/${x0}/${y0}/${nx}/${ny}`, z, x0, y0, nx, ny, size: n });
      return patches.length - 1;
    }
    return -1;
  };
  const perLeg = t.legPose.map((p) => [claim(p, 0, 330, 1560, 130), claim(p, 2, 40, H, 110)].filter((i) => i >= 0));
  const last = [claim(t.finalPose, 0, 330, 1500, 130), claim(t.finalPose, 2, 60, H, 110)].filter((i) => i >= 0);
  /** Patches to draw at a frame: this leg's and its neighbours', coarse first. */
  const at = (f: number) => {
    let i = t.legAt(f);
    if (i < 0) i = t.segs.length - 1;
    const near = f > t.end - 40 ? [last, perLeg[i]] : [perLeg[i], f < (t.segs[i]?.a ?? 0) + 20 ? perLeg[i - 1] : perLeg[i + 1]];
    return [...new Set(near.flatMap((q) => q ?? []))].sort((a, b) => patches[a].z - patches[b].z);
  };
  return { patches, at };
}
export type Plan = ReturnType<typeof planPatches>;

const CACHE = 'tiles-v1';
async function tile(z: number, y: number, x: number, signal: AbortSignal): Promise<ImageBitmap | null> {
  const url = URL_(z, y, x);
  const store = 'caches' in globalThis ? await caches.open(CACHE).catch(() => null) : null;
  let r = await store?.match(url);
  if (!r) {
    for (let k = 0; k < 3 && !r; k++) {
      try { const q = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (q.ok) r = q; else if (q.status === 404) return null; } catch (e) { if (signal.aborted) throw e; }
      if (!r) await new Promise((ok) => setTimeout(ok, 400 * (k + 1)));
    }
    if (!r) return null;
    await store?.put(url, r.clone()).catch(() => {});
  }
  return createImageBitmap(await r.blob());
}

/** Loads patches in the order they appear in the reel, handing each over as soon as it is whole. */
export async function loadPatches(patches: Patch[], signal: AbortSignal, onPatch: (i: number, img: HTMLCanvasElement) => void, onProgress: (done: number, total: number, failed: number) => void) {
  const total = patches.reduce((s, p) => s + p.nx * p.ny, 0);
  let done = 0, failed = 0, running = 0;
  const wait: (() => void)[] = [];
  const slot = async () => { if (running >= 8) await new Promise<void>((ok) => wait.push(ok)); running++; };
  const free = () => { running--; wait.shift()?.(); };
  for (let i = 0; i < patches.length; i++) {
    const p = patches[i], cv = document.createElement('canvas');
    cv.width = p.nx * 256; cv.height = p.ny * 256;
    const g = cv.getContext('2d')!;
    await Promise.all(Array.from({ length: p.nx * p.ny }, async (_, k) => {
      const x = k % p.nx, y = Math.floor(k / p.nx);
      await slot();
      try {
        if (signal.aborted) return;
        const im = await tile(p.z, p.y0 + y, (((p.x0 + x) % p.size) + p.size) % p.size, signal);
        if (im) { g.drawImage(im, x * 256, y * 256); im.close(); } else failed++;
      } catch { failed++; } finally { free(); }
      done++;
      if (!signal.aborted) onProgress(done, total, failed);
    }));
    if (signal.aborted) return;
    onPatch(i, cv);
  }
}
