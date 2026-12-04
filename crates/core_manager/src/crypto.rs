use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hmac::{Hmac, Mac};
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

/// Derives a deterministic 32-byte AES-256 key from the configured ENCRYPTION_SECRET.
#[inline]
fn derive_aes_key(secret: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(b"claude-budget-vault-v1:");
    hasher.update(secret.as_bytes());
    hasher.finalize().into()
}

/// Encrypts a raw Anthropic Master API Key (`sk-ant-...`) using AES-256-GCM.
/// Returns `(ciphertext_base64, nonce_base64)`.
pub fn encrypt_master_key(raw_key: &str, secret: &str) -> Result<(String, String), String> {
    if secret.len() < 8 {
        return Err("ENCRYPTION_SECRET minimal harus 8 karakter".to_string());
    }
    let key_bytes = derive_aes_key(secret);
    let cipher = Aes256Gcm::new_from_slice(&key_bytes)
        .map_err(|e| format!("Cipher init gagal: {e}"))?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, raw_key.trim().as_bytes())
        .map_err(|e| format!("Enkripsi gagal: {e}"))?;

    Ok((B64.encode(ciphertext), B64.encode(nonce_bytes)))
}

/// Decrypts an AES-256-GCM encrypted Master API Key into memory.
pub fn decrypt_master_key(
    encrypted_b64: &str,
    nonce_b64: &str,
    secret: &str,
) -> Result<String, String> {
    let key_bytes = derive_aes_key(secret);
    let cipher = Aes256Gcm::new_from_slice(&key_bytes)
        .map_err(|e| format!("Cipher init gagal: {e}"))?;

    let nonce_vec = B64
        .decode(nonce_b64)
        .map_err(|_| "Format nonce tidak valid".to_string())?;
    if nonce_vec.len() != 12 {
        return Err("Panjang nonce harus 12 byte".to_string());
    }
    let ciphertext = B64
        .decode(encrypted_b64)
        .map_err(|_| "Format ciphertext tidak valid".to_string())?;

    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce_vec), ciphertext.as_ref())
        .map_err(|_| "Gagal mendekripsi Master Key (periksa ENCRYPTION_SECRET)".to_string())?;

    String::from_utf8(plaintext).map_err(|_| "Master Key bukan UTF-8 valid".to_string())
}

/// Generates a new Virtual Proxy API Key (`sk-proxy-...`).
/// Returns `(full_raw_key, masked_prefix, sha256_hash_hex)`.
pub fn generate_virtual_key() -> (String, String, String) {
    let mut random_bytes = [0u8; 24];
    OsRng.fill_bytes(&mut random_bytes);
    let hex_part = hex::encode(random_bytes);
    let full_key = format!("sk-proxy-{hex_part}");
    let prefix = format!(
        "sk-proxy-{}...{}",
        &hex_part[..6],
        &hex_part[hex_part.len() - 4..]
    );
    let key_hash = hash_virtual_key(&full_key);
    (full_key, prefix, key_hash)
}

/// Computes SHA-256 hex digest of an incoming `sk-proxy-...` key in ~150ns.
#[inline]
pub fn hash_virtual_key(raw_key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_key.trim().as_bytes());
    hex::encode(hasher.finalize())
}

/// Creates a safe UI hint for a Master Key (`sk-ant-...9a1b`).
pub fn make_key_hint(raw_key: &str) -> String {
    let trimmed = raw_key.trim();
    if trimmed.len() <= 14 {
        return "sk-ant-****".to_string();
    }
    let start = &trimmed[..10];
    let end = &trimmed[trimmed.len() - 4..];
    format!("{start}...{end}")
}

/// Creates a stateless HMAC-SHA256 admin session token (`expiry_unix.signature_hex`).
pub fn create_admin_token(secret: &str, ttl_secs: u64) -> Result<String, String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let exp = now + ttl_secs;
    let payload = format!("admin:{exp}");

    let mut mac = <HmacSha256 as Mac>::new_from_slice(secret.as_bytes())
        .map_err(|e| format!("HMAC error: {e}"))?;
    mac.update(payload.as_bytes());
    let sig = hex::encode(mac.finalize().into_bytes());

    Ok(format!("{exp}.{sig}"))
}

/// Verifies the stateless HMAC-SHA256 admin session token in <1 microsecond.
pub fn verify_admin_token(token: &str, secret: &str) -> bool {
    let Some((exp_str, sig_hex)) = token.trim().split_once('.') else {
        return false;
    };
    let Ok(exp) = exp_str.parse::<u64>() else {
        return false;
    };
    let Ok(now) = SystemTime::now().duration_since(UNIX_EPOCH) else {
        return false;
    };
    if now.as_secs() >= exp {
        return false;
    }
    let Ok(sig_bytes) = hex::decode(sig_hex) else {
        return false;
    };
    let payload = format!("admin:{exp}");
    let Ok(mut mac) = <HmacSha256 as Mac>::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(payload.as_bytes());
    mac.verify_slice(&sig_bytes).is_ok()
}

/// Constant-time string comparison for admin password verification.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();
    if a_bytes.len() != b_bytes.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a_bytes.iter().zip(b_bytes.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}
