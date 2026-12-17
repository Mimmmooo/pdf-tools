//! Document conversion with LibreOffice, run headless as a separate process.
//!
//! On Macs the installer puts LibreOffice next to the app's shared files, or the app downloads
//! it (see `converter.rs`); on Windows and Linux it ships inside the app. Without either, a
//! LibreOffice installed on the computer is used. Everything here is plain `std`
//! so it can be unit-tested without a window.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// A conversion that takes longer than this is stopped.
pub const CONVERSION_TIMEOUT: Duration = Duration::from_secs(240);

/// Conversions the app asks for: the output extension, LibreOffice's export filter, and the
/// import filter to force (PDFs open in Draw by default, which cannot save Word files).
pub struct Target {
    pub extension: &'static str,
    pub export: &'static str,
    pub import: Option<&'static str>,
}

pub fn target(name: &str) -> Option<Target> {
    let (extension, export, import) = match name {
        "pdf" => ("pdf", "pdf", None),
        "docx" => ("docx", "docx:MS Word 2007 XML", Some("writer_pdf_import")),
        "odt" => ("odt", "odt", Some("writer_pdf_import")),
        "pptx" => (
            "pptx",
            "pptx:Impress Office Open XML",
            Some("impress_pdf_import"),
        ),
        "xlsx" => ("xlsx", "xlsx:Calc Office Open XML", Some("CSV:44,34,76,1")),
        _ => return None,
    };
    Some(Target {
        extension,
        export,
        import,
    })
}

/// File types that may be converted to PDF (and CSV, for PDF to Excel).
pub fn is_convertible_input(path: &Path) -> bool {
    const EXTENSIONS: &[&str] = &[
        "doc", "docx", "docm", "dot", "dotx", "odt", "ott", "rtf", "txt", "html", "htm", "xml",
        "wpd", "pages", "ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "otp", "key",
        "xls", "xlsx", "xlsm", "xlsb", "ods", "ots", "csv", "numbers", "odg", "vsd", "vsdx", "pub",
        "pdf",
    ];
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            EXTENSIONS
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(extension))
        })
}

/// Where the Mac installer puts the document converter.
pub const SHARED_CONVERTER: &str = "/Library/Application Support/PDF Studio/converter";

/// The program inside a folder that holds PDF Studio's own copy of LibreOffice.
fn soffice_in(folder: &Path) -> PathBuf {
    if cfg!(target_os = "windows") {
        folder.join("program").join("soffice.exe")
    } else if cfg!(target_os = "macos") {
        folder
            .join("LibreOffice.app")
            .join("Contents")
            .join("MacOS")
            .join("soffice")
    } else {
        folder.join("program").join("soffice")
    }
}

/// Usual locations of an installed LibreOffice.
fn system_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if cfg!(target_os = "windows") {
        for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(folder) = std::env::var_os(variable) {
                candidates.push(
                    PathBuf::from(folder)
                        .join("LibreOffice")
                        .join("program")
                        .join("soffice.exe"),
                );
            }
        }
    } else if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from(
            "/Applications/LibreOffice.app/Contents/MacOS/soffice",
        ));
    } else {
        candidates.push(PathBuf::from("/usr/lib/libreoffice/program/soffice"));
        candidates.push(PathBuf::from("/usr/bin/soffice"));
        candidates.push(PathBuf::from("/snap/bin/libreoffice"));
        if let Ok(entries) = fs::read_dir("/opt") {
            let mut found: Vec<PathBuf> = entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| {
                    path.file_name()
                        .and_then(|name| name.to_str())
                        .is_some_and(|name| name.starts_with("libreoffice"))
                })
                .map(|path| path.join("program").join("soffice"))
                .collect();
            // Newest version first.
            found.sort();
            found.reverse();
            candidates.extend(found);
        }
    }
    candidates
}

/// Find LibreOffice: `PDF_STUDIO_SOFFICE`, then PDF Studio's own copies in the given folders,
/// then one installed on the computer.
pub fn find_soffice(own_folders: &[PathBuf]) -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("PDF_STUDIO_SOFFICE").map(PathBuf::from) {
        if path.is_file() {
            return Some(path);
        }
    }
    own_folders
        .iter()
        .map(|folder| soffice_in(folder))
        .chain(system_candidates())
        .find(|path| path.is_file())
}

/// A `file://` URL for a local folder, as LibreOffice's `-env:UserInstallation` expects.
pub fn file_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let mut url = String::from("file://");
    if !text.starts_with('/') {
        url.push('/');
    }
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' | b':' => {
                url.push(byte as char)
            }
            _ => url.push_str(&format!("%{byte:02X}")),
        }
    }
    url
}

/// A new, empty folder under the system temporary folder.
pub fn scratch_folder(label: &str) -> io::Result<PathBuf> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let folder =
        std::env::temp_dir().join(format!("pdf-studio-{label}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// Keep only characters that are safe in a file name on every platform.
pub fn safe_file_name(name: &str, fallback_extension: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || " ._-()".contains(character) {
                character
            } else {
                '_'
            }
        })
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.').to_string();
    if cleaned.is_empty() || !cleaned.contains('.') {
        format!("document.{fallback_extension}")
    } else {
        cleaned
    }
}

