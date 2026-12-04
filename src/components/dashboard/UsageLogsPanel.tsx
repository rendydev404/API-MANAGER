import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Zap } from 'lucide-react';
import type { UsageLog, VirtualKey } from '../../lib/types';
import { api, formatDateTime, formatUsd } from '../../lib/api';
import { CustomSelect } from '../ui/CustomSelect';
import { useToast } from '../ui/ToastProvider';

interface UsageLogsPanelProps {
  virtualKeys: VirtualKey[];
  initialKeyFilter?: string;
}

const PAGE_SIZE = 25;

export const UsageLogsPanel: React.FC<UsageLogsPanelProps> = ({
  virtualKeys,
  initialKeyFilter = '',
}) => {
  const { notify } = useToast();
  const [selectedKeyId, setSelectedKeyId] = useState(initialKeyFilter);
  const [offset, setOffset] = useState(0);
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setSelectedKeyId(initialKeyFilter);
    setOffset(0);
  }, [initialKeyFilter]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listUsageLogs(selectedKeyId || undefined, PAGE_SIZE, offset);
      setLogs(res.usage_logs);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memuat riwayat pemakaian', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedKeyId, offset, notify]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="rounded-2xl border border-claude-border bg-claude-surface shadow-claudeCard">
      <div className="flex flex-col justify-between gap-3 border-b border-claude-border p-4 sm:p-5 md:flex-row md:items-center">
        <div>
          <h2 className="font-serif text-xl font-semibold text-claude-ink">
            Riwayat Request & Telemetry Biaya
          </h2>
          <p className="text-xs text-claude-muted">
            Log terpaginasi berkecepatan tinggi dengan rincian token input, output, cache, dan
            latensi.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="w-full sm:w-64">
            <CustomSelect
              value={selectedKeyId}
              onChange={(val) => {
                setSelectedKeyId(val);
                setOffset(0);
              }}
              options={[
                { value: '', label: 'Semua Virtual API Keys' },
                ...virtualKeys.map((vk) => ({
                  value: vk.id,
                  label: vk.name,
                  sublabel: vk.key_prefix,
                })),
              ]}
            />
          </div>
          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-claude-border bg-claude-bg px-3.5 py-2 text-xs font-medium text-claude-ink hover:bg-claude-subtle"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-claude-clay' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="p-12 text-center text-sm text-claude-muted">
          {loading ? 'Memuat log pemakaian...' : 'Belum ada riwayat panggilan API yang tercatat.'}
        </div>
      ) : (
        <>
          {/* Mobile Telemetry Cards (< md) */}
          <div className="divide-y divide-claude-border md:hidden">
            {logs.map((log) => (
              <div key={log.id} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-claude-ink">{log.key_name_snapshot}</div>
                    <div className="font-mono text-[11px] text-claude-muted">
                      {formatDateTime(log.created_at)}
                    </div>
                  </div>
                  <span className="rounded-lg bg-claude-claySoft px-2.5 py-1 font-mono text-xs font-semibold text-claude-clay">
                    {formatUsd(log.cost_micros, 6)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span className="rounded-md bg-claude-subtle px-2 py-0.5 text-claude-ink">
                    {log.model}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      log.status_code < 400
                        ? 'bg-claude-sageSoft text-claude-sage'
                        : 'bg-claude-crimsonSoft text-claude-crimson'
                    }`}
                  >
                    HTTP {log.status_code}
                  </span>
                  {log.is_stream && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-claude-muted">
                      <Zap className="h-3 w-3 text-claude-clay" />
                      SSE
                    </span>
                  )}
                  <span className="text-[11px] text-claude-muted">{log.latency_ms}ms</span>
                </div>

                <div className="font-mono text-xs text-claude-muted">
                  In: {log.input_tokens.toLocaleString()} · Out: {log.output_tokens.toLocaleString()}
                  {(log.cache_read_tokens > 0 || log.cache_write_tokens > 0) && (
                    <span>
                      {' '}
                      · Cache R:{log.cache_read_tokens} W:{log.cache_write_tokens}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Telemetry Table (md+) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-claude-border bg-claude-bg text-[11px] font-semibold uppercase tracking-wider text-claude-muted">
                  <th className="px-5 py-3">Waktu</th>
                  <th className="px-5 py-3">API Key</th>
                  <th className="px-5 py-3">Model Claude</th>
                  <th className="px-5 py-3">Tokens (In / Out / Cache)</th>
                  <th className="px-5 py-3">Biaya (USD)</th>
                  <th className="px-5 py-3">Mode & Latensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-claude-border font-mono tabular-nums">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-claude-bg/60">
                    <td className="px-5 py-3 text-claude-muted">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-5 py-3 font-sans font-medium text-claude-ink">
                      {log.key_name_snapshot}
                    </td>
                    <td className="px-5 py-3">
                      <span className="rounded-md bg-claude-subtle px-2 py-0.5 text-claude-ink">
                        {log.model}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-claude-ink">
                      {log.input_tokens.toLocaleString()} / {log.output_tokens.toLocaleString()}
                      {(log.cache_read_tokens > 0 || log.cache_write_tokens > 0) && (
                        <span className="ml-1.5 text-claude-muted">
                          (Cache R:{log.cache_read_tokens} W:{log.cache_write_tokens})
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 font-semibold text-claude-clay">
                      {formatUsd(log.cost_micros, 6)}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            log.status_code < 400
                              ? 'bg-claude-sageSoft text-claude-sage'
                              : 'bg-claude-crimsonSoft text-claude-crimson'
                          }`}
                        >
                          HTTP {log.status_code}
                        </span>
                        {log.is_stream && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-claude-muted">
                            <Zap className="h-3 w-3 text-claude-clay" />
                            SSE
                          </span>
                        )}
                        <span className="text-claude-muted">{log.latency_ms}ms</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="flex items-center justify-between border-t border-claude-border px-4 py-3.5 text-xs text-claude-muted sm:px-5">
        <span>Menampilkan {logs.length} baris</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={offset === 0 || loading}
            onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-claude-border px-3 py-1.5 font-medium text-claude-ink hover:bg-claude-subtle disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Sebelumnya
          </button>
          <button
            type="button"
            disabled={logs.length < PAGE_SIZE || loading}
            onClick={() => setOffset((o) => o + PAGE_SIZE)}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-claude-border px-3 py-1.5 font-medium text-claude-ink hover:bg-claude-subtle disabled:opacity-40"
          >
            Berikutnya
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
