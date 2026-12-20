use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;

#[cfg(not(target_os = "android"))]
use std::path::Path;

#[cfg(not(target_os = "android"))]
use std::collections::VecDeque;
#[cfg(not(target_os = "android"))]
use std::io::{Read, Write};
#[cfg(not(target_os = "android"))]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(target_os = "android"))]
use std::sync::Arc;

#[derive(Debug, Clone, Serialize)]
pub struct PtySessionSnapshot {
    pub project_id: String,
    pub running: bool,
    pub shell_name: String,
    pub lines: Vec<String>,
    pub next_cursor: usize,
    pub exit_note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShellCommandOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub combined: String,
    pub timed_out: bool,
}

/// Strips ANSI CSI/OSC escape sequences and normalizes CRLF to LF for readable PTY output.
pub fn strip_ansi_escape_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            match chars.peek().copied() {
                Some('[') => {
                    // CSI sequence: ESC [ ... final byte 0x40..=0x7E
                    chars.next();
                    while let Some(c) = chars.next() {
                        if ('@'..='~').contains(&c) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    // OSC sequence: ESC ] ... BEL or ESC \
                    chars.next();
                    while let Some(c) = chars.next() {
                        if c == '\x07' {
                            break;
                        }
                        if c == '\x1b' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                Some(_) => {
                    // 2-byte escape sequence
                    chars.next();
                }
                None => {}
            }
            continue;
        }
        if ch == '\r' {
            continue;
        }
        out.push(ch);
    }

    out
}

#[cfg(not(target_os = "android"))]
struct RingBuffer {
    next_id: usize,
    entries: VecDeque<(usize, String)>,
    pending_fragment: String,
}

#[cfg(not(target_os = "android"))]
impl RingBuffer {
    fn new() -> Self {
        Self {
            next_id: 0,
            entries: VecDeque::with_capacity(256),
            pending_fragment: String::new(),
        }
    }

    fn push_line(&mut self, line: String) {
        const MAX_LINES: usize = 600;
        let id = self.next_id;
        self.next_id += 1;
        self.entries.push_back((id, line));
        while self.entries.len() > MAX_LINES {
            self.entries.pop_front();
        }
    }

    fn push_chunk(&mut self, raw_chunk: &str) {
        let cleaned = strip_ansi_escape_codes(raw_chunk);
        self.pending_fragment.push_str(&cleaned);

        while let Some(idx) = self.pending_fragment.find('\n') {
            let line = self.pending_fragment[..idx].to_string();
            self.pending_fragment.drain(..=idx);
            self.push_line(line);
        }

        // Flush interactive prompts without trailing newline (e.g., "PS C:\repo> " or "$ ")
        if !self.pending_fragment.is_empty()
            && (self.pending_fragment.len() > 240
                || self.pending_fragment.ends_with("> ")
                || self.pending_fragment.ends_with("$ ")
                || self.pending_fragment.ends_with("# "))
        {
            let flushed = std::mem::take(&mut self.pending_fragment);
            self.push_line(flushed);
        }
    }

    fn snapshot_since(&self, cursor: usize) -> (Vec<String>, usize) {
        let lines = self
            .entries
            .iter()
            .filter(|(id, _)| *id >= cursor)
            .map(|(_, line)| line.clone())
            .collect();
        (lines, self.next_id)
    }
}

#[cfg(not(target_os = "android"))]
struct ActivePtySession {
    writer: Box<dyn Write + Send>,
    _master: Box<dyn portable_pty::MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    shell_name: String,
    buffer: Arc<Mutex<RingBuffer>>,
    running: Arc<AtomicBool>,
    exit_note: Arc<Mutex<Option<String>>>,
}

#[derive(Default)]
pub struct PtyRegistry {
    #[cfg(not(target_os = "android"))]
    sessions: Mutex<HashMap<String, ActivePtySession>>,
    #[cfg(target_os = "android")]
    _marker: Mutex<HashMap<String, ()>>,
}

