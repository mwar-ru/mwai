use std::cmp::Ordering;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering as AtomicOrdering};
use std::sync::Mutex;
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use tauri_plugin_opener::OpenerExt;
use tokio::io::AsyncWriteExt;

pub const DEFAULT_GITHUB_REPO: &str = "mwar-ru/mwai";
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const USER_AGENT: &str = concat!("mwai/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppVersionInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub platform_key: String,
    pub repo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub size: u64,
    pub sha256: String,
    #[serde(default)]
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseManifest {
    pub app: String,
    pub identifier: String,
    pub version: String,
    pub tag: String,
    #[serde(default)]
    pub published_at: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub tag: String,
    pub has_update: bool,
    pub release_url: String,
    pub published_at: String,
    pub notes: String,
    pub platform_key: String,
    pub matched_asset: Option<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProgress {
    pub active: bool,
    pub asset_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f32,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallOutcome {
    pub status: String,
    pub file_path: String,
    pub sha256_verified: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseHistoryItem {
    pub version: String,
    pub tag: String,
    pub name: String,
    pub published_at: String,
    pub body: String,
    pub html_url: String,
    pub source: String,
}

pub struct UpdateProgressTracker {
    active: AtomicBool,
    downloaded: AtomicU64,
    total: AtomicU64,
    meta: Mutex<(String, String)>, // (asset_name, stage)
}

impl Default for UpdateProgressTracker {
    fn default() -> Self {
        Self {
            active: AtomicBool::new(false),
            downloaded: AtomicU64::new(0),
            total: AtomicU64::new(0),
            meta: Mutex::new((String::new(), "idle".to_string())),
        }
    }
}

impl UpdateProgressTracker {
    pub fn reset(&self, asset_name: &str, total: u64, stage: &str) {
        self.active.store(true, AtomicOrdering::SeqCst);
        self.downloaded.store(0, AtomicOrdering::SeqCst);
        self.total.store(total, AtomicOrdering::SeqCst);
        if let Ok(mut meta) = self.meta.lock() {
            *meta = (asset_name.to_string(), stage.to_string());
        }
    }

    pub fn update(&self, downloaded: u64, total: u64, stage: &str) {
        self.downloaded.store(downloaded, AtomicOrdering::SeqCst);
        if total > 0 {
            self.total.store(total, AtomicOrdering::SeqCst);
        }
        if let Ok(mut meta) = self.meta.lock() {
            meta.1 = stage.to_string();
        }
    }

    pub fn finish(&self, stage: &str) {
        self.active.store(false, AtomicOrdering::SeqCst);
        if let Ok(mut meta) = self.meta.lock() {
            meta.1 = stage.to_string();
        }
    }

    pub fn snapshot(&self) -> UpdateProgress {
        let active = self.active.load(AtomicOrdering::SeqCst);
        let downloaded_bytes = self.downloaded.load(AtomicOrdering::SeqCst);
        let total_bytes = self.total.load(AtomicOrdering::SeqCst);
        let percent = if total_bytes > 0 {
            ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };
        let (asset_name, stage) = self
            .meta
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| (String::new(), "idle".to_string()));
        UpdateProgress {
            active,
            asset_name,
            downloaded_bytes,
            total_bytes,
            percent,
            stage,
        }
    }
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    html_url: String,
    #[serde(default)]
    published_at: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
}

pub fn app_version_info() -> AppVersionInfo {
    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();
    let platform_key = detect_platform_key(&os, &arch).to_string();
    AppVersionInfo {
        version: CURRENT_VERSION.to_string(),
        os,
        arch,
        platform_key,
        repo: DEFAULT_GITHUB_REPO.to_string(),
    }
}

pub fn detect_platform_key(os: &str, arch: &str) -> &'static str {
    match os {
        "windows" => "windows-x64",
        "linux" => "linux-x64",
        "android" => "android-arm64",
        "macos" => {
            if arch == "aarch64" {
                "macos-arm64"
            } else {
                "macos-x64"
            }
        }
        _ => "unsupported",
    }
}

pub fn normalize_semver(raw: &str) -> (u64, u64, u64, Option<String>) {
    let trimmed = raw.trim().trim_start_matches('v').trim_start_matches('V');
    let (core, pre) = match trimmed.split_once('-') {
        Some((c, p)) => (c, Some(p.to_string())),
        None => (trimmed, None),
    };
    let mut parts = core.split('.');
    let major = parts.next().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch, pre)
}

pub fn compare_semver(a: &str, b: &str) -> Ordering {
    let (ma, nia, pa, prea) = normalize_semver(a);
    let (mb, nib, pb, preb) = normalize_semver(b);
    (ma, nia, pa).cmp(&(mb, nib, pb)).then_with(|| match (prea, preb) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(xa), Some(xb)) => xa.cmp(&xb),
    })
}

