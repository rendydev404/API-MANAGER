use crate::crypto::decrypt_master_key;
use crate::pricing::{builtin_model_rates, resolve_model_rate, ModelRate};
use crate::supabase::{AppConfig, SupabaseRepo};
use chrono::DateTime;
use dashmap::DashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

/// Below $0.25 remaining budget, always force a strict PostgreSQL atomic lock
/// so multi-instance concurrency can never overshoot even 1 cent.
const CRITICAL_ZONE_MICROS: i64 = 250_000;
const KEY_CACHE_TTL_MS: i64 = 10_000;
const PRICING_CACHE_TTL_SECS: u64 = 60;

#[derive(Debug)]
pub struct CachedKeyEntry {
    pub virtual_key_id: String,
    pub key_name: String,
    pub decrypted_master_key: Arc<str>,
    pub budget_micros: AtomicI64,
    pub committed_plus_inflight_micros: AtomicI64,
    pub allowed_models: Option<Vec<String>>,
    pub max_tokens_cap: Option<i32>,
    pub expires_at_unix: Option<i64>,
    pub is_active: AtomicBool,
    pub synced_at_epoch_ms: AtomicI64,
}

#[derive(Debug, Clone)]
pub struct ProxyGrant {
    pub virtual_key_id: String,
    pub key_name: String,
    pub decrypted_master_key: Arc<str>,
    /// Amount reserved in PostgreSQL (`> 0` in Critical Zone / Cold Start, `0` on RAM Fast-Path).
    pub db_reserved_micros: i64,
    /// Amount reserved in RAM `committed_plus_inflight_micros`.
    pub ram_reserved_micros: i64,
    /// Strict maximum cost allowed for this request before mid-stream cutoff triggers.
    pub max_request_spend_micros: i64,
    pub allowed_models: Option<Vec<String>>,
    pub max_tokens_cap: Option<i32>,
}

#[derive(Debug, Clone)]
pub enum AuthDenial {
    InvalidKey,
    Revoked,
    Expired,
    BudgetExhausted { budget_micros: i64, spent_micros: i64 },
    ModelNotAllowed { model: String },
    InternalError(String),
}

pub struct HotProxyCache {
    keys: DashMap<String, Arc<CachedKeyEntry>>,
    pricing: RwLock<Option<(Instant, Vec<ModelRate>)>>,
}

static GLOBAL_CACHE: OnceLock<HotProxyCache> = OnceLock::new();

pub fn global_cache() -> &'static HotProxyCache {
    GLOBAL_CACHE.get_or_init(|| HotProxyCache {
        keys: DashMap::new(),
        pricing: RwLock::new(None),
    })
}

#[inline]
fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[inline]
fn parse_expires_unix(iso: &Option<String>) -> Option<i64> {
    iso.as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt.timestamp())
}

impl HotProxyCache {
    /// Invalidates all cached keys and pricing (called when Admin updates keys/rates).
    pub fn invalidate_all(&self) {
        self.keys.clear();
        if let Ok(mut guard) = self.pricing.write() {
            *guard = None;
        }
    }

    /// Resolves model pricing in ~100ns from RAM, refreshing from Supabase every 60s.
    pub async fn get_model_rate(&self, repo: &SupabaseRepo, model: &str) -> ModelRate {
        if let Ok(guard) = self.pricing.read() {
            if let Some((fetched_at, ref rates)) = *guard {
                if fetched_at.elapsed().as_secs() < PRICING_CACHE_TTL_SECS {
                    return resolve_model_rate(model, rates);
                }
            }
        }

        let rates = match repo.list_model_pricing().await {
            Ok(list) if !list.is_empty() => list,
            _ => builtin_model_rates(),
        };

        let resolved = resolve_model_rate(model, &rates);
        if let Ok(mut guard) = self.pricing.write() {
            *guard = Some((Instant::now(), rates));
        }
        resolved
    }

