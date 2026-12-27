use crate::project::pty::ShellCommandOutput;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tokio::sync::RwLock;

#[cfg(not(target_os = "android"))]
use crate::project::pty::strip_ansi_escape_codes;
#[cfg(not(target_os = "android"))]
use std::path::Path;
#[cfg(not(target_os = "android"))]
use std::time::Duration;
#[cfg(not(target_os = "android"))]
use tokio::process::Command as TokioCommand;

pub const DEFAULT_EPHEMERAL_DIRS: &[&str] = &[
    "node_modules",
    ".venv",
    "target",
    "__pycache__",
    ".pytest_cache",
    "dist",
    "build",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxProbeResult {
    pub available: bool,
    pub preferred_runtime: Option<String>, // "docker" | "podman"
    pub docker_available: bool,
    pub docker_version: Option<String>,
    pub podman_available: bool,
    pub podman_version: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxSessionStatus {
    pub project_id: String,
    pub running: bool,
    pub runtime: Option<String>,
    pub container_name: Option<String>,
    pub image: Option<String>,
    pub mount_mode: Option<String>,
    pub network_disabled: bool,
    pub started_at: Option<String>,
    pub setup_output: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone)]
struct ActiveSandbox {
    runtime: String,
    container_name: String,
    image: String,
    mount_mode: String,
    network_disabled: bool,
    started_at: String,
    setup_output: Option<String>,
}

pub struct SandboxRegistry {
    sessions: RwLock<HashMap<String, ActiveSandbox>>,
}

impl Default for SandboxRegistry {
    fn default() -> Self {
        Self::new()
    }
}

pub fn validate_sandbox_image_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("Имя образа контейнера должно быть длиной от 1 до 128 символов.".to_string());
    }
    if trimmed.starts_with('-') || trimmed.contains("..") {
        return Err(format!("Недопустимое имя образа контейнера: {trimmed}"));
    }
    let mut chars = trimmed.chars();
    let Some(first) = chars.next() else {
        return Err("Пустое имя образа контейнера.".to_string());
    };
    if !first.is_ascii_alphanumeric() {
        return Err(format!("Имя образа должно начинаться с буквы или цифры: {trimmed}"));
    }
    for ch in trimmed.chars() {
        if !(ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '/' | ':' | '@' | '-')) {
            return Err(format!(
                "Имя образа содержит недопустимый символ «{ch}»: {trimmed}"
            ));
        }
    }
    Ok(trimmed.to_string())
}

pub fn validate_ephemeral_volume_dir(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_matches(['/', '\\']);
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(format!("Недопустимое имя кэш-папки песочницы: {raw}"));
    }
    if trimmed.contains("..") || trimmed.contains('\\') || trimmed.contains(':') {
        return Err(format!("Недопустимый путь кэш-папки песочницы: {raw}"));
    }
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(format!("Недопустимый сегмент кэш-папки песочницы: {raw}"));
        }
        if !seg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        {
            return Err(format!("Недопустимые символы в кэш-папке песочницы: {raw}"));
        }
    }
    Ok(trimmed.to_string())
}

pub fn build_sandbox_container_name(project_id: &str) -> String {
    let mut slug = String::new();
    for ch in project_id.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
        } else if ch == '-' || ch == '_' {
            if !slug.ends_with('-') && !slug.is_empty() {
                slug.push('-');
            }
        }
        if slug.len() >= 20 {
            break;
        }
    }
    let slug = slug.trim_matches('-');
    let safe_slug = if slug.is_empty() { "proj" } else { slug };
    let suffix = &uuid::Uuid::new_v4().simple().to_string()[..6];
    format!("mwai-sbx-{safe_slug}-{suffix}")
}

#[cfg(not(target_os = "android"))]
fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    {
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    s
}

#[cfg(not(target_os = "android"))]
fn apply_no_window_flags_tokio(cmd: &mut TokioCommand) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

