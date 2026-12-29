pub mod agent;
pub mod app_state;
pub mod knowledge;
pub mod llm;
pub mod logging;
pub mod mcp;
pub mod migration;
pub mod project;
pub mod remote;
pub mod slash;
pub mod system;
pub mod telegram;
pub mod updater;

use agent::AgentToolExecutionResult;
use app_state::{
    AgentPolicy, AppMode, AppState, ChatSession, ProjectEntry, ProviderConfig, WorkspaceSnapshot,
};
use llm::client::{GenerationParamsInput, LlmHttpClient, LlmMessageInput};
use llm::search::WebSearchResponse;
use llm::stream_registry::{StreamRegistry, StreamSnapshot};
use mcp::{McpCallResult, McpProbeResult, McpServerConfig};
use migration::{GodotImportReport, GodotMigrationCandidate};
use project::preview::{PreviewServerManager, PreviewServerStatus};
use project::pty::{PtyRegistry, PtySessionSnapshot, ShellCommandOutput};
use project::sandbox::{SandboxProbeResult, SandboxRegistry, SandboxSessionStatus};
use project::{GitStatusSummary, ProjectFileEntry, ProjectSearchHit};
use remote::{RemoteHostManager, RemoteHostStatus, RemoteProbeResult};
use serde::Serialize;
use slash::SlashCommandDef;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::RwLock;
use updater::{
    AppVersionInfo, InstallOutcome, ReleaseHistoryItem, UpdateCheckResult, UpdateProgress,
    UpdateProgressTracker,
};
use uuid::Uuid;

pub type SharedState = Arc<RwLock<AppState>>;
pub type SharedUpdater = Arc<UpdateProgressTracker>;
pub type SharedStreams = Arc<StreamRegistry>;
pub type SharedPty = Arc<PtyRegistry>;
pub type SharedRemoteHost = Arc<RemoteHostManager>;
pub type SharedPreview = Arc<PreviewServerManager>;
pub type SharedSandbox = Arc<SandboxRegistry>;
pub type SharedMinimizeToTray = Arc<AtomicBool>;

#[cfg(not(target_os = "android"))]
pub struct DesktopTrayState {
    base_rgba: Vec<u8>,
    width: u32,
    height: u32,
    last_status: std::sync::Mutex<String>,
    last_tooltip: std::sync::Mutex<String>,
}

#[cfg(not(target_os = "android"))]
pub type SharedDesktopTray = Arc<DesktopTrayState>;

#[cfg(not(target_os = "android"))]
fn render_tray_icon_with_badge(
    base_rgba: &[u8],
    width: u32,
    height: u32,
    status: &str,
) -> tauri::image::Image<'static> {
    if status == "idle" || width == 0 || height == 0 || base_rgba.len() != (width * height * 4) as usize {
        return tauri::image::Image::new_owned(base_rgba.to_vec(), width, height);
    }

    let (dot_r, dot_g, dot_b): (f32, f32, f32) = match status {
        "working" => (14.0, 165.0, 233.0), // sky blue (#0EA5E9)
        "unread" => (16.0, 185.0, 129.0),  // emerald green (#10B981)
        "error" => (239.0, 68.0, 68.0),    // red (#EF4444)
        _ => return tauri::image::Image::new_owned(base_rgba.to_vec(), width, height),
    };

    let mut rgba = base_rgba.to_vec();
    let min_dim = width.min(height) as f32;
    let cx = width as f32 * 0.74;
    let cy = height as f32 * 0.74;
    let r_outer = (min_dim * 0.225).max(3.5);
    let r_inner = (min_dim * 0.16).max(2.4);
    let (border_r, border_g, border_b) = (15.0_f32, 23.0_f32, 42.0_f32);

    let min_x = ((cx - r_outer - 1.5).floor().max(0.0)) as u32;
    let max_x = ((cx + r_outer + 1.5).ceil().min((width - 1) as f32)) as u32;
    let min_y = ((cy - r_outer - 1.5).floor().max(0.0)) as u32;
    let max_y = ((cy + r_outer + 1.5).ceil().min((height - 1) as f32)) as u32;

    for y in min_y..=max_y {
        for x in min_x..=max_x {
            let dx = (x as f32 + 0.5) - cx;
            let dy = (y as f32 + 0.5) - cy;
            let dist = dx.hypot(dy);
            if dist > r_outer + 1.0 {
                continue;
            }
            let idx = ((y * width + x) * 4) as usize;
            let orig_r = rgba[idx] as f32;
            let orig_g = rgba[idx + 1] as f32;
            let orig_b = rgba[idx + 2] as f32;
            let orig_a = rgba[idx + 3] as f32;

            if dist <= r_inner {
                rgba[idx] = dot_r.round() as u8;
                rgba[idx + 1] = dot_g.round() as u8;
                rgba[idx + 2] = dot_b.round() as u8;
                rgba[idx + 3] = 255;
            } else if dist < r_inner + 1.0 {
                let t = (1.0 - (dist - r_inner)).clamp(0.0, 1.0);
                rgba[idx] = (dot_r * t + border_r * (1.0 - t)).round() as u8;
                rgba[idx + 1] = (dot_g * t + border_g * (1.0 - t)).round() as u8;
                rgba[idx + 2] = (dot_b * t + border_b * (1.0 - t)).round() as u8;
                rgba[idx + 3] = 255;
            } else if dist <= r_outer {
                rgba[idx] = border_r as u8;
                rgba[idx + 1] = border_g as u8;
                rgba[idx + 2] = border_b as u8;
                rgba[idx + 3] = 255;
            } else {
                let alpha = (1.0 - (dist - r_outer)).clamp(0.0, 1.0);
                rgba[idx] = (border_r * alpha + orig_r * (1.0 - alpha)).round() as u8;
                rgba[idx + 1] = (border_g * alpha + orig_g * (1.0 - alpha)).round() as u8;
                rgba[idx + 2] = (border_b * alpha + orig_b * (1.0 - alpha)).round() as u8;
                rgba[idx + 3] = orig_a.max(alpha * 255.0).round() as u8;
            }
        }
    }

    tauri::image::Image::new_owned(rgba, width, height)
}

#[tauri::command]
fn set_desktop_attention_state(
    app: AppHandle,
    status: String,
    tooltip: Option<String>,
    flash_kind: Option<String>,
) -> Result<(), String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri::Manager;
        let norm_status = match status.trim() {
            "working" => "working",
            "unread" => "unread",
            "error" => "error",
            _ => "idle",
        };
        let next_tooltip = tooltip
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| match norm_status {
                "working" => "mwai — модель работает…".to_string(),
                "unread" => "mwai — есть непрочитанный ответ".to_string(),
                "error" => "mwai — ошибка выполнения".to_string(),
                _ => "mwai".to_string(),
            });

        if let (Some(tray), Some(tray_status)) = (
            app.tray_by_id("mwai-tray"),
            app.try_state::<SharedDesktopTray>(),
        ) {
            let status_changed = if let Ok(mut guard) = tray_status.last_status.lock() {
                if *guard != norm_status {
                    *guard = norm_status.to_string();
                    true
                } else {
                    false
                }
            } else {
                false
            };

            if status_changed
                && tray_status.width > 0
                && tray_status.height > 0
                && !tray_status.base_rgba.is_empty()
            {
                let img = render_tray_icon_with_badge(
                    &tray_status.base_rgba,
                    tray_status.width,
                    tray_status.height,
                    norm_status,
                );
                let _ = tray.set_icon(Some(img));
            }

            let tooltip_changed = if let Ok(mut guard) = tray_status.last_tooltip.lock() {
                if *guard != next_tooltip {
                    *guard = next_tooltip.clone();
                    true
                } else {
                    false
                }
            } else {
                false
            };

            if tooltip_changed {
                let _ = tray.set_tooltip(Some(next_tooltip));
            }
        }

        if let Some(window) = app.get_webview_window("main") {
            let is_focused = window.is_focused().unwrap_or(false);
            let is_visible = window.is_visible().unwrap_or(true);
            if norm_status == "idle" {
                let _ = window.request_user_attention(None);
            } else if !is_focused || !is_visible {
                match flash_kind.as_deref() {
                    Some("error") => {
                        let _ = window
                            .request_user_attention(Some(tauri::UserAttentionType::Critical));
                    }
                    Some("result") => {
                        // On Windows, Critical keeps the native orange taskbar highlight active
                        // until focus returns; macOS/Linux use Informational for gentle attention.
                        #[cfg(target_os = "windows")]
                        let kind = tauri::UserAttentionType::Critical;
                        #[cfg(not(target_os = "windows"))]
                        let kind = tauri::UserAttentionType::Informational;
                        let _ = window.request_user_attention(Some(kind));
                    }
                    _ => {}
                }
            }
        }
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, status, tooltip, flash_kind);
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct StartStreamResponse {
    pub request_id: String,
    pub active_requests: usize,
    pub keep_awake_active: bool,
}

#[tauri::command]
async fn get_workspace_snapshot(state: State<'_, SharedState>) -> Result<WorkspaceSnapshot, String> {
    let guard = state.read().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_app_mode(state: State<'_, SharedState>, mode: AppMode) -> Result<WorkspaceSnapshot, String> {
    let mut guard = state.write().await;
    guard.mode = mode;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn create_chat_session(
    state: State<'_, SharedState>,
    title: Option<String>,
    system_prompt: Option<String>,
) -> Result<ChatSession, String> {
    let mut guard = state.write().await;
    let chat = guard.create_chat(title, system_prompt)?;
    Ok(chat)
}

#[tauri::command]
async fn update_chat_session(
    state: State<'_, SharedState>,
    chat_id: String,
    title: Option<String>,
    system_prompt: Option<String>,
) -> Result<ChatSession, String> {
    let mut guard = state.write().await;
    guard.update_chat(&chat_id, title, system_prompt)
}

#[tauri::command]
async fn delete_chat_session(state: State<'_, SharedState>, chat_id: String) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.delete_chat(&chat_id)
}

#[tauri::command]
async fn upsert_provider(
    state: State<'_, SharedState>,
    provider: ProviderConfig,
) -> Result<WorkspaceSnapshot, String> {
    let mut guard = state.write().await;
    guard.upsert_provider(provider)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_provider_api_key(
    state: State<'_, SharedState>,
    provider_id: String,
    api_key: String,
) -> Result<Option<String>, String> {
    let mut guard = state.write().await;
    guard.set_provider_api_key(&provider_id, &api_key)
}

#[tauri::command]
async fn delete_provider(
    state: State<'_, SharedState>,
    provider_id: String,
) -> Result<WorkspaceSnapshot, String> {
    let mut guard = state.write().await;
    guard.delete_provider(&provider_id)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn refresh_provider_models(
    state: State<'_, SharedState>,
    provider_id: String,
    base_url_override: Option<String>,
    api_key_override: Option<String>,
    protocol_override: Option<String>,
    auth_header_override: Option<String>,
) -> Result<ProviderConfig, String> {
    let (base_url, api_key, protocol, auth_header) = {
        let guard = state.read().await;
        let prov = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id)
            .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
        let url = base_url_override
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| prov.base_url.clone());
        let key = api_key_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| guard.get_provider_api_key(&provider_id));
        let proto = protocol_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| prov.protocol.clone());
        let auth = auth_header_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| prov.auth_header.clone());
        (url, key, proto, auth)
    };

    let client = LlmHttpClient::new(60).map_err(|e| e.to_string())?;
    let discovery = client
        .discover_provider(
            &base_url,
            api_key.as_deref(),
            protocol.as_deref(),
            auth_header.as_deref(),
        )
        .await?;

    let mut guard = state.write().await;
    let prov = guard
        .providers
        .iter_mut()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
    prov.base_url = base_url;
    if let Some(p) = protocol {
        prov.protocol = if p == "auto" { None } else { Some(p) };
    }
    if let Some(a) = auth_header {
        prov.auth_header = if a == "auto" { None } else { Some(a) };
    }
    prov.models = discovery.models;
    if let Some(ctx) = discovery.context_length {
        prov.context_length = ctx;
    }
    if !discovery.reasoning_efforts.is_empty() {
        prov.reasoning_efforts = discovery.reasoning_efforts;
    }
    prov.status = app_state::ProviderStatus::Ok;
    let updated = prov.clone();
    guard.save_providers()?;
    Ok(updated)
}

#[tauri::command]
async fn discover_provider_details(
    state: State<'_, SharedState>,
    provider_id: String,
    base_url_override: Option<String>,
    api_key_override: Option<String>,
    protocol_override: Option<String>,
    auth_header_override: Option<String>,
) -> Result<llm::client::ProviderDiscovery, String> {
    let (base_url, api_key, protocol, auth_header) = {
        let guard = state.read().await;
        let prov = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id)
            .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
        let url = base_url_override
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| prov.base_url.clone());
        let key = api_key_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| guard.get_provider_api_key(&provider_id));
        let proto = protocol_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| prov.protocol.clone());
        let auth = auth_header_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| prov.auth_header.clone());
        (url, key, proto, auth)
    };
    let client = LlmHttpClient::new(60).map_err(|e| e.to_string())?;
    client
        .discover_provider(
            &base_url,
            api_key.as_deref(),
            protocol.as_deref(),
            auth_header.as_deref(),
        )
        .await
}

#[tauri::command]
async fn probe_local_provider_running_models(
    state: State<'_, SharedState>,
    provider_id: String,
    base_url_override: Option<String>,
) -> Result<llm::client::LocalRunningModelsProbe, String> {
    let (base_url, api_key) = {
        let guard = state.read().await;
        let prov = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id);
        let url = base_url_override
            .filter(|s| !s.trim().is_empty())
            .or_else(|| prov.map(|p| p.base_url.clone()))
            .unwrap_or_default();
        let key = guard.get_provider_api_key(&provider_id);
        (url, key)
    };
    if base_url.trim().is_empty() {
        return Ok(llm::client::LocalRunningModelsProbe::default());
    }
    let client = LlmHttpClient::new(30).map_err(|e| e.to_string())?;
    Ok(client
        .fetch_running_local_models(&base_url, api_key.as_deref())
        .await)
}

#[tauri::command]
async fn transcribe_audio_api(
    state: State<'_, SharedState>,
    provider_id: String,
    model: String,
    file_name: String,
    mime_type: Option<String>,
    audio_base64: String,
    language: Option<String>,
) -> Result<String, String> {
    use base64::Engine as _;
    let (base_url, api_key, protocol, auth_header) = {
        let guard = state.read().await;
        let prov = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id)
            .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
        let key = guard.get_provider_api_key(&provider_id);
        (
            prov.base_url.clone(),
            key,
            prov.protocol.clone(),
            prov.auth_header.clone(),
        )
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|e| format!("Некорректные base64 аудиоданные: {e}"))?;
    let client = LlmHttpClient::new(180).map_err(|e| e.to_string())?;
    client
        .transcribe_audio(
            &base_url,
            api_key.as_deref(),
            protocol.as_deref(),
            auth_header.as_deref(),
            &model,
            &file_name,
            mime_type.as_deref(),
            &bytes,
            language.as_deref(),
        )
        .await
}

