use bytes::Bytes;
use core_manager::{
    anthropic::{
        anthropic_error_json, extract_incoming_api_key, extract_non_stream_usage,
        MinimalClaudeRequest, SseUsageInspector, ANTHROPIC_COUNT_TOKENS_URL,
        ANTHROPIC_MESSAGES_URL, ANTHROPIC_MODELS_URL,
    },
    cache::{global_cache, AuthDenial},
    crypto::hash_virtual_key,
    pricing::{calculate_cost_micros, estimate_reservation_micros, MICROS_PER_DOLLAR},
    supabase::{shared_http_client, AppConfig, SupabaseRepo},
};
use futures_util::StreamExt;
use http::StatusCode;
use http_body_util::{BodyExt, StreamBody};
use hyper::body::Frame;
use serde_json::Value;
use std::time::Instant;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use vercel_runtime::{run, service_fn, AppState, Error, Request, Response, ResponseBody};

#[tokio::main]
async fn main() -> Result<(), Error> {
    run(service_fn(handler)).await
}

fn json_response(status: StatusCode, body: &Value) -> Result<Response<ResponseBody>, Error> {
    let payload = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    Ok(Response::builder()
        .status(status)
        .header("Content-Type", "application/json")
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, x-api-key, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access",
        )
        .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        .body(ResponseBody::from(payload))?)
}

fn format_usd(micros: i64) -> String {
    let sign = if micros < 0 { "-" } else { "" };
    let abs = micros.unsigned_abs();
    let dollars = abs / (MICROS_PER_DOLLAR as u64);
    let rem = (abs % (MICROS_PER_DOLLAR as u64)) / 10_000;
    format!("{sign}${dollars}.{rem:02}")
}

