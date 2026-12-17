//! The app's icon in the dock and app menu of a Linux desktop.
//!
//! Wayland desktops ignore icons set on a window: they look up the name in the app's `.desktop`
//! file. An icon with that name in the user's own icon folder comes before the package's. (A
//! changed copy of the `.desktop` file would work too, but then GNOME no longer knows that the
//! app is running.)

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Icon folders of the package. Desktops take the closest size, so each one is needed.
const SIZES: &[&str] = &["32x32", "128x128", "256x256@2", "512x512"];
const PROGRAM: &str = "/usr/bin/pdf-studio";

/// Show `png` as the app's icon, or the icon of the package when there is none.
pub fn set_icon(png: Option<&[u8]>) -> io::Result<()> {
    // Only the installed app has an entry in the menu; an AppImage has none.
    if std::env::current_exe()? != Path::new(PROGRAM) {
        return Ok(());
    }
    let Some(folder) = user_data() else {
        return Ok(());
    };
    if update(&folder.join("icons/hicolor"), png)? {
        std::thread::spawn(move || {
            // GNOME looks for new icons at most once in five seconds.
            for wait in [0, 6] {
                std::thread::sleep(Duration::from_secs(wait));
                if let Err(error) = redraw(&folder.join("applications")) {
                    log::warn!("Could not refresh the dock: {error}");
                }
            }
        });
    }
    Ok(())
}

/// Desktops draw their app icons again when something happens in the folder of app entries.
fn redraw(entries: &Path) -> io::Result<()> {
    let signal = entries.join(format!(".pdf-studio-{}.part", std::process::id()));
    fs::create_dir_all(entries)?;
    fs::write(&signal, "")?;
    fs::remove_file(signal)
}

fn user_data() -> Option<PathBuf> {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")))
}

/// Returns whether anything changed.
fn update(theme: &Path, png: Option<&[u8]>) -> io::Result<bool> {
    let mut changed = false;
    for size in SIZES {
        let folder = theme.join(size).join("apps");
        let icon = folder.join("pdf-studio.png");
        // Every change passes through the top folder: desktops look there for news.
        let passing = theme.join(".pdf-studio.part");
        match png {
            Some(png) => {
                if fs::read(&icon).is_ok_and(|current| current == png) {
                    continue;
                }
                fs::create_dir_all(&folder)?;
                fs::write(&passing, png)?;
                fs::rename(&passing, &icon)?;
                changed = true;
            }
            None if icon.exists() => {
                fs::rename(&icon, &passing)?;
                fs::remove_file(&passing)?;
                changed = true;
            }
            None => {}
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_the_theme_and_goes_back() {
        let theme = std::env::temp_dir().join(format!("pdf-studio-icons-{}", std::process::id()));
        let _ = fs::remove_dir_all(&theme);
        let icon = theme.join("128x128/apps/pdf-studio.png");

        assert!(!update(&theme, None).unwrap());
        assert!(!theme.exists());
        assert!(update(&theme, Some(b"red")).unwrap());
        assert!(!update(&theme, Some(b"red")).unwrap());
        assert_eq!(fs::read(&icon).unwrap(), b"red");
        update(&theme, Some(b"green")).unwrap();
        assert_eq!(fs::read(&icon).unwrap(), b"green");
        assert!(!theme.join(".pdf-studio.part").exists());
        update(&theme, None).unwrap();
        assert!(!icon.exists());
        fs::remove_dir_all(theme).unwrap();
    }
}