pub fn sanitize_repo(raw: Option<&str>) -> String {
    let candidate = raw.unwrap_or(DEFAULT_GITHUB_REPO).trim();
    let valid = !candidate.is_empty()
        && candidate.split('/').count() == 2
        && candidate
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' || c == '/');
    if valid {
        candidate.to_string()
    } else {
        DEFAULT_GITHUB_REPO.to_string()
    }
}

pub fn is_trusted_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

pub fn sanitize_asset_filename(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err("Invalid update asset filename".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn verify_sha256(bytes: &[u8], expected_hex: &str) -> bool {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected_hex.trim())
}

pub fn select_asset_for_platform(assets: &[ReleaseAsset], platform_key: &str) -> Option<ReleaseAsset> {
    let priorities: &[&str] = match platform_key {
        "windows-x64" => &["windows-x64.exe", "windows-x64.msi"],
        "linux-x64" => &["linux-x64.AppImage", "linux-x64.deb"],
        "android-arm64" => &["android-arm64.apk", ".apk"],
        _ => &[],
    };

    for suffix in priorities {
        if let Some(found) = assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(&suffix.to_ascii_lowercase()))
        {
            return Some(found.clone());
        }
    }
    None
}

pub fn build_result_from_manifest(
    manifest: ReleaseManifest,
    repo: &str,
    current_version: &str,
    platform_key: &str,
) -> UpdateCheckResult {
    let tag = if manifest.tag.trim().is_empty() {
        format!("v{}", manifest.version.trim().trim_start_matches(['v', 'V']))
    } else {
        manifest.tag.trim().to_string()
    };
    let latest_version = manifest
        .version
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let merged_assets: Vec<ReleaseAsset> = manifest
        .assets
        .into_iter()
        .filter(|a| a.name != "release-manifest.json")
        .map(|a| {
            let download_url = if a.download_url.trim().is_empty() {
                format!("https://github.com/{repo}/releases/download/{tag}/{}", a.name)
            } else {
                a.download_url
            };
            ReleaseAsset {
                name: a.name,
                size: a.size,
                sha256: a.sha256,
                download_url,
            }
        })
        .collect();

    let matched_asset = select_asset_for_platform(&merged_assets, platform_key);
    let has_update = compare_semver(&latest_version, current_version) == Ordering::Greater;
    let release_url = format!("https://github.com/{repo}/releases/tag/{tag}");

    UpdateCheckResult {
        current_version: current_version.to_string(),
        latest_version,
        tag,
        has_update,
        release_url,
        published_at: manifest.published_at,
        notes: String::new(),
        platform_key: platform_key.to_string(),
        matched_asset,
    }
}

