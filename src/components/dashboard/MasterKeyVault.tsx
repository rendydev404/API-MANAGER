import React, { useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { MasterKey } from '../../lib/types';
import { api, formatDateTime, formatUsd, usdToMicros } from '../../lib/api';
import { CustomToggle } from '../ui/CustomToggle';
import { DeleteConfirmDialog } from '../ui/DeleteConfirmDialog';
import { useToast } from '../ui/ToastProvider';

interface MasterKeyVaultProps {
  masterKeys: MasterKey[];
  onAdded: (mk: MasterKey) => void;
  onUpdated: (mk: MasterKey) => void;
  onDeleted: (id: string) => void;
}

export const MasterKeyVault: React.FC<MasterKeyVaultProps> = ({
  masterKeys,
  onAdded,
  onUpdated,
  onDeleted,
}) => {
  const { notify } = useToast();
  const [label, setLabel] = useState('');
  const [rawKey, setRawKey] = useState('');
  const [creditUsd, setCreditUsd] = useState('100');
  const [adding, setAdding] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<MasterKey | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rawKey.trim().length < 16) {
      notify('Masukkan API Key Claude asli (sk-ant-...) yang valid', 'error');
      return;
    }
    setAdding(true);
    try {
      const res = await api.createMasterKey({
        label: label.trim() || 'Anthropic Claude Master Key',
        raw_api_key: rawKey.trim(),
        initial_credit_micros: usdToMicros(parseFloat(creditUsd) || 100),
      });
      onAdded(res.master_key);
      setLabel('');
      setRawKey('');
      notify('Master Key berhasil dienkripsi dan disimpan ke Vault');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan Master Key', 'error');
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (mk: MasterKey, next: boolean) => {
    try {
      const res = await api.updateMasterKey({ id: mk.id, is_active: next });
      onUpdated(res.master_key);
      notify(
        next
          ? `Master Key "${mk.label}" diaktifkan`
          : `Master Key "${mk.label}" dinonaktifkan (semua sub-key ikut tertahan)`,
        'info'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah status Master Key', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteMasterKey(deleteTarget.id);
      onDeleted(deleteTarget.id);
      notify(`Master Key "${deleteTarget.label}" berhasil dihapus`);
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus Master Key', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-claude-border bg-claude-surface p-6 shadow-claudeCard">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-xl bg-claude-claySoft p-2.5 text-claude-clay">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-claude-ink">
              Master Key Vault (AES-256-GCM)
            </h2>
            <p className="text-xs text-claude-muted">
              Simpan API Key utama Claude Anda (misal yang memiliki saldo $100). Key asli tidak
              pernah ditampilkan kembali atau disimpan dalam teks biasa.
            </p>
          </div>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              Label Akun / Key
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Contoh: Akun Utama $100"
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3.5 py-2.5 text-sm text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div className="md:col-span-5">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              Anthropic API Key (sk-ant-...)
            </label>
            <input
              type="password"
              value={rawKey}
              onChange={(e) => setRawKey(e.target.value)}
              placeholder="sk-ant-api03-..."
              className="w-full rounded-lg border border-claude-border bg-claude-bg px-3.5 py-2.5 font-mono text-sm text-claude-ink focus:border-claude-clay focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              Total Saldo Kredit ($)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.01"
                min="1"
                value={creditUsd}
                onChange={(e) => setCreditUsd(e.target.value)}
                className="w-full rounded-lg border border-claude-border bg-claude-bg px-3 py-2.5 font-mono text-sm text-claude-ink focus:border-claude-clay focus:outline-none"
              />
              <button
                type="submit"
                disabled={adding}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-claude-clay px-4 py-2.5 text-sm font-semibold text-white hover:bg-claude-clayHover disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Simpan
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="rounded-2xl border border-claude-border bg-claude-surface shadow-claudeCard">
        <div className="border-b border-claude-border px-6 py-4">
          <h3 className="font-serif text-lg font-semibold text-claude-ink">
            Daftar Master Key Tersimpan ({masterKeys.length})
          </h3>
        </div>
        {masterKeys.length === 0 ? (
          <div className="p-8 text-center text-sm text-claude-muted">
            Belum ada Master Key di Vault. Tambahkan di atas atau langsung dari halaman Overview.
          </div>
        ) : (
          <div className="divide-y divide-claude-border">
            {masterKeys.map((mk) => (
              <div
                key={mk.id}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="rounded-lg bg-claude-subtle p-2.5 text-claude-ink">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-claude-ink">{mk.label}</div>
                    <div className="mt-0.5 font-mono text-xs text-claude-muted">
                      {mk.key_hint} · Ditambahkan {formatDateTime(mk.created_at)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-5">
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-claude-muted">
                      Saldo Pool Tercatat
                    </div>
                    <div className="font-mono text-sm font-semibold text-claude-ink">
                      {formatUsd(mk.initial_credit_micros)}
                    </div>
                  </div>
                  <CustomToggle
                    checked={mk.is_active}
                    onChange={(next) => handleToggle(mk, next)}
                    label={mk.is_active ? 'Aktif' : 'Nonaktif'}
                  />
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(mk)}
                    className="rounded-lg p-2 text-claude-muted transition-colors hover:bg-claude-crimsonSoft hover:text-claude-crimson"
                    title="Hapus Master Key"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        tableName="public.master_keys"
        recordTitle={deleteTarget ? `${deleteTarget.label} (${deleteTarget.key_hint})` : ''}
        recordId={deleteTarget?.id || ''}
        impactDescription="Master Key hanya dapat dihapus apabila seluruh Virtual Key yang menaut ke key ini sudah dihapus terlebih dahulu."
      />
    </div>
  );
};
