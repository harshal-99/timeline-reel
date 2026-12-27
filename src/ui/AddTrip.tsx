import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { dayLabel, ETrip, newTrip, Range } from '../edits';
import type { Place } from '../timeline/detect';
import type { Gazetteer, Mode } from '../timeline/geo';
import { DatePicker } from './DatePicker';
import { ModeSelect } from './ModeSelect';
import { PlacePicker } from './PlacePicker';

export function AddTrip({ home, gaz, onAdd }: { home: Place; gaz: Gazetteer; onAdd: (t: ETrip, p: Place) => void }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<Place | null>(null), [mode, setMode] = useState<Mode>('car'), [r, setR] = useState<Range | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setTo(null); setR(null); setMode('car'); } }}>
      <DialogTrigger asChild><Button variant="secondary"><Plus />Add a trip</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a trip</DialogTitle>
          <DialogDescription>For a journey your phone didn’t record. It starts and ends in {home.name}; you can add more stops afterwards.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5"><Label>Where did you go?</Label><PlacePicker gaz={gaz} label="Destination" value={to?.name ?? null} onPick={setTo} /></div>
          <div className="grid gap-1.5"><Label>When?</Label><DatePicker label="Trip dates" text={r ? dayLabel(r.from, r.to) : 'Choose dates'} value={r} onChange={setR} /></div>
          <div className="grid gap-1.5"><Label>How?</Label><ModeSelect label="How you travelled" value={mode} onChange={setMode} className="w-full" /></div>
        </div>
        <DialogFooter><Button disabled={!to || !r || to.id === home.id} onClick={() => { onAdd(newTrip(home, to!, mode, r!), to!); setOpen(false); setTo(null); setR(null); }}>Add trip</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
