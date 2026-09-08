export interface DayOfWeekPickerProps {
  labels: readonly string[];
  selected: number[];
  onChange: (days: number[]) => void;
}

/** Plain toggle buttons for 0=Sunday..6=Saturday — no multi-select UI library exists in this app to reuse. */
export function DayOfWeekPicker({ labels, selected, onChange }: DayOfWeekPickerProps) {
  function toggle(day: number) {
    onChange(
      selected.includes(day)
        ? selected.filter((value) => value !== day)
        : [...selected, day].sort((a, b) => a - b),
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {labels.map((label, day) => {
        const active = selected.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={active}
            onClick={() => toggle(day)}
            className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
              active
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
