use anyhow::{anyhow, bail, Context, Result};
use hound::{SampleFormat, WavReader, WavSpec, WavWriter};
use std::path::Path;
use symphonia::core::audio::{AudioBufferRef, Signal};
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use super::image::display_name;

pub const FLOAT_WAV: &str =
    "This WAV stores 32-bit float samples, which cannot hold hidden bits safely. Export it as 16-bit or 24-bit PCM and try again.";

#[derive(Debug, Clone)]
pub struct AudioCarrier {
    pub channels: u16,
    pub sample_rate: u32,
    pub bits: u16,
    pub samples: Vec<i32>,
}

impl AudioCarrier {
    pub fn load_wav(path: &Path) -> Result<Self> {
        let reader = WavReader::open(path).with_context(|| format!("Could not read the WAV file {}", display_name(path)))?;
        let spec = reader.spec();
        if spec.sample_format == SampleFormat::Float {
            bail!(FLOAT_WAV);
        }
        check_bits(spec.bits_per_sample)?;
        let samples = reader
            .into_samples::<i32>()
            .collect::<std::result::Result<Vec<_>, _>>()
            .with_context(|| format!("{} is damaged or cut short", display_name(path)))?;
        Ok(Self { channels: spec.channels, sample_rate: spec.sample_rate, bits: spec.bits_per_sample, samples })
    }

    pub fn load_flac(path: &Path) -> Result<Self> {
        let file = std::fs::File::open(path).with_context(|| format!("Could not open {}", display_name(path)))?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());
        let mut hint = Hint::new();
        hint.with_extension("flac");
        let probed = symphonia::default::get_probe()
            .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
            .with_context(|| format!("{} is not a FLAC file this app can read", display_name(path)))?;
        let mut format = probed.format;
        let track = format.default_track().ok_or_else(|| anyhow!("{} has no audio track", display_name(path)))?;
        let track_id = track.id;
        let params = track.codec_params.clone();
        let bits = params.bits_per_sample.ok_or_else(|| anyhow!("{} does not state its bit depth", display_name(path)))?;
        check_bits(bits as u16)?;
        let channels = params.channels.map(|c| c.count()).unwrap_or(0);
        if channels == 0 {
            bail!("{} does not state its channel count", display_name(path));
        }
        let sample_rate = params.sample_rate.ok_or_else(|| anyhow!("{} does not state its sample rate", display_name(path)))?;
        let mut decoder = symphonia::default::get_codecs().make(&params, &DecoderOptions::default())?;
        let shift = 32 - bits;
        let mut samples = Vec::new();
        loop {
            let packet = match format.next_packet() {
                Ok(p) => p,
                Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
                Err(e) => return Err(e).with_context(|| format!("{} is damaged", display_name(path))),
            };
            if packet.track_id() != track_id {
                continue;
            }
            let decoded = decoder.decode(&packet).with_context(|| format!("{} is damaged", display_name(path)))?;
            match decoded {
                AudioBufferRef::S32(buf) => {
                    for frame in 0..buf.frames() {
                        for ch in 0..channels {
                            samples.push(buf.chan(ch)[frame] >> shift);
                        }
                    }
                }
                _ => bail!("{} decoded to an unexpected sample type", display_name(path)),
            }
        }
        Ok(Self { channels: channels as u16, sample_rate, bits: bits as u16, samples })
    }

    pub fn save_wav(&self, path: &Path) -> Result<()> {
        let spec = WavSpec {
            channels: self.channels,
            sample_rate: self.sample_rate,
            bits_per_sample: self.bits,
            sample_format: SampleFormat::Int,
        };
        let mut writer = WavWriter::create(path, spec).with_context(|| format!("Could not write {}", display_name(path)))?;
        for &s in &self.samples {
            writer.write_sample(s)?;
        }
        writer.finalize()?;
        Ok(())
    }

    pub fn slot_count(&self) -> usize {
        self.samples.len()
    }

    pub fn frames(&self) -> usize {
        self.samples.len() / self.channels.max(1) as usize
    }

    pub fn full_scale(&self) -> f32 {
        (1i64 << (self.bits - 1)) as f32
    }
}

