use crate::pricing::ModelRate;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::env;
use std::sync::OnceLock;
use std::time::Duration;

static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

/// Shared pre-warmed HTTP/2 client with TCP_NODELAY for ultra-low latency (<2ms warm hops).
pub fn shared_http_client() -> &'static Client {
    HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .tcp_nodelay(true)
            .http2_adaptive_window(true)
            .pool_max_idle_per_host(32)
            .pool_idle_timeout(Duration::from_secs(90))
            .connect_timeout(Duration::from_secs(5))
            .build()
            .expect("Failed to initialize shared HTTP client")
    })
}

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub supabase_url: String,
    pub supabase_service_key: String,
    pub encryption_secret: String,
    pub admin_password: String,
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let supabase_url = env::var("SUPABASE_URL")
            .or_else(|_| env::var("VITE_SUPABASE_URL"))
            .map_err(|_| "SUPABASE_URL belum diset di Environment Variables".to_string())?
            .trim_end_matches('/')
            .to_string();

        let supabase_service_key = env::var("SUPABASE_SERVICE_ROLE_KEY")
            .map_err(|_| "SUPABASE_SERVICE_ROLE_KEY belum diset di Environment Variables".to_string())?;

        let encryption_secret = env::var("ENCRYPTION_SECRET")
            .map_err(|_| "ENCRYPTION_SECRET belum diset di Environment Variables".to_string())?;

        let admin_password = env::var("ADMIN_PASSWORD")
            .map_err(|_| "ADMIN_PASSWORD belum diset di Environment Variables".to_string())?;

        Ok(Self {
            supabase_url,
            supabase_service_key,
            encryption_secret,
            admin_password,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MasterKeyRow {
    pub id: String,
    pub label: String,
    pub key_hint: String,
    pub initial_credit_micros: i64,
    pub is_active: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VirtualKeyRow {
    pub id: String,
    pub master_key_id: String,
    pub name: String,
    pub key_prefix: String,
    pub budget_micros: i64,
    pub spent_micros: i64,
    pub reserved_micros: i64,
    pub total_input_tokens: i64,
    pub total_output_tokens: i64,
    pub total_cache_write_tokens: i64,
    pub total_cache_read_tokens: i64,
    pub total_requests: i64,
    pub allowed_models: Option<Vec<String>>,
    pub max_tokens_cap: Option<i32>,
    pub expires_at: Option<String>,
    pub is_active: bool,
    pub last_used_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsageLogRow {
    pub id: String,
    pub virtual_key_id: String,
    pub key_name_snapshot: String,
    pub model: String,
    pub input_tokens: i32,
    pub output_tokens: i32,
    pub cache_write_tokens: i32,
    pub cache_read_tokens: i32,
    pub cost_micros: i64,
    pub latency_ms: i32,
    pub status_code: i16,
    pub is_stream: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DashboardSummary {
    pub total_master_credit_micros: i64,
    pub active_master_keys: i64,
    pub total_allocated_budget_micros: i64,
    pub total_spent_micros: i64,
    pub active_virtual_keys: i64,
    pub exhausted_virtual_keys: i64,
    pub total_requests_all_time: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AuthorizeRpcRow {
    pub auth_status: String,
    pub virtual_key_id: Option<String>,
    pub key_name: Option<String>,
    pub budget_micros: i64,
    pub spent_micros: i64,
    pub reserved_grant_micros: i64,
    pub remaining_micros: i64,
    pub allowed_models: Option<Vec<String>>,
    pub max_tokens_cap: Option<i32>,
    pub expires_at: Option<String>,
    pub encrypted_master_key: Option<String>,
    pub master_nonce: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SettleRpcRow {
    pub new_spent_micros: i64,
    pub new_reserved_micros: i64,
    pub budget_micros: i64,
    pub is_active: bool,
}

#[derive(Clone)]
pub struct SupabaseRepo {
    client: &'static Client,
    base_url: String,
    service_key: String,
}

impl SupabaseRepo {
    pub fn new(cfg: &AppConfig) -> Self {
        Self {
            client: shared_http_client(),
            base_url: cfg.supabase_url.clone(),
            service_key: cfg.supabase_service_key.clone(),
        }
    }

    #[inline]
    fn rest_url(&self, path_and_query: &str) -> String {
        format!("{}/rest/v1/{}", self.base_url, path_and_query)
    }

    fn auth_headers(&self, builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        builder
            .header("apikey", &self.service_key)
            .header("Authorization", format!("Bearer {}", self.service_key))
    }

    // ------------------------------------------------------------------------
    // PROXY ATOMIC RPCs
    // ------------------------------------------------------------------------

    pub async fn authorize_proxy_key(
        &self,
        key_hash: &str,
        reserve_micros: i64,
    ) -> Result<AuthorizeRpcRow, String> {
        let resp = self
            .auth_headers(self.client.post(self.rest_url("rpc/rpc_authorize_proxy_key")))
            .json(&json!({
                "p_key_hash": key_hash,
                "p_reserve_micros": reserve_micros,
            }))
            .send()
            .await
            .map_err(|e| format!("Supabase network error: {e}"))?;

        if !resp.status().is_success() {
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Supabase authorize RPC error: {err_txt}"));
        }

        let mut rows: Vec<AuthorizeRpcRow> = resp
            .json()
            .await
            .map_err(|e| format!("Invalid authorize RPC payload: {e}"))?;

        rows.pop()
            .ok_or_else(|| "Empty authorize RPC response".to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn settle_proxy_usage(
        &self,
        virtual_key_id: &str,
        key_name: &str,
        reserved_micros: i64,
        actual_cost_micros: i64,
        model: &str,
        input_tokens: u64,
        output_tokens: u64,
        cache_write_tokens: u64,
        cache_read_tokens: u64,
        latency_ms: u64,
        status_code: u16,
        is_stream: bool,
        record_log: bool,
    ) -> Result<SettleRpcRow, String> {
        let resp = self
            .auth_headers(self.client.post(self.rest_url("rpc/rpc_settle_proxy_usage")))
            .json(&json!({
                "p_virtual_key_id": virtual_key_id,
                "p_key_name": key_name,
                "p_reserved_micros": reserved_micros,
                "p_actual_cost_micros": actual_cost_micros,
                "p_model": model,
                "p_input_tokens": input_tokens.min(i32::MAX as u64) as i32,
                "p_output_tokens": output_tokens.min(i32::MAX as u64) as i32,
                "p_cache_write_tokens": cache_write_tokens.min(i32::MAX as u64) as i32,
                "p_cache_read_tokens": cache_read_tokens.min(i32::MAX as u64) as i32,
                "p_latency_ms": latency_ms.min(i32::MAX as u64) as i32,
                "p_status_code": status_code as i16,
                "p_is_stream": is_stream,
                "p_record_log": record_log,
            }))
            .send()
            .await
            .map_err(|e| format!("Supabase settle network error: {e}"))?;

        if !resp.status().is_success() {
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Supabase settle RPC error: {err_txt}"));
        }

        let mut rows: Vec<SettleRpcRow> = resp
            .json()
            .await
            .map_err(|e| format!("Invalid settle RPC payload: {e}"))?;

        rows.pop()
            .ok_or_else(|| "Empty settle RPC response".to_string())
    }

    // ------------------------------------------------------------------------
    // DASHBOARD SUMMARY & ADMIN CRUD (Specific Columns Only - Zero SELECT *)
    // ------------------------------------------------------------------------

    pub async fn get_dashboard_summary(&self) -> Result<DashboardSummary, String> {
        let resp = self
            .auth_headers(self.client.post(self.rest_url("rpc/rpc_dashboard_summary")))
            .json(&json!({}))
            .send()
            .await
            .map_err(|e| format!("Supabase summary error: {e}"))?;

        if !resp.status().is_success() {
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Summary RPC failed: {err_txt}"));
        }

        let mut rows: Vec<DashboardSummary> = resp
            .json()
            .await
            .map_err(|e| format!("Summary parse error: {e}"))?;

        Ok(rows.pop().unwrap_or_default())
    }

    pub async fn list_master_keys(&self) -> Result<Vec<MasterKeyRow>, String> {
        let url = self.rest_url(
            "master_keys?select=id,label,key_hint,initial_credit_micros,is_active,created_at&order=created_at.desc&limit=50",
        );
        let resp = self
            .auth_headers(self.client.get(url))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        resp.json().await.map_err(|e| e.to_string())
    }

    pub async fn insert_master_key(
        &self,
        label: &str,
        key_hint: &str,
        encrypted_key: &str,
        nonce: &str,
        initial_credit_micros: i64,
    ) -> Result<MasterKeyRow, String> {
        let url = self.rest_url(
            "master_keys?select=id,label,key_hint,initial_credit_micros,is_active,created_at",
        );
        let resp = self
            .auth_headers(self.client.post(url))
            .header("Prefer", "return=representation")
            .json(&json!({
                "label": label,
                "key_hint": key_hint,
                "encrypted_key": encrypted_key,
                "nonce": nonce,
                "initial_credit_micros": initial_credit_micros,
                "is_active": true
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        let mut rows: Vec<MasterKeyRow> = resp.json().await.map_err(|e| e.to_string())?;
        rows.pop().ok_or_else(|| "Insert master_key gagal".into())
    }

    pub async fn update_master_key(
        &self,
        id: &str,
        payload: Value,
    ) -> Result<MasterKeyRow, String> {
        let encoded_id = urlencoding::encode(id);
        let url = self.rest_url(&format!(
            "master_keys?id=eq.{encoded_id}&select=id,label,key_hint,initial_credit_micros,is_active,created_at"
        ));
        let resp = self
            .auth_headers(self.client.patch(url))
            .header("Prefer", "return=representation")
            .json(&payload)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        let mut rows: Vec<MasterKeyRow> = resp.json().await.map_err(|e| e.to_string())?;
        rows.pop()
            .ok_or_else(|| "Master key tidak ditemukan".into())
    }

    pub async fn delete_master_key(&self, id: &str) -> Result<(), String> {
        let encoded_id = urlencoding::encode(id);
        let url = self.rest_url(&format!("master_keys?id=eq.{encoded_id}"));
        let resp = self
            .auth_headers(self.client.delete(url))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal menghapus Master Key (pastikan tidak ada Virtual Key yang masih tertaut): {txt}"));
        }
        Ok(())
    }

    pub async fn list_virtual_keys(
        &self,
        limit: usize,
        offset: usize,
        search: Option<&str>,
    ) -> Result<Vec<VirtualKeyRow>, String> {
        let safe_limit = limit.clamp(1, 100);
        let mut query = format!(
            "virtual_keys?select=id,master_key_id,name,key_prefix,budget_micros,spent_micros,reserved_micros,total_input_tokens,total_output_tokens,total_cache_write_tokens,total_cache_read_tokens,total_requests,allowed_models,max_tokens_cap,expires_at,is_active,last_used_at,created_at&order=created_at.desc&limit={safe_limit}&offset={offset}"
        );
        if let Some(q) = search {
            let trimmed = q.trim();
            if !trimmed.is_empty() {
                let sanitized = trimmed.replace(['%', '*', '(', ')'], "");
                let ilike_pat = format!("*{sanitized}*");
                let encoded = urlencoding::encode(&ilike_pat);
                query.push_str(&format!("&name=ilike.{encoded}"));
            }
        }
        let resp = self
            .auth_headers(self.client.get(self.rest_url(&query)))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        resp.json().await.map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn insert_virtual_key(
        &self,
        master_key_id: &str,
        name: &str,
        key_prefix: &str,
        key_hash: &str,
        budget_micros: i64,
        allowed_models: Option<Vec<String>>,
        max_tokens_cap: Option<i32>,
        expires_at: Option<String>,
    ) -> Result<VirtualKeyRow, String> {
        let url = self.rest_url(
            "virtual_keys?select=id,master_key_id,name,key_prefix,budget_micros,spent_micros,reserved_micros,total_input_tokens,total_output_tokens,total_cache_write_tokens,total_cache_read_tokens,total_requests,allowed_models,max_tokens_cap,expires_at,is_active,last_used_at,created_at",
        );
        let resp = self
            .auth_headers(self.client.post(url))
            .header("Prefer", "return=representation")
            .json(&json!({
                "master_key_id": master_key_id,
                "name": name,
                "key_prefix": key_prefix,
                "key_hash": key_hash,
                "budget_micros": budget_micros,
                "allowed_models": allowed_models,
                "max_tokens_cap": max_tokens_cap,
                "expires_at": expires_at,
                "is_active": true
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        let mut rows: Vec<VirtualKeyRow> = resp.json().await.map_err(|e| e.to_string())?;
        rows.pop().ok_or_else(|| "Insert virtual_key gagal".into())
    }

    pub async fn update_virtual_key(
        &self,
        id: &str,
        payload: Value,
    ) -> Result<VirtualKeyRow, String> {
        let encoded_id = urlencoding::encode(id);
        let url = self.rest_url(&format!(
            "virtual_keys?id=eq.{encoded_id}&select=id,master_key_id,name,key_prefix,budget_micros,spent_micros,reserved_micros,total_input_tokens,total_output_tokens,total_cache_write_tokens,total_cache_read_tokens,total_requests,allowed_models,max_tokens_cap,expires_at,is_active,last_used_at,created_at"
        ));
        let resp = self
            .auth_headers(self.client.patch(url))
            .header("Prefer", "return=representation")
            .json(&payload)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        let mut rows: Vec<VirtualKeyRow> = resp.json().await.map_err(|e| e.to_string())?;
        rows.pop()
            .ok_or_else(|| "Virtual key tidak ditemukan".into())
    }

    pub async fn delete_virtual_key(&self, id: &str) -> Result<(), String> {
        let encoded_id = urlencoding::encode(id);
        let url = self.rest_url(&format!("virtual_keys?id=eq.{encoded_id}"));
        let resp = self
            .auth_headers(self.client.delete(url))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        Ok(())
    }

    pub async fn list_usage_logs(
        &self,
        virtual_key_id: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<UsageLogRow>, String> {
        let safe_limit = limit.clamp(1, 100);
        let mut query = format!(
            "usage_logs?select=id,virtual_key_id,key_name_snapshot,model,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,cost_micros,latency_ms,status_code,is_stream,created_at&order=created_at.desc&limit={safe_limit}&offset={offset}"
        );
        if let Some(vk_id) = virtual_key_id {
            if !vk_id.trim().is_empty() {
                let encoded = urlencoding::encode(vk_id.trim());
                query.push_str(&format!("&virtual_key_id=eq.{encoded}"));
            }
        }
        let resp = self
            .auth_headers(self.client.get(self.rest_url(&query)))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        resp.json().await.map_err(|e| e.to_string())
    }

    pub async fn list_model_pricing(&self) -> Result<Vec<ModelRate>, String> {
        let url = self.rest_url(
            "model_pricing?select=id,model_pattern,display_name,input_micros_per_mtok,output_micros_per_mtok,cache_write_micros_per_mtok,cache_read_micros_per_mtok,updated_at&order=input_micros_per_mtok.desc&limit=100",
        );
        let resp = self
            .auth_headers(self.client.get(url))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        resp.json().await.map_err(|e| e.to_string())
    }

    pub async fn upsert_model_pricing(&self, rate: &ModelRate) -> Result<ModelRate, String> {
        let url = self.rest_url(
            "model_pricing?on_conflict=model_pattern&select=id,model_pattern,display_name,input_micros_per_mtok,output_micros_per_mtok,cache_write_micros_per_mtok,cache_read_micros_per_mtok,updated_at",
        );
        let resp = self
            .auth_headers(self.client.post(url))
            .header("Prefer", "resolution=merge-duplicates,return=representation")
            .json(&json!({
                "model_pattern": rate.model_pattern.trim().to_ascii_lowercase(),
                "display_name": rate.display_name.trim(),
                "input_micros_per_mtok": rate.input_micros_per_mtok,
                "output_micros_per_mtok": rate.output_micros_per_mtok,
                "cache_write_micros_per_mtok": rate.cache_write_micros_per_mtok,
                "cache_read_micros_per_mtok": rate.cache_read_micros_per_mtok,
                "updated_at": chrono::Utc::now().to_rfc3339()
            }))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if !resp.status().is_success() {
            return Err(resp.text().await.unwrap_or_default());
        }
        let mut rows: Vec<ModelRate> = resp.json().await.map_err(|e| e.to_string())?;
        rows.pop().ok_or_else(|| "Upsert model_pricing gagal".into())
    }
}
