//! Fonts installed on this computer, so text added or replaced in Edit mode can use them.
//!
//! The list comes from the system font folders (and Microsoft Office's own fonts when Office is
//! installed), and from the open-source fonts that come with the app (Google Docs fonts, fonts
//! with the widths of the Office fonts, and Bangla fonts). Fonts are only read, never copied
//! anywhere: the app embeds the glyphs it uses into the PDF the user saves, as any app does when
//! printing to PDF.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;

/// Font files larger than this (emoji and large CJK collections) are skipped.
const MAX_FONT_FILE: u64 = 64 * 1024 * 1024;
const FONT_EXTENSIONS: &[&str] = &["ttf", "otf", "ttc", "otc"];

/// One face (a family in one style) of an installed font.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FontFace {
    pub family: String,
    pub style: String,
    pub postscript: String,
    pub path: String,
    /// Face number inside a font collection (.ttc); 0 for single fonts.
    pub index: u32,
    pub weight: u16,
    pub italic: bool,
    /// PostScript (CFF) outlines rather than TrueType ones.
    pub cff: bool,
    /// Comes with the app or was added in it (the page has to load it to show it).
    pub bundled: bool,
    /// Has Bangla letters.
    pub bengali: bool,
}

/// Folder of the fonts that come with the app, set once at start-up.
static BUNDLED_FONTS: OnceLock<PathBuf> = OnceLock::new();

/// Tell the font list where the app's own fonts are (the `fonts` folder of its resources).
pub fn set_bundled_dir(dir: PathBuf) {
    let _ = BUNDLED_FONTS.set(dir);
}

/// Folder of the fonts the user added from Google Fonts, set once at start-up.
static ADDED_FONTS: OnceLock<PathBuf> = OnceLock::new();

/// Tell the font list where the fonts are that were added in the app.
pub fn set_added_dir(dir: PathBuf) {
    let _ = ADDED_FONTS.set(dir);
}

fn bundled_dir() -> Option<&'static PathBuf> {
    BUNDLED_FONTS.get().filter(|dir| dir.is_dir())
}

/// Folders that hold installed fonts.
pub fn font_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "macos")]
    {
        dirs.push("/System/Library/Fonts".into());
        dirs.push("/System/Library/Fonts/Supplemental".into());
        dirs.push("/Library/Fonts".into());
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join("Library/Fonts"));
        }
        for app in ["Word", "PowerPoint", "Excel", "Outlook", "OneNote"] {
            dirs.push(
                format!("/Applications/Microsoft {app}.app/Contents/Resources/DFonts").into(),
            );
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(windir) = std::env::var_os("WINDIR") {
            dirs.push(PathBuf::from(windir).join("Fonts"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local);
            dirs.push(local.join("Microsoft/Windows/Fonts"));
            // Fonts Office downloads when a document uses them, such as Aptos.
            dirs.push(local.join("Microsoft/FontCache/4/CloudFonts"));
        }
    }
    #[cfg(target_os = "linux")]
    {
        dirs.push("/usr/share/fonts".into());
        dirs.push("/usr/local/share/fonts".into());
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(&home).join(".local/share/fonts"));
            dirs.push(PathBuf::from(home).join(".fonts"));
        }
    }
    dirs.extend(bundled_dir().cloned());
    dirs.extend(ADDED_FONTS.get().cloned());
    dirs.into_iter().filter(|dir| dir.is_dir()).collect()
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            FONT_EXTENSIONS
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(extension))
        })
}

fn is_hidden(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with('.'))
}

/// Font files in a folder and its subfolders (a few levels deep).
fn collect_files(dir: &Path, depth: u32, files: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if is_hidden(&path) {
            continue;
        }
        if path.is_dir() {
            if depth > 0 {
                collect_files(&path, depth - 1, files);
            }
        } else if is_font_file(&path) {
            files.push(path);
        }
    }
}

/// Characters 0x80–0xFF of the Mac Roman encoding.
const MAC_ROMAN_HIGH: &str = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\u{F8FF}ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";

/// A Macintosh-platform name in the Roman script (older Apple fonts only have these).
fn mac_roman(name: &ttf_parser::name::Name) -> Option<String> {
    if name.platform_id != ttf_parser::PlatformId::Macintosh || name.encoding_id != 0 {
        return None;
    }
    let high: Vec<char> = MAC_ROMAN_HIGH.chars().collect();
    name.name
        .iter()
        .map(|&byte| {
            if byte < 0x80 {
                Some(byte as char)
            } else {
                high.get(byte as usize - 0x80).copied()
            }
        })
        .collect()
}

