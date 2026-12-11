use anyhow::{anyhow, bail, Result};
use rand::rngs::SmallRng;
use rand::seq::SliceRandom;
use rand::SeedableRng;
use zeroize::Zeroizing;

use crate::crypto::{self, kdf, CipherId, TAG_LEN};
use crate::formats::image::Layout;
use crate::formats::Carrier;

const MAGIC: &[u8; 8] = b"ZSTEGO\x01\x00";
const HEADER_SIZE: usize = 51;
const HEADER_CHANNELS: usize = HEADER_SIZE * 8;

#[derive(Debug, Clone)]
pub struct V1Header {
    pub cipher: CipherId,
    pub bits: u8,
    pub salt: [u8; 16],
    pub nonce: [u8; 12],
    pub payload_size: u64,
}

fn raw_len(c: &Carrier) -> usize {
    match c {
        Carrier::Image(i) => i.width as usize * i.height as usize * 4,
        Carrier::Audio(a) => a.samples.len() * 2,
    }
}

fn raw_at(c: &Carrier, i: usize) -> u8 {
    match c {
        Carrier::Image(img) => {
            let (px, ch) = (i / 4, i % 4);
            match img.layout {
                Layout::Gray => {
                    if ch < 3 {
                        img.data[px]
                    } else {
                        255
                    }
                }
                Layout::GrayAlpha => {
                    if ch < 3 {
                        img.data[px * 2]
                    } else {
                        img.data[px * 2 + 1]
                    }
                }
                Layout::Rgb => {
                    if ch < 3 {
                        img.data[px * 3 + ch]
                    } else {
                        255
                    }
                }
                Layout::Rgba => img.data[i],
            }
        }
        Carrier::Audio(a) => (a.samples[i / 2] as i16).to_le_bytes()[i % 2],
    }
}

enum Positions {
    Linear,
    Shuffled(Vec<u32>),
}

impl Positions {
    fn new(len: usize, seed: Option<u64>) -> Option<Self> {
        match seed {
            None => Some(Self::Linear),
            Some(seed) => {
                if len > u32::MAX as usize {
                    return None;
                }
                let mut idx: Vec<u32> = (0..len as u32).collect();
                idx.shuffle(&mut SmallRng::seed_from_u64(seed));
                Some(Self::Shuffled(idx))
            }
        }
    }

    fn at(&self, k: usize) -> usize {
        match self {
            Self::Linear => k,
            Self::Shuffled(v) => v[k] as usize,
        }
    }
}

fn extract(c: &Carrier, pos: &Positions, start: usize, bits: u8, len: usize) -> Vec<u8> {
    let mask = (1u8 << bits) - 1;
    let total = len * 8;
    let mut out = vec![0u8; len];
    let mut bit = 0usize;
    let mut k = start;
    while bit < total {
        let chunk = raw_at(c, pos.at(k)) & mask;
        for b in 0..bits as usize {
            if bit + b < total {
                let v = (chunk >> (bits as usize - 1 - b)) & 1;
                out[(bit + b) / 8] |= v << (7 - ((bit + b) % 8));
            }
        }
        bit += bits as usize;
        k += 1;
    }
    out
}

fn parse(buf: &[u8]) -> Option<V1Header> {
    if buf.len() < HEADER_SIZE || &buf[..8] != MAGIC || buf[8] != 1 || !(1..=5).contains(&buf[9]) {
        return None;
    }
    let cipher = CipherId::from_u8(buf[10]).ok()?;
    let bits = buf[11];
    if !(1..=4).contains(&bits) {
        return None;
    }
    let mut salt = [0u8; 16];
    salt.copy_from_slice(&buf[12..28]);
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&buf[28..40]);
    let payload_size = u64::from_le_bytes(buf[40..48].try_into().ok()?);
    Some(V1Header { cipher, bits, salt, nonce, payload_size })
}

fn seed_number(seed: &str) -> Option<Option<u64>> {
    let seed = seed.trim();
    if seed.is_empty() {
        Some(None)
    } else {
        seed.parse::<u64>().ok().map(Some)
    }
}

pub fn peek(c: &Carrier, seed: &str) -> Option<V1Header> {
    let seed = seed_number(seed)?;
    let len = raw_len(c);
    if len < HEADER_CHANNELS {
        return None;
    }
    let pos = Positions::new(len, seed)?;
    parse(&extract(c, &pos, 0, 1, HEADER_SIZE))
}

