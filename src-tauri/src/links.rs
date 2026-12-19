//! Opening web pages and e-mail addresses in the user's browser or mail app: the project's own,
//! and the links of a PDF that the user clicks.

use crate::system;

/// The app's own links. The page can pick one, not make one up.
const LINKS: &[(&str, &str)] = &[
    ("repository", "https://github.com/Mimmmooo/pdf-tools"),
    ("mim", "https://github.com/Mimmmooo"),
    ("ayon", "https://github.com/hasiiib"),
    (
        "suggestion",
        "mailto:hasiibur.rahmaan@gmail.com?subject=PDF%20Studio%20suggestion",
    ),
    ("section-planner", "https://section-planner.pages.dev/"),
    ("fee-calculator", "https://uiu-fee.pages.dev"),
    ("study-rag", "https://github.com/Mimmmooo/StudyRAG"),
    (
        "travel-partner",
        "https://github.com/hasiiib/Travel-Partner",
    ),
    (
        "download-manager",
        "https://github.com/hasiiib/download-manager",
    ),
    (
        "earbud-manager",
        "https://github.com/Mimmmooo/earbud-manager",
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
    open(address(&name).ok_or("Unknown link.")?)
}

/// Whether a PDF may open this: a web page or an e-mail address, written the way `URL.href`
/// writes it. Never a file or another app, and nothing a command line could misread.
fn is_web_address(address: &str) -> bool {
    ["https://", "http://", "mailto:"]
        .iter()
        .any(|start| address.len() > start.len() && address.starts_with(start))
        && address.len() <= 8192
        && address
            .bytes()
            .all(|byte| byte.is_ascii_graphic() && byte != b'"')
}

/// Open a link of a PDF that the user clicked.
#[tauri::command]
pub fn open_web_link(address: String) -> Result<(), String> {
    if !is_web_address(&address) {
        return Err("Only web pages and e-mail addresses can be opened.".into());
    }
    open(&address)
}

fn open(address: &str) -> Result<(), String> {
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

    #[test]
    fn pdf_links_lead_to_the_web_only() {
        assert!(is_web_address("https://example.com/a%20b?c=d&e#f"));
        assert!(is_web_address("http://example.com"));
        assert!(is_web_address("mailto:someone@example.com"));
        for address in [
            "https://",
            "file:///etc/passwd",
            "smb://server/share",
            "-a Calculator",
            "/Applications/Calculator.app",
            "https://example.com/ --flag",
            "https://example.com/\"x",
            "https://example.com/\n",
        ] {
            assert!(!is_web_address(address), "{address}");
        }
    }
}