fn check_bits(bits: u16) -> Result<()> {
    if matches!(bits, 8 | 16 | 24 | 32) {
        Ok(())
    } else {
        bail!("{bits}-bit audio is not supported. Use 8, 16, 24 or 32-bit PCM.")
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;

    pub fn tone(channels: u16, bits: u16, frames: usize) -> AudioCarrier {
        let amp = ((1i64 << (bits - 1)) - 1) as f64 * 0.8;
        let mut samples = Vec::with_capacity(frames * channels as usize);
        for i in 0..frames {
            for ch in 0..channels {
                let t = i as f64 / 44_100.0;
                let v = (t * 2.0 * std::f64::consts::PI * (330.0 + 110.0 * ch as f64)).sin() * amp;
                samples.push(v.round() as i32);
            }
        }
        AudioCarrier { channels, sample_rate: 44_100, bits, samples }
    }

    struct BitWriter {
        out: Vec<u8>,
        acc: u64,
        n: u32,
    }

    impl BitWriter {
        fn new() -> Self {
            Self { out: Vec::new(), acc: 0, n: 0 }
        }
        fn put(&mut self, value: u64, bits: u32) {
            for i in (0..bits).rev() {
                self.acc = (self.acc << 1) | ((value >> i) & 1);
                self.n += 1;
                if self.n == 8 {
                    self.out.push(self.acc as u8);
                    self.acc = 0;
                    self.n = 0;
                }
            }
        }
        fn align(&mut self) {
            while self.n != 0 {
                self.put(0, 1);
            }
        }
    }

    fn crc8(data: &[u8]) -> u8 {
        let mut crc = 0u8;
        for &b in data {
            crc ^= b;
            for _ in 0..8 {
                crc = if crc & 0x80 != 0 { (crc << 1) ^ 0x07 } else { crc << 1 };
            }
        }
        crc
    }

    fn crc16(data: &[u8]) -> u16 {
        let mut crc = 0u16;
        for &b in data {
            crc ^= (b as u16) << 8;
            for _ in 0..8 {
                crc = if crc & 0x8000 != 0 { (crc << 1) ^ 0x8005 } else { crc << 1 };
            }
        }
        crc
    }

    pub fn write_flac(audio: &AudioCarrier, path: &Path) {
        assert!(audio.bits == 16 || audio.bits == 24);
        let block = 1024usize;
        let ch = audio.channels as usize;
        let frames = audio.frames();
        let mut out = b"fLaC".to_vec();
        let mut info = BitWriter::new();
        info.put(1, 1);
        info.put(0, 7);
        info.put(34, 24);
        info.put(block as u64, 16);
        info.put(block as u64, 16);
        info.put(0, 24);
        info.put(0, 24);
        info.put(audio.sample_rate as u64, 20);
        info.put(ch as u64 - 1, 3);
        info.put(audio.bits as u64 - 1, 5);
        info.put(frames as u64, 36);
        info.put(0, 64);
        info.put(0, 64);
        out.extend_from_slice(&info.out);
        let size_code = if audio.bits == 16 { 0b100 } else { 0b110 };
        for (number, start) in (0..frames).step_by(block).enumerate() {
            assert!(number < 128);
            let len = block.min(frames - start);
            let mut w = BitWriter::new();
            w.put(0b11111111111110, 14);
            w.put(0, 1);
            w.put(0, 1);
            w.put(0b0111, 4);
            w.put(0, 4);
            w.put(ch as u64 - 1, 4);
            w.put(size_code, 3);
            w.put(0, 1);
            w.put(number as u64, 8);
            w.put(len as u64 - 1, 16);
            let crc = crc8(&w.out);
            w.put(crc as u64, 8);
            for c in 0..ch {
                w.put(0, 1);
                w.put(0b000001, 6);
                w.put(0, 1);
                for f in start..start + len {
                    let s = audio.samples[f * ch + c];
                    w.put((s as u32 as u64) & ((1u64 << audio.bits) - 1), audio.bits as u32);
                }
            }
            w.align();
            let crc = crc16(&w.out);
            w.put(crc as u64, 16);
            out.extend_from_slice(&w.out);
        }
        std::fs::write(path, out).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::testing::*;
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("zstego-audio-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join(name)
    }

    #[test]
    fn wav_roundtrips_at_every_int_depth() {
        for bits in [8u16, 16, 24, 32] {
            let a = tone(2, bits, 500);
            let path = temp(&format!("d{bits}.wav"));
            a.save_wav(&path).unwrap();
            let b = AudioCarrier::load_wav(&path).unwrap();
            assert_eq!((b.bits, b.channels, b.sample_rate), (bits, 2, 44_100));
            assert_eq!(a.samples, b.samples, "{bits}-bit samples changed on a plain save and load");
        }
    }

    #[test]
    fn float_wav_is_refused_with_a_clear_message() {
        let path = temp("float.wav");
        let spec = WavSpec { channels: 1, sample_rate: 8000, bits_per_sample: 32, sample_format: SampleFormat::Float };
        let mut w = WavWriter::create(&path, spec).unwrap();
        for i in 0..100 {
            w.write_sample(i as f32 / 100.0).unwrap();
        }
        w.finalize().unwrap();
        let err = AudioCarrier::load_wav(&path).unwrap_err().to_string();
        assert!(err.contains("float"), "{err}");
    }

    #[test]
    fn flac_decodes_to_the_exact_samples() {
        for bits in [16u16, 24] {
            let a = tone(2, bits, 3000);
            let path = temp(&format!("t{bits}.flac"));
            write_flac(&a, &path);
            let b = AudioCarrier::load_flac(&path).unwrap();
            assert_eq!((b.bits, b.channels, b.sample_rate), (bits, 2, 44_100));
            assert_eq!(a.samples, b.samples);
        }
    }
}
