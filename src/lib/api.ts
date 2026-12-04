import type {
  BootstrapResponse,
  MasterKey,
  ModelRate,
  UsageLog,
  VirtualKey,
} from './types';

export const MICROS_PER_DOLLAR = 1_000_000;
const TOKEN_STORAGE_KEY = 'claude_budget_admin_token';

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function usdToMicros(dollars: number): number {
  if (!Number.isFinite(dollars) || dollars < 0) return 0;
  return Math.round(dollars * MICROS_PER_DOLLAR);
}

export function microsToUsd(micros: number): number {
  return micros / MICROS_PER_DOLLAR;
}

export function formatUsd(micros: number, precision: 2 | 4 | 6 = 2): string {
  const usd = micros / MICROS_PER_DOLLAR;
  if (precision === 2 && usd > 0 && usd < 0.01) {
    return `$${usd.toFixed(4)}`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: precision,
  }).format(usd);
}

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return 'Tidak ada';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

async function adminRequest<T>(
  route: string,
  options: RequestInit = {},
  queryParams?: Record<string, string | number | undefined>
): Promise<T> {
  const params = new URLSearchParams({ route });
  if (queryParams) {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v !== undefined && v !== '') {
        params.set(k, String(v));
      }
    }
  }

  const token = getAdminToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`/api/admin?${params.toString()}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && route !== 'login') {
    setAdminToken(null);
    window.dispatchEvent(new CustomEvent('admin-unauthorized'));
  }
  if (!res.ok) {
    throw new Error(data.error || `Request gagal (${res.status})`);
  }
  return data as T;
}

export const api = {
  login: (password: string) =>
    adminRequest<{ token: string; expires_in_secs: number }>('login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  bootstrap: () => adminRequest<BootstrapResponse>('bootstrap'),

  createMasterKey: (payload: {
    label: string;
    raw_api_key: string;
    initial_credit_micros: number;
  }) =>
    adminRequest<{ master_key: MasterKey }>('master-keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMasterKey: (payload: {
    id: string;
    label?: string;
    is_active?: boolean;
    initial_credit_micros?: number;
  }) =>
    adminRequest<{ master_key: MasterKey }>('master-keys', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMasterKey: (id: string) =>
    adminRequest<{ deleted: boolean }>('master-keys', {
      method: 'DELETE',
      body: JSON.stringify({ id, confirmed: true }),
    }),

  listVirtualKeys: (search?: string, limit = 50, offset = 0) =>
    adminRequest<{ virtual_keys: VirtualKey[] }>('virtual-keys', {}, { search, limit, offset }),

  createVirtualKey: (payload: {
    name: string;
    budget_micros: number;
    master_key_id?: string;
    raw_master_key?: string;
    master_key_label?: string;
    master_initial_credit_micros?: number;
    allowed_models?: string[];
    max_tokens_cap?: number | null;
    expires_at?: string | null;
  }) =>
    adminRequest<{
      virtual_key: VirtualKey;
      plain_api_key: string;
      created_master_key?: MasterKey | null;
    }>('virtual-keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVirtualKey: (payload: {
    id: string;
    name?: string;
    budget_micros?: number;
    is_active?: boolean;
    expires_at?: string | null;
    allowed_models?: string[] | null;
    max_tokens_cap?: number | null;
    reset_spent?: boolean;
  }) =>
    adminRequest<{ virtual_key: VirtualKey }>('virtual-keys', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteVirtualKey: (id: string) =>
    adminRequest<{ deleted: boolean }>('virtual-keys', {
      method: 'DELETE',
      body: JSON.stringify({ id, confirmed: true }),
    }),

  listUsageLogs: (virtualKeyId?: string, limit = 30, offset = 0) =>
    adminRequest<{ usage_logs: UsageLog[] }>(
      'usage-logs',
      {},
      { virtual_key_id: virtualKeyId, limit, offset }
    ),

  upsertModelPricing: (rate: ModelRate) =>
    adminRequest<{ model_rate: ModelRate }>('model-pricing', {
      method: 'POST',
      body: JSON.stringify(rate),
    }),
};
