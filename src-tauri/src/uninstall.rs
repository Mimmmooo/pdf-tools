//! Removing the app from its Preferences. On Macs the installer also puts the same script in
//! Applications, as "Uninstall PDF Studio"; on Windows this starts the uninstaller that the
//! installer put next to the app. Linux packages are removed with the system's package manager.

#[cfg(target_os = "macos")]
const APP: &str = "/Applications/PDF Studio.app";
#[cfg(target_os = "macos")]
const SCRIPT: &str = include_str!("../../packaging/macos/uninstall.applescript");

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
    #[cfg(target_os = "macos")]
    return std::env::current_exe().is_ok_and(|path| path.starts_with(APP));
    #[cfg(target_os = "windows")]
    return uninstaller().is_some();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    false
}

/// Start the uninstaller, which asks what to remove. The app must quit right after this.
#[tauri::command]
pub fn start_uninstall() -> Result<(), String> {
    if !can_uninstall() {
        return Err(if cfg!(target_os = "macos") {
            "Move this copy of PDF Studio to the Trash to remove it.".into()
        } else {
            "This copy of PDF Studio has no uninstaller.".into()
        });
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/osascript")
        .args(["-e", SCRIPT])
        .spawn()
        .map_err(|error| format!("The uninstaller could not start: {error}"))?;
    #[cfg(target_os = "windows")]
    if let Some(path) = uninstaller() {
        std::process::Command::new(path)
            .spawn()
            .map_err(|error| format!("The uninstaller could not start: {error}"))?;
    }
    Ok(())
}
