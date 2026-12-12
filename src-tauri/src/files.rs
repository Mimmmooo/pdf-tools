//! File access used by the PDF Studio frontend.
//!
//! Everything here is plain `std` so it can be unit-tested without a window.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// PDF files must contain the `%PDF-` marker within the first kilobyte.
const PDF_HEADER_WINDOW: usize = 1024;

pub fn has_pdf_extension(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
}

pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    let window = &bytes[..bytes.len().min(PDF_HEADER_WINDOW)];
    window.windows(5).any(|chunk| chunk == b"%PDF-")
}

/// Read a PDF from disk, rejecting files that are not PDFs.
pub fn read_pdf(path: &Path) -> io::Result<Vec<u8>> {
    if !has_pdf_extension(path) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Only .pdf files can be opened.",
        ));
    }

    let mut bytes = Vec::new();
    File::open(path)?.read_to_end(&mut bytes)?;
    if !looks_like_pdf(&bytes) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "This file does not look like a valid PDF.",
        ));
    }
    Ok(bytes)
}

fn temporary_sibling(path: &Path) -> io::Result<PathBuf> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty());
    let directory = parent.unwrap_or_else(|| Path::new("."));
    let file_name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing file name."))?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    let mut temporary_name = std::ffi::OsString::from(".");
    temporary_name.push(file_name);
    temporary_name.push(format!(".{}.{nanos}.tmp", std::process::id()));
    Ok(directory.join(temporary_name))
}

/// Write `bytes` to `path` atomically: the data goes to a temporary file in
/// the same folder, is flushed to disk, and then replaces the target with a
/// rename. A crash or error never leaves a half-written target file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let temporary = temporary_sibling(path)?;
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    })();

    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Decode a percent-encoded UTF-8 string, as produced by `encodeURIComponent`.
pub fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = input.get(index + 1..index + 3)?;
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = std::env::temp_dir().join(format!("pdf-studio-{name}-{nanos}"));
        fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn detects_pdf_extensions_case_insensitively() {
        assert!(has_pdf_extension(Path::new("/tmp/report.PDF")));
        assert!(!has_pdf_extension(Path::new("/tmp/report.pdf.exe")));
        assert!(!has_pdf_extension(Path::new("/tmp/report")));
    }

    #[test]
    fn finds_pdf_header_near_the_start() {
        assert!(looks_like_pdf(b"%PDF-1.7\n"));
        assert!(looks_like_pdf(b"\xEF\xBB\xBF junk %PDF-1.4"));
        assert!(!looks_like_pdf(b"hello world"));
        let mut late = vec![b' '; 2048];
        late.extend_from_slice(b"%PDF-1.4");
        assert!(!looks_like_pdf(&late));
    }

    #[test]
    fn reads_valid_pdfs_and_rejects_others() {
        let directory = scratch_dir("read");
        let pdf = directory.join("ok.pdf");
        fs::write(&pdf, b"%PDF-1.7\n%%EOF").unwrap();
        assert_eq!(read_pdf(&pdf).unwrap(), b"%PDF-1.7\n%%EOF");

        let fake = directory.join("fake.pdf");
        fs::write(&fake, b"not a pdf").unwrap();
        assert_eq!(
            read_pdf(&fake).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );

        let text = directory.join("notes.txt");
        fs::write(&text, b"%PDF-1.7").unwrap();
        assert_eq!(
            read_pdf(&text).unwrap_err().kind(),
            io::ErrorKind::InvalidInput
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn atomic_write_creates_and_replaces_without_leftovers() {
        let directory = scratch_dir("write");
        let target = directory.join("out.pdf");
        write_atomic(&target, b"first").unwrap();
        write_atomic(&target, b"second").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"second");
        let entries = fs::read_dir(&directory).unwrap().count();
        assert_eq!(entries, 1, "temporary files must be cleaned up");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn atomic_write_fails_cleanly_for_missing_folders() {
        let directory = scratch_dir("missing");
        let target = directory.join("nope").join("out.pdf");
        assert!(write_atomic(&target, b"data").is_err());
        assert!(!target.exists());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn decodes_percent_encoded_unicode_paths() {
        assert_eq!(
            percent_decode("C%3A%5CUsers%5C%E0%A6%AE%E0%A6%BF%5Ca%20b.pdf").as_deref(),
            Some("C:\\Users\\মি\\a b.pdf")
        );
        assert_eq!(
            percent_decode("/plain/path.pdf").as_deref(),
            Some("/plain/path.pdf")
        );
        assert_eq!(percent_decode("bad%zz"), None);
        assert_eq!(percent_decode("cut%4"), None);
    }
}
