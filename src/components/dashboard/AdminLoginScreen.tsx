import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { api, setAdminToken } from '../../lib/api';

interface AdminLoginScreenProps {
  onSuccess: () => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({ onSuccess }) => {
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Masukkan password admin terlebih dahulu.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(password);
      setAdminToken(res.token);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke dashboard');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-claude-bg px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-claude-border bg-claude-surface p-8 shadow-claudeCard">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-claude-claySoft text-claude-clay">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-claude-ink">
              Claude Budget Console
            </h1>
            <p className="text-xs text-claude-muted">
              Precision Dollar-Capped API Proxy Manager
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-claude-muted">
              Admin Password
            </label>
            <div className="relative flex items-center rounded-lg border border-claude-border bg-claude-bg focus-within:border-claude-clay focus-within:ring-2 focus-within:ring-claude-clay/20">
              <Lock className="ml-3.5 h-4 w-4 shrink-0 text-claude-muted" />
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan ADMIN_PASSWORD..."
                autoFocus
                className="w-full bg-transparent px-3 py-2.5 text-sm text-claude-ink placeholder:text-claude-faint focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label="Tampilkan password"
                className="mr-2.5 rounded-md p-1 text-claude-muted hover:text-claude-ink"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-claude-crimson/40 bg-claude-crimsonSoft px-3.5 py-2.5 text-xs font-medium text-claude-crimson">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-claude-clay px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-claude-clayHover disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Memverifikasi...' : 'Masuk ke Console'}
          </button>
        </form>

        <div className="mt-6 border-t border-claude-border pt-4 text-center text-[11px] text-claude-muted">
          Dilindungi oleh sesi HMAC-SHA256 & enkripsi vault AES-256-GCM
        </div>
      </div>
    </div>
  );
};
