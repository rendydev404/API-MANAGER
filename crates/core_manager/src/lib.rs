pub mod anthropic;
pub mod cache;
pub mod crypto;
pub mod pricing;
pub mod supabase;

#[cfg(test)]
mod tests {
    use crate::anthropic::{extract_non_stream_usage, MinimalClaudeRequest, SseUsageInspector};
    use crate::crypto::{
        create_admin_token, decrypt_master_key, encrypt_master_key, generate_virtual_key,
        hash_virtual_key, verify_admin_token,
    };
    use crate::pricing::{builtin_model_rates, calculate_cost_micros, resolve_model_rate, TokenUsage};

    #[test]
    fn test_master_key_aes256_gcm_roundtrip() {
        let secret = "super-secret-vault-key-32chars!!";
        let raw_claude_key = "sk-ant-api03-abcdef1234567890xyz9876";
        let (cipher, nonce) = encrypt_master_key(raw_claude_key, secret).unwrap();
        assert_ne!(cipher, raw_claude_key);

        let decrypted = decrypt_master_key(&cipher, &nonce, secret).unwrap();
        assert_eq!(decrypted, raw_claude_key);
        assert!(decrypt_master_key(&cipher, &nonce, "wrong-secret-12345").is_err());
    }

    #[test]
    fn test_virtual_key_generation_and_hashing() {
        let (full, prefix, hash) = generate_virtual_key();
        assert!(full.starts_with("sk-proxy-"));
        assert!(prefix.starts_with("sk-proxy-"));
        assert!(prefix.contains("..."));
        assert_eq!(hash, hash_virtual_key(&full));
    }

    #[test]
    fn test_admin_hmac_token_lifecycle() {
        let secret = "admin-hmac-secret-999";
        let token = create_admin_token(secret, 3600).unwrap();
        assert!(verify_admin_token(&token, secret));
        assert!(!verify_admin_token(&token, "tampered-secret"));
    }

    #[test]
    fn test_microdollar_exact_and_ceiling_math() {
        let rates = builtin_model_rates();
        let sonnet = resolve_model_rate("claude-sonnet-4-5-20250929", &rates);
        assert_eq!(sonnet.input_micros_per_mtok, 3_000_000);
        assert_eq!(sonnet.output_micros_per_mtok, 15_000_000);

        // 1,000 input ($0.003 = 3,000 micros) + 500 output ($0.0075 = 7,500 micros) = 10,500 micros
        let usage = TokenUsage {
            input_tokens: 1_000,
            output_tokens: 500,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
        };
        assert_eq!(calculate_cost_micros(&usage, &sonnet), 10_500);

        // Fractional token test on Haiku 5.5 ($0.10/1M = 100,000 micros/MTok -> 1 token must ceil to 1 microdollar, never 0!)
        let haiku = resolve_model_rate("claude-haiku-5-5", &rates);
        let tiny_usage = TokenUsage {
            input_tokens: 1,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
        };
        assert_eq!(calculate_cost_micros(&tiny_usage, &haiku), 1);
    }

    #[test]
    fn test_sse_stream_usage_inspector_across_chunk_boundaries() {
        let rates = builtin_model_rates();
        let sonnet = resolve_model_rate("claude-sonnet-4-5", &rates);
        let mut inspector = SseUsageInspector::new();

        let chunk1 = b"event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":2000,\"cache_creation_input_tokens\":100,\"cache_read_input_tokens\":500,\"output_tokens\":1}}}\n\n";
        let chunk2 = b"event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Hello\"}}\n\nevent: message_delta\ndata: {\"type\":\"message_del";
        let chunk3 = b"ta\",\"usage\":{\"output_tokens\":400}}\n\ndata: [DONE]\n\n";

        let c1 = inspector.ingest_chunk(chunk1, &sonnet);
        assert!(c1 > 0);
        let _ = inspector.ingest_chunk(chunk2, &sonnet);
        let final_cost = inspector.ingest_chunk(chunk3, &sonnet);

        assert_eq!(inspector.usage.input_tokens, 2000);
        assert_eq!(inspector.usage.cache_write_tokens, 100);
        assert_eq!(inspector.usage.cache_read_tokens, 500);
        assert_eq!(inspector.usage.output_tokens, 400);

        // Expected: 2000*3 + 400*15 + 100*3.75(375) + 500*0.3(150) = 6000 + 6000 + 375 + 150 = 12,525 micros
        assert_eq!(final_cost, 12_525);
    }

    #[test]
    fn test_zero_copy_minimal_request_skips_giant_messages() {
        let raw = br#"{"model":"claude-opus-5-5","max_tokens":4096,"stream":true,"messages":[{"role":"user","content":"huge payload"}]}"#;
        let parsed: MinimalClaudeRequest = serde_json::from_slice(raw).unwrap();
        assert_eq!(parsed.model, "claude-opus-5-5");
        assert_eq!(parsed.max_tokens, 4096);
        assert!(parsed.stream);

        let non_stream_resp = br#"{"id":"msg_1","usage":{"input_tokens":100,"output_tokens":50}}"#;
        let u = extract_non_stream_usage(non_stream_resp);
        assert_eq!(u.input_tokens, 100);
        assert_eq!(u.output_tokens, 50);
    }
}