#[tauri::command]
async fn transcribe_audio_local_whisper(
    engine_path: String,
    model_path: String,
    file_name: String,
    audio_base64: String,
    language: Option<String>,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (engine_path, model_path, file_name, audio_base64, language);
        return Err("Локальный запуск бинарника whisper недоступен на Android — выберите HTTP STT-модель.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        use base64::Engine as _;
        let engine = engine_path.trim();
        let model = model_path.trim();
        if engine.is_empty() || model.is_empty() {
            return Err("Не указаны пути к движку whisper и файлу модели.".to_string());
        }
        if !std::path::Path::new(engine).exists() {
            return Err(format!("Движок whisper не найден: {engine}"));
        }
        if !std::path::Path::new(model).exists() {
            return Err(format!("Файл модели whisper не найден: {model}"));
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(audio_base64.trim())
            .map_err(|e| format!("Некорректные base64 аудиоданные: {e}"))?;

        let ext = std::path::Path::new(&file_name)
            .extension()
            .and_then(|s| s.to_str())
            .filter(|s| s.len() <= 8 && s.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or("wav");
        let temp_path =
            std::env::temp_dir().join(format!("mwai-stt-{}.{}", Uuid::new_v4().simple(), ext));
        tokio::fs::write(&temp_path, &bytes)
            .await
            .map_err(|e| format!("Не удалось записать временный аудиофайл: {e}"))?;

        let lang = language
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("auto");

        let mut cmd = tokio::process::Command::new(engine);
        cmd.arg("-m")
            .arg(model)
            .arg("-f")
            .arg(&temp_path)
            .arg("-l")
            .arg(lang)
            .arg("-nt")
            .arg("--no-prints");
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }

        let output_res = cmd.output().await;
        let output = match output_res {
            Ok(out) if out.status.success() => out,
            _ => {
                // Retry without --no-prints for older whisper builds
                let mut fallback = tokio::process::Command::new(engine);
                fallback
                    .arg("-m")
                    .arg(model)
                    .arg("-f")
                    .arg(&temp_path)
                    .arg("-l")
                    .arg(lang)
                    .arg("-nt");
                #[cfg(target_os = "windows")]
                {
                    fallback.creation_flags(0x0800_0000);
                }
                fallback
                    .output()
                    .await
                    .map_err(|e| format!("Не удалось запустить whisper ({engine}): {e}"))?
            }
        };

        let _ = tokio::fs::remove_file(&temp_path).await;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let snippet: String = stderr.trim().chars().take(240).collect();
            return Err(format!("whisper завершился с ошибкой: {snippet}"));
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let ts_re = regex::Regex::new(
            r"^\s*\[\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}\]\s*",
        )
        .ok();
        let cleaned = stdout
            .lines()
            .map(|line| {
                let l = line.trim();
                if let Some(re) = ts_re.as_ref() {
                    re.replace(l, "").trim().to_string()
                } else {
                    l.to_string()
                }
            })
            .filter(|l| !l.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        Ok(cleaned.trim().to_string())
    }
}

#[tauri::command]
async fn ocr_image_api(
    state: State<'_, SharedState>,
    provider_id: String,
    model: String,
    mime_type: Option<String>,
    image_base64: String,
    prompt: Option<String>,
) -> Result<String, String> {
    let (base_url, api_key, protocol, auth_header) = {
        let guard = state.read().await;
        let prov = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id)
            .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
        let key = guard.get_provider_api_key(&provider_id);
        (
            prov.base_url.clone(),
            key,
            prov.protocol.clone(),
            prov.auth_header.clone(),
        )
    };
    let client = LlmHttpClient::new(180).map_err(|e| e.to_string())?;
    client
        .ocr_image_api(
            &base_url,
            api_key.as_deref(),
            protocol.as_deref(),
            auth_header.as_deref(),
            &model,
            mime_type.as_deref(),
            &image_base64,
            prompt.as_deref().unwrap_or(""),
        )
        .await
}

#[tauri::command]
async fn ocr_image_local_tesseract(
    engine_path: String,
    file_name: String,
    image_base64: String,
    language: Option<String>,
) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (engine_path, file_name, image_base64, language);
        return Err("Локальный бинарник Tesseract недоступен на Android — используйте встроенный OCR (Tesseract.js) или HTTP OCR-модель.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        use base64::Engine as _;
        let engine = engine_path.trim();
        let bin = if engine.is_empty() { "tesseract" } else { engine };
        if engine.contains(std::path::MAIN_SEPARATOR)
            || engine.contains('/')
            || engine.contains('\\')
        {
            if !std::path::Path::new(engine).exists() {
                return Err(format!("Tesseract не найден: {engine}"));
            }
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(image_base64.trim())
            .map_err(|e| format!("Некорректные base64 данные изображения: {e}"))?;

        let ext = std::path::Path::new(&file_name)
            .extension()
            .and_then(|s| s.to_str())
            .filter(|s| s.len() <= 8 && s.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or("png");
        let temp_path =
            std::env::temp_dir().join(format!("mwai-ocr-{}.{}", Uuid::new_v4().simple(), ext));
        tokio::fs::write(&temp_path, &bytes)
            .await
            .map_err(|e| format!("Не удалось записать временное изображение: {e}"))?;

        let lang = language
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("rus+eng");

        let mut cmd = tokio::process::Command::new(bin);
        cmd.arg(&temp_path)
            .arg("stdout")
            .arg("-l")
            .arg(lang)
            .arg("--oem")
            .arg("1");
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }

        let output_res = cmd.output().await;
        let _ = tokio::fs::remove_file(&temp_path).await;

        let output =
            output_res.map_err(|e| format!("Не удалось запустить Tesseract ({bin}): {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let snippet: String = stderr.trim().chars().take(240).collect();
            return Err(format!("Tesseract завершился с ошибкой: {snippet}"));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        Ok(stdout.trim().to_string())
    }
}

#[tauri::command]
async fn check_tesseract_available(engine_path: Option<String>) -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = engine_path;
        return Ok(None);
    }
    #[cfg(not(target_os = "android"))]
    {
        let bin = engine_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("tesseract");
        let mut cmd = tokio::process::Command::new(bin);
        cmd.arg("--version");
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(0x0800_0000);
        }
        match cmd.output().await {
            Ok(out) if out.status.success() => {
                let first_line = String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .next()
                    .map(|s| s.trim().to_string())
                    .unwrap_or_else(|| "tesseract".to_string());
                Ok(Some(first_line))
            }
            _ => Ok(None),
        }
    }
}

#[tauri::command]
async fn start_llm_stream(
    app: AppHandle,
    state: State<'_, SharedState>,
    streams: State<'_, SharedStreams>,
    provider_id: String,
    model: String,
    messages: Vec<LlmMessageInput>,
    reasoning_effort: Option<String>,
    generation_params: Option<GenerationParamsInput>,
    scope_id: String,
) -> Result<StartStreamResponse, String> {
    let request_id = format!("req-{}", Uuid::new_v4());

    let (base_url, api_key, protocol, auth_header, timeout_secs, active_requests, keep_awake_active) = {
        let mut guard = state.write().await;
        let provider = guard
            .providers
            .iter()
            .find(|p| p.id == provider_id)
            .cloned()
            .ok_or_else(|| format!("Provider not found: {provider_id}"))?;

        guard.concurrency.acquire(
            &provider,
            request_id.clone(),
            model.clone(),
            scope_id,
        )?;
        let active = guard.concurrency.total_active();
        guard.keep_awake.sync(active);
        let key = guard.get_provider_api_key(&provider_id);
        let timeout_secs: u64 = 900;
        (
            provider.base_url,
            key,
            provider.protocol,
            provider.auth_header,
            timeout_secs,
            active,
            guard.keep_awake.is_active(),
        )
    };

    let cancel_rx = streams.register(&request_id);
    let state_arc = Arc::clone(state.inner());
    let streams_arc = Arc::clone(streams.inner());
    let req_id_task = request_id.clone();

    tokio::spawn(async move {
        let mut last_emit = std::time::Instant::now()
            .checked_sub(std::time::Duration::from_millis(50))
            .unwrap_or_else(std::time::Instant::now);

        let outcome = match LlmHttpClient::new(timeout_secs) {
            Ok(client) => {
                client
                    .stream_chat_completion(
                        &base_url,
                        api_key.as_deref(),
                        protocol.as_deref(),
                        auth_header.as_deref(),
                        &model,
                        &messages,
                        reasoning_effort.as_deref(),
                        generation_params.as_ref(),
                        cancel_rx,
                        |delta| {
                            if let Some(snap) = streams_arc.append_delta(
                                &req_id_task,
                                &delta.content,
                                &delta.reasoning,
                                &delta.tool_calls,
                                delta.usage.as_ref(),
                                delta.finish_reason.as_deref(),
                            ) {
                                if last_emit.elapsed() >= std::time::Duration::from_millis(24) {
                                    let _ = app.emit("mwai://llm-stream", &snap);
                                    last_emit = std::time::Instant::now();
                                }
                            }
                        },
                    )
                    .await
            }
            Err(e) => Err(format!("HTTP client init failed: {e}")),
        };

        let final_snap = match outcome {
            Ok((true, _)) => streams_arc.finish_stopped(&req_id_task),
            Ok((false, usage)) => streams_arc.finish_ok(&req_id_task, usage),
            Err(err) => streams_arc.finish_error(&req_id_task, err),
        };
        if let Some(snap) = final_snap {
            let _ = app.emit("mwai://llm-stream", &snap);
        }

        let mut guard = state_arc.write().await;
        guard.concurrency.release(&req_id_task);
        let remaining = guard.concurrency.total_active();
        guard.keep_awake.sync(remaining);
    });

    Ok(StartStreamResponse {
        request_id,
        active_requests,
        keep_awake_active,
    })
}

#[tauri::command]
fn poll_llm_stream(
    streams: State<'_, SharedStreams>,
    request_id: String,
) -> Option<StreamSnapshot> {
    streams.snapshot(&request_id)
}

#[tauri::command]
async fn stop_llm_request(
    state: State<'_, SharedState>,
    streams: State<'_, SharedStreams>,
    request_id: String,
) -> Result<bool, String> {
    let cancelled = streams.request_cancel(&request_id);
    let mut guard = state.write().await;
    guard.concurrency.release(&request_id);
    let remaining = guard.concurrency.total_active();
    guard.keep_awake.sync(remaining);
    Ok(cancelled)
}

#[tauri::command]
async fn set_keep_awake_enabled(
    state: State<'_, SharedState>,
    enabled: bool,
) -> Result<bool, String> {
    let mut guard = state.write().await;
    guard.set_keep_awake_enabled(enabled);
    Ok(guard.keep_awake.is_active())
}

#[tauri::command]
async fn sync_keep_awake_state(
    state: State<'_, SharedState>,
    mode: system::KeepAwakeMode,
    active_watch_project_ids: Vec<String>,
) -> Result<bool, String> {
    let mut guard = state.write().await;
    guard.sync_keep_awake_state(mode, active_watch_project_ids)
}

#[tauri::command]
async fn set_minimize_to_tray(
    state: State<'_, SharedState>,
    tray_flag: State<'_, SharedMinimizeToTray>,
    enabled: bool,
) -> Result<bool, String> {
    tray_flag.store(enabled, Ordering::Relaxed);
    let mut guard = state.write().await;
    guard.set_minimize_to_tray(enabled)?;
    Ok(enabled)
}

#[tauri::command]
async fn set_autostart_enabled(
    state: State<'_, SharedState>,
    enabled: bool,
) -> Result<bool, String> {
    let applied = system::set_autostart_enabled(enabled)?;
    let mut guard = state.write().await;
    guard.set_autostart_enabled(applied)?;
    Ok(applied)
}

#[tauri::command]
fn quit_app(app: AppHandle, sandbox: State<'_, SharedSandbox>) {
    sandbox.stop_all_sandboxes_blocking();
    app.exit(0);
}

#[derive(Serialize)]
struct SetChatsDirResult {
    chats_dir: String,
    chats: Vec<app_state::ChatSession>,
    projects: Vec<ProjectEntry>,
}

#[tauri::command]
async fn set_chats_dir(
    state: State<'_, SharedState>,
    chats_dir: String,
) -> Result<SetChatsDirResult, String> {
    let mut guard = state.write().await;
    let (chats_dir, chats) = guard.set_chats_dir(&chats_dir)?;
    let projects = guard.projects.clone();
    Ok(SetChatsDirResult {
        chats_dir,
        chats,
        projects,
    })
}

#[tauri::command]
async fn save_chat_session(
    state: State<'_, SharedState>,
    chat: ChatSession,
) -> Result<ChatSession, String> {
    let mut guard = state.write().await;
    guard.save_chat_session(chat)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn add_project(
    state: State<'_, SharedState>,
    name: String,
    root_path: String,
    git_dir_override: Option<String>,
    remote_repo: Option<String>,
    initial_policy: Option<AgentPolicy>,
    cross_access: Option<serde_json::Value>,
    git_connection_id: Option<String>,
    extra_remote_targets: Option<Vec<serde_json::Value>>,
) -> Result<ProjectEntry, String> {
    let mut guard = state.write().await;
    guard.add_project(
        name,
        root_path,
        git_dir_override,
        remote_repo,
        initial_policy,
        cross_access,
        git_connection_id,
        extra_remote_targets,
    )
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn update_project(
    state: State<'_, SharedState>,
    project_id: String,
    name: Option<String>,
    root_path: Option<String>,
    git_dir_override: Option<String>,
    remote_repo: Option<String>,
    description: Option<String>,
    policy: Option<AgentPolicy>,
    cross_access: Option<serde_json::Value>,
    git_connection_id: Option<String>,
    extra_remote_targets: Option<Vec<serde_json::Value>>,
) -> Result<ProjectEntry, String> {
    let mut guard = state.write().await;
    guard.update_project(
        &project_id,
        name,
        root_path,
        git_dir_override,
        remote_repo,
        description,
        policy,
        cross_access,
        git_connection_id,
        extra_remote_targets,
    )
}

#[tauri::command]
async fn remove_project(state: State<'_, SharedState>, project_id: String) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.remove_project(&project_id)
}

#[tauri::command]
async fn save_project_messages(
    state: State<'_, SharedState>,
    project_id: String,
    messages: Vec<app_state::ChatMessage>,
) -> Result<usize, String> {
    let mut guard = state.write().await;
    guard.save_project_messages(&project_id, messages)
}

#[tauri::command]
async fn archive_scope_messages(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    messages: Vec<app_state::ChatMessage>,
) -> Result<usize, String> {
    let guard = state.read().await;
    guard.archive_scope_messages(&scope_type, &scope_id, messages)
}

#[tauri::command]
async fn load_archived_scope_messages(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    before_count: Option<usize>,
    limit: Option<usize>,
) -> Result<app_state::ArchivedMessagesPage, String> {
    let guard = state.read().await;
    guard.load_archived_scope_messages(&scope_type, &scope_id, before_count, limit)
}

#[tauri::command]
async fn get_archived_scope_count(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
) -> Result<usize, String> {
    let guard = state.read().await;
    Ok(guard.get_archived_scope_count(&scope_type, &scope_id))
}

#[tauri::command]
async fn set_project_policy(
    state: State<'_, SharedState>,
    project_id: String,
    policy: AgentPolicy,
) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.set_project_policy(&project_id, policy)
}

#[tauri::command]
async fn list_project_files(
    state: State<'_, SharedState>,
    project_id: String,
    include_gitignored: Option<bool>,
) -> Result<Vec<ProjectFileEntry>, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::list_project_files_sandboxed_with_options(
        &root_path,
        600,
        include_gitignored.unwrap_or(false),
    )
}

#[tauri::command]
async fn read_project_file(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
) -> Result<String, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::read_project_file_sandboxed(&root_path, &relative_path)
}

#[tauri::command]
async fn read_project_file_preview(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
) -> Result<project::assets::ProjectFilePreviewPayload, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    tokio::task::spawn_blocking(move || {
        project::assets::read_project_file_preview_sandboxed(&root_path, &relative_path)
    })
    .await
    .map_err(|e| format!("Ошибка чтения предпросмотра файла: {e}"))?
}

#[tauri::command]
async fn write_project_file(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::write_project_file_sandboxed(&root_path, &relative_path, &content)
}

#[tauri::command]
async fn create_project_directory(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
) -> Result<(), String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::create_project_directory_sandboxed(&root_path, &relative_path)
}

#[tauri::command]
async fn delete_project_file(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
) -> Result<(), String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::delete_project_file_sandboxed(&root_path, &relative_path)
}

#[tauri::command]
async fn delete_project_directory(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
    allow_recursive: Option<bool>,
) -> Result<String, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::delete_project_directory_sandboxed(
        &root_path,
        &relative_path,
        allow_recursive.unwrap_or(true),
    )
}

#[tauri::command]
async fn rename_project_entry(
    state: State<'_, SharedState>,
    project_id: String,
    from_relative_path: String,
    to_relative_path: String,
) -> Result<(), String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::rename_project_entry_sandboxed(&root_path, &from_relative_path, &to_relative_path)
}

