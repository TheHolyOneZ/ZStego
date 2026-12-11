use anyhow::{anyhow, bail, Result};
use rand::RngCore;
use zeroize::Zeroizing;

use super::order::Order;
use super::{read_bits, slots_for, write_bits, Stage};
use crate::crypto::kdf::{self, Key, PROFILE_V2};
use crate::crypto::{self, CipherId, NONCE_LEN, TAG_LEN};
use crate::formats::Carrier;

pub const VERSION: u8 = 2;
pub const SALT_LEN: usize = 16;
pub const SALT_SLOTS: usize = SALT_LEN * 8;
pub const HEADER_LEN: usize = 20;
pub const SEALED_HEADER_LEN: usize = HEADER_LEN + TAG_LEN;
pub const HEADER_SLOTS: usize = SEALED_HEADER_LEN * 8;
pub const OVERHEAD_SLOTS: usize = SALT_SLOTS + HEADER_SLOTS;

pub const NOT_FOUND: &str = "Nothing opened with this password and seed. Check both. If they are right, this file holds no Z-Stego data or it was changed after it was saved.";
pub const TOO_SMALL: &str = "This carrier is too small to hold anything.";

const HEADER_NONCE: [u8; NONCE_LEN] = [0; NONCE_LEN];

pub fn capacity(slots: usize, bits: u8) -> usize {
    if slots <= OVERHEAD_SLOTS {
        return 0;
    }
    ((slots - OVERHEAD_SLOTS) * bits as usize / 8).saturating_sub(TAG_LEN).min(u32::MAX as usize)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub cipher: CipherId,
    pub bits: u8,
    pub len: u32,
    pub nonce: [u8; NONCE_LEN],
}

impl Header {
    fn encode(&self) -> [u8; HEADER_LEN] {
        let mut b = [0u8; HEADER_LEN];
        b[0] = VERSION;
        b[1] = self.cipher as u8;
        b[2] = self.bits;
        b[4..8].copy_from_slice(&self.len.to_le_bytes());
        b[8..20].copy_from_slice(&self.nonce);
        b
    }

    fn decode(b: &[u8]) -> Result<Self> {
        if b.len() != HEADER_LEN || b[0] != VERSION {
            bail!("This file was made by a newer Z-Stego. Update the app to open it.");
        }
        let cipher = CipherId::from_u8(b[1])?;
        let bits = b[2];
        if !(1..=4).contains(&bits) || b[3] != 0 {
            bail!("The hidden header is not valid.");
        }
        let len = u32::from_le_bytes(b[4..8].try_into().unwrap());
        let mut nonce = [0u8; NONCE_LEN];
        nonce.copy_from_slice(&b[8..20]);
        Ok(Self { cipher, bits, len, nonce })
    }
}

struct Keys {
    header: Key,
    payload: Key,
    order: Key,
}

fn keys(password: &[u8], salt: &[u8], seed: &[u8]) -> Result<Keys> {
    let master = kdf::derive(password, salt, PROFILE_V2)?;
    Ok(Keys {
        header: kdf::subkey(&master, b"zstego/v2/header", b""),
        payload: kdf::subkey(&master, b"zstego/v2/payload", b""),
        order: kdf::subkey(&master, b"zstego/v2/order", seed),
    })
}

fn salt_positions() -> Vec<usize> {
    (0..SALT_SLOTS).collect()
}

pub struct Embedded {
    pub header: Header,
    salt: [u8; SALT_LEN],
    sealed_header: Vec<u8>,
    header_positions: Vec<usize>,
    ciphertext: Vec<u8>,
    payload_positions: Vec<usize>,
}

impl Embedded {
    pub fn stored_bytes(&self) -> usize {
        SALT_LEN + self.sealed_header.len() + self.ciphertext.len()
    }

    pub fn changed_slots(&self) -> usize {
        SALT_SLOTS + self.header_positions.len() + self.payload_positions.len()
    }

    pub fn reads_back_from(&self, carrier: &Carrier) -> bool {
        let needed = self.header_positions.iter().chain(&self.payload_positions).copied().max().unwrap_or(0).max(SALT_SLOTS - 1);
        needed < carrier.slot_count()
            && read_bits(carrier, &salt_positions(), 1, SALT_LEN) == self.salt
            && read_bits(carrier, &self.header_positions, 1, SEALED_HEADER_LEN) == self.sealed_header
            && read_bits(carrier, &self.payload_positions, self.header.bits, self.ciphertext.len()) == self.ciphertext
    }
}

