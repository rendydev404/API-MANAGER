export interface MasterKey {
  id: string;
  label: string;
  key_hint: string;
  initial_credit_micros: number;
  is_active: boolean;
  created_at: string;
}

export interface VirtualKey {
  id: string;
  master_key_id: string;
  name: string;
  key_prefix: string;
  budget_micros: number;
  spent_micros: number;
  reserved_micros: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cache_write_tokens: number;
  total_cache_read_tokens: number;
  total_requests: number;
  allowed_models: string[] | null;
  max_tokens_cap: number | null;
  expires_at: string | null;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface UsageLog {
  id: string;
  virtual_key_id: string;
  key_name_snapshot: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  cost_micros: number;
  latency_ms: number;
  status_code: number;
  is_stream: boolean;
  created_at: string;
}

export interface ModelRate {
  id?: string;
  model_pattern: string;
  display_name: string;
  input_micros_per_mtok: number;
  output_micros_per_mtok: number;
  cache_write_micros_per_mtok: number;
  cache_read_micros_per_mtok: number;
  updated_at?: string;
}

export interface DashboardSummary {
  total_master_credit_micros: number;
  active_master_keys: number;
  total_allocated_budget_micros: number;
  total_spent_micros: number;
  active_virtual_keys: number;
  exhausted_virtual_keys: number;
  total_requests_all_time: number;
}

export interface BootstrapResponse {
  summary: DashboardSummary;
  master_keys: MasterKey[];
  virtual_keys: VirtualKey[];
  model_pricing: ModelRate[];
}

export type ActiveNavTab = 'overview' | 'keys' | 'vault' | 'logs' | 'pricing' | 'quickstart';
