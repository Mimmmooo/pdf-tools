//! Starting programs that belong to the operating system.

use std::ffi::OsStr;
use std::process::Command;

/// Settings that the AppImage launcher points at the app's own copies of GTK and other
/// libraries. Programs that are not part of the app must not see them.
const LAUNCHER_VARIABLES: &[&str] = &[
    "LD_LIBRARY_PATH",
    "LD_PRELOAD",
    "PYTHONHOME",
    "PYTHONPATH",
    "GIO_MODULE_DIR",
    "GIO_EXTRA_MODULES",
    "GDK_PIXBUF_MODULE_FILE",
    "GTK_PATH",
    "GTK_DATA_PREFIX",
    "GTK_EXE_PREFIX",
    "GTK_IM_MODULE_FILE",
    "GSETTINGS_SCHEMA_DIR",
];

/// A program that is not part of the app, started in a clean environment.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    for variable in LAUNCHER_VARIABLES {
        command.env_remove(variable);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // Without this, Windows shows a black console window while a command-line tool runs.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// A program in Windows' own folder. Never looked up in other folders, where another program
/// could have the same name.
#[cfg(target_os = "windows")]
pub fn windows_program(name: &str) -> std::path::PathBuf {
    let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    std::path::PathBuf::from(windows)
        .join("System32")
        .join(name)
}
