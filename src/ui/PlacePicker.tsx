import { useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Place } from '../timeline/detect';
import type { Gazetteer } from '../timeline/geo';

const small = '(max-width: 767px)';
const useSmall = () => useSyncExternalStore((f) => { const m = matchMedia(small); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(small).matches);

type Props = {
  gaz: Gazetteer; value: string | null; label: string; onPick: (p: Place) => void;
  suggestions?: Place[];
  around?: { lat: number; lon: number }[];                   // rank matches near here first
  taken?: string[];                                          // places that can't be picked here
  rename?: { value: string; onChange: (v: string) => void }; // offered when the place already has a name in the video
  startOpen?: boolean; onDismiss?: () => void;               // for pickers that appear in order to be used
  className?: string;
};

/** Search for any town in the bundled gazetteer; nothing typed here leaves the device. */
export function PlacePicker({ gaz, value, label, onPick, suggestions = [], around, taken = [], rename, startOpen = false, onDismiss, className }: Props) {
  const [open, setOpen] = useState(startOpen), [q, setQ] = useState('');
  const phone = useSmall();
  const hits = useMemo(() => (open ? gaz.search(q, 12, around) : []), [gaz, q, open, around]);
  const change = (o: boolean) => { setOpen(o); if (!o) { setQ(''); onDismiss?.(); } };
  const pick = (p: Place) => { setOpen(false); setQ(''); onPick(p); };
  const shown = q.trim() ? hits.map((p) => ({ id: `${p.name}|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}`, name: p.name, sub: p.sub, lat: p.lat, lon: p.lon, where: p.where })) : suggestions.map((p) => ({ ...p, where: p.sub }));

  const trigger = (
    <Button variant="outline" aria-label={`${label}: ${value ?? 'choose a place'}`} className={`min-w-0 justify-between font-medium ${value ? '' : 'text-muted-foreground'} ${className ?? ''}`}>
      <span className="truncate">{value ?? 'Choose a place'}</span><ChevronsUpDown className="opacity-50" />
    </Button>
  );
  const body = (
    <>
      {rename ? (
        <div className="grid gap-1.5 border-b p-3">
          <Label htmlFor="shown-name">Name shown in the video</Label>
          <Input id="shown-name" value={rename.value} maxLength={28} onChange={(e) => rename.onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') change(false); }} />
        </div>
      ) : null}
      <Command shouldFilter={false} className="min-h-0">
        <CommandInput autoFocus={!rename} placeholder={rename ? 'Or change to another place' : 'Search towns and cities'} value={q} onValueChange={setQ} />
        <CommandList className="max-h-[min(20rem,45dvh)]">
          {q.trim().length >= 2 ? <CommandEmpty>No town by that name. Try a bigger one nearby.</CommandEmpty> : null}
          {shown.length ? (
            <CommandGroup heading={q.trim() ? undefined : 'In your file'}>
              {shown.map(({ where, ...p }) => (
                <CommandItem key={p.id} value={p.id} disabled={taken.includes(p.id)} onSelect={() => pick(p)}>
                  <span className="shrink-0">{p.name}</span><span className="truncate text-muted-foreground">{taken.includes(p.id) ? 'Already the stop next to this' : where}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </>
  );
  // a phone's keyboard covers half the screen, so there the search sits at the top of its own sheet
  return phone ? (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="top-3 max-h-[calc(100dvh-1.5rem)] translate-y-0 gap-0 overflow-y-auto p-0">
        <DialogHeader className="p-3 pr-12 text-left"><DialogTitle>{label}</DialogTitle><DialogDescription className="sr-only">Search for a town or city</DialogDescription></DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  ) : (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start" collisionPadding={12}>{body}</PopoverContent>
    </Popover>
  );
}