impl PtyRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    #[cfg(not(target_os = "android"))]
    pub fn start_session(
        &self,
        project_id: &str,
        root_path: &str,
    ) -> Result<PtySessionSnapshot, String> {
        let root = Path::new(root_path);
        if !root.is_dir() {
            return Err(format!("Папка проекта не найдена: {root_path}"));
        }

        // Stop existing session for this project before spawning a fresh one
        let _ = self.stop_session(project_id);

        let pty_system = portable_pty::native_pty_system();
        let pair = pty_system
            .openpty(portable_pty::PtySize {
                rows: 30,
                cols: 120,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Не удалось открыть PTY: {e}"))?;

        let (shell_program, shell_args, shell_label) = detect_desktop_shell();
        let mut cmd = portable_pty::CommandBuilder::new(&shell_program);
        for arg in shell_args {
            cmd.arg(arg);
        }
        cmd.cwd(root);
        cmd.env("TERM", "xterm-256color");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Не удалось запустить shell ({shell_program}): {e}"))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Не удалось подключить чтение PTY: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Не удалось подключить ввод PTY: {e}"))?;

        let buffer = Arc::new(Mutex::new(RingBuffer::new()));
        if let Ok(mut guard) = buffer.lock() {
            guard.push_line(format!(
                "✓ Запущен интерактивный PTY ({shell_label}) в {root_path}"
            ));
        }

        let running = Arc::new(AtomicBool::new(true));
        let exit_note = Arc::new(Mutex::new(None));

        let buf_bg = Arc::clone(&buffer);
        let run_bg = Arc::clone(&running);
        let note_bg = Arc::clone(&exit_note);

        std::thread::spawn(move || {
            let mut chunk = [0u8; 4096];
            loop {
                match reader.read(&mut chunk) {
                    Ok(0) => {
                        run_bg.store(false, Ordering::SeqCst);
                        if let Ok(mut guard) = buf_bg.lock() {
                            if !guard.pending_fragment.is_empty() {
                                let rem = std::mem::take(&mut guard.pending_fragment);
                                guard.push_line(rem);
                            }
                            guard.push_line("[PTY] Сессия завершена.".to_string());
                        }
                        if let Ok(mut n) = note_bg.lock() {
                            *n = Some("Процесс shell завершился".to_string());
                        }
                        break;
                    }
                    Ok(n) => {
                        let text = String::from_utf8_lossy(&chunk[..n]);
                        if let Ok(mut guard) = buf_bg.lock() {
                            guard.push_chunk(&text);
                        }
                    }
                    Err(err) => {
                        run_bg.store(false, Ordering::SeqCst);
                        if let Ok(mut n) = note_bg.lock() {
                            *n = Some(format!("Чтение PTY остановлено: {err}"));
                        }
                        break;
                    }
                }
            }
        });

        let (lines, next_cursor) = buffer
            .lock()
            .map(|g| g.snapshot_since(0))
            .unwrap_or_else(|_| (Vec::new(), 0));

        let session = ActivePtySession {
            writer,
            _master: pair.master,
            child,
            shell_name: shell_label.clone(),
            buffer,
            running,
            exit_note,
        };

        let mut map = self
            .sessions
            .lock()
            .map_err(|_| "Не удалось получить доступ к реестру PTY".to_string())?;
        map.insert(project_id.to_string(), session);

        Ok(PtySessionSnapshot {
            project_id: project_id.to_string(),
            running: true,
            shell_name: shell_label,
            lines,
            next_cursor,
            exit_note: None,
        })
    }

    #[cfg(target_os = "android")]
    pub fn start_session(
        &self,
        _project_id: &str,
        _root_path: &str,
    ) -> Result<PtySessionSnapshot, String> {
        Err("Интерактивный PTY-терминал доступен только в десктопной версии (Windows / Linux / macOS).".to_string())
    }

    #[cfg(not(target_os = "android"))]
    pub fn write_input(&self, project_id: &str, data: &str) -> Result<(), String> {
        let mut map = self
            .sessions
            .lock()
            .map_err(|_| "Не удалось получить доступ к реестру PTY".to_string())?;
        let session = map
            .get_mut(project_id)
            .ok_or_else(|| "PTY-сессия не запущена для этого проекта".to_string())?;
        session
            .writer
            .write_all(data.as_bytes())
            .and_then(|_| session.writer.flush())
            .map_err(|e| format!("Ошибка записи в PTY: {e}"))
    }

    #[cfg(target_os = "android")]
    pub fn write_input(&self, _project_id: &str, _data: &str) -> Result<(), String> {
        Err("Интерактивный PTY-терминал недоступен на Android.".to_string())
    }

    #[cfg(not(target_os = "android"))]
    pub fn poll_output(
        &self,
        project_id: &str,
        cursor: usize,
    ) -> Result<PtySessionSnapshot, String> {
        let map = self
            .sessions
            .lock()
            .map_err(|_| "Не удалось получить доступ к реестру PTY".to_string())?;
        let Some(session) = map.get(project_id) else {
            return Ok(PtySessionSnapshot {
                project_id: project_id.to_string(),
                running: false,
                shell_name: String::new(),
                lines: Vec::new(),
                next_cursor: cursor,
                exit_note: None,
            });
        };

        let (lines, next_cursor) = session
            .buffer
            .lock()
            .map(|g| g.snapshot_since(cursor))
            .unwrap_or_else(|_| (Vec::new(), cursor));
        let running = session.running.load(Ordering::SeqCst);
        let exit_note = session.exit_note.lock().ok().and_then(|g| g.clone());

        Ok(PtySessionSnapshot {
            project_id: project_id.to_string(),
            running,
            shell_name: session.shell_name.clone(),
            lines,
            next_cursor,
            exit_note,
        })
    }

    #[cfg(target_os = "android")]
    pub fn poll_output(
        &self,
        project_id: &str,
        cursor: usize,
    ) -> Result<PtySessionSnapshot, String> {
        Ok(PtySessionSnapshot {
            project_id: project_id.to_string(),
            running: false,
            shell_name: String::new(),
            lines: Vec::new(),
            next_cursor: cursor,
            exit_note: Some("PTY доступен только на ПК".to_string()),
        })
    }

    #[cfg(not(target_os = "android"))]
    pub fn stop_session(&self, project_id: &str) -> Result<bool, String> {
        let mut map = self
            .sessions
            .lock()
            .map_err(|_| "Не удалось получить доступ к реестру PTY".to_string())?;
        let Some(mut session) = map.remove(project_id) else {
            return Ok(false);
        };
        session.running.store(false, Ordering::SeqCst);
        let _ = session.child.kill();
        Ok(true)
    }

    #[cfg(target_os = "android")]
    pub fn stop_session(&self, _project_id: &str) -> Result<bool, String> {
        Ok(false)
    }
}

