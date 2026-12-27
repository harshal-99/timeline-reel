import { ArrowLeft, ChevronDown, Lock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { TooltipProvider } from '@/components/ui/tooltip';
import * as E from '../edits';
import { detect } from '../timeline/detect';
import type { Gazetteer } from '../timeline/geo';
import type { Timeline } from '../timeline/parse';
import { SITE } from '../landing/content';
import { AddTrip } from './AddTrip';
import { DatePicker } from './DatePicker';
import { PlacePicker } from './PlacePicker';
import { Preview } from './Preview';
import { TripEditor } from './TripEditor';

const fmt = (x: number) => Math.round(x).toLocaleString('en-IN');
const day = (t: number) => Math.floor(t / 864e5) * 864e5;

export function Editor({ tl, gaz, name, onClose }: { tl: Timeline; gaz: Gazetteer; name: string; onClose: () => void }) {
  const [awayKm, setAway] = useState(25), [slide, setSlide] = useState(25);
  const [home, setHome] = useState<{ lat: number; lon: number }>();
  const all = useMemo(() => detect(tl, gaz, { awayKm, home }), [tl, gaz, awayKm, home]);
  const [e, setE] = useState<E.Edits>(() => { const x = { ...E.NO_EDITS, range: E.openingRange(all) }; return { ...x, on: E.pickTrips(E.listTrips(all, x)) }; });
  const d = useMemo(() => E.inRange(all, e.range), [all, e.range]);
  const homes = d.homes;
  const [open, setOpen] = useState<string | null>(null);
  const [jump, setJump] = useState<{ id: string; leg: number; wait: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => { top.current?.focus({ preventScroll: true }); document.title = 'Your trips | Timeline Reel'; return () => { document.title = SITE.title; }; }, []);
  const set = (x: Partial<E.Edits>) => setE((p) => ({ ...p, ...x }));

  const trips = E.listTrips(d, e), on = trips.filter((t) => e.on.has(t.id));
  const project = useMemo(() => E.buildProject(d, e), [d, e]);
  // places from the trips in view, for quick picking
  const nearby = useMemo(() => [...new Set([d.home.id, ...trips.flatMap(E.stopsOf)])].map((id) => E.placeOf(d, e, id)), [d, e]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = e.title ?? E.autoTitle(d, on, e.range);

  // a new date range or a new idea of "away" finds different trips, so choose the selection afresh
  const redo = (km: number, h = home) => { setAway(km); setSlide(km); setHome(h); setE((p) => ({ ...p, on: E.pickTrips(E.listTrips(detect(tl, gaz, { awayKm: km, home: h }), p)) })); };
  const setRange = (range: E.Range | null) => setE((p) => { const n = { ...p, range }; return { ...n, on: E.pickTrips(E.listTrips(all, n)) }; });

  const whole = { from: day(d.first), to: day(d.last) };
  const years = Array.from({ length: new Date(whole.to).getUTCFullYear() - new Date(whole.from).getUTCFullYear() + 1 }, (_, i) => new Date(whole.to).getUTCFullYear() - i);
  const same = (a: E.Range | null, b: E.Range | null) => a?.from === b?.from && a?.to === b?.to;
  const presets = [{ text: 'Everything', on: !e.range, pick: () => setRange(null) }, ...years.map((y) => ({ text: `${y}`, on: same(e.range, E.yearRange(y)), pick: () => setRange(E.yearRange(y)) }))];
  const yearOf = years.find((y) => same(e.range, E.yearRange(y)));

  return (
    <TooltipProvider delayDuration={300}>
      <div className="mx-auto md:grid md:h-dvh md:grid-cols-[45%_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,40rem)] 2xl:max-w-[1900px] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,48rem)]">
        <Preview project={project} jump={jump} onExporting={setExporting} />
        <main inert={exporting} className={`grid content-start gap-8 bg-card px-7 pt-5 pb-16 transition-opacity md:overflow-y-auto max-lg:px-5 ${exporting ? 'opacity-50' : ''}`}>
          <header className="flex items-center justify-between gap-4">
            <Button variant="ghost" className="-ml-2" onClick={onClose}><ArrowLeft />Back</Button>
            <span className="truncate text-sm text-muted-foreground">{name}</span>
          </header>
          <div>
            <h1 ref={top} tabIndex={-1} className="display text-4xl outline-none">Your trips</h1>
            <p className="mt-2 flex items-start gap-2 text-sm"><Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />Your file, places and dates stay on this device. Only satellite images are downloaded.</p>
          </div>

          <section className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label>Dates</Label>
                <DatePicker label="Dates in the video" months={window.innerWidth > 900 ? 2 : 1} bounds={whole} value={e.range ?? whole} presets={presets} onChange={setRange}
                  text={e.range ? (yearOf ? `All of ${yearOf}` : E.dayLabel(e.range.from, e.range.to)) : `Everything, ${E.dayLabel(whole.from, whole.to)}`} />
              </div>
              <div className="grid gap-1.5"><Label>Home</Label>
                <PlacePicker gaz={gaz} label="Home" value={E.nameOf(d, e, d.home.id)} suggestions={homes} onPick={(p) => redo(awayKm, p)} />
              </div>
            </div>
            <div className="grid gap-3"><Label id="away">Count a trip when it goes {slide} km or more from home</Label>
              <Slider aria-labelledby="away" valueText={`${slide} km`} min={10} max={200} step={5} value={[slide]} onValueChange={([v]) => setSlide(v)} onValueCommit={([v]) => redo(v)} />
            </div>
          </section>

          <section className="grid gap-1.5">
            <Label htmlFor="title-1">Title</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input id="title-1" aria-label="Title, first line" className="font-bold" value={title[0]} maxLength={40} onChange={(ev) => set({ title: [ev.target.value, title[1]] })} />
              <Input aria-label="Title, second line" className="font-bold text-primary" value={title[1]} maxLength={40} onChange={(ev) => set({ title: [title[0], ev.target.value] })} />
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold">Trips <span className="ml-1 text-sm font-normal text-muted-foreground">{on.length} of {trips.length} in the video</span></h2>
              <AddTrip home={{ ...d.home, name: E.nameOf(d, e, d.home.id) }} gaz={gaz} onAdd={(t, p) => {
                // widen the dates if the new trip falls outside them, so it doesn't vanish
                const r = e.range && (t.start < e.range.from || t.end > e.range.to + 864e5) ? { from: Math.min(e.range.from, t.start), to: Math.max(e.range.to, t.end) } : e.range;
                set({ range: r, trips: { ...e.trips, [t.id]: t }, places: { ...e.places, [p.id]: p }, on: new Set([...e.on, t.id]) }); setOpen(t.id); setJump({ id: t.id, leg: 0, wait: true });
              }} />
            </div>
            {!trips.length ? <p className="rounded-lg bg-muted p-4 text-muted-foreground">No trips found. Try wider dates, a shorter distance, or a different home.</p> : null}
            <ul className="divide-y border-y">
              {trips.map((t) => {
                const legs = E.shownLegs(t, d.home.id, e), used = e.on.has(t.id), isOpen = open === t.id;
                const route = legs.length ? [legs[0].from, ...legs.map((l) => l.to)].map((id) => E.nameOf(d, e, id)).join(' → ') : 'Every stop is hidden';
                const flags = t.flags;
                return (
                  <li key={t.id}>
                    <div className="flex items-start gap-3.5">
                      <Checkbox className="mt-4 size-5" checked={used} aria-label={`Include ${route}`} onCheckedChange={() => { const s = new Set(e.on); if (!s.delete(t.id)) s.add(t.id); set({ on: s }); }} />
                      <button className={`flex min-w-0 flex-1 items-center gap-3 rounded-md py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${used ? '' : 'opacity-50'}`} aria-expanded={isOpen}
                        onClick={() => { setOpen(isOpen ? null : t.id); if (!isOpen) setJump({ id: t.id, leg: 0, wait: false }); }}>
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span className="font-semibold [overflow-wrap:anywhere]">{route}</span>
                          <span className="text-sm text-muted-foreground">{t.dates}, {fmt(legs.reduce((s, l) => s + l.km, 0))} km{t.state === 'edited' ? ', edited' : t.state === 'added' ? ', added by you' : ''}</span>
                        </span>
                        {flags.length ? <Badge variant="outline" className="border-primary/50 text-primary">{flags.length} to check</Badge> : null}
                        <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                    {isOpen ? <TripEditor d={d} e={e} trip={t} gaz={gaz} flags={flags} nearby={nearby} set={set} onShow={(leg) => setJump({ id: t.id, leg, wait: true })} onRemove={() => { const { [t.id]: _, ...rest } = e.trips; set({ trips: rest }); }} /> : null}
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">Stops are drawn at the centre of the nearest town, never at an address.</p>
          </section>
        </main>
      </div>
    </TooltipProvider>
  );
}
