use crate::app_state::{AgentPolicy, AppState, ChatMessage};
use axum::{
    extract::{
        ws::{Message, WebSocket},
        Path as AxumPath, Query, State, WebSocketUpgrade,
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{broadcast, oneshot, Mutex, RwLock};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

pub const DEFAULT_HOST_PORT: u16 = 18480;
pub const DEFAULT_UDP_DISCOVERY_PORT: u16 = 18481;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteHostConfig {
    pub enabled: bool,
    pub bind_addr: String,
    pub port: u16,
    pub discovery_port: u16,
    pub require_password: bool,
}

impl Default for RemoteHostConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            bind_addr: "0.0.0.0".to_string(),
            port: DEFAULT_HOST_PORT,
            discovery_port: DEFAULT_UDP_DISCOVERY_PORT,
            require_password: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteHostStatus {
    pub running: bool,
    pub bind_addr: String,
    pub port: u16,
    pub require_password: bool,
    pub access_token: Option<String>,
    pub connected_clients: usize,
    pub lan_urls: Vec<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteProbeResult {
    pub ok: bool,
    pub endpoint: String,
    pub app_version: Option<String>,
    pub require_password: bool,
    pub chats_count: Option<usize>,
    pub projects_count: Option<usize>,
    pub providers_count: Option<usize>,
    pub models_count: Option<usize>,
    pub error: Option<String>,
}

struct RunningHostHandle {
    shutdown_tx: oneshot::Sender<()>,
    bind_addr: String,
    port: u16,
    require_password: bool,
    access_token: String,
}

#[derive(Clone)]
struct RemoteRouterState {
    app_state: Arc<RwLock<AppState>>,
    require_password: bool,
    access_token: String,
    connected_clients: Arc<AtomicUsize>,
    events_tx: broadcast::Sender<String>,
}

#[derive(Debug, Deserialize)]
struct RemoteSendMessageBody {
    content: String,
}

#[derive(Debug, Deserialize)]
struct RemotePolicyBody {
    policy: AgentPolicy,
}

#[derive(Debug, Deserialize)]
struct RemotePlanCommentBody {
    step_id: Option<String>,
    text: String,
}

#[derive(Debug, Deserialize)]
struct RemoteApprovalResolveBody {
    approved: bool,
}

pub struct RemoteHostManager {
    inner: Mutex<Option<RunningHostHandle>>,
    connected_clients: Arc<AtomicUsize>,
    last_error: Mutex<Option<String>>,
}

impl Default for RemoteHostManager {
    fn default() -> Self {
        Self::new()
    }
}

impl RemoteHostManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
            connected_clients: Arc::new(AtomicUsize::new(0)),
            last_error: Mutex::new(None),
        }
    }

    pub async fn status(&self) -> RemoteHostStatus {
        let guard = self.inner.lock().await;
        let last_error = self.last_error.lock().await.clone();
        if let Some(handle) = guard.as_ref() {
            RemoteHostStatus {
                running: true,
                bind_addr: handle.bind_addr.clone(),
                port: handle.port,
                require_password: handle.require_password,
                access_token: Some(handle.access_token.clone()),
                connected_clients: self.connected_clients.load(Ordering::Relaxed),
                lan_urls: detect_lan_urls(handle.port),
                last_error,
            }
        } else {
            RemoteHostStatus {
                running: false,
                bind_addr: "0.0.0.0".to_string(),
                port: DEFAULT_HOST_PORT,
                require_password: true,
                access_token: None,
                connected_clients: 0,
                lan_urls: detect_lan_urls(DEFAULT_HOST_PORT),
                last_error,
            }
        }
    }

    pub async fn start(
        &self,
        app_state: Arc<RwLock<AppState>>,
        bind_addr: Option<String>,
        port: Option<u16>,
        require_password: bool,
        custom_token: Option<String>,
    ) -> Result<RemoteHostStatus, String> {
        self.stop().await;

        let addr_str = bind_addr
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "0.0.0.0".to_string());
        let port_num = port.unwrap_or(DEFAULT_HOST_PORT).max(1024);
        let token = custom_token
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("mwai-{}", &Uuid::new_v4().simple().to_string()[..12]));

        let bind_target = format!("{addr_str}:{port_num}");
        let listener = tokio::net::TcpListener::bind(&bind_target)
            .await
            .map_err(|e| format!("Не удалось открыть порт {bind_target}: {e}"))?;

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let clients = Arc::clone(&self.connected_clients);
        clients.store(0, Ordering::Relaxed);

        let (events_tx, _) = broadcast::channel::<String>(64);
        let router_state = RemoteRouterState {
            app_state,
            require_password,
            access_token: token.clone(),
            connected_clients: Arc::clone(&clients),
            events_tx,
        };

        let cors = CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any);

        let router = Router::new()
            .route("/", get(pwa_index_handler))
            .route("/api/health", get(health_handler))
            .route("/api/snapshot", get(snapshot_handler))
            .route("/api/chats/:chat_id/message", post(send_chat_message_handler))
            .route("/api/projects/:project_id/policy", post(set_project_policy_handler))
            .route("/api/projects/:project_id/plan/comment", post(add_plan_comment_handler))
            .route("/api/projects/:project_id/approvals/:approval_id/resolve", post(resolve_approval_handler))
            .route("/api/projects/:project_id/pty", get(get_pty_tail_handler))
            .route("/ws", get(ws_upgrade_handler))
            .layer(cors)
            .with_state(router_state);

        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            });
            let _ = server.await;
        });

        {
            let mut err_guard = self.last_error.lock().await;
            *err_guard = None;
        }
        {
            let mut guard = self.inner.lock().await;
            *guard = Some(RunningHostHandle {
                shutdown_tx,
                bind_addr: addr_str,
                port: port_num,
                require_password,
                access_token: token,
            });
        }

        Ok(self.status().await)
    }

    pub async fn stop(&self) -> RemoteHostStatus {
        let existing = {
            let mut guard = self.inner.lock().await;
            guard.take()
        };
        if let Some(handle) = existing {
            let _ = handle.shutdown_tx.send(());
        }
        self.connected_clients.store(0, Ordering::Relaxed);
        self.status().await
    }
}