    /// Hybrid Adaptive Budget Gate:
    /// - Warm Safe Zone (remaining > $0.25 & fresh TTL): <0.05ms lock-free RAM authorization (0 DB wait!)
    /// - Cold Cache or Critical Zone (remaining <= $0.25): Atomic PostgreSQL row-locked RPC
    pub async fn authorize_request(
        &self,
        cfg: &AppConfig,
        repo: &SupabaseRepo,
        key_hash: &str,
        requested_model: &str,
        est_reserve_micros: i64,
    ) -> Result<ProxyGrant, AuthDenial> {
        let now_ms = now_epoch_ms();
        let now_secs = now_ms / 1000;

        // 1. Try Sub-Millisecond RAM Fast-Path
        if let Some(entry_ref) = self.keys.get(key_hash) {
            let entry = Arc::clone(entry_ref.value());
            drop(entry_ref);

            let synced_age = now_ms.saturating_sub(entry.synced_at_epoch_ms.load(Ordering::Acquire));
            if synced_age < KEY_CACHE_TTL_MS && entry.is_active.load(Ordering::Acquire) {
                if let Some(exp) = entry.expires_at_unix {
                    if now_secs >= exp {
                        return Err(AuthDenial::Expired);
                    }
                }
                if !is_model_permitted(&entry.allowed_models, requested_model) {
                    return Err(AuthDenial::ModelNotAllowed {
                        model: requested_model.to_string(),
                    });
                }

                let budget = entry.budget_micros.load(Ordering::Acquire);
                let prev_used = entry
                    .committed_plus_inflight_micros
                    .fetch_add(est_reserve_micros, Ordering::AcqRel);
                let projected = prev_used.saturating_add(est_reserve_micros);
                let remaining_after = budget.saturating_sub(projected);

                if remaining_after >= CRITICAL_ZONE_MICROS {
                    // Safe Zone Fast-Path Hit! Zero DB latency before calling Anthropic!
                    return Ok(ProxyGrant {
                        virtual_key_id: entry.virtual_key_id.clone(),
                        key_name: entry.key_name.clone(),
                        decrypted_master_key: Arc::clone(&entry.decrypted_master_key),
                        db_reserved_micros: 0,
                        ram_reserved_micros: est_reserve_micros,
                        max_request_spend_micros: budget.saturating_sub(prev_used),
                        allowed_models: entry.allowed_models.clone(),
                        max_tokens_cap: entry.max_tokens_cap,
                    });
                } else {
                    // Rollback RAM hold and fall through to Strict Atomic PostgreSQL Lock!
                    entry
                        .committed_plus_inflight_micros
                        .fetch_sub(est_reserve_micros, Ordering::AcqRel);
                }
            }
        }

        // 2. Strict Atomic PostgreSQL RPC Path (Cold Start, TTL Refresh, or Critical Zone <= $0.25)
        let rpc = repo
            .authorize_proxy_key(key_hash, est_reserve_micros)
            .await
            .map_err(AuthDenial::InternalError)?;

        match rpc.auth_status.as_str() {
            "authorized" => {}
            "invalid_key" => return Err(AuthDenial::InvalidKey),
            "key_revoked" => {
                self.keys.remove(key_hash);
                return Err(AuthDenial::Revoked);
            }
            "key_expired" => {
                self.keys.remove(key_hash);
                return Err(AuthDenial::Expired);
            }
            "budget_exhausted" | "budget_busy_or_exhausted" => {
                self.keys.remove(key_hash);
                return Err(AuthDenial::BudgetExhausted {
                    budget_micros: rpc.budget_micros,
                    spent_micros: rpc.spent_micros,
                });
            }
            other => {
                return Err(AuthDenial::InternalError(format!(
                    "Unexpected auth_status: {other}"
                )));
            }
        }

        let vk_id = rpc
            .virtual_key_id
            .ok_or_else(|| AuthDenial::InternalError("Missing virtual_key_id".into()))?;
        let key_name = rpc.key_name.unwrap_or_else(|| "API Key".into());

        // Check model whitelist before proceeding (if denied, release DB reservation)
        if !is_model_permitted(&rpc.allowed_models, requested_model) {
            if rpc.reserved_grant_micros > 0 {
                let _ = repo
                    .settle_proxy_usage(
                        &vk_id,
                        &key_name,
                        rpc.reserved_grant_micros,
                        0,
                        requested_model,
                        0,
                        0,
                        0,
                        0,
                        0,
                        403,
                        false,
                        false,
                    )
                    .await;
            }
            return Err(AuthDenial::ModelNotAllowed {
                model: requested_model.to_string(),
            });
        }

        let enc_master = rpc
            .encrypted_master_key
            .ok_or_else(|| AuthDenial::InternalError("Missing encrypted_master_key".into()))?;
        let nonce = rpc
            .master_nonce
            .ok_or_else(|| AuthDenial::InternalError("Missing master_nonce".into()))?;

        let raw_master = decrypt_master_key(&enc_master, &nonce, &cfg.encryption_secret)
            .map_err(AuthDenial::InternalError)?;
        let master_arc: Arc<str> = Arc::from(raw_master);

        let committed_plus_grant = rpc.spent_micros.saturating_add(rpc.reserved_grant_micros);

        // Refresh RAM cache entry for subsequent sub-millisecond hits
        let cached = Arc::new(CachedKeyEntry {
            virtual_key_id: vk_id.clone(),
            key_name: key_name.clone(),
            decrypted_master_key: Arc::clone(&master_arc),
            budget_micros: AtomicI64::new(rpc.budget_micros),
            committed_plus_inflight_micros: AtomicI64::new(committed_plus_grant),
            allowed_models: rpc.allowed_models.clone(),
            max_tokens_cap: rpc.max_tokens_cap,
            expires_at_unix: parse_expires_unix(&rpc.expires_at),
            is_active: AtomicBool::new(true),
            synced_at_epoch_ms: AtomicI64::new(now_ms),
        });
        self.keys.insert(key_hash.to_string(), cached);

        let max_spend = rpc
            .reserved_grant_micros
            .saturating_add(rpc.remaining_micros)
            .max(1);

        Ok(ProxyGrant {
            virtual_key_id: vk_id,
            key_name,
            decrypted_master_key: master_arc,
            db_reserved_micros: rpc.reserved_grant_micros,
            ram_reserved_micros: rpc.reserved_grant_micros,
            max_request_spend_micros: max_spend,
            allowed_models: rpc.allowed_models,
            max_tokens_cap: rpc.max_tokens_cap,
        })
    }

