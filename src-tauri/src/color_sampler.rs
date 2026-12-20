//! Picking a colour from anywhere on the screen. Windows' web view can do this itself; the web
//! view of macOS cannot, so macOS's own sampler is used there.

/// Show the system's colour sampler. Gives "#rrggbb", or nothing when the user pressed Escape.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn pick_screen_color(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    let (send, receive) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || mac::sample(send))
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn pick_screen_color() -> Result<Option<String>, String> {
    Err("This system picks colours in the window.".into())
}

#[cfg(target_os = "macos")]
mod mac {
    use std::sync::mpsc::Sender;

    use block2::RcBlock;
    use objc2_app_kit::{NSColor, NSColorSampler, NSColorSpace};

    pub fn sample(send: Sender<Option<String>>) {
        let chosen = RcBlock::new(move |color: *mut NSColor| {
            // SAFETY: macOS passes a valid colour, or null when the user cancelled.
            let color = unsafe { color.as_ref() };
            let _ = send.send(color.and_then(hex));
        });
        let sampler = NSColorSampler::new();
        // SAFETY: on the main thread; macOS keeps the sampler and the block until it is done.
        unsafe { sampler.showSamplerWithSelectionHandler(&chosen) };
    }

    /// A colour of any screen in the colours of the web and of PDFs (sRGB).
    pub fn hex(color: &NSColor) -> Option<String> {
        let color = color.colorUsingColorSpace(&NSColorSpace::sRGBColorSpace())?;
        let part = |value: f64| (value.clamp(0.0, 1.0) * 255.0).round() as u8;
        Some(format!(
            "#{:02x}{:02x}{:02x}",
            part(color.redComponent()),
            part(color.greenComponent()),
            part(color.blueComponent())
        ))
    }

    #[cfg(test)]
    mod tests {
        use super::hex;
        use objc2_app_kit::NSColor;

        #[test]
        fn writes_colours_as_hex() {
            let color = NSColor::colorWithSRGBRed_green_blue_alpha(1.0, 0.5019607843, 0.0, 1.0);
            assert_eq!(hex(&color).as_deref(), Some("#ff8000"));
        }
    }
}
