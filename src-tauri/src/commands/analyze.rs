use anyhow::{bail, Result};
use serde::Serialize;
use std::path::Path;
use tauri::ipc::Response;

use crate::formats::{Carrier, CarrierFormat};
use crate::stego::{container, legacy};

#[derive(Debug, Serialize)]
pub struct LegacyPeek {
    pub cipher: String,
    pub bits: u8,
    pub payload_bytes: u64,
}

#[derive(Debug, Serialize)]
pub struct CarrierInfo {
    pub kind: String,
    pub format: String,
    pub file_bytes: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub layout: Option<String>,
    pub sample_rate: Option<u32>,
    pub channels: Option<u16>,
    pub bits_per_sample: Option<u16>,
    pub frames: Option<u64>,
    pub slots: u64,
    pub capacity: [u64; 4],
    pub legacy: Option<LegacyPeek>,
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || f().map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn analyze_carrier(path: String) -> Result<CarrierInfo, String> {
    blocking(move || analyze(Path::new(&path))).await
}

pub fn analyze(path: &Path) -> Result<CarrierInfo> {
    let (format, carrier) = Carrier::load(path)?;
    let file_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let slots = carrier.slot_count();
    let capacity = [1u8, 2, 3, 4].map(|b| container::capacity(slots, b) as u64);
    let legacy =
        legacy::peek(&carrier, "").map(|h| LegacyPeek { cipher: h.cipher.id().into(), bits: h.bits, payload_bytes: h.payload_size });
    let mut info = CarrierInfo {
        kind: if format.is_image() { "image" } else { "audio" }.into(),
        format: format.id().into(),
        file_bytes,
        width: None,
        height: None,
        layout: None,
        sample_rate: None,
        channels: None,
        bits_per_sample: None,
        frames: None,
        slots: slots as u64,
        capacity,
        legacy,
    };
    match &carrier {
        Carrier::Image(img) => {
            info.width = Some(img.width);
            info.height = Some(img.height);
            info.layout = Some(img.layout.name().into());
        }
        Carrier::Audio(a) => {
            info.sample_rate = Some(a.sample_rate);
            info.channels = Some(a.channels);
            info.bits_per_sample = Some(a.bits);
            info.frames = Some(a.frames() as u64);
        }
    }
    Ok(info)
}

#[tauri::command]
pub async fn read_pixels(path: String) -> Result<Response, String> {
    let bytes = blocking(move || pixels(Path::new(&path))).await?;
    Ok(Response::new(bytes))
}

pub fn pixels(path: &Path) -> Result<Vec<u8>> {
    if !CarrierFormat::detect(path)?.is_image() {
        bail!("This is not an image.");
    }
    let (_, carrier) = Carrier::load(path)?;
    let Carrier::Image(img) = carrier else { bail!("This is not an image.") };
    let rgba = img.to_rgba();
    let mut out = Vec::with_capacity(8 + rgba.len());
    out.extend_from_slice(&img.width.to_le_bytes());
    out.extend_from_slice(&img.height.to_le_bytes());
    out.extend_from_slice(&rgba);
    Ok(out)
}

#[derive(Debug, Serialize)]
pub struct Waveform {
    pub frames: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub peaks: Vec<[f32; 2]>,
}

#[tauri::command]
pub async fn read_waveform(path: String, buckets: u32) -> Result<Waveform, String> {
    blocking(move || waveform(Path::new(&path), buckets as usize)).await
}

pub fn waveform(path: &Path, buckets: usize) -> Result<Waveform> {
    let (_, carrier) = Carrier::load(path)?;
    let Carrier::Audio(a) = carrier else { bail!("This is not an audio file.") };
    let buckets = buckets.clamp(16, 4096);
    let frames = a.frames();
    let ch = a.channels.max(1) as usize;
    let scale = a.full_scale();
    let mut peaks = vec![[0f32, 0f32]; buckets.min(frames.max(1))];
    let n = peaks.len();
    for f in 0..frames {
        let b = f * n / frames.max(1);
        for c in 0..ch {
            let v = a.samples[f * ch + c] as f32 / scale;
            let p = &mut peaks[b];
            p[0] = p[0].min(v);
            p[1] = p[1].max(v);
        }
    }
    Ok(Waveform { frames: frames as u64, sample_rate: a.sample_rate, channels: a.channels, peaks })
}

#[derive(Debug, Serialize)]
pub struct AudioDiff {
    pub frames: u64,
    pub samples: u64,
    pub changed: u64,
    pub max_change: u32,
    pub buckets: Vec<u32>,
}

#[tauri::command]
pub async fn compare_audio(original: String, other: String, buckets: u32) -> Result<AudioDiff, String> {
    blocking(move || audio_diff(Path::new(&original), Path::new(&other), buckets as usize)).await
}

pub fn audio_diff(a: &Path, b: &Path, buckets: usize) -> Result<AudioDiff> {
    let (_, ca) = Carrier::load(a)?;
    let (_, cb) = Carrier::load(b)?;
    let (Carrier::Audio(x), Carrier::Audio(y)) = (ca, cb) else { bail!("Pick two audio files to compare.") };
    if x.channels != y.channels || x.samples.len() != y.samples.len() {
        bail!("These two files have a different length or channel count, so they are not the same recording.");
    }
    let frames = x.frames();
    let ch = x.channels.max(1) as usize;
    let n = buckets.clamp(16, 4096).min(frames.max(1));
    let mut out = vec![0u32; n];
    let mut changed = 0u64;
    let mut max_change = 0u32;
    for (i, (p, q)) in x.samples.iter().zip(&y.samples).enumerate() {
        let d = (*p as i64 - *q as i64).unsigned_abs() as u32;
        if d > 0 {
            changed += 1;
            max_change = max_change.max(d);
            let bucket = (i / ch) * n / frames.max(1);
            out[bucket] = out[bucket].max(d);
        }
    }
    Ok(AudioDiff { frames: frames as u64, samples: x.samples.len() as u64, changed, max_change, buckets: out })
}