#[cfg(not(target_os = "android"))]
fn apply_no_window_flags_std(cmd: &mut std::process::Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

#[cfg(not(target_os = "android"))]
async fn run_runtime_command(
    runtime_bin: &str,
    args: &[String],
    timeout_secs: u64,
) -> Result<ShellCommandOutput, String> {
    let mut cmd = TokioCommand::new(runtime_bin);
    apply_no_window_flags_tokio(&mut cmd);
    cmd.args(args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Не удалось запустить {runtime_bin}: {e}"))?;

    let timeout = Duration::from_secs(timeout_secs.clamp(3, 600));
    match tokio::time::timeout(timeout, child.wait_with_output()).await {
        Ok(Ok(output)) => {
            let stdout = strip_ansi_escape_codes(&String::from_utf8_lossy(&output.stdout));
            let stderr = strip_ansi_escape_codes(&String::from_utf8_lossy(&output.stderr));
            let mut combined = String::new();
            if !stdout.is_empty() {
                combined.push_str(&stdout);
            }
            if !stderr.is_empty() {
                if !combined.is_empty() && !combined.ends_with('\n') {
                    combined.push('\n');
                }
                combined.push_str(&stderr);
            }
            Ok(ShellCommandOutput {
                exit_code: output.status.code().unwrap_or(-1),
                stdout,
                stderr,
                combined,
                timed_out: false,
            })
        }
        Ok(Err(e)) => Err(format!("Ошибка ожидания {runtime_bin}: {e}")),
        Err(_) => Ok(ShellCommandOutput {
            exit_code: 124,
            stdout: String::new(),
            stderr: format!("Превышен таймаут ({timeout_secs} с) при выполнении команды в контейнере."),
            combined: format!("Превышен таймаут ({timeout_secs} с) при выполнении команды в контейнере."),
            timed_out: true,
        }),
    }
}

#[cfg(not(target_os = "android"))]
async fn probe_single_runtime(bin: &str) -> (bool, Option<String>) {
    let version_out = run_runtime_command(bin, &["--version".to_string()], 5).await;
    let Ok(v_out) = version_out else {
        return (false, None);
    };
    if v_out.exit_code != 0 || v_out.timed_out {
        return (false, None);
    }
    let version_line = v_out
        .stdout
        .lines()
        .next()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    // Check daemon readiness (important for Docker Desktop on Windows / rootless Podman)
    let info_out = run_runtime_command(
        bin,
        &[
            "info".to_string(),
            "--format".to_string(),
            "{{.ServerVersion}}".to_string(),
        ],
        6,
    )
    .await;
    match info_out {
        Ok(info) if info.exit_code == 0 && !info.timed_out => (true, version_line),
        _ => (false, version_line),
    }
}

impl SandboxRegistry {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
        }
    }

    pub async fn probe_runtimes() -> SandboxProbeResult {
        #[cfg(target_os = "android")]
        {
            return SandboxProbeResult {
                available: false,
                preferred_runtime: None,
                docker_available: false,
                docker_version: None,
                podman_available: false,
                podman_version: None,
                message: "Контейнерная песочница доступна только на Windows, Linux и macOS.".to_string(),
            };
        }
        #[cfg(not(target_os = "android"))]
        {
            let (docker_ok, docker_ver) = probe_single_runtime("docker").await;
            let (podman_ok, podman_ver) = probe_single_runtime("podman").await;
            let preferred = if docker_ok {
                Some("docker".to_string())
            } else if podman_ok {
                Some("podman".to_string())
            } else {
                None
            };
            let message = if let Some(ref rt) = preferred {
                let ver = if rt == "docker" {
                    docker_ver.as_deref().unwrap_or("docker")
                } else {
                    podman_ver.as_deref().unwrap_or("podman")
                };
                format!("Готово к запуску ({ver})")
            } else if docker_ver.is_some() || podman_ver.is_some() {
                "Docker/Podman установлен, но демон не запущен. Запустите Docker Desktop или сервис Podman.".to_string()
            } else {
                "Docker и Podman не найдены. Установите Docker Desktop (Windows/macOS) или docker/podman (Linux).".to_string()
            };
            SandboxProbeResult {
                available: preferred.is_some(),
                preferred_runtime: preferred,
                docker_available: docker_ok,
                docker_version: docker_ver,
                podman_available: podman_ok,
                podman_version: podman_ver,
                message,
            }
        }
    }

    pub async fn get_status(&self, project_id: &str) -> SandboxSessionStatus {
        let guard = self.sessions.read().await;
        if let Some(active) = guard.get(project_id) {
            SandboxSessionStatus {
                project_id: project_id.to_string(),
                running: true,
                runtime: Some(active.runtime.clone()),
                container_name: Some(active.container_name.clone()),
                image: Some(active.image.clone()),
                mount_mode: Some(active.mount_mode.clone()),
                network_disabled: active.network_disabled,
                started_at: Some(active.started_at.clone()),
                setup_output: active.setup_output.clone(),
                last_error: None,
            }
        } else {
            SandboxSessionStatus {
                project_id: project_id.to_string(),
                running: false,
                runtime: None,
                container_name: None,
                image: None,
                mount_mode: None,
                network_disabled: false,
                started_at: None,
                setup_output: None,
                last_error: None,
            }
        }
    }

    pub async fn has_active(&self, project_id: &str) -> bool {
        self.sessions.read().await.contains_key(project_id)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_sandbox(
        &self,
        project_id: &str,
        root_path: &str,
        runtime_pref: Option<&str>,
        image: &str,
        mount_mode: Option<&str>,
        ephemeral_dirs: Option<Vec<String>>,
        setup_command: Option<&str>,
        network_disabled: bool,
    ) -> Result<SandboxSessionStatus, String> {
        #[cfg(target_os = "android")]
        {
            let _ = (
                project_id,
                root_path,
                runtime_pref,
                image,
                mount_mode,
                ephemeral_dirs,
                setup_command,
                network_disabled,
            );
            return Err("Контейнерная песочница не поддерживается на Android.".to_string());
        }

        #[cfg(not(target_os = "android"))]
        {
            let clean_image = validate_sandbox_image_name(image)?;
            let mode = match mount_mode.unwrap_or("overlay_ephemeral").trim() {
                "isolated_copy" => "isolated_copy".to_string(),
                _ => "overlay_ephemeral".to_string(),
            };
            let canonical_root = Path::new(root_path)
                .canonicalize()
                .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
            if !canonical_root.is_dir() {
                return Err(format!("Папка проекта не найдена: {root_path}"));
            }

            let probe = Self::probe_runtimes().await;
            let runtime = match runtime_pref.unwrap_or("auto").trim() {
                "docker" if probe.docker_available => "docker".to_string(),
                "docker" => {
                    return Err("Docker недоступен или демон Docker не запущен.".to_string());
                }
                "podman" if probe.podman_available => "podman".to_string(),
                "podman" => {
                    return Err("Podman недоступен или сервис Podman не запущен.".to_string());
                }
                _ => probe.preferred_runtime.ok_or_else(|| probe.message.clone())?,
            };

            // Stop previous sandbox for this project if any
            let _ = self.stop_sandbox(project_id).await;

            let container_name = build_sandbox_container_name(project_id);
            let host_mount = strip_windows_verbatim_prefix(&canonical_root);

            let raw_dirs: Vec<String> = match ephemeral_dirs {
                Some(list) if !list.is_empty() => list,
                _ => DEFAULT_EPHEMERAL_DIRS
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect(),
            };
            let mut validated_dirs = Vec::new();
            for d in raw_dirs {
                let clean = validate_ephemeral_volume_dir(&d)?;
                if !validated_dirs.contains(&clean) {
                    validated_dirs.push(clean);
                }
            }

            let mut run_args: Vec<String> = vec![
                "run".to_string(),
                "-d".to_string(),
                "--name".to_string(),
                container_name.clone(),
                "--label".to_string(),
                "mwai.sandbox=true".to_string(),
                "-w".to_string(),
                "/workspace".to_string(),
            ];

            if network_disabled {
                run_args.push("--network".to_string());
                run_args.push("none".to_string());
            }

            if mode == "overlay_ephemeral" {
                run_args.push("-v".to_string());
                run_args.push(format!("{host_mount}:/workspace"));
                for dir in &validated_dirs {
                    run_args.push("-v".to_string());
                    run_args.push(format!("/workspace/{dir}"));
                }
            }

            run_args.push(clean_image.clone());
            run_args.push("sh".to_string());
            run_args.push("-c".to_string());
            run_args.push(
                "mkdir -p /workspace && trap 'exit 0' TERM INT; while true; do sleep 3600 & wait $!; done"
                    .to_string(),
            );

            let start_out = run_runtime_command(&runtime, &run_args, 180).await?;
            if start_out.exit_code != 0 || start_out.timed_out {
                let _ = run_runtime_command(
                    &runtime,
                    &[
                        "rm".to_string(),
                        "-f".to_string(),
                        "-v".to_string(),
                        container_name.clone(),
                    ],
                    15,
                )
                .await;
                return Err(format!(
                    "Не удалось запустить контейнер ({clean_image}): {}",
                    start_out.combined.trim()
                ));
            }

            if mode == "isolated_copy" {
                let copy_src = format!("{host_mount}{}.", std::path::MAIN_SEPARATOR);
                let copy_dst = format!("{container_name}:/workspace");
                let cp_out = run_runtime_command(
                    &runtime,
                    &["cp".to_string(), copy_src, copy_dst],
                    120,
                )
                .await?;
                if cp_out.exit_code != 0 || cp_out.timed_out {
                    let _ = run_runtime_command(
                        &runtime,
                        &[
                            "rm".to_string(),
                            "-f".to_string(),
                            "-v".to_string(),
                            container_name.clone(),
                        ],
                        15,
                    )
                    .await;
                    return Err(format!(
                        "Не удалось скопировать файлы проекта в контейнер: {}",
                        cp_out.combined.trim()
                    ));
                }
            }

            let started_at = chrono::Utc::now().to_rfc3339();
            let mut setup_output: Option<String> = None;

            if let Some(setup) = setup_command.map(str::trim).filter(|s| !s.is_empty()) {
                let exec_args = vec![
                    "exec".to_string(),
                    "-w".to_string(),
                    "/workspace".to_string(),
                    container_name.clone(),
                    "sh".to_string(),
                    "-lc".to_string(),
                    setup.to_string(),
                ];
                let out = run_runtime_command(&runtime, &exec_args, 240).await?;
                let trimmed = out.combined.trim().to_string();
                setup_output = Some(if trimmed.is_empty() {
                    format!("Команда подготовки завершилась (exit {})", out.exit_code)
                } else {
                    trimmed
                });
            }

            let active = ActiveSandbox {
                runtime: runtime.clone(),
                container_name: container_name.clone(),
                image: clean_image.clone(),
                mount_mode: mode.clone(),
                network_disabled,
                started_at: started_at.clone(),
                setup_output: setup_output.clone(),
            };

            self.sessions
                .write()
                .await
                .insert(project_id.to_string(), active);

            Ok(SandboxSessionStatus {
                project_id: project_id.to_string(),
                running: true,
                runtime: Some(runtime),
                container_name: Some(container_name),
                image: Some(clean_image),
                mount_mode: Some(mode),
                network_disabled,
                started_at: Some(started_at),
                setup_output,
                last_error: None,
            })
        }
    }

    pub async fn exec_in_sandbox(
        &self,
        project_id: &str,
        command: &str,
        timeout_secs: u64,
    ) -> Result<ShellCommandOutput, String> {
        #[cfg(target_os = "android")]
        {
            let _ = (project_id, command, timeout_secs);
            return Err("Контейнерная песочница не поддерживается на Android.".to_string());
        }

        #[cfg(not(target_os = "android"))]
        {
            let clean_cmd = command.trim();
            if clean_cmd.is_empty() {
                return Err("Команда не должна быть пустой.".to_string());
            }
            let (runtime, container_name) = {
                let guard = self.sessions.read().await;
                let Some(active) = guard.get(project_id) else {
                    return Err("Песочница для этого проекта не запущена.".to_string());
                };
                (active.runtime.clone(), active.container_name.clone())
            };

            let args = vec![
                "exec".to_string(),
                "-w".to_string(),
                "/workspace".to_string(),
                container_name,
                "sh".to_string(),
                "-lc".to_string(),
                clean_cmd.to_string(),
            ];
            run_runtime_command(&runtime, &args, timeout_secs).await
        }
    }

    pub async fn stop_sandbox(&self, project_id: &str) -> Result<String, String> {
        let removed = self.sessions.write().await.remove(project_id);
        let Some(active) = removed else {
            return Ok("Песочница уже остановлена.".to_string());
        };
        #[cfg(not(target_os = "android"))]
        {
            let out = run_runtime_command(
                &active.runtime,
                &[
                    "rm".to_string(),
                    "-f".to_string(),
                    "-v".to_string(),
                    active.container_name.clone(),
                ],
                20,
            )
            .await?;
            if out.exit_code != 0 && !out.combined.to_lowercase().contains("no such container") {
                return Err(format!(
                    "Контейнер {} остановлен с предупреждением: {}",
                    active.container_name,
                    out.combined.trim()
                ));
            }
            Ok(format!(
                "Контейнер {} и его временные тома полностью удалены.",
                active.container_name
            ))
        }
        #[cfg(target_os = "android")]
        {
            let _ = active;
            Ok("Песочница остановлена.".to_string())
        }
    }

    /// Synchronous best-effort cleanup invoked on application exit so no ephemeral
    /// sandbox containers or anonymous cache volumes survive closing mwai.
    pub fn stop_all_sandboxes_blocking(&self) {
        #[cfg(not(target_os = "android"))]
        {
            let entries: Vec<(String, String)> = match self.sessions.try_write() {
                Ok(mut guard) => guard
                    .drain()
                    .map(|(_, v)| (v.runtime, v.container_name))
                    .collect(),
                Err(_) => Vec::new(),
            };
            for (runtime, container_name) in entries {
                let mut cmd = std::process::Command::new(&runtime);
                apply_no_window_flags_std(&mut cmd);
                let _ = cmd
                    .args(["rm", "-f", "-v", &container_name])
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .status();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_image_and_ephemeral_dirs_strictly() {
        assert!(validate_sandbox_image_name("node:22-alpine").is_ok());
        assert!(validate_sandbox_image_name("ghcr.io/org/python:3.12-slim").is_ok());
        assert!(validate_sandbox_image_name("--privileged").is_err());
        assert!(validate_sandbox_image_name("node:22; rm -rf /").is_err());
        assert!(validate_sandbox_image_name("node:22 && id").is_err());
        assert!(validate_sandbox_image_name("").is_err());

        assert_eq!(validate_ephemeral_volume_dir("node_modules").unwrap(), "node_modules");
        assert_eq!(validate_ephemeral_volume_dir("/.venv/").unwrap(), ".venv");
        assert!(validate_ephemeral_volume_dir("../etc").is_err());
        assert!(validate_ephemeral_volume_dir("a:b").is_err());
    }

    #[test]
    fn builds_safe_container_names() {
        let name = build_sandbox_container_name("Proj_My App!@#123");
        assert!(name.starts_with("mwai-sbx-proj-my"));
        assert!(name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));
    }
}
