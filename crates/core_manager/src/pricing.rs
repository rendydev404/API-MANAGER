use serde::{Deserialize, Serialize};

pub const MICROS_PER_DOLLAR: i64 = 1_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRate {
    #[serde(default)]
    pub id: Option<String>,
    pub model_pattern: String,
    pub display_name: String,
    pub input_micros_per_mtok: i64,
    pub output_micros_per_mtok: i64,
    pub cache_write_micros_per_mtok: i64,
    pub cache_read_micros_per_mtok: i64,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
}

/// Ceiling microdollar calculation: never rounds fractional tokens down to $0.
#[inline]
fn calc_part_ceil(tokens: u64, micros_per_mtok: i64) -> i64 {
    if tokens == 0 || micros_per_mtok <= 0 {
        return 0;
    }
    let numerator = (tokens as u128) * (micros_per_mtok as u128) + 999_999;
    (numerator / 1_000_000) as i64
}

/// Computes exact total microdollars for an Anthropic request's token usage.
#[inline]
pub fn calculate_cost_micros(usage: &TokenUsage, rate: &ModelRate) -> i64 {
    calc_part_ceil(usage.input_tokens, rate.input_micros_per_mtok)
        .saturating_add(calc_part_ceil(usage.output_tokens, rate.output_micros_per_mtok))
        .saturating_add(calc_part_ceil(
            usage.cache_write_tokens,
            rate.cache_write_micros_per_mtok,
        ))
        .saturating_add(calc_part_ceil(
            usage.cache_read_tokens,
            rate.cache_read_micros_per_mtok,
        ))
}

/// Estimates worst-case microdollar hold before calling Anthropic.
/// Caps output reservation at 4096 tokens so large `max_tokens` headers don't block valid small balances,
/// while live SSE stream cutoff strictly enforces the exact hard dollar cap.
#[inline]
pub fn estimate_reservation_micros(body_bytes_len: usize, max_tokens: u64, rate: &ModelRate) -> i64 {
    let est_input_tokens = ((body_bytes_len / 3) as u64).max(64);
    let est_output_tokens = max_tokens.clamp(128, 4096);
    let est = calc_part_ceil(est_input_tokens, rate.input_micros_per_mtok)
        .saturating_add(calc_part_ceil(est_output_tokens, rate.output_micros_per_mtok));
    est.max(1_000) // minimum $0.001 reservation check
}

