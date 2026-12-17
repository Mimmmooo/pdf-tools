//! App updates from the project's GitHub releases.
//!
//! This is the only part of PDF Studio that uses the network, and it sends nothing about the
//! user or their files: it downloads `latest.json` and, when asked to, the new version. Every
//! package must carry a valid signature for the public key in `tauri.conf.json`, checked after
//! the download and again right before installing.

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
/// next start (on Windows the installer closes the app itself).
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    available: State<'_, AvailableUpdate>,
) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("Updates can only be installed in the released app.".into());
    }
    let update = available.get()?;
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
        update.install(&bytes).map_err(|error| error.to_string())?;
        let _ = std::fs::remove_file(&package);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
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
}
