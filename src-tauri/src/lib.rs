mod files;
mod fonts;
mod office;
mod updates;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Emitter, Manager};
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

/// Image types that "Images to PDF" accepts.
const IMAGE_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp"];

fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            IMAGE_EXTENSIONS
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(extension))
        })
}

/// Read a document or image chosen in the Open dialog for conversion.
#[tauri::command]
async fn read_document(path: String) -> Result<Response, String> {
    let path = PathBuf::from(path);
    if !office::is_convertible_input(&path) && !is_image(&path) {
        return Err(format!("{} cannot be converted.", path.display()));
    }
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|error| format!("Could not open {}: {error}", path.display()))
}

/// Every font face installed on this computer, for the font menu in Edit mode.
#[tauri::command]
async fn list_fonts() -> Vec<fonts::FontFace> {
    tauri::async_runtime::spawn_blocking(fonts::list_fonts)
        .await
        .unwrap_or_default()
}

/// One installed font face as a standalone font file, to embed in a saved PDF.
#[tauri::command]
async fn read_font(path: String, index: u32) -> Result<Response, String> {
    fonts::read_font(Path::new(&path), index).map(Response::new)
}

/// LibreOffice runs one conversion at a time (it shares one profile folder).
static OFFICE_LOCK: Mutex<()> = Mutex::new(());

fn office_location(app: &tauri::AppHandle) -> Option<PathBuf> {
    let resources = app.path().resource_dir().ok();
    office::find_soffice(resources.as_deref())
}

/// Whether document conversion is available: "bundled", "system", or null.
#[tauri::command]
fn office_status(app: tauri::AppHandle) -> Option<String> {
    let soffice = office_location(&app)?;
    let resources = app.path().resource_dir().ok();
    let bundled = resources.is_some_and(|folder| soffice.starts_with(folder));
    Some(if bundled { "bundled" } else { "system" }.to_string())
}

/// Convert a document with LibreOffice. The file arrives as the raw request body with its
/// name in `x-name` (percent-encoded) and the target format in `x-target`.
#[tauri::command]
async fn office_convert(app: tauri::AppHandle, request: Request<'_>) -> Result<Response, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string)
    };
    let name = header("x-name")
        .and_then(|value| files::percent_decode(&value))
        .ok_or("Missing file name.")?;
    let target_name = header("x-target").ok_or("Missing target format.")?;
    let target = office::target(&target_name).ok_or(format!("Cannot convert to {target_name}."))?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary file contents.".into());
    };
    let bytes = bytes.clone();
    let soffice = office_location(&app).ok_or(
        "The document converter is missing from this copy of PDF Studio. Reinstall PDF Studio \
         from the official download to restore it.",
    )?;
    let profile = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join("libreoffice-profile");

    tauri::async_runtime::spawn_blocking(move || {
        let _guard = OFFICE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let folder = office::scratch_folder("convert").map_err(|error| error.to_string())?;
        let result = (|| {
            let input = folder.join(office::safe_file_name(&name, target.extension));
            if !office::is_convertible_input(&input) {
                return Err(format!("{name} cannot be converted."));
            }
            std::fs::write(&input, &bytes).map_err(|error| error.to_string())?;
            log::info!("Converting {name} to {target_name}");
            let output = office::convert(
                &soffice,
                &input,
                &target,
                &folder.join("out"),
                &profile,
                office::CONVERSION_TIMEOUT,
            )
            .map_err(|error| error.to_string())?;
            std::fs::read(output).map_err(|error| error.to_string())
        })();
        let _ = std::fs::remove_dir_all(&folder);
        result.map(Response::new)
    })
    .await
    .map_err(|error| error.to_string())?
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

/// Menu items the page handles itself; it receives their id in a `menu` event.
const SETTINGS_MENU_ID: &str = "settings";
const UPDATES_MENU_ID: &str = "check-updates";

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
    let settings = MenuItem::with_id(
        handle,
        SETTINGS_MENU_ID,
        "Settings…",
        true,
        Some("CmdOrCtrl+,"),
    )?;
    let updates = MenuItem::with_id(
        handle,
        UPDATES_MENU_ID,
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    let app = Submenu::with_items(
        handle,
        "PDF Studio",
        true,
        &[
            &PredefinedMenuItem::about(handle, None, None)?,
            &updates,
            &PredefinedMenuItem::separator(handle)?,
            &settings,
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::AvailableUpdate::default())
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
            } else if event.id() == SETTINGS_MENU_ID || event.id() == UPDATES_MENU_ID {
                let _ = app.emit("menu", event.id().as_ref());
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_pdf,
            read_document,
            write_file,
            launch_pdf_paths,
            office_status,
            office_convert,
            list_fonts,
            read_font,
            updates::check_for_update,
            updates::download_update,
            updates::install_update,
            updates::restart_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running PDF Studio");
}