pub fn embed(
    carrier: &mut Carrier,
    password: &[u8],
    seed: &[u8],
    cipher: CipherId,
    bits: u8,
    compressed: &[u8],
    progress: &dyn Fn(Stage),
) -> Result<Embedded> {
    if !(1..=4).contains(&bits) {
        bail!("Depth must be 1 to 4 bits.");
    }
    let slots = carrier.slot_count();
    let room = capacity(slots, bits);
    if compressed.len() > room {
        bail!(
            "The payload needs {} bytes but this carrier holds {} at {} bit{}.",
            compressed.len(),
            room,
            bits,
            if bits == 1 { "" } else { "s" }
        );
    }
    let mut salt = [0u8; SALT_LEN];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    progress(Stage::Key);
    let keys = keys(password, &salt, seed)?;
    progress(Stage::Seal);
    let mut nonce = [0u8; NONCE_LEN];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    let header = Header { cipher, bits, len: compressed.len() as u32, nonce };
    let header_bytes = header.encode();
    let ciphertext = crypto::seal(cipher, &keys.payload, &nonce, &header_bytes, compressed)?;
    let sealed_header = crypto::seal(CipherId::ChaCha, &keys.header, &HEADER_NONCE, &salt, &header_bytes)?;
    progress(Stage::Embed);
    let payload_slots = slots_for(ciphertext.len(), bits);
    let mut order = Order::new(&keys.order, SALT_SLOTS, slots - SALT_SLOTS, HEADER_SLOTS + payload_slots)?;
    let header_positions = order.take(HEADER_SLOTS)?;
    let payload_positions = order.take(payload_slots)?;
    write_bits(carrier, &salt_positions(), 1, &salt);
    write_bits(carrier, &header_positions, 1, &sealed_header);
    write_bits(carrier, &payload_positions, bits, &ciphertext);
    Ok(Embedded { header, salt, sealed_header, header_positions, ciphertext, payload_positions })
}

pub struct Opened {
    pub header: Header,
    pub compressed: Zeroizing<Vec<u8>>,
}