#[tauri::command]
async fn copy_project_entry(
    state: State<'_, SharedState>,
    project_id: String,
    from_relative_path: String,
    to_relative_path: String,
) -> Result<(), String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::copy_project_entry_sandboxed(&root_path, &from_relative_path, &to_relative_path)
}

#[tauri::command]
async fn read_project_binary_file(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
) -> Result<project::ProjectBinaryFilePayload, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    tokio::task::spawn_blocking(move || {
        project::read_project_binary_file_sandboxed(&root_path, &relative_path)
    })
    .await
    .map_err(|e| format!("Ошибка чтения бинарного файла: {e}"))?
}

#[tauri::command]
async fn write_project_binary_file(
    state: State<'_, SharedState>,
    project_id: String,
    relative_path: String,
    data_base64: String,
) -> Result<u64, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    tokio::task::spawn_blocking(move || {
        project::write_project_binary_file_sandboxed(&root_path, &relative_path, &data_base64)
    })
    .await
    .map_err(|e| format!("Ошибка записи бинарного файла: {e}"))?
}

#[tauri::command]
async fn get_project_git_status(
    state: State<'_, SharedState>,
    project_id: String,
) -> Result<GitStatusSummary, String> {
    let (root_path, git_dir_override) = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| (p.root_path.clone(), p.git_dir_override.clone()))
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::get_git_status_summary(&root_path, git_dir_override.as_deref())
}

#[tauri::command]
async fn git_history_list(
    state: State<'_, SharedState>,
    project_id: String,
    file_path: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<project::GitHistoryCommitDto>, String> {
    let (root_path, git_dir_override) = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| (p.root_path.clone(), p.git_dir_override.clone()))
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::get_git_history_list(
        &root_path,
        git_dir_override.as_deref(),
        file_path.as_deref(),
        limit,
    )
}

#[tauri::command]
async fn git_commit_detail(
    state: State<'_, SharedState>,
    project_id: String,
    hash: String,
    file_path: Option<String>,
) -> Result<String, String> {
    let (root_path, git_dir_override) = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| (p.root_path.clone(), p.git_dir_override.clone()))
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::get_git_commit_detail(
        &root_path,
        git_dir_override.as_deref(),
        &hash,
        file_path.as_deref(),
    )
}

#[tauri::command]
async fn inspect_project_git_sync(
    state: State<'_, SharedState>,
    project_id: Option<String>,
    root_path: Option<String>,
    git_dir_override: Option<String>,
    fetch_remote: Option<bool>,
) -> Result<project::GitSyncStatus, String> {
    let (saved_root, saved_git_dir) = if let Some(pid) = project_id.as_deref() {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == pid)
            .map(|p| (Some(p.root_path.clone()), p.git_dir_override.clone()))
            .unwrap_or((None, None))
    } else {
        (None, None)
    };
    let eff_root = root_path
        .filter(|s| !s.trim().is_empty())
        .or(saved_root)
        .unwrap_or_default();
    let eff_git_dir = git_dir_override
        .filter(|s| !s.trim().is_empty())
        .or(saved_git_dir);
    let do_fetch = fetch_remote.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        project::inspect_git_sync_status(&eff_root, eff_git_dir.as_deref(), do_fetch)
    })
    .await
    .map_err(|e| format!("Ошибка проверки Git: {e}"))?
}

#[tauri::command]
async fn sync_project_git_pull(
    state: State<'_, SharedState>,
    project_id: Option<String>,
    root_path: Option<String>,
    git_dir_override: Option<String>,
    mode: Option<String>,
) -> Result<project::GitSyncStatus, String> {
    let (saved_root, saved_git_dir) = if let Some(pid) = project_id.as_deref() {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == pid)
            .map(|p| (Some(p.root_path.clone()), p.git_dir_override.clone()))
            .unwrap_or((None, None))
    } else {
        (None, None)
    };
    let eff_root = root_path
        .filter(|s| !s.trim().is_empty())
        .or(saved_root)
        .unwrap_or_default();
    let eff_git_dir = git_dir_override
        .filter(|s| !s.trim().is_empty())
        .or(saved_git_dir);
    let pull_mode = mode.unwrap_or_else(|| "ff_only".to_string());
    tokio::task::spawn_blocking(move || {
        project::sync_git_pull(&eff_root, eff_git_dir.as_deref(), &pull_mode)
    })
    .await
    .map_err(|e| format!("Ошибка обновления Git: {e}"))?
}

#[tauri::command]
async fn search_project_text(
    state: State<'_, SharedState>,
    project_id: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<ProjectSearchHit>, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    project::search_project_text_sandboxed(&root_path, &query, max_results.unwrap_or(50))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn execute_agent_tool(
    state: State<'_, SharedState>,
    sandbox: State<'_, SharedSandbox>,
    project_id: String,
    policy: AgentPolicy,
    tool_name: String,
    args: serde_json::Value,
    allow_local_shell: Option<bool>,
    shell_approved: Option<bool>,
    trusted_auto_release: Option<bool>,
    cross_project_read_only: Option<bool>,
    allow_recursive_dir_delete: Option<bool>,
    git_service: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<AgentToolExecutionResult, String> {
    let (root_path, git_dir_override) = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| (p.root_path.clone(), p.git_dir_override.clone()))
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    Ok(agent::execute_project_tool_async_full(
        &root_path,
        git_dir_override.as_deref(),
        policy,
        &tool_name,
        &args,
        allow_local_shell.unwrap_or(false),
        shell_approved.unwrap_or(false),
        trusted_auto_release.unwrap_or(false),
        cross_project_read_only.unwrap_or(false),
        allow_recursive_dir_delete.unwrap_or(false),
        Some(sandbox.inner().as_ref()),
        Some(project_id.as_str()),
        git_service.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await)
}

#[tauri::command]
async fn sandbox_probe() -> Result<SandboxProbeResult, String> {
    Ok(SandboxRegistry::probe_runtimes().await)
}

#[tauri::command]
async fn sandbox_status(
    sandbox: State<'_, SharedSandbox>,
    project_id: String,
) -> Result<SandboxSessionStatus, String> {
    Ok(sandbox.get_status(&project_id).await)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn sandbox_start(
    state: State<'_, SharedState>,
    sandbox: State<'_, SharedSandbox>,
    project_id: String,
    runtime: Option<String>,
    image: String,
    mount_mode: Option<String>,
    ephemeral_dirs: Option<Vec<String>>,
    setup_command: Option<String>,
    network_disabled: Option<bool>,
) -> Result<SandboxSessionStatus, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    sandbox
        .start_sandbox(
            &project_id,
            &root_path,
            runtime.as_deref(),
            &image,
            mount_mode.as_deref(),
            ephemeral_dirs,
            setup_command.as_deref(),
            network_disabled.unwrap_or(false),
        )
        .await
}

#[tauri::command]
async fn sandbox_exec(
    sandbox: State<'_, SharedSandbox>,
    project_id: String,
    command: String,
    timeout_secs: Option<u64>,
) -> Result<ShellCommandOutput, String> {
    sandbox
        .exec_in_sandbox(&project_id, &command, timeout_secs.unwrap_or(120))
        .await
}

#[tauri::command]
async fn sandbox_stop(
    sandbox: State<'_, SharedSandbox>,
    project_id: String,
) -> Result<String, String> {
    sandbox.stop_sandbox(&project_id).await
}

#[tauri::command]
async fn get_project_agents_md(
    state: State<'_, SharedState>,
    project_id: String,
) -> Result<String, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    let (_count, combined) = project::collect_agents_md_hierarchy(&root_path)?;
    Ok(combined)
}

#[tauri::command]
async fn start_project_preview(
    state: State<'_, SharedState>,
    preview: State<'_, SharedPreview>,
    project_id: String,
) -> Result<PreviewServerStatus, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    preview.start_preview(&project_id, &root_path).await
}

#[tauri::command]
async fn stop_project_preview(
    preview: State<'_, SharedPreview>,
    project_id: String,
) -> Result<PreviewServerStatus, String> {
    Ok(preview.stop_preview(&project_id).await)
}

#[tauri::command]
async fn get_project_preview_status(
    preview: State<'_, SharedPreview>,
    project_id: String,
) -> Result<PreviewServerStatus, String> {
    Ok(preview.status(&project_id).await)
}

#[tauri::command]
async fn save_project_plan(
    state: State<'_, SharedState>,
    project_id: String,
    plan: Option<serde_json::Value>,
) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.save_project_plan(&project_id, plan)
}

#[tauri::command]
async fn save_self_learning_rules(
    state: State<'_, SharedState>,
    rules: Vec<serde_json::Value>,
) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.save_self_learning_rules(rules)
}

#[tauri::command]
async fn sync_project_runtime(
    state: State<'_, SharedState>,
    project_id: String,
    approvals: Option<Vec<serde_json::Value>>,
    pty_lines: Option<Vec<String>>,
) -> Result<(), String> {
    let mut guard = state.write().await;
    guard.sync_project_runtime(&project_id, approvals, pty_lines);
    Ok(())
}

#[tauri::command]
async fn pty_start_session(
    state: State<'_, SharedState>,
    pty: State<'_, SharedPty>,
    project_id: String,
) -> Result<PtySessionSnapshot, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
    };
    pty.start_session(&project_id, &root_path)
}

#[tauri::command]
fn pty_write_input(
    pty: State<'_, SharedPty>,
    project_id: String,
    data: String,
) -> Result<(), String> {
    pty.write_input(&project_id, &data)
}

#[tauri::command]
fn pty_poll_output(
    pty: State<'_, SharedPty>,
    project_id: String,
    cursor: usize,
) -> Result<PtySessionSnapshot, String> {
    pty.poll_output(&project_id, cursor)
}

#[tauri::command]
fn pty_stop_session(pty: State<'_, SharedPty>, project_id: String) -> Result<bool, String> {
    pty.stop_session(&project_id)
}

#[tauri::command]
async fn run_project_shell_command(
    state: State<'_, SharedState>,
    project_id: String,
    command: String,
    timeout_secs: Option<u64>,
) -> Result<ShellCommandOutput, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| !project_id.trim().is_empty() && p.id == project_id)
            .map(|p| p.root_path.clone())
            .filter(|p| !p.trim().is_empty() && std::path::Path::new(p).exists())
            .unwrap_or_else(|| {
                dirs::home_dir()
                    .or_else(|| std::env::current_dir().ok())
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| ".".to_string())
            })
    };
    project::pty::run_oneshot_shell_command(&root_path, &command, timeout_secs.unwrap_or(60)).await
}

#[tauri::command]
async fn open_external_terminal(
    state: State<'_, SharedState>,
    project_id: String,
    command: String,
) -> Result<String, String> {
    let root_path = {
        let guard = state.read().await;
        guard
            .projects
            .iter()
            .find(|p| !project_id.trim().is_empty() && p.id == project_id)
            .map(|p| p.root_path.clone())
            .filter(|p| !p.trim().is_empty() && std::path::Path::new(p).exists())
            .unwrap_or_else(|| {
                dirs::home_dir()
                    .or_else(|| std::env::current_dir().ok())
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| ".".to_string())
            })
    };
    project::pty::open_external_terminal(&root_path, &command)
}

#[tauri::command]
async fn upsert_mcp_server(
    state: State<'_, SharedState>,
    server: McpServerConfig,
) -> Result<Vec<McpServerConfig>, String> {
    let mut guard = state.write().await;
    guard.upsert_mcp_server(server)?;
    Ok(guard.mcp_servers.clone())
}

#[tauri::command]
async fn delete_mcp_server(
    state: State<'_, SharedState>,
    mcp_id: String,
) -> Result<Vec<McpServerConfig>, String> {
    let mut guard = state.write().await;
    guard.delete_mcp_server(&mcp_id)?;
    Ok(guard.mcp_servers.clone())
}

#[tauri::command]
async fn probe_mcp_server(server: McpServerConfig) -> Result<McpProbeResult, String> {
    Ok(mcp::probe_mcp_server(&server).await)
}

#[tauri::command]
async fn call_mcp_tool(
    state: State<'_, SharedState>,
    server_id: String,
    tool_name: String,
    arguments: serde_json::Value,
) -> Result<McpCallResult, String> {
    let server = {
        let guard = state.read().await;
        guard
            .mcp_servers
            .iter()
            .find(|m| m.id == server_id)
            .cloned()
            .ok_or_else(|| format!("MCP-сервер не найден: {server_id}"))?
    };
    Ok(mcp::call_mcp_tool(&server, &tool_name, arguments).await)
}

#[tauri::command]
async fn save_slash_commands(
    state: State<'_, SharedState>,
    commands: Vec<SlashCommandDef>,
) -> Result<Vec<SlashCommandDef>, String> {
    let mut guard = state.write().await;
    guard.save_slash_commands(commands)?;
    Ok(guard.slash_commands.clone())
}

#[tauri::command]
async fn web_search(query: String, max_results: Option<usize>) -> Result<WebSearchResponse, String> {
    llm::search::search_web_live(&query, max_results.unwrap_or(5)).await
}

#[tauri::command]
async fn get_remote_host_status(
    remote_host: State<'_, SharedRemoteHost>,
) -> Result<RemoteHostStatus, String> {
    Ok(remote_host.status().await)
}

#[tauri::command]
async fn start_remote_host(
    app: AppHandle,
    state: State<'_, SharedState>,
    remote_host: State<'_, SharedRemoteHost>,
    bind_addr: Option<String>,
    port: Option<u16>,
    require_password: Option<bool>,
    custom_token: Option<String>,
    allow_remember_token: Option<bool>,
) -> Result<RemoteHostStatus, String> {
    remote_host
        .start(
            Arc::clone(state.inner()),
            bind_addr,
            port,
            require_password.unwrap_or(true),
            custom_token,
            allow_remember_token.unwrap_or(true),
            Some(app),
        )
        .await
}

#[tauri::command]
async fn stop_remote_host(
    remote_host: State<'_, SharedRemoteHost>,
) -> Result<RemoteHostStatus, String> {
    Ok(remote_host.stop().await)
}

#[tauri::command]
async fn take_remote_host_commands(
    remote_host: State<'_, SharedRemoteHost>,
) -> Result<Vec<remote::RemoteHostCommand>, String> {
    Ok(remote_host.take_pending_commands().await)
}

#[tauri::command]
async fn remote_broadcast_snapshot(
    state: State<'_, SharedState>,
    remote_host: State<'_, SharedRemoteHost>,
    reason: Option<String>,
) -> Result<(), String> {
    let guard = state.read().await;
    remote_host
        .broadcast_snapshot(&guard, reason.as_deref().unwrap_or("host_sync"))
        .await;
    Ok(())
}

#[tauri::command]
async fn probe_remote_host(
    target_url: String,
    token: Option<String>,
) -> Result<RemoteProbeResult, String> {
    Ok(remote::probe_remote_host(&target_url, token.as_deref()).await)
}

#[tauri::command]
async fn fetch_remote_workspace(
    target_url: String,
    token: Option<String>,
) -> Result<serde_json::Value, String> {
    remote::fetch_remote_workspace(&target_url, token.as_deref()).await
}

#[tauri::command]
async fn remote_send_chat_message(
    target_url: String,
    token: Option<String>,
    chat_id: String,
    content: String,
    source_device: Option<String>,
) -> Result<serde_json::Value, String> {
    remote::send_remote_chat_message(
        &target_url,
        token.as_deref(),
        &chat_id,
        &content,
        source_device.as_deref(),
    )
    .await
}

#[tauri::command]
async fn remote_execute_command(
    target_url: String,
    token: Option<String>,
    device_label: Option<String>,
    command: remote::RemoteHostCommand,
) -> Result<serde_json::Value, String> {
    remote::send_remote_command(&target_url, token.as_deref(), device_label.as_deref(), command).await
}

#[tauri::command]
async fn remote_set_project_policy(
    target_url: String,
    token: Option<String>,
    project_id: String,
    policy: AgentPolicy,
) -> Result<(), String> {
    remote::remote_set_project_policy(&target_url, token.as_deref(), &project_id, policy).await
}