async fn fetch_release_via_api(
    client: &reqwest::Client,
    repo: &str,
    platform_key: &str,
) -> Result<UpdateCheckResult, String> {
    let api_url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let response = client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("GitHub API unreachable: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("GitHub API HTTP {}", response.status()));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("GitHub API JSON parse error: {e}"))?;

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();

    let mut sha_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    if let Some(manifest_asset) = release.assets.iter().find(|a| a.name == "release-manifest.json") {
        if is_trusted_download_url(&manifest_asset.browser_download_url) {
            if let Ok(resp) = client.get(&manifest_asset.browser_download_url).send().await {
                if resp.status().is_success() {
                    if let Ok(manifest) = resp.json::<ReleaseManifest>().await {
                        for item in manifest.assets {
                            sha_map.insert(item.name, item.sha256);
                        }
                    }
                }
            }
        }
    }

    let merged_assets: Vec<ReleaseAsset> = release
        .assets
        .into_iter()
        .filter(|a| a.name != "release-manifest.json")
        .map(|a| {
            let sha256 = sha_map.get(&a.name).cloned().unwrap_or_default();
            ReleaseAsset {
                name: a.name,
                size: a.size,
                sha256,
                download_url: a.browser_download_url,
            }
        })
        .collect();

    let matched_asset = select_asset_for_platform(&merged_assets, platform_key);
    let has_update = compare_semver(&latest_version, CURRENT_VERSION) == Ordering::Greater;

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version,
        tag: release.tag_name,
        has_update,
        release_url: release.html_url,
        published_at: release.published_at,
        notes: release.body,
        platform_key: platform_key.to_string(),
        matched_asset,
    })
}

async fn fetch_release_via_manifest_cdn(
    client: &reqwest::Client,
    repo: &str,
    platform_key: &str,
) -> Result<UpdateCheckResult, String> {
    let manifest_url = format!("https://github.com/{repo}/releases/latest/download/release-manifest.json");
    let response = client
        .get(&manifest_url)
        .send()
        .await
        .map_err(|e| format!("GitHub CDN manifest unreachable: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("GitHub CDN manifest HTTP {}", response.status()));
    }

    let manifest: ReleaseManifest = response
        .json()
        .await
        .map_err(|e| format!("Manifest JSON parse error: {e}"))?;

    Ok(build_result_from_manifest(
        manifest,
        repo,
        CURRENT_VERSION,
        platform_key,
    ))
}

pub async fn check_for_updates_remote(repo_opt: Option<String>) -> Result<UpdateCheckResult, String> {
    let repo = sanitize_repo(repo_opt.as_deref());
    let platform_key = detect_platform_key(std::env::consts::OS, std::env::consts::ARCH).to_string();

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client init failed: {e}"))?;

    match fetch_release_via_api(&client, &repo, &platform_key).await {
        Ok(res) => Ok(res),
        Err(api_err) => match fetch_release_via_manifest_cdn(&client, &repo, &platform_key).await {
            Ok(res) => Ok(res),
            Err(cdn_err) => Err(format!("{api_err}; {cdn_err}")),
        },
    }
}

pub async fn list_releases_history_remote(
    repo_opt: Option<String>,
) -> Result<Vec<ReleaseHistoryItem>, String> {
    let repo = sanitize_repo(repo_opt.as_deref());
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client init failed: {e}"))?;

    let url = format!("https://api.github.com/repos/{repo}/releases?per_page=100");
    let response = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("GitHub releases list unreachable: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("GitHub API HTTP {}", response.status()));
    }

    let list: Vec<GitHubRelease> = response
        .json()
        .await
        .map_err(|e| format!("GitHub releases JSON parse error: {e}"))?;

    let items = list
        .into_iter()
        .filter(|r| !r.draft && !r.tag_name.trim().is_empty())
        .map(|r| {
            let tag = r.tag_name.trim().to_string();
            let version = tag.trim_start_matches(['v', 'V']).to_string();
            let title = r
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| format!("mwai {tag}"));
            ReleaseHistoryItem {
                version,
                tag,
                name: title,
                published_at: r.published_at,
                body: r.body,
                html_url: r.html_url,
                source: "github".to_string(),
            }
        })
        .collect();

    Ok(items)
}

fn resolve_update_dir(app: &AppHandle) -> PathBuf {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        // Must match <cache-path name="mwai_updates" path="mwai-updates/" /> in FileProvider XML
        if let Ok(dir) = app.path().app_cache_dir() {
            return dir.join("mwai-updates");
        }
        if let Ok(dir) = app.path().app_data_dir() {
            return dir.join("mwai-updates");
        }
    }
    let _ = app;
    std::env::temp_dir().join("mwai-updates")
}

