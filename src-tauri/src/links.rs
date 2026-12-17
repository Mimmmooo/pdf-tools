//! Opening the project's own web pages and e-mail address in the user's browser or mail app.

use crate::system;

/// The only addresses the app ever opens. The page can pick one, not make one up.
const LINKS: &[(&str, &str)] = &[
    ("repository", "https://github.com/Mimmmooo/pdf-tools"),
    ("mim", "https://github.com/Mimmmooo"),
    ("ayon", "https://github.com/hasiiib"),
    (
        "suggestion",
        "mailto:hasiibur.rahmaan@gmail.com?subject=PDF%20Studio%20suggestion",
    ),
];

fn address(name: &str) -> Option<&'static str> {
    LINKS
        .iter()
        .find(|(link, _)| *link == name)
        .map(|(_, address)| *address)
}

#[tauri::command]
pub fn open_link(name: String) -> Result<(), String> {
    let address = address(&name).ok_or("Unknown link.")?;
    let mut command = if cfg!(target_os = "macos") {
        system::command("/usr/bin/open")
    } else if cfg!(target_os = "windows") {
        let mut command = system::command("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else {
        system::command("xdg-open")
    };
    command
        .arg(address)
        .spawn()
        .map(drop)
        .map_err(|error| format!("Could not open {address}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_known_links_only() {
        assert_eq!(address("ayon"), Some("https://github.com/hasiiib"));
        assert_eq!(address("https://example.com"), None);
        assert_eq!(address("file:///etc/passwd"), None);
    }
}