#[tauri::command]
async fn remote_resolve_approval(
    target_url: String,
    token: Option<String>,
    project_id: String,
    approval_id: String,
    approved: bool,
) -> Result<(), String> {
    remote::remote_resolve_approval(
        &target_url,
        token.as_deref(),
        &project_id,
        &approval_id,
        approved,
    )
    .await
}

#[tauri::command]
async fn remote_create_chat(
    target_url: String,
    token: Option<String>,
    title: Option<String>,
    system_prompt: Option<String>,
) -> Result<serde_json::Value, String> {
    remote::remote_create_chat(
        &target_url,
        token.as_deref(),
        title.as_deref(),
        system_prompt.as_deref(),
    )
    .await
}

#[tauri::command]
async fn remote_list_project_files(
    target_url: String,
    token: Option<String>,
    project_id: String,
) -> Result<Vec<ProjectFileEntry>, String> {
    remote::remote_list_project_files(&target_url, token.as_deref(), &project_id).await
}

#[tauri::command]
async fn remote_read_project_file(
    target_url: String,
    token: Option<String>,
    project_id: String,
    relative_path: String,
) -> Result<String, String> {
    remote::remote_read_project_file(&target_url, token.as_deref(), &project_id, &relative_path).await
}

#[tauri::command]
async fn remote_read_project_file_preview(
    target_url: String,
    token: Option<String>,
    project_id: String,
    relative_path: String,
) -> Result<project::assets::ProjectFilePreviewPayload, String> {
    remote::remote_read_project_file_preview(
        &target_url,
        token.as_deref(),
        &project_id,
        &relative_path,
    )
    .await
}

#[tauri::command]
async fn detect_godot_migration() -> Result<Vec<GodotMigrationCandidate>, String> {
    Ok(migration::detect_mwai_godot_configs())
}

#[tauri::command]
async fn read_godot_config_file(path: String) -> Result<String, String> {
    migration::read_godot_config_file(&path)
}

#[tauri::command]
async fn import_godot_config(
    state: State<'_, SharedState>,
    raw_json: String,
) -> Result<GodotImportReport, String> {
    let mut guard = state.write().await;
    migration::import_from_json(&mut guard, &raw_json)
}

#[tauri::command]
fn get_app_version() -> AppVersionInfo {
    updater::app_version_info()
}

#[tauri::command]
async fn check_for_updates(repo: Option<String>) -> Result<UpdateCheckResult, String> {
    updater::check_for_updates_remote(repo).await
}

#[tauri::command]
async fn list_releases_history(repo: Option<String>) -> Result<Vec<ReleaseHistoryItem>, String> {
    updater::list_releases_history_remote(repo).await
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    tracker: State<'_, SharedUpdater>,
    asset_url: String,
    asset_name: String,
    expected_sha256: Option<String>,
    manual_mode: Option<bool>,
) -> Result<InstallOutcome, String> {
    updater::download_and_install(
        &app,
        tracker.inner(),
        asset_url,
        asset_name,
        expected_sha256,
        manual_mode.unwrap_or(false),
    )
    .await
}

#[tauri::command]
fn get_update_progress(tracker: State<'_, SharedUpdater>) -> UpdateProgress {
    tracker.snapshot()
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    updater::open_external_url(&app, &url)
}

#[cfg(target_os = "windows")]
fn normalize_windows_explorer_path(path: &std::path::Path) -> String {
    let raw = path
        .canonicalize()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| path.to_string_lossy().to_string())
        .replace('/', "\\");
    let stripped = if let Some(rest) = raw.strip_prefix("\\\\?\\UNC\\") {
        format!("\\\\{rest}")
    } else if let Some(rest) = raw.strip_prefix("\\\\?\\") {
        rest.to_string()
    } else {
        raw
    };
    let trimmed = stripped.trim_end_matches('\\');
    if trimmed.len() == 2 && trimmed.ends_with(':') {
        format!("{trimmed}\\")
    } else if trimmed.is_empty() {
        stripped
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
fn open_path_in_system(app: AppHandle, path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Путь не указан".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = &app;
        let target = std::path::Path::new(trimmed);
        if !target.exists() {
            return Err(format!("Путь не найден: {trimmed}"));
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let win_path = normalize_windows_explorer_path(target);
            if target.is_dir() {
                std::process::Command::new("explorer.exe")
                    .raw_arg(format!("\"{win_path}\""))
                    .stdin(std::process::Stdio::null())
                    .spawn()
                    .map_err(|e| format!("Не удалось открыть папку в проводнике: {e}"))?;
            } else {
                std::process::Command::new("cmd.exe")
                    .args(["/C", "start", ""])
                    .arg(&win_path)
                    .stdin(std::process::Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| format!("Не удалось открыть файл в системе: {e}"))?;
            }
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(target)
                .stdin(std::process::Stdio::null())
                .spawn()
                .map_err(|e| format!("Не удалось открыть путь: {e}"))?;
            return Ok(());
        }
        #[cfg(target_os = "linux")]
        {
            std::process::Command::new("xdg-open")
                .arg(target)
                .stdin(std::process::Stdio::null())
                .spawn()
                .map_err(|e| format!("Не удалось открыть путь: {e}"))?;
            return Ok(());
        }
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        Err("Открытие локальных файлов в проводнике недоступно на Android.".to_string())
    }
}

#[tauri::command]
fn reveal_in_file_manager(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Путь не указан".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let target = std::path::Path::new(trimmed);
        if !target.exists() {
            return Err(format!("Путь не найден: {trimmed}"));
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let win_path = normalize_windows_explorer_path(target);
            let mut cmd = std::process::Command::new("explorer.exe");
            cmd.stdin(std::process::Stdio::null());
            // Pass /select,"<path>" via raw_arg so Rust does NOT wrap the entire /select,...
            // argument in outer quotes (which causes explorer.exe to fall back to Documents).
            if target.is_file() {
                cmd.raw_arg(format!("/select,\"{win_path}\""));
            } else {
                cmd.raw_arg(format!("\"{win_path}\""));
            }
            cmd.spawn()
                .map_err(|e| format!("Не удалось открыть проводник: {e}"))?;
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            let mut cmd = std::process::Command::new("open");
            cmd.stdin(std::process::Stdio::null());
            if target.is_file() {
                cmd.arg("-R").arg(target);
            } else {
                cmd.arg(target);
            }
            cmd.spawn()
                .map_err(|e| format!("Не удалось открыть Finder: {e}"))?;
            return Ok(());
        }
        #[cfg(target_os = "linux")]
        {
            let dir = if target.is_dir() {
                target
            } else {
                target.parent().unwrap_or(target)
            };
            std::process::Command::new("xdg-open")
                .arg(dir)
                .stdin(std::process::Stdio::null())
                .spawn()
                .map_err(|e| format!("Не удалось открыть файловый менеджер: {e}"))?;
            return Ok(());
        }
    }
    #[cfg(target_os = "android")]
    {
        Err("Проводник недоступен на Android.".to_string())
    }
}

#[tauri::command]
fn toggle_fullscreen(app: AppHandle) -> Result<bool, String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri::Manager;
        let window = app
            .get_webview_window("main")
            .ok_or_else(|| "Главное окно не найдено".to_string())?;
        let next = !window.is_fullscreen().unwrap_or(false);
        window
            .set_fullscreen(next)
            .map_err(|e| format!("Не удалось переключить полный экран: {e}"))?;
        Ok(next)
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        Ok(false)
    }
}

#[cfg(not(target_os = "android"))]
fn dialog_filepath_to_string(fp: tauri_plugin_dialog::FilePath) -> String {
    match fp.into_path() {
        Ok(p) => p.to_string_lossy().into_owned(),
        Err(orig) => {
            let s = orig.to_string();
            s.strip_prefix("file:///").unwrap_or(&s).to_string()
        }
    }
}

#[tauri::command]
async fn pick_directory(
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        tokio::task::spawn_blocking(move || {
            let mut builder = app.dialog().file();
            if let Some(t) = title.filter(|s| !s.trim().is_empty()) {
                builder = builder.set_title(t);
            }
            if let Some(dp) = default_path.filter(|s| !s.trim().is_empty()) {
                let path = std::path::PathBuf::from(dp);
                if path.exists() {
                    builder = builder.set_directory(path);
                }
            }
            builder.blocking_pick_folder().map(dialog_filepath_to_string)
        })
        .await
        .map_err(|e| format!("Ошибка диалога выбора папки: {e}"))
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, title, default_path);
        Err("На Android системный выбор папки недоступен — укажите путь вручную.".to_string())
    }
}

#[tauri::command]
async fn pick_file(
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
    filter_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        tokio::task::spawn_blocking(move || {
            let mut builder = app.dialog().file();
            if let Some(t) = title.filter(|s| !s.trim().is_empty()) {
                builder = builder.set_title(t);
            }
            if let Some(dp) = default_path.filter(|s| !s.trim().is_empty()) {
                let path = std::path::PathBuf::from(dp);
                if path.is_dir() {
                    builder = builder.set_directory(path);
                } else if let Some(parent) = path.parent().filter(|p| p.exists()) {
                    builder = builder.set_directory(parent);
                }
            }
            if let Some(exts) = extensions.filter(|e| !e.is_empty()) {
                let label = filter_name.unwrap_or_else(|| "Files".to_string());
                let refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
                builder = builder.add_filter(label, &refs);
            }
            builder.blocking_pick_file().map(dialog_filepath_to_string)
        })
        .await
        .map_err(|e| format!("Ошибка диалога выбора файла: {e}"))
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, title, default_path, filter_name, extensions);
        Err("На Android используйте стандартный импорт/выбор файла.".to_string())
    }
}

#[tauri::command]
async fn pick_save_file(
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
    default_name: Option<String>,
    filter_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        tokio::task::spawn_blocking(move || {
            let mut builder = app.dialog().file();
            if let Some(t) = title.filter(|s| !s.trim().is_empty()) {
                builder = builder.set_title(t);
            }
            if let Some(dp) = default_path.filter(|s| !s.trim().is_empty()) {
                let path = std::path::PathBuf::from(dp);
                if path.is_dir() {
                    builder = builder.set_directory(path);
                } else if let Some(parent) = path.parent().filter(|p| p.exists()) {
                    builder = builder.set_directory(parent);
                }
            }
            if let Some(name) = default_name.filter(|s| !s.trim().is_empty()) {
                builder = builder.set_file_name(name);
            }
            if let Some(exts) = extensions.filter(|e| !e.is_empty()) {
                let label = filter_name.unwrap_or_else(|| "Files".to_string());
                let refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
                builder = builder.add_filter(label, &refs);
            }
            builder.blocking_save_file().map(dialog_filepath_to_string)
        })
        .await
        .map_err(|e| format!("Ошибка диалога сохранения файла: {e}"))
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, title, default_path, default_name, filter_name, extensions);
        Err("На Android используйте экспорт через загрузку файла.".to_string())
    }
}

#[tauri::command]
async fn read_text_file_abs(path: String) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к файлу не указан".to_string());
    }
    tokio::task::spawn_blocking(move || {
        std::fs::read_to_string(&trimmed)
            .map_err(|e| format!("Не удалось прочитать файл «{trimmed}»: {e}"))
    })
    .await
    .map_err(|e| format!("Ошибка чтения файла: {e}"))?
}

#[tauri::command]
async fn write_text_file_abs(path: String, content: String) -> Result<(), String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к файлу не указан".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let p = std::path::Path::new(&trimmed);
        if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Не удалось создать папку для файла: {e}"))?;
            }
        }
        std::fs::write(p, content.as_bytes())
            .map_err(|e| format!("Не удалось записать файл «{trimmed}»: {e}"))
    })
    .await
    .map_err(|e| format!("Ошибка записи файла: {e}"))?
}

fn decode_attachment_base64(raw: &str) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    let trimmed = raw.trim();
    let payload = match trimmed.find(";base64,") {
        Some(idx) if trimmed.starts_with("data:") => &trimmed[idx + 8..],
        _ => trimmed,
    };
    base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("Ошибка декодирования base64 файла: {e}"))
}

fn sanitize_attachment_filename(raw: &str) -> String {
    let base = raw
        .replace('\\', "/")
        .rsplit('/')
        .next()
        .unwrap_or("document")
        .trim()
        .to_string();
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "document.bin".to_string()
    } else {
        trimmed.chars().take(160).collect()
    }
}

#[tauri::command]
async fn write_binary_file_abs(path: String, data_base64: String) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к файлу не указан".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let bytes = decode_attachment_base64(&data_base64)?;
        let p = std::path::Path::new(&trimmed);
        if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Не удалось создать папку для файла: {e}"))?;
            }
        }
        std::fs::write(p, &bytes)
            .map_err(|e| format!("Не удалось записать файл «{trimmed}»: {e}"))?;
        Ok(p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Ошибка записи бинарного файла: {e}"))?
}

fn clean_display_path(path: &std::path::Path) -> String {
    let raw = path.to_string_lossy().into_owned();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        raw
    }
}

fn is_forbidden_external_path(path: &std::path::Path) -> bool {
    for comp in path.components() {
        if let std::path::Component::Normal(os_name) = comp {
            if os_name.to_string_lossy().eq_ignore_ascii_case(".git") {
                return true;
            }
        }
    }
    let norm = clean_display_path(path).replace('\\', "/").to_lowercase();
    let forbidden_prefixes = [
        "c:/windows",
        "c:/program files",
        "c:/program files (x86)",
        "c:/programdata/microsoft",
        "/etc",
        "/usr",
        "/bin",
        "/sbin",
        "/system",
        "/library",
        "/proc",
        "/sys",
        "/dev",
    ];
    forbidden_prefixes
        .iter()
        .any(|prefix| norm == *prefix || norm.starts_with(&format!("{prefix}/")))
}

fn canonicalize_safe_external_file(raw: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Путь к файлу не указан.".to_string());
    }
    let p = std::path::PathBuf::from(trimmed);
    let meta = std::fs::symlink_metadata(&p)
        .map_err(|e| format!("Файл не найден или недоступен («{trimmed}»): {e}"))?;
    if meta.file_type().is_symlink() {
        return Err("Символические ссылки запрещены для прямого редактирования оригиналов.".to_string());
    }
    if !meta.is_file() {
        return Err("Указанный путь не является обычным файлом.".to_string());
    }
    let canon = std::fs::canonicalize(&p)
        .map_err(|e| format!("Не удалось нормализовать путь «{trimmed}»: {e}"))?;
    if is_forbidden_external_path(&canon) {
        return Err("Системные каталоги и внутренние папки .git защищены от редактирования.".to_string());
    }
    Ok(canon)
}

#[derive(Serialize)]
struct PickedAttachmentFilePayload {
    path: String,
    name: String,
    size_bytes: u64,
    data_base64: Option<String>,
    too_large: bool,
}

const MAX_PICKED_ATTACHMENT_BYTES: u64 = 20 * 1024 * 1024;

fn read_local_file_as_picked_payload(
    raw_path: &str,
) -> Result<PickedAttachmentFilePayload, String> {
    use base64::Engine as _;
    let canon = canonicalize_safe_external_file(raw_path)?;
    let meta = std::fs::metadata(&canon)
        .map_err(|e| format!("Не удалось прочитать метаданные файла: {e}"))?;
    let size_bytes = meta.len();
    let display_path = clean_display_path(&canon);
    let name = canon
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "file".to_string());
    if size_bytes > MAX_PICKED_ATTACHMENT_BYTES {
        return Ok(PickedAttachmentFilePayload {
            path: display_path,
            name,
            size_bytes,
            data_base64: None,
            too_large: true,
        });
    }
    let bytes = std::fs::read(&canon)
        .map_err(|e| format!("Не удалось прочитать файл «{display_path}»: {e}"))?;
    let data_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(PickedAttachmentFilePayload {
        path: display_path,
        name,
        size_bytes: bytes.len() as u64,
        data_base64: Some(data_base64),
        too_large: false,
    })
}

