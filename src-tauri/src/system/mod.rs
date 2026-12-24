use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum KeepAwakeMode {
    Off,
    #[default]
    Model,
    ModelAndWatch,
    Always,
}

/// Desktop-only Keep-Awake coordinator.
/// Prevents the display from dimming and the computer from sleeping according to
/// `KeepAwakeMode` and independent trigger sources (active LLM requests, running Watch
/// projects, or always-on mode). Uses a single dedicated worker thread holding at most
/// one OS wake-lock handle so concurrent triggers never conflict or release prematurely.
/// No-op on Android.
pub struct KeepAwakeCoordinator {
    mode: KeepAwakeMode,
    active_requests: usize,
    active_watch_projects: BTreeSet<String>,
    active: bool,
    #[cfg(not(target_os = "android"))]
    tx: std::sync::Mutex<std::sync::mpsc::Sender<bool>>,
}

impl KeepAwakeCoordinator {
    pub fn new(mode: KeepAwakeMode) -> Self {
        #[cfg(not(target_os = "android"))]
        let tx = {
            let (sender, receiver) = std::sync::mpsc::channel::<bool>();
            let _ = std::thread::Builder::new()
                .name("mwai-keepawake".to_string())
                .spawn(move || {
                    let mut guard: Option<keepawake::KeepAwake> = None;
                    while let Ok(should_hold) = receiver.recv() {
                        if should_hold && guard.is_none() {
                            if let Ok(handle) = keepawake::Builder::default()
                                .display(true)
                                .idle(true)
                                .sleep(true)
                                .reason("mwai active tasks or watch")
                                .app_name("mwai")
                                .create()
                            {
                                guard = Some(handle);
                            }
                        } else if !should_hold && guard.is_some() {
                            guard = None;
                        }
                    }
                });
            std::sync::Mutex::new(sender)
        };

        let mut coordinator = Self {
            mode,
            active_requests: 0,
            active_watch_projects: BTreeSet::new(),
            active: false,
            #[cfg(not(target_os = "android"))]
            tx,
        };
        coordinator.reconcile();
        coordinator
    }

    pub fn mode(&self) -> KeepAwakeMode {
        self.mode
    }

    pub fn is_enabled(&self) -> bool {
        self.mode != KeepAwakeMode::Off
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn should_hold_lock(&self) -> bool {
        match self.mode {
            KeepAwakeMode::Off => false,
            KeepAwakeMode::Model => self.active_requests > 0,
            KeepAwakeMode::ModelAndWatch => {
                self.active_requests > 0 || !self.active_watch_projects.is_empty()
            }
            KeepAwakeMode::Always => true,
        }
    }

    pub fn set_mode(&mut self, mode: KeepAwakeMode) -> bool {
        self.mode = mode;
        self.reconcile();
        self.active
    }

    pub fn set_enabled(&mut self, enabled: bool, active_requests: usize) {
        self.mode = if enabled {
            KeepAwakeMode::Model
        } else {
            KeepAwakeMode::Off
        };
        self.active_requests = active_requests;
        self.reconcile();
    }

    pub fn set_watch_projects(&mut self, project_ids: Vec<String>) -> bool {
        self.active_watch_projects = project_ids
            .into_iter()
            .map(|id| id.trim().to_string())
            .filter(|id| !id.is_empty())
            .collect();
        self.reconcile();
        self.active
    }

    pub fn sync(&mut self, active_requests: usize) {
        self.active_requests = active_requests;
        self.reconcile();
    }

    fn reconcile(&mut self) {
        let should_hold = self.should_hold_lock();
        self.apply_lock(should_hold);
    }

    #[cfg(not(target_os = "android"))]
    fn apply_lock(&mut self, should_hold: bool) {
        if self.active == should_hold {
            return;
        }
        if let Ok(sender) = self.tx.lock() {
            if sender.send(should_hold).is_ok() {
                self.active = should_hold;
            }
        }
    }

    #[cfg(target_os = "android")]
    fn apply_lock(&mut self, _should_hold: bool) {
        self.active = false;
    }
}

/// Checks whether mwai is currently registered to launch at user login / PC boot.
/// Always returns `false` on Android.
pub fn is_autostart_enabled() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("reg.exe")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "mwai",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    #[cfg(target_os = "linux")]
    {
        linux_autostart_path()
            .map(|p| p.is_file())
            .unwrap_or(false)
    }