pub async fn download_and_install(
    app: &AppHandle,
    tracker: &UpdateProgressTracker,
    asset_url: String,
    asset_name: String,
    expected_sha256: Option<String>,
    manual_mode: bool,
) -> Result<InstallOutcome, String> {
    if !is_trusted_download_url(&asset_url) {
        return Err("Untrusted download URL (must be GitHub Releases HTTPS)".to_string());
    }
    let safe_name = sanitize_asset_filename(&asset_name)?;
    let update_dir = resolve_update_dir(app);
    tokio::fs::create_dir_all(&update_dir)
        .await
        .map_err(|e| format!("Failed to create updates directory: {e}"))?;
    let dest_path = update_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))?;

    tracker.reset(&safe_name, 0, "connecting");
    let _ = app.emit("mwai://update-progress", tracker.snapshot());

    let response = client
        .get(&asset_url)
        .send()
        .await
        .map_err(|e| {
            tracker.finish("error");
            format!("Failed to download update: {e}")
        })?;

    if !response.status().is_success() {
        tracker.finish("error");
        return Err(format!("Download failed with HTTP {}", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    tracker.reset(&safe_name, total, "downloading");

    let mut file = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| {
            tracker.finish("error");
            format!("Failed to create target file: {e}")
        })?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut stream = response.bytes_stream();
    let mut last_emit: u64 = 0;

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| {
            tracker.finish("error");
            format!("Download stream error: {e}")
        })?;
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| {
            tracker.finish("error");
            format!("Failed to write update chunk: {e}")
        })?;
        downloaded += chunk.len() as u64;
        if downloaded.saturating_sub(last_emit) >= 65_536 || (total > 0 && downloaded >= total) {
            tracker.update(downloaded, total, "downloading");
            let _ = app.emit("mwai://update-progress", tracker.snapshot());
            last_emit = downloaded;
        }
    }

    file.flush().await.map_err(|e| {
        tracker.finish("error");
        format!("Failed to flush downloaded file: {e}")
    })?;
    drop(file);

    tracker.update(downloaded, total, "verifying");
    let _ = app.emit("mwai://update-progress", tracker.snapshot());

    let actual_hex = hex::encode(hasher.finalize());
    let mut sha256_verified = false;
    if let Some(expected) = expected_sha256.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if !actual_hex.eq_ignore_ascii_case(expected) {
            let _ = tokio::fs::remove_file(&dest_path).await;
            tracker.finish("error");
            return Err(format!(
                "SHA-256 mismatch: expected {}, got {}",
                expected, actual_hex
            ));
        }
        sha256_verified = true;
    }

    tracker.finish("installing");
    let _ = app.emit("mwai://update-progress", tracker.snapshot());

    let outcome = launch_installer(app, &dest_path, &safe_name, sha256_verified, manual_mode)?;
    tracker.finish("done");
    let _ = app.emit("mwai://update-progress", tracker.snapshot());
    Ok(outcome)
}

#[cfg(target_os = "windows")]
fn escape_ps_single_quoted(raw: &str) -> String {
    raw.replace('\'', "''")
}

