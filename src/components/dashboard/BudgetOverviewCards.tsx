import React from 'react';
import { Activity, DollarSign, Key, ShieldAlert, Wallet } from 'lucide-react';
import type { DashboardSummary } from '../../lib/types';
import { formatCompactNumber, formatUsd } from '../../lib/api';

interface BudgetOverviewCardsProps {
  summary: DashboardSummary;
}

export const BudgetOverviewCards: React.FC<BudgetOverviewCardsProps> = ({ summary }) => {
  const remainingRealCredit = Math.max(
    0,
    summary.total_master_credit_micros - summary.total_spent_micros
  );
  const poolPercentSpent =
    summary.total_master_credit_micros > 0
      ? Math.min(100, (summary.total_spent_micros / summary.total_master_credit_micros) * 100)
      : 0;
  const poolPercentAllocated =
    summary.total_master_credit_micros > 0
      ? Math.min(
          100,
          (summary.total_allocated_budget_micros / summary.total_master_credit_micros) * 100
        )
      : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-claude-border bg-claude-surface p-5 shadow-claudeCard">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-claude-muted">
              Sisa Kredit Claude Utama
            </span>
            <div className="rounded-lg bg-claude-claySoft p-2 text-claude-clay">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-semibold tabular-nums text-claude-ink">
            {formatUsd(remainingRealCredit)}
          </div>
          <div className="mt-1 text-xs text-claude-muted">
            Dari total pool {formatUsd(summary.total_master_credit_micros)} ({summary.active_master_keys}{' '}
            Master Key)
          </div>
        </div>

        <div className="rounded-xl border border-claude-border bg-claude-surface p-5 shadow-claudeCard">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-claude-muted">
              Total Kredit Terpakai
            </span>
            <div className="rounded-lg bg-claude-sageSoft p-2 text-claude-sage">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-semibold tabular-nums text-claude-ink">
            {formatUsd(summary.total_spent_micros, 4)}
          </div>
          <div className="mt-1 text-xs text-claude-muted">
            {poolPercentSpent.toFixed(2)}% dari total kredit utama
          </div>
        </div>

        <div className="rounded-xl border border-claude-border bg-claude-surface p-5 shadow-claudeCard">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-claude-muted">
              Total Limit Dialokasikan
            </span>
            <div className="rounded-lg bg-claude-ochreSoft p-2 text-claude-ochre">
              <Key className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-semibold tabular-nums text-claude-ink">
            {formatUsd(summary.total_allocated_budget_micros)}
          </div>
          <div className="mt-1 text-xs text-claude-muted">
            {summary.active_virtual_keys} key aktif siap pakai
          </div>
        </div>

        <div className="rounded-xl border border-claude-border bg-claude-surface p-5 shadow-claudeCard">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-claude-muted">
              Request & Auto-Blocked
            </span>
            <div className="rounded-lg bg-claude-crimsonSoft p-2 text-claude-crimson">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-semibold tabular-nums text-claude-ink">
            {formatCompactNumber(summary.total_requests_all_time)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-claude-muted">
            <ShieldAlert className="h-3.5 w-3.5 text-claude-crimson" />
            <span>{summary.exhausted_virtual_keys} key berhenti tepat di limit</span>
          </div>
        </div>
      </div>

      {/* Solid Allocation Bar (Zero Gradient) */}
      <div className="rounded-xl border border-claude-border bg-claude-surface px-5 py-4 shadow-claudeCard">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-claude-ink">
            Peta Pemakaian Kredit Utama ({formatUsd(summary.total_master_credit_micros)})
          </span>
          <div className="flex items-center gap-4 font-mono text-[11px] text-claude-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-claude-clay" />
              Terpakai: {formatUsd(summary.total_spent_micros)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-claude-borderStrong" />
              Batas Alokasi Key: {formatUsd(summary.total_allocated_budget_micros)}
            </span>
          </div>
        </div>
        <div className="relative h-3 w-full overflow-hidden rounded-full bg-claude-subtle">
          <div
            className="absolute left-0 top-0 h-full bg-claude-borderStrong transition-all duration-300"
            style={{ width: `${poolPercentAllocated}%` }}
          />
          <div
            className="absolute left-0 top-0 h-full bg-claude-clay transition-all duration-300"
            style={{ width: `${poolPercentSpent}%` }}
          />
        </div>
      </div>
    </div>
  );
};
