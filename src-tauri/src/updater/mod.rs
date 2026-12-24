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
    #[serde(default)]
    pub os_display: String,
    #[serde(default)]
    pub device_name: String,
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

pub fn parse_linux_os_release_pretty_name(raw: &str) -> Option<String> {
    let mut fallback_name: Option<String> = None;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("PRETTY_NAME=") {
            let clean = rest.trim().trim_matches('"').trim_matches('\'').trim();
            if !clean.is_empty() {
                return Some(clean.to_string());
            }
        } else if let Some(rest) = trimmed.strip_prefix("NAME=") {
            let clean = rest.trim().trim_matches('"').trim_matches('\'').trim();
            if !clean.is_empty() {
                fallback_name = Some(clean.to_string());
            }
        }
    }
    fallback_name
}

pub fn format_windows_os_display(
    product_name: Option<&str>,
    display_version: Option<&str>,
    build_number: Option<u32>,
) -> String {
    let mut base = product_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Windows")
        .to_string();
    if let Some(build) = build_number {
        if build >= 22000 && base.contains("Windows 10") {
            base = base.replace("Windows 10", "Windows 11");
        } else if build >= 22000 && !base.contains("Windows 11") {
            base = "Windows 11".to_string();
        } else if build >= 10240 && build < 22000 && !base.contains("Windows 10") {
            base = "Windows 10".to_string();
        }
    }
    if let Some(ver) = display_version.map(str::trim).filter(|s| !s.is_empty()) {
        if !base.to_ascii_lowercase().contains(&ver.to_ascii_lowercase()) {
            return format!("{base} ({ver})");
        }
    }
    base
}

fn title_case_android_brand(brand: &str) -> String {
    let trimmed = brand.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "oneplus" => "OnePlus".to_string(),
        "samsung" => "Samsung".to_string(),
        "google" => "Google".to_string(),
        "xiaomi" => "Xiaomi".to_string(),
        "redmi" => "Redmi".to_string(),
        "poco" => "POCO".to_string(),
        "realme" => "realme".to_string(),
        "oppo" => "OPPO".to_string(),
        "vivo" => "vivo".to_string(),
        "asus" => "ASUS".to_string(),
        "sony" => "Sony".to_string(),
        "huawei" => "HUAWEI".to_string(),
        "honor" => "HONOR".to_string(),
        "motorola" => "Motorola".to_string(),
        "nothing" => "Nothing".to_string(),
        _ => {
            let mut chars = trimmed.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => String::new(),
            }
        }
    }
}

pub fn format_android_device_label(
    android_release: Option<&str>,
    brand: Option<&str>,
    market_name: Option<&str>,
    model: Option<&str>,
) -> (String, String) {
    let rel = android_release
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let os_display = match rel {
        Some(v) => format!("Android {v}"),
        None => "Android".to_string(),
    };

    let clean_brand = brand
        .map(title_case_android_brand)
        .filter(|s| !s.is_empty() && s.to_ascii_lowercase() != "unknown");
    let clean_market = market_name
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.to_ascii_lowercase() != "unknown")
        .map(|s| s.to_string());
    let clean_model = model
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.to_ascii_lowercase() != "unknown")
        .map(|s| s.to_string());

    let mut hw = String::new();
    if let Some(market) = &clean_market {
        if let Some(b) = &clean_brand {
            if market.to_ascii_lowercase().starts_with(&b.to_ascii_lowercase()) {
                hw = market.clone();
            } else {
                hw = format!("{b} {market}");
            }
        } else {
            hw = market.clone();
        }
    } else if let Some(m) = &clean_model {
        if let Some(b) = &clean_brand {
            if m.to_ascii_lowercase().starts_with(&b.to_ascii_lowercase()) {
                hw = m.clone();
            } else {
                hw = format!("{b} {m}");
            }
        } else {
            hw = m.clone();
        }
    } else if let Some(b) = &clean_brand {
        hw = b.clone();
    }

    if let Some(m) = &clean_model {
        if !hw.is_empty() && !hw.to_ascii_lowercase().contains(&m.to_ascii_lowercase()) {
            hw = format!("{hw} ({m})");
        }
    }

    let device_name = if hw.is_empty() {
        os_display.clone()
    } else {
        format!("{hw} · {os_display}")
    };
    (os_display, device_name)
}

