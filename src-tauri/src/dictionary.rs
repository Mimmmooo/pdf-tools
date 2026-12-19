//! Reading the built-in dictionary (the `dictionary` resource folder, made by
//! `scripts/build-dictionary.py`). Each language is one file of small gzip blocks, so a lookup
//! reads and unpacks only a few kilobytes. `src/lib/dictionary` knows what is in them.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use flate2::read::GzDecoder;
use tauri::ipc::Response;
use tauri::Manager;

const FILES: &[&str] = &["en.index", "en.dict", "bn.index", "bn.dict"];

/// No block or index is larger than this when unpacked; a damaged file must not fill the memory.
const MAX_UNPACKED: u64 = 64 << 20;

fn read_block(path: &Path, offset: u64, length: Option<u64>) -> io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = Vec::new();
    GzDecoder::new(file.take(length.unwrap_or(u64::MAX)))
        .take(MAX_UNPACKED)
        .read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// One unpacked block of a dictionary file, or the whole file without `length`.
#[tauri::command]
pub async fn read_dictionary(
    app: tauri::AppHandle,
    file: String,
    offset: u64,
    length: Option<u64>,
) -> Result<Response, String> {
    if !FILES.contains(&file.as_str()) {
        return Err("Unknown dictionary file.".into());
    }
    let folder = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("dictionary");
    tauri::async_runtime::spawn_blocking(move || read_block(&folder.join(file), offset, length))
        .await
        .map_err(|error| error.to_string())?
        .map(Response::new)
        .map_err(|error| format!("The dictionary could not be read: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;

    #[test]
    fn unpacks_one_block() {
        let pack = |text: &str| {
            let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
            encoder.write_all(text.as_bytes()).unwrap();
            encoder.finish().unwrap()
        };
        let (first, second) = (pack("apple"), pack("বাংলা"));
        let path =
            std::env::temp_dir().join(format!("pdf-studio-dictionary-{}", std::process::id()));
        std::fs::write(&path, [first.clone(), second.clone()].concat()).unwrap();

        let read = |offset: usize, length: usize| {
            String::from_utf8(read_block(&path, offset as u64, Some(length as u64)).unwrap())
                .unwrap()
        };
        assert_eq!(read(0, first.len()), "apple");
        assert_eq!(read(first.len(), second.len()), "বাংলা");
        assert_eq!(read_block(&path, 0, None).unwrap(), b"apple");
        assert!(read_block(&path, 3, Some(4)).is_err());
        std::fs::remove_file(path).unwrap();
    }
}
