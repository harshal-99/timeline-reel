import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Download, Pause, Play, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ExportError, exportVideo, type Progress as Step } from '../engine/export';
import { FPS, H, W } from '../engine/math';
import type { Project } from '../engine/project';
import { Renderer } from '../engine/renderer';
import { renderScore } from '../engine/score';
import { count } from '../count';
import { stayAwake } from './awake';

const clock = (f: number) => { const s = Math.floor(f / FPS); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const STAGE = { images: 'Getting satellite images', music: 'Writing the music', video: 'Drawing every frame', saving: 'Finishing the file' };
/** "About 40 sec left", in steps coarse enough not to flicker. */
const left = (s: number) => s > 90 ? `About ${Math.round(s / 60)} min left` : s > 55 ? 'About 1 min left' : s > 5 ? `About ${Math.ceil(s / 5) * 5} sec left` : 'Almost done';

/** Covers the picture while a video is being made, so slow-moving frames aren't taken for a stuck player. */
const Making: React.FC<{ p: Step; eta: string; small: boolean }> = ({ p, eta, small }) => {
  const known = p.stage === 'video' || p.stage === 'saving', pct = Math.round(p.done * 100), round = 2 * Math.PI * 44;
  return (
    <div data-making className="absolute inset-0 grid place-content-center justify-items-center gap-5 bg-background/92 p-4 text-center">
      <div role="progressbar" aria-label="Making your video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? pct : undefined} aria-valuetext={known ? undefined : STAGE[p.stage]} className={`relative grid place-items-center ${small ? 'size-20' : 'size-32'}`}>
        <svg viewBox="0 0 100 100" aria-hidden className={`absolute inset-0 -rotate-90 ${known ? '' : 'animate-spin'}`}>
          <circle cx="50" cy="50" r="44" fill="none" strokeWidth="7" className="stroke-foreground/15" />
          <circle cx="50" cy="50" r="44" fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-primary" strokeDasharray={round} strokeDashoffset={round * (known ? 1 - Math.max(0.01, p.done) : 0.75)} />
        </svg>
        {known ? <span className={`font-bold tabular-nums ${small ? 'text-lg' : 'text-3xl'}`}>{pct}%</span> : <Clapperboard aria-hidden className={small ? 'size-6' : 'size-9'} />}
      </div>
      {small ? null : <div><p className="text-xl font-bold">Making your video</p><p className="mt-1 text-foreground/85">{eta || STAGE[p.stage]}</p></div>}
    </div>
  );
};
/** Show a leg of a trip; `wait` means an edit is on its way and it applies to the reel after that. */
export type Jump = { id: string; leg: number; wait: boolean };
type Made = { url: string; file: File };

export const Preview: React.FC<{ project: Project; jump: Jump | null; onExporting: (on: boolean) => void }> = ({ project, jump, onExporting }) => {
  const canvas = useRef<HTMLCanvasElement>(null), r = useRef<Renderer | null>(null);
  const frame = useRef(0), dirty = useRef(true), busy = useRef(false);
  const run = useRef<{ from: number; at: number; now: () => number; stop: () => void } | null>(null); // playback clock
  const goTo = useRef<Jump | null>(null);
  const audio = useRef<{ ctx: AudioContext; score?: Promise<AudioBuffer> } | null>(null);
  const [, tick] = useState(0);
  const [ready, setReady] = useState(false), [playing, setPlaying] = useState(false), [error, setError] = useState('');
  const [music, setMusic] = useState(true);
  const [load, setLoad] = useState({ done: 0, total: 1, failed: 0 });
  const [job, setJob] = useState<{ p: Step; eta: string; ctl: AbortController } | null>(null), [made, setMade] = useState<Made | null>(null), [fail, setFail] = useState('');

  // On an upright phone the video fills the screen, then shrinks to a pinned strip once scrolled past.
  // The slot keeps the full height, so nothing below it moves when that happens.
  const slot = useRef<HTMLDivElement>(null), [small, setSmall] = useState(0);
  useEffect(() => {
    const upright = matchMedia('(max-width: 767px) and (orientation: portrait)');
    const look = () => {
      const h = slot.current?.offsetHeight ?? 0, strip = Math.max(innerHeight * 0.3, 208) + 25;
      setSmall(upright.matches && scrollY > h - strip ? h : 0);
    };
    let width = innerWidth;
    const turn = () => { if (innerWidth !== width) { width = innerWidth; setSmall(0); requestAnimationFrame(look); } };
    addEventListener('scroll', look, { passive: true }); addEventListener('resize', turn);
    return () => { removeEventListener('scroll', look); removeEventListener('resize', turn); };
  }, []);

  const pause = useCallback(() => { run.current?.stop(); run.current = null; setPlaying(false); }, []);

  useEffect(() => {
    let dead = false, raf = 0;
    Renderer.create().then((x) => {
      if (dead) return x.dispose();
      r.current = x;
      x.onReady = () => { dirty.current = true; };
      x.onLoad = (done, total, failed) => setLoad({ done, total, failed });
      setReady(true);
    }).catch((e) => { console.error(e); setError(e instanceof Error ? e.message : 'The preview could not start.'); });
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const x = r.current, g = canvas.current?.getContext('2d');
      if (!x?.track || !g || busy.current) return;
      if (run.current) {
        frame.current = run.current.from + (run.current.now() - run.current.at) * FPS;
        if (frame.current >= x.track.duration - 1) { frame.current = x.track.duration - 1; pause(); }
        dirty.current = true;
      }
      if (!dirty.current) return;
      dirty.current = false;
      x.draw(g, frame.current);
      tick((n) => n + 1);
    };
    raf = requestAnimationFrame(loop);
    return () => { dead = true; cancelAnimationFrame(raf); run.current?.stop(); void audio.current?.ctx.close(); audio.current = null; r.current?.dispose(); r.current = null; };
  }, [pause]);

  const missing = load.done === load.total && load.failed > 0;
  useEffect(() => { if (missing) count('images-failed'); }, [missing]);

  const seek = (f: number) => { frame.current = f; dirty.current = true; };
  const show = (j: Jump) => {
    const own = r.current?.track?.segs.filter((q) => q.leg.tripId === j.id) ?? [], s = own[Math.min(j.leg, own.length - 1)];
    if (s) seek(Math.round(s.a + (s.b - s.a) * 0.6));
  };
  useEffect(() => {
    if (!jump) return;
    pause();
    if (jump.wait) goTo.current = jump; else show(jump);
  }, [jump, pause]); // eslint-disable-line react-hooks/exhaustive-deps

  // typing in a field shouldn't rebuild the whole reel on every key
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => {
      pause();
      r.current?.setProject(project);
      if (audio.current) audio.current.score = undefined; // the swells follow the cuts
      setMade((m) => { if (m) URL.revokeObjectURL(m.url); return null; });
      frame.current = Math.min(frame.current, (r.current?.track.duration ?? 1) - 1);
      if (goTo.current) { show(goTo.current); goTo.current = null; }
      dirty.current = true;
    }, r.current?.track ? 250 : 0);
    return () => clearTimeout(id);
  }, [project, ready, pause]);

  const t = r.current?.track, total = t?.duration ?? 1, loading = load.done < load.total;
  const play = async () => {
    if (!t || job) return;
    if (run.current) return pause();
    if (frame.current >= total - 2) frame.current = 0;
    const from = frame.current;
    setPlaying(true);
    const silent = { from, at: performance.now() / 1000, now: () => performance.now() / 1000, stop: () => {} };
    run.current = silent;
    if (!music) return;
    try {
      const a = (audio.current ??= { ctx: new AudioContext() });
      void a.ctx.resume();
      const buf = await (a.score ??= renderScore(t));
      if (run.current !== silent) return; // paused or moved on meanwhile
      const src = a.ctx.createBufferSource(), at = frame.current;
      src.buffer = buf; src.connect(a.ctx.destination); src.start(0, at / FPS);
      run.current = { from: at, at: a.ctx.currentTime, now: () => a.ctx.currentTime, stop: () => src.stop() };
    } catch (e) { console.warn('Playing without music', e); }
  };

  const make = async () => {
    const x = r.current, c = canvas.current;
    if (!x || !c || job) return;
    pause(); setFail(''); if (made) URL.revokeObjectURL(made.url); setMade(null);
    const ctl = new AbortController(), back = frame.current, sleep = stayAwake();
    busy.current = true; onExporting(true); setJob({ p: { stage: 'images', done: 0 }, eta: '', ctl });
    count('video-started');
    let from = 0; // when the first frame was drawn
    try {
      const blob = await exportVideo(x, c, { music, signal: ctl.signal, onProgress: (p) => {
        const now = performance.now();
        if (p.stage === 'video') from ||= now;
        const spent = (now - from) / 1000; // the first moments are too uneven to judge by
        setJob({ p, ctl, eta: p.stage === 'video' && p.done > 0.02 && spent > 1.5 ? left(spent / p.done - spent) : '' });
      } });
      const name = `${project.title.join(' ').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'timeline-reel'}.mp4`;
      setMade({ url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'video/mp4' }) });
      count('video-finished');
    } catch (e) {
      if (!ctl.signal.aborted) { count('video-failed'); console.error(e); setFail(e instanceof ExportError ? e.message : 'The video couldn’t be finished. Close other tabs and try again.'); }
    } finally { sleep(); busy.current = false; onExporting(false); setJob(null); seek(back); }
  };
  const canShare = !!made && !!navigator.canShare?.({ files: [made.file] }) && matchMedia('(pointer: coarse)').matches;

  // Safari sizes auto grid columns from the canvas's own 1080 px, so side-by-side layouts spell the
  // column width out (it matches the video box) and the canvas is taken out of the flow.
  const side = 'max-md:grid max-md:content-start max-md:gap-x-4 max-md:gap-y-1.5';
  return (
    <div ref={slot} className="md:contents" style={small ? { height: small } : undefined}>
    <aside aria-label="Video preview" data-preview={small ? 'small' : 'full'} className={`flex min-h-0 flex-col items-center gap-3 p-5 max-md:bg-background max-md:p-3 md:justify-center-safe md:overflow-y-auto ${small
      ? `fixed inset-x-0 top-0 z-10 border-b ${side} max-md:grid-cols-[calc(max(30svh,13rem)*9/16)_minmax(0,1fr)]`
      : 'max-md:landscape:grid max-md:landscape:grid-cols-[calc((100svh-1.5rem)*9/16)_minmax(0,1fr)] max-md:landscape:content-center max-md:landscape:gap-x-5'}`}>
      <div className={`relative aspect-[9/16] max-w-full shrink-0 overflow-hidden rounded-2xl bg-[#030614] md:h-[min(calc(100dvh-190px),calc((100vw*0.45-40px)*16/9))] md:min-h-72 lg:h-[calc(100dvh-190px)] ${small
        ? 'row-span-4 h-[30svh] min-h-52'
        : 'max-md:portrait:h-[min(calc(100svh-14.5rem),calc((100vw-1.5rem)*16/9))] max-md:portrait:min-h-72 max-md:landscape:row-span-4 max-md:landscape:h-[calc(100svh-1.5rem)]'}`}>
        <canvas ref={canvas} width={W} height={H} role="img" aria-label={`Preview of your video: ${project.title.join(' ')}`} className="absolute inset-0 block size-full cursor-pointer" onClick={() => void play()} />
        {error || !ready ? <p className="absolute inset-0 grid place-items-center p-6 text-center text-muted-foreground">{error || 'Loading the globe…'}</p> : null}
        {job ? <Making p={job.p} eta={job.eta} small={!!small} /> : null}
      </div>
      <div className={`flex min-h-9 w-full max-w-md items-center gap-3 ${small ? 'flex-wrap gap-y-0' : ''}`}>
        {job ? (
          <>
            {small ? <p className="w-full font-bold">Making your video</p> : null}
            <Button variant="outline" className={small ? '' : 'mx-auto max-md:landscape:mx-0'} onClick={() => job.ctl.abort()}>Cancel</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" size="icon-lg" aria-label={playing ? 'Pause' : 'Play'} onClick={() => void play()} disabled={!t}>{playing ? <Pause /> : <Play />}</Button>
            <Slider aria-label="Position in video" valueText={`${clock(frame.current)} of ${clock(total)}`} className="flex-1" min={0} max={total - 1} value={[Math.floor(frame.current)]} onValueChange={([v]) => { pause(); seek(v); }} />
            <span className={`text-sm whitespace-nowrap text-muted-foreground tabular-nums ${small ? 'w-full' : ''}`}>{clock(frame.current)} / {clock(total)}</span>
          </>
        )}
      </div>
      <div className={`flex min-h-10 items-center gap-4 ${job ? (small ? 'hidden' : 'invisible') : ''} max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-1.5 ${small ? '' : 'max-md:portrait:justify-center'}`}>
        <Label className="gap-2"><Switch checked={music} disabled={!!job} onCheckedChange={(v) => { pause(); setMusic(v); setMade(null); }} />Music</Label>
        {made ? (
          <>
            {canShare ? <Button size="lg" onClick={() => void navigator.share({ files: [made.file] }).catch(() => {})}><Share2 />Share</Button> : null}
            <Button size="lg" variant={canShare ? 'secondary' : 'default'} asChild><a data-download href={made.url} download={made.file.name}><Download />Download MP4</a></Button>
            <span className="text-sm text-muted-foreground">{Math.round(made.file.size / 1e6)} MB</span>
          </>
        ) : <Button data-make size="lg" onClick={() => void make()} disabled={!t?.segs.length || !!job}><Clapperboard />Make video</Button>}
      </div>
      <p className={`min-h-5 text-center text-sm max-md:landscape:text-left ${small ? 'text-left' : ''} ${fail ? 'text-destructive' : 'text-muted-foreground'}`} role={fail ? 'alert' : undefined}>
        {fail ? fail
          : job ? `${small && job.eta ? `${job.eta}. ` : ''}Keep this page open. You can watch it when it’s done.`
          : made ? 'Your video is ready.'
          : loading ? `Loading satellite images, ${Math.round((load.done / load.total) * 100)}%`
          : load.failed ? `${load.failed} map image${load.failed === 1 ? '' : 's'} didn’t load, so some ground may look soft. Reload to try again.` : ''}
      </p>
      {/* said aloud in quarters, so a screen reader isn't read every percent */}
      <p role="status" className="sr-only">{job ? `Making your video. ${STAGE[job.p.stage]}${job.p.stage === 'video' && job.p.done >= 0.25 ? `, ${Math.floor(job.p.done * 4) * 25}%` : ''}` : made ? 'Your video is ready to download.' : ''}</p>
    </aside>
    </div>
  );
};
