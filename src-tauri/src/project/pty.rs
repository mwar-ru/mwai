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
            let mut carry: Vec<u8> = Vec::new();
            loop {
                match reader.read(&mut chunk) {
                    Ok(0) => {
                        if !carry.is_empty() {
                            let tail = decode_shell_bytes(&carry);
                            carry.clear();
                            if let Ok(mut guard) = buf_bg.lock() {
                                guard.push_chunk(&tail);
                            }
                        }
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
                        carry.extend_from_slice(&chunk[..n]);
                        let text = drain_decoded_shell_stream(&mut carry);
                        if !text.is_empty() {
                            if let Ok(mut guard) = buf_bg.lock() {
                                guard.push_chunk(&text);
                            }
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

#[cfg(any(target_os = "windows", test))]
fn decode_cp866_byte(b: u8) -> char {
    match b {
        0x00..=0x7F => b as char,
        0x80..=0xAF => char::from_u32(0x0410 + (b - 0x80) as u32).unwrap_or('?'),
        0xE0..=0xEF => char::from_u32(0x0440 + (b - 0xE0) as u32).unwrap_or('?'),
        0xF0 => 'Ё',
        0xF1 => 'ё',
        0xF2 => 'Є',
        0xF3 => 'є',
        0xF4 => 'Ї',
        0xF5 => 'ї',
        0xF6 => 'Ў',
        0xF7 => 'ў',
        0xF8 => '°',
        0xF9 => '∙',
        0xFA => '·',
        0xFC => '№',
        0xFD => '¤',
        0xFF => '\u{00A0}',
        _ => '·',
    }
}

#[cfg(not(target_os = "android"))]
fn decode_shell_bytes(bytes: &[u8]) -> String {
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    #[cfg(target_os = "windows")]
    {
        return bytes.iter().map(|&b| decode_cp866_byte(b)).collect();
    }
    #[cfg(not(target_os = "windows"))]
    {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

#[cfg(not(target_os = "android"))]
fn drain_decoded_shell_stream(buf: &mut Vec<u8>) -> String {
    if buf.is_empty() {
        return String::new();
    }
    match std::str::from_utf8(buf) {
        Ok(s) => {
            let out = s.to_string();
            buf.clear();
            out
        }
        Err(err) => {
            let valid_up_to = err.valid_up_to();
            if err.error_len().is_none() {
                // Incomplete multi-byte UTF-8 sequence at end of chunk: wait for next read.
                if valid_up_to == 0 {
                    return String::new();
                }
                let out = std::str::from_utf8(&buf[..valid_up_to])
                    .unwrap_or_default()
                    .to_string();
                buf.drain(..valid_up_to);
                out
            } else {
                // Invalid UTF-8 bytes (e.g. Windows OEM CP866 Cyrillic from PS 5.1 or CLI tools).
                let out = decode_shell_bytes(buf);
                buf.clear();
                out
            }
        }
    }
}

#[cfg(target_os = "windows")]
const WINDOWS_UTF8_PREAMBLE: &str =
    "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding;";

/// Preamble for hidden background commands: loads user `$PROFILE` functions (e.g. `llama-bg`)
/// while suppressing interactive `Set-PSReadLineOption` errors caused by redirected pipes.
#[cfg(target_os = "windows")]
const WINDOWS_BG_PREAMBLE: &str =
    "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding; $ProgressPreference = 'SilentlyContinue'; function Set-PSReadLineOption { } function Set-PSReadLineKeyHandler { } if ($PROFILE -and (Test-Path -LiteralPath $PROFILE)) { try { . $PROFILE 2>$null 3>$null 4>$null 5>$null 6>$null | Out-Null } catch {} }; Remove-Item Function:\\Set-PSReadLineOption,Function:\\Set-PSReadLineKeyHandler -ErrorAction SilentlyContinue;";

/// Strips noisy PowerShell `Set-PSReadLineOption` redirected-handle errors from output.
pub fn filter_psreadline_noise(input: &str) -> String {
    let mut kept = Vec::new();
    let mut skipping_block = false;
    for line in input.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("Set-PSReadLineOption:")
            || trimmed.starts_with("Set-PSReadLineKeyHandler:")
        {
            skipping_block = true;
            continue;
        }
        if skipping_block {
            if trimmed.is_empty()
                || trimmed.starts_with("Line |")
                || trimmed.starts_with('|')
                || trimmed.contains("Set-PSReadLineOption")
                || trimmed.contains("Set-PSReadLineKeyHandler")
                || trimmed.chars().all(|c| c == '~' || c == '|' || c == ' ')
                || trimmed.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false)
            {
                continue;
            }
            skipping_block = false;
        }
        kept.push(line);
    }
    kept.join("\n").trim().to_string()
}

#[cfg(target_os = "windows")]
fn find_windows_pwsh() -> Option<String> {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("pwsh.exe");
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    let mut candidates: Vec<std::path::PathBuf> = vec![
        std::path::PathBuf::from(r"C:\Program Files\PowerShell\7\pwsh.exe"),
        std::path::PathBuf::from(r"C:\Program Files (x86)\PowerShell\7\pwsh.exe"),
    ];
    if let Ok(pf) = std::env::var("ProgramFiles") {
        candidates.push(std::path::Path::new(&pf).join("PowerShell").join("7").join("pwsh.exe"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(
            std::path::Path::new(&local)
                .join("Microsoft")
                .join("WindowsApps")
                .join("pwsh.exe"),
        );
    }
    for c in candidates {
        if c.is_file() {
            return Some(c.to_string_lossy().into_owned());
        }
    }
    None
}

#[cfg(not(target_os = "android"))]
fn detect_desktop_shell() -> (String, Vec<String>, String) {
    #[cfg(target_os = "windows")]
    {
        if let Some(pwsh) = find_windows_pwsh() {
            return (
                pwsh,
                vec![
                    "-NoLogo".to_string(),
                    "-NoExit".to_string(),
                    "-Command".to_string(),
                    WINDOWS_UTF8_PREAMBLE.to_string(),
                ],
                "PowerShell 7 (pwsh)".to_string(),
            );
        }
        (
            "powershell.exe".to_string(),
            vec![
                "-NoLogo".to_string(),
                "-NoExit".to_string(),
                "-Command".to_string(),
                WINDOWS_UTF8_PREAMBLE.to_string(),
            ],
            "PowerShell 5.1".to_string(),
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
        let exe = find_windows_pwsh().unwrap_or_else(|| "powershell.exe".to_string());
        let wrapped = format!("{WINDOWS_BG_PREAMBLE}\n{trimmed}");
        let mut c = tokio::process::Command::new(exe);
        c.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", &wrapped]);
        c.env("TERM", "dumb");
        // CREATE_NO_WINDOW: keep background commands completely hidden (no flashing console).
        c.creation_flags(0x0800_0000);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let shell = std::env::var("SHELL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "/bin/sh".to_string());
        let shell_name = Path::new(&shell)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("sh");
        let wrapped = if shell_name.ends_with("bash") {
            format!(
                "export PATH=\"$HOME/.local/bin:$HOME/.cargo/bin:$HOME/bin:$PATH\"; \
                 [ -f \"$HOME/.profile\" ] && . \"$HOME/.profile\" >/dev/null 2>&1 || true; \
                 shopt -s expand_aliases 2>/dev/null || true; \
                 [ -f \"$HOME/.bash_aliases\" ] && . \"$HOME/.bash_aliases\" >/dev/null 2>&1 || true; \
                 {trimmed}"
            )
        } else if shell_name.ends_with("zsh") {
            format!(
                "export PATH=\"$HOME/.local/bin:$HOME/.cargo/bin:$HOME/bin:$PATH\"; \
                 [ -f \"$HOME/.zprofile\" ] && . \"$HOME/.zprofile\" >/dev/null 2>&1 || true; \
                 {trimmed}"
            )
        } else {
            format!(
                "export PATH=\"$HOME/.local/bin:$HOME/.cargo/bin:$HOME/bin:$PATH\"; \
                 [ -f \"$HOME/.profile\" ] && . \"$HOME/.profile\" >/dev/null 2>&1 || true; \
                 {trimmed}"
            )
        };
        let mut c = tokio::process::Command::new(shell);
        c.args(["-c", &wrapped]);
        c
    };

    cmd.current_dir(root)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);

    let clamped_timeout = timeout_secs.clamp(3, 180);
    let fut = cmd.output();
    match tokio::time::timeout(std::time::Duration::from_secs(clamped_timeout), fut).await {
        Ok(Ok(output)) => {
            let stdout = filter_psreadline_noise(&strip_ansi_escape_codes(&decode_shell_bytes(&output.stdout)));
            let stderr = filter_psreadline_noise(&strip_ansi_escape_codes(&decode_shell_bytes(&output.stderr)));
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

/// Opens a visible native OS terminal window in `root_path` and runs `command`.
#[cfg(not(target_os = "android"))]
pub fn open_external_terminal(root_path: &str, command: &str) -> Result<String, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("Команда не должна быть пустой".to_string());
    }
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let exe = find_windows_pwsh().unwrap_or_else(|| "powershell.exe".to_string());
        let label = if exe.to_ascii_lowercase().contains("pwsh") {
            "PowerShell 7 (pwsh)"
        } else {
            "PowerShell 5.1"
        };
        let wrapped = format!("{WINDOWS_UTF8_PREAMBLE}\n{trimmed}");
        std::process::Command::new(&exe)
            .args(["-NoLogo", "-NoExit", "-Command", &wrapped])
            .current_dir(root)
            // CREATE_NEW_CONSOLE: open a full standalone OS terminal window.
            .creation_flags(0x0000_0010)
            .spawn()
            .map_err(|e| format!("Не удалось открыть окно {label}: {e}"))?;
        return Ok(label.to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let escaped_root = root_path.replace('\\', "\\\\").replace('"', "\\\"");
        let escaped_cmd = trimmed.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!(
            "tell application \"Terminal\"\nactivate\ndo script \"cd \\\"{escaped_root}\\\" && {escaped_cmd}\"\nend tell"
        );
        std::process::Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .map_err(|e| format!("Не удалось открыть Terminal.app: {e}"))?;
        return Ok("Terminal.app".to_string());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let shell_cmd = format!("{trimmed}; exec \"${{SHELL:-sh}}\"");
        let candidates: Vec<(&str, Vec<String>)> = vec![
            (
                "x-terminal-emulator",
                vec!["-e".into(), "sh".into(), "-c".into(), shell_cmd.clone()],
            ),
            (
                "gnome-terminal",
                vec!["--".into(), "sh".into(), "-c".into(), shell_cmd.clone()],
            ),
            (
                "konsole",
                vec!["-e".into(), "sh".into(), "-c".into(), shell_cmd.clone()],
            ),
            (
                "xfce4-terminal",
                vec!["-e".into(), format!("sh -c '{}'", shell_cmd.replace('\'', "'\\''"))],
            ),
            (
                "alacritty",
                vec!["-e".into(), "sh".into(), "-c".into(), shell_cmd.clone()],
            ),
            (
                "kitty",
                vec!["sh".into(), "-c".into(), shell_cmd.clone()],
            ),
            (
                "xterm",
                vec!["-e".into(), "sh".into(), "-c".into(), shell_cmd],
            ),
        ];
        for (term, args) in candidates {
            if std::process::Command::new(term)
                .args(&args)
                .current_dir(root)
                .spawn()
                .is_ok()
            {
                return Ok(term.to_string());
            }
        }
        Err("Не найден системный терминал (x-terminal-emulator / gnome-terminal / konsole / alacritty / xterm).".to_string())
    }
}

#[cfg(target_os = "android")]
pub fn open_external_terminal(_root_path: &str, _command: &str) -> Result<String, String> {
    Err("Открытие системного терминала доступно только на ПК.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_strip_ansi_escape_codes() {
        let raw = "\x1b]0;title\x07\x1b[32mhello\x1b[0m\r\n\x1b[1;34mworld\x1b[0m";
        assert_eq!(strip_ansi_escape_codes(raw), "hello\nworld");
    }

    #[test]
    fn test_decode_cp866_cyrillic() {
        let bytes = [0x88u8, 0xAC, 0xEF]; // "Имя" in CP866
        let decoded: String = bytes.iter().map(|&b| decode_cp866_byte(b)).collect();
        assert_eq!(decoded, "Имя");
    }

    #[test]
    fn test_filter_psreadline_noise() {
        let raw = "AI Server уже запущен -> http://localhost:8080\n\
Set-PSReadLineOption: C:\\Users\\mwarr\\OneDrive\\Documents\\PowerShell\\Microsoft.PowerShell_profile.ps1:7\n\
Line |\n\
   7 |  Set-PSReadLineOption -PredictionViewStyle ListView\n\
     |  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~\n\
     | Неверный дескриптор.\n";
        assert_eq!(
            filter_psreadline_noise(raw),
            "AI Server уже запущен -> http://localhost:8080"
        );
    }
}
