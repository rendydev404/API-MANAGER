use core_manager::{
    cache::global_cache,
    crypto::{
        constant_time_eq, create_admin_token, encrypt_master_key, generate_virtual_key,
        make_key_hint, verify_admin_token,
    },
    pricing::ModelRate,
    supabase::{AppConfig, SupabaseRepo},
};
use http::{Method, StatusCode};
use http_body_util::BodyExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use vercel_runtime::{run, service_fn, Error, Request, Response, ResponseBody};

const SESSION_TTL_SECS: u64 = 7 * 24 * 3600; // 7 days

#[tokio::main]
async fn main() -> Result<(), Error> {
    run(service_fn(handler)).await
}

fn json_resp(status: StatusCode, payload: Value) -> Result<Response<ResponseBody>, Error> {
    let bytes = serde_json::to_vec(&payload).unwrap_or_else(|_| b"{}".to_vec());
    Ok(Response::builder()
        .status(status)
        .header("Content-Type", "application/json")
        .header("Cache-Control", "no-store")
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        .header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        .body(ResponseBody::from(bytes))?)
}

fn err_resp(status: StatusCode, msg: &str) -> Result<Response<ResponseBody>, Error> {
    json_resp(status, json!({ "error": msg }))
}

fn parse_query_map(query: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(q) = query else {
        return map;
    };
    for pair in q.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        let dk = urlencoding::decode(k)
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| k.to_string());
        let dv = urlencoding::decode(v)
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| v.to_string());
        map.insert(dk, dv);
    }
    map
}

fn extract_bearer(headers: &http::HeaderMap) -> Option<String> {
    let auth = headers.get("authorization")?.to_str().ok()?.trim();
    auth.strip_prefix("Bearer ")
        .or_else(|| auth.strip_prefix("bearer "))
        .map(|t| t.trim().to_string())
}