/// Convert `input` with LibreOffice and return the path of the result in `out_dir`.
pub fn convert(
    soffice: &Path,
    input: &Path,
    target: &Target,
    out_dir: &Path,
    profile: &Path,
    timeout: Duration,
) -> io::Result<PathBuf> {
    fs::create_dir_all(out_dir)?;
    let mut command = Command::new(soffice);
    command
        .arg(format!("-env:UserInstallation={}", file_url(profile)))
        .args([
            "--headless",
            "--invisible",
            "--nologo",
            "--nodefault",
            "--norestore",
            "--nolockcheck",
        ]);
    // Text and spreadsheet files go to Writer/Calc on their own; only PDFs need a forced filter.
    let is_pdf = input
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"));
    let is_csv = input
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("csv"));
    let is_html = input.extension().is_some_and(|extension| {
        extension.eq_ignore_ascii_case("html") || extension.eq_ignore_ascii_case("htm")
    });
    if is_html {
        // Open web pages as ordinary Writer documents, so they can be saved as Word files.
        command.arg("--infilter=HTML (StarWriter)");
    } else if let Some(import) = target.import {
        if (is_pdf && import.ends_with("pdf_import")) || (is_csv && import.starts_with("CSV")) {
            command.arg(format!("--infilter={import}"));
        }
    }
    command
        .arg("--convert-to")
        .arg(target.export)
        .arg("--outdir")
        .arg(out_dir)
        .arg(input)
        .stdin(Stdio::null())
        // LibreOffice brings its own libraries; settings that the AppImage launcher points at
        // the app's bundled GTK/Python must not leak into it.
        .env_remove("LD_LIBRARY_PATH")
        .env_remove("LD_PRELOAD")
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH")
        .env_remove("GIO_MODULE_DIR")
        .env_remove("GDK_PIXBUF_MODULE_FILE")
        .env_remove("GTK_PATH")
        .env_remove("GTK_DATA_PREFIX")
        .env_remove("GTK_EXE_PREFIX")
        .env_remove("GSETTINGS_SCHEMA_DIR")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command.spawn()?;
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "The conversion took too long and was stopped.",
            ));
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let output = child.wait_with_output()?;

    let stem = input
        .file_stem()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing file name."))?;
    let mut name = stem.to_os_string();
    name.push(".");
    name.push(target.extension);
    let result = out_dir.join(name);
    if status.success() && result.is_file() {
        return Ok(result);
    }
    let details = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(io::Error::other(if details.is_empty() {
        "LibreOffice could not convert this file.".to_string()
    } else {
        format!("LibreOffice could not convert this file: {details}")
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_supported_targets() {
        assert_eq!(target("docx").unwrap().extension, "docx");
        assert_eq!(target("pdf").unwrap().import, None);
        assert_eq!(target("pptx").unwrap().import, Some("impress_pdf_import"));
        assert!(target("exe").is_none());
    }

    #[test]
    fn accepts_office_files_only() {
        assert!(is_convertible_input(Path::new("/a/Report.DOCX")));
        assert!(is_convertible_input(Path::new("deck.pptx")));
        assert!(is_convertible_input(Path::new("table.csv")));
        assert!(!is_convertible_input(Path::new("tool.exe")));
        assert!(!is_convertible_input(Path::new("noextension")));
    }

    #[test]
    fn builds_file_urls() {
        assert_eq!(
            file_url(Path::new("/tmp/my profile")),
            "file:///tmp/my%20profile"
        );
        assert_eq!(
            file_url(Path::new("C:\\Users\\মি\\lo")),
            "file:///C:/Users/%E0%A6%AE%E0%A6%BF/lo"
        );
    }

    #[test]
    fn sanitises_file_names() {
        assert_eq!(
            safe_file_name("Report 2026.docx", "pdf"),
            "Report 2026.docx"
        );
        assert_eq!(safe_file_name("../../etc/passwd", "pdf"), "_.._etc_passwd");
        assert_eq!(safe_file_name("noext", "docx"), "document.docx");
        assert_eq!(safe_file_name("", "pdf"), "document.pdf");
    }

    #[test]
    fn finds_its_own_copies_first_and_in_order() {
        if std::env::var_os("PDF_STUDIO_SOFFICE").is_some() {
            return;
        }
        let root = scratch_folder("own-copies").unwrap();
        let folders = [root.join("included"), root.join("downloaded")];
        let add = |folder: &Path| {
            let soffice = soffice_in(folder);
            fs::create_dir_all(soffice.parent().unwrap()).unwrap();
            fs::write(&soffice, b"").unwrap();
            soffice
        };
        let downloaded = add(&folders[1]);
        assert_eq!(find_soffice(&folders), Some(downloaded));
        let included = add(&folders[0]);
        assert_eq!(find_soffice(&folders), Some(included));
        fs::remove_dir_all(root).unwrap();
    }

    /// Runs only where LibreOffice is installed (set PDF_STUDIO_SOFFICE or install it).
    #[test]
    fn converts_text_to_pdf_when_libreoffice_is_available() {
        let Some(soffice) = find_soffice(&[PathBuf::from(SHARED_CONVERTER)]) else {
            return;
        };
        let folder = scratch_folder("convert").unwrap();
        let input = folder.join("hello.txt");
        fs::write(&input, "Hello from PDF Studio").unwrap();
        let output = convert(
            &soffice,
            &input,
            &target("pdf").unwrap(),
            &folder.join("out"),
            &folder.join("profile"),
            CONVERSION_TIMEOUT,
        )
        .unwrap();
        assert!(fs::read(output).unwrap().starts_with(b"%PDF-"));
        fs::remove_dir_all(folder).unwrap();
    }
}
