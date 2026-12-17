//! Removing the app from its Preferences (macOS). The installer also puts the same script in
//! Applications, as "Uninstall PDF Studio".

#[cfg(target_os = "macos")]
const APP: &str = "/Applications/PDF Studio.app";
#[cfg(target_os = "macos")]
const SCRIPT: &str = include_str!("../../packaging/macos/uninstall.applescript");

/// Whether this copy of the app can remove itself: it must be the one in Applications.
#[tauri::command]
pub fn can_uninstall() -> bool {
    #[cfg(target_os = "macos")]
    return std::env::current_exe().is_ok_and(|path| path.starts_with(APP));
    #[cfg(not(target_os = "macos"))]
    false
}

/// Start the uninstaller, which asks what to remove. The app must quit right after this.
#[tauri::command]
pub fn start_uninstall() -> Result<(), String> {
    if !can_uninstall() {
        return Err("Move this copy of PDF Studio to the Trash to remove it.".into());
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/osascript")
        .args(["-e", SCRIPT])
        .spawn()
        .map_err(|error| format!("The uninstaller could not start: {error}"))?;
    Ok(())
}
