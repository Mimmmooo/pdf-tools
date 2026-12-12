mod files;

use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri_plugin_log::{Target, TargetKind};

/// Header that carries the percent-encoded destination path for `write_file`.
const PATH_HEADER: &str = "x-path";

/// Read a PDF selected by the user and return its raw bytes.
#[tauri::command]
async fn read_pdf(path: String) -> Result<Response, String> {
    let path = PathBuf::from(path);
    files::read_pdf(&path)
        .map(Response::new)
        .map_err(|error| format!("Could not open {}: {error}", path.display()))
}

/// Save raw bytes to the path chosen in the Save dialog, atomically.
#[tauri::command]
async fn write_file(request: Request<'_>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get(PATH_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing destination path.")?;
    let path = files::percent_decode(encoded).ok_or("Invalid destination path.")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary file contents.".into());
    };

    files::write_atomic(PathBuf::from(&path).as_path(), bytes)
        .map_err(|error| format!("Could not save {path}: {error}"))
}

/// PDF paths passed on the command line (for "Open with" and file associations).
#[tauri::command]
fn launch_pdf_paths() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|argument| files::has_pdf_extension(PathBuf::from(argument).as_path()))
        .collect()
}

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
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_pdf,
            write_file,
            launch_pdf_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running PDF Studio");
}
