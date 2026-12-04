import React, { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';

interface CustomDatePickerProps {
  value: string | null;
  onChange: (isoOrNull: string | null) => void;
  label?: string;
}

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const DAY_HEADERS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const CustomDatePicker: React.FC<CustomDatePickerProps> = ({
  value,
  onChange,
  label = 'Batas Waktu Aktif (Opsional)',
}) => {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const parsed = value ? new Date(value) : null;
  const [viewYear, setViewYear] = useState(parsed ? parsed.getFullYear() : now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed ? parsed.getMonth() : now.getMonth());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOut = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOut);
    return () => document.removeEventListener('mousedown', onOut);
  }, []);

  const applyPresetHours = (hours: number | null) => {
    if (hours === null) {
      onChange(null);
      setOpen(false);
      return;
    }
    const target = new Date(Date.now() + hours * 3600 * 1000);
    onChange(target.toISOString());
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
    setOpen(false);
  };

  const selectCalendarDay = (day: number) => {
    const chosen = new Date(viewYear, viewMonth, day, 23, 59, 59);
    onChange(chosen.toISOString());
    setOpen(false);
  };

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const displayLabel = parsed
    ? new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(parsed)
    : 'Tanpa Batas Waktu (Aktif sampai limit $ habis)';

  return (
    <div className="relative w-full" ref={wrapRef}>
      {label && (
        <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
          {label}
        </label>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`flex flex-1 items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors ${
            open
              ? 'border-claude-clay bg-claude-surface ring-2 ring-claude-clay/20'
              : 'border-claude-border bg-claude-surface hover:border-claude-borderStrong'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Calendar className="h-4 w-4 shrink-0 text-claude-clay" />
            <span className={parsed ? 'font-medium text-claude-ink' : 'text-claude-muted'}>
              {displayLabel}
            </span>
          </span>
          <Clock className="h-3.5 w-3.5 shrink-0 text-claude-faint" />
        </button>

        {parsed && (
          <button
            type="button"
            onClick={() => onChange(null)}
            title="Hapus batas waktu"
            className="rounded-lg border border-claude-border bg-claude-surface p-2.5 text-claude-muted transition-colors hover:border-claude-borderStrong hover:text-claude-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-[min(20rem,calc(100vw-2.5rem))] rounded-xl border border-claude-border bg-claude-surface p-3.5 shadow-claudeFloat">
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {[
              { label: 'Tanpa Batas', hours: null },
              { label: '24 Jam', hours: 24 },
              { label: '7 Hari', hours: 24 * 7 },
              { label: '14 Hari', hours: 24 * 14 },
              { label: '30 Hari', hours: 24 * 30 },
              { label: '90 Hari', hours: 24 * 90 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPresetHours(preset.hours)}
                className="rounded-lg border border-claude-border bg-claude-bg px-2 py-1.5 text-xs font-medium text-claude-ink transition-colors hover:border-claude-clay hover:bg-claude-claySoft"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mb-2 flex items-center justify-between border-t border-claude-border pt-2.5">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-md p-1 text-claude-muted hover:bg-claude-subtle hover:text-claude-ink"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold text-claude-ink">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-md p-1 text-claude-muted hover:bg-claude-subtle hover:text-claude-ink"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {DAY_HEADERS.map((d) => (
              <div key={d} className="py-1 text-[10px] font-semibold uppercase text-claude-faint">
                {d}
              </div>
            ))}
            {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const isSelected =
                parsed &&
                parsed.getFullYear() === viewYear &&
                parsed.getMonth() === viewMonth &&
                parsed.getDate() === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectCalendarDay(day)}
                  className={`rounded-md py-1.5 font-mono text-xs transition-colors ${
                    isSelected
                      ? 'bg-claude-clay font-semibold text-white'
                      : 'text-claude-ink hover:bg-claude-subtle'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
