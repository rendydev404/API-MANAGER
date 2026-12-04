import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Coins,
  Copy,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import type {
  ActiveNavTab,
  DashboardSummary,
  MasterKey,
  ModelRate,
  VirtualKey,
} from './lib/types';
import { api, getAdminToken, setAdminToken } from './lib/api';
import { AdminLoginScreen } from './components/dashboard/AdminLoginScreen';
import { BudgetOverviewCards } from './components/dashboard/BudgetOverviewCards';
import { QuickGeneratorCard } from './components/dashboard/QuickGeneratorCard';
import { VirtualKeyTable } from './components/dashboard/VirtualKeyTable';
import { MasterKeyVault } from './components/dashboard/MasterKeyVault';
import { UsageLogsPanel } from './components/dashboard/UsageLogsPanel';
import { PricingConfigPanel } from './components/dashboard/PricingConfigPanel';
import { QuickstartPanel } from './components/dashboard/QuickstartPanel';
import { BrandLogo } from './components/ui/BrandLogo';
import { useToast } from './components/ui/ToastProvider';

const EMPTY_SUMMARY: DashboardSummary = {
  total_master_credit_micros: 0,
  active_master_keys: 0,
  total_allocated_budget_micros: 0,
  total_spent_micros: 0,
  active_virtual_keys: 0,
  exhausted_virtual_keys: 0,
  total_requests_all_time: 0,
};

function recomputeSummary(masters: MasterKey[], virtuals: VirtualKey[]): DashboardSummary {
  const activeMasters = masters.filter((m) => m.is_active);
  const totalMasterCredit = activeMasters.reduce((acc, m) => acc + m.initial_credit_micros, 0);
  const totalAllocated = virtuals
    .filter((v) => v.is_active)
    .reduce((acc, v) => acc + v.budget_micros, 0);
  const totalSpent = virtuals.reduce((acc, v) => acc + v.spent_micros, 0);
  const now = Date.now();
  const activeVirtuals = virtuals.filter(
    (v) =>
      v.is_active &&
      v.spent_micros < v.budget_micros &&
      (!v.expires_at || new Date(v.expires_at).getTime() > now)
  ).length;
  const exhaustedVirtuals = virtuals.filter((v) => v.spent_micros >= v.budget_micros).length;
  const totalReq = virtuals.reduce((acc, v) => acc + v.total_requests, 0);

  return {
    total_master_credit_micros: totalMasterCredit,
    active_master_keys: activeMasters.length,
    total_allocated_budget_micros: totalAllocated,
    total_spent_micros: totalSpent,
    active_virtual_keys: activeVirtuals,
    exhausted_virtual_keys: exhaustedVirtuals,
    total_requests_all_time: totalReq,
  };
}