pub fn detect_os_display_and_device_name() -> (String, String) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let pc_name = std::env::var("COMPUTERNAME")
            .ok()
            .or_else(|| std::env::var("HOSTNAME").ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let mut product_name: Option<String> = None;
        let mut display_version: Option<String> = None;
        let mut build_number: Option<u32> = None;

        if let Ok(out) = std::process::Command::new("reg.exe")
            .args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    let trimmed = line.trim();
                    let parts: Vec<&str> = trimmed.split("REG_SZ").collect();
                    if parts.len() == 2 {
                        let key = parts[0].trim();
                        let val = parts[1].trim();
                        if !val.is_empty() {
                            match key {
                                "ProductName" => product_name = Some(val.to_string()),
                                "DisplayVersion" => display_version = Some(val.to_string()),
                                "CurrentBuildNumber" | "CurrentBuild" => {
                                    if build_number.is_none() {
                                        build_number = val.parse::<u32>().ok();
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                }
            }
        }

        let os_display = format_windows_os_display(
            product_name.as_deref(),
            display_version.as_deref(),
            build_number,
        );
        let device_name = match pc_name {
            Some(host) => format!("{os_display} · {host}"),
            None => os_display.clone(),
        };
        return (os_display, device_name);
    }

    #[cfg(target_os = "linux")]
    {
        let os_display = std::fs::read_to_string("/etc/os-release")
            .ok()
            .and_then(|raw| parse_linux_os_release_pretty_name(&raw))
            .unwrap_or_else(|| "Linux".to_string());

        let host_name = std::fs::read_to_string("/proc/sys/kernel/hostname")
            .ok()
            .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
            .or_else(|| std::env::var("HOSTNAME").ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let device_name = match host_name {
            Some(host) => format!("{os_display} · {host}"),
            None => os_display.clone(),
        };
        return (os_display, device_name);
    }

    #[cfg(target_os = "macos")]
    {
        let ver = std::process::Command::new("sw_vers")
            .arg("-productVersion")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty());
        let os_display = match ver {
            Some(v) => format!("macOS {v}"),
            None => "macOS".to_string(),
        };
        let host_name = std::process::Command::new("scutil")
            .args(["--get", "ComputerName"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                std::env::var("HOSTNAME")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            });
        let device_name = match host_name {
            Some(host) => format!("{os_display} · {host}"),
            None => os_display.clone(),
        };
        return (os_display, device_name);
    }

    #[cfg(target_os = "android")]
    {
        let getprop = |prop: &str| -> Option<String> {
            std::process::Command::new("getprop")
                .arg(prop)
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let rel = getprop("ro.build.version.release");
        let brand = getprop("ro.product.brand").or_else(|| getprop("ro.product.manufacturer"));
        let market = getprop("ro.product.marketname")
            .or_else(|| getprop("ro.product.vendor.market.name"))
            .or_else(|| getprop("ro.oppo.market.name"))
            .or_else(|| getprop("ro.config.marketing_name"))
            .or_else(|| getprop("ro.product.odm.marketname"));
        let model = getprop("ro.product.model");
        return format_android_device_label(
            rel.as_deref(),
            brand.as_deref(),
            market.as_deref(),
            model.as_deref(),
        );
    }

    #[cfg(not(any(
        target_os = "windows",
        target_os = "linux",
        target_os = "macos",
        target_os = "android"
    )))]
    {
        let os = std::env::consts::OS.to_string();
        (os.clone(), os)
    }
}