#[tauri::command]
async fn pick_attachment_files(
    app: AppHandle,
    title: Option<String>,
    default_path: Option<String>,
) -> Result<Vec<PickedAttachmentFilePayload>, String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        tokio::task::spawn_blocking(move || {
            let mut builder = app.dialog().file();
            builder = builder.set_title(
                title
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "Прикрепить файлы".to_string()),
            );
            if let Some(dp) = default_path.filter(|s| !s.trim().is_empty()) {
                let path = std::path::PathBuf::from(dp);
                if path.is_dir() {
                    builder = builder.set_directory(path);
                } else if let Some(parent) = path.parent().filter(|p| p.exists()) {
                    builder = builder.set_directory(parent);
                }
            }
            let picked = match builder.blocking_pick_files() {
                Some(list) => list,
                None => return Ok(Vec::new()),
            };
            let mut out = Vec::new();
            for fp in picked {
                let path_str = dialog_filepath_to_string(fp);
                if let Ok(item) = read_local_file_as_picked_payload(&path_str) {
                    out.push(item);
                }
            }
            Ok(out)
        })
        .await
        .map_err(|e| format!("Ошибка выбора файлов: {e}"))?
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, title, default_path);
        Ok(Vec::new())
    }
}

#[tauri::command]
async fn read_picked_attachment_files(
    paths: Vec<String>,
) -> Result<Vec<PickedAttachmentFilePayload>, String> {
    tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        for p in paths {
            if let Ok(item) = read_local_file_as_picked_payload(&p) {
                out.push(item);
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("Ошибка чтения перетаскиваемых файлов: {e}"))?
}

#[tauri::command]
async fn set_attachment_edit_permission(
    state: State<'_, SharedState>,
    path: String,
    allowed: bool,
) -> Result<bool, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к файлу не указан.".to_string());
    }
    if allowed {
        let canon = tokio::task::spawn_blocking(move || canonicalize_safe_external_file(&trimmed))
            .await
            .map_err(|e| format!("Ошибка проверки пути: {e}"))??;
        let mut guard = state.write().await;
        guard.authorized_attachment_paths.insert(canon);
        Ok(true)
    } else {
        let raw_path = std::path::PathBuf::from(&trimmed);
        let canon_opt = std::fs::canonicalize(&raw_path).ok();
        let mut guard = state.write().await;
        guard.authorized_attachment_paths.remove(&raw_path);
        if let Some(c) = canon_opt {
            guard.authorized_attachment_paths.remove(&c);
        }
        Ok(false)
    }
}

#[tauri::command]
async fn read_external_attachment_fresh(
    path: String,
) -> Result<PickedAttachmentFilePayload, String> {
    tokio::task::spawn_blocking(move || read_local_file_as_picked_payload(&path))
        .await
        .map_err(|e| format!("Ошибка чтения файла с диска: {e}"))?
}

#[tauri::command]
async fn write_authorized_external_file(
    state: State<'_, SharedState>,
    path: String,
    data_base64: String,
) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    let canon = tokio::task::spawn_blocking({
        let t = trimmed.clone();
        move || canonicalize_safe_external_file(&t)
    })
    .await
    .map_err(|e| format!("Ошибка проверки пути: {e}"))??;

    {
        let guard = state.read().await;
        if !guard.authorized_attachment_paths.contains(&canon) {
            return Err(
                "Прямая запись в этот файл не разрешена пользователем. Включите «Редактировать оригинал» на вложении."
                    .to_string(),
            );
        }
    }

    let canon_clone = canon.clone();
    tokio::task::spawn_blocking(move || {
        let bytes = decode_attachment_base64(&data_base64)?;
        // Re-check symlink right before writing to prevent TOCTOU swap
        let meta = std::fs::symlink_metadata(&canon_clone)
            .map_err(|e| format!("Исходный файл стал недоступен: {e}"))?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err("Целевой путь больше не является обычным файлом.".to_string());
        }
        std::fs::write(&canon_clone, &bytes).map_err(|e| {
            let raw_os = e.raw_os_error();
            let is_locked = e.kind() == std::io::ErrorKind::PermissionDenied
                || matches!(raw_os, Some(32) | Some(33) | Some(5));
            if is_locked {
                format!(
                    "FILE_LOCKED: Файл «{}» заблокирован другой программой (вероятно, открыт в Word/Excel). Закройте его и повторите или сохраните копию. ({e})",
                    clean_display_path(&canon_clone)
                )
            } else {
                format!(
                    "Не удалось перезаписать оригинал «{}»: {e}",
                    clean_display_path(&canon_clone)
                )
            }
        })?;
        Ok(clean_display_path(&canon_clone))
    })
    .await
    .map_err(|e| format!("Ошибка записи оригинала: {e}"))?
}

#[tauri::command]
async fn sync_authorized_reference_folders(
    state: State<'_, SharedState>,
    folders: Vec<String>,
) -> Result<usize, String> {
    let valid_dirs: Vec<std::path::PathBuf> = tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        for f in folders {
            let trimmed = f.trim();
            if trimmed.is_empty() {
                continue;
            }
            let p = std::path::PathBuf::from(trimmed);
            if let Ok(meta) = std::fs::symlink_metadata(&p) {
                if meta.file_type().is_symlink() || !meta.is_dir() {
                    continue;
                }
            } else {
                continue;
            }
            if let Ok(canon) = std::fs::canonicalize(&p) {
                if !is_forbidden_external_path(&canon) {
                    out.push(canon);
                }
            }
        }
        out
    })
    .await
    .map_err(|e| format!("Ошибка проверки справочных папок: {e}"))?;

    let mut guard = state.write().await;
    guard.authorized_reference_folders.clear();
    for d in valid_dirs {
        guard.authorized_reference_folders.insert(d);
    }
    Ok(guard.authorized_reference_folders.len())
}

#[tauri::command]
async fn list_reference_folder_files(
    state: State<'_, SharedState>,
    folder_path: String,
    subpath: Option<String>,
) -> Result<Vec<ProjectFileEntry>, String> {
    let canon_root = tokio::task::spawn_blocking({
        let fp = folder_path.clone();
        move || {
            let p = std::path::PathBuf::from(fp.trim());
            let canon = std::fs::canonicalize(&p)
                .map_err(|e| format!("Справочная папка недоступна: {e}"))?;
            if !canon.is_dir() || is_forbidden_external_path(&canon) {
                return Err("Некорректная справочная папка.".to_string());
            }
            Ok::<std::path::PathBuf, String>(canon)
        }
    })
    .await
    .map_err(|e| format!("Ошибка проверки папки: {e}"))??;

    {
        let guard = state.read().await;
        if !guard.authorized_reference_folders.contains(&canon_root) {
            return Err("Эта папка не входит в список разрешённых справочных папок проекта.".to_string());
        }
    }

    tokio::task::spawn_blocking(move || {
        let target_dir = if let Some(sub) = subpath
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != ".")
        {
            let clean_sub = sub.trim_start_matches(['/', '\\']);
            let joined = canon_root.join(clean_sub);
            let canon_sub = std::fs::canonicalize(&joined)
                .map_err(|e| format!("Подпапка «{clean_sub}» не найдена: {e}"))?;
            if !canon_sub.starts_with(&canon_root) || !canon_sub.is_dir() {
                return Err("Выход за пределы справочной папки запрещён.".to_string());
            }
            canon_sub
        } else {
            canon_root.clone()
        };

        let mut entries: Vec<ProjectFileEntry> = Vec::new();
        for entry in walkdir::WalkDir::new(&target_dir)
            .max_depth(3)
            .follow_links(false)
            .into_iter()
            .filter_map(Result::ok)
        {
            let p = entry.path();
            if p == target_dir {
                continue;
            }
            if entry.file_type().is_symlink() {
                continue;
            }
            let rel = match p.strip_prefix(&canon_root) {
                Ok(r) => r.to_string_lossy().replace('\\', "/"),
                Err(_) => continue,
            };
            if rel.split('/').any(|seg| seg == ".git" || seg == "node_modules") {
                continue;
            }
            let is_dir = entry.file_type().is_dir();
            let size_bytes = if is_dir {
                0
            } else {
                entry.metadata().map(|m| m.len()).unwrap_or(0)
            };
            entries.push(ProjectFileEntry {
                path: rel,
                name: entry.file_name().to_string_lossy().into_owned(),
                kind: if is_dir {
                    "dir".to_string()
                } else {
                    "file".to_string()
                },
                size_bytes,
            });
            if entries.len() >= 300 {
                break;
            }
        }
        entries.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(entries)
    })
    .await
    .map_err(|e| format!("Ошибка чтения справочной папки: {e}"))?
}

#[tauri::command]
async fn read_reference_folder_file(
    state: State<'_, SharedState>,
    folder_path: String,
    relative_path: String,
) -> Result<PickedAttachmentFilePayload, String> {
    let canon_root = tokio::task::spawn_blocking({
        let fp = folder_path.clone();
        move || {
            let canon = std::fs::canonicalize(fp.trim())
                .map_err(|e| format!("Справочная папка недоступна: {e}"))?;
            if !canon.is_dir() || is_forbidden_external_path(&canon) {
                return Err("Некорректная справочная папка.".to_string());
            }
            Ok::<std::path::PathBuf, String>(canon)
        }
    })
    .await
    .map_err(|e| format!("Ошибка проверки папки: {e}"))??;

    {
        let guard = state.read().await;
        if !guard.authorized_reference_folders.contains(&canon_root) {
            return Err("Эта папка не входит в список разрешённых справочных папок проекта.".to_string());
        }
    }

    tokio::task::spawn_blocking(move || {
        let clean_rel = relative_path.trim().trim_start_matches(['/', '\\']);
        if clean_rel.is_empty() {
            return Err("Не указан относительный путь к файлу.".to_string());
        }
        let candidate = canon_root.join(clean_rel);
        let meta = std::fs::symlink_metadata(&candidate)
            .map_err(|e| format!("Файл «{clean_rel}» не найден в справочной папке: {e}"))?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err("Символические ссылки и каталоги нельзя читать как файл.".to_string());
        }
        let canon_file = std::fs::canonicalize(&candidate)
            .map_err(|e| format!("Не удалось открыть «{clean_rel}»: {e}"))?;
        if !canon_file.starts_with(&canon_root) || is_forbidden_external_path(&canon_file) {
            return Err("Выход за пределы справочной папки запрещён.".to_string());
        }
        read_local_file_as_picked_payload(&canon_file.to_string_lossy())
    })
    .await
    .map_err(|e| format!("Ошибка чтения справочного файла: {e}"))?
}

#[tauri::command]
async fn convert_document_to_pdf(
    input_path: String,
    output_dir: Option<String>,
) -> Result<String, String> {
    #[cfg(not(target_os = "android"))]
    {
        tokio::task::spawn_blocking(move || {
            let canon = canonicalize_safe_external_file(&input_path)?;
            let out_dir_path = match output_dir.filter(|s| !s.trim().is_empty()) {
                Some(d) => std::path::PathBuf::from(d),
                None => canon
                    .parent()
                    .map(|p| p.to_path_buf())
                    .ok_or_else(|| "Не удалось определить папку для сохранения PDF.".to_string())?,
            };
            let _ = std::fs::create_dir_all(&out_dir_path);

            let mut candidates: Vec<String> = vec!["soffice".to_string(), "libreoffice".to_string()];
            #[cfg(target_os = "windows")]
            {
                candidates.push(r"C:\Program Files\LibreOffice\program\soffice.exe".to_string());
                candidates.push(r"C:\Program Files (x86)\LibreOffice\program\soffice.exe".to_string());
            }
            #[cfg(target_os = "macos")]
            {
                candidates.push("/Applications/LibreOffice.app/Contents/MacOS/soffice".to_string());
            }

            let mut last_err = String::new();
            let mut converted = false;
            for bin in candidates {
                let mut cmd = std::process::Command::new(&bin);
                #[cfg(target_os = "windows")]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                let res = cmd
                    .arg("--headless")
                    .arg("--convert-to")
                    .arg("pdf")
                    .arg("--outdir")
                    .arg(&out_dir_path)
                    .arg(&canon)
                    .output();
                match res {
                    Ok(out) if out.status.success() => {
                        converted = true;
                        break;
                    }
                    Ok(out) => {
                        last_err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    }
                    Err(e) => {
                        last_err = e.to_string();
                    }
                }
            }

            if !converted {
                return Err(format!(
                    "Для конвертации офисного документа в PDF требуется установленный LibreOffice (soffice). Детали: {last_err}"
                ));
            }

            let stem = canon
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "document".to_string());
            let pdf_path = out_dir_path.join(format!("{stem}.pdf"));
            if !pdf_path.exists() {
                return Err("LibreOffice завершился успешно, но итоговый PDF не найден на диске.".to_string());
            }
            Ok(clean_display_path(&pdf_path))
        })
        .await
        .map_err(|e| format!("Ошибка конвертации в PDF: {e}"))?
    }
    #[cfg(target_os = "android")]
    {
        let _ = (input_path, output_dir);
        Err("Конвертация офисных документов в PDF доступна только на десктопе.".to_string())
    }
}

#[tauri::command]
async fn materialize_attachment_file(
    state: State<'_, SharedState>,
    file_name: String,
    data_base64: String,
    preferred_path: Option<String>,
    scope_type: Option<String>,
    scope_id: Option<String>,
    save_to_history_folder: Option<bool>,
    custom_history_dir: Option<String>,
) -> Result<String, String> {
    let (primary_dir, mirror_dir) = {
        let guard = state.read().await;
        if let (Some(st), Some(sid)) = (
            scope_type.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            scope_id.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        ) {
            guard.resolve_attachment_files_dirs(
                st,
                sid,
                save_to_history_folder.unwrap_or(false),
                custom_history_dir.as_deref(),
            )
        } else {
            (guard.data_dir.join("media_cache").join("files"), None)
        }
    };
    tokio::task::spawn_blocking(move || {
        if let Some(pref) = preferred_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let pref_path = std::path::Path::new(pref);
            if pref_path.exists() && pref_path.is_file() {
                return Ok(pref_path.to_string_lossy().to_string());
            }
        }
        let bytes = decode_attachment_base64(&data_base64)?;
        std::fs::create_dir_all(&primary_dir)
            .map_err(|e| format!("Не удалось создать папку для файлов медиа mwai: {e}"))?;

        let safe_name = sanitize_attachment_filename(&file_name);
        let mut target = primary_dir.join(&safe_name);
        if target.exists() {
            if let Ok(existing) = std::fs::read(&target) {
                if existing == bytes {
                    return Ok(target.to_string_lossy().to_string());
                }
            }
            let stem = std::path::Path::new(&safe_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("file");
            let ext = std::path::Path::new(&safe_name)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            for idx in 1..=500u32 {
                let candidate_name = if ext.is_empty() {
                    format!("{stem}_{idx}")
                } else {
                    format!("{stem}_{idx}.{ext}")
                };
                let candidate = primary_dir.join(candidate_name);
                if !candidate.exists() {
                    target = candidate;
                    break;
                }
                if let Ok(existing) = std::fs::read(&candidate) {
                    if existing == bytes {
                        return Ok(candidate.to_string_lossy().to_string());
                    }
                }
            }
        }
        std::fs::write(&target, &bytes)
            .map_err(|e| format!("Не удалось сохранить файл «{}»: {e}", target.display()))?;
        if let Some(mirror) = mirror_dir {
            if mirror != primary_dir && std::fs::create_dir_all(&mirror).is_ok() {
                if let Some(fname) = target.file_name() {
                    let _ = std::fs::write(mirror.join(fname), &bytes);
                }
            }
        }
        Ok(target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Ошибка сохранения вложения на диск: {e}"))?
}

#[derive(Debug, Clone, Serialize)]
pub struct StorageRootInfo {
    pub label: String,
    pub path: String,
    pub writable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct FsBrowseEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FsBrowseResult {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<FsBrowseEntry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncBackupMeta {
    pub path: String,
    pub file_name: String,
    pub saved_at: String,
    pub device_name: String,
    pub platform: String,
    pub size_bytes: u64,
    pub summary: String,
}

fn sanitize_filename_token(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(32).collect()
    }
}

fn sync_backups_dir_for(sync_file_path: &std::path::Path) -> std::path::PathBuf {
    let parent = sync_file_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."));
    let stem = sync_file_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "mwai-settings".to_string());
    parent.join(format!("{stem}.backups"))
}

fn parse_sync_backup_meta(path: &std::path::Path) -> Option<SyncBackupMeta> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let raw = std::fs::read_to_string(path).unwrap_or_default();
    let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();

    let saved_at = parsed
        .get("exportedAt")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            meta.modified().ok().map(|m| {
                let dt: chrono::DateTime<chrono::Utc> = m.into();
                dt.to_rfc3339()
            })
        })
        .unwrap_or_default();

    let device_name = parsed
        .get("exportedByDevice")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Устройство".to_string());

    let platform = parsed
        .get("sourcePlatform")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "unknown".to_string());

    let summary = parsed
        .get("changeHistory")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|entry| entry.get("changes"))
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|x| x.as_str())
                .take(3)
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Снимок настроек".to_string());

    Some(SyncBackupMeta {
        path: path.to_string_lossy().into_owned(),
        file_name,
        saved_at,
        device_name,
        platform,
        size_bytes: meta.len(),
        summary,
    })
}

