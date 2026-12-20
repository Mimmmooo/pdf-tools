//! Installing LibreOffice, the document converter, from inside the app.
//!
//! The Mac installer offers the converter as an option; the Windows and Linux packages leave it
//! out to stay small. Anyone without it can add it with one click: the official package is downloaded from The Document Foundation, compared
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

use crate::{office, system};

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

/// The package for this computer.
fn download_for_this_computer(release: &Release) -> Option<Download> {
    // Linux without Debian's tools cannot unpack it; LibreOffice from the system is used there.
    if cfg!(target_os = "linux") && !Path::new("/usr/bin/dpkg-deb").is_file() {
        return None;
    }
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
        let child = system::command(curl())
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
            .map_err(|error| match error.kind() {
                io::ErrorKind::NotFound => MISSING_CURL.to_string(),
                _ => error.to_string(),
            })?;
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

/// The system's curl, which comes with macOS and Windows. On Linux the .deb depends on it.
pub fn curl() -> PathBuf {
    #[cfg(target_os = "macos")]
    return "/usr/bin/curl".into();
    #[cfg(target_os = "windows")]
    return system::windows_program("curl.exe");
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    "curl".into()
}

pub const MISSING_CURL: &str = if cfg!(target_os = "linux") {
    "The download needs curl. Install it with: sudo apt install curl"
} else {
    "The download needs curl, which is missing on this computer."
};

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

/// Unpack LibreOffice into `destination`, which only ever holds a complete copy: it is unpacked
/// next to its final place and then renamed.
fn unpack(package: &Path, destination: &Path) -> io::Result<()> {
    let staging = destination.with_file_name("converter-new");
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging)?;

    let result = extract(package, &staging).and_then(|unpacked| {
        if !office::soffice_in(&unpacked).is_file() {
            return Err(io::Error::other(
                "The package does not contain LibreOffice.",
            ));
        }
        if destination.exists() {
            fs::remove_dir_all(destination)?;
        }
        rename(&unpacked, destination)
    });
    let _ = fs::remove_dir_all(&staging);
    result
}

/// Windows refuses to move a folder while a virus scanner still reads the new files in it, so
/// this tries for a while.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    let mut tries = if cfg!(target_os = "windows") { 60 } else { 1 };
    loop {
        tries -= 1;
        match fs::rename(from, to) {
            Err(error) if tries > 0 && error.kind() == io::ErrorKind::PermissionDenied => {
                std::thread::sleep(Duration::from_millis(500));
            }
            result => return result,
        }
    }
}

/// Copy LibreOffice.app out of its disk image. Returns the folder that holds it.
#[cfg(target_os = "macos")]
fn extract(package: &Path, staging: &Path) -> io::Result<PathBuf> {
    let mount = staging.with_file_name("converter-image");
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
    });
    // Not remove_dir_all: if the image is still mounted, its folder must be left alone.
    let _ = fs::remove_dir(&mount);
    result.map(|()| staging.to_path_buf())
}

/// Unpack the .deb packages in the archive, without installing them. Returns LibreOffice's folder.
#[cfg(target_os = "linux")]
fn extract(package: &Path, staging: &Path) -> io::Result<PathBuf> {
    run_tool(
        system::command("tar")
            .arg("-xzf")
            .arg(package)
            .arg("-C")
            .arg(staging),
    )?;
    let root = staging.join("root");
    for release in subfolders(staging)? {
        let Ok(packages) = fs::read_dir(release.join("DEBS")) else {
            continue;
        };
        for deb in packages {
            let deb = deb?.path();
            if deb.extension().is_some_and(|extension| extension == "deb") {
                run_tool(system::command("dpkg-deb").arg("-x").arg(&deb).arg(&root))?;
                // Frees the space again for the next one.
                let _ = fs::remove_file(&deb);
            }
        }
    }
    let libreoffice = find_libreoffice(&root.join("opt"))?;
    remove_extras(&libreoffice);
    Ok(libreoffice)
}

/// Unpack the installer with an "administrative installation", which only writes the files to a
/// folder: nothing is installed and no administrator is needed. Returns LibreOffice's folder.
#[cfg(target_os = "windows")]
fn extract(package: &Path, staging: &Path) -> io::Result<PathBuf> {
    use std::os::windows::process::CommandExt;

    run_tool(
        system::command(system::windows_program("msiexec.exe"))
            .arg("/a")
            .arg(package)
            .arg("/qn")
            // msiexec wants the quotes around the folder only, not around the whole argument.
            .raw_arg(format!("TARGETDIR=\"{}\"", staging.display())),
    )?;
    let libreoffice = find_libreoffice(staging)?;
    remove_extras(&libreoffice);
    if !system::windows_program("vcruntime140_1.dll").is_file()
        || !system::windows_program("msvcp140.dll").is_file()
    {
        add_runtime(package, &libreoffice.join("program"))?;
    }
    Ok(libreoffice)
}

