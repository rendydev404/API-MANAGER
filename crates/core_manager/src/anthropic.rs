use crate::pricing::{calculate_cost_micros, ModelRate, TokenUsage};
use serde::Deserialize;
use serde_json::{json, Value};

pub const ANTHROPIC_MESSAGES_URL: &str = "https://api.anthropic.com/v1/messages";
pub const ANTHROPIC_COUNT_TOKENS_URL: &str = "https://api.anthropic.com/v1/messages/count_tokens";
pub const ANTHROPIC_MODELS_URL: &str = "https://api.anthropic.com/v1/models";

/// Zero-copy lightweight request header struct: serde automatically skips the huge `messages` array!
#[derive(Debug, Deserialize)]
pub struct MinimalClaudeRequest {
    #[serde(default = "default_model")]
    pub model: String,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u64,
    #[serde(default)]
    pub stream: bool,
}

fn default_model() -> String {
    "claude-sonnet-4-5".to_string()
}

fn default_max_tokens() -> u64 {
    1024
}

/// Parses `usage` block from a non-streaming Anthropic JSON response.
pub fn extract_non_stream_usage(resp_bytes: &[u8]) -> TokenUsage {
    #[derive(Deserialize)]
    struct UsageEnvelope {
        usage: Option<RawAnthropicUsage>,
    }
    if let Ok(parsed) = serde_json::from_slice::<UsageEnvelope>(resp_bytes) {
        if let Some(u) = parsed.usage {
            return u.into_token_usage();
        }
    }
    TokenUsage::default()
}

#[derive(Debug, Default, Deserialize)]
struct RawAnthropicUsage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: u64,
    #[serde(default)]
    cache_read_input_tokens: u64,
}

impl RawAnthropicUsage {
    fn into_token_usage(self) -> TokenUsage {
        TokenUsage {
            input_tokens: self.input_tokens,
            output_tokens: self.output_tokens,
            cache_write_tokens: self.cache_creation_input_tokens,
            cache_read_tokens: self.cache_read_input_tokens,
        }
    }
}

/// High-speed streaming SSE usage inspector that handles arbitrary TCP chunk boundaries
/// without delaying downstream forwarding.
pub struct SseUsageInspector {
    line_buf: Vec<u8>,
    pub usage: TokenUsage,
}

impl Default for SseUsageInspector {
    fn default() -> Self {
        Self::new()
    }
}

impl SseUsageInspector {
    pub fn new() -> Self {
        Self {
            line_buf: Vec::with_capacity(1024),
            usage: TokenUsage::default(),
        }
    }

    /// Feeds raw SSE bytes, updates `self.usage` whenever `message_start` or `message_delta` arrives,
    /// and returns live accumulated cost in microdollars.
    pub fn ingest_chunk(&mut self, chunk: &[u8], rate: &ModelRate) -> i64 {
        for &b in chunk {
            if b == b'\n' {
                self.process_line();
                self.line_buf.clear();
            } else if b != b'\r' && self.line_buf.len() < 65_536 {
                self.line_buf.push(b);
            }
        }
        calculate_cost_micros(&self.usage, rate)
    }

    /// Flushes any trailing line on stream close.
    pub fn finish(&mut self, rate: &ModelRate) -> i64 {
        if !self.line_buf.is_empty() {
            self.process_line();
            self.line_buf.clear();
        }
        calculate_cost_micros(&self.usage, rate)
    }

    fn process_line(&mut self) {
        let Some(rest) = self.line_buf.strip_prefix(b"data:") else {
            return;
        };
        let trimmed = trim_ascii(rest);
        if trimmed.is_empty() || trimmed == b"[DONE]" {
            return;
        }
        // Fast byte check: skip `content_block_delta` text chunks completely so CPU cost is ~0!
        if !contains_subslice(trimmed, b"usage") {
            return;
        }

        #[derive(Deserialize)]
        struct SseEvent {
            #[serde(rename = "type")]
            event_type: String,
            message: Option<SseMessageStart>,
            usage: Option<RawAnthropicUsage>,
        }

        #[derive(Deserialize)]
        struct SseMessageStart {
            usage: Option<RawAnthropicUsage>,
        }

        if let Ok(ev) = serde_json::from_slice::<SseEvent>(trimmed) {
            match ev.event_type.as_str() {
                "message_start" => {
                    if let Some(msg) = ev.message {
                        if let Some(u) = msg.usage {
                            self.usage.input_tokens = u.input_tokens;
                            self.usage.cache_write_tokens = u.cache_creation_input_tokens;
                            self.usage.cache_read_tokens = u.cache_read_input_tokens;
                            if u.output_tokens > 0 {
                                self.usage.output_tokens = u.output_tokens;
                            }
                        }
                    }
                }
                "message_delta" => {
                    if let Some(u) = ev.usage {
                        // In Anthropic SSE, `message_delta.usage.output_tokens` is cumulative!
                        if u.output_tokens > 0 {
                            self.usage.output_tokens = u.output_tokens;
                        }
                        if u.input_tokens > 0 {
                            self.usage.input_tokens = u.input_tokens;
                        }
                        if u.cache_creation_input_tokens > 0 {
                            self.usage.cache_write_tokens = u.cache_creation_input_tokens;
                        }
                        if u.cache_read_input_tokens > 0 {
                            self.usage.cache_read_tokens = u.cache_read_input_tokens;
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

#[inline]
fn trim_ascii(bytes: &[u8]) -> &[u8] {
    let start = bytes.iter().position(|b| !b.is_ascii_whitespace()).unwrap_or(bytes.len());
    let end = bytes.iter().rposition(|b| !b.is_ascii_whitespace()).map_or(start, |p| p + 1);
    &bytes[start..end]
}

#[inline]
fn contains_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

/// Builds a standard Anthropic-compatible JSON error payload so SDKs display clean messages.
pub fn anthropic_error_json(error_type: &str, message: &str) -> Value {
    json!({
        "type": "error",
        "error": {
            "type": error_type,
            "message": message
        }
    })
}

/// Extracts incoming proxy API key from either `x-api-key` or `Authorization: Bearer ...`.
pub fn extract_incoming_api_key(headers: &http::HeaderMap) -> Option<String> {
    if let Some(val) = headers.get("x-api-key").and_then(|v| v.to_str().ok()) {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(auth) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        let trimmed = auth.trim();
        if let Some(bearer) = trimmed.strip_prefix("Bearer ").or_else(|| trimmed.strip_prefix("bearer ")) {
            let token = bearer.trim();
            if !token.is_empty() {
                return Some(token.to_string());
            }
        }
    }
    None
}