fn collect_sorted_sync_backups(backup_dir: &std::path::Path) -> Vec<SyncBackupMeta> {
    if !backup_dir.is_dir() {
        return Vec::new();
    }
    let mut items = Vec::new();
    if let Ok(rd) = std::fs::read_dir(backup_dir) {
        for entry in rd.flatten() {
            let path = entry.path();
            let is_json = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("json"))
                .unwrap_or(false);
            if !is_json {
                continue;
            }
            if let Some(item) = parse_sync_backup_meta(&path) {
                items.push(item);
            }
        }
    }
    items.sort_by(|a, b| {
        b.saved_at
            .cmp(&a.saved_at)
            .then_with(|| b.file_name.cmp(&a.file_name))
    });
    items
}

fn prune_sync_backups(backup_dir: &std::path::Path, max_total: usize) -> Vec<SyncBackupMeta> {
    let items = collect_sorted_sync_backups(backup_dir);
    if items.len() <= max_total {
        return items;
    }
    let mut kept_paths: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut seen_devices: std::collections::HashSet<String> = std::collections::HashSet::new();

    // Always keep at least 1 newest backup per unique device + platform.
    for item in &items {
        let device_key = format!(
            "{}::{}",
            item.device_name.to_lowercase(),
            item.platform.to_lowercase()
        );
        if seen_devices.insert(device_key) {
            kept_paths.insert(item.path.clone());
        }
    }

    // Fill remaining slots with the newest snapshots overall.
    for item in &items {
        if kept_paths.len() >= max_total {
            break;
        }
        kept_paths.insert(item.path.clone());
    }

    for item in &items {
        if !kept_paths.contains(&item.path) {
            let _ = std::fs::remove_file(&item.path);
        }
    }

    items
        .into_iter()
        .filter(|item| kept_paths.contains(&item.path))
        .collect()
}

#[tauri::command]
async fn get_platform_storage_roots(
    state: State<'_, SharedState>,
) -> Result<Vec<StorageRootInfo>, String> {
    let app_data_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        let mut roots: Vec<StorageRootInfo> = Vec::new();
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

        let mut push_root = |label: &str, path: std::path::PathBuf, require_exists: bool| {
            let path_str = path.to_string_lossy().into_owned();
            if path_str.is_empty() || !seen.insert(path_str.clone()) {
                return;
            }
            if require_exists && !path.exists() {
                return;
            }
            let writable = std::fs::metadata(&path)
                .map(|m| !m.permissions().readonly())
                .unwrap_or(false);
            roots.push(StorageRootInfo {
                label: label.to_string(),
                path: path_str,
                writable,
            });
        };

        let _ = std::fs::create_dir_all(&app_data_dir);
        push_root("Данные mwai (приложение)", app_data_dir, false);

        #[cfg(target_os = "android")]
        {
            push_root(
                "Документы",
                std::path::PathBuf::from("/storage/emulated/0/Documents"),
                false,
            );
            push_root(
                "Загрузки",
                std::path::PathBuf::from("/storage/emulated/0/Download"),
                false,
            );
            push_root(
                "Внутренняя память",
                std::path::PathBuf::from("/storage/emulated/0"),
                false,
            );
        }

        #[cfg(not(target_os = "android"))]
        {
            if let Some(docs) = dirs::document_dir() {
                push_root("Документы", docs, true);
            }
            if let Some(dl) = dirs::download_dir() {
                push_root("Загрузки", dl, true);
            }
            if let Some(home) = dirs::home_dir() {
                push_root("Домашняя папка", home, true);
            }
            #[cfg(target_os = "windows")]
            {
                for drive in ["C:\\", "D:\\", "E:\\"] {
                    let p = std::path::PathBuf::from(drive);
                    if p.exists() {
                        push_root(&format!("Диск {drive}"), p, true);
                    }
                }
            }
        }

        Ok(roots)
    })
    .await
    .map_err(|e| format!("Ошибка получения доступных папок: {e}"))?
}

#[tauri::command]
async fn list_filesystem_entries(
    state: State<'_, SharedState>,
    path: Option<String>,
    include_files: Option<bool>,
    extensions: Option<Vec<String>>,
) -> Result<FsBrowseResult, String> {
    let fallback_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        let target = path
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| fallback_dir.clone());

        let effective_dir = if target.is_dir() {
            target
        } else if let Some(parent) = target.parent().filter(|p| p.is_dir()) {
            parent.to_path_buf()
        } else {
            let _ = std::fs::create_dir_all(&fallback_dir);
            fallback_dir
        };

        let show_files = include_files.unwrap_or(false);
        let allowed_exts: Vec<String> = extensions
            .unwrap_or_default()
            .into_iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();

        let rd = std::fs::read_dir(&effective_dir).map_err(|e| {
            format!(
                "Нет доступа к папке «{}»: {e}. Выберите другую доступную папку (например, Данные mwai или Документы).",
                effective_dir.display()
            )
        })?;

        let mut entries: Vec<FsBrowseEntry> = Vec::new();
        for item in rd.flatten() {
            let entry_path = item.path();
            let meta = match item.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            let is_dir = meta.is_dir();
            if !is_dir && !show_files {
                continue;
            }
            if !is_dir && !allowed_exts.is_empty() {
                let ext = entry_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .unwrap_or_default();
                if !allowed_exts.iter().any(|allowed| allowed == &ext) {
                    continue;
                }
            }
            let name = item.file_name().to_string_lossy().into_owned();
            entries.push(FsBrowseEntry {
                name,
                path: entry_path.to_string_lossy().into_owned(),
                is_dir,
                size_bytes: if is_dir { None } else { Some(meta.len()) },
            });
        }

        entries.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        entries.truncate(300);

        let parent_path = effective_dir
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| p.to_string_lossy().into_owned());

        Ok(FsBrowseResult {
            current_path: effective_dir.to_string_lossy().into_owned(),
            parent_path,
            entries,
        })
    })
    .await
    .map_err(|e| format!("Ошибка обзора файловой системы: {e}"))?
}

#[tauri::command]
async fn create_directory_abs(path: String) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Укажите путь к новой папке.".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let p = std::path::PathBuf::from(&trimmed);
        std::fs::create_dir_all(&p)
            .map_err(|e| format!("Не удалось создать папку «{trimmed}»: {e}"))?;
        Ok(p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("Ошибка создания папки: {e}"))?
}

#[tauri::command]
async fn write_sync_settings_with_backup(
    path: String,
    content: String,
    device_name: Option<String>,
    platform: Option<String>,
) -> Result<Vec<SyncBackupMeta>, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к файлу синхронизации не указан".to_string());
    }
    tokio::task::spawn_blocking(move || {
        let p = std::path::PathBuf::from(&trimmed);
        if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Не удалось создать папку для файла синхронизации: {e}"))?;
            }
        }

        let backup_dir = sync_backups_dir_for(&p);
        let _ = std::fs::create_dir_all(&backup_dir);

        let fallback_device = device_name
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("device");
        let fallback_platform = platform
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("unknown");

        // Archive previous file version before overwriting if content changed.
        if p.is_file() {
            if let Ok(prev_raw) = std::fs::read_to_string(&p) {
                if prev_raw != content && !prev_raw.trim().is_empty() {
                    let prev_json: serde_json::Value =
                        serde_json::from_str(&prev_raw).unwrap_or_default();
                    let prev_dev = prev_json
                        .get("exportedByDevice")
                        .and_then(|v| v.as_str())
                        .unwrap_or(fallback_device);
                    let prev_plat = prev_json
                        .get("sourcePlatform")
                        .and_then(|v| v.as_str())
                        .unwrap_or(fallback_platform);
                    let ts = chrono::Utc::now().format("%Y%m%d-%H%M%S_%3f");
                    let backup_name = format!(
                        "{ts}_{}_{}.json",
                        sanitize_filename_token(prev_dev, "device"),
                        sanitize_filename_token(prev_plat, "os")
                    );
                    let _ = std::fs::write(backup_dir.join(backup_name), prev_raw.as_bytes());
                }
            }
        } else {
            // First write: also seed an initial backup snapshot so the backups folder is ready.
            let ts = chrono::Utc::now().format("%Y%m%d-%H%M%S_%3f");
            let backup_name = format!(
                "{ts}_{}_{}.json",
                sanitize_filename_token(fallback_device, "device"),
                sanitize_filename_token(fallback_platform, "os")
            );
            let _ = std::fs::write(backup_dir.join(backup_name), content.as_bytes());
        }

        std::fs::write(&p, content.as_bytes())
            .map_err(|e| format!("Не удалось записать файл синхронизации «{trimmed}»: {e}"))?;

        Ok(prune_sync_backups(&backup_dir, 12))
    })
    .await
    .map_err(|e| format!("Ошибка сохранения файла синхронизации: {e}"))?
}

#[tauri::command]
async fn list_sync_settings_backups(path: String) -> Result<Vec<SyncBackupMeta>, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    tokio::task::spawn_blocking(move || {
        let p = std::path::PathBuf::from(&trimmed);
        let backup_dir = sync_backups_dir_for(&p);
        Ok(collect_sorted_sync_backups(&backup_dir))
    })
    .await
    .map_err(|e| format!("Ошибка чтения резервных копий: {e}"))?
}

#[tauri::command]
async fn restore_sync_settings_backup(backup_path: String) -> Result<String, String> {
    let trimmed = backup_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь к резервной копии не указан".to_string());
    }
    tokio::task::spawn_blocking(move || {
        std::fs::read_to_string(&trimmed)
            .map_err(|e| format!("Не удалось прочитать резервную копию «{trimmed}»: {e}"))
    })
    .await
    .map_err(|e| format!("Ошибка чтения резервной копии: {e}"))?
}

