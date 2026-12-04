import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';

interface DeleteConfirmDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  loading?: boolean;
  tableName: string;
  recordTitle: string;
  recordId: string;
  impactDescription: string;
}

export const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  open,
  onCancel,
  onConfirm,
  loading = false,
  tableName,
  recordTitle,
  recordId,
  impactDescription,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-2xl border-2 border-claude-crimson bg-claude-surface p-6 shadow-claudeFloat"
      >
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-claude-crimsonSoft text-claude-crimson">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-claude-crimson">
            KONFIRMASI PENGHAPUSAN DATA
          </h1>
        </div>

        <p className="mb-4 text-sm leading-relaxed text-claude-ink">
          Anda akan menghapus data secara permanen dari database Supabase. Tindakan ini tidak dapat
          dibatalkan setelah dieksekusi.
        </p>

        <div className="mb-5 space-y-2 rounded-xl border border-claude-border bg-claude-bg p-4 text-xs">
          <div className="flex justify-between gap-4">
            <span className="text-claude-muted">Tabel Target:</span>
            <span className="font-mono font-semibold text-claude-ink">{tableName}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-claude-muted">Nama Item:</span>
            <span className="font-semibold text-claude-ink">{recordTitle}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-claude-muted">ID Record:</span>
            <span className="truncate font-mono text-claude-muted">{recordId}</span>
          </div>
          <div className="border-t border-claude-border pt-2 text-claude-crimson">
            {impactDescription}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg border border-claude-border bg-claude-surface px-4 py-2.5 text-sm font-medium text-claude-ink transition-colors hover:bg-claude-subtle"
          >
            Batalkan
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-lg bg-claude-crimson px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            {loading ? 'Menghapus...' : 'Ya, Hapus Permanen'}
          </button>
        </div>
      </div>
    </div>
  );
};