/// Put Microsoft's C++ runtime next to LibreOffice, for computers that do not have it. The
/// package holds it for several processors under the same file names, and the administrative
/// installation may keep the wrong ones, so the right files are read from the package itself.
#[cfg(target_os = "windows")]
fn add_runtime(package: &Path, program: &Path) -> io::Result<()> {
    const CABINET: &str = "libreoffice1.cab";
    const FILES: &[&str] = &[
        "msvcp140.dll",
        "msvcp140_1.dll",
        "msvcp140_2.dll",
        "msvcp140_atomic_wait.dll",
        "msvcp140_codecvt_ids.dll",
        "vcruntime140.dll",
        "vcruntime140_1.dll",
    ];
    let mut package = msi::open(package)?;
    let mut cabinet = cab::Cabinet::new(package.read_stream(CABINET)?)?;
    for name in FILES {
        let prefix = format!("{name}_amd64.");
        let entry = cabinet
            .folder_entries()
            .flat_map(|folder| folder.file_entries())
            .map(|file| file.name().to_string())
            .find(|entry| entry.starts_with(&prefix))
            .ok_or_else(|| io::Error::other(format!("The package does not contain {name}.")))?;
        io::copy(
            &mut cabinet.read_file(&entry)?,
            &mut File::create(program.join(name))?,
        )?;
    }
    Ok(())
}

/// Delete what conversions never use, about half of LibreOffice on Windows: offline help,
/// spelling dictionaries, clip art, templates and translations of its own windows.
/// `scripts/fetch-libreoffice.sh` leaves out the same.
#[cfg(not(target_os = "macos"))]
fn remove_extras(libreoffice: &Path) {
    for folder in [
        "help",
        "share/extensions",
        "share/gallery",
        "share/template",
        "share/wizards",
    ] {
        let _ = fs::remove_dir_all(libreoffice.join(folder));
    }
    for translation in subfolders(&libreoffice.join("program/resource")).unwrap_or_default() {
        let keep = ["en-US", "en-GB", "common"];
        if !keep.iter().any(|name| translation.ends_with(name)) {
            let _ = fs::remove_dir_all(translation);
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn subfolders(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let entries = fs::read_dir(folder)?.collect::<io::Result<Vec<_>>>()?;
    Ok(entries
        .into_iter()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect())
}

/// `folder` or the folder directly inside it that LibreOffice was unpacked to.
#[cfg(not(target_os = "macos"))]
fn find_libreoffice(folder: &Path) -> io::Result<PathBuf> {
    std::iter::once(folder.to_path_buf())
        .chain(subfolders(folder)?)
        .find(|path| office::soffice_in(path).is_file())
        .ok_or_else(|| io::Error::other("The package does not contain LibreOffice."))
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
        for (platform, extension) in [
            ("macos-aarch64", ".dmg"),
            ("macos-x86_64", ".dmg"),
            ("linux-x86_64", "_deb.tar.gz"),
            ("windows-x86_64", ".msi"),
        ] {
            let download = &release.downloads[platform];
            assert_eq!(download.sha256.len(), 64);
            assert!(download.size > 100_000_000);
            for url in urls(&release, download) {
                assert!(url.starts_with("https://"));
                assert!(url.ends_with(extension));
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
    /// `PDF_STUDIO_TEST_PACKAGE=<LibreOffice package> cargo test -- --ignored`
    #[test]
    #[ignore = "needs the 300 MB LibreOffice package"]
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
        assert!(!cache.exists());
        assert!(!root.join("converter-new").exists());
        let soffice = office::soffice_in(&destination);
        assert!(soffice.is_file());
        #[cfg(target_os = "windows")]
        {
            // Computers that run the tests have the runtime, so this step is tested by itself.
            let program = destination.join("program");
            add_runtime(
                Path::new(&std::env::var_os("PDF_STUDIO_TEST_PACKAGE").unwrap()),
                &program,
            )
            .unwrap();
            let runtime = fs::read(program.join("vcruntime140_1.dll")).unwrap();
            let header = u32::from_le_bytes(runtime[0x3c..0x40].try_into().unwrap()) as usize;
            assert_eq!(runtime[header + 4..header + 6], [0x64, 0x86], "x64");
        }
        let input = root.join("hello.txt");
        fs::write(&input, "Hello from PDF Studio").unwrap();
        let pdf = office::convert(
            &soffice,
            &input,
            &office::target("pdf").unwrap(),
            &root.join("out"),
            &root.join("profile"),
            office::CONVERSION_TIMEOUT,
        )
        .unwrap();
        assert!(fs::read(pdf).unwrap().starts_with(b"%PDF-"));

        // A damaged package is refused and the installed copy is left alone.
        fs::create_dir_all(&cache).unwrap();
        let mut damaged = bytes;
        damaged[1000] ^= 1;
        fs::write(&package, &damaged).unwrap();
        let error = Installation::default()
            .run(&destination, &cache, |_| {})
            .unwrap_err();
        assert!(error.contains("damaged"), "{error}");
        assert!(soffice.is_file());
        fs::remove_dir_all(root).unwrap();
    }
}