export const App: React.FC = () => {
  const { notify } = useToast();
  const [authed, setAuthed] = useState<boolean>(() => Boolean(getAdminToken()));
  const [darkMode, setDarkMode] = useState<boolean>(
    () => localStorage.getItem('claude_theme') === 'dark'
  );
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveNavTab>('overview');
  const [logFilterKeyId, setLogFilterKeyId] = useState<string>('');
  const [copiedBaseUrl, setCopiedBaseUrl] = useState(false);

  const proxyBaseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://api-manager-eosin.vercel.app';

  const handleCopyBaseUrl = async () => {
    await navigator.clipboard.writeText(proxyBaseUrl);
    setCopiedBaseUrl(true);
    notify('Base URL Proxy berhasil disalin');
    setTimeout(() => setCopiedBaseUrl(false), 2000);
  };

  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY);
  const [masterKeys, setMasterKeys] = useState<MasterKey[]>([]);
  const [virtualKeys, setVirtualKeys] = useState<VirtualKey[]>([]);
  const [modelPricing, setModelPricing] = useState<ModelRate[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('claude_theme', 'dark');
      metaTheme?.setAttribute('content', '#141413');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('claude_theme', 'light');
      metaTheme?.setAttribute('content', '#FAF9F5');
    }
  }, [darkMode]);

  useEffect(() => {
    const onUnauth = () => setAuthed(false);
    window.addEventListener('admin-unauthorized', onUnauth);
    return () => window.removeEventListener('admin-unauthorized', onUnauth);
  }, []);

  const loadBootstrap = useCallback(async () => {
    if (!getAdminToken()) return;
    setLoading(true);
    try {
      const data = await api.bootstrap();
      setSummary(data.summary);
      setMasterKeys(data.master_keys);
      setVirtualKeys(data.virtual_keys);
      setModelPricing(data.model_pricing);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memuat data dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (authed) {
      loadBootstrap();
    }
  }, [authed, loadBootstrap]);

  const syncLocalSummary = (nextMasters: MasterKey[], nextVirtuals: VirtualKey[]) => {
    setSummary(recomputeSummary(nextMasters, nextVirtuals));
  };

  if (!authed) {
    return <AdminLoginScreen onSuccess={() => setAuthed(true)} />;
  }

  const navItems: {
    id: ActiveNavTab;
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
    count?: number;
  }[] = [
    {
      id: 'overview',
      label: 'Overview & Generate',
      mobileLabel: 'Home',
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      id: 'keys',
      label: 'Virtual API Keys',
      mobileLabel: 'API Keys',
      icon: <KeyRound className="h-4 w-4" />,
      count: virtualKeys.length,
    },
    {
      id: 'vault',
      label: 'Master Key Vault',
      mobileLabel: 'Vault',
      icon: <Shield className="h-4 w-4" />,
      count: masterKeys.length,
    },
    {
      id: 'logs',
      label: 'Usage Telemetry',
      mobileLabel: 'Logs',
      icon: <Activity className="h-4 w-4" />,
    },
    {
      id: 'pricing',
      label: 'Model Pricing',
      mobileLabel: 'Pricing',
      icon: <Coins className="h-4 w-4" />,
    },
    {
      id: 'quickstart',
      label: 'SDK Quickstart',
      mobileLabel: 'SDK',
      icon: <Code2 className="h-4 w-4" />,
    },
  ];

  const primaryBottomTabs = navItems.slice(0, 4);
  const isSecondaryTabActive = activeTab === 'pricing' || activeTab === 'quickstart';

  const switchTab = (tab: ActiveNavTab) => {
    if (tab !== 'logs') setLogFilterKeyId('');
    setActiveTab(tab);
    setMoreSheetOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleInspectLogs = (vkId: string) => {
    setLogFilterKeyId(vkId);
    setActiveTab('logs');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    setAdminToken(null);
    setAuthed(false);
    setMoreSheetOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-claude-bg text-claude-ink">
      {/* Desktop Claude Console Left Sidebar (lg+) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-claude-border bg-claude-sidebar lg:flex">
        <div className="flex items-center gap-2.5 border-b border-claude-border px-5 py-4">
          <BrandLogo size="sm" />
          <div>
            <div className="font-serif text-base font-semibold leading-tight text-claude-ink">
              Claude Budget
            </div>
            <div className="text-[11px] text-claude-muted">Rust Proxy Console</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors ${
                  active
                    ? 'bg-claude-surface font-semibold text-claude-ink shadow-claudeCard'
                    : 'text-claude-muted hover:bg-claude-subtle/70 hover:text-claude-ink'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={active ? 'text-claude-clay' : 'text-claude-muted'}>
                    {item.icon}
                  </span>
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span className="rounded-md bg-claude-subtle px-2 py-0.5 font-mono text-[11px] text-claude-muted">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-claude-border p-3">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium text-claude-muted transition-colors hover:bg-claude-subtle hover:text-claude-ink"
          >
            <span className="flex items-center gap-2">
              {darkMode ? (
                <Sun className="h-4 w-4 text-claude-clay" />
              ) : (
                <Moon className="h-4 w-4 text-claude-clay" />
              )}
              {darkMode ? 'Claude Warm Light' : 'Claude Charcoal Dark'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-claude-muted transition-colors hover:bg-claude-crimsonSoft hover:text-claude-crimson"
          >
            <LogOut className="h-4 w-4" />
            Keluar Sesi Admin
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-claude-border bg-claude-bg/95 px-4 py-3 backdrop-blur-sm sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="lg:hidden">
              <BrandLogo size="sm" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-serif text-lg font-semibold text-claude-ink sm:text-xl">
                {navItems.find((n) => n.id === activeTab)?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleCopyBaseUrl}
              title="Salin Base URL Proxy"
              className="hidden items-center gap-2 rounded-lg border border-claude-border bg-claude-surface px-3 py-1.5 font-mono text-xs text-claude-ink transition-colors hover:border-claude-clay md:flex"
            >
              <span className="h-2 w-2 rounded-full bg-claude-sage" />
              <span className="max-w-[240px] truncate">{proxyBaseUrl}</span>
              {copiedBaseUrl ? (
                <Check className="h-3.5 w-3.5 text-claude-sage" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-claude-clay" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Ganti tema warna"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-claude-border bg-claude-surface text-claude-ink lg:hidden"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-claude-clay" />
              ) : (
                <Moon className="h-4 w-4 text-claude-clay" />
              )}
            </button>

            <button
              type="button"
              onClick={loadBootstrap}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-claude-border bg-claude-surface px-3 text-xs font-medium text-claude-ink transition-colors hover:bg-claude-subtle"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-claude-clay' : ''}`}
              />
              <span className="hidden sm:inline">Sinkronkan</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 p-4 pb-24 sm:space-y-6 sm:p-6 sm:pb-28 lg:pb-8">
          {/* Ready-to-Use Proxy Base URL Card (Always visible on Overview & API Keys) */}
          {(activeTab === 'overview' || activeTab === 'keys') && (
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-claude-border bg-claude-surface px-4 py-3.5 shadow-claudeCard sm:flex-row sm:items-center sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-claude-claySoft text-claude-clay">
                  <Globe className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-claude-muted">
                    <span>Base URL Proxy (Siap Pakai)</span>
                    <span className="inline-flex items-center gap-1 rounded bg-claude-sageSoft px-1.5 py-0.5 text-[10px] text-claude-sage">
                      Online
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-xs font-semibold text-claude-ink sm:text-sm">
                    {proxyBaseUrl}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyBaseUrl}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-claude-clay px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-claude-clayHover"
              >
                {copiedBaseUrl ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedBaseUrl ? 'Base URL Tersalin' : 'Copy Base URL'}
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <>
              <BudgetOverviewCards summary={summary} />
              <QuickGeneratorCard
                masterKeys={masterKeys}
                modelPricing={modelPricing}
                onCreated={(newVk, newMaster) => {
                  const nextMasters = newMaster ? [newMaster, ...masterKeys] : masterKeys;
                  const nextVirtuals = [newVk, ...virtualKeys];
                  if (newMaster) setMasterKeys(nextMasters);
                  setVirtualKeys(nextVirtuals);
                  syncLocalSummary(nextMasters, nextVirtuals);
                }}
              />
              <VirtualKeyTable
                virtualKeys={virtualKeys}
                masterKeys={masterKeys}
                onUpdated={(updated) => {
                  const next = virtualKeys.map((v) => (v.id === updated.id ? updated : v));
                  setVirtualKeys(next);
                  syncLocalSummary(masterKeys, next);
                }}
                onDeleted={(deletedId) => {
                  const next = virtualKeys.filter((v) => v.id !== deletedId);
                  setVirtualKeys(next);
                  syncLocalSummary(masterKeys, next);
                }}
                onInspectLogs={handleInspectLogs}
              />
            </>
          )}

          {activeTab === 'keys' && (
            <>
              <QuickGeneratorCard
                masterKeys={masterKeys}
                modelPricing={modelPricing}
                onCreated={(newVk, newMaster) => {
                  const nextMasters = newMaster ? [newMaster, ...masterKeys] : masterKeys;
                  const nextVirtuals = [newVk, ...virtualKeys];
                  if (newMaster) setMasterKeys(nextMasters);
                  setVirtualKeys(nextVirtuals);
                  syncLocalSummary(nextMasters, nextVirtuals);
                }}
              />
              <VirtualKeyTable
                virtualKeys={virtualKeys}
                masterKeys={masterKeys}
                onUpdated={(updated) => {
                  const next = virtualKeys.map((v) => (v.id === updated.id ? updated : v));
                  setVirtualKeys(next);
                  syncLocalSummary(masterKeys, next);
                }}
                onDeleted={(deletedId) => {
                  const next = virtualKeys.filter((v) => v.id !== deletedId);
                  setVirtualKeys(next);
                  syncLocalSummary(masterKeys, next);
                }}
                onInspectLogs={handleInspectLogs}
              />
            </>
          )}

          {activeTab === 'vault' && (
            <MasterKeyVault
              masterKeys={masterKeys}
              onAdded={(mk) => {
                const next = [mk, ...masterKeys];
                setMasterKeys(next);
                syncLocalSummary(next, virtualKeys);
              }}
              onUpdated={(mk) => {
                const next = masterKeys.map((m) => (m.id === mk.id ? mk : m));
                setMasterKeys(next);
                syncLocalSummary(next, virtualKeys);
              }}
              onDeleted={(id) => {
                const next = masterKeys.filter((m) => m.id !== id);
                setMasterKeys(next);
                syncLocalSummary(next, virtualKeys);
              }}
            />
          )}

          {activeTab === 'logs' && (
            <UsageLogsPanel virtualKeys={virtualKeys} initialKeyFilter={logFilterKeyId} />
          )}

          {activeTab === 'pricing' && (
            <PricingConfigPanel
              rates={modelPricing}
              onRateSaved={(saved) => {
                setModelPricing((prev) => {
                  const exists = prev.some((p) => p.model_pattern === saved.model_pattern);
                  if (exists) {
                    return prev.map((p) =>
                      p.model_pattern === saved.model_pattern ? saved : p
                    );
                  }
                  return [saved, ...prev];
                });
              }}
            />
          )}

          {activeTab === 'quickstart' && <QuickstartPanel />}
        </main>
      </div>

      {/* Mobile More Bottom Sheet (Pricing, SDK Quickstart, Logout) */}
      {moreSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMoreSheetOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl border-t border-claude-border bg-claude-surface p-4 pb-8 shadow-claudeFloat">
            <div className="mb-3 flex items-center justify-between border-b border-claude-border pb-3">
              <span className="font-serif text-base font-semibold text-claude-ink">
                Menu Lainnya
              </span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="rounded-lg p-1.5 text-claude-muted hover:bg-claude-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => switchTab('pricing')}
                className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-4 text-left text-sm font-medium ${
                  activeTab === 'pricing'
                    ? 'bg-claude-claySoft text-claude-ink font-semibold'
                    : 'text-claude-ink hover:bg-claude-subtle'
                }`}
              >
                <Coins className="h-4 w-4 text-claude-clay" />
                Konfigurasi Tarif Model Claude
              </button>

              <button
                type="button"
                onClick={() => switchTab('quickstart')}
                className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-4 text-left text-sm font-medium ${
                  activeTab === 'quickstart'
                    ? 'bg-claude-claySoft text-claude-ink font-semibold'
                    : 'text-claude-ink hover:bg-claude-subtle'
                }`}
              >
                <Code2 className="h-4 w-4 text-claude-clay" />
                Panduan Integrasi SDK & CLI
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-4 text-left text-sm font-medium text-claude-crimson hover:bg-claude-crimsonSoft"
              >
                <LogOut className="h-4 w-4" />
                Keluar dari Sesi Admin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Native App-Style Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Navigasi Utama Mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-claude-border bg-claude-surface/95 backdrop-blur-md lg:hidden pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {primaryBottomTabs.map((tab) => {
            const active = activeTab === tab.id && !moreSheetOpen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  active ? 'text-claude-clay' : 'text-claude-muted hover:text-claude-ink'
                }`}
              >
                {active && (
                  <span className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-claude-clay" />
                )}
                <div className="relative flex items-center justify-center">
                  {tab.icon}
                  {tab.count !== undefined && tab.count > 0 && (
                    <span className="absolute -right-3.5 -top-1.5 rounded-full bg-claude-subtle px-1.5 font-mono text-[9px] font-semibold text-claude-ink">
                      {tab.count}
                    </span>
                  )}
                </div>
                <span className={`text-[11px] ${active ? 'font-semibold' : 'font-medium'}`}>
                  {tab.mobileLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreSheetOpen((o) => !o)}
            className={`relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 transition-colors ${
              isSecondaryTabActive || moreSheetOpen
                ? 'text-claude-clay'
                : 'text-claude-muted hover:text-claude-ink'
            }`}
          >
            {(isSecondaryTabActive || moreSheetOpen) && (
              <span className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-claude-clay" />
            )}
            <MoreHorizontal className="h-4 w-4" />
            <span
              className={`text-[11px] ${
                isSecondaryTabActive || moreSheetOpen ? 'font-semibold' : 'font-medium'
              }`}
            >
              Lainnya
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
};
