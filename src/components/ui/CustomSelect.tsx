import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface CustomSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Pilih opsi...',
  label,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (open) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev + 1) % Math.max(options.length, 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev - 1 + Math.max(options.length, 1)) % Math.max(options.length, 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = options[highlightIdx];
        if (item) {
          onChange(item.value);
          setOpen(false);
        }
      }
    }
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      {label && (
        <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
          {label}
        </label>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors ${
          open
            ? 'border-claude-clay bg-claude-surface ring-2 ring-claude-clay/20'
            : 'border-claude-border bg-claude-surface hover:border-claude-borderStrong'
        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
      >
        <div className="min-w-0 flex-1 pr-2">
          {selected ? (
            <div className="flex items-center gap-2 truncate">
              <span className="truncate font-medium text-claude-ink">{selected.label}</span>
              {selected.sublabel && (
                <span className="truncate font-mono text-xs text-claude-muted">
                  {selected.sublabel}
                </span>
              )}
            </div>
          ) : (
            <span className="text-claude-faint">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-claude-muted transition-transform duration-150 ${
            open ? 'rotate-180 text-claude-clay' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-claude-border bg-claude-surface p-1.5 shadow-claudeFloat"
        >
          {options.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-claude-muted">Belum ada opsi tersedia</div>
          ) : (
            options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    isSelected
                      ? 'bg-claude-claySoft text-claude-ink font-medium'
                      : isHighlighted
                        ? 'bg-claude-subtle text-claude-ink'
                        : 'text-claude-ink hover:bg-claude-subtle'
                  }`}
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="truncate">{opt.label}</div>
                    {opt.sublabel && (
                      <div className="truncate font-mono text-xs text-claude-muted">
                        {opt.sublabel}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {opt.badge && (
                      <span className="rounded-md bg-claude-subtle px-2 py-0.5 font-mono text-[11px] text-claude-muted">
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && <Check className="h-4 w-4 text-claude-clay" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
