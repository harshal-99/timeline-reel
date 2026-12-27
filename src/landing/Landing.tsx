import { Check, Lock, Pause, Play, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MODES } from '../ui/ModeSelect';
import { EXPORT_STEPS, FAQ, PRIVACY, SITE, Stop, STOPS, TRIPS } from './content';
import type { Scene } from './scene';

type Props = { busy: boolean; error: string; onFile: (f: File) => void; onSample: () => void };

export function Landing({ busy, error, onFile, onSample }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), labels = useRef({} as Record<Stop, HTMLElement | null>), scene = useRef<Scene | null>(null);
  const stages = useRef<(HTMLElement | null)[]>([]), panel = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [on, setOn] = useState(() => TRIPS.map(() => true)), [paused, setPaused] = useState(false), [over, setOver] = useState(false), [flat, setFlat] = useState(false);

  useEffect(() => {
    let dead = false;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) setPaused(true);
    // where the page is between stage centres: 0, 1.4, 3…
    const track = () => {
      const mid = innerHeight / 2, c = stages.current.map((s) => { const r = s!.getBoundingClientRect(); return r.top + r.height / 2; });
      let t = 0;
      for (let i = 0; i < c.length - 1; i++) if (mid > c[i]) t = i + Math.min(1, (mid - c[i]) / (c[i + 1] - c[i]));
      scene.current?.setScroll(t);
      const p = panel.current!.getBoundingClientRect(); scene.current?.setHidden(p.top <= 0 && p.bottom >= innerHeight);
    };
    void import('./scene').then(({ createScene }) => {
      if (dead || !canvas.current) return;
      try { scene.current = createScene({ canvas: canvas.current, labels: labels.current, still, base: import.meta.env.BASE_URL }); track(); } catch (e) { console.warn('No 3D scene', e); setFlat(true); }
    }).catch(() => setFlat(true));
    addEventListener('scroll', track, { passive: true }); addEventListener('resize', track);
    return () => { dead = true; removeEventListener('scroll', track); removeEventListener('resize', track); scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { scene.current?.setTrips(on); }, [on]);

  // a file can be dropped anywhere on the page
  useEffect(() => {
    const has = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); const f = e.dataTransfer!.files[0]; if (f) onFile(f); };
    addEventListener('dragover', enter); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', enter); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [onFile]);

  const stage = (i: number) => (el: HTMLElement | null) => { stages.current[i] = el; };
  const choose = (where: string) => (
    <div className={`grid gap-3 ${where === 'end' ? 'justify-items-center' : 'justify-items-start'}`}>
      <div className={`flex flex-wrap gap-2.5 ${where === 'end' ? 'justify-center' : ''}`}>
        <Button size="lg" className="h-12 px-4 sm:px-6 text-base font-bold" disabled={busy} onClick={() => input.current?.click()} aria-describedby={`${where}-private`}><Upload />{busy ? 'Opening…' : 'Choose Timeline.json'}</Button>
        <Button size="lg" variant="outline" className="h-12 bg-background/60 px-4 sm:px-6 text-base" disabled={busy} onClick={onSample}>Try a sample</Button>
      </div>
      {error ? <p role="alert" className="max-w-md font-medium text-destructive">{error}</p> : null}
      <p id={`${where}-private`} className="flex max-w-md items-start gap-2 text-foreground"><Lock aria-hidden className="mt-1 size-4 shrink-0 text-primary" />Your timeline stays on this device. It is never uploaded.</p>
    </div>
  );
  // text beside the scene on wide screens, under it on narrow ones
  const step = 'relative z-10 mx-auto flex min-h-svh w-full max-w-[1500px] items-end px-5 pt-[44svh] pb-20 sm:px-8 md:items-center md:py-20 lg:px-14';
  // no backdrop blur anywhere over the live globe: Chrome sometimes drops the whole page for a frame, which looks like flashing
  const card = 'w-full rounded-2xl border bg-background/90 p-6 md:w-[46%] md:max-w-[34rem] md:p-8';

  return (
    <div className="relative overflow-x-clip">
      <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-4 py-2 font-bold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <input ref={input} type="file" accept=".json,application/json" className="hidden" aria-label="Timeline file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
      <div aria-hidden className={`pointer-events-none fixed inset-0 ${flat ? 'bg-[radial-gradient(circle_at_75%_55%,#1b3f9a_0,#0b1636_32%,transparent_60%)]' : ''}`}>
        <canvas ref={canvas} className="size-full" />
        {(Object.keys(STOPS) as Stop[]).map((id) => (
          <span key={id} ref={(el) => { labels.current[id] = el; }} className="absolute top-0 left-0 opacity-0">
            <span className={`display absolute text-lg ${id === 'lisbon' || id === 'lagos' ? 'right-4 -top-3' : id === 'evora' || id === 'seville' ? 'left-4 -top-3' : 'bottom-3 left-0 -translate-x-1/2'} whitespace-nowrap [text-shadow:0_1px_10px_#000,0_0_3px_#000] md:text-2xl`}>{STOPS[id].name}</span>
          </span>
        ))}
      </div>

      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-[1500px] items-center justify-between px-5 py-5 sm:px-8 lg:px-14">
        <span className="display text-2xl">{SITE.name}</span>
        <nav aria-label="Main"><Button variant="ghost" asChild><a href="#how">How it works</a></Button></nav>
      </header>

      <main id="main">
        <section ref={stage(0)} className="relative z-10 mx-auto flex min-h-svh w-full max-w-[1500px] items-start px-5 pt-24 pb-[46svh] sm:px-8 md:items-center md:py-24 lg:px-14">
          <div aria-hidden className="absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2 bg-[linear-gradient(to_bottom,var(--background)_40%,transparent_68%)] opacity-90 md:bg-[linear-gradient(to_right,var(--background)_15%,transparent_58%)] md:opacity-80" />
          <div className="grid gap-6 md:w-[50%]">
            <h1 className="display text-[clamp(3.4rem,8.2vw,8rem)]">Your year, <span className="text-primary">on a globe</span></h1>
            <p className="max-w-[34ch] text-lg text-foreground/85 md:text-xl">Turn your Google Maps Timeline into a video of every trip you took.</p>
            {choose('top')}
          </div>
        </section>

        <div id="how">
          <section ref={stage(1)} aria-labelledby="s1" className={step}>
            <div className={card}>
              <h2 id="s1" className="display text-4xl md:text-5xl">1. Export your timeline</h2>
              <p className="mt-4 text-foreground/85">Your phone keeps a record of where you’ve been. You can save it as a file.</p>
              <Tabs defaultValue="iphone" className="mt-5">
                <TabsList><TabsTrigger value="iphone">iPhone</TabsTrigger><TabsTrigger value="android">Android</TabsTrigger></TabsList>
                {(['iphone', 'android'] as const).map((k) => (
                  <TabsContent key={k} value={k}><ol className="mt-3 grid list-decimal gap-2 pl-5 marker:font-bold marker:text-primary">{EXPORT_STEPS[k].map((s) => <li key={s} className="pl-1">{s}</li>)}</ol></TabsContent>
                ))}
              </Tabs>
            </div>
          </section>

          <section ref={stage(2)} aria-labelledby="s2" className={step}>
            <div className={card}>
              <h2 id="s2" className="display text-4xl md:text-5xl">2. Check your trips</h2>
              <p className="mt-4 text-foreground/85">Pick your dates and the app finds the trips in them. Change any place, date or transport, or add a trip your phone missed.</p>
              <fieldset className="mt-5">
                <legend className="mb-2 font-semibold">Try it: turn a trip off</legend>
                <ul className="divide-y rounded-xl border bg-card">
                  {TRIPS.map((t, i) => (
                    <li key={t.route}>
                      <Label htmlFor={`demo-${i}`} className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 text-base font-normal">
                        <Checkbox id={`demo-${i}`} className="size-5" checked={on[i]} onCheckedChange={(v) => setOn(on.map((x, k) => (k === i ? !!v : x)))} />
                        <span className={`flex-1 font-semibold ${on[i] ? '' : 'opacity-50'}`}>{t.route}</span>
                        <span className="flex gap-1.5 text-muted-foreground">{[...new Set(t.legs.map((l) => l[2]))].map((m) => { const { Icon, text } = MODES[m]; return <Icon key={m} role="img" aria-label={text} className="size-4" />; })}</span>
                        <span className="text-sm text-muted-foreground max-sm:hidden">{t.dates}</span>
                      </Label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            </div>
          </section>

          <section ref={stage(3)} aria-labelledby="s3" className={step}>
            <div className={card}>
              <h2 id="s3" className="display text-4xl md:text-5xl">3. Download your video</h2>
              <p className="mt-4 text-foreground/85">Your own browser makes the video, so there’s no queue and no sign-up. The one playing here came from the sample.</p>
              <ul className="mt-5 grid gap-2.5">
                {['Upright MP4 for Reels, Shorts and TikTok', 'Full HD at 60 frames a second', 'With music, or silent so you can add your own'].map((x) => <li key={x} className="flex items-start gap-3"><Check aria-hidden className="mt-1 size-4 shrink-0 text-primary" />{x}</li>)}
              </ul>
            </div>
          </section>
        </div>

        <div ref={panel} className="relative z-10 border-t bg-background">
          <section aria-labelledby="privacy" className="mx-auto max-w-[1500px] px-5 py-20 sm:px-8 md:py-28 lg:px-14">
            <h2 id="privacy" className="display max-w-[16ch] text-5xl md:text-7xl">Your history stays with you</h2>
            <dl className="mt-12 grid gap-x-14 gap-y-9 md:grid-cols-2">
              {PRIVACY.map((p) => <div key={p.title}><dt className="text-xl font-bold">{p.title}</dt><dd className="mt-2 max-w-[56ch] text-foreground/80">{p.text}</dd></div>)}
            </dl>
          </section>
          <section aria-labelledby="faq" className="mx-auto max-w-[1500px] px-5 pb-20 sm:px-8 md:pb-28 lg:px-14">
            <h2 id="faq" className="display text-4xl md:text-5xl">Questions</h2>
            <div className="mt-8 divide-y border-y">
              {FAQ.map((f) => <div key={f.q} className="grid gap-2 py-6 md:grid-cols-[1fr_1.5fr] md:gap-14"><h3 className="text-lg font-bold">{f.q}</h3><p className="max-w-[64ch] text-foreground/80">{f.a}</p></div>)}
            </div>
          </section>
        </div>

        <section ref={stage(4)} aria-labelledby="go" className="relative z-10 flex min-h-svh flex-col items-center px-5 pt-[14svh] pb-10">
          <div className="grid justify-items-center gap-7">
            <h2 id="go" className="display text-center text-5xl md:text-7xl">Where did you go?</h2>
            {choose('end')}
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t bg-background/92 px-5 py-6 text-sm text-muted-foreground">
        <p className="mx-auto max-w-[90ch] text-center">Imagery: NASA Blue Marble; <a className="underline" href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2016 and 2017. Place names: GeoNames. Not affiliated with Google.</p>
      </footer>

      {!flat ? <Button variant="outline" size="icon-lg" className="fixed right-4 bottom-4 z-30 max-md:top-20 max-md:bottom-auto bg-background/85" aria-label={paused ? 'Play animation' : 'Pause animation'} onClick={() => { scene.current?.setPaused(!paused); setPaused(!paused); }}>{paused ? <Play /> : <Pause />}</Button> : null}
      {over ? <div className="fixed inset-0 z-50 grid place-items-center border-4 border-dashed border-primary bg-background/85"><p className="display text-center text-5xl">Drop it to open it here.<br /><span className="font-sans text-xl font-normal tracking-normal text-foreground/80" style={{ fontStretch: '100%' }}>It stays on this device.</span></p></div> : null}
    </div>
  );
}
