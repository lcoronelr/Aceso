'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { inputClassName } from './FormField';

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

/** Debounces onChange by 300ms so search doesn't fire a request per keystroke. */
export function SearchInput({ value, onChange, placeholder }: SearchInputProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    // Keeps `draft` in sync if the parent resets `value` externally (e.g. a
    // future "clear filters" action) — a genuine external-state sync, not
    // state that could be computed during render, since `draft` also holds
    // in-progress keystrokes `value` doesn't know about yet.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (draft !== value) onChange(draft);
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  return (
    <div className="relative w-full max-w-xs">
      <Search
        size={18}
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
      />
      <input
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`${inputClassName} w-full pl-11`}
      />
    </div>
  );
}