pub fn app_version_info() -> AppVersionInfo {
    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();
    let platform_key = detect_platform_key(&os, &arch).to_string();
    let (os_display, device_name) = detect_os_display_and_device_name();
    AppVersionInfo {
        version: CURRENT_VERSION.to_string(),
        os,
        arch,
        platform_key,
        repo: DEFAULT_GITHUB_REPO.to_string(),
        os_display,
        device_name,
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

pub fn extract_tag_from_release_url(url: &str) -> Option<String> {
    let marker = "/releases/tag/";
    let idx = url.find(marker)?;
    let rest = &url[idx + marker.len()..];
    let tag = rest
        .split(['?', '#', '/'])
        .next()
        .unwrap_or("")
        .trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.to_string())
    }
}

pub fn parse_changelog_markdown_history(markdown: &str, repo: &str) -> Vec<ReleaseHistoryItem> {
    let mut items: Vec<ReleaseHistoryItem> = Vec::new();
    let mut current_version: Option<String> = None;
    let mut current_date = String::new();
    let mut body_lines: Vec<String> = Vec::new();

    let flush = |items: &mut Vec<ReleaseHistoryItem>,
                 ver_opt: &mut Option<String>,
                 date: &mut String,
                 lines: &mut Vec<String>| {
        if let Some(version) = ver_opt.take() {
            let tag = format!("v{version}");
            let body = lines.join("\n").trim().to_string();
            items.push(ReleaseHistoryItem {
                version: version.clone(),
                tag: tag.clone(),
                name: format!("mwai {tag}"),
                published_at: date.clone(),
                body,
                html_url: format!("https://github.com/{repo}/releases/tag/{tag}"),
                source: "github".to_string(),
            });
            date.clear();
            lines.clear();
        }
    };

    for raw_line in markdown.lines() {
        let trimmed = raw_line.trim();
        if let Some(rest) = trimmed.strip_prefix("## ") {
            let cleaned = rest.trim();
            let parsed_header = if let Some(after_bracket) = cleaned.strip_prefix('[') {
                after_bracket.split_once(']').map(|(v, tail)| {
                    let date_part = tail
                        .trim()
                        .trim_start_matches('-')
                        .trim_start_matches('—')
                        .trim();
                    (v.trim().trim_start_matches(['v', 'V']).to_string(), date_part.to_string())
                })
            } else {
                let first_token = cleaned.split_whitespace().next().unwrap_or("");
                let stripped = first_token.trim_start_matches(['v', 'V']);
                if stripped.chars().next().is_some_and(|c| c.is_ascii_digit()) && stripped.contains('.') {
                    let date_part = cleaned[first_token.len()..]
                        .trim()
                        .trim_start_matches('-')
                        .trim_start_matches('—')
                        .trim();
                    Some((stripped.to_string(), date_part.to_string()))
                } else {
                    None
                }
            };

            if let Some((ver, date_str)) = parsed_header {
                if ver.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                    flush(&mut items, &mut current_version, &mut current_date, &mut body_lines);
                    current_version = Some(ver);
                    current_date = date_str;
                    continue;
                }
            }
        }
        if current_version.is_some() {
            body_lines.push(raw_line.to_string());
        }
    }
    flush(&mut items, &mut current_version, &mut current_date, &mut body_lines);
    items.sort_by(|a, b| compare_semver(&b.version, &a.version));
    items
}

fn decode_basic_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn strip_basic_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    let normalized = input
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("<br>", "\n")
        .replace("</li>", "\n")
        .replace("</p>", "\n\n")
        .replace("<li>", "- ");
    for ch in normalized.chars() {
        if ch == '<' {
            in_tag = true;
        } else if ch == '>' {
            in_tag = false;
        } else if !in_tag {
            out.push(ch);
        }
    }
    out.trim().to_string()
}

fn extract_xml_tag_body(block: &str, tag_name: &str) -> Option<String> {
    let open_prefix = format!("<{tag_name}");
    let start_pos = block.find(&open_prefix)?;
    let after_open = &block[start_pos + open_prefix.len()..];
    let gt_pos = after_open.find('>')?;
    let content_start = &after_open[gt_pos + 1..];
    let close_tag = format!("</{tag_name}>");
    let end_pos = content_start.find(&close_tag)?;
    Some(content_start[..end_pos].to_string())
}

