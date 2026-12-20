use crate::app_state::AppState;
use axum::{
    extract::{
        ws::{Message, WebSocket},
        Query, State, WebSocketUpgrade,
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{oneshot, Mutex, RwLock};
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
    pub providers_count: Option<usize>,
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

        let router_state = RemoteRouterState {
            app_state,
            require_password,
            access_token: token.clone(),
            connected_clients: Arc::clone(&clients),
        };

        let cors = CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any);

        let router = Router::new()
            .route("/", get(pwa_index_handler))
            .route("/api/health", get(health_handler))
            .route("/api/snapshot", get(snapshot_handler))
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
        guard.snapshot()
    };
    Json(snap).into_response()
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

    let hello = serde_json::json!({
        "type": "welcome",
        "app": "mwai",
        "version": env!("CARGO_PKG_VERSION"),
    });
    let _ = socket.send(Message::Text(hello.to_string())).await;

    while let Some(Ok(msg)) = socket.recv().await {
        match msg {
            Message::Text(text) => {
                let parsed: serde_json::Value =
                    serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({}));
                let kind = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if kind == "ping" {
                    let _ = socket
                        .send(Message::Text(r#"{"type":"pong"}"#.to_string()))
                        .await;
                } else if kind == "get_snapshot" {
                    let snap = {
                        let guard = state.app_state.read().await;
                        guard.snapshot()
                    };
                    let payload = serde_json::json!({
                        "type": "snapshot",
                        "data": snap,
                    });
                    let _ = socket.send(Message::Text(payload.to_string())).await;
                }
            }
            Message::Ping(data) => {
                let _ = socket.send(Message::Pong(data)).await;
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    state.connected_clients.fetch_sub(1, Ordering::Relaxed);
}

async fn pwa_index_handler(State(state): State<RemoteRouterState>) -> Html<String> {
    let ver = env!("CARGO_PKG_VERSION");
    let needs_token = if state.require_password { "true" } else { "false" };
    let html = format!(
        r#"<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>mwai Remote Host (v{ver})</title>
  <style>
    body{{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#080d1a;color:#e2e8f0;padding:24px;}}
    .card{{max-width:680px;margin:0 auto;background:#11192a;border:1px solid #24324c;border-radius:14px;padding:20px;}}
    h1{{margin:0 0 8px;font-size:20px;}}
    p{{color:#94a3b8;font-size:13px;line-height:1.5;}}
    input,button{{font:inherit;border-radius:8px;padding:9px 12px;border:1px solid #334155;}}
    input{{background:#0b1220;color:#f8fafc;width:260px;}}
    button{{background:#0ea5e9;color:#fff;border:none;font-weight:600;cursor:pointer;margin-left:8px;}}
    pre{{background:#0b1220;border:1px solid #1e293b;border-radius:10px;padding:12px;overflow:auto;font-size:12px;}}
  </style>
</head>
<body>
  <div class="card">
    <h1>mwai Remote Host · v{ver}</h1>
    <p>Подключение к рабочей станции по LAN / Tailscale (API-ключи остаются только на хосте).</p>
    <div>
      <input id="tok" type="password" placeholder="Токен доступа (X-Mwai-Token)" />
      <button onclick="connectHost()">Подключиться</button>
    </div>
    <pre id="out">Готово к подключению (авторизация: {needs_token}).</pre>
  </div>
  <script>
    async function connectHost() {{
      const tok = document.getElementById('tok').value.trim();
      const out = document.getElementById('out');
      try {{
        const res = await fetch('/api/snapshot', {{ headers: tok ? {{ 'X-Mwai-Token': tok }} : {{}} }});
        const data = await res.json();
        out.textContent = res.ok
          ? 'Подключено! Чатов: ' + (data.chats?.length || 0) + ', проектов: ' + (data.projects?.length || 0) + ', провайдеров: ' + (data.providers?.length || 0)
          : 'Ошибка ' + res.status + ': ' + JSON.stringify(data);
      }} catch (e) {{
        out.textContent = 'Сбой подключения: ' + e;
      }}
    }}
  </script>
</body>
</html>"#
    );
    Html(html)
}

fn detect_lan_urls(port: u16) -> Vec<String> {
    let mut urls = vec![format!("http://127.0.0.1:{port}")];
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(local_addr) = sock.local_addr() {
                let ip = local_addr.ip().to_string();
                if ip != "127.0.0.1" && ip != "0.0.0.0" {
                    urls.insert(0, format!("http://{ip}:{port}"));
                }
            }
        }
    }
    urls
}

pub async fn probe_remote_host(target: &str, token: Option<&str>) -> RemoteProbeResult {
    let trimmed = target.trim().trim_end_matches('/');
    let endpoint = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return RemoteProbeResult {
                ok: false,
                endpoint,
                app_version: None,
                require_password: false,
                chats_count: None,
                providers_count: None,
                error: Some(format!("HTTP клиент не создан: {e}")),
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
                providers_count: None,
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
            providers_count: None,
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
            RemoteProbeResult {
                ok: true,
                endpoint,
                app_version,
                require_password,
                chats_count: snap.get("chats").and_then(|v| v.as_array()).map(|a| a.len()),
                providers_count: snap
                    .get("providers")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len()),
                error: None,
            }
        }
        Ok(resp) if resp.status() == reqwest::StatusCode::UNAUTHORIZED => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password: true,
            chats_count: None,
            providers_count: None,
            error: Some("Хост найден, но требуется верный токен доступа (X-Mwai-Token)".to_string()),
        },
        Ok(resp) => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password,
            chats_count: None,
            providers_count: None,
            error: Some(format!("Ошибка снимка HTTP {}", resp.status())),
        },
        Err(e) => RemoteProbeResult {
            ok: false,
            endpoint,
            app_version,
            require_password,
            chats_count: None,
            providers_count: None,
            error: Some(format!("Ошибка запроса снимка: {e}")),
        },
    }
}
