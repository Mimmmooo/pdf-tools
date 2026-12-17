//! The title bar in the colours of the theme. Only Linux needs this: there GTK draws the bar
//! inside the app's window, in the colours of the desktop.

/// Colour the title bar. Colours are written as "#rrggbb".
#[cfg(target_os = "linux")]
#[tauri::command]
pub fn set_title_bar(
    window: tauri::WebviewWindow,
    background: String,
    text: String,
) -> Result<(), String> {
    let css = style(&background, &text).ok_or("Expected two colours.")?;
    let handle = window.clone();
    window
        .run_on_main_thread(move || show(&handle, &css))
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub fn set_title_bar() {}

/// Class of the main window, so that the bars of dialogs keep the colours of the desktop.
#[cfg(target_os = "linux")]
const CLASS: &str = "pdf-studio-window";

#[cfg(target_os = "linux")]
fn style(background: &str, text: &str) -> Option<String> {
    let is_color = |value: &str| {
        value.len() == 7
            && value.starts_with('#')
            && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
    };
    (is_color(background) && is_color(text)).then(|| {
        format!(
            ".{CLASS} headerbar, .{CLASS} headerbar:backdrop {{
               background: {background}; color: {text};
               border-color: alpha({text}, 0.12); box-shadow: none; text-shadow: none;
             }}
             .{CLASS} headerbar .title {{ color: {text}; }}
             .{CLASS} headerbar:backdrop .title {{ color: alpha({text}, 0.6); }}
             .{CLASS} headerbar button.titlebutton {{
               color: {text}; -gtk-icon-shadow: none; text-shadow: none;
             }}"
        )
    })
}

#[cfg(target_os = "linux")]
fn show(window: &tauri::WebviewWindow, css: &str) {
    use gtk::prelude::*;
    use std::cell::OnceCell;

    thread_local! {
        static PROVIDER: OnceCell<gtk::CssProvider> = const { OnceCell::new() };
    }
    let Ok(window) = window.gtk_window() else {
        return;
    };
    PROVIDER.with(|provider| {
        let provider = provider.get_or_init(|| {
            let provider = gtk::CssProvider::new();
            window.style_context().add_class(CLASS);
            if let Some(screen) = WidgetExt::screen(&window) {
                gtk::StyleContext::add_provider_for_screen(
                    &screen,
                    &provider,
                    gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
                );
            }
            provider
        });
        if let Err(error) = provider.load_from_data(css.as_bytes()) {
            log::warn!("Could not colour the title bar: {error}");
        }
    });
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::style;

    #[test]
    fn accepts_only_colours() {
        assert!(style("#1d100c", "#FFEFE9").is_some());
        assert!(style("red", "#ffffff").is_none());
        assert!(style("#1d100c", "#fff;}*{").is_none());
    }
}
