import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.tsx';
import type { JobStatusFilter } from '@/modules/jobs/types.ts';

const filters: JobStatusFilter[] = [
  'all',
  'processing',
  'succeeded',
  'partially_completed',
  'failed'
];

interface JobStatusFilterProps {
  value: JobStatusFilter;
  onChange: (value: JobStatusFilter) => void;
}

export function JobStatusFilterControl({ value, onChange }: JobStatusFilterProps) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label="Filter by status"
      value={value}
      onValueChange={(next) => {
        const selected = filters.find((filter) => filter === next);
        if (selected) onChange(selected);
      }}
    >
      {filters.map((filter) => (
        <ToggleGroupItem key={filter} value={filter}>
          {filter.replace('_', ' ')}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
