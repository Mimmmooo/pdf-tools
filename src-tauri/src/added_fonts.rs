//! Fonts the user adds from Google Fonts, one family at a time.
//!
//! Nothing is fetched until a family is chosen in the app. Then its name is sent to
//! `fonts.googleapis.com`, which answers with the addresses of the font files, and those are
//! downloaded into the app's own folder. Every file must be a font that can be read.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::{AppHandle, Manager};

use crate::converter::{curl, MISSING_CURL};
use crate::{fonts, system};

const STYLES: &str = "400,700,400i,700i";
const FILES_FROM: &str = "https://fonts.gstatic.com/";
/// Larger than any family of four styles for an alphabet.
const MAX_FILE: &str = "40000000";

/// The folder with the added fonts.
pub fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|folder| folder.join("fonts"))
        .map_err(|error| error.to_string())
}

/// Names such as "Exo 2" and "Noto Sans N'Ko". Anything else could change the address or path.
fn is_family_name(family: &str) -> bool {
    !family.is_empty()
        && family.len() <= 60
        && family.starts_with(|first: char| first.is_ascii_alphanumeric())
        && family
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || " '-".contains(letter))
}

fn css_address(family: &str) -> String {
    let name = family.replace(' ', "+").replace('\'', "%27");
    format!("https://fonts.googleapis.com/css?family={name}:{STYLES}")
}

/// The addresses of the font files in a style sheet of Google Fonts.
fn font_addresses(css: &str) -> Vec<&str> {
    css.split("url(")
        .skip(1)
        .filter_map(|rest| rest.split(')').next())
        .filter(|address| address.starts_with(FILES_FROM) && address.ends_with(".ttf"))
        .take(8)
        .collect()
}

fn request() -> Command {
    let mut command = system::command(curl());
    command
        .args(["--fail", "--silent", "--show-error", "--proto", "=https"])
        .args([
            "--connect-timeout",
            "20",
            "--max-time",
            "180",
            "--retry",
            "2",
        ])
        .args(["--max-filesize", MAX_FILE])
        .stdin(Stdio::null());
    command
}

fn run(command: &mut Command) -> Result<Vec<u8>, String> {
    let output = command.output().map_err(|error| match error.kind() {
        io::ErrorKind::NotFound => MISSING_CURL.to_string(),
        _ => error.to_string(),
    })?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    log::error!(
        "Font download failed: {}",
        String::from_utf8_lossy(&output.stderr).trim()
    );
    Err(match output.status.code() {
        // The server answered with an error: there is no such family.
        Some(22) => "Google Fonts does not offer this font right now.".into(),
        _ => "The font could not be downloaded. Check your connection and try again.".into(),
    })
}

fn download(family: &str, fonts_folder: &Path) -> Result<(), String> {
    if !is_family_name(family) {
        return Err("This is not the name of a font.".into());
    }
    let css = run(request().arg(css_address(family)))?;
    let css = String::from_utf8_lossy(&css);
    let addresses = font_addresses(&css);
    if addresses.is_empty() {
        return Err("Google Fonts does not offer this font right now.".into());
    }
    // Hidden folders are not listed, so a download that stops half way is never used.
    let name: String = family.split(' ').collect();
    let unfinished = fonts_folder.join(format!(".{name}"));
    let _ = fs::remove_dir_all(&unfinished);
    fs::create_dir_all(&unfinished).map_err(|error| error.to_string())?;
    let result = (|| {
        for (index, address) in addresses.iter().enumerate() {
            let file = unfinished.join(format!("{name}-{index}.ttf"));
            run(request().arg("--output").arg(&file).arg(address))?;
            let data = fs::read(&file).map_err(|error| error.to_string())?;
            if fonts::faces_in(&file, &data).is_empty() {
                return Err("The downloaded font could not be read.".to_string());
            }
        }
        let finished = fonts_folder.join(&name);
        let _ = fs::remove_dir_all(&finished);
        fs::rename(&unfinished, &finished).map_err(|error| error.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&unfinished);
    }
    result
}

/// Download a family of Google Fonts and add it to the font list.
#[tauri::command]
pub async fn add_font(app: AppHandle, family: String) -> Result<(), String> {
    let folder = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || download(&family, &folder))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_names_of_fonts() {
        for name in ["Exo 2", "Noto Sans N'Ko", "Ubuntu", "M PLUS 1p"] {
            assert!(is_family_name(name), "{name}");
        }
        for name in ["", "../x", "a&b=c", "a/b", " x", ".hidden", "নাম", "a:b"] {
            assert!(!is_family_name(name), "{name}");
        }
    }

    #[test]
    fn finds_font_files_of_google_only() {
        let css = "src: url(https://fonts.gstatic.com/s/a/v1/x.ttf) format('truetype');
            src: url(https://example.com/evil.ttf); src: url(https://fonts.gstatic.com/a.woff2)";
        assert_eq!(
            font_addresses(css),
            ["https://fonts.gstatic.com/s/a/v1/x.ttf"]
        );
        assert_eq!(
            css_address("Noto Sans N'Ko"),
            "https://fonts.googleapis.com/css?family=Noto+Sans+N%27Ko:400,700,400i,700i"
        );
    }

    /// Needs the network: `cargo test -- --ignored downloads_a_family`.
    #[test]
    #[ignore]
    fn downloads_a_family() {
        let folder = std::env::temp_dir().join(format!("added-fonts-{}", std::process::id()));
        download("Ubuntu", &folder).unwrap();
        let files: Vec<_> = fs::read_dir(folder.join("Ubuntu")).unwrap().collect();
        assert_eq!(files.len(), 4);
        assert!(download("No Such Font At All", &folder).is_err());
        assert!(!folder.join(".NoSuchFontAtAll").exists());
        fs::remove_dir_all(folder).unwrap();
    }
}