pub fn parse_releases_atom_xml(xml: &str, repo: &str) -> Vec<ReleaseHistoryItem> {
    let mut items: Vec<ReleaseHistoryItem> = Vec::new();
    let mut cursor = xml;
    while let Some(entry_start) = cursor.find("<entry>") {
        let rest = &cursor[entry_start + "<entry>".len()..];
        let Some(entry_end) = rest.find("</entry>") else {
            break;
        };
        let block = &rest[..entry_end];
        cursor = &rest[entry_end + "</entry>".len()..];

        let href_tag = block.find("href=\"").and_then(|i| {
            let tail = &block[i + 6..];
            let end = tail.find('"')?;
            extract_tag_from_release_url(&tail[..end])
        });
        let title_raw = extract_xml_tag_body(block, "title")
            .map(|s| decode_basic_xml_entities(&s).trim().to_string())
            .unwrap_or_default();
        let tag = href_tag.unwrap_or_else(|| {
            title_raw
                .split_whitespace()
                .find(|tok| {
                    let s = tok.trim_start_matches(['v', 'V']);
                    s.chars().next().is_some_and(|c| c.is_ascii_digit()) && s.contains('.')
                })
                .unwrap_or("")
                .to_string()
        });
        if tag.is_empty() {
            continue;
        }
        let version = tag.trim_start_matches(['v', 'V']).to_string();
        if !version.chars().next().is_some_and(|c| c.is_ascii_digit()) {
            continue;
        }
        let updated = extract_xml_tag_body(block, "updated")
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let content_raw = extract_xml_tag_body(block, "content")
            .map(|s| strip_basic_html_tags(&decode_basic_xml_entities(&s)))
            .unwrap_or_default();
        let normalized_tag = if tag.starts_with('v') || tag.starts_with('V') {
            tag
        } else {
            format!("v{version}")
        };
        items.push(ReleaseHistoryItem {
            version,
            tag: normalized_tag.clone(),
            name: if title_raw.is_empty() {
                format!("mwai {normalized_tag}")
            } else {
                title_raw
            },
            published_at: updated,
            body: content_raw,
            html_url: format!("https://github.com/{repo}/releases/tag/{normalized_tag}"),
            source: "github".to_string(),
        });
    }
    items.sort_by(|a, b| compare_semver(&b.version, &a.version));
    items
}

fn is_retryable_status(status: reqwest::StatusCode) -> bool {
    status == reqwest::StatusCode::REQUEST_TIMEOUT
        || status == reqwest::StatusCode::TOO_MANY_REQUESTS
        || status.is_server_error()
}

fn is_retryable_reqwest_error(err: &reqwest::Error) -> bool {
    err.is_timeout() || err.is_connect() || err.is_request() || err.is_body() || err.is_decode()
}

async fn send_get_with_retry(
    client: &reqwest::Client,
    url: &str,
    accept: Option<&str>,
    label: &str,
) -> Result<reqwest::Response, String> {
    const MAX_ATTEMPTS: usize = 3;
    let mut last_err = String::new();
    for attempt in 1..=MAX_ATTEMPTS {
        let mut req = client.get(url);
        if let Some(acc) = accept {
            req = req.header("Accept", acc);
        }
        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    return Ok(resp);
                }
                last_err = format!("{label} HTTP {status}");
                if attempt < MAX_ATTEMPTS && is_retryable_status(status) {
                    tokio::time::sleep(Duration::from_millis(500 * attempt as u64)).await;
                    continue;
                }
                return Err(last_err);
            }
            Err(e) => {
                last_err = format!("{label} unreachable: {e}");
                if attempt < MAX_ATTEMPTS && is_retryable_reqwest_error(&e) {
                    tokio::time::sleep(Duration::from_millis(500 * attempt as u64)).await;
                    continue;
                }
                return Err(last_err);
            }
        }
    }
    Err(last_err)
}

