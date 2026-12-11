use anyhow::{anyhow, Result};
use argon2::password_hash::SaltString;
use argon2::{Algorithm, Argon2, Params, PasswordHasher, Version};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use zeroize::Zeroizing;

pub const KEY_LEN: usize = 32;

pub type Key = Zeroizing<[u8; KEY_LEN]>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KdfProfile {
    pub memory_kib: u32,
    pub passes: u32,
    pub lanes: u32,
}

pub const PROFILE_V2: KdfProfile = KdfProfile { memory_kib: 64 * 1024, passes: 3, lanes: 1 };

pub fn derive(password: &[u8], salt: &[u8], profile: KdfProfile) -> Result<Key> {
    let params = Params::new(profile.memory_kib, profile.passes, profile.lanes, Some(KEY_LEN))
        .map_err(|e| anyhow!("Argon2 parameters were refused: {e}"))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = Zeroizing::new([0u8; KEY_LEN]);
    argon.hash_password_into(password, salt, out.as_mut()).map_err(|e| anyhow!("Argon2 failed: {e}"))?;
    Ok(out)
}

pub fn derive_v1(password: &str, salt: &[u8; 16]) -> Result<Key> {
    let salt_b64 = base64::Engine::encode(&base64::engine::general_purpose::STANDARD_NO_PAD, salt);
    let salt_str = SaltString::from_b64(&salt_b64).map_err(|e| anyhow!("invalid salt: {e}"))?;
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt_str).map_err(|e| anyhow!("Argon2 failed: {e}"))?;
    let raw = hash.hash.ok_or_else(|| anyhow!("Argon2 returned no output"))?;
    let bytes = raw.as_bytes();
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    let len = bytes.len().min(KEY_LEN);
    key[..len].copy_from_slice(&bytes[..len]);
    Ok(key)
}

pub fn subkey(master: &[u8; KEY_LEN], label: &[u8], context: &[u8]) -> Key {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(master).expect("HMAC accepts any key length");
    mac.update(label);
    mac.update(&[0]);
    mac.update(&(context.len() as u64).to_le_bytes());
    mac.update(context);
    let digest = mac.finalize().into_bytes();
    let mut out = Zeroizing::new([0u8; KEY_LEN]);
    out.copy_from_slice(&digest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const FAST: KdfProfile = KdfProfile { memory_kib: 64, passes: 1, lanes: 1 };

    #[test]
    fn deterministic() {
        let salt = [0x42u8; 16];
        assert_eq!(*derive(b"hunter2", &salt, FAST).unwrap(), *derive(b"hunter2", &salt, FAST).unwrap());
    }

    #[test]
    fn password_and_salt_both_matter() {
        let a = derive(b"abc", &[1u8; 16], FAST).unwrap();
        let b = derive(b"xyz", &[1u8; 16], FAST).unwrap();
        let c = derive(b"abc", &[2u8; 16], FAST).unwrap();
        assert_ne!(*a, *b);
        assert_ne!(*a, *c);
    }

    #[test]
    fn subkeys_are_separated_by_label_and_context() {
        let master = [9u8; KEY_LEN];
        let enc = subkey(&master, b"zstego/v2/payload", b"");
        let order = subkey(&master, b"zstego/v2/order", b"");
        let seeded = subkey(&master, b"zstego/v2/order", b"42");
        assert_ne!(*enc, *order);
        assert_ne!(*order, *seeded);
        assert_eq!(*seeded, *subkey(&master, b"zstego/v2/order", b"42"));
    }

    #[test]
    fn v1_derivation_matches_argon2_defaults() {
        let salt = [0x11u8; 16];
        let v1 = derive_v1("hunter2", &salt).unwrap();
        let direct = derive(b"hunter2", &salt, KdfProfile { memory_kib: 19456, passes: 2, lanes: 1 }).unwrap();
        assert_eq!(*v1, *direct);
    }
}
