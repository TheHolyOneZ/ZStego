use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::ipc::Channel;
use zeroize::Zeroizing;

use crate::crypto::CipherId;
use crate::formats::{extension, Carrier, CarrierFormat};
use crate::stego::payload::{self, Kind, MAX_PAYLOAD};
use crate::stego::{container, Stage};

pub const MIN_PASSWORD: usize = 8;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PayloadSource {
    File { path: String },
    Text { text: String },
}

#[derive(Deserialize)]
pub struct EncodeRequest {
    pub carrier_path: String,
    pub output_path: String,
    pub payload: PayloadSource,
    pub cipher: String,
    pub password: String,
    pub bits: u8,
    #[serde(default)]
    pub seed: Option<String>,
    #[serde(default)]
    pub algorithm: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct EncodeResult {
    pub output_path: String,
    pub payload_bytes: u64,
    pub stored_bytes: u64,
    pub capacity_bytes: u64,
    pub used_pct: f64,
    pub output_bytes: u64,
    pub changed_slots: u64,
    pub total_slots: u64,
    pub cipher: String,
    pub bits: u8,
}

#[tauri::command]
pub async fn encode_file(request: EncodeRequest, on_progress: Channel<Stage>) -> Result<EncodeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let report = |stage: Stage| {
            let _ = on_progress.send(stage);
        };
        encode(request, &report).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn normalize_seed(seed: Option<String>) -> Result<Zeroizing<String>> {
    let seed = Zeroizing::new(seed.unwrap_or_default());
    if seed.chars().count() > 128 {
        bail!("The shuffle seed is longer than 128 characters.");
    }
    if seed.chars().any(char::is_control) {
        bail!("The shuffle seed contains a control character.");
    }
    Ok(Zeroizing::new(seed.trim().to_string()))
}

pub fn check_output(format: CarrierFormat, carrier: &Path, output: &Path) -> Result<()> {
    let ext = extension(output);
    let ok = if format.is_image() { matches!(ext.as_str(), "png" | "bmp") } else { ext == "wav" };
    if !ok {
        if format.is_image() {
            bail!("Save an image carrier as .png or .bmp. Other formats would lose the hidden bits.");
        }
        bail!("Save an audio carrier as .wav. Other formats would lose the hidden bits.");
    }
    if let (Ok(a), Ok(b)) = (std::fs::canonicalize(carrier), std::fs::canonicalize(output)) {
        if a == b {
            bail!("Pick a different name. Saving over the carrier would replace your original.");
        }
    }
    Ok(())
}

pub fn encode(mut request: EncodeRequest, progress: &dyn Fn(Stage)) -> Result<EncodeResult> {
    let password = Zeroizing::new(std::mem::take(&mut request.password));
    if let Some(algo) = request.algorithm.as_deref() {
        if algo != "lsb" {
            bail!("Only LSB embedding is available. \"{algo}\" is not supported.");
        }
    }
    if password.chars().count() < MIN_PASSWORD {
        bail!("Use a password of at least {MIN_PASSWORD} characters.");
    }
    if !(1..=4).contains(&request.bits) {
        bail!("Depth must be 1 to 4 bits.");
    }
    let cipher = CipherId::parse(&request.cipher)?;
    let seed = normalize_seed(request.seed.take())?;
    let carrier_path = Path::new(&request.carrier_path);
    let output_path = Path::new(&request.output_path);
    let format = CarrierFormat::detect(carrier_path)?;
    check_output(format, carrier_path, output_path)?;

    progress(Stage::Read);
    let (_, mut carrier) = Carrier::load(carrier_path)?;
    let (packed, payload_bytes) = match &request.payload {
        PayloadSource::File { path } => {
            let p = Path::new(path);
            let size = std::fs::metadata(p).with_context(|| format!("Could not read the payload {path}"))?.len();
            if size as usize > MAX_PAYLOAD {
                bail!("The payload is larger than 1 GiB, which no carrier can hold.");
            }
            let data = Zeroizing::new(std::fs::read(p).with_context(|| format!("Could not read the payload {path}"))?);
            let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            (payload::pack(Kind::File, &name, &data)?, size)
        }
        PayloadSource::Text { text } => {
            if text.is_empty() {
                bail!("The message is empty.");
            }
            (payload::pack(Kind::Text, "", text.as_bytes())?, text.len() as u64)
        }
    };
    if let PayloadSource::Text { text } = &mut request.payload {
        zeroize::Zeroize::zeroize(text);
    }
    let compressed = payload::compress(&packed)?;
    drop(packed);
    let slots = carrier.slot_count();
    let room = container::capacity(slots, request.bits);
    if compressed.len() > room {
        bail!(
            "This needs {} after compression, but the carrier holds {} at {} bit{}. Raise the depth or pick a larger carrier.",
            human(compressed.len() as u64),
            human(room as u64),
            request.bits,
            if request.bits == 1 { "" } else { "s" }
        );
    }

    let embedded = container::embed(&mut carrier, password.as_bytes(), seed.as_bytes(), cipher, request.bits, &compressed, progress)?;

    progress(Stage::Write);
    carrier.save(output_path)?;
    drop(carrier);

    progress(Stage::Verify);
    let readback = Carrier::load(output_path).map(|(_, c)| embedded.reads_back_from(&c)).unwrap_or(false);
    if !readback {
        let _ = std::fs::remove_file(output_path);
        bail!("The saved file did not read back the same, so it was removed. Try saving as PNG or WAV.");
    }
    let output_bytes = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(EncodeResult {
        output_path: request.output_path.clone(),
        payload_bytes,
        stored_bytes: embedded.stored_bytes() as u64,
        capacity_bytes: room as u64,
        used_pct: compressed.len() as f64 / room.max(1) as f64 * 100.0,
        output_bytes,
        changed_slots: embedded.changed_slots() as u64,
        total_slots: slots as u64,
        cipher: cipher.id().into(),
        bits: request.bits,
    })
}

pub fn human(bytes: u64) -> String {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut v = bytes as f64;
    let mut i = 0;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{bytes} B")
    } else {
        format!("{:.1} {}", v, UNITS[i])
    }
}