async fn fetch_raw_changelog_history(
    client: &reqwest::Client,
    repo: &str,
) -> Result<Vec<ReleaseHistoryItem>, String> {
    let url = format!("https://raw.githubusercontent.com/{repo}/main/CHANGELOG.md");
    let response = send_get_with_retry(client, &url, None, "raw CHANGELOG.md").await?;
    let text = response
        .text()
        .await
        .map_err(|e| format!("raw CHANGELOG.md read error: {e}"))?;
    let parsed = parse_changelog_markdown_history(&text, repo);
    if parsed.is_empty() {
        return Err("raw CHANGELOG.md contains no version sections".to_string());
    }
    Ok(parsed)
}

async fn fetch_releases_atom_history(
    client: &reqwest::Client,
    repo: &str,
) -> Result<Vec<ReleaseHistoryItem>, String> {
    let url = format!("https://github.com/{repo}/releases.atom");
    let response = client
        .get(&url)
        .header("Accept", "application/atom+xml, application/xml, text/xml")
        .send()
        .await
        .map_err(|e| format!("GitHub releases.atom unreachable: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("GitHub releases.atom HTTP {}", response.status()));
    }
    let xml = response
        .text()
        .await
        .map_err(|e| format!("GitHub releases.atom read error: {e}"))?;
    let parsed = parse_releases_atom_xml(&xml, repo);
    if parsed.is_empty() {
        return Err("GitHub releases.atom contains no entries".to_string());
    }
    Ok(parsed)
}

async fn fetch_release_via_manifest_cdn(
    client: &reqwest::Client,
    repo: &str,
    platform_key: &str,
) -> Result<UpdateCheckResult, String> {
    let manifest_url = format!("https://github.com/{repo}/releases/latest/download/release-manifest.json");
    let response = send_get_with_retry(client, &manifest_url, None, "GitHub CDN manifest").await?;

    let manifest: ReleaseManifest = response
        .json()
        .await
        .map_err(|e| format!("Manifest JSON parse error: {e}"))?;

    let mut result = build_result_from_manifest(
        manifest,
        repo,
        CURRENT_VERSION,
        platform_key,
    );

    if let Ok(history) = fetch_raw_changelog_history(client, repo).await {
        if let Some(entry) = history.into_iter().find(|h| h.version == result.latest_version) {
            if !entry.body.trim().is_empty() {
                result.notes = entry.body;
            }
            if result.published_at.trim().is_empty() && !entry.published_at.trim().is_empty() {
                result.published_at = entry.published_at;
            }
        }
    }

    Ok(result)
}

fn build_direct_asset_candidates(
    repo: &str,
    tag: &str,
    version: &str,
    platform_key: &str,
) -> Vec<(String, String)> {
    let clean_ver = version.trim().trim_start_matches(['v', 'V']);
    if clean_ver.is_empty() {
        return Vec::new();
    }
    let clean_tag = if tag.trim().is_empty() {
        format!("v{clean_ver}")
    } else {
        tag.trim().to_string()
    };
    let names: Vec<String> = match platform_key {
        "windows-x64" => vec![
            format!("mwai-v{clean_ver}-windows-x64.exe"),
            format!("mwai-v{clean_ver}-windows-x64.msi"),
        ],
        "linux-x64" => vec![
            format!("mwai-v{clean_ver}-linux-x64.AppImage"),
            format!("mwai-v{clean_ver}-linux-x64.deb"),
        ],
        "android-arm64" => vec![format!("mwai-v{clean_ver}-android-arm64.apk")],
        _ => Vec::new(),
    };
    names
        .into_iter()
        .map(|name| {
            let url = format!("https://github.com/{repo}/releases/download/{clean_tag}/{name}");
            (name, url)
        })
        .collect()
}

/// Probes GitHub Releases CDN directly (zero GitHub REST API quota!) using deterministic
/// release artifact filenames derived from the version tag / patch notes.
async fn probe_direct_release_asset(
    client: &reqwest::Client,
    repo: &str,
    tag: &str,
    version: &str,
    platform_key: &str,
) -> Option<ReleaseAsset> {
    let candidates = build_direct_asset_candidates(repo, tag, version, platform_key);
    for (name, url) in candidates {
        if !is_trusted_download_url(&url) {
            continue;
        }
        if let Ok(resp) = client.head(&url).send().await {
            if resp.status().is_success() {
                let size = resp.content_length().unwrap_or(0);
                return Some(ReleaseAsset {
                    name,
                    size,
                    sha256: String::new(),
                    download_url: url,
                });
            }
        }
        if let Ok(resp) = client.get(&url).header("Range", "bytes=0-0").send().await {
            if resp.status().is_success() || resp.status().as_u16() == 206 {
                let size = resp
                    .headers()
                    .get("content-range")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.rsplit('/').next())
                    .and_then(|n| n.parse::<u64>().ok())
                    .unwrap_or_else(|| resp.content_length().unwrap_or(0));
                return Some(ReleaseAsset {
                    name,
                    size,
                    sha256: String::new(),
                    download_url: url,
                });
            }
        }
    }
    None
}

