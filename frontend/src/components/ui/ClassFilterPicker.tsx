import React, { useMemo, useState } from 'react';
import { Check, Filter, Search, X } from 'lucide-react';

const ORIGINAL_FOUR = ['person', 'dog', 'cat', 'car'];
const COMMON_CLASSES = [
  'person', 'car', 'dog', 'cat', 'bicycle', 'motorcycle', 'bus', 'truck',
  'bird', 'bottle', 'cup', 'chair', 'couch', 'laptop', 'cell phone', 'backpack',
  'handbag', 'umbrella', 'traffic light', 'stop sign',
];

interface ClassFilterPickerProps {
  availableClasses: string[];
  selected: string[];
  onChange: (classes: string[]) => void;
  compact?: boolean;
}

export const ClassFilterPicker: React.FC<ClassFilterPickerProps> = ({
  availableClasses,
  selected,
  onChange,
  compact = false,
}) => {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(!compact);

  const classesList = availableClasses.length > 0 ? availableClasses : COMMON_CLASSES;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return classesList;
    return classesList.filter((c) => c.toLowerCase().includes(q));
  }, [classesList, query]);

  const toggleClass = (name: string) => {
    if (selected.includes(name)) {
      onChange(selected.filter((c) => c !== name));
    } else {
      onChange([...selected, name]);
    }
  };

  const isOriginalFour =
    selected.length === ORIGINAL_FOUR.length && ORIGINAL_FOUR.every((c) => selected.includes(c));
  const isAll = selected.length === 0;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--nx-text-secondary)]">
          <Filter className="h-3.5 w-3.5 text-[#00D9FF]" />
          Class Filter
          <span className="rounded-md bg-[#00D9FF]/12 px-1.5 py-0.5 font-mono text-[10px] text-[#00D9FF]">
            {isAll ? 'ALL 80' : `${selected.length} SELECTED`}
          </span>
        </span>
        {compact && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-[11px] font-medium text-[#00D9FF] hover:underline"
          >
            {expanded ? 'Hide list' : 'Customize'}
          </button>
        )}
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onChange([])}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            isAll
              ? 'border-[#00D9FF]/60 bg-[#00D9FF]/15 text-[#00D9FF]'
              : 'border-[var(--nx-border)] text-[var(--nx-text-secondary)] hover:border-[#00D9FF]/30'
          }`}
        >
          All Classes
        </button>
        <button
          type="button"
          onClick={() => onChange([...ORIGINAL_FOUR])}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            isOriginalFour
              ? 'border-[#806BFF]/60 bg-[#806BFF]/18 text-[#c4b8ff]'
              : 'border-[var(--nx-border)] text-[var(--nx-text-secondary)] hover:border-[#806BFF]/40'
          }`}
        >
          Core 4 (Person, Dog, Cat, Car)
        </button>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--nx-border)] px-2 py-1 text-[11px] text-[var(--nx-text-muted)] hover:text-[var(--nx-text)]"
          >
            <X className="h-3 w-3" /> Reset
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg-secondary)]/60 p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nx-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter classes (e.g. person, car)..."
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-card)] py-1.5 pl-8 pr-3 text-xs text-[var(--nx-text)] placeholder:text-[var(--nx-text-muted)] focus:border-[#00D9FF]/60 focus:outline-none"
            />
          </div>
          <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {filtered.map((cls) => {
              const active = selected.includes(cls);
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => toggleClass(cls)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] capitalize transition ${
                    active
                      ? 'border-[#00D9FF]/60 bg-[#00D9FF]/15 text-[#00D9FF]'
                      : 'border-[var(--nx-border)] bg-[var(--nx-card)]/60 text-[var(--nx-text-secondary)] hover:border-[var(--nx-border-strong)] hover:text-[var(--nx-text)]'
                  }`}
                >
                  {active && <Check className="h-2.5 w-2.5" />}
                  {cls}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <span className="py-2 text-xs text-[var(--nx-text-muted)]">No matching classes.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
