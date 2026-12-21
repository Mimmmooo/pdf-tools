mod added_fonts;
mod app_icon;
mod color_sampler;
mod converter;
mod dictionary;
mod files;
mod fonts;
#[cfg(target_os = "linux")]
mod launcher;
mod links;
mod office;
mod opened;
mod print;
mod system;
mod title_bar;
mod uninstall;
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

/// Whether a file is already at the path, for the Save dialog (see `saveBytes` in platform.ts).
#[tauri::command]
fn file_exists(path: String) -> bool {
    Path::new(&path).exists()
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
const IMAGE_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "jpe", "jfif", "png", "apng", "webp", "gif", "bmp", "dib", "tif", "tiff",
    "heic", "heif", "hif", "avif", "jxl", "jp2", "j2k", "jpf", "jpx", "j2c", "jpc", "svg", "svgz",
    "ico", "cur", "psd", "psb", "tga", "pbm", "pgm", "ppm", "pnm", "pam", "qoi", "pcx", "dng",
    "cr2", "cr3", "nef", "nrw", "arw", "sr2", "orf", "rw2", "raf", "pef", "srw",
];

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

/// Folder of the converter the user added from inside the app.
fn downloaded_converter(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|folder| converter::folder(&folder))
        .map_err(|error| error.to_string())
}

fn office_location(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut folders = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        folders.push(resources.join("libreoffice"));
    }
    if cfg!(target_os = "macos") {
        folders.push(PathBuf::from(office::SHARED_CONVERTER));
    }
    folders.extend(downloaded_converter(app));
    office::find_soffice(&folders)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ConverterStatus {
    /// "included" (from the installer), "downloaded" (added in the app), "system", or null.
    source: Option<&'static str>,
    /// Size of the download in bytes, or null when it cannot be added from inside the app.
    download_size: Option<u64>,
}

/// Whether document conversion is available, and whether it can be added.
#[tauri::command]
async fn converter_status(app: tauri::AppHandle) -> ConverterStatus {
    let source = office_location(&app).map(|soffice| {
        let inside = |folder: Option<PathBuf>| folder.is_some_and(|path| soffice.starts_with(path));
        if inside(downloaded_converter(&app).ok()) {
            "downloaded"
        } else if soffice.starts_with(office::SHARED_CONVERTER)
            || inside(app.path().resource_dir().ok())
        {
            "included"
        } else {
            "system"
        }
    });
    ConverterStatus {
        source,
        download_size: converter::download_size(),
    }
}

/// Download LibreOffice and add it to the app. Fails with "cancelled" when the user stops it.
#[tauri::command]
async fn install_converter(
    app: tauri::AppHandle,
    on_progress: tauri::ipc::Channel<converter::Progress>,
) -> Result<(), String> {
    let destination = downloaded_converter(&app)?;
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("converter");
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<converter::Installation>()
            .run(&destination, &cache, |progress| {
                let _ = on_progress.send(progress);
            })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn cancel_converter_install(installation: tauri::State<'_, converter::Installation>) {
    installation.cancel();
}

/// Delete the converter that was added in the app. One from the installer is left alone.
#[tauri::command]
async fn remove_converter(app: tauri::AppHandle) -> Result<(), String> {
    let folder = downloaded_converter(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        // Wait for a running conversion to finish.
        let _guard = OFFICE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        std::fs::remove_dir_all(folder)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| format!("LibreOffice could not be removed: {error}"))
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
    let soffice = office_location(&app)
        .ok_or("This conversion needs LibreOffice. Install it from the Convert screen.")?;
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

    let builder = tauri::Builder::default();
    // Must be the first plugin. Opening a PDF while the app is running adds it to that window;
    // macOS does this by itself.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(
        |app, arguments, folder| {
            let arguments = arguments.into_iter().skip(1);
            opened::open(app, opened::pdf_arguments(arguments, Path::new(&folder)));
            opened::show_window(app);
        },
    ));
    builder
        .plugin(log_plugin)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::AvailableUpdate::default())
        .manage(converter::Installation::default())
        .manage(opened::OpenedPdfs::default())
        .setup(|app| {
            if let Ok(resources) = app.path().resource_dir() {
                fonts::set_bundled_dir(resources.join("fonts"));
            }
            if let Ok(added) = added_fonts::folder(app.handle()) {
                fonts::set_added_dir(added);
            }
            let folder = std::env::current_dir().unwrap_or_default();
            let arguments = std::env::args().skip(1);
            opened::open(app.handle(), opened::pdf_arguments(arguments, &folder));
            #[cfg(target_os = "macos")]
            {
                app.set_menu(app_menu(app.handle())?)?;
                uninstall::remove_old_uninstaller(app.handle());
            }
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
            file_exists,
            opened::take_opened_pdfs,
            dictionary::read_dictionary,
            converter_status,
            install_converter,
            cancel_converter_install,
            remove_converter,
            office_convert,
            app_icon::set_app_icon,
            app_icon::icon_locked,
            app_icon::unlock_icon,
            print::print_window,
            print::print_pdf,
            title_bar::set_title_bar,
            links::open_link,
            links::open_web_link,
            uninstall::can_uninstall,
            uninstall::start_uninstall,
            list_fonts,
            read_font,
            added_fonts::add_font,
            color_sampler::pick_screen_color,
            updates::check_for_update,
            updates::download_update,
            updates::install_update,
            updates::restart_app
        ])
        .build(tauri::generate_context!())
        .expect("error while running PDF Studio")
        .run(|app, event| match event {
            // A download must not go on after the app has quit.
            tauri::RunEvent::Exit => app.state::<converter::Installation>().cancel(),
            // A PDF opened from the Finder, also when that starts the app.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => opened::open(app, opened::pdf_urls(&urls)),
            _ => {}
        });
}
