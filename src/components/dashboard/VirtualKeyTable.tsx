import React, { useMemo, useState } from 'react';
import {
  Clock,
  DollarSign,
  Edit3,
  FileText,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { MasterKey, VirtualKey } from '../../lib/types';
import {
  api,
  formatCompactNumber,
  formatDateTime,
  formatUsd,
  microsToUsd,
  usdToMicros,
} from '../../lib/api';
import { CustomSearchInput } from '../ui/CustomSearchInput';
import { CustomSelect } from '../ui/CustomSelect';
import { CustomToggle } from '../ui/CustomToggle';
import { CustomModal } from '../ui/CustomModal';
import { CustomDatePicker } from '../ui/CustomDatePicker';
import { DeleteConfirmDialog } from '../ui/DeleteConfirmDialog';
import { useToast } from '../ui/ToastProvider';

interface VirtualKeyTableProps {
  virtualKeys: VirtualKey[];
  masterKeys: MasterKey[];
  onUpdated: (vk: VirtualKey) => void;
  onDeleted: (id: string) => void;
  onInspectLogs: (vkId: string) => void;
}

export const VirtualKeyTable: React.FC<VirtualKeyTableProps> = ({
  virtualKeys,
  masterKeys,
  onUpdated,
  onDeleted,
  onInspectLogs,
}) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [editingKey, setEditingKey] = useState<VirtualKey | null>(null);
  const [editName, setEditName] = useState('');
  const [editBudgetUsd, setEditBudgetUsd] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<VirtualKey | null>(null);
  const [deleting, setDeleting] = useState(false);

  const masterMap = useMemo(() => {
    const map = new Map<string, MasterKey>();
    masterKeys.forEach((m) => map.set(m.id, m));
    return map;
  }, [masterKeys]);

  const getKeyStatus = (vk: VirtualKey): 'active' | 'exhausted' | 'expired' | 'disabled' => {
    if (!vk.is_active) return 'disabled';
    if (vk.spent_micros >= vk.budget_micros) return 'exhausted';
    if (vk.expires_at && new Date(vk.expires_at).getTime() <= Date.now()) return 'expired';
    return 'active';
  };

  const filtered = useMemo(() => {
    return virtualKeys.filter((vk) => {
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        vk.name.toLowerCase().includes(q) ||
        vk.key_prefix.toLowerCase().includes(q);
      if (!matchSearch) return false;
      if (statusFilter === 'all') return true;
      return getKeyStatus(vk) === statusFilter;
    });
  }, [virtualKeys, search, statusFilter]);

  const openEdit = (vk: VirtualKey) => {
    setEditingKey(vk);
    setEditName(vk.name);
    setEditBudgetUsd(microsToUsd(vk.budget_micros).toFixed(2));
    setEditExpiresAt(vk.expires_at);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKey) return;
    const usd = parseFloat(editBudgetUsd);
    if (!Number.isFinite(usd) || usd <= 0) {
      notify('Limit dolar harus lebih besar dari $0.00', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await api.updateVirtualKey({
        id: editingKey.id,
        name: editName.trim() || editingKey.name,
        budget_micros: usdToMicros(usd),
        expires_at: editExpiresAt,
      });
      onUpdated(res.virtual_key);
      setEditingKey(null);
      notify('Konfigurasi limit API Key berhasil diperbarui');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui key', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResetSpend = async (vk: VirtualKey) => {
    try {
      const res = await api.updateVirtualKey({
        id: vk.id,
        reset_spent: true,
      });
      onUpdated(res.virtual_key);
      notify(`Pemakaian "${vk.name}" berhasil di-reset ke $0.00`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mereset pemakaian', 'error');
    }
  };

  const handleToggleActive = async (vk: VirtualKey, next: boolean) => {
    try {
      const res = await api.updateVirtualKey({
        id: vk.id,
        is_active: next,
      });
      onUpdated(res.virtual_key);
      notify(next ? `Key "${vk.name}" diaktifkan` : `Key "${vk.name}" dinonaktifkan`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah status key', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteVirtualKey(deleteTarget.id);
      onDeleted(deleteTarget.id);
      notify(`Virtual Key "${deleteTarget.name}" telah dihapus permanen`);
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus key', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const renderStatusBadge = (status: 'active' | 'exhausted' | 'expired' | 'disabled') => {
    if (status === 'active') {
      return (
        <span className="inline-flex rounded-md bg-claude-sageSoft px-2.5 py-0.5 text-xs font-semibold text-claude-sage">
          Aktif
        </span>
      );
    }
    if (status === 'exhausted') {
      return (
        <span className="inline-flex rounded-md bg-claude-crimsonSoft px-2.5 py-0.5 text-xs font-semibold text-claude-crimson">
          Limit Tercapai
        </span>
      );
    }
    if (status === 'expired') {
      return (
        <span className="inline-flex rounded-md bg-claude-ochreSoft px-2.5 py-0.5 text-xs font-semibold text-claude-ochre">
          Expired
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-md bg-claude-subtle px-2.5 py-0.5 text-xs font-medium text-claude-muted">
        Nonaktif
      </span>
    );
  };

  return (
    <div className="rounded-2xl border border-claude-border bg-claude-surface shadow-claudeCard">
      <div className="flex flex-col justify-between gap-3 border-b border-claude-border p-4 sm:p-5 md:flex-row md:items-center">
        <div>
          <h3 className="font-serif text-lg font-semibold text-claude-ink">
            Daftar Virtual API Keys ({filtered.length})
          </h3>
          <p className="text-xs text-claude-muted">
            Monitor pemakaian real-time dan kendalikan batas spend setiap API key.
          </p>
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <CustomSearchInput
            value={search}
            onChange={setSearch}
            placeholder="Cari nama atau prefix key..."
            className="w-full sm:w-60"
          />
          <div className="w-full sm:w-48">
            <CustomSelect
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'Semua Status' },
                { value: 'active', label: 'Aktif & Tersedia' },
                { value: 'exhausted', label: 'Limit Spend Tercapai' },
                { value: 'expired', label: 'Waktu Habis' },
                { value: 'disabled', label: 'Dinonaktifkan' },
              ]}
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="font-serif text-base text-claude-muted">
            Belum ada Virtual API Key yang sesuai filter.
          </p>
          <p className="mt-1 text-xs text-claude-faint">
            Gunakan form generator di atas untuk membuat API key dengan batas dolar pertama Anda.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Touch-First App Card List (< md) */}
          <div className="divide-y divide-claude-border md:hidden">
            {filtered.map((vk) => {
              const status = getKeyStatus(vk);
              const pct =
                vk.budget_micros > 0
                  ? Math.min(100, (vk.spent_micros / vk.budget_micros) * 100)
                  : 100;
              const remainingMicros = Math.max(0, vk.budget_micros - vk.spent_micros);
              const barColor =
                pct >= 100
                  ? 'bg-claude-crimson'
                  : pct >= 80
                    ? 'bg-claude-ochre'
                    : 'bg-claude-sage';
              const master = masterMap.get(vk.master_key_id);

              return (
                <div key={vk.id} className="space-y-3.5 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-claude-ink">{vk.name}</span>
                        {renderStatusBadge(status)}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-claude-muted">
                        {vk.key_prefix}
                      </div>
                      {master && (
                        <div className="mt-0.5 truncate text-[11px] text-claude-faint">
                          Sumber: {master.label}
                        </div>
                      )}
                    </div>
                    <CustomToggle
                      checked={vk.is_active}
                      onChange={(next) => handleToggleActive(vk, next)}
                    />
                  </div>

                  <div className="rounded-xl border border-claude-border bg-claude-bg p-3">
                    <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
                      <span className="font-semibold text-claude-ink">
                        {formatUsd(vk.spent_micros, 4)}
                      </span>
                      <span className="text-claude-muted">Limit {formatUsd(vk.budget_micros)}</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-claude-subtle">
                      <div
                        className={`h-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between font-mono text-[11px] text-claude-muted">
                      <span>{pct.toFixed(1)}% terpakai</span>
                      <span>Sisa {formatUsd(remainingMicros)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-claude-muted">
                    <span className="font-mono">
                      {formatCompactNumber(vk.total_requests)} req · In{' '}
                      {formatCompactNumber(vk.total_input_tokens)} / Out{' '}
                      {formatCompactNumber(vk.total_output_tokens)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {vk.expires_at ? formatDateTime(vk.expires_at) : 'Tanpa Batas'}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEdit(vk)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-claude-border bg-claude-bg px-2 text-xs font-medium text-claude-ink active:bg-claude-subtle"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-claude-clay" />
                      Limit
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectLogs(vk.id)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-claude-border bg-claude-bg px-2 text-xs font-medium text-claude-ink active:bg-claude-subtle"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Logs
                    </button>
                    <button
                      type="button"
                      disabled={vk.spent_micros === 0}
                      onClick={() => handleResetSpend(vk)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-claude-border bg-claude-bg px-2 text-xs font-medium text-claude-ink disabled:opacity-40 active:bg-claude-subtle"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(vk)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-claude-crimson/30 bg-claude-crimsonSoft px-2 text-xs font-medium text-claude-crimson"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View (md+) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-claude-border bg-claude-bg text-[11px] font-semibold uppercase tracking-wider text-claude-muted">
                  <th className="px-5 py-3">Nama & Prefix Key</th>
                  <th className="px-5 py-3">Pemakaian vs Limit ($)</th>
                  <th className="px-5 py-3">Token & Request</th>
                  <th className="px-5 py-3">Batas Waktu</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-claude-border">
                {filtered.map((vk) => {
                  const status = getKeyStatus(vk);
                  const pct =
                    vk.budget_micros > 0
                      ? Math.min(100, (vk.spent_micros / vk.budget_micros) * 100)
                      : 100;
                  const remainingMicros = Math.max(0, vk.budget_micros - vk.spent_micros);
                  const barColor =
                    pct >= 100
                      ? 'bg-claude-crimson'
                      : pct >= 80
                        ? 'bg-claude-ochre'
                        : 'bg-claude-sage';
                  const master = masterMap.get(vk.master_key_id);

                  return (
                    <tr key={vk.id} className="transition-colors hover:bg-claude-bg/60">
                      <td className="px-5 py-4 align-top">
                        <div className="font-semibold text-claude-ink">{vk.name}</div>
                        <div className="mt-0.5 font-mono text-xs text-claude-muted">
                          {vk.key_prefix}
                        </div>
                        {master && (
                          <div className="mt-1 text-[11px] text-claude-faint">
                            Sumber: {master.label} ({master.key_hint})
                          </div>
                        )}
                      </td>

                      <td className="min-w-[230px] px-5 py-4 align-top">
                        <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
                          <span className="font-semibold text-claude-ink">
                            {formatUsd(vk.spent_micros, 4)}
                          </span>
                          <span className="text-claude-muted">
                            / {formatUsd(vk.budget_micros)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-claude-subtle">
                          <div
                            className={`h-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between font-mono text-[11px] text-claude-muted">
                          <span>{pct.toFixed(1)}% terpakai</span>
                          <span>Sisa {formatUsd(remainingMicros)}</span>
                        </div>
                      </td>

                      <td className="px-5 py-4 align-top font-mono text-xs tabular-nums">
                        <div className="text-claude-ink">
                          {formatCompactNumber(vk.total_requests)} req
                        </div>
                        <div className="mt-0.5 text-[11px] text-claude-muted">
                          In: {formatCompactNumber(vk.total_input_tokens)} · Out:{' '}
                          {formatCompactNumber(vk.total_output_tokens)}
                        </div>
                      </td>

                      <td className="px-5 py-4 align-top text-xs">
                        <div className="flex items-center gap-1.5 text-claude-ink">
                          <Clock className="h-3.5 w-3.5 text-claude-muted" />
                          <span>
                            {vk.expires_at ? formatDateTime(vk.expires_at) : 'Tanpa Batas'}
                          </span>
                        </div>
                        {vk.last_used_at && (
                          <div className="mt-1 text-[11px] text-claude-faint">
                            Terakhir dipakai: {formatDateTime(vk.last_used_at)}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4 align-top">
                        <div className="flex flex-col items-start gap-2">
                          {renderStatusBadge(status)}
                          <CustomToggle
                            checked={vk.is_active}
                            onChange={(next) => handleToggleActive(vk, next)}
                          />
                        </div>
                      </td>

                      <td className="px-5 py-4 align-top text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(vk)}
                            title="Ubah Limit Dolar / Waktu"
                            className="rounded-lg p-2 text-claude-muted transition-colors hover:bg-claude-subtle hover:text-claude-ink"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectLogs(vk.id)}
                            title="Lihat Riwayat Pemakaian Key Ini"
                            className="rounded-lg p-2 text-claude-muted transition-colors hover:bg-claude-subtle hover:text-claude-ink"
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                          {vk.spent_micros > 0 && (
                            <button
                              type="button"
                              onClick={() => handleResetSpend(vk)}
                              title="Reset Pemakaian ke $0.00"
                              className="rounded-lg p-2 text-claude-muted transition-colors hover:bg-claude-subtle hover:text-claude-clay"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(vk)}
                            title="Hapus Key"
                            className="rounded-lg p-2 text-claude-muted transition-colors hover:bg-claude-crimsonSoft hover:text-claude-crimson"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Edit Budget Modal */}
      <CustomModal
        open={Boolean(editingKey)}
        onClose={() => setEditingKey(null)}
        title="Ubah Batas Spend & Durasi Key"
        subtitle={editingKey ? `Prefix: ${editingKey.key_prefix}` : undefined}
      >
        {editingKey && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
                Nama API Key
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-lg border border-claude-border bg-claude-bg px-3.5 py-2.5 text-sm text-claude-ink focus:border-claude-clay focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
                Batas Maksimal Kredit (USD)
              </label>
              <div className="flex items-center rounded-lg border border-claude-border bg-claude-bg focus-within:border-claude-clay">
                <DollarSign className="ml-3 h-4 w-4 text-claude-clay" />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={editBudgetUsd}
                  onChange={(e) => setEditBudgetUsd(e.target.value)}
                  className="w-full bg-transparent px-2 py-2.5 font-mono text-sm font-semibold text-claude-ink focus:outline-none"
                />
              </div>
              <p className="mt-1 text-xs text-claude-muted">
                Pemakaian saat ini: {formatUsd(editingKey.spent_micros, 4)}
              </p>
            </div>

            <CustomDatePicker
              label="Batas Waktu Aktif"
              value={editExpiresAt}
              onChange={setEditExpiresAt}
            />

            <div className="flex justify-end gap-2.5 border-t border-claude-border pt-4">
              <button
                type="button"
                onClick={() => setEditingKey(null)}
                className="rounded-lg border border-claude-border px-4 py-2 text-sm font-medium text-claude-ink hover:bg-claude-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-lg bg-claude-clay px-4 py-2 text-sm font-semibold text-white hover:bg-claude-clayHover disabled:opacity-50"
              >
                {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        )}
      </CustomModal>

      {/* Mandatory Big Headline Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        tableName="public.virtual_keys (+ cascade public.usage_logs)"
        recordTitle={deleteTarget ? `${deleteTarget.name} (${deleteTarget.key_prefix})` : ''}
        recordId={deleteTarget?.id || ''}
        impactDescription="API key proxy ini akan langsung mati permanen dan seluruh riwayat usage_logs milik key ini ikut terhapus."
      />
    </div>
  );
};