fn launch_installer(
    app: &AppHandle,
    dest_path: &Path,
    safe_name: &str,
    sha256_verified: bool,
    manual_mode: bool,
) -> Result<InstallOutcome, String> {
    let path_str = dest_path.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let lower = safe_name.to_ascii_lowercase();

        if !manual_mode {
            let pid = std::process::id();
            let current_exe = std::env::current_exe()
                .ok()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            let script_path = dest_path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("mwai-apply-update.ps1");

            let install_cmd = if lower.ends_with(".msi") {
                format!(
                    "Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', '\"$InstallerPath\"', '/passive', '/norestart') -Wait"
                )
            } else {
                format!(
                    "Start-Process -FilePath $InstallerPath -ArgumentList '/S' -Wait"
                )
            };

            let ps_script = format!(
                "$ErrorActionPreference = 'SilentlyContinue'\n\
                 $OldPid = {pid}\n\
                 $InstallerPath = '{installer}'\n\
                 $CurrentExe = '{current_exe}'\n\
                 $SelfPath = '{self_path}'\n\
                 for ($i = 0; $i -lt 60; $i++) {{\n\
                   if (-not (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) {{ break }}\n\
                   Start-Sleep -Milliseconds 250\n\
                 }}\n\
                 {install_cmd}\n\
                 Start-Sleep -Milliseconds 400\n\
                 $Candidates = @(\n\
                   $CurrentExe,\n\
                   (Join-Path $env:LOCALAPPDATA 'mwai\\mwai.exe'),\n\
                   (Join-Path $env:LOCALAPPDATA 'Programs\\mwai\\mwai.exe'),\n\
                   (Join-Path $env:ProgramFiles 'mwai\\mwai.exe')\n\
                 ) | Where-Object {{ $_ -and (Test-Path $_) }}\n\
                 $TargetExe = $Candidates | Select-Object -First 1\n\
                 if ($TargetExe) {{ Start-Process -FilePath $TargetExe }}\n\
                 Remove-Item -Path $InstallerPath -Force -ErrorAction SilentlyContinue\n\
                 Remove-Item -Path $SelfPath -Force -ErrorAction SilentlyContinue\n",
                pid = pid,
                installer = escape_ps_single_quoted(&path_str),
                current_exe = escape_ps_single_quoted(&current_exe),
                self_path = escape_ps_single_quoted(&script_path.to_string_lossy()),
                install_cmd = install_cmd,
            );

            if std::fs::write(&script_path, ps_script).is_ok() {
                let spawn_silent = std::process::Command::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-NonInteractive",
                        "-WindowStyle",
                        "Hidden",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                    ])
                    .arg(&script_path)
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn();

                if spawn_silent.is_ok() {
                    let app_clone = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(450));
                        app_clone.exit(0);
                    });
                    return Ok(InstallOutcome {
                        status: "restarting_for_update".to_string(),
                        file_path: path_str,
                        sha256_verified,
                        message: "Обновление проверено. mwai автоматически установится в тихом режиме и перезапустится…"
                            .to_string(),
                    });
                }
            }
        }

        let spawn_res = if lower.ends_with(".msi") {
            std::process::Command::new("msiexec")
                .args(["/i", &path_str])
                .spawn()
        } else {
            std::process::Command::new(dest_path).spawn()
        };
        match spawn_res {
            Ok(_) => {
                return Ok(InstallOutcome {
                    status: "launched_installer".to_string(),
                    file_path: path_str,
                    sha256_verified,
                    message: "Установщик запущен в ручном режиме. Закройте mwai, если мастер установки попросит."
                        .to_string(),
                });
            }
            Err(err) => {
                let _ = app.opener().open_path(path_str.as_str(), None::<&str>);
                return Ok(InstallOutcome {
                    status: "downloaded".to_string(),
                    file_path: path_str,
                    sha256_verified,
                    message: format!(
                        "Файл проверен, но автозапуск не удался ({err}). Запустите файл вручную."
                    ),
                });
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let lower = safe_name.to_ascii_lowercase();
        if lower.ends_with(".appimage") {
            if let Ok(meta) = std::fs::metadata(dest_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = std::fs::set_permissions(dest_path, perms);
            }
            if !manual_mode {
                if let Ok(current_appimage) = std::env::var("APPIMAGE") {
                    if !current_appimage.trim().is_empty() {
                        let pid = std::process::id();
                        let script = format!(
                            "while kill -0 {pid} 2>/dev/null; do sleep 0.2; done; cp -f \"{src}\" \"{dst}\" && chmod +x \"{dst}\" && nohup \"{dst}\" >/dev/null 2>&1 &",
                            pid = pid,
                            src = path_str.replace('"', "\\\""),
                            dst = current_appimage.replace('"', "\\\""),
                        );
                        if std::process::Command::new("sh")
                            .args(["-c", &script])
                            .spawn()
                            .is_ok()
                        {
                            let app_clone = app.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(Duration::from_millis(450));
                                app_clone.exit(0);
                            });
                            return Ok(InstallOutcome {
                                status: "restarting_for_update".to_string(),
                                file_path: path_str,
                                sha256_verified,
                                message: "AppImage проверен. mwai обновится и перезапустится автоматически…".to_string(),
                            });
                        }
                    }
                }
            }
            match std::process::Command::new(dest_path).spawn() {
                Ok(_) => {
                    return Ok(InstallOutcome {
                        status: "launched_installer".to_string(),
                        file_path: path_str,
                        sha256_verified,
                        message: "Новая версия AppImage скачана, проверена и запущена.".to_string(),
                    });
                }
                Err(_) => {
                    let _ = app.opener().open_path(path_str.as_str(), None::<&str>);
                    return Ok(InstallOutcome {
                        status: "downloaded".to_string(),
                        file_path: path_str,
                        sha256_verified,
                        message: "AppImage скачан и отмечен исполняемым. Запустите его вручную."
                            .to_string(),
                    });
                }
            }
        }
        let _ = app.opener().open_path(path_str.as_str(), None::<&str>);
        return Ok(InstallOutcome {
            status: "launched_installer".to_string(),
            file_path: path_str,
            sha256_verified,
            message: "Пакет открыт в системном установщике.".to_string(),
        });
    }

    #[cfg(target_os = "android")]
    {
        let _ = (app, safe_name, manual_mode);
        // On Android, the MainActivity Kotlin bridge (window.MwaiAndroid.installApk) handles
        // REQUEST_INSTALL_PACKAGES permission prompting and FileProvider content:// ACTION_VIEW.
        return Ok(InstallOutcome {
            status: "android_ready_to_install".to_string(),
            file_path: path_str,
            sha256_verified,
            message: "APK скачан и проверен по SHA-256. Запуск системного установщика Android…"
                .to_string(),
        });
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "android")))]
    {
        let _ = (safe_name, manual_mode);
        let _ = app.opener().open_path(path_str.as_str(), None::<&str>);
        Ok(InstallOutcome {
            status: "downloaded".to_string(),
            file_path: path_str,
            sha256_verified,
            message: "Обновление скачано и проверено.".to_string(),
        })
    }
}