    /// Reconciles RAM cache after settling usage in PostgreSQL.
    pub fn reconcile_after_settle(
        &self,
        key_hash: &str,
        ram_reserved_micros: i64,
        actual_cost_micros: i64,
        db_spent_micros: Option<i64>,
        db_reserved_micros: Option<i64>,
        db_budget_micros: Option<i64>,
        db_is_active: Option<bool>,
    ) {
        if let Some(entry_ref) = self.keys.get(key_hash) {
            let entry = entry_ref.value();
            if let (Some(spent), Some(res), Some(budget), Some(active)) = (
                db_spent_micros,
                db_reserved_micros,
                db_budget_micros,
                db_is_active,
            ) {
                entry.budget_micros.store(budget, Ordering::Release);
                entry
                    .committed_plus_inflight_micros
                    .store(spent.saturating_add(res), Ordering::Release);
                entry.is_active.store(active && spent < budget, Ordering::Release);
                entry
                    .synced_at_epoch_ms
                    .store(now_epoch_ms(), Ordering::Release);
            } else {
                let delta = actual_cost_micros.saturating_sub(ram_reserved_micros);
                if delta >= 0 {
                    entry
                        .committed_plus_inflight_micros
                        .fetch_add(delta, Ordering::AcqRel);
                } else {
                    entry
                        .committed_plus_inflight_micros
                        .fetch_sub(-delta, Ordering::AcqRel);
                }
            }
        }
    }
}

fn is_model_permitted(allowed: &Option<Vec<String>>, requested_model: &str) -> bool {
    if requested_model.trim().is_empty() {
        return true;
    }
    let Some(list) = allowed else {
        return true;
    };
    if list.is_empty() {
        return true;
    }
    let req_lower = requested_model.trim().to_ascii_lowercase();
    list.iter()
        .any(|pat| req_lower.contains(&pat.trim().to_ascii_lowercase()))
}
