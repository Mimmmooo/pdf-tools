use tauri_plugin_log::{Target, TargetKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let log_plugin = tauri_plugin_log::Builder::new()
        .level(log::LevelFilter::Info)
        .targets([Target::new(TargetKind::LogDir {
            file_name: Some("pdf-studio".into()),
        })])
        .build();

    tauri::Builder::default()
        .plugin(log_plugin)
        .run(tauri::generate_context!())
        .expect("error while running PDF Studio");
}
