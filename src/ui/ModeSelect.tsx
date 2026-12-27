import { Bus, Car, Footprints, LucideIcon, Plane, Ship, TrainFront } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Mode } from '../timeline/geo';

export const MODES: Record<Mode, { text: string; Icon: LucideIcon }> = {
  car: { text: 'Road', Icon: Car }, bus: { text: 'Bus', Icon: Bus }, train: { text: 'Train', Icon: TrainFront }, flight: { text: 'Flight', Icon: Plane }, ferry: { text: 'Ferry', Icon: Ship }, walk: { text: 'On foot', Icon: Footprints },
};
export function ModeSelect({ value, onChange, label, className }: { value: Mode; onChange: (m: Mode) => void; label: string; className?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Mode)}>
      <SelectTrigger aria-label={label} className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        {(Object.keys(MODES) as Mode[]).map((m) => { const { text, Icon } = MODES[m]; return <SelectItem key={m} value={m}><Icon className="text-muted-foreground" />{text}</SelectItem>; })}
      </SelectContent>
    </Select>
  );
}