async fn fetch_release_via_web_redirect(
    client: &reqwest::Client,
    repo: &str,
    platform_key: &str,
) -> Result<UpdateCheckResult, String> {
    let latest_url = format!("https://github.com/{repo}/releases/latest");
    let response = send_get_with_retry(client, &latest_url, None, "GitHub releases page").await?;
    let final_url = response.url().as_str().to_string();
    let tag = extract_tag_from_release_url(&final_url)
        .ok_or_else(|| "Не удалось определить тег последнего релиза по URL".to_string())?;
    let latest_version = tag.trim_start_matches(['v', 'V']).to_string();

    // Try version-pinned manifest CDN URL first
    let pinned_manifest_url =
        format!("https://github.com/{repo}/releases/download/{tag}/release-manifest.json");
    if let Ok(m_resp) =
        send_get_with_retry(client, &pinned_manifest_url, None, "GitHub pinned manifest").await
    {
        if let Ok(manifest) = m_resp.json::<ReleaseManifest>().await {
            let mut result =
                build_result_from_manifest(manifest, repo, CURRENT_VERSION, platform_key);
            if let Ok(history) = fetch_raw_changelog_history(client, repo).await {
                if let Some(entry) = history.into_iter().find(|h| h.version == result.latest_version) {
                    result.notes = entry.body;
                }
            }
            return Ok(result);
        }
    }

    let mut notes = String::new();
    let mut published_at = String::new();
    if let Ok(history) = fetch_raw_changelog_history(client, repo).await {
        if let Some(entry) = history.into_iter().find(|h| h.version == latest_version) {
            notes = entry.body;
            published_at = entry.published_at;
        }
    }

    let direct_asset =
        probe_direct_release_asset(client, repo, &tag, &latest_version, platform_key).await;

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_version.clone(),
        tag: tag.clone(),
        has_update: compare_semver(&latest_version, CURRENT_VERSION) == Ordering::Greater,
        release_url: format!("https://github.com/{repo}/releases/tag/{tag}"),
        published_at,
        notes,
        platform_key: platform_key.to_string(),
        matched_asset: direct_asset,
    })
}