/// The first readable name with one of the ids, in order of preference.
fn name_of(face: &ttf_parser::Face, ids: &[u16]) -> Option<String> {
    for id in ids {
        let english = face
            .names()
            .into_iter()
            .filter(|name| name.name_id == *id)
            .filter_map(|name| {
                let text = name.to_string().or_else(|| mac_roman(&name))?;
                // Prefer US English (Windows 0x0409, Mac 0).
                let rank = match name.language_id {
                    0x0409 => 0,
                    0 => 1,
                    _ => 2,
                };
                Some((rank, text))
            })
            .min_by_key(|(rank, _)| *rank);
        if let Some((_, text)) = english {
            let text = text.trim().to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }
    None
}

/// The faces in one font file.
pub fn faces_in(path: &Path, data: &[u8]) -> Vec<FontFace> {
    let own_dirs = [bundled_dir(), ADDED_FONTS.get()];
    let bundled = own_dirs
        .into_iter()
        .flatten()
        .any(|dir| path.starts_with(dir));
    use ttf_parser::name_id;
    let count = ttf_parser::fonts_in_collection(data).unwrap_or(1);
    let mut faces = Vec::new();
    for index in 0..count {
        let Ok(face) = ttf_parser::Face::parse(data, index) else {
            continue;
        };
        let Some(family) = name_of(&face, &[name_id::TYPOGRAPHIC_FAMILY, name_id::FAMILY]) else {
            continue;
        };
        // Fonts whose names start with a dot are private to the system.
        if family.starts_with('.') {
            continue;
        }
        let style = name_of(&face, &[name_id::TYPOGRAPHIC_SUBFAMILY, name_id::SUBFAMILY])
            .unwrap_or_else(|| "Regular".into());
        let postscript = name_of(&face, &[name_id::POST_SCRIPT_NAME]).unwrap_or_default();
        let tables = face.tables();
        faces.push(FontFace {
            family,
            style,
            postscript,
            path: path.to_string_lossy().into_owned(),
            index,
            weight: face.weight().to_number(),
            italic: face.is_italic() || face.is_oblique(),
            cff: tables.cff.is_some() || tables.cff2.is_some(),
            bundled,
            // Ka and the vowel sign i: a real Bangla font, not one with a few stray letters.
            bengali: face.glyph_index('\u{0995}').is_some()
                && face.glyph_index('\u{09BF}').is_some(),
        });
    }
    faces
}

/// Every installed font face, sorted by family and weight.
pub fn list_fonts() -> Vec<FontFace> {
    let mut files = Vec::new();
    for dir in font_dirs() {
        collect_files(&dir, 3, &mut files);
    }
    files.sort();
    files.dedup();
    let mut faces = Vec::new();
    for path in files {
        let small_enough = fs::metadata(&path).is_ok_and(|meta| meta.len() <= MAX_FONT_FILE);
        if !small_enough {
            continue;
        }
        if let Ok(data) = fs::read(&path) {
            faces.extend(faces_in(&path, &data));
        }
    }
    // An installed copy of a font that also comes with the app is the one listed: the page
    // can show it without loading it.
    faces.sort_by(|a, b| {
        a.family
            .to_lowercase()
            .cmp(&b.family.to_lowercase())
            .then(a.italic.cmp(&b.italic))
            .then(a.weight.cmp(&b.weight))
            .then(a.bundled.cmp(&b.bundled))
    });
    faces.dedup_by(|a, b| a.family == b.family && a.style == b.style);
    faces
}

/// Whether `path` is a font file inside one of the font folders.
fn is_installed_font(path: &Path) -> bool {
    let Ok(real) = path.canonicalize() else {
        return false;
    };
    is_font_file(&real)
        && font_dirs()
            .iter()
            .filter_map(|dir| dir.canonicalize().ok())
            .any(|dir| real.starts_with(dir))
}

fn read_u16(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

fn read_u32(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

/// One face of a font collection (.ttc) as a standalone font file, which PDF writers can embed.
pub fn extract_face(data: &[u8], index: u32) -> Option<Vec<u8>> {
    if data.get(0..4)? != b"ttcf" {
        return (index == 0).then(|| data.to_vec());
    }
    let count = read_u32(data, 8)?;
    if index >= count {
        return None;
    }
    let start = read_u32(data, 12 + 4 * index as usize)? as usize;
    let tables = read_u16(data, start + 4)? as usize;
    let header_len = 12 + 16 * tables;
    let mut out = Vec::with_capacity(header_len);
    out.extend_from_slice(data.get(start..start + 12)?);
    out.resize(header_len, 0);
    for table in 0..tables {
        let record = start + 12 + 16 * table;
        let tag = data.get(record..record + 4)?;
        let checksum = read_u32(data, record + 4)?;
        let offset = read_u32(data, record + 8)? as usize;
        let length = read_u32(data, record + 12)? as usize;
        let body = data.get(offset..offset + length)?;
        let new_offset = out.len() as u32;
        let target = 12 + 16 * table;
        out[target..target + 4].copy_from_slice(tag);
        out[target + 4..target + 8].copy_from_slice(&checksum.to_be_bytes());
        out[target + 8..target + 12].copy_from_slice(&new_offset.to_be_bytes());
        out[target + 12..target + 16].copy_from_slice(&(length as u32).to_be_bytes());
        out.extend_from_slice(body);
        while out.len() % 4 != 0 {
            out.push(0);
        }
    }
    Some(out)
}

/// The bytes of one installed font face, as a standalone font file.
pub fn read_font(path: &Path, index: u32) -> Result<Vec<u8>, String> {
    if !is_installed_font(path) {
        return Err(format!("{} is not an installed font.", path.display()));
    }
    let data = fs::read(path).map_err(|error| error.to_string())?;
    extract_face(&data, index).ok_or_else(|| format!("{} has no font {index}.", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_installed_fonts_and_reads_them_back() {
        let faces = list_fonts();
        let Some(face) = faces.first() else {
            // A machine without fonts (some CI containers) has nothing to check.
            return;
        };
        assert!(!face.family.is_empty());
        let bytes = read_font(Path::new(&face.path), face.index).expect("font bytes");
        let parsed = ttf_parser::Face::parse(&bytes, 0).expect("standalone font parses");
        assert!(parsed.number_of_glyphs() > 0);
    }

    #[test]
    fn extracts_every_face_of_a_collection() {
        let Some(collection) = list_fonts().into_iter().find(|face| face.index > 0) else {
            return;
        };
        let data = fs::read(&collection.path).unwrap();
        let bytes = extract_face(&data, collection.index).unwrap();
        let face = ttf_parser::Face::parse(&bytes, 0).unwrap();
        let family = name_of(
            &face,
            &[
                ttf_parser::name_id::TYPOGRAPHIC_FAMILY,
                ttf_parser::name_id::FAMILY,
            ],
        );
        assert_eq!(family.as_deref(), Some(collection.family.as_str()));
    }

    #[test]
    fn lists_the_fonts_that_come_with_the_app() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fonts");
        set_bundled_dir(dir.clone());
        let faces = list_fonts();
        for family in [
            "Noto Sans Bengali",
            "Hind Siliguri",
            "Carlito",
            "Roboto",
            "Lora",
        ] {
            let face = faces
                .iter()
                .find(|face| face.family == family)
                .unwrap_or_else(|| panic!("{family} is listed"));
            let bytes = read_font(Path::new(&face.path), face.index).expect("readable");
            assert!(ttf_parser::Face::parse(&bytes, 0).is_ok());
        }
        let bold = faces
            .iter()
            .find(|face| face.family == "Roboto" && face.weight == 700 && face.italic)
            .expect("Roboto Bold Italic");
        assert_eq!(bold.style, "Bold Italic");
        assert!(!bold.bengali);
        assert!(faces
            .iter()
            .filter(|face| face.family.contains("Bengali") || face.family == "Hind Siliguri")
            .all(|face| face.bengali));
        assert!(faces
            .iter()
            .filter(|face| face.path.starts_with(dir.to_str().unwrap()))
            .all(|face| face.bundled));
    }

    #[test]
    fn refuses_files_outside_the_font_folders() {
        assert!(read_font(Path::new("/etc/hosts"), 0).is_err());
        assert!(read_font(Path::new("/nonexistent/font.ttf"), 0).is_err());
    }
}
