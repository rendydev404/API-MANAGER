import React, { useState } from 'react';
import {
  Check,
  Copy,
  DollarSign,
  KeyRound,
  Plus,
  ShieldCheck,
  Sliders,
  Terminal,
} from 'lucide-react';
import type { MasterKey, ModelRate, VirtualKey } from '../../lib/types';
import { api, formatUsd, usdToMicros } from '../../lib/api';
import { CustomSelect } from '../ui/CustomSelect';
import { CustomDatePicker } from '../ui/CustomDatePicker';
import { useToast } from '../ui/ToastProvider';

interface QuickGeneratorCardProps {
  masterKeys: MasterKey[];
  modelPricing: ModelRate[];
  onCreated: (vk: VirtualKey, newMaster?: MasterKey | null) => void;
}

const QUICK_DOLLAR_PRESETS = [0.5, 1, 2, 5, 10, 20, 50];

export const QuickGeneratorCard: React.FC<QuickGeneratorCardProps> = ({
  masterKeys,
  modelPricing,
  onCreated,
}) => {
  const { notify } = useToast();
  const activeMasters = masterKeys.filter((m) => m.is_active);

  const [sourceMode, setSourceMode] = useState<'existing' | 'paste'>(
    activeMasters.length > 0 ? 'existing' : 'paste'
  );
  const [selectedMasterId, setSelectedMasterId] = useState<string>(activeMasters[0]?.id || '');
  const [rawMasterKey, setRawMasterKey] = useState('');
  const [masterLabel, setMasterLabel] = useState('Claude Master $100');
  const [masterInitialUsd, setMasterInitialUsd] = useState('100');

  const [keyName, setKeyName] = useState('');
  const [budgetUsd, setBudgetUsd] = useState('5');
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [maxTokensCap, setMaxTokensCap] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<{
    plainKey: string;
    name: string;
    budgetMicros: number;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Sync default master selection when masterKeys arrive
  React.useEffect(() => {
    if (activeMasters.length > 0 && !selectedMasterId) {
      setSelectedMasterId(activeMasters[0].id);
      setSourceMode('existing');
    } else if (activeMasters.length === 0) {
      setSourceMode('paste');
    }
  }, [activeMasters, selectedMasterId]);

  const copyText = async (text: string, tag: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(tag);
    notify('Berhasil disalin ke clipboard');
    setTimeout(() => setCopiedField(null), 2000);
  };

  const toggleModelFilter = (pattern: string) => {
    setSelectedModels((prev) =>
      prev.includes(pattern) ? prev.filter((p) => p !== pattern) : [...prev, pattern]
    );
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedDollar = parseFloat(budgetUsd);
    if (!Number.isFinite(parsedDollar) || parsedDollar <= 0) {
      notify('Masukkan angka batas dolar lebih besar dari $0', 'error');
      return;
    }
    if (!keyName.trim()) {
      notify('Masukkan nama label untuk API key ini', 'error');
      return;
    }
    if (sourceMode === 'paste' && rawMasterKey.trim().length < 16) {
      notify('Tempel API Key asli Claude (sk-ant-...) yang valid', 'error');
      return;
    }
    if (sourceMode === 'existing' && !selectedMasterId) {
      notify('Pilih Master Key Claude terlebih dahulu', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const budgetMicros = usdToMicros(parsedDollar);
      const parsedMaxTok = maxTokensCap.trim() ? parseInt(maxTokensCap.trim(), 10) : null;

      const res = await api.createVirtualKey({
        name: keyName.trim(),
        budget_micros: budgetMicros,
        master_key_id: sourceMode === 'existing' ? selectedMasterId : undefined,
        raw_master_key: sourceMode === 'paste' ? rawMasterKey.trim() : undefined,
        master_key_label: sourceMode === 'paste' ? masterLabel.trim() : undefined,
        master_initial_credit_micros:
          sourceMode === 'paste' ? usdToMicros(parseFloat(masterInitialUsd) || 100) : undefined,
        allowed_models: selectedModels.length > 0 ? selectedModels : undefined,
        max_tokens_cap: parsedMaxTok && parsedMaxTok > 0 ? parsedMaxTok : null,
        expires_at: expiresAt,
      });

      setGeneratedKey({
        plainKey: res.plain_api_key,
        name: res.virtual_key.name,
        budgetMicros: res.virtual_key.budget_micros,
      });
      onCreated(res.virtual_key, res.created_master_key);
      setKeyName('');
      setRawMasterKey('');
      if (res.created_master_key) {
        setSelectedMasterId(res.created_master_key.id);
        setSourceMode('existing');
      }
      notify(`API Key "${res.virtual_key.name}" berhasil dibuat dengan batas ${formatUsd(budgetMicros)}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat API Key', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.vercel.app';

  return (
    <div className="rounded-2xl border border-claude-border bg-claude-surface p-6 shadow-claudeCard">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-claude-border pb-4">
        <div>
          <h2 className="font-serif text-xl font-semibold text-claude-ink">
            Generate Budget-Capped Claude API
          </h2>
          <p className="mt-0.5 text-xs text-claude-muted">
            Taruh API Claude utama Anda, tentukan batas maksimal dolar, dan generate API proxy yang
            berhenti otomatis tepat di angka limit.
          </p>
        </div>

        {activeMasters.length > 0 && (
          <div className="inline-flex rounded-lg border border-claude-border bg-claude-bg p-1 text-xs">
            <button
              type="button"
              onClick={() => setSourceMode('existing')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                sourceMode === 'existing'
                  ? 'bg-claude-surface text-claude-ink shadow-claudeCard'
                  : 'text-claude-muted hover:text-claude-ink'
              }`}
            >
              Pakai Vault Tersimpan ({activeMasters.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('paste')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                sourceMode === 'paste'
                  ? 'bg-claude-surface text-claude-ink shadow-claudeCard'
                  : 'text-claude-muted hover:text-claude-ink'
              }`}
            >
              Tempel API Claude Baru
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleGenerate} className="space-y-5">
        {/* Step 1: Claude Master Key Source */}
        {sourceMode === 'existing' && activeMasters.length > 0 ? (
          <CustomSelect
            label="1. Sumber API Key Claude Utama"
            value={selectedMasterId}
            onChange={setSelectedMasterId}
            options={activeMasters.map((m) => ({
              value: m.id,
              label: m.label,
              sublabel: m.key_hint,
              badge: `Pool ${formatUsd(m.initial_credit_micros)}`,
            }))}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-claude-border bg-claude-bg p-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
                1. Tempel API Key Claude Asli (sk-ant-...)
              </label>
              <div className="flex items-center rounded-lg border border-claude-border bg-claude-surface focus-within:border-claude-clay focus-within:ring-2 focus-within:ring-claude-clay/20">
                <KeyRound className="ml-3.5 h-4 w-4 shrink-0 text-claude-clay" />
                <input
                  type="password"
                  value={rawMasterKey}
                  onChange={(e) => setRawMasterKey(e.target.value)}
                  placeholder="sk-ant-api03-..."
                  className="w-full bg-transparent px-3 py-2.5 font-mono text-sm text-claude-ink placeholder:text-claude-faint focus:outline-none"
                />
              </div>
              <p className="mt-1 text-[11px] text-claude-muted">
                Dienkripsi AES-256-GCM otomatis ke Vault sehingga tidak perlu ketik ulang nanti.
              </p>
            </div>
            <div className="md:col-span-4">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
                Label Master Key
              </label>
              <input
                type="text"
                value={masterLabel}
                onChange={(e) => setMasterLabel(e.target.value)}
                placeholder="Claude Master $100"
                className="w-full rounded-lg border border-claude-border bg-claude-surface px-3.5 py-2.5 text-sm text-claude-ink focus:border-claude-clay focus:outline-none focus:ring-2 focus:ring-claude-clay/20"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
                Total Kredit ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={masterInitialUsd}
                onChange={(e) => setMasterInitialUsd(e.target.value)}
                className="w-full rounded-lg border border-claude-border bg-claude-surface px-3 py-2.5 font-mono text-sm text-claude-ink focus:border-claude-clay focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Step 2: Virtual Key Name, Dollar Cap, & Time Limit */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              2. Nama / Label API Key
            </label>
            <input
              type="text"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Contoh: Dev Team / Bot Project A"
              className="w-full rounded-lg border border-claude-border bg-claude-surface px-3.5 py-2.5 text-sm text-claude-ink placeholder:text-claude-faint focus:border-claude-clay focus:outline-none focus:ring-2 focus:ring-claude-clay/20"
            />
          </div>

          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              3. Batas Spend Kredit (USD)
            </label>
            <div className="flex items-center rounded-lg border border-claude-border bg-claude-surface focus-within:border-claude-clay focus-within:ring-2 focus-within:ring-claude-clay/20">
              <DollarSign className="ml-3 h-4 w-4 shrink-0 text-claude-clay" />
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={budgetUsd}
                onChange={(e) => setBudgetUsd(e.target.value)}
                placeholder="5.00"
                className="w-full bg-transparent px-2 py-2.5 font-mono text-sm font-semibold text-claude-ink focus:outline-none"
              />
              <span className="mr-3 font-mono text-xs text-claude-muted">USD</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_DOLLAR_PRESETS.map((amt) => {
                const active = parseFloat(budgetUsd) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setBudgetUsd(String(amt))}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                      active
                        ? 'border-claude-clay bg-claude-claySoft font-semibold text-claude-ink'
                        : 'border-claude-border bg-claude-bg text-claude-muted hover:border-claude-borderStrong hover:text-claude-ink'
                    }`}
                  >
                    ${amt < 1 ? amt.toFixed(2) : amt}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-4">
            <CustomDatePicker
              label="4. Batas Waktu Aktif (Opsional)"
              value={expiresAt}
              onChange={setExpiresAt}
            />
          </div>
        </div>

        {/* Optional Advanced Restrictions */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-claude-muted transition-colors hover:text-claude-ink"
          >
            <Sliders className="h-3.5 w-3.5 text-claude-clay" />
            {showAdvanced
              ? 'Sembunyikan pembatasan model & max tokens'
              : 'Opsi Lanjutan: Batasi model Claude tertentu atau Max Output Tokens'}
          </button>

          {showAdvanced && (
            <div className="mt-3 grid grid-cols-1 gap-4 rounded-xl border border-claude-border bg-claude-bg p-4 md:grid-cols-12">
              <div className="md:col-span-8">
                <span className="mb-2 block text-xs font-medium text-claude-ink">
                  Filter Model yang Diizinkan (Kosongkan untuk izinkan semua model Claude)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {modelPricing.slice(0, 9).map((m) => {
                    const checked = selectedModels.includes(m.model_pattern);
                    return (
                      <button
                        key={m.model_pattern}
                        type="button"
                        onClick={() => toggleModelFilter(m.model_pattern)}
                        className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                          checked
                            ? 'border-claude-clay bg-claude-clay text-white font-medium'
                            : 'border-claude-border bg-claude-surface text-claude-ink hover:bg-claude-subtle'
                        }`}
                      >
                        {m.display_name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="md:col-span-4">
                <label className="mb-1.5 block text-xs font-medium text-claude-ink">
                  Batas Max Tokens per Request (Opsional)
                </label>
                <input
                  type="number"
                  min="128"
                  placeholder="Contoh: 4096"
                  value={maxTokensCap}
                  onChange={(e) => setMaxTokensCap(e.target.value)}
                  className="w-full rounded-lg border border-claude-border bg-claude-surface px-3 py-2 font-mono text-xs text-claude-ink focus:border-claude-clay focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-claude-border pt-4">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-claude-clay px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-claude-clayHover disabled:opacity-50 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            {submitting
              ? 'Sedang Mengenkripsi & Generate...'
              : `Generate API Key (Max $${parseFloat(budgetUsd || '0').toFixed(2)})`}
          </button>
        </div>
      </form>

      {/* One-Time Plain Key Reveal Banner */}
      {generatedKey && (
        <div className="mt-6 rounded-xl border-2 border-claude-sage bg-claude-sageSoft p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-claude-sage" />
              <h3 className="font-serif text-base font-semibold text-claude-ink">
                API Key Berhasil Dibuat: {generatedKey.name} (Limit{' '}
                {formatUsd(generatedKey.budgetMicros)})
              </h3>
            </div>
            <span className="rounded-md bg-claude-surface px-2.5 py-1 text-[11px] font-semibold text-claude-sage">
              Simpan sekarang — hanya ditampilkan 1 kali
            </span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-claude-border bg-claude-surface p-3">
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-claude-muted">
                ANTHROPIC_API_KEY (Virtual Key Anda)
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-xs font-semibold text-claude-ink">
                  {generatedKey.plainKey}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(generatedKey.plainKey, 'key')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-claude-clay px-3 py-1.5 text-xs font-semibold text-white hover:bg-claude-clayHover"
                >
                  {copiedField === 'key' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy Key
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-claude-border bg-claude-surface p-3">
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-claude-muted">
                ANTHROPIC_BASE_URL (Endpoint Proxy Cepat)
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-xs font-semibold text-claude-ink">
                  {baseUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(baseUrl, 'url')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-claude-border bg-claude-bg px-3 py-1.5 text-xs font-medium text-claude-ink hover:bg-claude-subtle"
                >
                  {copiedField === 'url' ? (
                    <Check className="h-3.5 w-3.5 text-claude-sage" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy URL
                </button>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-claude-border bg-claude-surface px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto font-mono text-xs text-claude-muted">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-claude-clay" />
              <span className="truncate">
                export ANTHROPIC_BASE_URL="{baseUrl}" ANTHROPIC_API_KEY="{generatedKey.plainKey}"
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `Base URL: ${baseUrl}\nAPI Key: ${generatedKey.plainKey}\nLimit Kredit: ${formatUsd(generatedKey.budgetMicros)}`,
                    'share'
                  )
                }
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-claude-clay px-3 py-1.5 text-xs font-semibold text-white hover:bg-claude-clayHover"
              >
                {copiedField === 'share' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedField === 'share' ? 'Paket Tersalin!' : 'Copy Paket Siap Kirim'}
              </button>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `export ANTHROPIC_BASE_URL="${baseUrl}"\nexport ANTHROPIC_API_KEY="${generatedKey.plainKey}"`,
                    'env'
                  )
                }
                className="shrink-0 rounded-lg border border-claude-border bg-claude-bg px-3 py-1.5 text-xs font-medium text-claude-ink hover:bg-claude-subtle"
              >
                {copiedField === 'env' ? 'Env Tersalin!' : 'Copy Env Terminal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