#[cfg(not(target_os = "android"))]
fn hidden_git_cmd(repo: &str, git_dir: &str) -> std::process::Command {
    let mut cmd = std::process::Command::new("git");
    cmd.stdin(std::process::Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if !git_dir.is_empty() {
        cmd.arg(format!("--git-dir={git_dir}"));
        if !repo.is_empty() {
            cmd.arg(format!("--work-tree={repo}"));
        }
    } else if !repo.is_empty() {
        cmd.arg("-C").arg(repo);
    }
    cmd
}

fn parse_git_remote_host_slug(raw: &str) -> (Option<String>, String) {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
    {
        let scheme = if trimmed.starts_with("https://") {
            "https://"
        } else {
            "http://"
        };
        if let Some((host, path)) = rest.split_once('/') {
            let slug = path
                .trim_end_matches('/')
                .trim_end_matches(".git")
                .to_string();
            return (Some(format!("{scheme}{host}")), slug);
        }
    }
    if let Some(at_pos) = trimmed.find('@') {
        let after_at = &trimmed[at_pos + 1..];
        if let Some((host, path)) = after_at.split_once(':') {
            let slug = path
                .trim_start_matches('/')
                .trim_end_matches('/')
                .trim_end_matches(".git")
                .to_string();
            return (Some(format!("https://{host}")), slug);
        }
    }
    (None, String::new())
}

#[tauri::command]
async fn apply_git_identity(
    root_path: Option<String>,
    git_dir_override: Option<String>,
    author_name: String,
    author_email: String,
    git_service: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<String, String> {
    #[cfg(not(target_os = "android"))]
    {
        let name = author_name.trim().to_string();
        let email = author_email.trim().to_string();
        let service = git_service
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        let service_url = git_service_url
            .unwrap_or_default()
            .trim()
            .trim_end_matches('/')
            .to_string();
        let token = git_service_token.unwrap_or_default().trim().to_string();

        if name.is_empty() && email.is_empty() && token.is_empty() {
            return Err("Укажите имя, email автора Git или токен доступа сервиса.".to_string());
        }

        let repo = root_path.unwrap_or_default().trim().to_string();
        let git_dir = git_dir_override.unwrap_or_default().trim().to_string();
        let repo_c = repo.clone();
        let git_dir_c = git_dir.clone();
        let name_c = name.clone();
        let email_c = email.clone();

        let (applied_global, applied_local, has_local_git, remote_url) =
            tokio::task::spawn_blocking(
                move || -> Result<(Vec<String>, Vec<String>, bool, String), String> {
                    let mut global_items: Vec<String> = Vec::new();
                    let mut local_items: Vec<String> = Vec::new();

                    // 1. Always apply & verify globally (`git config --global`) so it works on any
                    // device even when the active project folder has no local `.git` yet.
                    for (key, value) in [
                        ("user.name", name_c.as_str()),
                        ("user.email", email_c.as_str()),
                    ] {
                        if value.is_empty() {
                            continue;
                        }
                        let mut cmd = hidden_git_cmd("", "");
                        cmd.args(["config", "--global", key, value]);
                        let out = cmd
                            .output()
                            .map_err(|e| format!("Не удалось запустить git: {e}"))?;
                        if !out.status.success() {
                            let stderr = String::from_utf8_lossy(&out.stderr);
                            return Err(format!(
                                "git config --global {key} завершился с ошибкой: {}",
                                stderr.trim()
                            ));
                        }

                        let mut verify_cmd = hidden_git_cmd("", "");
                        verify_cmd.args(["config", "--global", "--get", key]);
                        let v_out = verify_cmd
                            .output()
                            .map_err(|e| format!("Не удалось проверить глобальный {key}: {e}"))?;
                        let actual = String::from_utf8_lossy(&v_out.stdout).trim().to_string();
                        if !v_out.status.success() || actual != value {
                            return Err(format!(
                                "Проверка глобального {key} не прошла: ожидалось «{value}», прочитано «{actual}»."
                            ));
                        }
                        global_items.push(format!("{key}={actual}"));
                    }

                    // 2. Check whether the active project path is actually an existing local Git repo.
                    let effective_git_dir = if !git_dir_c.is_empty()
                        && std::path::Path::new(&git_dir_c).exists()
                    {
                        git_dir_c.clone()
                    } else {
                        String::new()
                    };
                    let effective_repo =
                        if !repo_c.is_empty() && std::path::Path::new(&repo_c).exists() {
                            repo_c.clone()
                        } else {
                            String::new()
                        };

                    let local_repo_ready = if !effective_git_dir.is_empty() {
                        hidden_git_cmd(&effective_repo, &effective_git_dir)
                            .args(["rev-parse", "--git-dir"])
                            .output()
                            .map(|o| o.status.success())
                            .unwrap_or(false)
                    } else if !effective_repo.is_empty() {
                        hidden_git_cmd(&effective_repo, "")
                            .args(["rev-parse", "--is-inside-work-tree"])
                            .output()
                            .map(|o| {
                                o.status.success()
                                    && String::from_utf8_lossy(&o.stdout).trim() == "true"
                            })
                            .unwrap_or(false)
                    } else {
                        false
                    };

                    let mut origin_url = String::new();
                    if local_repo_ready {
                        for (key, value) in [
                            ("user.name", name_c.as_str()),
                            ("user.email", email_c.as_str()),
                        ] {
                            if value.is_empty() {
                                continue;
                            }
                            let mut cmd = hidden_git_cmd(&effective_repo, &effective_git_dir);
                            cmd.args(["config", "--local", key, value]);
                            if let Ok(out) = cmd.output() {
                                if out.status.success() {
                                    local_items.push(format!("{key}={value}"));
                                }
                            }
                        }

                        let mut remote_cmd = hidden_git_cmd(&effective_repo, &effective_git_dir);
                        remote_cmd.args(["remote", "get-url", "origin"]);
                        if let Ok(o) = remote_cmd.output() {
                            if o.status.success() {
                                origin_url = String::from_utf8_lossy(&o.stdout).trim().to_string();
                            }
                        }
                    }

                    Ok((global_items, local_items, local_repo_ready, origin_url))
                },
            )
            .await
            .map_err(|e| format!("Ошибка настройки Git: {e}"))??;

        let mut summary_parts: Vec<String> = Vec::new();
        if !applied_global.is_empty() {
            if has_local_git && !applied_local.is_empty() {
                summary_parts.push(format!(
                    "Применено глобально и для репозитория: {}",
                    applied_global.join(", ")
                ));
            } else if !repo.is_empty() || !git_dir.is_empty() {
                summary_parts.push(format!(
                    "Применено глобально: {} (в текущей папке локальный .git не найден — пропущено)",
                    applied_global.join(", ")
                ));
            } else {
                summary_parts.push(format!(
                    "Применено и проверено глобально: {}",
                    applied_global.join(", ")
                ));
            }
        }

        // Verify hosting API credentials (if token provided) and/or remote repository connectivity.
        let (origin_base, origin_slug) = parse_git_remote_host_slug(&remote_url);
        let effective_service = if !service.is_empty() && service != "custom" {
            service
        } else {
            let low = remote_url.to_ascii_lowercase();
            if low.contains("gitlab") {
                "gitlab".to_string()
            } else if low.contains("gitea") || low.contains("forgejo") || low.contains("codeberg.org") {
                "gitea".to_string()
            } else if low.contains("bitbucket.org") {
                "bitbucket".to_string()
            } else {
                "github".to_string()
            }
        };

        let base_url = if !service_url.is_empty() {
            service_url
        } else if let Some(ob) = origin_base {
            ob
        } else {
            match effective_service.as_str() {
                "gitlab" => "https://gitlab.com".to_string(),
                "gitea" => "https://codeberg.org".to_string(),
                "bitbucket" => "https://api.bitbucket.org".to_string(),
                _ => "https://api.github.com".to_string(),
            }
        };

        if !token.is_empty() {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(12))
                .user_agent(concat!("mwai-desktop/", env!("CARGO_PKG_VERSION")))
                .build()
                .map_err(|e| format!("Ошибка HTTP-клиента проверки Git-сервиса: {e}"))?;

            let (api_url, req) = match effective_service.as_str() {
                "gitlab" => {
                    let url = format!("{base_url}/api/v4/user");
                    (url.clone(), client.get(url).header("PRIVATE-TOKEN", &token))
                }
                "gitea" | "forgejo" => {
                    let url = format!("{base_url}/api/v1/user");
                    (
                        url.clone(),
                        client
                            .get(url)
                            .header("Authorization", format!("token {token}")),
                    )
                }
                "bitbucket" => {
                    let api_base = if base_url.contains("api.bitbucket.org") {
                        base_url.clone()
                    } else {
                        "https://api.bitbucket.org".to_string()
                    };
                    let url = format!("{api_base}/2.0/user");
                    (url.clone(), client.get(url).bearer_auth(&token))
                }
                _ => {
                    let api_base = if base_url == "https://github.com"
                        || base_url == "http://github.com"
                        || base_url.is_empty()
                    {
                        "https://api.github.com".to_string()
                    } else if base_url.contains("api.github.com") {
                        base_url.clone()
                    } else {
                        format!("{base_url}/api/v3")
                    };
                    let url = format!("{api_base}/user");
                    (
                        url.clone(),
                        client
                            .get(url)
                            .header("Accept", "application/vnd.github+json")
                            .bearer_auth(&token),
                    )
                }
            };

            let resp = req.send().await.map_err(|e| {
                format!("Git config применён, но не удалось подключиться к {effective_service} ({api_url}): {e}")
            })?;
            if !resp.status().is_success() {
                let code = resp.status();
                return Err(format!(
                    "Git config применён, но проверка токена {effective_service} завершилась ошибкой HTTP {code}. Проверьте токен, права доступа (scopes) и URL сервиса."
                ));
            }
            let user_json: serde_json::Value = resp.json().await.unwrap_or_default();
            let login = user_json
                .get("login")
                .or_else(|| user_json.get("username"))
                .or_else(|| user_json.get("display_name"))
                .and_then(|v| v.as_str())
                .unwrap_or("аккаунт подтверждён");
            summary_parts.push(format!("Подключение к {effective_service} подтверждено: {login}"));
        }

        if !remote_url.is_empty() {
            let repo_c = repo.clone();
            let git_dir_c = git_dir.clone();
            let ls_res = tokio::task::spawn_blocking(move || {
                let mut cmd = hidden_git_cmd(&repo_c, &git_dir_c);
                cmd.args(["ls-remote", "--exit-code", "origin", "HEAD"]);
                cmd.output()
            })
            .await
            .map_err(|e| format!("Ошибка проверки remote origin: {e}"))?;

            match ls_res {
                Ok(out) if out.status.success() => {
                    let label = if !origin_slug.is_empty() {
                        origin_slug
                    } else {
                        remote_url.clone()
                    };
                    summary_parts.push(format!("origin доступен ({label})"));
                }
                Ok(out) => {
                    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    let detail = if stderr.is_empty() {
                        format!("код {}", out.status.code().unwrap_or(-1))
                    } else {
                        stderr
                    };
                    return Err(format!(
                        "Git config применён, но проверка удалённого репозитория origin ({remote_url}) не прошла: {detail}"
                    ));
                }
                Err(e) => {
                    return Err(format!(
                        "Git config применён, но не удалось проверить origin ({remote_url}): {e}"
                    ));
                }
            }
        }

        Ok(if summary_parts.is_empty() {
            "Параметры Git применены и проверены.".to_string()
        } else {
            summary_parts.join(" · ")
        })
    }
    #[cfg(target_os = "android")]
    {
        let _ = (root_path, git_dir_override);
        let name = author_name.trim().to_string();
        let email = author_email.trim().to_string();
        let service = git_service
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        let service_url = git_service_url
            .unwrap_or_default()
            .trim()
            .trim_end_matches('/')
            .to_string();
        let token = git_service_token.unwrap_or_default().trim().to_string();

        if token.is_empty() {
            if name.is_empty() && email.is_empty() {
                return Err(
                    "Укажите имя/email автора или токен доступа Git-сервиса (GitHub/GitLab/Gitea)."
                        .to_string(),
                );
            }
            return Ok(
                "Данные автора сохранены в настройках mwai. Для проверки доступа на Android укажите токен GitHub/GitLab/Gitea."
                    .to_string(),
            );
        }

        let effective_service = if !service.is_empty() && service != "custom" {
            service
        } else {
            let low = service_url.to_ascii_lowercase();
            if low.contains("gitlab") {
                "gitlab".to_string()
            } else if low.contains("gitea") || low.contains("forgejo") || low.contains("codeberg.org") {
                "gitea".to_string()
            } else if low.contains("bitbucket.org") {
                "bitbucket".to_string()
            } else {
                "github".to_string()
            }
        };

        let (parsed_base, _) = parse_git_remote_host_slug(&service_url);
        let base_url = if !service_url.is_empty() {
            service_url
        } else if let Some(pb) = parsed_base {
            pb
        } else {
            match effective_service.as_str() {
                "gitlab" => "https://gitlab.com".to_string(),
                "gitea" => "https://codeberg.org".to_string(),
                "bitbucket" => "https://api.bitbucket.org".to_string(),
                _ => "https://api.github.com".to_string(),
            }
        };

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .user_agent(concat!("mwai-android/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("Ошибка HTTP-клиента проверки Git-сервиса: {e}"))?;

        let (api_url, req) = match effective_service.as_str() {
            "gitlab" => {
                let url = format!("{base_url}/api/v4/user");
                (url.clone(), client.get(url).header("PRIVATE-TOKEN", &token))
            }
            "gitea" | "forgejo" => {
                let url = format!("{base_url}/api/v1/user");
                (
                    url.clone(),
                    client
                        .get(url)
                        .header("Authorization", format!("token {token}")),
                )
            }
            "bitbucket" => {
                let api_base = if base_url.contains("api.bitbucket.org") {
                    base_url.clone()
                } else {
                    "https://api.bitbucket.org".to_string()
                };
                let url = format!("{api_base}/2.0/user");
                (url.clone(), client.get(url).bearer_auth(&token))
            }
            _ => {
                let api_base = if base_url == "https://github.com"
                    || base_url == "http://github.com"
                    || base_url.is_empty()
                {
                    "https://api.github.com".to_string()
                } else if base_url.contains("api.github.com") {
                    base_url.clone()
                } else {
                    format!("{base_url}/api/v3")
                };
                let url = format!("{api_base}/user");
                (
                    url.clone(),
                    client
                        .get(url)
                        .header("Accept", "application/vnd.github+json")
                        .bearer_auth(&token),
                )
            }
        };

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Не удалось подключиться к {effective_service} ({api_url}): {e}"))?;
        if !resp.status().is_success() {
            let code = resp.status();
            return Err(format!(
                "Проверка токена {effective_service} завершилась ошибкой HTTP {code}. Проверьте токен и права доступа."
            ));
        }
        let user_json: serde_json::Value = resp.json().await.unwrap_or_default();
        let login = user_json
            .get("login")
            .or_else(|| user_json.get("username"))
            .or_else(|| user_json.get("display_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("аккаунт подтверждён");
        Ok(format!(
            "Подключение к {effective_service} подтверждено: {login} (Android HTTPS API)"
        ))
    }
}

#[derive(Debug, Clone, Serialize)]
struct VerifyGitConnectionResult {
    ok: bool,
    service: String,
    url: String,
    owner: Option<String>,
    summary: String,
}

#[tauri::command]
async fn verify_git_connection(
    git_service: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<VerifyGitConnectionResult, String> {
    let service_raw = git_service
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let service_url = git_service_url
        .unwrap_or_default()
        .trim()
        .trim_end_matches('/')
        .to_string();
    let token = git_service_token.unwrap_or_default().trim().to_string();

    let effective_service = if !service_raw.is_empty() && service_raw != "custom" {
        service_raw
    } else {
        let low = service_url.to_ascii_lowercase();
        if low.contains("gitlab") {
            "gitlab".to_string()
        } else if low.contains("gitea") || low.contains("forgejo") || low.contains("codeberg.org") {
            "gitea".to_string()
        } else if low.contains("bitbucket.org") {
            "bitbucket".to_string()
        } else {
            "github".to_string()
        }
    };

    let base_url = if !service_url.is_empty() {
        service_url
    } else {
        match effective_service.as_str() {
            "gitlab" => "https://gitlab.com".to_string(),
            "gitea" => "https://codeberg.org".to_string(),
            "bitbucket" => "https://bitbucket.org".to_string(),
            _ => "https://github.com".to_string(),
        }
    };

    if token.is_empty() {
        return Err("Укажите токен доступа для проверки подключения к Git-сервису.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent(concat!("mwai/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Ошибка HTTP-клиента проверки Git-сервиса: {e}"))?;

    let (api_url, req) = match effective_service.as_str() {
        "gitlab" => {
            let url = format!("{base_url}/api/v4/user");
            (url.clone(), client.get(url).header("PRIVATE-TOKEN", &token))
        }
        "gitea" | "forgejo" => {
            let url = format!("{base_url}/api/v1/user");
            (
                url.clone(),
                client
                    .get(url)
                    .header("Authorization", format!("token {token}")),
            )
        }
        "bitbucket" => {
            let api_base = if base_url.contains("api.bitbucket.org") {
                base_url.clone()
            } else {
                "https://api.bitbucket.org".to_string()
            };
            let url = format!("{api_base}/2.0/user");
            (url.clone(), client.get(url).bearer_auth(&token))
        }
        _ => {
            let api_base = if base_url == "https://github.com"
                || base_url == "http://github.com"
                || base_url.is_empty()
            {
                "https://api.github.com".to_string()
            } else if base_url.contains("api.github.com") {
                base_url.clone()
            } else {
                format!("{base_url}/api/v3")
            };
            let url = format!("{api_base}/user");
            (
                url.clone(),
                client
                    .get(url)
                    .header("Accept", "application/vnd.github+json")
                    .bearer_auth(&token),
            )
        }
    };

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к {effective_service} ({api_url}): {e}"))?;
    if !resp.status().is_success() {
        let code = resp.status();
        return Err(format!(
            "Проверка токена {effective_service} завершилась ошибкой HTTP {code}. Проверьте токен, права доступа (scopes) и URL сервиса."
        ));
    }

    let user_json: serde_json::Value = resp.json().await.unwrap_or_default();
    let owner = user_json
        .get("login")
        .or_else(|| user_json.get("username"))
        .or_else(|| user_json.get("nickname"))
        .or_else(|| user_json.get("display_name"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let summary = match &owner {
        Some(login) => format!("Подключение к {effective_service} подтверждено: {login}"),
        None => format!("Подключение к {effective_service} подтверждено"),
    };

    Ok(VerifyGitConnectionResult {
        ok: true,
        service: effective_service,
        url: base_url,
        owner,
        summary,
    })
}

#[tauri::command]
async fn list_user_git_repos(
    git_service: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
    query: Option<String>,
    limit: Option<u64>,
) -> Result<Vec<agent::RemoteGitRepoSummary>, String> {
    agent::list_user_git_repos_api(
        git_service.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
        query.as_deref(),
        limit,
    )
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn fetch_project_latest_release(
    root_path: Option<String>,
    git_dir_override: Option<String>,
    remote_repo: Option<String>,
    git_service: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<Option<agent::ProjectLatestReleaseInfo>, String> {
    agent::fetch_project_latest_release_api(
        root_path.as_deref(),
        git_dir_override.as_deref(),
        remote_repo.as_deref(),
        git_service.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await
}

#[tauri::command]
async fn github_find_repo_for_project(
    repo_name: String,
    owner: Option<String>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<Option<agent::GitHubRepoSummary>, String> {
    agent::github_find_repo_exact(
        &repo_name,
        owner.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn github_create_repo_for_project(
    repo_name: String,
    owner: Option<String>,
    description: Option<String>,
    private: bool,
    auto_init: bool,
    root_path: Option<String>,
    git_dir_override: Option<String>,
    link_local_origin: Option<bool>,
    git_service_url: Option<String>,
    git_service_token: Option<String>,
) -> Result<agent::GitHubRepoSummary, String> {
    if let Ok(Some(existing)) = agent::github_find_repo_exact(
        &repo_name,
        owner.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await
    {
        return Ok(existing);
    }

    let created = agent::github_create_repo_api(
        &repo_name,
        owner.as_deref(),
        description.as_deref(),
        private,
        auto_init,
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await?;

    #[cfg(not(target_os = "android"))]
    {
        let should_link = link_local_origin.unwrap_or(true);
        let local_root = root_path.unwrap_or_default().trim().to_string();
        if should_link && !local_root.is_empty() && !created.clone_url.is_empty() {
            let clone_url = created.clone_url.clone();
            let git_dir = git_dir_override.clone();
            let _ = tokio::task::spawn_blocking(move || {
                if !std::path::Path::new(&local_root).is_dir() {
                    return;
                }
                let mut has_git = project::run_git_args(
                    &local_root,
                    git_dir.as_deref(),
                    &["rev-parse", "--is-inside-work-tree"],
                )
                .is_ok();
                if !has_git {
                    has_git = project::run_git_args(&local_root, None, &["init", "-b", "main"])
                        .or_else(|_| project::run_git_args(&local_root, None, &["init"]))
                        .is_ok();
                }
                if has_git
                    && project::run_git_args(
                        &local_root,
                        git_dir.as_deref(),
                        &["remote", "get-url", "origin"],
                    )
                    .is_err()
                {
                    let _ = project::run_git_args(
                        &local_root,
                        git_dir.as_deref(),
                        &["remote", "add", "origin", &clone_url],
                    );
                }
            })
            .await;
        }
    }
    #[cfg(target_os = "android")]
    {
        let _ = (root_path, git_dir_override, link_local_origin);
    }

    Ok(created)
}

#[tauri::command]
async fn save_project_knowledge_doc(
    state: State<'_, SharedState>,
    base_folder: Option<String>,
    project_slug: String,
    relative_file: String,
    content: String,
) -> Result<String, String> {
    let app_data_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        knowledge::save_project_knowledge_doc(
            &app_data_dir,
            base_folder.as_deref(),
            &project_slug,
            &relative_file,
            &content,
        )
    })
    .await
    .map_err(|e| format!("Ошибка записи документа знаний: {e}"))?
}

#[tauri::command]
async fn read_project_knowledge_doc(
    state: State<'_, SharedState>,
    base_folder: Option<String>,
    project_slug: String,
    relative_file: String,
) -> Result<Option<String>, String> {
    let app_data_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        knowledge::read_project_knowledge_doc(
            &app_data_dir,
            base_folder.as_deref(),
            &project_slug,
            &relative_file,
        )
    })
    .await
    .map_err(|e| format!("Ошибка чтения документа знаний: {e}"))?
}

#[tauri::command]
async fn list_project_knowledge_files(
    state: State<'_, SharedState>,
    base_folder: Option<String>,
    project_slug: String,
) -> Result<Vec<knowledge::KnowledgeFileInfo>, String> {
    let app_data_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        knowledge::list_project_knowledge_files(&app_data_dir, base_folder.as_deref(), &project_slug)
    })
    .await
    .map_err(|e| format!("Ошибка чтения списка файлов знаний: {e}"))?
}

#[tauri::command]
async fn save_project_plan_files(
    state: State<'_, SharedState>,
    base_folder: Option<String>,
    project_slug: String,
    plan_json: String,
    plan_markdown: String,
) -> Result<String, String> {
    let app_data_dir = state.read().await.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        knowledge::save_project_plan_files(
            &app_data_dir,
            base_folder.as_deref(),
            &project_slug,
            &plan_json,
            &plan_markdown,
        )
    })
    .await
    .map_err(|e| format!("Ошибка сохранения плана в папку знаний: {e}"))?
}

#[tauri::command]
async fn telegram_get_me(bot_token: String) -> Result<telegram::TelegramBotInfo, String> {
    telegram::get_me(&bot_token).await
}

#[tauri::command]
async fn telegram_update_profile(
    bot_token: String,
    name: Option<String>,
    short_description: Option<String>,
    description: Option<String>,
) -> Result<String, String> {
    telegram::update_profile(
        &bot_token,
        name.as_deref(),
        short_description.as_deref(),
        description.as_deref(),
    )
    .await
}

#[tauri::command]
async fn telegram_set_my_commands(
    bot_token: String,
    commands: Vec<telegram::TelegramBotCommandDef>,
) -> Result<String, String> {
    telegram::set_my_commands(&bot_token, commands).await
}

#[tauri::command]
async fn telegram_send_message(
    bot_token: String,
    chat_id: String,
    text: String,
    reply_markup: Option<serde_json::Value>,
    parse_mode: Option<String>,
) -> Result<i64, String> {
    telegram::send_message(&bot_token, &chat_id, &text, reply_markup, parse_mode.as_deref()).await
}

#[tauri::command]
async fn telegram_edit_message_text(
    bot_token: String,
    chat_id: String,
    message_id: i64,
    text: String,
    reply_markup: Option<serde_json::Value>,
) -> Result<(), String> {
    telegram::edit_message_text(&bot_token, &chat_id, message_id, &text, reply_markup).await
}

#[tauri::command]
async fn telegram_answer_callback_query(
    bot_token: String,
    callback_query_id: String,
    text: Option<String>,
) -> Result<(), String> {
    telegram::answer_callback_query(&bot_token, &callback_query_id, text.as_deref()).await
}

#[tauri::command]
async fn telegram_send_document(
    bot_token: String,
    chat_id: String,
    filename: String,
    content: String,
    caption: Option<String>,
) -> Result<i64, String> {
    telegram::send_document(&bot_token, &chat_id, &filename, &content, caption.as_deref()).await
}

#[tauri::command]
async fn telegram_send_documents_group(
    bot_token: String,
    chat_id: String,
    documents: Vec<telegram::TelegramDocumentUpload>,
) -> Result<Vec<i64>, String> {
    telegram::send_documents_group(&bot_token, &chat_id, &documents).await
}

#[tauri::command]
async fn telegram_poll_updates(
    bot_token: String,
    offset: Option<i64>,
    timeout_secs: Option<u64>,
) -> Result<telegram::TelegramPollResult, String> {
    telegram::poll_updates(&bot_token, offset, timeout_secs).await
}

#[tauri::command]
async fn telegram_download_file(
    bot_token: String,
    file_id: String,
) -> Result<telegram::TelegramDownloadedFile, String> {
    telegram::download_file_base64(&bot_token, &file_id).await
}

#[tauri::command]
async fn save_media_cache_item(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    cache_key: String,
    data_base64: String,
    save_to_history_folder: bool,
    custom_history_dir: Option<String>,
) -> Result<(), String> {
    let guard = state.read().await;
    guard.save_media_cache_item(
        &scope_type,
        &scope_id,
        &cache_key,
        &data_base64,
        save_to_history_folder,
        custom_history_dir.as_deref(),
    )
}

#[tauri::command]
async fn load_media_cache_item(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    cache_key: String,
    custom_history_dir: Option<String>,
) -> Result<Option<String>, String> {
    let guard = state.read().await;
    guard.load_media_cache_item(
        &scope_type,
        &scope_id,
        &cache_key,
        custom_history_dir.as_deref(),
    )
}

#[tauri::command]
async fn prune_scope_media_cache(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    keep_keys: Vec<String>,
    custom_history_dir: Option<String>,
) -> Result<(), String> {
    let guard = state.read().await;
    guard.prune_scope_media_cache(
        &scope_type,
        &scope_id,
        &keep_keys,
        custom_history_dir.as_deref(),
    )
}

#[tauri::command]
async fn delete_scope_media_cache(
    state: State<'_, SharedState>,
    scope_type: String,
    scope_id: String,
    custom_history_dir: Option<String>,
) -> Result<(), String> {
    let guard = state.read().await;
    guard.delete_scope_media_cache(&scope_type, &scope_id, custom_history_dir.as_deref())
}

#[tauri::command]
async fn copy_scope_media_cache(
    state: State<'_, SharedState>,
    from_scope_type: String,
    from_scope_id: String,
    to_scope_type: String,
    to_scope_id: String,
    cache_keys: Vec<String>,
    save_to_history_folder: bool,
    from_custom_history_dir: Option<String>,
    to_custom_history_dir: Option<String>,
) -> Result<usize, String> {
    let guard = state.read().await;
    guard.copy_scope_media_cache(
        &from_scope_type,
        &from_scope_id,
        &to_scope_type,
        &to_scope_id,
        &cache_keys,
        save_to_history_folder,
        from_custom_history_dir.as_deref(),
        to_custom_history_dir.as_deref(),
    )
}

#[tauri::command]
async fn http_webhook_request(
    url: String,
    method: Option<String>,
    body: Option<String>,
    auth_header_name: Option<String>,
    auth_header_value: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<telegram::HttpWebhookResponse, String> {
    telegram::http_webhook_request(
        &url,
        method.as_deref(),
        body.as_deref(),
        auth_header_name.as_deref(),
        auth_header_value.as_deref(),
        timeout_secs,
    )
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::init_tracing();
    let updater_state: SharedUpdater = Arc::new(UpdateProgressTracker::default());
    let stream_state: SharedStreams = Arc::new(StreamRegistry::new());
    let pty_state: SharedPty = Arc::new(PtyRegistry::new());
    let remote_state: SharedRemoteHost = Arc::new(RemoteHostManager::new());
    let preview_state: SharedPreview = Arc::new(PreviewServerManager::new());
    let sandbox_state: SharedSandbox = Arc::new(SandboxRegistry::new());
    let sandbox_state_for_exit = sandbox_state.clone();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(updater_state)
        .manage(stream_state)
        .manage(pty_state)
        .manage(remote_state)
        .manage(preview_state)
        .manage(sandbox_state)
        .setup(|app| {
            use tauri::Manager;

            #[cfg(target_os = "android")]
            let data_dir = app
                .path()
                .app_local_data_dir()
                .or_else(|_| app.path().app_data_dir())
                .unwrap_or_else(|_| std::path::PathBuf::from(".").join("mwai"));
            #[cfg(not(target_os = "android"))]
            let data_dir = dirs::data_local_dir()
                .unwrap_or_else(|| std::path::PathBuf::from("."))
                .join("mwai");

            let initial_state = AppState::load_with_base_dir(data_dir);
            let initial_tray = initial_state.minimize_to_tray;
            let app_state: SharedState = Arc::new(RwLock::new(initial_state));
            let tray_state: SharedMinimizeToTray = Arc::new(AtomicBool::new(initial_tray));
            app.manage(app_state);
            app.manage(tray_state);

            #[cfg(not(target_os = "android"))]
            {
                use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

                let show_item =
                    MenuItem::with_id(app, "show", "Открыть mwai", true, None::<&str>)?;
                let sep = PredefinedMenuItem::separator(app)?;
                let quit_item =
                    MenuItem::with_id(app, "quit", "Выход (Ctrl+Q)", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show_item, &sep, &quit_item])?;

                let mut tray_builder = TrayIconBuilder::with_id("mwai-tray")
                    .tooltip("mwai")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app_handle, event| match event.id().as_ref() {
                        "show" => {
                            if let Some(window) = app_handle.get_webview_window("main") {
                                let _ = window.unminimize();
                                let _ = window.show();
                                let _ = window.set_focus();
                                let _ = window.request_user_attention(None);
                            }
                        }
                        "quit" => {
                            app_handle.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app_handle = tray.app_handle();
                            if let Some(window) = app_handle.get_webview_window("main") {
                                if window.is_visible().unwrap_or(false)
                                    && !window.is_minimized().unwrap_or(false)
                                {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.unminimize();
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                    let _ = window.request_user_attention(None);
                                }
                            }
                        }
                    });

                let (base_rgba, icon_w, icon_h) = if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                    (icon.rgba().to_vec(), icon.width(), icon.height())
                } else {
                    (Vec::new(), 0, 0)
                };
                app.manage(Arc::new(DesktopTrayState {
                    base_rgba,
                    width: icon_w,
                    height: icon_h,
                    last_status: std::sync::Mutex::new("idle".to_string()),
                    last_tooltip: std::sync::Mutex::new("mwai".to_string()),
                }));
                let _ = tray_builder.build(app)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_workspace_snapshot,
            set_app_mode,
            create_chat_session,
            update_chat_session,
            delete_chat_session,
            save_chat_session,
            add_project,
            update_project,
            remove_project,
            save_project_messages,
            archive_scope_messages,
            load_archived_scope_messages,
            get_archived_scope_count,
            set_project_policy,
            list_project_files,
            read_project_file,
            read_project_file_preview,
            read_project_binary_file,
            write_project_file,
            write_project_binary_file,
            create_project_directory,
            delete_project_file,
            delete_project_directory,
            rename_project_entry,
            copy_project_entry,
            search_project_text,
            execute_agent_tool,
            get_project_agents_md,
            start_project_preview,
            stop_project_preview,
            get_project_preview_status,
            save_project_plan,
            save_self_learning_rules,
            sync_project_runtime,
            pty_start_session,
            pty_write_input,
            pty_poll_output,
            pty_stop_session,
            run_project_shell_command,
            sandbox_probe,
            sandbox_status,
            sandbox_start,
            sandbox_exec,
            sandbox_stop,
            open_external_terminal,
            get_project_git_status,
            git_history_list,
            git_commit_detail,
            inspect_project_git_sync,
            sync_project_git_pull,
            upsert_mcp_server,
            delete_mcp_server,
            probe_mcp_server,
            call_mcp_tool,
            save_slash_commands,
            web_search,
            get_remote_host_status,
            start_remote_host,
            stop_remote_host,
            take_remote_host_commands,
            remote_broadcast_snapshot,
            probe_remote_host,
            fetch_remote_workspace,
            remote_send_chat_message,
            remote_execute_command,
            remote_set_project_policy,
            remote_resolve_approval,
            remote_create_chat,
            remote_list_project_files,
            remote_read_project_file,
            remote_read_project_file_preview,
            upsert_provider,
            set_provider_api_key,
            delete_provider,
            refresh_provider_models,
            discover_provider_details,
            probe_local_provider_running_models,
            transcribe_audio_api,
            transcribe_audio_local_whisper,
            ocr_image_api,
            ocr_image_local_tesseract,
            check_tesseract_available,
            start_llm_stream,
            poll_llm_stream,
            stop_llm_request,
            set_keep_awake_enabled,
            sync_keep_awake_state,
            set_minimize_to_tray,
            set_desktop_attention_state,
            set_autostart_enabled,
            set_chats_dir,
            quit_app,
            detect_godot_migration,
            read_godot_config_file,
            import_godot_config,
            get_app_version,
            check_for_updates,
            list_releases_history,
            download_and_install_update,
            get_update_progress,
            open_external_url,
            open_path_in_system,
            reveal_in_file_manager,
            toggle_fullscreen,
            pick_directory,
            pick_file,
            pick_save_file,
            pick_attachment_files,
            read_picked_attachment_files,
            set_attachment_edit_permission,
            read_external_attachment_fresh,
            write_authorized_external_file,
            sync_authorized_reference_folders,
            list_reference_folder_files,
            read_reference_folder_file,
            convert_document_to_pdf,
            read_text_file_abs,
            write_text_file_abs,
            write_binary_file_abs,
            materialize_attachment_file,
            get_platform_storage_roots,
            list_filesystem_entries,
            create_directory_abs,
            write_sync_settings_with_backup,
            list_sync_settings_backups,
            restore_sync_settings_backup,
            apply_git_identity,
            verify_git_connection,
            list_user_git_repos,
            fetch_project_latest_release,
            github_find_repo_for_project,
            github_create_repo_for_project,
            save_project_knowledge_doc,
            read_project_knowledge_doc,
            list_project_knowledge_files,
            save_project_plan_files,
            telegram_get_me,
            telegram_update_profile,
            telegram_set_my_commands,
            telegram_send_message,
            telegram_edit_message_text,
            telegram_answer_callback_query,
            telegram_send_document,
            telegram_send_documents_group,
            telegram_poll_updates,
            telegram_download_file,
            save_media_cache_item,
            load_media_cache_item,
            prune_scope_media_cache,
            delete_scope_media_cache,
            copy_scope_media_cache,
            http_webhook_request,
        ]);

    #[cfg(not(target_os = "android"))]
    let builder = builder.on_window_event(|window, event| {
        use tauri::Manager;
        match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if let Some(flag) = window.try_state::<SharedMinimizeToTray>() {
                    if flag.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
            tauri::WindowEvent::Focused(true) => {
                let _ = window.request_user_attention(None);
                let _ = window.app_handle().emit("mwai://window-focused", true);
            }
            tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
                let str_paths: Vec<String> = paths
                    .iter()
                    .map(|p| clean_display_path(p))
                    .filter(|s| !s.trim().is_empty())
                    .collect();
                if !str_paths.is_empty() {
                    let _ = window.app_handle().emit("mwai://native-file-drop", str_paths);
                }
            }
            _ => {}
        }
    });

    builder
        .build(tauri::generate_context!())
        .expect("error while building mwai tauri application")
        .run(move |_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                sandbox_state_for_exit.stop_all_sandboxes_blocking();
            }
        });
}
