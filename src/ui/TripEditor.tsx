import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import * as E from '../edits';
import type { Detection, Flag, Place } from '../timeline/detect';
import type { Gazetteer } from '../timeline/geo';
import { DatePicker } from './DatePicker';
import { ModeSelect } from './ModeSelect';
import { PlacePicker } from './PlacePicker';

export const NOTE: Record<Flag, string> = {
  'start-assumed': 'Your export begins partway through this trip, so the start from home is assumed.',
  'flight-inferred': 'A flight here is a guess from the speed and airports.',
  'mode-unsure': 'One night went unrecorded over a long distance. Was it a bus, train or flight?',
  'date-unsure': 'Some dates weren’t recorded, so they read “By …”. Pick the real dates if you know them.',
  future: 'Part of this trip is dated in the future.',
  'ends-away': 'No journey home was recorded. Add home as the last stop if you went back.',
};

const IconButton = ({ text, onClick, disabled, children }: { text: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={text} disabled={disabled} onClick={onClick}>{children}</Button></TooltipTrigger><TooltipContent>{text}</TooltipContent></Tooltip>
);

type Props = { d: Detection; e: E.Edits; trip: E.ETrip; gaz: Gazetteer; flags: Flag[]; nearby: Place[]; set: (x: Partial<E.Edits>) => void; onShow: (leg: number) => void; onRemove: () => void };

export function TripEditor({ d, e, trip, gaz, flags, nearby, set, onShow, onRemove }: Props) {
  const [adding, setAdding] = useState<number | null>(null); // the stop a new one goes after
  const look = (id: string) => E.placeOf(d, e, id);
  const stops = E.stopsOf(trip), home = d.home.id;
  const save = (t: E.ETrip, leg?: number, p?: Place) => { set({ trips: { ...e.trips, [t.id]: t }, ...(p ? { places: { ...e.places, [p.id]: p } } : {}) }); if (leg != null) onShow(leg); };
  // a freshly searched place isn't in `e` yet, so look it up directly
  const withNew = (p: Place) => (id: string) => (id === p.id ? p : look(id));
  const around = useMemo(() => stops.map(look), [trip]); // eslint-disable-line react-hooks/exhaustive-deps
  // places from the file worth offering: ones not already in this trip
  const known = nearby.filter((p) => !stops.includes(p.id)).slice(0, 8);
  // the usual spot for a new stop: before the journey home, or at the end if there isn't one
  const last = stops[stops.length - 1] === home && stops.length > 1 ? stops.length - 2 : stops.length - 1;

  const adder = (i: number) => (
    <div className="flex items-center gap-2">
      <PlacePicker gaz={gaz} label={stops[i + 1] ? `New stop after ${E.nameOf(d, e, stops[i])}` : 'New last stop'} value={null} startOpen onDismiss={() => setAdding(null)} suggestions={known} around={around} taken={[stops[i], stops[i + 1]].filter(Boolean)} className="w-56"
        onPick={(p) => { save(E.addStop(trip, i, p.id, withNew(p)), i, p); setAdding(null); }} />
    </div>
  );
  return (
    <div className="grid gap-4 pb-5 pl-9 max-sm:pl-0">
      {flags.map((f) => <p key={f} className="text-sm text-[#ffd98f]">{NOTE[f]}</p>)}
      <ol className="grid gap-2" aria-label="Stops on this trip">
        {stops.map((id, i) => {
          const leg = trip.legs[i], hidden = id !== home && e.hidden.has(id), name = E.nameOf(d, e, id);
          return (
            <li key={`${i}-${id}`} className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden className={`size-3.5 shrink-0 rounded-full border-[3px] bg-background ${id === home ? 'border-primary' : 'border-foreground'}`} />
                <PlacePicker gaz={gaz} label={`Stop ${i + 1}`} value={name} suggestions={known} around={around} taken={[stops[i - 1], stops[i + 1]].filter(Boolean)} className={`min-w-32 flex-1 ${hidden ? 'line-through opacity-50' : ''}`}
                  onPick={(p) => save(E.setStop(trip, i, p.id, withNew(p)), Math.max(0, i - 1), p)}
                  rename={{ value: e.names[id] ?? look(id).name, onChange: (v) => set({ names: { ...e.names, [id]: v } }) }} />
                <div className="ml-auto flex shrink-0">
                  <IconButton text={`Move ${name} up`} disabled={i === 0} onClick={() => save(E.moveStop(trip, i, -1, look))}><ArrowUp /></IconButton>
                  <IconButton text={`Move ${name} down`} disabled={i === stops.length - 1} onClick={() => save(E.moveStop(trip, i, 1, look))}><ArrowDown /></IconButton>
                  <IconButton text={hidden ? `Show ${name} again` : `Hide ${name} in every trip`} disabled={id === home} onClick={() => { const h = new Set(e.hidden); if (!h.delete(id)) h.add(id); set({ hidden: h }); }}>{hidden ? <Eye /> : <EyeOff />}</IconButton>
                  <IconButton text={`Remove ${name} from this trip`} disabled={!E.canRemove(trip, i)} onClick={() => save(E.removeStop(trip, i, look))}><X /></IconButton>
                </div>
              </div>
              {leg ? (
                <div className="ml-[6px] grid gap-2 border-l-2 border-dashed border-input py-1 pl-6">
                  <div className="flex items-center gap-2">
                    <ModeSelect label={`How you left ${name}`} value={leg.mode} onChange={(m) => save(E.setMode(trip, i, m, look), i)} className="w-28" />
                    <DatePicker label="Dates shown" text={leg.date} value={{ from: leg.t0, to: leg.t1 }} onChange={(r) => save(E.setDates(trip, i, r))} className="flex-1" />
                    <IconButton text={`Add a stop between ${name} and ${E.nameOf(d, e, leg.to)}`} onClick={() => setAdding(i)}><Plus /></IconButton>
                  </div>
                  {adding === i ? adder(i) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {adding === stops.length - 1 ? adder(adding) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => setAdding(last)}><Plus />Add a stop</Button>
        <span className="flex-1" />
        {trip.state === 'edited' ? <Button variant="ghost" onClick={() => { const { [trip.id]: _, ...rest } = e.trips; setAdding(null); set({ trips: rest }); }}><RotateCcw />Undo changes</Button> : null}
        {trip.state === 'added' ? <Button variant="ghost" onClick={onRemove}><Trash2 />Delete trip</Button> : null}
      </div>
    </div>
  );
}
