//! The app icon in the colours of the chosen theme: in the Dock or taskbar, and on a Mac also in
//! Finder, Launchpad and the Dock while the app is closed.

use tauri::ipc::{InvokeBody, Request};
use tauri::AppHandle;

/// Header sent when the theme's icon is the app's normal one.
#[cfg(not(target_os = "windows"))]
const STANDARD_HEADER: &str = "x-standard-icon";

/// Show a PNG as the app's icon. On Windows this lasts while the app runs; Macs and Linux
/// desktops keep it until the theme changes.
#[tauri::command]
pub fn set_app_icon(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(png) = request.body() else {
        return Err("Expected a picture.".into());
    };
    #[cfg(not(target_os = "windows"))]
    let standard = request.headers().contains_key(STANDARD_HEADER);
    #[cfg(target_os = "linux")]
    if let Err(error) = crate::launcher::set_icon((!standard).then_some(png.as_slice())) {
        log::warn!("Could not change the icon in the dock: {error}");
    }
    let png = png.clone();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        show(&handle, &png);
        #[cfg(target_os = "macos")]
        bundle::keep(&handle, (!standard).then_some(png.as_slice()));
    })
    .map_err(|error| error.to_string())
}

/// Whether macOS does not let the app keep the icon, because the app belongs to the system.
#[tauri::command]
pub fn icon_locked() -> bool {
    #[cfg(target_os = "macos")]
    return bundle::path().is_some_and(|app| !bundle::can_change(&app));
    #[cfg(not(target_os = "macos"))]
    false
}

/// Let the app change its own icon. macOS asks for an administrator's password.
#[tauri::command]
pub async fn unlock_icon() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(bundle::unlock)
        .await
        .map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "macos"))]
    Ok(())
}

#[cfg(target_os = "macos")]
fn show(_app: &AppHandle, png: &[u8]) {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSApplication;

    let Some(main_thread) = MainThreadMarker::new() else {
        return;
    };
    if let Some(image) = bundle::image(png) {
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

/// The icon of the `.app` itself. macOS stores a custom one in a file named "Icon\r" inside it.
#[cfg(target_os = "macos")]
pub mod bundle {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use objc2::rc::Retained;
    use objc2::AnyThread;
    use objc2_app_kit::{NSImage, NSWorkspace, NSWorkspaceIconCreationOptions};
    use objc2_foundation::{NSData, NSString};
    use tauri::{AppHandle, Manager};

    /// Lets administrators give the app "$1" an icon. The installer makes the system its owner,
    /// so that it cannot be deleted or replaced by accident, and these rights keep it that way:
    /// they allow adding a file next to its contents and taking away the files added like that.
    /// `packaging/macos/scripts/postinstall` does the same.
    pub const ALLOW_ICON: &str = r#"/bin/chmod +a "group:admin allow add_file,writeattr,writeextattr" "$1"
/bin/chmod +a "group:admin allow delete,file_inherit,only_inherit" "$1""#;

    pub fn path() -> Option<PathBuf> {
        let executable = std::env::current_exe().ok()?;
        executable
            .ancestors()
            .find(|path| path.extension().is_some_and(|extension| extension == "app"))
            .map(Path::to_path_buf)
    }

    pub fn image(png: &[u8]) -> Option<Retained<NSImage>> {
        NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png))
    }

    /// Whether files can be added to the app, which its icon needs.
    pub fn can_change(app: &Path) -> bool {
        let trial = app.join(format!(".icon-{}", std::process::id()));
        fs::write(&trial, "").is_ok() && fs::remove_file(&trial).is_ok()
    }

    /// Give the app this icon for good, or its own one again when there is none.
    pub fn keep(handle: &AppHandle, png: Option<&[u8]>) {
        let (Some(app), Ok(folder)) = (path(), handle.path().app_local_data_dir()) else {
            return;
        };
        // The icon that the app has now, to change it only when the theme did.
        let note = folder.join("app-icon.png");
        let current = app.join("Icon\r").exists().then(|| fs::read(&note).ok());
        let unchanged = match (&current, png) {
            (None, None) => true,
            (Some(Some(current)), Some(png)) => current == png,
            _ => false,
        };
        if unchanged || !can_change(&app) {
            return;
        }
        if !set(&app, png) {
            log::warn!("Could not change the icon in Finder");
            return;
        }
        let noted = match png {
            Some(png) => fs::create_dir_all(&folder).and_then(|()| fs::write(&note, png)),
            None => fs::remove_file(&note),
        };
        if let Err(error) = noted {
            log::warn!("Could not note the icon: {error}");
        }
    }

    fn set(app: &Path, png: Option<&[u8]>) -> bool {
        let image = png.and_then(image);
        // An unreadable picture must not take the icon away.
        if png.is_some() && image.is_none() {
            return false;
        }
        NSWorkspace::sharedWorkspace().setIcon_forFile_options(
            image.as_deref(),
            &NSString::from_str(&app.to_string_lossy()),
            NSWorkspaceIconCreationOptions(0),
        )
    }

    pub fn unlock() -> Result<(), String> {
        const AS_ADMINISTRATOR: &str = r#"on run argv
  do shell script "/bin/sh -c " & quoted form of (item 1 of argv) & " icon " & quoted form of (item 2 of argv) with prompt "PDF Studio needs your password once, to show its icon in the colours of your theme." with administrator privileges
end run"#;

        let app = path().ok_or("PDF Studio is not installed as an app.")?;
        let output = Command::new("/usr/bin/osascript")
            .args(["-e", AS_ADMINISTRATOR, ALLOW_ICON])
            .arg(&app)
            .output()
            .map_err(|error| error.to_string())?;
        if output.status.success() {
            return Ok(());
        }
        let details = String::from_utf8_lossy(&output.stderr).trim().to_string();
        // -128 is how macOS reports "Cancel" in the password window.
        Err(if details.contains("-128") {
            "The password was not entered.".into()
        } else {
            details
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        #[test]
        fn a_protected_app_can_change_its_icon_and_nothing_else() {
            let root = crate::office::scratch_folder("icon").unwrap();
            let app = root.join("My App.app");
            let contents = app.join("Contents");
            let other = root.join("other");
            fs::create_dir_all(&contents).unwrap();
            fs::create_dir_all(&other).unwrap();
            fs::write(contents.join("program"), "").unwrap();
            let protect = |mode| {
                for folder in [&contents, &app] {
                    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
                }
            };
            protect(0o555);
            let png = include_bytes!("../icons/128x128.png");
            assert!(!can_change(&app));
            assert!(!set(&app, Some(png)));

            // The test is not an administrator, so it gives the rights to everyone.
            let allow = ALLOW_ICON.replace("group:admin", "everyone");
            assert!(Command::new("/bin/sh")
                .args(["-c", &allow, "icon"])
                .arg(&app)
                .status()
                .unwrap()
                .success());
            assert!(can_change(&app));
            assert!(set(&app, Some(png)));
            assert!(set(&app, Some(png)), "an icon can be replaced");
            assert!(app.join("Icon\r").exists());
            assert!(!set(&app, Some(b"not a picture")));
            assert!(app.join("Icon\r").exists());
            assert!(set(&app, None));
            assert!(!app.join("Icon\r").exists());

            assert!(fs::rename(&app, other.join("My App.app")).is_err());
            assert!(fs::remove_file(contents.join("program")).is_err());
            assert!(fs::rename(&contents, app.join("Old")).is_err());
            protect(0o755);
            fs::remove_dir_all(root).unwrap();
        }
    }
}
