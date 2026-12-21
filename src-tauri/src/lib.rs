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
pub type SharedMinimizeToTray = Arc<AtomicBool>;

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
) -> Result<ProviderConfig, String> {
    let (base_url, api_key) = {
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
        (url, key)
    };

    let client = LlmHttpClient::new(60).map_err(|e| e.to_string())?;
    let discovery = client.discover_provider(&base_url, api_key.as_deref()).await?;

    let mut guard = state.write().await;
    let prov = guard
        .providers
        .iter_mut()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| format!("Provider not found: {provider_id}"))?;
    prov.base_url = base_url;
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
) -> Result<llm::client::ProviderDiscovery, String> {
    let (base_url, api_key) = {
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
        (url, key)
    };
    let client = LlmHttpClient::new(60).map_err(|e| e.to_string())?;
    client.discover_provider(&base_url, api_key.as_deref()).await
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

    let (base_url, api_key, timeout_secs, active_requests, keep_awake_active) = {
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
fn quit_app(app: AppHandle) {
    app.exit(0);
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
async fn add_project(
    state: State<'_, SharedState>,
    name: String,
    root_path: String,
    git_dir_override: Option<String>,
    remote_repo: Option<String>,
    initial_policy: Option<AgentPolicy>,
) -> Result<ProjectEntry, String> {
    let mut guard = state.write().await;
    guard.add_project(name, root_path, git_dir_override, remote_repo, initial_policy)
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
    project::list_project_files_sandboxed(&root_path, 600)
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
async fn execute_agent_tool(
    state: State<'_, SharedState>,
    project_id: String,
    policy: AgentPolicy,
    tool_name: String,
    args: serde_json::Value,
    allow_local_shell: Option<bool>,
    shell_approved: Option<bool>,
    trusted_auto_release: Option<bool>,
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
    Ok(agent::execute_project_tool_async(
        &root_path,
        git_dir_override.as_deref(),
        policy,
        &tool_name,
        &args,
        allow_local_shell.unwrap_or(false),
        shell_approved.unwrap_or(false),
        trusted_auto_release.unwrap_or(false),
        git_service.as_deref(),
        git_service_url.as_deref(),
        git_service_token.as_deref(),
    )
    .await)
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
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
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
            .find(|p| p.id == project_id)
            .map(|p| p.root_path.clone())
            .ok_or_else(|| format!("Project not found: {project_id}"))?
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
            let win_path = trimmed.replace('/', "\\");
            if target.is_dir() {
                std::process::Command::new("explorer.exe")
                    .arg(&win_path)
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
            let win_path = trimmed.replace('/', "\\");
            let mut cmd = std::process::Command::new("explorer.exe");
            cmd.stdin(std::process::Stdio::null());
            if target.is_file() {
                cmd.arg(format!("/select,{win_path}"));
            } else {
                cmd.arg(&win_path);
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
            builder.blocking_pick_folder().map(|fp| fp.to_string())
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
            builder.blocking_pick_file().map(|fp| fp.to_string())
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
            builder.blocking_save_file().map(|fp| fp.to_string())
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

#[cfg(not(target_os = "android"))]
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

        let (applied, remote_url) = tokio::task::spawn_blocking(move || -> Result<(Vec<String>, String), String> {
            let use_global = repo_c.is_empty() && git_dir_c.is_empty();
            let mut applied_items: Vec<String> = Vec::new();

            for (key, value) in [("user.name", name_c.as_str()), ("user.email", email_c.as_str())] {
                if value.is_empty() {
                    continue;
                }
                let mut cmd = hidden_git_cmd(&repo_c, &git_dir_c);
                cmd.arg("config");
                if use_global {
                    cmd.arg("--global");
                }
                cmd.arg(key).arg(value);
                let out = cmd
                    .output()
                    .map_err(|e| format!("Не удалось запустить git: {e}"))?;
                if !out.status.success() {
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    return Err(format!(
                        "git config {key} завершился с ошибкой: {}",
                        stderr.trim()
                    ));
                }

                // Read back to confirm the value was actually applied.
                let mut verify_cmd = hidden_git_cmd(&repo_c, &git_dir_c);
                verify_cmd.arg("config");
                if use_global {
                    verify_cmd.arg("--global");
                }
                verify_cmd.args(["--get", key]);
                let v_out = verify_cmd
                    .output()
                    .map_err(|e| format!("Не удалось проверить {key}: {e}"))?;
                let actual = String::from_utf8_lossy(&v_out.stdout).trim().to_string();
                if !v_out.status.success() || actual != value {
                    return Err(format!(
                        "Проверка {key} не прошла: ожидалось «{value}», прочитано «{actual}»."
                    ));
                }
                applied_items.push(format!("{key}={actual}"));
            }

            let mut remote_cmd = hidden_git_cmd(&repo_c, &git_dir_c);
            remote_cmd.args(["remote", "get-url", "origin"]);
            let remote_out = remote_cmd.output().ok();
            let origin_url = remote_out
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .unwrap_or_default();

            Ok((applied_items, origin_url))
        })
        .await
        .map_err(|e| format!("Ошибка настройки Git: {e}"))??;

        let scope = if repo.is_empty() && git_dir.is_empty() {
            "глобально"
        } else {
            "для репозитория"
        };
        let mut summary_parts: Vec<String> = Vec::new();
        if !applied.is_empty() {
            summary_parts.push(format!("Применено и проверено {scope}: {}", applied.join(", ")));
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
        let _ = (
            root_path,
            git_dir_override,
            author_name,
            author_email,
            git_service,
            git_service_url,
            git_service_token,
        );
        Err("Локальная команда git недоступна на Android.".to_string())
    }
}

#[tauri::command]
async fn save_project_knowledge_doc(
    base_folder: Option<String>,
    project_slug: String,
    relative_file: String,
    content: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        knowledge::save_project_knowledge_doc(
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
    base_folder: Option<String>,
    project_slug: String,
    relative_file: String,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        knowledge::read_project_knowledge_doc(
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
    base_folder: Option<String>,
    project_slug: String,
) -> Result<Vec<knowledge::KnowledgeFileInfo>, String> {
    tokio::task::spawn_blocking(move || {
        knowledge::list_project_knowledge_files(base_folder.as_deref(), &project_slug)
    })
    .await
    .map_err(|e| format!("Ошибка чтения списка файлов знаний: {e}"))?
}

#[tauri::command]
async fn save_project_plan_files(
    base_folder: Option<String>,
    project_slug: String,
    plan_json: String,
    plan_markdown: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        knowledge::save_project_plan_files(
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
) -> Result<i64, String> {
    telegram::send_message(&bot_token, &chat_id, &text, reply_markup).await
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
async fn telegram_poll_updates(
    bot_token: String,
    offset: Option<i64>,
    timeout_secs: Option<u64>,
) -> Result<telegram::TelegramPollResult, String> {
    telegram::poll_updates(&bot_token, offset, timeout_secs).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::init_tracing();
    let initial_state = AppState::load_or_default();
    let initial_tray = initial_state.minimize_to_tray;
    let app_state = Arc::new(RwLock::new(initial_state));
    let updater_state: SharedUpdater = Arc::new(UpdateProgressTracker::default());
    let stream_state: SharedStreams = Arc::new(StreamRegistry::new());
    let pty_state: SharedPty = Arc::new(PtyRegistry::new());
    let remote_state: SharedRemoteHost = Arc::new(RemoteHostManager::new());
    let preview_state: SharedPreview = Arc::new(PreviewServerManager::new());
    let tray_state: SharedMinimizeToTray = Arc::new(AtomicBool::new(initial_tray));

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .manage(updater_state)
        .manage(stream_state)
        .manage(pty_state)
        .manage(remote_state)
        .manage(preview_state)
        .manage(tray_state)
        .setup(|app| {
            #[cfg(not(target_os = "android"))]
            {
                use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
                use tauri::Manager;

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
                                }
                            }
                        }
                    });

                if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                }
                let _ = tray_builder.build(app)?;
            }
            let _ = app;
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
            remove_project,
            save_project_messages,
            set_project_policy,
            list_project_files,
            read_project_file,
            read_project_file_preview,
            write_project_file,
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
            open_external_terminal,
            get_project_git_status,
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
            start_llm_stream,
            poll_llm_stream,
            stop_llm_request,
            set_keep_awake_enabled,
            set_minimize_to_tray,
            set_autostart_enabled,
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
            read_text_file_abs,
            write_text_file_abs,
            apply_git_identity,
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
            telegram_poll_updates,
        ]);

    #[cfg(not(target_os = "android"))]
    let builder = builder.on_window_event(|window, event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            use tauri::Manager;
            if let Some(flag) = window.try_state::<SharedMinimizeToTray>() {
                if flag.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        }
    });

    builder
        .run(tauri::generate_context!())
        .expect("error while running mwai tauri application");
}