fn is_authorized(
    state: &RemoteRouterState,
    headers: &HeaderMap,
    query: &HashMap<String, String>,
) -> bool {
    if !state.require_password {
        return true;
    }
    if let Some(hdr) = headers.get("x-mwai-token").and_then(|v| v.to_str().ok()) {
        if hdr.trim() == state.access_token {
            return true;
        }
    }
    if let Some(qtok) = query.get("token") {
        if qtok.trim() == state.access_token {
            return true;
        }
    }
    false
}

async fn health_handler(State(state): State<RemoteRouterState>) -> impl IntoResponse {
    Json(serde_json::json!({
        "app": "mwai",
        "version": env!("CARGO_PKG_VERSION"),
        "status": "ok",
        "require_password": state.require_password,
        "connected_clients": state.connected_clients.load(Ordering::Relaxed),
    }))
}

fn sanitized_remote_snapshot(state: &AppState) -> crate::app_state::WorkspaceSnapshot {
    let mut snap = state.snapshot();
    for mcp in &mut snap.mcp_servers {
        mcp.auth_token = None;
    }
    snap
}

async fn snapshot_handler(
    State(state): State<RemoteRouterState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    let snap = {
        let guard = state.app_state.read().await;
        sanitized_remote_snapshot(&guard)
    };
    Json(snap).into_response()
}

async fn append_remote_chat_message(
    state: &RemoteRouterState,
    chat_id: &str,
    content: &str,
) -> Result<serde_json::Value, String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("Сообщение не может быть пустым".to_string());
    }
    let mut guard = state.app_state.write().await;
    let mut target = guard
        .chats
        .iter()
        .find(|c| c.id == chat_id)
        .cloned()
        .ok_or_else(|| format!("Чат не найден: {chat_id}"))?;
    let now = Utc::now();
    let msg = ChatMessage {
        id: format!("remote-{}", Uuid::new_v4().simple()),
        role: "user".to_string(),
        content: trimmed.to_string(),
        raw_content: None,
        thinking: None,
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: None,
        step_issue_label: None,
        created_at: now,
        model: None,
        provider_id: None,
        tokens_used: None,
        tok_per_sec: None,
        system_trigger_summary: None,
        tool_calls: None,
    };
    target.messages.push(msg.clone());
    target.updated_at = now;
    let saved = guard.save_chat_session(target)?;
    let snap = sanitized_remote_snapshot(&guard);
    drop(guard);

    let event = serde_json::json!({
        "type": "snapshot",
        "reason": "remote_chat_message",
        "chat_id": chat_id,
        "message": msg,
        "data": snap,
    });
    let _ = state.events_tx.send(event.to_string());
    Ok(serde_json::json!({ "ok": true, "chat": saved, "message": msg }))
}

async fn send_chat_message_handler(
    State(state): State<RemoteRouterState>,
    AxumPath(chat_id): AxumPath<String>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<RemoteSendMessageBody>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    match append_remote_chat_message(&state, &chat_id, &body.content).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )
            .into_response(),
    }
}

async fn set_project_policy_handler(
    State(state): State<RemoteRouterState>,
    AxumPath(project_id): AxumPath<String>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<RemotePolicyBody>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    let res = {
        let mut guard = state.app_state.write().await;
        guard.set_project_policy(&project_id, body.policy).map(|_| sanitized_remote_snapshot(&guard))
    };
    match res {
        Ok(snap) => {
            let ev = serde_json::json!({
                "type": "snapshot",
                "reason": "project_policy_changed",
                "project_id": project_id,
                "data": snap,
            });
            let _ = state.events_tx.send(ev.to_string());
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )
            .into_response(),
    }
}

async fn add_plan_comment_handler(
    State(state): State<RemoteRouterState>,
    AxumPath(project_id): AxumPath<String>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<RemotePlanCommentBody>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    let res = {
        let mut guard = state.app_state.write().await;
        guard
            .append_plan_comment(&project_id, body.step_id, &body.text)
            .map(|plan| (plan, sanitized_remote_snapshot(&guard)))
    };
    match res {
        Ok((plan, snap)) => {
            let ev = serde_json::json!({
                "type": "snapshot",
                "reason": "plan_comment_added",
                "project_id": project_id,
                "data": snap,
            });
            let _ = state.events_tx.send(ev.to_string());
            Json(serde_json::json!({ "ok": true, "plan": plan })).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )
            .into_response(),
    }
}

async fn resolve_approval_handler(
    State(state): State<RemoteRouterState>,
    AxumPath((project_id, approval_id)): AxumPath<(String, String)>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<RemoteApprovalResolveBody>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    let res = {
        let mut guard = state.app_state.write().await;
        guard
            .resolve_project_approval(&project_id, &approval_id, body.approved)
            .map(|_| sanitized_remote_snapshot(&guard))
    };
    match res {
        Ok(snap) => {
            let ev = serde_json::json!({
                "type": "snapshot",
                "reason": "approval_resolved",
                "project_id": project_id,
                "approval_id": approval_id,
                "approved": body.approved,
                "data": snap,
            });
            let _ = state.events_tx.send(ev.to_string());
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )
            .into_response(),
    }
}