/// Built-in fallback model pricing table (used if DB cache isn't warm yet or unknown model snapshot).
pub fn builtin_model_rates() -> Vec<ModelRate> {
    vec![
        ModelRate {
            id: None,
            model_pattern: "claude-opus-5-5".into(),
            display_name: "Claude Opus 5.5".into(),
            input_micros_per_mtok: 4_000_000,
            output_micros_per_mtok: 20_000_000,
            cache_write_micros_per_mtok: 5_000_000,
            cache_read_micros_per_mtok: 200_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-sonnet-5-5".into(),
            display_name: "Claude Sonnet 5.5".into(),
            input_micros_per_mtok: 2_000_000,
            output_micros_per_mtok: 10_000_000,
            cache_write_micros_per_mtok: 2_500_000,
            cache_read_micros_per_mtok: 100_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-haiku-5-5".into(),
            display_name: "Claude Haiku 5.5".into(),
            input_micros_per_mtok: 100_000,
            output_micros_per_mtok: 500_000,
            cache_write_micros_per_mtok: 125_000,
            cache_read_micros_per_mtok: 10_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-fable-5-2".into(),
            display_name: "Claude Fable 5.2".into(),
            input_micros_per_mtok: 8_000_000,
            output_micros_per_mtok: 40_000_000,
            cache_write_micros_per_mtok: 10_000_000,
            cache_read_micros_per_mtok: 200_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-fable-5".into(),
            display_name: "Claude Fable 5".into(),
            input_micros_per_mtok: 8_000_000,
            output_micros_per_mtok: 40_000_000,
            cache_write_micros_per_mtok: 10_000_000,
            cache_read_micros_per_mtok: 200_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-5".into(),
            display_name: "Claude Opus 5".into(),
            input_micros_per_mtok: 4_000_000,
            output_micros_per_mtok: 20_000_000,
            cache_write_micros_per_mtok: 5_000_000,
            cache_read_micros_per_mtok: 200_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-sonnet-5".into(),
            display_name: "Claude Sonnet 5".into(),
            input_micros_per_mtok: 2_000_000,
            output_micros_per_mtok: 10_000_000,
            cache_write_micros_per_mtok: 2_500_000,
            cache_read_micros_per_mtok: 100_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-4-8".into(),
            display_name: "Claude Opus 4.8".into(),
            input_micros_per_mtok: 5_000_000,
            output_micros_per_mtok: 25_000_000,
            cache_write_micros_per_mtok: 6_250_000,
            cache_read_micros_per_mtok: 500_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-4-7".into(),
            display_name: "Claude Opus 4.7".into(),
            input_micros_per_mtok: 5_000_000,
            output_micros_per_mtok: 25_000_000,
            cache_write_micros_per_mtok: 6_250_000,
            cache_read_micros_per_mtok: 500_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-4-6".into(),
            display_name: "Claude Opus 4.6".into(),
            input_micros_per_mtok: 5_000_000,
            output_micros_per_mtok: 25_000_000,
            cache_write_micros_per_mtok: 6_250_000,
            cache_read_micros_per_mtok: 500_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-sonnet-4-6".into(),
            display_name: "Claude Sonnet 4.6".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-4-5".into(),
            display_name: "Claude Opus 4.5".into(),
            input_micros_per_mtok: 5_000_000,
            output_micros_per_mtok: 25_000_000,
            cache_write_micros_per_mtok: 6_250_000,
            cache_read_micros_per_mtok: 500_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-sonnet-4-5".into(),
            display_name: "Claude Sonnet 4.5".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-haiku-4-5".into(),
            display_name: "Claude Haiku 4.5".into(),
            input_micros_per_mtok: 1_000_000,
            output_micros_per_mtok: 5_000_000,
            cache_write_micros_per_mtok: 1_250_000,
            cache_read_micros_per_mtok: 100_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-opus-4".into(),
            display_name: "Claude Opus 4".into(),
            input_micros_per_mtok: 15_000_000,
            output_micros_per_mtok: 75_000_000,
            cache_write_micros_per_mtok: 18_750_000,
            cache_read_micros_per_mtok: 1_500_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-sonnet-4".into(),
            display_name: "Claude Sonnet 4".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-3-7-sonnet".into(),
            display_name: "Claude 3.7 Sonnet".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-3-5-sonnet".into(),
            display_name: "Claude 3.5 Sonnet".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        },
        ModelRate {
            id: None,
            model_pattern: "claude-3-5-haiku".into(),
            display_name: "Claude 3.5 Haiku".into(),
            input_micros_per_mtok: 800_000,
            output_micros_per_mtok: 4_000_000,
            cache_write_micros_per_mtok: 1_000_000,
            cache_read_micros_per_mtok: 80_000,
            updated_at: None,
        },
    ]
}

/// Resolves the best-matching `ModelRate` (longest pattern match first, then tier fallback).
pub fn resolve_model_rate(model: &str, rates: &[ModelRate]) -> ModelRate {
    let lower = model.trim().to_ascii_lowercase();

    // Find longest matching pattern (so `claude-opus-4-5` wins over `claude-opus-4`)
    if let Some(best) = rates
        .iter()
        .filter(|r| lower.contains(&r.model_pattern.to_ascii_lowercase()))
        .max_by_key(|r| r.model_pattern.len())
    {
        return best.clone();
    }

    // Tier-based safe fallback so new dated snapshots never bill $0
    if lower.contains("opus") || lower.contains("fable") {
        ModelRate {
            id: None,
            model_pattern: lower,
            display_name: "Claude Opus Tier Fallback".into(),
            input_micros_per_mtok: 5_000_000,
            output_micros_per_mtok: 25_000_000,
            cache_write_micros_per_mtok: 6_250_000,
            cache_read_micros_per_mtok: 500_000,
            updated_at: None,
        }
    } else if lower.contains("haiku") {
        ModelRate {
            id: None,
            model_pattern: lower,
            display_name: "Claude Haiku Tier Fallback".into(),
            input_micros_per_mtok: 1_000_000,
            output_micros_per_mtok: 5_000_000,
            cache_write_micros_per_mtok: 1_250_000,
            cache_read_micros_per_mtok: 100_000,
            updated_at: None,
        }
    } else {
        ModelRate {
            id: None,
            model_pattern: lower,
            display_name: "Claude Sonnet Tier Fallback".into(),
            input_micros_per_mtok: 3_000_000,
            output_micros_per_mtok: 15_000_000,
            cache_write_micros_per_mtok: 3_750_000,
            cache_read_micros_per_mtok: 300_000,
            updated_at: None,
        }
    }
}
