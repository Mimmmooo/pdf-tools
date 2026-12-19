//! App updates from the project's GitHub releases.
//!
//! Besides adding the document converter (`converter.rs`), this is the only part of PDF Studio
//! that uses the network, and it sends nothing about the user or their files: it downloads
//! `latest-<system>.json` and, when asked to, the new version. Every package must
//! carry a valid signature for the public key in `tauri.conf.json`, checked after the download
//! and again right before installing.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::files;

/// How long to wait for the small "is there a new version?" request.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

/// The update found by the last check, used by the download and install steps.
#[derive(Default)]
pub struct AvailableUpdate(Mutex<Option<Update>>);

impl AvailableUpdate {
    fn lock(&self) -> MutexGuard<'_, Option<Update>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn get(&self) -> Result<Update, String> {
        self.lock()
            .clone()
            .ok_or_else(|| "Check for updates first.".to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    /// Release notes in the format of CHANGELOG.md.
    notes: String,
    /// The package was downloaded earlier and only needs installing.
    downloaded: bool,
}

#[derive(Clone, Serialize)]
pub struct DownloadProgress {
    received: u64,
    total: Option<u64>,
}

fn updates_folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|folder| folder.join("updates"))
        .map_err(|error| error.to_string())
}

/// Where the package of a version is kept between the download and the installation.
fn package_path(folder: &Path, version: &str) -> PathBuf {
    let safe: String = version
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    folder.join(format!("pdf-studio-{safe}.update"))
}

/// Delete downloaded packages, except the one to keep.
fn remove_packages(folder: &Path, keep: Option<&Path>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if Some(path.as_path()) != keep {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Ask GitHub whether there is a newer version. Returns null when this one is up to date.
#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    available: State<'_, AvailableUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    let update = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;

    let folder = updates_folder(&app)?;
    let info = update.as_ref().map(|update| {
        let package = package_path(&folder, &update.version);
        UpdateInfo {
            version: update.version.clone(),
            notes: update.body.clone().unwrap_or_default(),
            downloaded: package.is_file(),
        }
    });
    // Packages of versions that are installed or replaced by a newer one are not needed.
    let keep = info
        .as_ref()
        .map(|info| package_path(&folder, &info.version));
    remove_packages(&folder, keep.as_deref());
    *available.lock() = update;
    Ok(info)
}

/// Download the update found by the last check and keep it on disk, so it is not downloaded
/// again when the user installs it later.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    available: State<'_, AvailableUpdate>,
    on_progress: Channel<DownloadProgress>,
) -> Result<(), String> {
    let update = available.get()?;
    let package = package_path(&updates_folder(&app)?, &update.version);
    if package.is_file() {
        return Ok(());
    }

    log::info!("Downloading PDF Studio {}", update.version);
    let mut received = 0u64;
    let mut reported = 0u64;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                // About 200 messages for the whole download is enough for a progress bar.
                let step = total.map_or(1 << 20, |total| total / 200);
                if received - reported >= step || Some(received) == total {
                    reported = received;
                    let _ = on_progress.send(DownloadProgress { received, total });
                }
            },
            || {},
        )
        .await
        .map_err(|error| error.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        if let Some(folder) = package.parent() {
            std::fs::create_dir_all(folder)?;
        }
        files::write_atomic(&package, &bytes)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| format!("Could not keep the downloaded update: {error}"))
}

/// Install the downloaded update over this copy of the app. The new version runs after the
/// next start. On Windows the installer closes the app itself, and starts it again if `restart`.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    available: State<'_, AvailableUpdate>,
    restart: bool,
) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("Updates can only be installed in the released app.".into());
    }
    let update = available.get()?.restart_after_install(restart);
    let package = package_path(&updates_folder(&app)?, &update.version);
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&package)
            .map_err(|error| format!("The downloaded update could not be read: {error}"))?;
        if let Err(error) = update.verify(&bytes) {
            // Damaged on disk: remove it so the next try downloads it again.
            let _ = std::fs::remove_file(&package);
            return Err(format!("The downloaded update is damaged: {error}"));
        }
        log::info!("Installing PDF Studio {}", update.version);
        #[cfg(target_os = "macos")]
        match protected_app() {
            // `bytes` were verified above.
            Some(bundle) => install_protected(&bytes, &bundle)?,
            None => update.install(&bytes).map_err(|error| error.to_string())?,
        }
        #[cfg(not(target_os = "macos"))]
        update.install(&bytes).map_err(|error| error.to_string())?;
        let _ = std::fs::remove_file(&package);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// This app's bundle when it belongs to the system, as the Mac installer leaves it so that it
/// cannot be deleted by accident. Replacing it needs an administrator's password.
#[cfg(target_os = "macos")]
fn protected_app() -> Option<PathBuf> {
    use std::os::unix::fs::MetadataExt;

    let executable = std::env::current_exe().ok()?;
    let bundle = executable
        .ancestors()
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))?;
    (std::fs::metadata(bundle).ok()?.uid() == 0).then(|| bundle.to_path_buf())
}

