-- ============================================================================
-- Claude API Budget Manager & Ultra-Fast Proxy
-- Database: Supabase PostgreSQL
-- Rules Enforced:
--   1. Microdollar BIGINT precision ($1.00 = 1,000,000 microdollars)
--   2. Specific column projections (Zero SELECT *)
--   3. Composite & partial B-Tree indexes for sub-millisecond lookups
--   4. Atomic single-roundtrip RPCs to eliminate race conditions & N+1 queries
--   5. Full Row-Level Security (RLS) lockdown (Service Role access only)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. MASTER KEYS (Encrypted Anthropic Claude API Keys Vault)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.master_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    label TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    encrypted_key TEXT NOT NULL,
    nonce TEXT NOT NULL,
    initial_credit_micros BIGINT NOT NULL DEFAULT 100000000 CHECK (initial_credit_micros >= 0),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_master_keys_created_desc
    ON public.master_keys (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_master_keys_active
    ON public.master_keys (id) WHERE is_active = true;

-- ----------------------------------------------------------------------------
-- 2. VIRTUAL KEYS (Budget-Capped Proxy API Keys)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.virtual_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_key_id UUID NOT NULL REFERENCES public.master_keys(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    budget_micros BIGINT NOT NULL CHECK (budget_micros >= 0),
    spent_micros BIGINT NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
    reserved_micros BIGINT NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
    total_input_tokens BIGINT NOT NULL DEFAULT 0,
    total_output_tokens BIGINT NOT NULL DEFAULT 0,
    total_cache_write_tokens BIGINT NOT NULL DEFAULT 0,
    total_cache_read_tokens BIGINT NOT NULL DEFAULT 0,
    total_requests BIGINT NOT NULL DEFAULT 0,
    allowed_models TEXT[] DEFAULT NULL,
    max_tokens_cap INTEGER DEFAULT NULL CHECK (max_tokens_cap IS NULL OR max_tokens_cap > 0),
    expires_at TIMESTAMPTZ DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_used_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Partial index on active keys for <1ms proxy authentication
CREATE UNIQUE INDEX IF NOT EXISTS idx_virtual_keys_active_hash
    ON public.virtual_keys (key_hash) WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_virtual_keys_master_created
    ON public.virtual_keys (master_key_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_virtual_keys_created_desc
    ON public.virtual_keys (created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. MODEL PRICING (Configurable Token Rates per 1 Million Tokens in Micros)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.model_pricing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_pattern TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    input_micros_per_mtok BIGINT NOT NULL CHECK (input_micros_per_mtok >= 0),
    output_micros_per_mtok BIGINT NOT NULL CHECK (output_micros_per_mtok >= 0),
    cache_write_micros_per_mtok BIGINT NOT NULL CHECK (cache_write_micros_per_mtok >= 0),
    cache_read_micros_per_mtok BIGINT NOT NULL CHECK (cache_read_micros_per_mtok >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_model_pricing_pattern
    ON public.model_pricing (model_pattern);

-- Seed Official Anthropic Claude Model Pricing ($1.00 = 1,000,000 micros)
INSERT INTO public.model_pricing (
    model_pattern, display_name,
    input_micros_per_mtok, output_micros_per_mtok,
    cache_write_micros_per_mtok, cache_read_micros_per_mtok
) VALUES
    ('claude-opus-5-5',   'Claude Opus 5.5',    4000000, 20000000,  5000000,  200000),
    ('claude-sonnet-5-5', 'Claude Sonnet 5.5',  2000000, 10000000,  2500000,  100000),
    ('claude-haiku-5-5',  'Claude Haiku 5.5',    100000,   500000,   125000,   10000),
    ('claude-fable-5-2',  'Claude Fable 5.2',   8000000, 40000000, 10000000,  200000),
    ('claude-fable-5-1',  'Claude Fable 5.1',   8000000, 40000000, 10000000,  200000),
    ('claude-fable-5',    'Claude Fable 5',     8000000, 40000000, 10000000,  200000),
    ('claude-opus-5',     'Claude Opus 5',      4000000, 20000000,  5000000,  200000),
    ('claude-sonnet-5',   'Claude Sonnet 5',    2000000, 10000000,  2500000,  100000),
    ('claude-opus-4-8',   'Claude Opus 4.8',    5000000, 25000000,  6250000,  500000),
    ('claude-opus-4-7',   'Claude Opus 4.7',    5000000, 25000000,  6250000,  500000),
    ('claude-opus-4-6',   'Claude Opus 4.6',    5000000, 25000000,  6250000,  500000),
    ('claude-sonnet-4-6', 'Claude Sonnet 4.6',  3000000, 15000000,  3750000,  300000),
    ('claude-opus-4-5',   'Claude Opus 4.5',    5000000, 25000000,  6250000,  500000),
    ('claude-sonnet-4-5', 'Claude Sonnet 4.5',  3000000, 15000000,  3750000,  300000),
    ('claude-haiku-4-5',  'Claude Haiku 4.5',   1000000,  5000000,  1250000,  100000),
    ('claude-opus-4',     'Claude Opus 4',     15000000, 75000000, 18750000, 1500000),
    ('claude-sonnet-4',   'Claude Sonnet 4',    3000000, 15000000,  3750000,  300000),
    ('claude-3-7-sonnet', 'Claude 3.7 Sonnet',  3000000, 15000000,  3750000,  300000),
    ('claude-3-5-sonnet', 'Claude 3.5 Sonnet',  3000000, 15000000,  3750000,  300000),
    ('claude-3-5-haiku',  'Claude 3.5 Haiku',    800000,  4000000,  1000000,   80000)
ON CONFLICT (model_pattern) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. USAGE LOGS (Compact Paginated Request Telemetry)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    virtual_key_id UUID NOT NULL REFERENCES public.virtual_keys(id) ON DELETE CASCADE,
    key_name_snapshot TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cost_micros BIGINT NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    status_code SMALLINT NOT NULL DEFAULT 200,
    is_stream BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_created_desc
    ON public.usage_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_logs_vkey_created
    ON public.usage_logs (virtual_key_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) - STRICT LOCKDOWN
--    Public anon key has ZERO direct access; only Rust Service Role operates.
-- ----------------------------------------------------------------------------
ALTER TABLE public.master_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_logs ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.master_keys TO service_role;
GRANT ALL ON TABLE public.virtual_keys TO service_role;
GRANT ALL ON TABLE public.model_pricing TO service_role;
GRANT ALL ON TABLE public.usage_logs TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- ----------------------------------------------------------------------------
-- 6. ATOMIC RPC: AUTHORIZE PROXY KEY (Single-Roundtrip Lock & Fetch)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_authorize_proxy_key(
    p_key_hash TEXT,
    p_reserve_micros BIGINT
)
RETURNS TABLE (
    auth_status TEXT,
    virtual_key_id UUID,
    key_name TEXT,
    budget_micros BIGINT,
    spent_micros BIGINT,
    reserved_grant_micros BIGINT,
    remaining_micros BIGINT,
    allowed_models TEXT[],
    max_tokens_cap INTEGER,
    expires_at TIMESTAMPTZ,
    encrypted_master_key TEXT,
    master_nonce TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_master_id UUID;
    v_name TEXT;
    v_budget BIGINT;
    v_spent BIGINT;
    v_reserved BIGINT;
    v_allowed TEXT[];
    v_max_tok INTEGER;
    v_expires TIMESTAMPTZ;
    v_active BOOLEAN;
    v_master_active BOOLEAN;
    v_enc_key TEXT;
    v_nonce TEXT;
    v_avail BIGINT;
    v_grant BIGINT;
BEGIN
    -- Lock specific virtual_key row for atomic budget check
    SELECT
        vk.id, vk.master_key_id, vk.name, vk.budget_micros, vk.spent_micros,
        vk.reserved_micros, vk.allowed_models, vk.max_tokens_cap,
        vk.expires_at, vk.is_active,
        mk.is_active, mk.encrypted_key, mk.nonce
    INTO
        v_id, v_master_id, v_name, v_budget, v_spent,
        v_reserved, v_allowed, v_max_tok,
        v_expires, v_active,
        v_master_active, v_enc_key, v_nonce
    FROM public.virtual_keys vk
    INNER JOIN public.master_keys mk ON mk.id = vk.master_key_id
    WHERE vk.key_hash = p_key_hash
    FOR UPDATE OF vk;

    IF NOT FOUND THEN
        RETURN QUERY SELECT
            'invalid_key'::TEXT, NULL::UUID, NULL::TEXT, 0::BIGINT, 0::BIGINT,
            0::BIGINT, 0::BIGINT, NULL::TEXT[], NULL::INTEGER, NULL::TIMESTAMPTZ,
            NULL::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    IF NOT v_active OR NOT v_master_active THEN
        RETURN QUERY SELECT
            'key_revoked'::TEXT, v_id, v_name, v_budget, v_spent,
            0::BIGINT, 0::BIGINT, v_allowed, v_max_tok, v_expires,
            NULL::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    IF v_expires IS NOT NULL AND v_expires <= now() THEN
        RETURN QUERY SELECT
            'key_expired'::TEXT, v_id, v_name, v_budget, v_spent,
            0::BIGINT, 0::BIGINT, v_allowed, v_max_tok, v_expires,
            NULL::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    IF v_spent >= v_budget THEN
        RETURN QUERY SELECT
            'budget_exhausted'::TEXT, v_id, v_name, v_budget, v_spent,
            0::BIGINT, 0::BIGINT, v_allowed, v_max_tok, v_expires,
            NULL::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    v_avail := v_budget - v_spent - v_reserved;
    IF v_avail <= 0 THEN
        RETURN QUERY SELECT
            'budget_busy_or_exhausted'::TEXT, v_id, v_name, v_budget, v_spent,
            0::BIGINT, 0::BIGINT, v_allowed, v_max_tok, v_expires,
            NULL::TEXT, NULL::TEXT;
        RETURN;
    END IF;

    v_grant := LEAST(GREATEST(p_reserve_micros, 0), v_avail);

    IF v_grant > 0 THEN
        UPDATE public.virtual_keys
        SET reserved_micros = reserved_micros + v_grant
        WHERE id = v_id;
    END IF;

    RETURN QUERY SELECT
        'authorized'::TEXT,
        v_id,
        v_name,
        v_budget,
        v_spent,
        v_grant,
        (v_avail - v_grant)::BIGINT,
        v_allowed,
        v_max_tok,
        v_expires,
        v_enc_key,
        v_nonce;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. ATOMIC RPC: SETTLE USAGE & LOG IN ONE SINGLE TRANSACTION
--    Works for both Reserved Requests (p_reserved_micros > 0)
--    and Hybrid RAM Fast-Path Sync (p_reserved_micros = 0).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_settle_proxy_usage(
    p_virtual_key_id UUID,
    p_key_name TEXT,
    p_reserved_micros BIGINT,
    p_actual_cost_micros BIGINT,
    p_model TEXT,
    p_input_tokens INTEGER,
    p_output_tokens INTEGER,
    p_cache_write_tokens INTEGER,
    p_cache_read_tokens INTEGER,
    p_latency_ms INTEGER,
    p_status_code SMALLINT,
    p_is_stream BOOLEAN,
    p_record_log BOOLEAN DEFAULT true
)
RETURNS TABLE (
    new_spent_micros BIGINT,
    new_reserved_micros BIGINT,
    budget_micros BIGINT,
    is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_spent BIGINT;
    v_reserved BIGINT;
    v_budget BIGINT;
    v_active BOOLEAN;
BEGIN
    UPDATE public.virtual_keys vk
    SET
        reserved_micros = GREATEST(0, vk.reserved_micros - GREATEST(p_reserved_micros, 0)),
        spent_micros = vk.spent_micros + GREATEST(p_actual_cost_micros, 0),
        total_input_tokens = vk.total_input_tokens + GREATEST(p_input_tokens, 0),
        total_output_tokens = vk.total_output_tokens + GREATEST(p_output_tokens, 0),
        total_cache_write_tokens = vk.total_cache_write_tokens + GREATEST(p_cache_write_tokens, 0),
        total_cache_read_tokens = vk.total_cache_read_tokens + GREATEST(p_cache_read_tokens, 0),
        total_requests = CASE WHEN p_record_log THEN vk.total_requests + 1 ELSE vk.total_requests END,
        last_used_at = CASE WHEN p_record_log THEN now() ELSE vk.last_used_at END
    WHERE vk.id = p_virtual_key_id
    RETURNING vk.spent_micros, vk.reserved_micros, vk.budget_micros, vk.is_active
    INTO v_spent, v_reserved, v_budget, v_active;

    IF p_record_log AND v_budget IS NOT NULL THEN
        INSERT INTO public.usage_logs (
            virtual_key_id, key_name_snapshot, model,
            input_tokens, output_tokens, cache_write_tokens, cache_read_tokens,
            cost_micros, latency_ms, status_code, is_stream
        ) VALUES (
            p_virtual_key_id, p_key_name, p_model,
            GREATEST(p_input_tokens, 0), GREATEST(p_output_tokens, 0),
            GREATEST(p_cache_write_tokens, 0), GREATEST(p_cache_read_tokens, 0),
            GREATEST(p_actual_cost_micros, 0), GREATEST(p_latency_ms, 0),
            p_status_code, p_is_stream
        );
    END IF;

    RETURN QUERY SELECT
        COALESCE(v_spent, 0),
        COALESCE(v_reserved, 0),
        COALESCE(v_budget, 0),
        COALESCE(v_active, false);
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. ATOMIC RPC: DASHBOARD OVERVIEW AGGREGATION (Zero N+1, Single Query)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_dashboard_summary()
RETURNS TABLE (
    total_master_credit_micros BIGINT,
    active_master_keys BIGINT,
    total_allocated_budget_micros BIGINT,
    total_spent_micros BIGINT,
    active_virtual_keys BIGINT,
    exhausted_virtual_keys BIGINT,
    total_requests_all_time BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        COALESCE((SELECT SUM(mk.initial_credit_micros)::BIGINT FROM public.master_keys mk WHERE mk.is_active = true), 0) AS total_master_credit_micros,
        COALESCE((SELECT COUNT(*)::BIGINT FROM public.master_keys mk WHERE mk.is_active = true), 0) AS active_master_keys,
        COALESCE((SELECT SUM(vk.budget_micros)::BIGINT FROM public.virtual_keys vk WHERE vk.is_active = true), 0) AS total_allocated_budget_micros,
        COALESCE((SELECT SUM(vk.spent_micros)::BIGINT FROM public.virtual_keys vk), 0) AS total_spent_micros,
        COALESCE((SELECT COUNT(*)::BIGINT FROM public.virtual_keys vk WHERE vk.is_active = true AND vk.spent_micros < vk.budget_micros AND (vk.expires_at IS NULL OR vk.expires_at > now())), 0) AS active_virtual_keys,
        COALESCE((SELECT COUNT(*)::BIGINT FROM public.virtual_keys vk WHERE vk.spent_micros >= vk.budget_micros), 0) AS exhausted_virtual_keys,
        COALESCE((SELECT SUM(vk.total_requests)::BIGINT FROM public.virtual_keys vk), 0) AS total_requests_all_time;
$$;