async fn fetch_release_via_raw_repo(
    client: &reqwest::Client,
    repo: &str,
    platform_key: &str,
) -> Result<UpdateCheckResult, String> {
    let history = fetch_raw_changelog_history(client, repo).await?;
    let top = history
        .into_iter()
        .next()
        .ok_or_else(|| "raw CHANGELOG.md contains no releases".to_string())?;
    let latest_version = top.version.clone();
    let tag = if top.tag.trim().is_empty() {
        format!("v{latest_version}")
    } else {
        top.tag
    };

    // Best-effort attach SHA-256 manifest for the resolved tag if GitHub CDN is reachable now
    let pinned_manifest_url =
        format!("https://github.com/{repo}/releases/download/{tag}/release-manifest.json");
    if let Ok(m_resp) = client.get(&pinned_manifest_url).send().await {
        if m_resp.status().is_success() {
            if let Ok(manifest) = m_resp.json::<ReleaseManifest>().await {
                let mut res =
                    build_result_from_manifest(manifest, repo, CURRENT_VERSION, platform_key);
                if !top.body.trim().is_empty() {
                    res.notes = top.body;
                }
                if res.published_at.trim().is_empty() && !top.published_at.trim().is_empty() {
                    res.published_at = top.published_at;
                }
                return Ok(res);
            }
        }
    }

    // Even if GitHub API returned 403 and manifest wasn't fetched, probe direct asset URL from patch notes version
    let direct_asset =
        probe_direct_release_asset(client, repo, &tag, &latest_version, platform_key).await;

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_version.clone(),
        tag: tag.clone(),
        has_update: compare_semver(&latest_version, CURRENT_VERSION) == Ordering::Greater,
        release_url: format!("https://github.com/{repo}/releases/tag/{tag}"),
        published_at: top.published_at,
        notes: top.body,
        platform_key: platform_key.to_string(),
        matched_asset: direct_asset,
    })
}

