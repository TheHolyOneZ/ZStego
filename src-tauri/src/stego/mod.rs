pub mod container;
pub mod legacy;
pub mod order;
pub mod payload;

use crate::formats::Carrier;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Stage {
    Read,
    Key,
    Seal,
    Embed,
    Write,
    Verify,
    Extract,
    Open,
}

pub fn slots_for(len: usize, bits: u8) -> usize {
    (len * 8).div_ceil(bits as usize)
}

pub fn write_bits(carrier: &mut Carrier, positions: &[usize], bits: u8, data: &[u8]) {
    let total = data.len() * 8;
    let mut pos = 0usize;
    for &slot in positions {
        let mut value = 0u32;
        for _ in 0..bits {
            let bit = if pos < total { (data[pos >> 3] >> (7 - (pos & 7))) & 1 } else { 0 };
            value = (value << 1) | bit as u32;
            pos += 1;
        }
        carrier.write(slot, bits, value);
    }
}

pub fn read_bits(carrier: &Carrier, positions: &[usize], bits: u8, len: usize) -> Vec<u8> {
    let total = len * 8;
    let mut out = vec![0u8; len];
    let mut pos = 0usize;
    for &slot in positions {
        if pos >= total {
            break;
        }
        let value = carrier.read(slot, bits);
        for b in (0..bits).rev() {
            if pos < total && (value >> b) & 1 == 1 {
                out[pos >> 3] |= 1 << (7 - (pos & 7));
            }
            pos += 1;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formats::AudioCarrier;

    #[test]
    fn bits_roundtrip_at_every_depth() {
        let data = b"three-bit depth leaves a ragged tail";
        for bits in 1..=4u8 {
            let mut c = Carrier::Audio(AudioCarrier { channels: 1, sample_rate: 8000, bits: 16, samples: vec![1234; 400] });
            let positions: Vec<usize> = (0..slots_for(data.len(), bits)).map(|i| (i * 7) % 400).collect();
            let unique: std::collections::HashSet<_> = positions.iter().collect();
            assert_eq!(unique.len(), positions.len());
            write_bits(&mut c, &positions, bits, data);
            assert_eq!(read_bits(&c, &positions, bits, data.len()), data);
        }
    }
}
