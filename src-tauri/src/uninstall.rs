//! Removing the app from its Preferences. Only Windows needs this: it starts the uninstaller
//! that the installer put next to the app. Macs remove an app by moving it to the Trash, and
//! Linux packages are removed with the system's package manager.

/// The uninstaller that the Windows installer puts next to the app.
#[cfg(target_os = "windows")]
fn uninstaller() -> Option<std::path::PathBuf> {
    let path = std::env::current_exe()
        .ok()?
        .with_file_name("uninstall.exe");
    path.is_file().then_some(path)
}

/// Whether this copy of the app can remove itself: it must be the installed one.
#[tauri::command]
pub fn can_uninstall() -> bool {
    #[cfg(target_os = "windows")]
    return uninstaller().is_some();
    #[cfg(not(target_os = "windows"))]
    false
}

/// Start the uninstaller, which asks what to remove. The app must quit right after this.
#[tauri::command]
pub fn start_uninstall() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    if let Some(path) = uninstaller() {
        return std::process::Command::new(path)
            .spawn()
            .map(drop)
            .map_err(|error| format!("The uninstaller could not start: {error}"));
    }
    Err("This copy of PDF Studio has no uninstaller.".into())
}

/// Removes "Uninstall PDF Studio" from the folder "$1". Versions up to 0.12 came with it.
#[cfg(target_os = "macos")]
pub const REMOVE_OLD_UNINSTALLER: &str = r#"old="$1/Uninstall PDF Studio.app"
id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$old/Contents/Info.plist" 2>/dev/null || true)"
if [ "$id" = "com.pdfstudio.uninstaller" ]; then /bin/rm -rf "$old"; fi
"#;

/// After an update from such a version the old uninstaller is still there, and it belongs to the
/// system, so removing it needs an administrator's password. macOS asks for it once; if the
/// user cancels, the next update takes the uninstaller away (see `updates.rs`).
#[cfg(target_os = "macos")]
pub fn remove_old_uninstaller(app: &tauri::AppHandle) {
    use std::path::Path;
    use tauri::Manager;

    const APPLICATIONS: &str = "/Applications";
    const AS_ADMINISTRATOR: &str = r#"on run argv
  do shell script "/bin/sh -c " & quoted form of (item 1 of argv) & " remove " & quoted form of (item 2 of argv) with prompt "PDF Studio no longer needs its separate uninstaller. Enter your password to remove it." with administrator privileges
end run"#;

    let old = Path::new(APPLICATIONS).join("Uninstall PDF Studio.app");
    let installed =
        std::env::current_exe().is_ok_and(|path| path.starts_with("/Applications/PDF Studio.app"));
    if !installed || !old.exists() {
        return;
    }
    let Ok(folder) = app.path().app_local_data_dir() else {
        return;
    };
    let asked = folder.join("old-uninstaller-asked");
    if asked.exists() {
        return;
    }
    // Remember it first: without this note the question would come at every start.
    if std::fs::create_dir_all(&folder).is_err() || std::fs::write(&asked, "").is_err() {
        return;
    }
    std::thread::spawn(move || {
        let result = std::process::Command::new("/usr/bin/osascript")
            .args(["-e", AS_ADMINISTRATOR, REMOVE_OLD_UNINSTALLER, APPLICATIONS])
            .output();
        match result {
            Ok(output) if output.status.success() => log::info!("Removed the old uninstaller"),
            Ok(output) => log::warn!(
                "The old uninstaller is still there: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ),
            Err(error) => log::warn!("The old uninstaller is still there: {error}"),
        }
    });
}
