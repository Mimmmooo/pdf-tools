//! The app icon in the Dock or taskbar, drawn in the colours of the chosen theme.

use tauri::ipc::{InvokeBody, Request};
use tauri::AppHandle;

/// Show a PNG as the app's icon while it runs. The icon of the closed app does not change.
#[tauri::command]
pub fn set_app_icon(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(png) = request.body() else {
        return Err("Expected a picture.".into());
    };
    let png = png.clone();
    let handle = app.clone();
    app.run_on_main_thread(move || show(&handle, &png))
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn show(_app: &AppHandle, png: &[u8]) {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    let Some(main_thread) = MainThreadMarker::new() else {
        return;
    };
    if let Some(image) = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png)) {
        // SAFETY: called on the main thread with a valid image.
        unsafe {
            NSApplication::sharedApplication(main_thread).setApplicationIconImage(Some(&image))
        };
    }
}

#[cfg(not(target_os = "macos"))]
fn show(app: &AppHandle, png: &[u8]) {
    use tauri::Manager;

    if let (Some(window), Ok(icon)) = (
        app.get_webview_window("main"),
        tauri::image::Image::from_bytes(png),
    ) {
        let _ = window.set_icon(icon);
    }
}
