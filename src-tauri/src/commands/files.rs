use rand::RngCore;

#[tauri::command]
pub fn get_file_size(path: String) -> Result<u64, String> {
    std::fs::metadata(&path).map(|m| m.len()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_temp_path(ext: String) -> Result<String, String> {
    if !matches!(ext.as_str(), "png" | "bmp" | "wav") {
        return Err(format!("Unexpected extension {ext}"));
    }
    let mut id = [0u8; 6];
    rand::thread_rng().fill_bytes(&mut id);
    let name: String = id.iter().map(|b| format!("{b:02x}")).collect();
    Ok(std::env::temp_dir().join(format!("zstego-check-{name}.{ext}")).to_string_lossy().into_owned())
}

#[tauri::command]
pub fn remove_temp_file(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    let in_temp = p.parent().map(|d| d == std::env::temp_dir()).unwrap_or(false);
    let ours = p.file_name().and_then(|n| n.to_str()).map(|n| n.starts_with("zstego-check-")).unwrap_or(false);
    if !in_temp || !ours {
        return Err("Only files made by the test bench can be removed.".into());
    }
    match std::fs::remove_file(p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
