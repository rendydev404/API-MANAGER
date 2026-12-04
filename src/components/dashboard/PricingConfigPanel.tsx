import React, { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import type { ModelRate } from '../../lib/types';
import { api, microsToUsd, usdToMicros } from '../../lib/api';
import { useToast } from '../ui/ToastProvider';

interface PricingConfigPanelProps {
  rates: ModelRate[];
  onRateSaved: (saved: ModelRate) => void;
}

export const PricingConfigPanel: React.FC<PricingConfigPanelProps> = ({ rates, onRateSaved }) => {
  const { notify } = useToast();
  const [pattern, setPattern] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inputUsd, setInputUsd] = useState('3.00');
  const [outputUsd, setOutputUsd] = useState('15.00');
  const [cacheWriteUsd, setCacheWriteUsd] = useState('3.75');
  const [cacheReadUsd, setCacheReadUsd] = useState('0.30');
  const [saving, setSaving] = useState(false);

  const loadForEdit = (r: ModelRate) => {
    setPattern(r.model_pattern);
    setDisplayName(r.display_name);
    setInputUsd(String(microsToUsd(r.input_micros_per_mtok)));
    setOutputUsd(String(microsToUsd(r.output_micros_per_mtok)));
    setCacheWriteUsd(String(microsToUsd(r.cache_write_micros_per_mtok)));
    setCacheReadUsd(String(microsToUsd(r.cache_read_micros_per_mtok)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim() || !displayName.trim()) {
      notify('Pattern model dan nama tampilan wajib diisi', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await api.upsertModelPricing({
        model_pattern: pattern.trim().toLowerCase(),
        display_name: displayName.trim(),
        input_micros_per_mtok: usdToMicros(parseFloat(inputUsd) || 0),
        output_micros_per_mtok: usdToMicros(parseFloat(outputUsd) || 0),
        cache_write_micros_per_mtok: usdToMicros(parseFloat(cacheWriteUsd) || 0),
        cache_read_micros_per_mtok: usdToMicros(parseFloat(cacheReadUsd) || 0),
      });
      onRateSaved(res.model_rate);
      notify(`Tarif model "${res.model_rate.display_name}" berhasil disimpan`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan tarif model', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-claude-border bg-claude-surface p-6 shadow-claudeCard">
        <h2 className="font-serif text-xl font-semibold text-claude-ink">
          Konfigurasi Tarif Token Model Claude (Per 1 Juta Token)
        </h2>
        <p className="mt-0.5 text-xs text-claude-muted">
          Klik salah satu baris tabel di bawah untuk mengedit harga, atau tambahkan pattern model
          baru jika Anthropic merilis seri Claude terbaru.
        </p>

        <form onSubmit={handleSave} className="mt-5 grid grid-cols-1 gap-3.5 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Model Pattern
            </label>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="claude-sonnet-4-5"
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Nama Tampilan
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Claude Sonnet 4.5"
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Input ($/1M)
            </label>
            <input
              type="number"
              step="0.001"
              value={inputUsd}
              onChange={(e) => setInputUsd(e.target.value)}
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Output ($/1M)
            </label>
            <input
              type="number"
              step="0.001"
              value={outputUsd}
              onChange={(e) => setOutputUsd(e.target.value)}
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Cache Write ($/1M)
            </label>
            <input
              type="number"
              step="0.001"
              value={cacheWriteUsd}
              onChange={(e) => setCacheWriteUsd(e.target.value)}
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium uppercase text-claude-muted">
              Cache Read ($/1M)
            </label>
            <input
              type="number"
              step="0.001"
              value={cacheReadUsd}
              onChange={(e) => setCacheReadUsd(e.target.value)}
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-claude-clay px-4 py-2 text-xs font-semibold text-white hover:bg-claude-clayHover disabled:opacity-50"
            >
              {pattern ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {saving ? 'Menyimpan...' : 'Simpan / Update Tarif'}
            </button>
          </div>
        </form>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-claude-border bg-claude-surface shadow-claudeCard">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-claude-border bg-claude-bg text-[11px] font-semibold uppercase tracking-wider text-claude-muted">
              <th className="px-5 py-3">Model</th>
              <th className="px-5 py-3">Pattern Pencocokan</th>
              <th className="px-5 py-3">Input / 1M</th>
              <th className="px-5 py-3">Output / 1M</th>
              <th className="px-5 py-3">Cache Write / 1M</th>
              <th className="px-5 py-3">Cache Read / 1M</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-claude-border font-mono tabular-nums">
            {rates.map((r) => (
              <tr
                key={r.model_pattern}
                onClick={() => loadForEdit(r)}
                className="cursor-pointer transition-colors hover:bg-claude-bg"
              >
                <td className="px-5 py-3 font-sans font-semibold text-claude-ink">
                  {r.display_name}
                </td>
                <td className="px-5 py-3 text-claude-muted">{r.model_pattern}</td>
                <td className="px-5 py-3 text-claude-ink">
                  ${microsToUsd(r.input_micros_per_mtok).toFixed(2)}
                </td>
                <td className="px-5 py-3 text-claude-ink">
                  ${microsToUsd(r.output_micros_per_mtok).toFixed(2)}
                </td>
                <td className="px-5 py-3 text-claude-muted">
                  ${microsToUsd(r.cache_write_micros_per_mtok).toFixed(3)}
                </td>
                <td className="px-5 py-3 text-claude-muted">
                  ${microsToUsd(r.cache_read_micros_per_mtok).toFixed(3)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