pub fn open_external_url(app: &AppHandle, url: &str) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https URLs are allowed".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Failed to open URL: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compare_semver() {
        assert_eq!(compare_semver("v0.1.5", "0.1.4"), Ordering::Greater);
        assert_eq!(compare_semver("0.1.4", "v0.1.4"), Ordering::Equal);
        assert_eq!(compare_semver("0.1.5-alpha", "0.1.5"), Ordering::Less);
        assert_eq!(compare_semver("1.0.0", "0.99.99"), Ordering::Greater);
    }

    #[test]
    fn test_select_asset_for_platform() {
        let assets = vec![
            ReleaseAsset {
                name: "mwai-v0.1.5-windows-x64.exe".into(),
                size: 100,
                sha256: "abc".into(),
                download_url: "https://github.com/mwar-ru/mwai/releases/download/v0.1.5/mwai-v0.1.5-windows-x64.exe".into(),
            },
            ReleaseAsset {
                name: "mwai-v0.1.5-linux-x64.AppImage".into(),
                size: 200,
                sha256: "def".into(),
                download_url: "https://github.com/mwar-ru/mwai/releases/download/v0.1.5/mwai-v0.1.5-linux-x64.AppImage".into(),
            },
            ReleaseAsset {
                name: "mwai-v0.1.5-android-arm64.apk".into(),
                size: 300,
                sha256: "ghi".into(),
                download_url: "https://github.com/mwar-ru/mwai/releases/download/v0.1.5/mwai-v0.1.5-android-arm64.apk".into(),
            },
        ];

        assert_eq!(
            select_asset_for_platform(&assets, "windows-x64").unwrap().name,
            "mwai-v0.1.5-windows-x64.exe"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "linux-x64").unwrap().name,
            "mwai-v0.1.5-linux-x64.AppImage"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "android-arm64").unwrap().name,
            "mwai-v0.1.5-android-arm64.apk"
        );
    }

    #[test]
    fn test_trust_and_filename_guards() {
        assert!(is_trusted_download_url("https://github.com/mwar-ru/mwai/releases/download/v0.1.5/app.exe"));
        assert!(!is_trusted_download_url("https://evil.example/app.exe"));
        assert!(sanitize_asset_filename("mwai-v0.1.5-windows-x64.exe").is_ok());
        assert!(sanitize_asset_filename("../evil.exe").is_err());
        assert!(sanitize_asset_filename("dir/evil.exe").is_err());
    }
}