pub async fn check_for_updates_remote(repo_opt: Option<String>) -> Result<UpdateCheckResult, String> {
    let repo = sanitize_repo(repo_opt.as_deref());
    let platform_key = detect_platform_key(std::env::consts::OS, std::env::consts::ARCH).to_string();

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client init failed: {e}"))?;

    // 1. Primary (zero GitHub API rate limit): direct release-manifest.json on GitHub Releases CDN (with retry)
    let cdn_err = match fetch_release_via_manifest_cdn(&client, &repo, &platform_key).await {
        Ok(res) => return Ok(res),
        Err(err) => err,
    };

    // 2. Secondary (zero GitHub API rate limit): /releases/latest HTTP redirect -> tag + raw CHANGELOG
    let web_err = match fetch_release_via_web_redirect(&client, &repo, &platform_key).await {
        Ok(res) => return Ok(res),
        Err(err) => err,
    };

    // 3. Tertiary: GitHub REST API (still provides direct assets even if CDN manifest URL lagged)
    let api_err = match fetch_release_via_api(&client, &repo, &platform_key).await {
        Ok(res) => return Ok(res),
        Err(err) => err,
    };

    // 4. Last resort (zero GitHub API rate limit): raw CHANGELOG.md on raw.githubusercontent.com
    match fetch_release_via_raw_repo(&client, &repo, &platform_key).await {
        Ok(res) => Ok(res),
        Err(raw_err) => Err(format!("{cdn_err}; {web_err}; {api_err}; {raw_err}")),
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

    // 1. Primary (zero GitHub API rate limit): raw CHANGELOG.md + releases.atom
    let raw_res = fetch_raw_changelog_history(&client, &repo).await;
    let atom_res = fetch_releases_atom_history(&client, &repo).await;

    let mut merged: std::collections::HashMap<String, ReleaseHistoryItem> =
        std::collections::HashMap::new();
    if let Ok(atom_items) = atom_res {
        for item in atom_items {
            merged.insert(item.version.clone(), item);
        }
    }
    if let Ok(raw_items) = raw_res {
        for item in raw_items {
            match merged.get_mut(&item.version) {
                Some(existing) => {
                    if !item.body.trim().is_empty() {
                        existing.body = item.body;
                    }
                    if existing.published_at.trim().is_empty() && !item.published_at.trim().is_empty() {
                        existing.published_at = item.published_at;
                    }
                }
                None => {
                    merged.insert(item.version.clone(), item);
                }
            }
        }
    }

    if !merged.is_empty() {
        let mut out: Vec<ReleaseHistoryItem> = merged.into_values().collect();
        out.sort_by(|a, b| compare_semver(&b.version, &a.version));
        return Ok(out);
    }

    // 2. Last resort: GitHub REST API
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
                "Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', \"`\"$InstallerPath`\"\", '/passive', '/norestart') -Wait -PassThru".to_string()
            } else {
                "Start-Process -FilePath $InstallerPath -ArgumentList '/S' -Wait -PassThru".to_string()
            };

            let fallback_cmd = if lower.ends_with(".msi") {
                "Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', \"`\"$InstallerPath`\"\")".to_string()
            } else {
                "Start-Process -FilePath $InstallerPath".to_string()
            };

            let ps_script = format!(
                "$ErrorActionPreference = 'SilentlyContinue'\n\
                 $OldPid = {pid}\n\
                 $InstallerPath = '{installer}'\n\
                 $CurrentExe = '{current_exe}'\n\
                 $SelfPath = '{self_path}'\n\
                 for ($i = 0; $i -lt 120; $i++) {{\n\
                   if (-not (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) {{ break }}\n\
                   Start-Sleep -Milliseconds 250\n\
                 }}\n\
                 Start-Sleep -Milliseconds 700\n\
                 $proc = {install_cmd}\n\
                 if (-not $proc -or $proc.ExitCode -ne 0) {{\n\
                   Start-Sleep -Milliseconds 1500\n\
                   Get-Process -Name 'mwai' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue\n\
                   Start-Sleep -Milliseconds 800\n\
                   $proc = {install_cmd}\n\
                 }}\n\
                 if (-not $proc -or $proc.ExitCode -ne 0) {{\n\
                   {fallback_cmd}\n\
                   Remove-Item -Path $SelfPath -Force -ErrorAction SilentlyContinue\n\
                   exit 1\n\
                 }}\n\
                 Start-Sleep -Milliseconds 500\n\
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
                fallback_cmd = fallback_cmd,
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

    #[test]
    fn test_api_free_parsers() {
        assert_eq!(
            extract_tag_from_release_url("https://github.com/mwar-ru/mwai/releases/tag/v0.1.16"),
            Some("v0.1.16".to_string())
        );

        let md = "# Changelog\n\n## [0.1.16] - 2026-12-20\n- Realtime streaming\n\n## [0.1.15] - 2026-12-19\n- UI scale\n";
        let hist = parse_changelog_markdown_history(md, "mwar-ru/mwai");
        assert_eq!(hist.len(), 2);
        assert_eq!(hist[0].version, "0.1.16");
        assert_eq!(hist[0].tag, "v0.1.16");
        assert!(hist[0].body.contains("Realtime streaming"));

        let atom = r#"<feed><entry><title>mwai v0.1.16</title><updated>2026-12-20T10:00:00Z</updated><link href="https://github.com/mwar-ru/mwai/releases/tag/v0.1.16"/><content type="html">&lt;p&gt;Fast update&lt;/p&gt;</content></entry></feed>"#;
        let atom_items = parse_releases_atom_xml(atom, "mwar-ru/mwai");
        assert_eq!(atom_items.len(), 1);
        assert_eq!(atom_items[0].version, "0.1.16");
        assert!(atom_items[0].body.contains("Fast update"));
    }

    #[test]
    fn test_device_and_os_display_helpers() {
        assert_eq!(
            format_windows_os_display(Some("Windows 10 Pro"), Some("24H2"), Some(26100)),
            "Windows 11 Pro (24H2)"
        );
        assert_eq!(
            format_windows_os_display(Some("Windows 10 Home"), Some("22H2"), Some(19045)),
            "Windows 10 Home (22H2)"
        );
        assert_eq!(
            parse_linux_os_release_pretty_name("NAME=\"Arch Linux\"\nPRETTY_NAME=\"Arch Linux\"\n"),
            Some("Arch Linux".to_string())
        );
        let (os_disp, dev_name) = format_android_device_label(
            Some("12"),
            Some("oneplus"),
            Some("OnePlus 7T"),
            Some("HD1900"),
        );
        assert_eq!(os_disp, "Android 12");
        assert_eq!(dev_name, "OnePlus 7T (HD1900) · Android 12");
    }
}
