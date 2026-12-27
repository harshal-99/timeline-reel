import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Range } from '../edits';

// The app keeps days as UTC midnights; the calendar thinks in the browser's own zone.
const toCal = (t: number) => { const d = new Date(t); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const fromCal = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());

type Props = {
  value: Range | null; text: string; label: string; onChange: (r: Range) => void;
  bounds?: Range; months?: number; className?: string;
  presets?: { text: string; on: boolean; pick: () => void }[];
};
/** A button that opens a calendar for picking a first and last day. */
export function DatePicker({ value, text, label, onChange, bounds, months = 1, className, presets }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ from?: Date; to?: Date } | undefined>();
  const shown = draft ?? (value ? { from: toCal(value.from), to: toCal(value.to) } : undefined);
  const years = bounds ? { startMonth: toCal(bounds.from), endMonth: toCal(bounds.to) } : { startMonth: new Date(2008, 0), endMonth: new Date(new Date().getFullYear() + 2, 11) };
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); setDraft(undefined); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={`${label}: ${text}`} className={`min-w-0 justify-start font-normal ${className ?? ''}`}><CalendarDays className="text-muted-foreground" /><span className="truncate">{text}</span></Button>
      </PopoverTrigger>
      <PopoverContent className="max-h-(--radix-popover-content-available-height) w-auto overflow-y-auto p-0" align="start" collisionPadding={8}>
        {presets?.length ? (
          <div className="flex max-w-[34rem] flex-wrap gap-1.5 border-b p-3">
            {presets.map((p) => <Button key={p.text} size="sm" variant={p.on ? 'default' : 'secondary'} aria-pressed={p.on} onClick={() => { p.pick(); setOpen(false); }}>{p.text}</Button>)}
          </div>
        ) : null}
        <Calendar mode="range" captionLayout="dropdown" numberOfMonths={months} {...years} disabled={bounds ? { before: toCal(bounds.from), after: toCal(bounds.to) } : undefined}
          defaultMonth={shown?.from} selected={shown?.from ? { from: shown.from, to: shown.to } : undefined}
          onSelect={(_, day) => {
            // first click starts a new range, second click ends it
            if (!draft?.from) return setDraft({ from: day });
            const [a, b] = [fromCal(draft.from), fromCal(day)].sort((x, y) => x - y);
            onChange({ from: a, to: b }); setOpen(false); setDraft(undefined);
          }} />
        <p className="flex items-center justify-between gap-3 border-t px-3 py-2 text-sm text-muted-foreground" aria-live="polite">
          {draft?.from ? 'Now pick the last day' : 'Pick the first day'}
          {draft?.from ? <Button size="sm" variant="secondary" onClick={() => { const t = fromCal(draft.from!); onChange({ from: t, to: t }); setOpen(false); }}>Just this day</Button> : null}
        </p>
      </PopoverContent>
    </Popover>
  );
}