async fn get_pty_tail_handler(
    State(state): State<RemoteRouterState>,
    AxumPath(project_id): AxumPath<String>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Требуется корректный X-Mwai-Token" })),
        )
            .into_response();
    }
    let lines = {
        let guard = state.app_state.read().await;
        guard.pty_tails.get(&project_id).cloned().unwrap_or_default()
    };
    Json(serde_json::json!({ "project_id": project_id, "lines": lines })).into_response()
}

async fn ws_upgrade_handler(
    ws: WebSocketUpgrade,
    State(state): State<RemoteRouterState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    if !is_authorized(&state, &headers, &query) {
        return (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
    }
    ws.on_upgrade(move |socket| handle_ws_client(socket, state))
        .into_response()
}

async fn handle_ws_client(mut socket: WebSocket, state: RemoteRouterState) {
    state.connected_clients.fetch_add(1, Ordering::Relaxed);
    let mut events_rx = state.events_tx.subscribe();

    let hello = serde_json::json!({
        "type": "welcome",
        "app": "mwai",
        "version": env!("CARGO_PKG_VERSION"),
        "capabilities": [
            "snapshot",
            "send_chat_message",
            "set_project_policy",
            "create_chat",
            "add_plan_comment",
            "resolve_approval",
            "get_pty_tail"
        ],
    });
    let _ = socket.send(Message::Text(hello.to_string())).await;

    loop {
        tokio::select! {
            broadcast_msg = events_rx.recv() => {
                if let Ok(text) = broadcast_msg {
                    if socket.send(Message::Text(text)).await.is_err() {
                        break;
                    }
                }
            }
            incoming = socket.recv() => {
                let Some(Ok(msg)) = incoming else {
                    break;
                };
                match msg {
                    Message::Text(text) => {
                        let parsed: serde_json::Value =
                            serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({}));
                        let kind = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        match kind {
                            "ping" => {
                                let _ = socket
                                    .send(Message::Text(r#"{"type":"pong"}"#.to_string()))
                                    .await;
                            }
                            "get_snapshot" => {
                                let snap = {
                                    let guard = state.app_state.read().await;
                                    sanitized_remote_snapshot(&guard)
                                };
                                let payload = serde_json::json!({
                                    "type": "snapshot",
                                    "data": snap,
                                });
                                let _ = socket.send(Message::Text(payload.to_string())).await;
                            }
                            "send_chat_message" => {
                                let chat_id = parsed.get("chat_id").and_then(|v| v.as_str()).unwrap_or("");
                                let content = parsed.get("content").and_then(|v| v.as_str()).unwrap_or("");
                                let resp = match append_remote_chat_message(&state, chat_id, content).await {
                                    Ok(v) => serde_json::json!({ "type": "ack", "action": "send_chat_message", "ok": true, "result": v }),
                                    Err(e) => serde_json::json!({ "type": "error", "action": "send_chat_message", "error": e }),
                                };
                                let _ = socket.send(Message::Text(resp.to_string())).await;
                            }
                            "create_chat" => {
                                let title = parsed.get("title").and_then(|v| v.as_str()).map(ToString::to_string);
                                let res = {
                                    let mut guard = state.app_state.write().await;
                                    guard.create_chat(title, None).map(|chat| (chat, sanitized_remote_snapshot(&guard)))
                                };
                                match res {
                                    Ok((chat, snap)) => {
                                        let ev = serde_json::json!({ "type": "snapshot", "reason": "chat_created", "chat": chat, "data": snap });
                                        let _ = state.events_tx.send(ev.to_string());
                                    }
                                    Err(e) => {
                                        let err = serde_json::json!({ "type": "error", "action": "create_chat", "error": e });
                                        let _ = socket.send(Message::Text(err.to_string())).await;
                                    }
                                }
                            }
                            "set_project_policy" => {
                                let project_id = parsed.get("project_id").and_then(|v| v.as_str()).unwrap_or("");
                                let policy_raw = parsed.get("policy").and_then(|v| v.as_str()).unwrap_or("auto");
                                let policy = match policy_raw {
                                    "plan" => AgentPolicy::Plan,
                                    "build" => AgentPolicy::Build,
                                    "watch" => AgentPolicy::Watch,
                                    _ => AgentPolicy::Auto,
                                };
                                let res = {
                                    let mut guard = state.app_state.write().await;
                                    guard.set_project_policy(project_id, policy).map(|_| sanitized_remote_snapshot(&guard))
                                };
                                match res {
                                    Ok(snap) => {
                                        let ev = serde_json::json!({ "type": "snapshot", "reason": "project_policy_changed", "project_id": project_id, "data": snap });
                                        let _ = state.events_tx.send(ev.to_string());
                                    }
                                    Err(e) => {
                                        let err = serde_json::json!({ "type": "error", "action": "set_project_policy", "error": e });
                                        let _ = socket.send(Message::Text(err.to_string())).await;
                                    }
                                }
                            }
                            "add_plan_comment" => {
                                let project_id = parsed.get("project_id").and_then(|v| v.as_str()).unwrap_or("");
                                let step_id = parsed.get("step_id").and_then(|v| v.as_str()).map(ToString::to_string);
                                let text = parsed.get("text").and_then(|v| v.as_str()).unwrap_or("");
                                let res = {
                                    let mut guard = state.app_state.write().await;
                                    guard
                                        .append_plan_comment(project_id, step_id, text)
                                        .map(|plan| (plan, sanitized_remote_snapshot(&guard)))
                                };
                                match res {
                                    Ok((plan, snap)) => {
                                        let ev = serde_json::json!({
                                            "type": "snapshot",
                                            "reason": "plan_comment_added",
                                            "project_id": project_id,
                                            "plan": plan,
                                            "data": snap,
                                        });
                                        let _ = state.events_tx.send(ev.to_string());
                                    }
                                    Err(e) => {
                                        let err = serde_json::json!({ "type": "error", "action": "add_plan_comment", "error": e });
                                        let _ = socket.send(Message::Text(err.to_string())).await;
                                    }
                                }
                            }
                            "resolve_approval" => {
                                let project_id = parsed.get("project_id").and_then(|v| v.as_str()).unwrap_or("");
                                let approval_id = parsed.get("approval_id").and_then(|v| v.as_str()).unwrap_or("");
                                let approved = parsed.get("approved").and_then(|v| v.as_bool()).unwrap_or(false);
                                let res = {
                                    let mut guard = state.app_state.write().await;
                                    guard
                                        .resolve_project_approval(project_id, approval_id, approved)
                                        .map(|_| sanitized_remote_snapshot(&guard))
                                };
                                match res {
                                    Ok(snap) => {
                                        let ev = serde_json::json!({
                                            "type": "snapshot",
                                            "reason": "approval_resolved",
                                            "project_id": project_id,
                                            "approval_id": approval_id,
                                            "approved": approved,
                                            "data": snap,
                                        });
                                        let _ = state.events_tx.send(ev.to_string());
                                    }
                                    Err(e) => {
                                        let err = serde_json::json!({ "type": "error", "action": "resolve_approval", "error": e });
                                        let _ = socket.send(Message::Text(err.to_string())).await;
                                    }
                                }
                            }
                            "get_pty_tail" => {
                                let project_id = parsed.get("project_id").and_then(|v| v.as_str()).unwrap_or("");
                                let lines = {
                                    let guard = state.app_state.read().await;
                                    guard.pty_tails.get(project_id).cloned().unwrap_or_default()
                                };
                                let resp = serde_json::json!({
                                    "type": "pty_tail",
                                    "project_id": project_id,
                                    "lines": lines,
                                });
                                let _ = socket.send(Message::Text(resp.to_string())).await;
                            }
                            _ => {}
                        }
                    }
                    Message::Ping(data) => {
                        let _ = socket.send(Message::Pong(data)).await;
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
        }
    }

    state.connected_clients.fetch_sub(1, Ordering::Relaxed);
}

async fn pwa_index_handler(State(state): State<RemoteRouterState>) -> Html<String> {
    let ver = env!("CARGO_PKG_VERSION");
    let needs_token = if state.require_password { "true" } else { "false" };
    let html = format!(
        r##"<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
  <meta name="theme-color" content="#080d1a" />
  <title>mwai Remote · v{ver}</title>
  <style>
    *{{box-sizing:border-box;}}
    body{{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#080d1a;color:#e2e8f0;min-height:100vh;display:flex;flex-direction:column;}}
    header{{padding:12px 16px;background:#0e1628;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;gap:10px;}}
    .brand{{font-weight:700;font-size:15px;letter-spacing:-0.01em;}}
    .meta{{font-size:11px;color:#94a3b8;}}
    main{{flex:1;max-width:780px;width:100%;margin:0 auto;padding:14px;display:flex;flex-direction:column;gap:12px;}}
    .panel{{background:#11192a;border:1px solid #24324c;border-radius:12px;padding:14px;}}
    .row{{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}}
    input,textarea,button{{font:inherit;border-radius:9px;padding:9px 12px;border:1px solid #334155;}}
    input,textarea{{background:#0b1220;color:#f8fafc;flex:1;min-width:160px;}}
    button{{background:#0ea5e9;color:#fff;border:none;font-weight:600;cursor:pointer;font-size:13px;}}
    button.ghost{{background:#1e293b;color:#cbd5e1;}}
    button.active{{background:#0284c7;color:#fff;}}
    .list{{display:flex;flex-direction:column;gap:8px;max-height:240px;overflow:auto;}}
    .item{{padding:10px 12px;border-radius:10px;background:#0b1220;border:1px solid #1e293b;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;}}
    .item.selected{{border-color:#0ea5e9;background:#0f1d34;}}
    .msgs{{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow:auto;padding-right:4px;}}
    .msg{{padding:10px 12px;border-radius:10px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;}}
    .msg.user{{background:#132a46;border:1px solid #1e426c;align-self:flex-end;max-width:88%;}}
    .msg.assistant{{background:#0b1220;border:1px solid #1e293b;align-self:flex-start;max-width:92%;}}
    .policy-btn{{padding:5px 10px;font-size:11px;border-radius:7px;}}
    #status{{font-size:12px;color:#94a3b8;}}
  </style>
</head>
<body>
  <header>
    <div>
      <div class="brand">mwai Remote · v{ver}</div>
      <div class="meta" id="status">Отключено (токен: {needs_token})</div>
    </div>
    <div class="row">
      <button class="ghost active" id="tabChats" onclick="switchTab('chats')">Чаты</button>
      <button class="ghost" id="tabProjects" onclick="switchTab('projects')">Проекты</button>
    </div>
  </header>
  <main>
    <div class="panel">
      <div class="row">
        <input id="tok" type="password" placeholder="X-Mwai-Token (если включена защита)" />
        <button onclick="connectHost()">Подключиться</button>
      </div>
    </div>
    <div id="chatsView" class="panel" style="display:none;">
      <div class="row" style="justify-content:space-between;margin-bottom:10px;">
        <strong>Чаты хоста</strong>
        <button class="ghost" onclick="createChat()">+ Новый чат</button>
      </div>
      <div class="list" id="chatList"></div>
      <div class="msgs" id="msgList" style="margin-top:12px;"></div>
      <div class="row" style="margin-top:10px;">
        <textarea id="composer" rows="2" placeholder="Написать сообщение на хост..."></textarea>
        <button onclick="sendMessage()">Отправить</button>
      </div>
    </div>
    <div id="projectsView" class="panel" style="display:none;">
      <strong style="display:block;margin-bottom:10px;">Проекты, План, Одобрения и PTY</strong>
      <div class="list" id="projectList"></div>
      <div id="approvalsBox" style="margin-top:12px;"></div>
      <div id="planBox" style="margin-top:12px;"></div>
      <div id="ptyBox" style="margin-top:12px;"></div>
    </div>
  </main>
  <script>
    let snap = null, ws = null, activeChatId = null, activeProjectId = null, activeTab = 'chats';
    const savedTok = localStorage.getItem('mwai_remote_tok') || '';
    document.getElementById('tok').value = savedTok;

    function esc(s) {{
      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }}

    function switchTab(tab) {{
      activeTab = tab;
      document.getElementById('tabChats').classList.toggle('active', tab === 'chats');
      document.getElementById('tabProjects').classList.toggle('active', tab === 'projects');
      render();
    }}

    function connectHost() {{
      const tok = document.getElementById('tok').value.trim();
      localStorage.setItem('mwai_remote_tok', tok);
      if (ws) {{ try {{ ws.close(); }} catch {{}} }}
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = tok ? '?token=' + encodeURIComponent(tok) : '';
      ws = new WebSocket(proto + '//' + location.host + '/ws' + qs);
      ws.onopen = () => {{
        document.getElementById('status').textContent = 'Подключено по WebSocket (чаты · план · одобрения · PTY)';
        ws.send(JSON.stringify({{ type: 'get_snapshot' }}));
      }};
      ws.onmessage = (ev) => {{
        try {{
          const msg = JSON.parse(ev.data);
          if (msg.type === 'snapshot' && msg.data) {{
            snap = msg.data;
            if (!activeChatId && snap.chats?.length) activeChatId = snap.chats[0].id;
            if (!activeProjectId && snap.projects?.length) activeProjectId = snap.projects[0].id;
            render();
          }} else if (msg.type === 'pty_tail' && snap) {{
            snap.pty_tails = snap.pty_tails || {{}};
            snap.pty_tails[msg.project_id] = msg.lines || [];
            render();
          }} else if (msg.type === 'error') {{
            document.getElementById('status').textContent = 'Ошибка: ' + msg.error;
          }}
        }} catch {{}}
      }};
      ws.onclose = () => {{
        document.getElementById('status').textContent = 'Соединение закрыто';
      }};
    }}

    function render() {{
      if (!snap) return;
      document.getElementById('chatsView').style.display = activeTab === 'chats' ? 'block' : 'none';
      document.getElementById('projectsView').style.display = activeTab === 'projects' ? 'block' : 'none';
      const cl = document.getElementById('chatList');
      cl.innerHTML = '';
      (snap.chats || []).forEach(c => {{
        const div = document.createElement('div');
        div.className = 'item' + (c.id === activeChatId ? ' selected' : '');
        div.innerHTML = '<span>' + esc(c.title) + '</span><span class="meta">' + (c.messages?.length || 0) + ' сообщ.</span>';
        div.onclick = () => {{ activeChatId = c.id; render(); }};
        cl.appendChild(div);
      }});
      const ml = document.getElementById('msgList');
      ml.innerHTML = '';
      const activeChat = (snap.chats || []).find(c => c.id === activeChatId);
      (activeChat?.messages || []).forEach(m => {{
        const d = document.createElement('div');
        d.className = 'msg ' + (m.role === 'user' ? 'user' : 'assistant');
        d.textContent = m.content || '';
        ml.appendChild(d);
      }});
      ml.scrollTop = ml.scrollHeight;

      const pl = document.getElementById('projectList');
      pl.innerHTML = '';
      (snap.projects || []).forEach(p => {{
        const row = document.createElement('div');
        row.className = 'item' + (p.id === activeProjectId ? ' selected' : '');
        row.onclick = () => {{ activeProjectId = p.id; render(); }};
        const left = document.createElement('div');
        left.innerHTML = '<div><strong>' + esc(p.name) + '</strong></div><div class="meta">' + esc(p.root_path) + '</div>';
        const right = document.createElement('div');
        right.className = 'row';
        ['auto','plan','build'].forEach(pol => {{
          const b = document.createElement('button');
          b.className = 'policy-btn ' + (p.policy === pol ? 'active' : 'ghost');
          b.textContent = pol;
          b.onclick = (e) => {{ e.stopPropagation(); setPolicy(p.id, pol); }};
          right.appendChild(b);
        }});
        row.appendChild(left);
        row.appendChild(right);
        pl.appendChild(row);
      }});

      const approvalsBox = document.getElementById('approvalsBox');
      approvalsBox.innerHTML = '';
      const pending = ((snap.pending_approvals || {{}})[activeProjectId] || []).filter(a => a.status === 'pending');
      if (pending.length) {{
        const hdr = document.createElement('div');
        hdr.innerHTML = '<strong style="color:#fbbf24;">Запросы одобрения (RepoBoundaryLock)</strong>';
        approvalsBox.appendChild(hdr);
        pending.forEach(a => {{
          const box = document.createElement('div');
          box.className = 'item';
          box.style.marginTop = '6px';
          box.innerHTML = '<div><div style="font-size:12px;font-weight:600;">' + esc(a.title) + '</div><div class="meta">' + esc(a.command) + '</div></div>';
          const btns = document.createElement('div');
          btns.className = 'row';
          const okBtn = document.createElement('button');
          okBtn.className = 'policy-btn';
          okBtn.textContent = 'Одобрить';
          okBtn.onclick = () => resolveApproval(activeProjectId, a.id, true);
          const noBtn = document.createElement('button');
          noBtn.className = 'policy-btn ghost';
          noBtn.textContent = 'Отклонить';
          noBtn.onclick = () => resolveApproval(activeProjectId, a.id, false);
          btns.appendChild(okBtn);
          btns.appendChild(noBtn);
          box.appendChild(btns);
          approvalsBox.appendChild(box);
        }});
      }}

      const planBox = document.getElementById('planBox');
      planBox.innerHTML = '';
      const plan = (snap.project_plans || {{}})[activeProjectId];
      const planHeader = document.createElement('div');
      planHeader.innerHTML = '<strong>План задачи</strong>' + (plan ? ' <span class="meta">· ' + esc(plan.goal) + '</span>' : ' <span class="meta">· пока нет</span>');
      planBox.appendChild(planHeader);
      if (plan && Array.isArray(plan.steps)) {{
        const list = document.createElement('div');
        list.className = 'list';
        list.style.marginTop = '6px';
        plan.steps.forEach((s, i) => {{
          const el = document.createElement('div');
          el.className = 'msg assistant';
          const mark = s.status === 'done' ? '[✓]' : s.status === 'in_progress' ? '[~]' : '[ ]';
          el.textContent = mark + ' ' + (i + 1) + '. ' + s.title + (s.aiNote ? ' — ' + s.aiNote : '');
          list.appendChild(el);
        }});
        planBox.appendChild(list);
      }}
      if (activeProjectId) {{
        const cRow = document.createElement('div');
        cRow.className = 'row';
        cRow.style.marginTop = '8px';
        const cIn = document.createElement('input');
        cIn.id = 'planCommentInput';
        cIn.placeholder = 'Комментарий или правка к плану...';
        const cBtn = document.createElement('button');
        cBtn.textContent = 'Отправить в план';
        cBtn.onclick = () => addPlanComment(activeProjectId);
        cRow.appendChild(cIn);
        cRow.appendChild(cBtn);
        planBox.appendChild(cRow);
      }}

      const ptyBox = document.getElementById('ptyBox');
      ptyBox.innerHTML = '';
      if (activeProjectId) {{
        const pHdr = document.createElement('div');
        pHdr.className = 'row';
        pHdr.style.justifyContent = 'space-between';
        pHdr.innerHTML = '<strong>Терминал PTY (последние строки)</strong>';
        const refBtn = document.createElement('button');
        refBtn.className = 'policy-btn ghost';
        refBtn.textContent = 'Обновить PTY';
        refBtn.onclick = () => refreshPty(activeProjectId);
        pHdr.appendChild(refBtn);
        ptyBox.appendChild(pHdr);
        const lines = (snap.pty_tails || {{}})[activeProjectId] || [];
        const pre = document.createElement('pre');
        pre.style.cssText = 'margin:6px 0 0;padding:10px;border-radius:10px;background:#050911;color:#cbd5e1;font-size:11px;max-height:200px;overflow:auto;white-space:pre-wrap;';
        pre.textContent = lines.length ? lines.join('\n') : '(вывод терминала пуст)';
        ptyBox.appendChild(pre);
      }}
    }}

    function sendMessage() {{
      const box = document.getElementById('composer');
      const text = box.value.trim();
      if (!text || !activeChatId || !ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'send_chat_message', chat_id: activeChatId, content: text }}));
      box.value = '';
    }}

    function createChat() {{
      if (!ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'create_chat', title: 'Мобильный чат' }}));
    }}

    function setPolicy(projectId, policy) {{
      if (!ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'set_project_policy', project_id: projectId, policy }}));
    }}

    function addPlanComment(projectId) {{
      const el = document.getElementById('planCommentInput');
      const text = el ? el.value.trim() : '';
      if (!text || !ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'add_plan_comment', project_id: projectId, text }}));
      el.value = '';
    }}

    function resolveApproval(projectId, approvalId, approved) {{
      if (!ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'resolve_approval', project_id: projectId, approval_id: approvalId, approved }}));
    }}

    function refreshPty(projectId) {{
      if (!ws || ws.readyState !== 1) return;
      ws.send(JSON.stringify({{ type: 'get_pty_tail', project_id: projectId }}));
    }}
  </script>
</body>
</html>"##
    );
    Html(html)
}

pub fn normalize_remote_endpoint(target: &str) -> String {
    let trimmed = target.trim().trim_end_matches('/');
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    }
}

/// Filters loopback, link-local, unspecified, multicast/reserved,
/// and benchmark/fake-ip ranges (including Mihomo / Clash TUN 198.18.0.0/15).
fn is_virtual_or_fake_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, d] = ip.octets();
    if a == 0 || a == 127 {
        return true;
    }
    if a == 169 && b == 254 {
        return true;
    }
    // RFC 2544 fake-ip subnet used by Mihomo / Clash / Surge TUN
    if a == 198 && (b == 18 || b == 19) {
        return true;
    }
    if a >= 224 {
        return true;
    }
    if d == 0 || d == 255 {
        return true;
    }
    false
}

fn lan_ipv4_priority(ip: Ipv4Addr) -> u8 {
    if is_virtual_or_fake_ipv4(ip) {
        return 99;
    }
    let [a, b, _, _] = ip.octets();
    if a == 192 && b == 168 {
        1
    } else if a == 10 {
        2
    } else if a == 172 && (16..=31).contains(&b) {
        3
    } else if a == 100 && (64..=127).contains(&b) {
        // Tailscale / CGNAT
        4
    } else {
        5
    }
}

#[cfg(not(target_os = "android"))]
fn extract_ipv4s_from_text(text: &str) -> Vec<Ipv4Addr> {
    let mut found = Vec::new();
    for raw in text.split(|c: char| !c.is_ascii_digit() && c != '.') {
        let token = raw.trim_matches('.');
        if let Ok(ip) = token.parse::<Ipv4Addr>() {
            if !is_virtual_or_fake_ipv4(ip) {
                found.push(ip);
            }
        }
    }
    found
}

#[cfg(target_os = "windows")]
fn parse_windows_ipconfig_ipv4s(output: &str) -> Vec<Ipv4Addr> {
    let mut ips = Vec::new();
    let mut skip_adapter = false;
    for line in output.lines() {
        let lower = line.to_ascii_lowercase();
        let is_header = !line.starts_with(' ') && !line.starts_with('\t') && line.contains(':');
        if is_header {
            skip_adapter = lower.contains("mihomo")
                || lower.contains("clash")
                || lower.contains("wintun")
                || lower.contains("meta ")
                || lower.contains("virtualbox")
                || lower.contains("vmware")
                || lower.contains("wsl")
                || lower.contains("hyper-v")
                || lower.contains("loopback");
            continue;
        }
        if skip_adapter {
            continue;
        }
        if lower.contains("ipv4") {
            ips.extend(extract_ipv4s_from_text(line));
        }
    }
    ips
}

#[cfg(all(unix, not(target_os = "android")))]
fn parse_unix_ip_addr_output(output: &str) -> Vec<Ipv4Addr> {
    let mut ips = Vec::new();
    for line in output.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }
        let iface = parts[1].to_ascii_lowercase();
        if iface == "lo"
            || iface.starts_with("tun")
            || iface.starts_with("tap")
            || iface.starts_with("utun")
            || iface.starts_with("mihomo")
            || iface.starts_with("clash")
            || iface.starts_with("meta")
            || iface.starts_with("docker")
            || iface.starts_with("br-")
            || iface.starts_with("veth")
            || iface.starts_with("virbr")
        {
            continue;
        }
        if let Some(pos) = parts.iter().position(|p| *p == "inet") {
            if let Some(cidr) = parts.get(pos + 1) {
                let addr_str = cidr.split('/').next().unwrap_or(cidr);
                if let Ok(ip) = addr_str.parse::<Ipv4Addr>() {
                    if !is_virtual_or_fake_ipv4(ip) {
                        ips.push(ip);
                    }
                }
            }
        }
    }
    ips
}

fn collect_candidate_ipv4s() -> Vec<Ipv4Addr> {
    let mut candidates = Vec::new();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(out) = std::process::Command::new("ipconfig")
            .stdin(std::process::Stdio::null())
            .creation_flags(0x0800_0000)
            .output()
        {
            let stdout = String::from_utf8_lossy(&out.stdout);
            candidates.extend(parse_windows_ipconfig_ipv4s(&stdout));
        }
    }

    #[cfg(all(unix, not(target_os = "android")))]
    {
        if let Ok(out) = std::process::Command::new("ip")
            .args(["-4", "-o", "addr", "show"])
            .output()
        {
            if out.status.success() {
                let stdout = String::from_utf8_lossy(&out.stdout);
                candidates.extend(parse_unix_ip_addr_output(&stdout));
            }
        }
        if candidates.is_empty() {
            if let Ok(out) = std::process::Command::new("hostname").arg("-I").output() {
                if out.status.success() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    candidates.extend(extract_ipv4s_from_text(&stdout));
                }
            }
        }
        if candidates.is_empty() {
            if let Ok(out) = std::process::Command::new("ifconfig").output() {
                if out.status.success() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    for line in stdout.lines() {
                        if line.contains("inet ") && !line.contains("inet6") {
                            candidates.extend(extract_ipv4s_from_text(line));
                        }
                    }
                }
            }
        }
    }

    // UDP route probes as universal fallback (including Android):
    // query private LAN targets first so Mihomo TUN's default route doesn't shadow 192.168.x.x.
    for probe in [
        "192.168.1.1:80",
        "192.168.0.1:80",
        "10.0.0.1:80",
        "172.16.0.1:80",
        "8.8.8.8:80",
    ] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(local_addr) = sock.local_addr() {
                    if let std::net::IpAddr::V4(ipv4) = local_addr.ip() {
                        if !is_virtual_or_fake_ipv4(ipv4) {
                            candidates.push(ipv4);
                        }
                    }
                }
            }
        }
    }

    candidates
}

fn build_lan_urls_from_ips(ips: Vec<Ipv4Addr>, port: u16) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut ranked: Vec<(u8, Ipv4Addr)> = Vec::new();
    for ip in ips {
        if is_virtual_or_fake_ipv4(ip) {
            continue;
        }
        if seen.insert(ip) {
            ranked.push((lan_ipv4_priority(ip), ip));
        }
    }
    ranked.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.octets().cmp(&b.1.octets())));
    let mut urls: Vec<String> = ranked
        .into_iter()
        .map(|(_, ip)| format!("http://{ip}:{port}"))
        .collect();
    urls.push(format!("http://127.0.0.1:{port}"));
    urls
}

fn detect_lan_urls(port: u16) -> Vec<String> {
    let candidates = collect_candidate_ipv4s();
    build_lan_urls_from_ips(candidates, port)
}

fn build_remote_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP клиент не создан: {e}"))
}

pub async fn fetch_remote_workspace(
    target: &str,
    token: Option<&str>,
) -> Result<serde_json::Value, String> {
    let endpoint = normalize_remote_endpoint(target);
    let client = build_remote_client()?;
    let snap_url = format!("{endpoint}/api/snapshot");
    let mut req = client.get(&snap_url);
    if let Some(tok) = token.map(str::trim).filter(|t| !t.is_empty()) {
        req = req.header("X-Mwai-Token", tok);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Не удалось получить снимок с хоста ({snap_url}): {e}"))?;
    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err("Хост требует верный токен доступа (X-Mwai-Token)".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("Ошибка снимка HTTP {} от {snap_url}", resp.status()));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Некорректный JSON снимка с хоста: {e}"))
}

pub async fn send_remote_chat_message(
    target: &str,
    token: Option<&str>,
    chat_id: &str,
    content: &str,
) -> Result<serde_json::Value, String> {
    let endpoint = normalize_remote_endpoint(target);
    let client = build_remote_client()?;
    let url = format!("{endpoint}/api/chats/{chat_id}/message");
    let mut req = client.post(&url).json(&serde_json::json!({ "content": content }));
    if let Some(tok) = token.map(str::trim).filter(|t| !t.is_empty()) {
        req = req.header("X-Mwai-Token", tok);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Ошибка отправки сообщения на хост ({url}): {e}"))?;
    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err("Хост требует верный токен доступа (X-Mwai-Token)".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {} при отправке сообщения на хост", resp.status()));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Некорректный ответ хоста: {e}"))
}

pub async fn probe_remote_host(target: &str, token: Option<&str>) -> RemoteProbeResult {
    let endpoint = normalize_remote_endpoint(target);

    let client = match build_remote_client() {
        Ok(c) => c,
        Err(msg) => {
            return RemoteProbeResult {
                ok: false,
                endpoint,
                app_version: None,
                require_password: false,
                chats_count: None,
                projects_count: None,
                providers_count: None,
                models_count: None,
                error: Some(msg),
            };
        }
    };

    let health_url = format!("{endpoint}/api/health");
    let health_resp = match client.get(&health_url).send().await {
        Ok(r) => r,
        Err(e) => {
            return RemoteProbeResult {
                ok: false,
                endpoint,
                app_version: None,
                require_password: false,
                chats_count: None,
                projects_count: None,
                providers_count: None,
                models_count: None,
                error: Some(format!("Хост недоступен ({health_url}): {e}")),
            };
        }
    };

    if !health_resp.status().is_success() {
        return RemoteProbeResult {
            ok: false,
            endpoint,
            app_version: None,
            require_password: false,
            chats_count: None,
            projects_count: None,
            providers_count: None,
            models_count: None,
            error: Some(format!("HTTP {} от {health_url}", health_resp.status())),
        };
    }

    let health_json: serde_json::Value = health_resp.json().await.unwrap_or_default();
    let app_version = health_json
        .get("version")
        .and_then(|v| v.as_str())
        .map(ToString::to_string);
    let require_password = health_json
        .get("require_password")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let snap_url = format!("{endpoint}/api/snapshot");
    let mut snap_req = client.get(&snap_url);
    if let Some(tok) = token.map(str::trim).filter(|t| !t.is_empty()) {
        snap_req = snap_req.header("X-Mwai-Token", tok);
    }

    match snap_req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let snap: serde_json::Value = resp.json().await.unwrap_or_default();
            let providers_arr = snap.get("providers").and_then(|v| v.as_array());
            let models_count = providers_arr.map(|list| {
                list.iter()
                    .filter_map(|p| p.get("models").and_then(|m| m.as_array()).map(|a| a.len()))
                    .sum::<usize>()
            });
            RemoteProbeResult {
                ok: true,
                endpoint,
                app_version,
                require_password,
                chats_count: snap.get("chats").and_then(|v| v.as_array()).map(|a| a.len()),
                projects_count: snap
                    .get("projects")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len()),
                providers_count: providers_arr.map(|a| a.len()),
                models_count,
                error: None,
            }
        }
        Ok(resp) if resp.status() == reqwest::StatusCode::UNAUTHORIZED => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password: true,
            chats_count: None,
            projects_count: None,
            providers_count: None,
            models_count: None,
            error: Some("Хост найден, но требуется верный токен доступа (X-Mwai-Token)".to_string()),
        },
        Ok(resp) => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password,
            chats_count: None,
            projects_count: None,
            providers_count: None,
            models_count: None,
            error: Some(format!("Ошибка снимка HTTP {}", resp.status())),
        },
        Err(e) => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password,
            chats_count: None,
            projects_count: None,
            providers_count: None,
            models_count: None,
            error: Some(format!("Ошибка запроса снимка: {e}")),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_mihomo_fake_ip_and_prioritizes_real_lan() {
        assert!(is_virtual_or_fake_ipv4(Ipv4Addr::new(198, 18, 0, 1)));
        assert!(is_virtual_or_fake_ipv4(Ipv4Addr::new(198, 19, 42, 7)));
        assert!(is_virtual_or_fake_ipv4(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(is_virtual_or_fake_ipv4(Ipv4Addr::new(169, 254, 1, 2)));
        assert!(!is_virtual_or_fake_ipv4(Ipv4Addr::new(192, 168, 1, 42)));

        let urls = build_lan_urls_from_ips(
            vec![
                Ipv4Addr::new(198, 18, 0, 1),
                Ipv4Addr::new(100, 90, 5, 6),
                Ipv4Addr::new(10, 0, 0, 10),
                Ipv4Addr::new(192, 168, 1, 42),
                Ipv4Addr::new(192, 168, 1, 42),
            ],
            18480,
        );
        assert_eq!(
            urls,
            vec![
                "http://192.168.1.42:18480",
                "http://10.0.0.10:18480",
                "http://100.90.5.6:18480",
                "http://127.0.0.1:18480",
            ]
        );
    }
}