pub fn open(c: &Carrier, password: &str, seed: &str) -> Result<(V1Header, Zeroizing<Vec<u8>>)> {
    let seed = seed_number(seed).ok_or_else(|| anyhow!("not a version 1 seed"))?;
    let len = raw_len(c);
    let pos = Positions::new(len, seed).ok_or_else(|| anyhow!("This carrier is too large to index."))?;
    let header = parse(&extract(c, &pos, 0, 1, HEADER_SIZE)).ok_or_else(|| anyhow!("no version 1 header"))?;
    let room = len.saturating_sub(HEADER_CHANNELS) * header.bits as usize / 8;
    let ct_len = usize::try_from(header.payload_size).ok().and_then(|n| n.checked_add(TAG_LEN)).filter(|&n| n <= room);
    let Some(ct_len) = ct_len else {
        bail!("The hidden header asks for more data than this file can hold. The file was changed after it was saved.");
    };
    let ciphertext = extract(c, &pos, HEADER_CHANNELS, header.bits, ct_len);
    let key = kdf::derive_v1(password, &header.salt)?;
    let compressed = crypto::open(header.cipher, &key, &header.nonce, &[], &ciphertext).map_err(|_| {
        anyhow!("Wrong password. This file was made with Z-Stego 0.1.0 and its header is readable, but the payload did not open.")
    })?;
    let plain = super::payload::decompress(&compressed)?;
    Ok((header, plain))
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use rand::RngCore;

    fn raw_set(c: &mut Carrier, i: usize, v: u8) {
        match c {
            Carrier::Image(img) => {
                assert_eq!(img.layout, Layout::Rgba);
                img.data[i] = v;
            }
            Carrier::Audio(a) => {
                let mut b = (a.samples[i / 2] as i16).to_le_bytes();
                b[i % 2] = v;
                a.samples[i / 2] = i16::from_le_bytes(b) as i32;
            }
        }
    }

    fn embed_raw(c: &mut Carrier, pos: &Positions, start: usize, bits: u8, data: &[u8]) {
        let mask = (1u8 << bits) - 1;
        let total = data.len() * 8;
        let mut bit = 0usize;
        let mut k = start;
        while bit < total {
            let mut chunk = 0u8;
            for b in 0..bits as usize {
                if bit + b < total {
                    let v = (data[(bit + b) / 8] >> (7 - ((bit + b) % 8))) & 1;
                    chunk |= v << (bits as usize - 1 - b);
                }
            }
            let idx = pos.at(k);
            let old = raw_at(c, idx);
            raw_set(c, idx, (old & !mask) | (chunk & mask));
            bit += bits as usize;
            k += 1;
        }
    }

    pub fn encode_v1(c: &mut Carrier, password: &str, seed: Option<u64>, cipher: CipherId, bits: u8, payload: &[u8]) {
        let compressed = zstd::encode_all(payload, 3).unwrap();
        let mut salt = [0u8; 16];
        let mut nonce = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut salt);
        rand::thread_rng().fill_bytes(&mut nonce);
        let key = kdf::derive_v1(password, &salt).unwrap();
        let ct = crypto::seal(cipher, &key, &nonce, &[], &compressed).unwrap();
        let mut header = [0u8; HEADER_SIZE];
        header[..8].copy_from_slice(MAGIC);
        header[8] = 1;
        header[9] = 1;
        header[10] = cipher as u8;
        header[11] = bits;
        header[12..28].copy_from_slice(&salt);
        header[28..40].copy_from_slice(&nonce);
        header[40..48].copy_from_slice(&(compressed.len() as u64).to_le_bytes());
        let pos = Positions::new(raw_len(c), seed).unwrap();
        embed_raw(c, &pos, 0, 1, &header);
        embed_raw(c, &pos, HEADER_CHANNELS, bits, &ct);
    }
}

#[cfg(test)]
mod tests {
    use super::testing::encode_v1;
    use super::*;
    use crate::formats::ImageCarrier;
    use image::{DynamicImage, RgbaImage};

    fn rgba(w: u32, h: u32) -> Carrier {
        Carrier::Image(ImageCarrier::from_dynamic(DynamicImage::ImageRgba8(RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([(x * 7) as u8, (y * 3) as u8, (x ^ y) as u8, 255])
        }))))
    }

    #[test]
    fn reads_version_1_files_plain_and_shuffled() {
        for seed in [None, Some(42u64)] {
            let mut c = rgba(60, 60);
            encode_v1(&mut c, "hunter22", seed, CipherId::ChaCha, 2, b"made by 0.1.0");
            let seed_text = seed.map(|s| s.to_string()).unwrap_or_default();
            let h = peek(&c, &seed_text).expect("header");
            assert_eq!((h.cipher, h.bits), (CipherId::ChaCha, 2));
            let (_, plain) = open(&c, "hunter22", &seed_text).unwrap();
            assert_eq!(plain.as_slice(), b"made by 0.1.0");
            assert!(open(&c, "wrong", &seed_text).unwrap_err().to_string().contains("Wrong password"));
        }
    }

    #[test]
    fn version_1_audio_used_whole_bytes() {
        let mut c = Carrier::Audio(crate::formats::audio::testing::tone(1, 16, 5000));
        encode_v1(&mut c, "hunter22", None, CipherId::AesGcm, 1, b"old wav");
        assert!(peek(&c, "").is_some());
        assert_eq!(open(&c, "hunter22", "").unwrap().1.as_slice(), b"old wav");
    }

    #[test]
    fn plain_carriers_show_no_header() {
        assert!(peek(&rgba(40, 40), "").is_none());
        assert!(peek(&rgba(40, 40), "not a number").is_none());
    }
}
