//! Installing LibreOffice, the document converter, from inside the app.
//!
//! The Mac installer offers the converter as an option. Anyone who left it out can add it later
//! with one click: the official package is downloaded from The Document Foundation, compared
//! with the SHA-256 written in `converter.json`, and unpacked into the app's own data folder.
//! Nothing about the user or their files is sent.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Why an installation the user stopped ended; the page shows no error for it.
pub const CANCELLED: &str = "cancelled";

#[derive(Deserialize)]
struct Release {
    version: String,
    /// Full build number, used by the archive of old versions.
    build: String,
    downloads: HashMap<String, Download>,
}

#[derive(Clone, Deserialize)]
struct Download {
    folder: String,
    name: String,
    size: u64,
    sha256: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "phase", rename_all = "lowercase")]
pub enum Progress {
    Downloading { received: u64, total: u64 },
    Checking,
    Installing,
}

fn release() -> Release {
    serde_json::from_str(include_str!("../converter.json")).expect("converter.json is valid")
}

/// The package for this computer. Only Macs can add the converter later for now; the Windows
/// and Linux packages of PDF Studio have it built in.
fn download_for_this_computer(release: &Release) -> Option<Download> {
    let platform = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
    release.downloads.get(&platform).cloned()
}

/// Size of the download in bytes, or None when the converter cannot be added on this computer.
pub fn download_size() -> Option<u64> {
    download_for_this_computer(&release()).map(|download| download.size)
}

/// Where the package can be found: the current version's folder, and the permanent archive it
/// moves to once LibreOffice has newer versions.
fn urls(release: &Release, download: &Download) -> [String; 2] {
    let Release { version, build, .. } = release;
    let Download { folder, name, .. } = download;
    [
        format!(
            "https://download.documentfoundation.org/libreoffice/stable/{version}/{folder}/LibreOffice_{version}_{name}"
        ),
        format!(
            "https://downloadarchive.documentfoundation.org/libreoffice/old/{build}/{folder}/LibreOffice_{build}_{name}"
        ),
    ]
}

/// The installation that is running, so it can be stopped.
#[derive(Default)]
pub struct Installation {
    running: AtomicBool,
    cancelled: AtomicBool,
    download: Mutex<Option<Child>>,
}

impl Installation {
    fn child(&self) -> MutexGuard<'_, Option<Child>> {
        self.download
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Stop a running installation. What was downloaded is kept, to continue from there.
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        if let Some(child) = self.child().as_mut() {
            let _ = child.kill();
        }
    }

    fn check_cancelled(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::SeqCst) {
            Err(CANCELLED.into())
        } else {
            Ok(())
        }
    }

    /// Download and install the converter into `destination`, using `cache` for the package.
    pub fn run(
        &self,
        destination: &Path,
        cache: &Path,
        progress: impl Fn(Progress),
    ) -> Result<(), String> {
        if self.running.swap(true, Ordering::SeqCst) {
            return Err("LibreOffice is already being installed.".into());
        }
        self.cancelled.store(false, Ordering::SeqCst);
        let result = self.install(destination, cache, progress);
        self.running.store(false, Ordering::SeqCst);
        // Stopping the download makes it fail in its own way; report it as what it is.
        self.check_cancelled()?;
        result
    }

    fn install(
        &self,
        destination: &Path,
        cache: &Path,
        progress: impl Fn(Progress),
    ) -> Result<(), String> {
        let release = release();
        let download = download_for_this_computer(&release)
            .ok_or("LibreOffice cannot be added on this computer.")?;
        fs::create_dir_all(cache).map_err(|error| error.to_string())?;
        let package = cache.join(format!("LibreOffice_{}_{}", release.version, download.name));

        let mut outcome = Ok(());
        for url in urls(&release, &download) {
            log::info!("Downloading {url}");
            outcome = self.fetch(&url, &package, download.size, &progress);
            self.check_cancelled()?;
            if outcome.is_ok() {
                break;
            }
        }
        outcome?;

        progress(Progress::Checking);
        let sha256 = file_sha256(&package).map_err(|error| error.to_string())?;
        if sha256 != download.sha256 {
            let _ = fs::remove_file(&package);
            return Err("The download was damaged. Please try again.".into());
        }
        self.check_cancelled()?;

        progress(Progress::Installing);
        unpack(&package, destination)
            .map_err(|error| format!("LibreOffice could not be installed: {error}"))?;
        let _ = fs::remove_dir_all(cache);
        log::info!("LibreOffice {} installed", release.version);
        Ok(())
    }

    /// Download with the system's curl, continuing an earlier download that was interrupted.
    fn fetch(
        &self,
        url: &str,
        package: &Path,
        total: u64,
        progress: &impl Fn(Progress),
    ) -> Result<(), String> {
        let received = || fs::metadata(package).map_or(0, |file| file.len());
        if received() == total {
            return Ok(());
        }
        if received() > total {
            let _ = fs::remove_file(package);
        }
        let child = Command::new("/usr/bin/curl")
            .args(["--fail", "--location", "--silent", "--show-error"])
            .args(["--proto", "=https", "--proto-redir", "=https"])
            .args(["--connect-timeout", "30", "--retry", "3"])
            // Give up on a connection that has stalled for a minute.
            .args(["--speed-limit", "1", "--speed-time", "60"])
            .args(["--continue-at", "-", "--output"])
            .arg(package)
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        *self.child() = Some(child);

        let finished = loop {
            progress(Progress::Downloading {
                received: received(),
                total,
            });
            if self.cancelled.load(Ordering::SeqCst) {
                // Covers a stop that arrived just before the download was started.
                if let Some(child) = self.child().as_mut() {
                    let _ = child.kill();
                }
            }
            let status = match self.child().as_mut() {
                Some(child) => child.try_wait().map_err(|error| error.to_string())?,
                None => None,
            };
            if status.is_some() {
                break self.child().take();
            }
            std::thread::sleep(Duration::from_millis(250));
        };
        let output = finished
            .ok_or("The download stopped.")?
            .wait_with_output()
            .map_err(|error| error.to_string())?;
        if output.status.success() {
            return Ok(());
        }
        log::error!(
            "Download failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
        Err(match output.status.code() {
            Some(23) => "There is not enough free space for LibreOffice.".into(),
            _ => "The download did not finish. Check your connection and try again; it continues \
                  where it stopped."
                .into(),
        })
    }
}