/// Replaces "$2" with "$1". The old app is put back if the new one cannot be copied.
#[cfg(target_os = "macos")]
const REPLACE_APP: &str = r#"set -e
old="$2.old"
/bin/rm -rf "$old"
/bin/mv "$2" "$old"
if /usr/bin/ditto "$1" "$2"; then
  /usr/sbin/chown -R "$3" "$2"
  /bin/chmod -R go-w "$2"
  /bin/rm -rf "$old"
else
  /bin/rm -rf "$2"
  /bin/mv "$old" "$2"
  exit 1
fi"#;

/// Install a verified package over an app that belongs to the system, and keep it that way.
#[cfg(target_os = "macos")]
fn install_protected(bytes: &[u8], bundle: &Path) -> Result<(), String> {
    use std::process::Command;

    /// Runs the shell script in the first argument as an administrator.
    const AS_ADMINISTRATOR: &str = r#"on run argv
  set command to "/bin/sh -c " & quoted form of (item 1 of argv) & " update"
  repeat with index from 2 to count of argv
    set command to command & " " & quoted form of (item index of argv)
  end repeat
  do shell script command with prompt "PDF Studio needs your password to install the update." with administrator privileges
end run"#;

    let folder = crate::office::scratch_folder("update").map_err(|error| error.to_string())?;
    // Versions up to 0.12 left a separate uninstaller next to the app.
    let script = format!(
        "{REPLACE_APP}\nset -- \"$(/usr/bin/dirname \"$2\")\"\n{}",
        crate::uninstall::REMOVE_OLD_UNINSTALLER
    );
    let result = unpack_app(bytes, &folder).and_then(|app| {
        let output = Command::new("/usr/bin/osascript")
            .args(["-e", AS_ADMINISTRATOR, script.as_str()])
            .arg(&app)
            .arg(bundle)
            .arg("root:wheel")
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
    });
    let _ = std::fs::remove_dir_all(&folder);
    result
}

/// Unpack an update and return the app inside it.
#[cfg(target_os = "macos")]
fn unpack_app(bytes: &[u8], folder: &Path) -> Result<PathBuf, String> {
    let archive = folder.join("update.tar.gz");
    std::fs::write(&archive, bytes).map_err(|error| error.to_string())?;
    let output = std::process::Command::new("/usr/bin/tar")
        .arg("-xzf")
        .arg(&archive)
        .arg("-C")
        .arg(folder)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    std::fs::read_dir(folder)
        .map_err(|error| error.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))
        .ok_or_else(|| "The update contains no app.".into())
}

/// Start the app again, after an update was installed.
#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn package_names_stay_inside_the_folder() {
        let folder = Path::new("/cache/updates");
        assert_eq!(
            package_path(folder, "0.7.0"),
            folder.join("pdf-studio-0.7.0.update")
        );
        assert_eq!(
            package_path(folder, "../../evil").parent(),
            Some(folder),
            "a version can never point outside the folder"
        );
    }

    #[test]
    fn old_packages_are_removed_and_the_current_one_is_kept() {
        let folder =
            std::env::temp_dir().join(format!("pdf-studio-updates-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let old = package_path(&folder, "0.6.0");
        let current = package_path(&folder, "0.7.0");
        std::fs::write(&old, "old").unwrap();
        std::fs::write(&current, "current").unwrap();

        remove_packages(&folder, Some(&current));
        assert!(!old.exists());
        assert!(current.exists());

        remove_packages(&folder, None);
        assert!(!current.exists());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn replaces_the_app_or_keeps_the_old_one() {
        use std::process::Command;

        let root = crate::office::scratch_folder("replace").unwrap();
        let source = root.join("source");
        std::fs::create_dir_all(source.join("My App.app")).unwrap();
        std::fs::write(source.join("My App.app/version"), "new").unwrap();
        let archive = root.join("package.tar.gz");
        assert!(Command::new("/usr/bin/tar")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(&source)
            .arg("My App.app")
            .status()
            .unwrap()
            .success());
        let unpacked = root.join("unpacked");
        std::fs::create_dir_all(&unpacked).unwrap();
        let app = unpack_app(&std::fs::read(&archive).unwrap(), &unpacked).unwrap();

        let installed = root.join("Installed App.app");
        std::fs::create_dir_all(&installed).unwrap();
        std::fs::write(installed.join("version"), "old").unwrap();
        std::fs::write(installed.join("leftover"), "").unwrap();
        // The test is not an administrator, so it keeps its own user as the owner.
        let user = Command::new("/usr/bin/id").arg("-un").output().unwrap();
        let user = String::from_utf8(user.stdout).unwrap().trim().to_string();
        let replace = |from: &Path| {
            Command::new("/bin/sh")
                .args(["-c", REPLACE_APP, "update"])
                .arg(from)
                .arg(&installed)
                .arg(&user)
                .output()
                .unwrap()
                .status
                .success()
        };
        let version = || std::fs::read_to_string(installed.join("version")).unwrap();

        assert!(!replace(&root.join("missing.app")));
        assert_eq!(version(), "old");
        assert!(replace(&app));
        assert_eq!(version(), "new");
        assert!(!installed.join("leftover").exists());
        assert!(!root.join("Installed App.app.old").exists());
        std::fs::remove_dir_all(root).unwrap();
    }
}
