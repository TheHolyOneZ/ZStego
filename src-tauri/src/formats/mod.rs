pub mod audio;
pub mod image;

use anyhow::{bail, Result};
use std::path::Path;

pub use self::audio::AudioCarrier;
pub use self::image::ImageCarrier;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CarrierFormat {
    Png,
    Bmp,
    Jpeg,
    Wav,
    Flac,
}

impl CarrierFormat {
    pub fn detect(path: &Path) -> Result<Self> {
        let ext = extension(path);
        match ext.as_str() {
            "png" => Ok(Self::Png),
            "bmp" => Ok(Self::Bmp),
            "jpg" | "jpeg" => Ok(Self::Jpeg),
            "wav" => Ok(Self::Wav),
            "flac" => Ok(Self::Flac),
            "mp3" | "ogg" | "m4a" | "aac" | "opus" => {
                bail!("{} is a lossy audio format and cannot keep hidden bits. Convert it to WAV or FLAC first.", ext.to_uppercase())
            }
            "webp" | "gif" | "tif" | "tiff" | "heic" | "avif" => {
                bail!("{} images are not supported as carriers. Use PNG, BMP or JPEG.", ext.to_uppercase())
            }
            "" => bail!("The file has no extension, so its type is unknown. Use PNG, BMP, JPEG, WAV or FLAC."),
            other => bail!(".{other} files cannot be carriers. Use PNG, BMP, JPEG, WAV or FLAC."),
        }
    }

    pub fn is_image(self) -> bool {
        matches!(self, Self::Png | Self::Bmp | Self::Jpeg)
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Bmp => "bmp",
            Self::Jpeg => "jpeg",
            Self::Wav => "wav",
            Self::Flac => "flac",
        }
    }
}

pub fn extension(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default()
}

#[derive(Debug, Clone)]
pub enum Carrier {
    Image(ImageCarrier),
    Audio(AudioCarrier),
}

impl Carrier {
    pub fn load(path: &Path) -> Result<(CarrierFormat, Self)> {
        let format = CarrierFormat::detect(path)?;
        let carrier = match format {
            CarrierFormat::Png | CarrierFormat::Bmp | CarrierFormat::Jpeg => Self::Image(ImageCarrier::load(path)?),
            CarrierFormat::Wav => Self::Audio(AudioCarrier::load_wav(path)?),
            CarrierFormat::Flac => Self::Audio(AudioCarrier::load_flac(path)?),
        };
        Ok((format, carrier))
    }

    pub fn slot_count(&self) -> usize {
        match self {
            Self::Image(c) => c.slot_count(),
            Self::Audio(c) => c.slot_count(),
        }
    }

    #[inline]
    pub fn read(&self, slot: usize, bits: u8) -> u32 {
        let mask = (1u32 << bits) - 1;
        match self {
            Self::Image(c) => c.data[c.byte_index(slot)] as u32 & mask,
            Self::Audio(c) => c.samples[slot] as u32 & mask,
        }
    }

    #[inline]
    pub fn write(&mut self, slot: usize, bits: u8, value: u32) {
        let mask = (1u32 << bits) - 1;
        match self {
            Self::Image(c) => {
                let i = c.byte_index(slot);
                c.data[i] = (c.data[i] & !(mask as u8)) | (value & mask) as u8;
            }
            Self::Audio(c) => {
                let s = &mut c.samples[slot];
                *s = (*s & !(mask as i32)) | (value & mask) as i32;
            }
        }
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        let ext = extension(path);
        match (self, ext.as_str()) {
            (Self::Image(c), "png") => c.save(path, ::image::ImageFormat::Png),
            (Self::Image(c), "bmp") => c.save(path, ::image::ImageFormat::Bmp),
            (Self::Audio(c), "wav") => c.save_wav(path),
            (Self::Image(_), _) => bail!("Save an image carrier as .png or .bmp. Other formats would lose the hidden bits."),
            (Self::Audio(_), _) => bail!("Save an audio carrier as .wav. Other formats would lose the hidden bits."),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_supported_and_refuses_lossy() {
        assert_eq!(CarrierFormat::detect(Path::new("a/B.PNG")).unwrap(), CarrierFormat::Png);
        assert_eq!(CarrierFormat::detect(Path::new("x.jpeg")).unwrap(), CarrierFormat::Jpeg);
        assert_eq!(CarrierFormat::detect(Path::new("x.flac")).unwrap(), CarrierFormat::Flac);
        let mp3 = CarrierFormat::detect(Path::new("song.mp3")).unwrap_err().to_string();
        assert!(mp3.contains("lossy"), "{mp3}");
        assert!(CarrierFormat::detect(Path::new("noext")).is_err());
    }

    #[test]
    fn audio_writes_touch_only_the_low_bits() {
        let mut c =
            Carrier::Audio(AudioCarrier { channels: 1, sample_rate: 8000, bits: 16, samples: vec![-32768, -1, 0, 1, 32767, -12345] });
        let before = match &c {
            Carrier::Audio(a) => a.samples.clone(),
            _ => unreachable!(),
        };
        for bits in 1..=4u8 {
            for slot in 0..6 {
                c.write(slot, bits, 0b1010 & ((1 << bits) - 1));
                assert_eq!(c.read(slot, bits), 0b1010 & ((1 << bits) - 1));
            }
            if let Carrier::Audio(a) = &c {
                for (x, y) in before.iter().zip(&a.samples) {
                    assert!((x - y).abs() < (1 << bits), "{x} -> {y} at {bits} bits");
                    assert!((-32768..=32767).contains(y));
                }
            }
        }
    }
}