fn resolve_route(uri: &http::Uri, query: &HashMap<String, String>) -> String {
    if let Some(r) = query.get("route") {
        let trimmed = r.trim_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let path = uri.path().trim_end_matches('/');
    path.strip_prefix("/api/admin/")
        .or_else(|| path.strip_prefix("/api/admin"))
        .unwrap_or("")
        .trim_matches('/')
        .to_string()
}

async fn handler(req: Request) -> Result<Response<ResponseBody>, Error> {
    if req.method() == Method::OPTIONS {
        return Ok(Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            .header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
            .body(ResponseBody::from(()))?);
    }

    let cfg = match AppConfig::from_env() {
        Ok(c) => c,
        Err(msg) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &msg),
    };

    let query = parse_query_map(req.uri().query());
    let route = resolve_route(req.uri(), &query);
    let method = req.method().clone();
    let headers = req.headers().clone();
    let body_bytes = req
        .into_body()
        .collect()
        .await
        .map_err(|e| Box::new(e) as Error)?
        .to_bytes();

    // Public Route: Admin Login
    if route == "login" && method == Method::POST {
        #[derive(Deserialize)]
        struct LoginReq {
            password: String,
        }
        let Ok(login) = serde_json::from_slice::<LoginReq>(&body_bytes) else {
            return err_resp(StatusCode::BAD_REQUEST, "Payload login tidak valid");
        };
        if !constant_time_eq(login.password.trim(), &cfg.admin_password) {
            return err_resp(StatusCode::UNAUTHORIZED, "Password admin tidak sesuai");
        }
        let hmac_secret = format!("session:{}", cfg.encryption_secret);
        let token = match create_admin_token(&hmac_secret, SESSION_TTL_SECS) {
            Ok(t) => t,
            Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e),
        };
        return json_resp(
            StatusCode::OK,
            json!({
                "token": token,
                "expires_in_secs": SESSION_TTL_SECS
            }),
        );
    }

    // Verify Admin Session Token on all protected routes (<1 microsecond HMAC check)
    let hmac_secret = format!("session:{}", cfg.encryption_secret);
    let is_authed = extract_bearer(&headers)
        .map(|tok| verify_admin_token(&tok, &hmac_secret))
        .unwrap_or(false);

    if !is_authed {
        return err_resp(
            StatusCode::UNAUTHORIZED,
            "Sesi berakhir atau belum login. Silakan masuk kembali.",
        );
    }

    let repo = SupabaseRepo::new(&cfg);

    match (method, route.as_str()) {
        (Method::GET, "session") => json_resp(StatusCode::OK, json!({ "authenticated": true })),

        // Parallel single-trip bootstrap for instant Dashboard load (Zero waterfall!)
        (Method::GET, "bootstrap") => {
            match tokio::try_join!(
                repo.get_dashboard_summary(),
                repo.list_master_keys(),
                repo.list_virtual_keys(50, 0, None),
                repo.list_model_pricing()
            ) {
                Ok((summary, master_keys, virtual_keys, pricing)) => json_resp(
                    StatusCode::OK,
                    json!({
                        "summary": summary,
                        "master_keys": master_keys,
                        "virtual_keys": virtual_keys,
                        "model_pricing": pricing
                    }),
                ),
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Master Keys CRUD
        (Method::GET, "master-keys") => match repo.list_master_keys().await {
            Ok(rows) => json_resp(StatusCode::OK, json!({ "master_keys": rows })),
            Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
        },

        (Method::POST, "master-keys") => {
            #[derive(Deserialize)]
            struct CreateMasterReq {
                label: String,
                raw_api_key: String,
                #[serde(default = "default_hundred_dollars")]
                initial_credit_micros: i64,
            }
            fn default_hundred_dollars() -> i64 {
                100_000_000
            }

            let req_data: CreateMasterReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };
            let trimmed_key = req_data.raw_api_key.trim();
            if trimmed_key.len() < 16 {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "API Key Claude tidak valid (terlalu pendek).",
                );
            }
            let label = if req_data.label.trim().is_empty() {
                "Claude Master Key".to_string()
            } else {
                req_data.label.trim().to_string()
            };

            let (encrypted, nonce) = match encrypt_master_key(trimmed_key, &cfg.encryption_secret) {
                Ok(pair) => pair,
                Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e),
            };
            let hint = make_key_hint(trimmed_key);

            match repo
                .insert_master_key(
                    &label,
                    &hint,
                    &encrypted,
                    &nonce,
                    req_data.initial_credit_micros.max(0),
                )
                .await
            {
                Ok(created) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::CREATED, json!({ "master_key": created }))
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        (Method::PATCH, "master-keys") => {
            #[derive(Deserialize)]
            struct UpdateMasterReq {
                id: String,
                label: Option<String>,
                is_active: Option<bool>,
                initial_credit_micros: Option<i64>,
            }
            let req_data: UpdateMasterReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };

            let mut patch = serde_json::Map::new();
            if let Some(l) = req_data.label {
                patch.insert("label".into(), json!(l.trim()));
            }
            if let Some(a) = req_data.is_active {
                patch.insert("is_active".into(), json!(a));
            }
            if let Some(c) = req_data.initial_credit_micros {
                patch.insert("initial_credit_micros".into(), json!(c.max(0)));
            }

            match repo.update_master_key(&req_data.id, Value::Object(patch)).await {
                Ok(updated) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::OK, json!({ "master_key": updated }))
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        (Method::DELETE, "master-keys") => {
            #[derive(Deserialize)]
            struct DeleteReq {
                id: String,
                confirmed: bool,
            }
            let req_data: DeleteReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };
            if !req_data.confirmed {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "Konfirmasi penghapusan data wajib disetujui terlebih dahulu.",
                );
            }
            match repo.delete_master_key(&req_data.id).await {
                Ok(()) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::OK, json!({ "deleted": true }))
                }
                Err(e) => err_resp(StatusCode::BAD_REQUEST, &e),
            }
        }

        // Virtual Keys List (Paginated & Indexed)
        (Method::GET, "virtual-keys") => {
            let limit = query
                .get("limit")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(50);
            let offset = query
                .get("offset")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(0);
            let search = query.get("search").map(|s| s.as_str());

            match repo.list_virtual_keys(limit, offset, search).await {
                Ok(rows) => json_resp(StatusCode::OK, json!({ "virtual_keys": rows })),
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Create Virtual Key (Supports BOTH selecting existing Master Key OR 1-step pasting raw Claude API key!)
        (Method::POST, "virtual-keys") => {
            #[derive(Deserialize)]
            struct CreateVirtualReq {
                name: String,
                budget_micros: i64,
                master_key_id: Option<String>,
                raw_master_key: Option<String>,
                master_key_label: Option<String>,
                master_initial_credit_micros: Option<i64>,
                allowed_models: Option<Vec<String>>,
                max_tokens_cap: Option<i32>,
                expires_at: Option<String>,
            }

            let req_data: CreateVirtualReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };

            if req_data.name.trim().is_empty() {
                return err_resp(StatusCode::BAD_REQUEST, "Nama Virtual API Key wajib diisi.");
            }
            if req_data.budget_micros <= 0 {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "Limit spend dolar harus lebih besar dari $0.00.",
                );
            }

            let mut newly_saved_master = None;
            let resolved_master_id = if let Some(raw_mk) = req_data
                .raw_master_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if raw_mk.len() < 16 {
                    return err_resp(
                        StatusCode::BAD_REQUEST,
                        "API Key Claude utama tidak valid (terlalu pendek).",
                    );
                }
                let (enc, nonce) = match encrypt_master_key(raw_mk, &cfg.encryption_secret) {
                    Ok(p) => p,
                    Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e),
                };
                let hint = make_key_hint(raw_mk);
                let mk_label = req_data
                    .master_key_label
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Claude Master Pool ($100)");
                let init_credit = req_data.master_initial_credit_micros.unwrap_or(100_000_000);

                match repo
                    .insert_master_key(mk_label, &hint, &enc, &nonce, init_credit)
                    .await
                {
                    Ok(mk) => {
                        let id = mk.id.clone();
                        newly_saved_master = Some(mk);
                        id
                    }
                    Err(e) => return err_resp(StatusCode::BAD_GATEWAY, &e),
                }
            } else if let Some(mk_id) = req_data
                .master_key_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                mk_id.to_string()
            } else {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "Pilih Master Key atau tempel API Key Claude utama terlebih dahulu.",
                );
            };

            let (plain_virtual_key, key_prefix, key_hash) = generate_virtual_key();
            let clean_models = req_data
                .allowed_models
                .map(|list| {
                    list.into_iter()
                        .map(|m| m.trim().to_string())
                        .filter(|m| !m.is_empty())
                        .collect::<Vec<_>>()
                })
                .filter(|list| !list.is_empty());

            match repo
                .insert_virtual_key(
                    &resolved_master_id,
                    req_data.name.trim(),
                    &key_prefix,
                    &key_hash,
                    req_data.budget_micros,
                    clean_models,
                    req_data.max_tokens_cap,
                    req_data.expires_at.filter(|s| !s.trim().is_empty()),
                )
                .await
            {
                Ok(vk) => {
                    global_cache().invalidate_all();
                    json_resp(
                        StatusCode::CREATED,
                        json!({
                            "virtual_key": vk,
                            "plain_api_key": plain_virtual_key,
                            "created_master_key": newly_saved_master
                        }),
                    )
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Update Virtual Key
        (Method::PATCH, "virtual-keys") => {
            #[derive(Deserialize)]
            struct UpdateVirtualReq {
                id: String,
                name: Option<String>,
                budget_micros: Option<i64>,
                is_active: Option<bool>,
                expires_at: Option<Value>,
                allowed_models: Option<Value>,
                max_tokens_cap: Option<Value>,
                reset_spent: Option<bool>,
            }
            let req_data: UpdateVirtualReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };

            let mut patch = serde_json::Map::new();
            if let Some(n) = req_data.name {
                patch.insert("name".into(), json!(n.trim()));
            }
            if let Some(b) = req_data.budget_micros {
                if b <= 0 {
                    return err_resp(StatusCode::BAD_REQUEST, "Limit budget harus > $0.00");
                }
                patch.insert("budget_micros".into(), json!(b));
            }
            if let Some(a) = req_data.is_active {
                patch.insert("is_active".into(), json!(a));
            }
            if let Some(exp) = req_data.expires_at {
                patch.insert("expires_at".into(), exp);
            }
            if let Some(am) = req_data.allowed_models {
                patch.insert("allowed_models".into(), am);
            }
            if let Some(mt) = req_data.max_tokens_cap {
                patch.insert("max_tokens_cap".into(), mt);
            }
            if req_data.reset_spent == Some(true) {
                patch.insert("spent_micros".into(), json!(0));
                patch.insert("reserved_micros".into(), json!(0));
            }

            match repo.update_virtual_key(&req_data.id, Value::Object(patch)).await {
                Ok(updated) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::OK, json!({ "virtual_key": updated }))
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Delete Virtual Key
        (Method::DELETE, "virtual-keys") => {
            #[derive(Deserialize)]
            struct DeleteReq {
                id: String,
                confirmed: bool,
            }
            let req_data: DeleteReq = match serde_json::from_slice(&body_bytes) {
                Ok(d) => d,
                Err(e) => {
                    return err_resp(StatusCode::BAD_REQUEST, &format!("Input tidak valid: {e}"))
                }
            };
            if !req_data.confirmed {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "Konfirmasi penghapusan data wajib disetujui terlebih dahulu.",
                );
            }

            match repo.delete_virtual_key(&req_data.id).await {
                Ok(()) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::OK, json!({ "deleted": true }))
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Paginated Usage Logs
        (Method::GET, "usage-logs") => {
            let vk_id = query.get("virtual_key_id").map(|s| s.as_str());
            let limit = query
                .get("limit")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(30);
            let offset = query
                .get("offset")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(0);

            match repo.list_usage_logs(vk_id, limit, offset).await {
                Ok(logs) => json_resp(StatusCode::OK, json!({ "usage_logs": logs })),
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        // Model Pricing List & Upsert
        (Method::GET, "model-pricing") => match repo.list_model_pricing().await {
            Ok(rates) => json_resp(StatusCode::OK, json!({ "model_pricing": rates })),
            Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
        },

        (Method::POST, "model-pricing") => {
            let rate: ModelRate = match serde_json::from_slice(&body_bytes) {
                Ok(r) => r,
                Err(e) => {
                    return err_resp(
                        StatusCode::BAD_REQUEST,
                        &format!("Data tarif tidak valid: {e}"),
                    )
                }
            };
            if rate.model_pattern.trim().is_empty() || rate.display_name.trim().is_empty() {
                return err_resp(
                    StatusCode::BAD_REQUEST,
                    "Pattern dan nama model wajib diisi.",
                );
            }
            match repo.upsert_model_pricing(&rate).await {
                Ok(saved) => {
                    global_cache().invalidate_all();
                    json_resp(StatusCode::OK, json!({ "model_rate": saved }))
                }
                Err(e) => err_resp(StatusCode::BAD_GATEWAY, &e),
            }
        }

        _ => err_resp(
            StatusCode::NOT_FOUND,
            &format!("Endpoint admin '{route}' tidak ditemukan"),
        ),
    }
}