    #[cfg(target_os = "macos")]
    {
        macos_autostart_path()
            .map(|p| p.is_file())
            .unwrap_or(false)
    }

    #[cfg(target_os = "android")]
    {
        false
    }
}

/// Enables or disables launching mwai automatically on PC boot / user login.
/// Returns an error on Android where OS autostart is not applicable.
pub fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let output = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Не удалось определить путь к mwai.exe: {e}"))?;
            let quoted = format!("\"{}\"", exe.to_string_lossy());
            std::process::Command::new("reg.exe")
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "mwai",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &quoted,
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("Не удалось вызвать reg.exe: {e}"))?
        } else {
            let out = std::process::Command::new("reg.exe")
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "mwai",
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("Не удалось вызвать reg.exe: {e}"))?;
            if !out.status.success() && !is_autostart_enabled() {
                return Ok(false);
            }
            out
        };
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                "Ошибка обновления записи автозапуска Windows".to_string()
            } else {
                stderr
            });
        }
        Ok(enabled)
    }

    #[cfg(target_os = "linux")]
    {
        let path = linux_autostart_path()
            .ok_or_else(|| "Не удалось определить папку ~/.config/autostart".to_string())?;
        if enabled {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Не удалось создать папку autostart: {e}"))?;
            }
            let exe = std::env::current_exe()
                .map_err(|e| format!("Не удалось определить путь к бинарнику mwai: {e}"))?;
            let escaped_exec = exe.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
            let desktop_entry = format!(
                "[Desktop Entry]\nType=Application\nName=mwai\nComment=AI client and autonomous agent workstation\nExec=\"{escaped_exec}\"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n"
            );
            std::fs::write(&path, desktop_entry)
                .map_err(|e| format!("Не удалось записать mwai.desktop: {e}"))?;
        } else if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Не удалось удалить mwai.desktop: {e}"))?;
        }
        Ok(enabled)
    }

    #[cfg(target_os = "macos")]
    {
        let path = macos_autostart_path()
            .ok_or_else(|| "Не удалось определить папку ~/Library/LaunchAgents".to_string())?;
        if enabled {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Не удалось создать папку LaunchAgents: {e}"))?;
            }
            let exe = std::env::current_exe()
                .map_err(|e| format!("Не удалось определить путь к mwai: {e}"))?;
            let escaped_exec = xml_escape(&exe.to_string_lossy());
            let plist = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key>\n  <string>mwar.ru.mwai</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>{escaped_exec}</string>\n  </array>\n  <key>RunAtLoad</key>\n  <true/>\n</dict>\n</plist>\n"
            );
            std::fs::write(&path, plist)
                .map_err(|e| format!("Не удалось записать LaunchAgent: {e}"))?;
        } else if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Не удалось удалить LaunchAgent: {e}"))?;
        }
        Ok(enabled)
    }

    #[cfg(target_os = "android")]
    {
        if enabled {
            Err("Автозапуск при включении ПК недоступен на Android".to_string())
        } else {
            Ok(false)
        }
    }
}

#[cfg(target_os = "linux")]
fn linux_autostart_path() -> Option<std::path::PathBuf> {
    dirs::config_dir().map(|dir| dir.join("autostart").join("mwai.desktop"))
}

#[cfg(target_os = "macos")]
fn macos_autostart_path() -> Option<std::path::PathBuf> {
    dirs::home_dir().map(|dir| {
        dir.join("Library")
            .join("LaunchAgents")
            .join("mwar.ru.mwai.plist")
    })
}

#[cfg(target_os = "macos")]
fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