fn file_sha256(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn run_tool(command: &mut Command) -> io::Result<()> {
    let output = command.stdin(Stdio::null()).output()?;
    if output.status.success() {
        return Ok(());
    }
    Err(io::Error::other(
        String::from_utf8_lossy(&output.stderr).trim().to_string(),
    ))
}

/// Copy LibreOffice.app out of its disk image. `destination` only ever holds a complete copy:
/// it is filled next to its final place and then renamed.
fn unpack(package: &Path, destination: &Path) -> io::Result<()> {
    let parent = destination
        .parent()
        .ok_or_else(|| io::Error::other("Missing folder."))?;
    let staging = parent.join("converter-new");
    let mount = parent.join("converter-image");
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging)?;
    fs::create_dir_all(&mount)?;

    let result = run_tool(
        Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                "-nobrowse",
                "-readonly",
                "-noautoopen",
                "-mountpoint",
            ])
            .arg(&mount)
            .arg(package),
    )
    .and_then(|()| {
        let copied = run_tool(
            Command::new("/usr/bin/ditto")
                .arg(mount.join("LibreOffice.app"))
                .arg(staging.join("LibreOffice.app")),
        );
        let _ = run_tool(
            Command::new("/usr/bin/hdiutil")
                .arg("detach")
                .arg(&mount)
                .arg("-force"),
        );
        copied
    })
    .and_then(|()| {
        if destination.exists() {
            fs::remove_dir_all(destination)?;
        }
        fs::rename(&staging, destination)
    });
    let _ = fs::remove_dir_all(&staging);
    // Not remove_dir_all: if the image is still mounted, its folder must be left alone.
    let _ = fs::remove_dir(&mount);
    result
}

/// Where the app keeps the converter it downloaded.
pub fn folder(app_data: &Path) -> PathBuf {
    app_data.join("converter")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pinned_release_is_complete() {
        let release = release();
        assert!(release.build.starts_with(&release.version));
        for platform in ["macos-aarch64", "macos-x86_64"] {
            let download = &release.downloads[platform];
            assert_eq!(download.sha256.len(), 64);
            assert!(download.size > 100_000_000);
            for url in urls(&release, download) {
                assert!(url.starts_with("https://"));
                assert!(url.ends_with(".dmg"));
            }
        }
    }

    #[test]
    fn hashes_files() {
        let path = std::env::temp_dir().join(format!("pdf-studio-hash-{}", std::process::id()));
        fs::write(&path, b"abc").unwrap();
        assert_eq!(
            file_sha256(&path).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        fs::remove_file(path).unwrap();
    }

    /// Installs the real package from a copy on this computer:
    /// `PDF_STUDIO_TEST_PACKAGE=<LibreOffice .dmg> cargo test -- --ignored`
    #[test]
    #[ignore = "needs the 300 MB LibreOffice package"]
    #[cfg(target_os = "macos")]
    fn installs_the_real_package() {
        let source = std::env::var_os("PDF_STUDIO_TEST_PACKAGE").expect("PDF_STUDIO_TEST_PACKAGE");
        let root = std::env::temp_dir().join(format!("pdf-studio-conv-{}", std::process::id()));
        let cache = root.join("cache");
        fs::create_dir_all(&cache).unwrap();
        let release = release();
        let download = download_for_this_computer(&release).unwrap();
        let package = cache.join(format!("LibreOffice_{}_{}", release.version, download.name));
        // All but the last megabyte: the rest is downloaded, as after an interruption.
        let bytes = fs::read(source).unwrap();
        fs::write(&package, &bytes[..bytes.len() - 1_000_000]).unwrap();

        let destination = folder(&root);
        Installation::default()
            .run(&destination, &cache, |_| {})
            .unwrap();
        assert!(destination
            .join("LibreOffice.app/Contents/MacOS/soffice")
            .is_file());
        assert!(!cache.exists());

        // A damaged package is refused and the installed copy is left alone.
        fs::create_dir_all(&cache).unwrap();
        let mut damaged = bytes;
        damaged[1000] ^= 1;
        fs::write(&package, &damaged).unwrap();
        let error = Installation::default()
            .run(&destination, &cache, |_| {})
            .unwrap_err();
        assert!(error.contains("damaged"), "{error}");
        assert!(destination.join("LibreOffice.app").is_dir());
        fs::remove_dir_all(root).unwrap();
    }
}
