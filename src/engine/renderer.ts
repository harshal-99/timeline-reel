// Draws any frame of a reel onto one canvas. Preview uses it now; export will read the same canvas.
import { Globe } from './globe';
import { loadPatches, mercX, mercY, Plan, planPatches } from './imagery';
import { H, W } from './math';
import { drawOverlay } from './overlay';
import type { Project } from './project';
import { drawScrims, drawText } from './text';
import { buildTrack, IsSea, Track } from './track';

/** Reads open water off the world image, where the sea is clearly bluer than it is red. */
function seaMask(world: HTMLImageElement): IsSea {
  const n = world.naturalWidth, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(world, 0, 0);
  const d = g.getImageData(0, 0, n, n).data;
  return (lon, lat) => {
    const x = Math.floor((((mercX(lon) % 1) + 1) % 1) * n), i = (Math.floor(mercY(lat) * n) * n + x) * 4;
    return d[i + 2] - d[i] > 18;
  };
}

const lite = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 1100;

export class Renderer {
  track!: Track;
  onLoad: (done: number, total: number, failed: number) => void = () => {};
  onReady: () => void = () => {}; // new imagery arrived; the current frame should be redrawn
  private plan!: Plan;
  private images: (HTMLCanvasElement | undefined)[] = [];
  private kept = new Map<string, HTMLCanvasElement>();
  private abort?: AbortController;
  private loading: Promise<void> = Promise.resolve();

  private constructor(private globe: Globe, private isSea: IsSea) {}
  static async create() {
    const world = new Image();
    world.src = `${import.meta.env.BASE_URL}imagery/world.jpg`;
    await Promise.all([world.decode(), ...['800 condensed 100px', '700 40px', '600 40px', '500 20px'].map((f) => document.fonts.load(`${f} "Bricolage Grotesque Variable"`))]);
    return new Renderer(new Globe(world), seaMask(world));
  }
  setProject(p: Project) {
    this.abort?.abort();
    this.track = buildTrack(p, this.isSea);
    this.plan = planPatches(this.track, lite);
    const { patches } = this.plan, keep = new Map<string, HTMLCanvasElement>();
    this.images = patches.map((q) => { const im = this.kept.get(q.key); if (im) keep.set(q.key, im); return im; });
    this.kept = keep;
    const missing = patches.map((q, i) => ({ q, i })).filter(({ i }) => !this.images[i]);
    const ctl = (this.abort = new AbortController());
    if (!missing.length) { this.loading = Promise.resolve(); return this.onLoad(1, 1, 0); }
    this.loading = loadPatches(missing.map((m) => m.q), ctl.signal, (k, im) => {
      this.images[missing[k].i] = im; this.kept.set(missing[k].q.key, im); this.onReady();
    }, (...a) => this.onLoad(...a));
  }
  /** Resolves once every satellite image for the current reel is in place. */
  async whenLoaded(signal: AbortSignal) {
    let p;
    do { p = this.loading; await Promise.race([p, new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }))]); } while (p !== this.loading);
  }
  draw(g: CanvasRenderingContext2D, f: number) {
    const cam = this.track.cameraAt(f);
    const layers = this.plan.at(f).flatMap((i) => { const img = this.images[i]; return img ? [{ patch: this.plan.patches[i], img }] : []; });
    this.globe.draw(cam, layers);
    g.clearRect(0, 0, W, H);
    g.drawImage(this.globe.canvas, 0, 0);
    drawScrims(g, this.track, f);
    drawOverlay(g, this.track, cam, f);
    drawText(g, this.track, cam, f);
  }
  dispose() { this.abort?.abort(); this.globe.dispose(); }
}