pub fn open(carrier: &Carrier, password: &[u8], seed: &[u8], progress: &dyn Fn(Stage)) -> Result<Opened> {
    let slots = carrier.slot_count();
    if slots <= OVERHEAD_SLOTS {
        bail!(TOO_SMALL);
    }
    let salt = read_bits(carrier, &salt_positions(), 1, SALT_LEN);
    progress(Stage::Key);
    let keys = keys(password, &salt, seed)?;
    progress(Stage::Extract);
    let mut order = Order::new(&keys.order, SALT_SLOTS, slots - SALT_SLOTS, HEADER_SLOTS)?;
    let header_positions = order.take(HEADER_SLOTS)?;
    let sealed = read_bits(carrier, &header_positions, 1, SEALED_HEADER_LEN);
    let header_bytes = crypto::open(CipherId::ChaCha, &keys.header, &HEADER_NONCE, &salt, &sealed).map_err(|_| anyhow!(NOT_FOUND))?;
    let header = Header::decode(&header_bytes)?;
    let len = header.len as usize;
    if len > capacity(slots, header.bits) {
        bail!("The hidden header asks for more data than this file can hold. The file was changed after it was saved.");
    }
    let ct_len = len + TAG_LEN;
    let payload_slots = slots_for(ct_len, header.bits);
    order.reserve(payload_slots);
    let payload_positions = order.take(payload_slots)?;
    let ciphertext = read_bits(carrier, &payload_positions, header.bits, ct_len);
    progress(Stage::Open);
    let compressed = crypto::open(header.cipher, &keys.payload, &header.nonce, &header_bytes, &ciphertext)
        .map_err(|_| anyhow!("The header opened but the payload did not. The file was changed after it was saved."))?;
    Ok(Opened { header, compressed })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formats::{AudioCarrier, ImageCarrier};
    use image::{DynamicImage, RgbImage};

    fn noisy_image(w: u32, h: u32) -> Carrier {
        let mut s = 0x1234_5678u32;
        let img = RgbImage::from_fn(w, h, |_, _| {
            let mut px = [0u8; 3];
            for c in &mut px {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                *c = (s >> 24) as u8;
            }
            image::Rgb(px)
        });
        Carrier::Image(ImageCarrier::from_dynamic(DynamicImage::ImageRgb8(img)))
    }

    fn quiet(_: Stage) {}

    #[test]
    fn header_roundtrip_and_validation() {
        let h = Header { cipher: CipherId::ChaCha, bits: 3, len: 123_456, nonce: [5; NONCE_LEN] };
        let b = h.encode();
        assert_eq!(b[0], VERSION);
        assert_eq!(Header::decode(&b).unwrap(), h);
        let mut newer = b;
        newer[0] = 3;
        assert!(Header::decode(&newer).unwrap_err().to_string().contains("newer"));
        let mut bad_bits = b;
        bad_bits[2] = 9;
        assert!(Header::decode(&bad_bits).is_err());
    }

    #[test]
    fn capacity_accounts_for_salt_header_and_tag() {
        assert_eq!(capacity(OVERHEAD_SLOTS, 4), 0);
        assert_eq!(capacity(OVERHEAD_SLOTS + 800, 1), 100 - TAG_LEN);
        assert_eq!(capacity(OVERHEAD_SLOTS + 800, 3), 300 - TAG_LEN);
        assert_eq!(capacity(10, 4), 0);
    }

    #[test]
    fn roundtrip_with_and_without_seed() {
        for (cipher, bits, seed) in [(CipherId::AesGcm, 1u8, &b""[..]), (CipherId::ChaCha, 3, &b"correct horse"[..])] {
            let mut c = noisy_image(64, 64);
            let data = b"a payload that is long enough to cross many slots".repeat(4);
            let e = embed(&mut c, b"password1", seed, cipher, bits, &data, &quiet).unwrap();
            assert!(e.reads_back_from(&c));
            let o = open(&c, b"password1", seed, &quiet).unwrap();
            assert_eq!(o.header.cipher, cipher);
            assert_eq!(o.header.bits, bits);
            assert_eq!(o.compressed.as_slice(), data.as_slice());
        }
    }

    #[test]
    fn wrong_password_or_seed_finds_nothing() {
        let mut c = noisy_image(48, 48);
        embed(&mut c, b"password1", b"7", CipherId::AesGcm, 2, b"secret", &quiet).unwrap();
        for (pw, seed) in [(&b"password2"[..], &b"7"[..]), (&b"password1"[..], &b""[..]), (&b"password1"[..], &b"8"[..])] {
            let err = open(&c, pw, seed, &quiet).err().unwrap().to_string();
            assert_eq!(err, NOT_FOUND);
        }
    }

    #[test]
    fn no_fixed_signature_in_the_low_bits() {
        let mut a = noisy_image(40, 40);
        let mut b = a.clone();
        embed(&mut a, b"password1", b"", CipherId::AesGcm, 1, b"same payload", &quiet).unwrap();
        embed(&mut b, b"password1", b"", CipherId::AesGcm, 1, b"same payload", &quiet).unwrap();
        let first = |c: &Carrier| read_bits(c, &(0..OVERHEAD_SLOTS).collect::<Vec<_>>(), 1, OVERHEAD_SLOTS / 8);
        let (fa, fb) = (first(&a), first(&b));
        assert_ne!(fa, fb);
        assert!(!fa.windows(6).any(|w| w == b"ZSTEGO"));
    }

    #[test]
    fn tampering_is_detected() {
        let mut c = noisy_image(48, 48);
        let e = embed(&mut c, b"password1", b"", CipherId::ChaCha, 1, b"do not touch", &quiet).unwrap();
        let slot = e.payload_positions[5];
        let v = c.read(slot, 1);
        c.write(slot, 1, v ^ 1);
        let err = open(&c, b"password1", b"", &quiet).err().unwrap().to_string();
        assert!(err.contains("payload did not"), "{err}");
    }

    #[test]
    fn too_large_payload_is_refused_before_any_change() {
        let mut c = noisy_image(16, 16);
        let before = c.clone();
        let room = capacity(c.slot_count(), 1);
        let err = embed(&mut c, b"password1", b"", CipherId::AesGcm, 1, &vec![0u8; room + 1], &quiet).err().unwrap().to_string();
        assert!(err.contains("holds"), "{err}");
        if let (Carrier::Image(x), Carrier::Image(y)) = (&c, &before) {
            assert_eq!(x.data, y.data);
        }
    }

    #[test]
    fn audio_changes_stay_inside_the_low_bits() {
        for bits in 1..=4u8 {
            let original = crate::formats::audio::testing::tone(2, 16, 4000);
            let mut c = Carrier::Audio(original.clone());
            let data = vec![0xA5u8; capacity(c.slot_count(), bits)];
            embed(&mut c, b"password1", b"", CipherId::AesGcm, bits, &data, &quiet).unwrap();
            let Carrier::Audio(after) = &c else { unreachable!() };
            let max = original.samples.iter().zip(&after.samples).map(|(a, b)| (a - b).abs()).max().unwrap();
            assert!(max < (1 << bits), "max change {max} at {bits} bits");
            assert!(max > 0);
            let o = open(&c, b"password1", b"", &quiet).unwrap();
            assert_eq!(o.compressed.as_slice(), data.as_slice());
        }
    }

    #[test]
    fn audio_24_bit_roundtrip() {
        let original: AudioCarrier = crate::formats::audio::testing::tone(1, 24, 6000);
        let mut c = Carrier::Audio(original.clone());
        embed(&mut c, b"password1", b"", CipherId::ChaCha, 2, b"twenty-four bits", &quiet).unwrap();
        let Carrier::Audio(after) = &c else { unreachable!() };
        assert!(original.samples.iter().zip(&after.samples).all(|(a, b)| (a - b).abs() <= 3));
        assert!(after.samples.iter().any(|s| s.abs() > 1 << 16));
        assert_eq!(open(&c, b"password1", b"", &quiet).unwrap().compressed.as_slice(), b"twenty-four bits");
    }
}
