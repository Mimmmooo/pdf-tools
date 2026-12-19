//! PDFs that the system asks the app to open: files given on the command line ("Open with" on
//! Linux and Windows), the same from a second start while the app is running, and files opened
//! from the Finder on a Mac.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use tauri::{AppHandle, Emitter, Manager, State, Url};

use crate::files;

/// Tells the page that PDFs are waiting (see `take_opened_pdfs`).
const EVENT: &str = "pdfs-opened";

/// PDFs the page has not opened yet. They wait here because the page may not be loaded.
#[derive(Default)]
pub struct OpenedPdfs(Mutex<Vec<String>>);

impl OpenedPdfs {
    fn lock(&self) -> MutexGuard<'_, Vec<String>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// Hand the waiting PDFs to the page, each of them once.
#[tauri::command]
pub fn take_opened_pdfs(opened: State<'_, OpenedPdfs>) -> Vec<String> {
    std::mem::take(&mut *opened.lock())
}

/// Open these PDFs in the app, now or as soon as the page is ready.
pub fn open(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    app.state::<OpenedPdfs>()
        .lock()
        .extend(paths.iter().map(|path| path.to_string_lossy().into_owned()));
    let _ = app.emit(EVENT, ());
}

/// Bring the window to the front, for a second start of the app.
#[cfg(not(target_os = "macos"))]
pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The PDFs among command-line arguments (without the program itself). Desktops pass paths or
/// `file://` addresses; a path may be relative to the folder the app was started in.
pub fn pdf_arguments(arguments: impl IntoIterator<Item = String>, folder: &Path) -> Vec<PathBuf> {
    arguments
        .into_iter()
        .map(|argument| {
            url_path(&argument).unwrap_or_else(|| folder.join(PathBuf::from(&argument)))
        })
        .filter(|path| files::has_pdf_extension(path))
        .collect()
}

fn url_path(argument: &str) -> Option<PathBuf> {
    if !argument.starts_with("file:") {
        return None;
    }
    Url::parse(argument).ok()?.to_file_path().ok()
}

/// The files among addresses from the Finder.
#[cfg(target_os = "macos")]
pub fn pdf_urls(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| files::has_pdf_extension(path))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_pdfs_among_arguments() {
        let folder = std::env::temp_dir();
        let absolute = folder.join("a b.PDF");
        let url = Url::from_file_path(&absolute).unwrap().to_string();
        assert!(url.contains("%20"));
        let found = pdf_arguments(
            [
                "notes.pdf".to_string(),
                absolute.to_string_lossy().into_owned(),
                url,
                "--flag".to_string(),
                "picture.png".to_string(),
                "https://example.com/x.pdf.exe".to_string(),
            ],
            &folder,
        );
        assert_eq!(
            found,
            [folder.join("notes.pdf"), absolute.clone(), absolute]
        );
    }
}
