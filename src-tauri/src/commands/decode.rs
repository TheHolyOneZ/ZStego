use anyhow::{bail, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::State;
use zeroize::Zeroizing;

use super::encode::normalize_seed;
use crate::formats::Carrier;
use crate::stego::payload::{self, Kind};
use crate::stego::{container, legacy, Stage};

const TEXT_PREVIEW: usize = 64 * 1024;
const IMAGE_PREVIEW: usize = 8 * 1024 * 1024;
const HEX_PREVIEW: usize = 256;

pub struct Revealed {
    pub data: Zeroizing<Vec<u8>>,
}

#[derive(Default)]
pub struct RevealState(pub Mutex<Option<Revealed>>);

#[derive(Deserialize)]
pub struct DecodeRequest {
    pub carrier_path: String,
    pub password: String,
    #[serde(default)]
    pub seed: Option<String>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Preview {
    Text { text: String, truncated: bool },
    Image { mime: String, data: String },
    Hex { hex: String, truncated: bool },
}

#[derive(Debug, Serialize)]
pub struct DecodeResult {
    pub format_version: u8,
    pub cipher: String,
    pub bits: u8,
    pub kind: String,
    pub name: Option<String>,
    pub size: u64,
    pub preview: Preview,
}

#[tauri::command]
pub async fn decode_file(
    request: DecodeRequest,
    on_progress: Channel<Stage>,
    state: State<'_, RevealState>,
) -> Result<DecodeResult, String> {
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let report = |stage: Stage| {
            let _ = on_progress.send(stage);
        };
        decode(request, &report).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let (result, revealed) = outcome;
    *state.0.lock().map_err(|e| e.to_string())? = Some(revealed);
    Ok(result)
}

#[tauri::command]
pub fn save_revealed(path: String, state: State<'_, RevealState>) -> Result<u64, String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let revealed = guard.as_ref().ok_or("Nothing is revealed right now. Decode a file first.")?;
    std::fs::write(&path, revealed.data.as_slice()).map_err(|e| format!("Could not write {path}: {e}"))?;
    Ok(revealed.data.len() as u64)
}

#[tauri::command]
pub fn forget_revealed(state: State<'_, RevealState>) {
    if let Ok(mut guard) = state.0.lock() {
        *guard = None;
    }
}

pub fn decode(mut request: DecodeRequest, progress: &dyn Fn(Stage)) -> Result<(DecodeResult, Revealed)> {
    let password = Zeroizing::new(std::mem::take(&mut request.password));
    if password.is_empty() {
        bail!("Enter the password.");
    }
    let seed = normalize_seed(request.seed.take())?;
    progress(Stage::Read);
    let (_, carrier) = Carrier::load(Path::new(&request.carrier_path))?;

    if let Some(header) = legacy::peek(&carrier, &seed) {
        progress(Stage::Key);
        let (_, data) = legacy::open(&carrier, &password, &seed)?;
        let revealed = Revealed { data };
        let kind = if std::str::from_utf8(&revealed.data).is_ok() { "text" } else { "file" };
        let result = DecodeResult {
            format_version: 1,
            cipher: header.cipher.id().into(),
            bits: header.bits,
            kind: kind.into(),
            name: None,
            size: revealed.data.len() as u64,
            preview: preview(None, &revealed.data, kind == "text"),
        };
        return Ok((result, revealed));
    }

    let opened = container::open(&carrier, password.as_bytes(), seed.as_bytes(), progress)?;
    let packed = payload::decompress(&opened.compressed)?;
    let unpacked = payload::unpack(&packed)?;
    let is_text = unpacked.kind == Kind::Text;
    let result = DecodeResult {
        format_version: container::VERSION,
        cipher: opened.header.cipher.id().into(),
        bits: opened.header.bits,
        kind: if is_text { "text" } else { "file" }.into(),
        size: unpacked.data.len() as u64,
        preview: preview(unpacked.name.as_deref(), &unpacked.data, is_text),
        name: unpacked.name,
    };
    Ok((result, Revealed { data: unpacked.data }))
}

fn image_mime(name: Option<&str>) -> Option<&'static str> {
    let ext = name?.rsplit('.').next()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return None,
    })
}

fn preview(name: Option<&str>, data: &[u8], is_text: bool) -> Preview {
    if let Some(mime) = image_mime(name) {
        if data.len() <= IMAGE_PREVIEW {
            return Preview::Image { mime: mime.into(), data: B64.encode(data) };
        }
    }
    let head = &data[..data.len().min(TEXT_PREVIEW)];
    let text = match std::str::from_utf8(head) {
        Ok(t) => Some(t),
        Err(e) if e.error_len().is_none() && data.len() > TEXT_PREVIEW => std::str::from_utf8(&head[..e.valid_up_to()]).ok(),
        Err(_) => None,
    };
    if let Some(text) = text.filter(|t| is_text || !t.chars().any(|c| c.is_control() && !c.is_whitespace())) {
        return Preview::Text { text: text.to_string(), truncated: data.len() > text.len() };
    }
    let hex = data[..data.len().min(HEX_PREVIEW)].iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(" ");
    Preview::Hex { hex, truncated: data.len() > HEX_PREVIEW }
}
