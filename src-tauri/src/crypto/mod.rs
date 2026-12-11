pub mod kdf;

use aes_gcm::Aes256Gcm;
use anyhow::{anyhow, bail, Result};
use chacha20poly1305::aead::{generic_array::GenericArray, Aead, KeyInit, Payload};
use chacha20poly1305::ChaCha20Poly1305;
use zeroize::Zeroizing;

pub const NONCE_LEN: usize = 12;
pub const TAG_LEN: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CipherId {
    AesGcm = 1,
    ChaCha = 2,
}

impl CipherId {
    pub fn from_u8(v: u8) -> Result<Self> {
        match v {
            1 => Ok(Self::AesGcm),
            2 => Ok(Self::ChaCha),
            _ => bail!("unknown cipher id {v}"),
        }
    }

    pub fn parse(name: &str) -> Result<Self> {
        match name {
            "aes-gcm" => Ok(Self::AesGcm),
            "chacha20" | "chacha20-poly1305" => Ok(Self::ChaCha),
            other => bail!("Unknown cipher \"{other}\". Use aes-gcm or chacha20."),
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::AesGcm => "aes-gcm",
            Self::ChaCha => "chacha20",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::AesGcm => "AES-256-GCM",
            Self::ChaCha => "ChaCha20-Poly1305",
        }
    }
}

pub fn seal(cipher: CipherId, key: &[u8; 32], nonce: &[u8; NONCE_LEN], aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>> {
    let nonce = GenericArray::from_slice(nonce);
    let payload = Payload { msg: plaintext, aad };
    match cipher {
        CipherId::AesGcm => Aes256Gcm::new(GenericArray::from_slice(key)).encrypt(nonce, payload),
        CipherId::ChaCha => ChaCha20Poly1305::new(GenericArray::from_slice(key)).encrypt(nonce, payload),
    }
    .map_err(|_| anyhow!("{} could not encrypt the payload", cipher.label()))
}

pub fn open(cipher: CipherId, key: &[u8; 32], nonce: &[u8; NONCE_LEN], aad: &[u8], ciphertext: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let nonce = GenericArray::from_slice(nonce);
    let payload = Payload { msg: ciphertext, aad };
    match cipher {
        CipherId::AesGcm => Aes256Gcm::new(GenericArray::from_slice(key)).decrypt(nonce, payload),
        CipherId::ChaCha => ChaCha20Poly1305::new(GenericArray::from_slice(key)).decrypt(nonce, payload),
    }
    .map(Zeroizing::new)
    .map_err(|_| anyhow!("authentication failed"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_ciphers_roundtrip_and_bind_aad() {
        let key = [0xABu8; 32];
        let nonce = [0x11u8; NONCE_LEN];
        for cipher in [CipherId::AesGcm, CipherId::ChaCha] {
            let ct = seal(cipher, &key, &nonce, b"header", b"hello world").unwrap();
            assert_eq!(ct.len(), 11 + TAG_LEN);
            assert_eq!(open(cipher, &key, &nonce, b"header", &ct).unwrap().as_slice(), b"hello world");
            assert!(open(cipher, &key, &nonce, b"other", &ct).is_err());
            let mut bad = ct.clone();
            bad[0] ^= 1;
            assert!(open(cipher, &key, &nonce, b"header", &bad).is_err());
        }
    }

    #[test]
    fn cipher_names() {
        assert_eq!(CipherId::parse("aes-gcm").unwrap(), CipherId::AesGcm);
        assert_eq!(CipherId::parse("chacha20").unwrap(), CipherId::ChaCha);
        assert!(CipherId::parse("rot13").is_err());
        assert_eq!(CipherId::ChaCha.label(), "ChaCha20-Poly1305");
    }
}
