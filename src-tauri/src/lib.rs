mod files;

use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::Manager;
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

/// Menu id of the app's own Quit item (see `app_menu`).
const QUIT_MENU_ID: &str = "quit";

/// The standard macOS menu, except that Quit asks the window to close instead of ending the
/// process. The page then gets a chance to ask about unsaved changes before the app exits.
#[cfg(target_os = "macos")]
fn app_menu(handle: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    let quit = MenuItem::with_id(
        handle,
        QUIT_MENU_ID,
        "Quit PDF Studio",
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let app = Submenu::with_items(
        handle,
        "PDF Studio",
        true,
        &[
            &PredefinedMenuItem::about(handle, None, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::services(handle, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::hide(handle, None)?,
            &PredefinedMenuItem::hide_others(handle, None)?,
            &PredefinedMenuItem::show_all(handle, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &quit,
        ],
    )?;
    let file = Submenu::with_items(
        handle,
        "File",
        true,
        &[&PredefinedMenuItem::close_window(handle, None)?],
    )?;
    let edit = Submenu::with_items(
        handle,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(handle, None)?,
            &PredefinedMenuItem::redo(handle, None)?,
            &PredefinedMenuItem::separator(handle)?,
            &PredefinedMenuItem::cut(handle, None)?,
            &PredefinedMenuItem::copy(handle, None)?,
            &PredefinedMenuItem::paste(handle, None)?,
            &PredefinedMenuItem::select_all(handle, None)?,
        ],
    )?;
    let view = Submenu::with_items(
        handle,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(handle, None)?],
    )?;
    let window = Submenu::with_items(
        handle,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(handle, None)?,
            &PredefinedMenuItem::maximize(handle, None)?,
        ],
    )?;
    Menu::with_items(handle, &[&app, &file, &edit, &view, &window])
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
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            _app.set_menu(app_menu(_app.handle())?)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == QUIT_MENU_ID {
                if let Some(window) = app.get_webview_window("main") {
                    // Goes through the page's close handler, which asks about unsaved changes.
                    let _ = window.close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_pdf,
            write_file,
            launch_pdf_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running PDF Studio");
}