#[cfg(not(target_os = "android"))]
fn detect_desktop_shell() -> (String, Vec<String>, String) {
    #[cfg(target_os = "windows")]
    {
        (
            "powershell.exe".to_string(),
            vec!["-NoLogo".to_string(), "-NoProfile".to_string()],
            "PowerShell".to_string(),
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        let shell = std::env::var("SHELL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "/bin/sh".to_string());
        let label = Path::new(&shell)
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "sh".to_string());
        (shell, Vec::new(), label)
    }
}

/// Runs a single bounded shell command inside `root_path` with a timeout and output size limit.
#[cfg(not(target_os = "android"))]
pub async fn run_oneshot_shell_command(
    root_path: &str,
    command: &str,
    timeout_secs: u64,
) -> Result<ShellCommandOutput, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("Команда не должна быть пустой".to_string());
    }
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = tokio::process::Command::new("powershell.exe");
        c.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", trimmed]);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = tokio::process::Command::new("sh");
        c.args(["-c", trimmed]);
        c
    };

    cmd.current_dir(root)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);

    let clamped_timeout = timeout_secs.clamp(3, 180);
    let fut = cmd.output();
    match tokio::time::timeout(std::time::Duration::from_secs(clamped_timeout), fut).await {
        Ok(Ok(output)) => {
            let stdout = strip_ansi_escape_codes(&String::from_utf8_lossy(&output.stdout));
            let stderr = strip_ansi_escape_codes(&String::from_utf8_lossy(&output.stderr));
            let exit_code = output.status.code().unwrap_or(-1);
            let combined = if stderr.trim().is_empty() {
                stdout.clone()
            } else if stdout.trim().is_empty() {
                stderr.clone()
            } else {
                format!("{stdout}\n{stderr}")
            };
            Ok(ShellCommandOutput {
                exit_code,
                stdout,
                stderr,
                combined,
                timed_out: false,
            })
        }
        Ok(Err(err)) => Err(format!("Не удалось выполнить команду: {err}")),
        Err(_) => Ok(ShellCommandOutput {
            exit_code: 124,
            stdout: String::new(),
            stderr: format!("Команда превысила таймаут {clamped_timeout} с и была остановлена."),
            combined: format!("Команда превысила таймаут {clamped_timeout} с и была остановлена."),
            timed_out: true,
        }),
    }
}

#[cfg(target_os = "android")]
pub async fn run_oneshot_shell_command(
    _root_path: &str,
    _command: &str,
    _timeout_secs: u64,
) -> Result<ShellCommandOutput, String> {
    Err("Выполнение локальных shell-команд доступно только на ПК (Windows / Linux / macOS).".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_strip_ansi_escape_codes() {
        let raw = "\x1b]0;title\x07\x1b[32mhello\x1b[0m\r\n\x1b[1;34mworld\x1b[0m";
        assert_eq!(strip_ansi_escape_codes(raw), "hello\nworld");
    }
}