async fn handler(req: Request, state: AppState) -> Result<Response<ResponseBody>, Error> {
    if req.method() == http::Method::OPTIONS {
        return Ok(Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Allow-Origin", "*")
            .header(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization, x-api-key, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access",
            )
            .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            .header("Access-Control-Max-Age", "86400")
            .body(ResponseBody::from(()))?);
    }

    let path = req.uri().path().to_string();
    let query_str = req.uri().query().unwrap_or("").to_string();
    let is_models_list = req.method() == http::Method::GET
        && (path.ends_with("/models") || query_str.contains("endpoint=models"));

    if req.method() != http::Method::POST && !is_models_list {
        return json_response(
            StatusCode::METHOD_NOT_ALLOWED,
            &anthropic_error_json(
                "invalid_request_error",
                "Supported endpoints: POST /v1/messages, POST /v1/messages/count_tokens, GET /v1/models.",
            ),
        );
    }

    let started_at = Instant::now();
    let cfg = match AppConfig::from_env() {
        Ok(c) => c,
        Err(msg) => {
            return json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &anthropic_error_json("api_error", &msg),
            );
        }
    };

    let is_count_tokens =
        path.ends_with("/count_tokens") || query_str.contains("endpoint=count_tokens");

    // 1. Extract `sk-proxy-...` from x-api-key or Authorization: Bearer
    let Some(raw_proxy_key) = extract_incoming_api_key(req.headers()) else {
        return json_response(
            StatusCode::UNAUTHORIZED,
            &anthropic_error_json(
                "authentication_error",
                "Missing API key. Pass your sk-proxy-... key in x-api-key or Authorization: Bearer.",
            ),
        );
    };

    let anthropic_version = req
        .headers()
        .get("anthropic-version")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("2023-06-01")
        .to_string();
    let anthropic_beta = req
        .headers()
        .get("anthropic-beta")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    // Fast path for GET /v1/models (0 dollar cost, validates active key)
    if is_models_list {
        let key_hash = hash_virtual_key(&raw_proxy_key);
        let repo = SupabaseRepo::new(&cfg);
        let grant = match global_cache()
            .authorize_request(&cfg, &repo, &key_hash, "", 0)
            .await
        {
            Ok(g) => g,
            Err(AuthDenial::InvalidKey) => {
                return json_response(
                    StatusCode::UNAUTHORIZED,
                    &anthropic_error_json("authentication_error", "Invalid proxy API key."),
                );
            }
            Err(AuthDenial::Revoked) => {
                return json_response(
                    StatusCode::FORBIDDEN,
                    &anthropic_error_json("permission_error", "This proxy API key is disabled."),
                );
            }
            Err(AuthDenial::Expired) => {
                return json_response(
                    StatusCode::FORBIDDEN,
                    &anthropic_error_json("permission_error", "This proxy API key has expired."),
                );
            }
            Err(AuthDenial::BudgetExhausted { budget_micros, spent_micros }) => {
                let msg = format!(
                    "Credit spend limit reached ({} spent of {} limit).",
                    format_usd(spent_micros),
                    format_usd(budget_micros)
                );
                return json_response(
                    StatusCode::TOO_MANY_REQUESTS,
                    &anthropic_error_json("rate_limit_error", &msg),
                );
            }
            Err(AuthDenial::ModelNotAllowed { .. }) => unreachable!(),
            Err(AuthDenial::InternalError(e)) => {
                return json_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    &anthropic_error_json("api_error", &e),
                );
            }
        };

        let models_resp = shared_http_client()
            .get(ANTHROPIC_MODELS_URL)
            .header("x-api-key", grant.decrypted_master_key.as_ref())
            .header("anthropic-version", &anthropic_version)
            .send()
            .await
            .map_err(|e| Box::new(e) as Error)?;
        let status = models_resp.status().as_u16();
        let bytes = models_resp.bytes().await.unwrap_or_default();
        return Ok(Response::builder()
            .status(StatusCode::from_u16(status).unwrap_or(StatusCode::OK))
            .header("Content-Type", "application/json")
            .header("Access-Control-Allow-Origin", "*")
            .body(ResponseBody::from(bytes))?);
    }

    // 2. Zero-copy collect Hyper Incoming body bytes & inspect lightweight header fields only
    let collected = req
        .into_body()
        .collect()
        .await
        .map_err(|e| Box::new(e) as Error)?;
    let raw_bytes: Bytes = collected.to_bytes();

    if raw_bytes.is_empty() {
        return json_response(
            StatusCode::BAD_REQUEST,
            &anthropic_error_json("invalid_request_error", "Request body cannot be empty."),
        );
    }

    let min_req: MinimalClaudeRequest = match serde_json::from_slice(&raw_bytes) {
        Ok(parsed) => parsed,
        Err(e) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                &anthropic_error_json(
                    "invalid_request_error",
                    &format!("Invalid JSON payload: {e}"),
                ),
            );
        }
    };

    let key_hash = hash_virtual_key(&raw_proxy_key);
    let repo = SupabaseRepo::new(&cfg);
    let cache = global_cache();

    // 3. Resolve pricing (~100ns in RAM) & authorize via Hybrid Sub-ms Fast-Path / Strict DB Lock
    let model_rate = cache.get_model_rate(&repo, &min_req.model).await;
    let est_reserve = if is_count_tokens {
        0
    } else {
        estimate_reservation_micros(raw_bytes.len(), min_req.max_tokens, &model_rate)
    };

    let grant = match cache
        .authorize_request(&cfg, &repo, &key_hash, &min_req.model, est_reserve)
        .await
    {
        Ok(g) => g,
        Err(AuthDenial::InvalidKey) => {
            return json_response(
                StatusCode::UNAUTHORIZED,
                &anthropic_error_json("authentication_error", "Invalid proxy API key."),
            );
        }
        Err(AuthDenial::Revoked) => {
            return json_response(
                StatusCode::FORBIDDEN,
                &anthropic_error_json(
                    "permission_error",
                    "This proxy API key has been disabled or revoked.",
                ),
            );
        }
        Err(AuthDenial::Expired) => {
            return json_response(
                StatusCode::FORBIDDEN,
                &anthropic_error_json("permission_error", "This proxy API key has expired."),
            );
        }
        Err(AuthDenial::BudgetExhausted {
            budget_micros,
            spent_micros,
        }) => {
            let msg = format!(
                "Credit spend limit reached ({} spent of {} limit). Request blocked without calling Claude API.",
                format_usd(spent_micros),
                format_usd(budget_micros)
            );
            return json_response(
                StatusCode::TOO_MANY_REQUESTS,
                &anthropic_error_json("rate_limit_error", &msg),
            );
        }
        Err(AuthDenial::ModelNotAllowed { model }) => {
            return json_response(
                StatusCode::FORBIDDEN,
                &anthropic_error_json(
                    "permission_error",
                    &format!("Model '{model}' is not permitted for this API key."),
                ),
            );
        }
        Err(AuthDenial::InternalError(err)) => {
            return json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &anthropic_error_json("api_error", &err),
            );
        }
    };

    // Enforce optional max_tokens_cap only if request exceeds cap (otherwise zero-copy passthrough!)
    let outbound_bytes = if let Some(cap) = grant.max_tokens_cap {
        if !is_count_tokens && min_req.max_tokens > (cap as u64) {
            if let Ok(mut doc) = serde_json::from_slice::<Value>(&raw_bytes) {
                doc["max_tokens"] = serde_json::json!(cap);
                Bytes::from(serde_json::to_vec(&doc).unwrap_or_else(|_| raw_bytes.to_vec()))
            } else {
                raw_bytes
            }
        } else {
            raw_bytes
        }
    } else {
        raw_bytes
    };

    // 4. Fire upstream HTTP/2 request over pre-warmed TCP_NODELAY connection pool
    let upstream_url = if is_count_tokens {
        ANTHROPIC_COUNT_TOKENS_URL
    } else {
        ANTHROPIC_MESSAGES_URL
    };

    let mut upstream_builder = shared_http_client()
        .post(upstream_url)
        .header("Content-Type", "application/json")
        .header("x-api-key", grant.decrypted_master_key.as_ref())
        .header("anthropic-version", &anthropic_version);

    if let Some(ref beta) = anthropic_beta {
        upstream_builder = upstream_builder.header("anthropic-beta", beta);
    }

    let upstream_resp = match upstream_builder.body(outbound_bytes).send().await {
        Ok(r) => r,
        Err(e) => {
            let err_msg = format!("Upstream Anthropic connection error: {e}");
            let model_name = min_req.model.clone();
            let is_stream = min_req.stream;
            state.wait_until(async move {
                let _ = repo
                    .settle_proxy_usage(
                        &grant.virtual_key_id,
                        &grant.key_name,
                        grant.db_reserved_micros,
                        0,
                        &model_name,
                        0,
                        0,
                        0,
                        0,
                        started_at.elapsed().as_millis() as u64,
                        502,
                        is_stream,
                        false,
                    )
                    .await;
                cache.reconcile_after_settle(
                    &key_hash,
                    grant.ram_reserved_micros,
                    0,
                    None,
                    None,
                    None,
                    None,
                );
            });
            return json_response(
                StatusCode::BAD_GATEWAY,
                &anthropic_error_json("api_error", &err_msg),
            );
        }
    };

    let upstream_status = upstream_resp.status();
    let status_u16 = upstream_status.as_u16();

    // 5A. Zero-Buffer SSE Streaming Mode (`stream: true` & 200 OK)
    //     Uses Vercel `state.wait_until` so settlement completes reliably after stream EOF!
    if !is_count_tokens && min_req.stream && upstream_status.is_success() {
        let (tx, rx) = mpsc::channel::<Result<Frame<Bytes>, Error>>(64);
        let model_name = min_req.model.clone();

        state.wait_until(async move {
            let mut byte_stream = upstream_resp.bytes_stream();
            let mut inspector = SseUsageInspector::new();

            while let Some(chunk_res) = byte_stream.next().await {
                match chunk_res {
                    Ok(chunk) => {
                        let live_cost_micros = inspector.ingest_chunk(&chunk, &model_rate);

                        // Forward exact chunk immediately with zero buffering!
                        if tx.send(Ok(Frame::data(chunk))).await.is_err() {
                            break;
                        }

                        // Strict Hard-Cap Mid-Stream Cutoff: stop upstream immediately if cap reached
                        if live_cost_micros >= grant.max_request_spend_micros {
                            let cutoff_event = format!(
                                "event: error\ndata: {}\n\n",
                                anthropic_error_json(
                                    "rate_limit_error",
                                    "Credit spend limit reached mid-stream; generation halted."
                                )
                            );
                            let _ = tx.send(Ok(Frame::data(Bytes::from(cutoff_event)))).await;
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }

            // Close client SSE stream FIRST so client perceives 0ms settlement tail latency!
            drop(byte_stream);
            drop(tx);

            let final_cost_micros = inspector
                .finish(&model_rate)
                .min(grant.max_request_spend_micros);
            let u = inspector.usage;
            let latency_ms = started_at.elapsed().as_millis() as u64;

            if let Ok(settled) = repo
                .settle_proxy_usage(
                    &grant.virtual_key_id,
                    &grant.key_name,
                    grant.db_reserved_micros,
                    final_cost_micros,
                    &model_name,
                    u.input_tokens,
                    u.output_tokens,
                    u.cache_write_tokens,
                    u.cache_read_tokens,
                    latency_ms,
                    status_u16,
                    true,
                    true,
                )
                .await
            {
                cache.reconcile_after_settle(
                    &key_hash,
                    grant.ram_reserved_micros,
                    final_cost_micros,
                    Some(settled.new_spent_micros),
                    Some(settled.new_reserved_micros),
                    Some(settled.budget_micros),
                    Some(settled.is_active),
                );
            } else {
                cache.reconcile_after_settle(
                    &key_hash,
                    grant.ram_reserved_micros,
                    final_cost_micros,
                    None,
                    None,
                    None,
                    None,
                );
            }
        });

        let stream_body = StreamBody::new(ReceiverStream::new(rx));
        return Ok(Response::builder()
            .status(StatusCode::OK)
            .header("Content-Type", "text/event-stream; charset=utf-8")
            .header("Cache-Control", "no-cache, no-transform")
            .header("Connection", "keep-alive")
            .header("X-Accel-Buffering", "no")
            .header("Access-Control-Allow-Origin", "*")
            .body(ResponseBody::from(stream_body))?);
    }

    // 5B. Non-Streaming / Upstream Error / count_tokens Response
    //     Returns response immediately to client while `state.wait_until` settles DB in background!
    let resp_content_type = upstream_resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/json")
        .to_string();

    let resp_bytes = upstream_resp
        .bytes()
        .await
        .unwrap_or_else(|_| Bytes::from_static(b"{}"));

    let (usage, actual_cost_micros, should_log) =
        if !is_count_tokens && upstream_status.is_success() {
            let u = extract_non_stream_usage(&resp_bytes);
            let cost = calculate_cost_micros(&u, &model_rate);
            (u, cost, true)
        } else {
            (Default::default(), 0, !is_count_tokens && status_u16 >= 400)
        };

    let latency_ms = started_at.elapsed().as_millis() as u64;

    if !is_count_tokens {
        let model_name = min_req.model.clone();
        // Immediately adjust RAM cache BEFORE returning so subsequent instant requests see new balance!
        cache.reconcile_after_settle(
            &key_hash,
            grant.ram_reserved_micros,
            actual_cost_micros,
            None,
            None,
            None,
            None,
        );

        // Settle PostgreSQL asynchronously via Vercel `waitUntil` (0ms client wait!)
        state.wait_until(async move {
            if let Ok(settled) = repo
                .settle_proxy_usage(
                    &grant.virtual_key_id,
                    &grant.key_name,
                    grant.db_reserved_micros,
                    actual_cost_micros,
                    &model_name,
                    usage.input_tokens,
                    usage.output_tokens,
                    usage.cache_write_tokens,
                    usage.cache_read_tokens,
                    latency_ms,
                    status_u16,
                    false,
                    should_log,
                )
                .await
            {
                cache.reconcile_after_settle(
                    &key_hash,
                    0,
                    0,
                    Some(settled.new_spent_micros),
                    Some(settled.new_reserved_micros),
                    Some(settled.budget_micros),
                    Some(settled.is_active),
                );
            }
        });
    }

    Ok(Response::builder()
        .status(StatusCode::from_u16(status_u16).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
        .header("Content-Type", resp_content_type)
        .header("Access-Control-Allow-Origin", "*")
        .header("X-Proxy-Cost-Micros", actual_cost_micros.to_string())
        .header("X-Proxy-Latency-Ms", latency_ms.to_string())
        .body(ResponseBody::from(resp_bytes))?)
}
