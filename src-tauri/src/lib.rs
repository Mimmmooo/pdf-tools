use tauri::{Manager, WindowEvent};
use tauri_plugin_fs::FsExt;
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
        .plugin(tauri_plugin_fs::init())
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let scope = window.app_handle().fs_scope();
                for path in paths {
                    let is_pdf = path
                        .extension()
                        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"));
                    if is_pdf {
                        if let Err(error) = scope.allow_file(path) {
                            log::warn!("Could not grant access to dropped PDF: {error}");
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running PDF Studio");
}
