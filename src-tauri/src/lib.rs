mod commands;
mod crypto;
mod formats;
mod stego;

use commands::{analyze, decode, encode, files};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(decode::RevealState::default())
        .invoke_handler(tauri::generate_handler![
            encode::encode_file,
            decode::decode_file,
            decode::save_revealed,
            decode::forget_revealed,
            analyze::analyze_carrier,
            analyze::read_pixels,
            analyze::read_waveform,
            analyze::compare_audio,
            files::get_file_size,
            files::create_temp_path,
            files::remove_temp_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
