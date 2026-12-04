import React from 'react';
import { Search, X } from 'lucide-react';

interface CustomSearchInputProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}

export const CustomSearchInput: React.FC<CustomSearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Cari nama API key...',
  className = '',
}) => {
  return (
    <div
      className={`group relative flex items-center rounded-lg border border-claude-border bg-claude-surface transition-colors focus-within:border-claude-clay focus-within:ring-2 focus-within:ring-claude-clay/20 ${className}`}
    >
      <Search className="ml-3.5 h-4 w-4 shrink-0 text-claude-muted group-focus-within:text-claude-clay" />
      <input
        type="text"
        role="searchbox"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent px-3 py-2 text-sm text-claude-ink placeholder:text-claude-faint focus:outline-none"
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Bersihkan pencarian"
          className="mr-2 rounded-md p-1 text-claude-muted transition-colors hover:bg-claude-subtle hover:text-claude-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
