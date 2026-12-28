use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum McpTransport {
    HttpSse,
    Stdio,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub transport: McpTransport,
    #[serde(alias = "endpoint_or_command")]
    pub target: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub enabled: bool,
    #[serde(default, alias = "learned_notes_md")]
    pub learned_notes: Option<String>,
    #[serde(default, alias = "token", alias = "api_key")]
    pub auth_token: Option<String>,
    #[serde(default)]
    pub auto_learn: Option<bool>,
    #[serde(default)]
    pub rules: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpToolInfo {
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpProbeResult {
    pub server_id: String,
    pub ok: bool,
    pub server_name: Option<String>,
    pub protocol_version: Option<String>,
    pub tools: Vec<McpToolInfo>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpCallResult {
    pub ok: bool,
    pub output: String,
    pub is_error: bool,
}

fn parse_jsonrpc_body(raw: &str) -> Result<serde_json::Value, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Пустой ответ от MCP-сервера".to_string());
    }
    if trimmed.starts_with('{') {
        return serde_json::from_str(trimmed).map_err(|e| format!("Ошибка JSON MCP: {e}"));
    }
    // Parse SSE response stream (extract last JSON-RPC data frame)
    let mut last_json: Option<serde_json::Value> = None;
    for line in trimmed.lines() {
        if let Some(rest) = line.trim().strip_prefix("data:") {
            let payload = rest.trim();
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(payload) {
                last_json = Some(val);
            }
        }
    }
    last_json.ok_or_else(|| "Не удалось разобрать JSON/SSE ответ MCP-сервера".to_string())
}

fn extract_tools_from_jsonrpc(val: &serde_json::Value) -> Vec<McpToolInfo> {
    let mut tools = Vec::new();
    if let Some(arr) = val.pointer("/result/tools").and_then(|v| v.as_array()) {
        for item in arr {
            let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let description = item
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let input_schema = item
                .get("inputSchema")
                .or_else(|| item.get("input_schema"))
                .cloned()
                .unwrap_or_else(|| serde_json::json!({ "type": "object", "properties": {} }));
            tools.push(McpToolInfo {
                name: name.to_string(),
                description,
                input_schema,
            });
        }
    }
    tools
}

fn extract_call_output(val: &serde_json::Value) -> McpCallResult {
    if let Some(err) = val.get("error") {
        let msg = err
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("JSON-RPC error");
        return McpCallResult {
            ok: false,
            output: msg.to_string(),
            is_error: true,
        };
    }

    let is_error = val
        .pointer("/result/isError")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    if let Some(arr) = val.pointer("/result/content").and_then(|v| v.as_array()) {
        let mut parts = Vec::new();
        for item in arr {
            if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                parts.push(text.to_string());
            } else {
                parts.push(item.to_string());
            }
        }
        return McpCallResult {
            ok: !is_error,
            output: parts.join("\n"),
            is_error,
        };
    }

    McpCallResult {
        ok: !is_error,
        output: val
            .get("result")
            .map(|r| serde_json::to_string_pretty(r).unwrap_or_else(|_| r.to_string()))
            .unwrap_or_else(|| val.to_string()),
        is_error,
    }
}

async fn http_jsonrpc_post(
    client: &Client,
    url: &str,
    session_id: Option<&str>,
    auth_token: Option<&str>,
    payload: &serde_json::Value,
) -> Result<(serde_json::Value, Option<String>), String> {
    let mut req = client
        .post(url)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .json(payload);
    if let Some(sid) = session_id {
        req = req.header("Mcp-Session-Id", sid);
    }
    if let Some(raw_tok) = auth_token {
        let tok = raw_tok.trim();
        if !tok.is_empty() {
            let header_val = if tok.to_ascii_lowercase().starts_with("bearer ") {
                tok.to_string()
            } else {
                format!("Bearer {tok}")
            };
            req = req.header("Authorization", header_val);
        }
    }
    let resp = req.send().await.map_err(|e| {
        let is_local = url.contains("127.0.0.1") || url.contains("localhost");
        if is_local && e.is_connect() {
            format!(
                "Ошибка подключения к MCP ({url}): локальный сервер не отвечает на этом порту. Убедитесь, что он запущен отдельно (или отредактируйте/удалите пример)."
            )
        } else {
            format!("Ошибка подключения к MCP ({url}): {e}")
        }
    })?;
    let next_sid = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body.chars().take(220).collect();
        return Err(format!("MCP HTTP {status}: {snippet}"));
    }
    if status.as_u16() == 202 && body.trim().is_empty() {
        return Ok((serde_json::json!({ "jsonrpc": "2.0", "result": {} }), next_sid));
    }
    let parsed = parse_jsonrpc_body(&body)?;
    Ok((parsed, next_sid))
}

async fn http_send_initialized_notification(
    client: &Client,
    url: &str,
    session_id: Option<&str>,
    auth_token: Option<&str>,
) {
    let notif = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized",
        "params": {}
    });
    let mut req = client
        .post(url)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .json(&notif);
    if let Some(sid) = session_id {
        req = req.header("Mcp-Session-Id", sid);
    }
    if let Some(raw_tok) = auth_token {
        let tok = raw_tok.trim();
        if !tok.is_empty() {
            let header_val = if tok.to_ascii_lowercase().starts_with("bearer ") {
                tok.to_string()
            } else {
                format!("Bearer {tok}")
            };
            req = req.header("Authorization", header_val);
        }
    }
    let _ = req.send().await;
}

async fn probe_http_mcp(server: &McpServerConfig) -> McpProbeResult {
    let url = server.target.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return McpProbeResult {
            server_id: server.id.clone(),
            ok: false,
            server_name: None,
            protocol_version: None,
            tools: Vec::new(),
            error: Some("Некорректный URL MCP (ожидается http:// или https://)".to_string()),
        };
    }

    let client = match Client::builder().timeout(Duration::from_secs(15)).build() {
        Ok(c) => c,
        Err(e) => {
            return McpProbeResult {
                server_id: server.id.clone(),
                ok: false,
                server_name: None,
                protocol_version: None,
                tools: Vec::new(),
                error: Some(format!("HTTP клиент не создан: {e}")),
            };
        }
    };

    let init_payload = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "mwai", "version": env!("CARGO_PKG_VERSION") }
        }
    });

    let auth_tok = server.auth_token.as_deref();
    let (init_val, session_id) = match http_jsonrpc_post(&client, url, None, auth_tok, &init_payload).await {
        Ok(res) => res,
        Err(err) => {
            return McpProbeResult {
                server_id: server.id.clone(),
                ok: false,
                server_name: None,
                protocol_version: None,
                tools: Vec::new(),
                error: Some(err),
            };
        }
    };

    let server_name = init_val
        .pointer("/result/serverInfo/name")
        .and_then(|v| v.as_str())
        .map(ToString::to_string);
    let protocol_version = init_val
        .pointer("/result/protocolVersion")
        .and_then(|v| v.as_str())
        .map(ToString::to_string);

    http_send_initialized_notification(&client, url, session_id.as_deref(), auth_tok).await;

    let list_payload = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });

    match http_jsonrpc_post(&client, url, session_id.as_deref(), auth_tok, &list_payload).await {
        Ok((list_val, _)) => McpProbeResult {
            server_id: server.id.clone(),
            ok: true,
            server_name,
            protocol_version,
            tools: extract_tools_from_jsonrpc(&list_val),
            error: None,
        },
        Err(err) => McpProbeResult {
            server_id: server.id.clone(),
            ok: server_name.is_some(),
            server_name,
            protocol_version,
            tools: Vec::new(),
            error: Some(err),
        },
    }
}

async fn call_http_mcp(
    server: &McpServerConfig,
    tool_name: &str,
    arguments: serde_json::Value,
) -> McpCallResult {
    let url = server.target.trim();
    let client = match Client::builder().timeout(Duration::from_secs(30)).build() {
        Ok(c) => c,
        Err(e) => {
            return McpCallResult {
                ok: false,
                output: format!("HTTP клиент не создан: {e}"),
                is_error: true,
            };
        }
    };

    let init_payload = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "mwai", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    let auth_tok = server.auth_token.as_deref();
    let session_id = http_jsonrpc_post(&client, url, None, auth_tok, &init_payload)
        .await
        .ok()
        .and_then(|(_, sid)| sid);
    http_send_initialized_notification(&client, url, session_id.as_deref(), auth_tok).await;

    let call_payload = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": arguments
        }
    });

    match http_jsonrpc_post(&client, url, session_id.as_deref(), auth_tok, &call_payload).await {
        Ok((val, _)) => extract_call_output(&val),
        Err(err) => McpCallResult {
            ok: false,
            output: err,
            is_error: true,
        },
    }
}

#[cfg(not(target_os = "android"))]
fn split_stdio_command(target: &str, extra_args: &[String]) -> Option<(String, Vec<String>)> {
    let tokens: Vec<String> = target
        .split_whitespace()
        .map(ToString::to_string)
        .collect();
    let program = tokens.first()?.clone();
    let mut args = tokens[1..].to_vec();
    args.extend(extra_args.iter().cloned());
    Some((program, args))
}

#[cfg(not(target_os = "android"))]
async fn run_stdio_exchange(
    server: &McpServerConfig,
    second_request: serde_json::Value,
) -> Result<(serde_json::Value, serde_json::Value), String> {
    use std::process::Stdio;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::process::Command;

    let (program, args) = split_stdio_command(&server.target, &server.args)
        .ok_or_else(|| "Пустая команда для stdio MCP-сервера".to_string())?;

    let mut cmd = Command::new(&program);
    cmd.args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            format!(
                "Не удалось запустить stdio MCP «{program}»: программа не найдена в PATH. Установите Node.js/нужный CLI или укажите полный путь до исполняемого файла."
            )
        } else {
            format!("Не удалось запустить stdio MCP «{program}»: {e}")
        }
    })?;

    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Не удалось открыть stdin для stdio MCP".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Не удалось открыть stdout для stdio MCP".to_string())?;

    let init_req = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "mwai", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    let init_notif = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized"
    });

    let wire = format!("{init_req}\n{init_notif}\n{second_request}\n");
    stdin
        .write_all(wire.as_bytes())
        .await
        .map_err(|e| format!("Ошибка записи в stdin MCP: {e}"))?;
    let _ = stdin.flush().await;

    let mut reader = BufReader::new(stdout);
    let mut init_resp: Option<serde_json::Value> = None;
    let mut second_resp: Option<serde_json::Value> = None;

    let read_fut = async {
        let mut line = String::new();
        for _ in 0..80 {
            line.clear();
            let n = reader.read_line(&mut line).await.unwrap_or(0);
            if n == 0 {
                break;
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(line.trim()) {
                match val.get("id").and_then(|v| v.as_i64()) {
                    Some(1) => init_resp = Some(val),
                    Some(2) => {
                        second_resp = Some(val);
                        break;
                    }
                    _ => {}
                }
            }
        }
    };

    let _ = tokio::time::timeout(Duration::from_secs(15), read_fut).await;
    let _ = child.kill().await;

    let init_val = init_resp.ok_or_else(|| "Таймаут ответа initialize от stdio MCP".to_string())?;
    let second_val =
        second_resp.ok_or_else(|| "Таймаут ответа на запрос инструментов от stdio MCP".to_string())?;
    Ok((init_val, second_val))
}

#[cfg(not(target_os = "android"))]
async fn probe_stdio_mcp(server: &McpServerConfig) -> McpProbeResult {
    let list_req = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });
    match run_stdio_exchange(server, list_req).await {
        Ok((init_val, list_val)) => McpProbeResult {
            server_id: server.id.clone(),
            ok: true,
            server_name: init_val
                .pointer("/result/serverInfo/name")
                .and_then(|v| v.as_str())
                .map(ToString::to_string),
            protocol_version: init_val
                .pointer("/result/protocolVersion")
                .and_then(|v| v.as_str())
                .map(ToString::to_string),
            tools: extract_tools_from_jsonrpc(&list_val),
            error: None,
        },
        Err(err) => McpProbeResult {
            server_id: server.id.clone(),
            ok: false,
            server_name: None,
            protocol_version: None,
            tools: Vec::new(),
            error: Some(err),
        },
    }
}

#[cfg(target_os = "android")]
async fn probe_stdio_mcp(server: &McpServerConfig) -> McpProbeResult {
    McpProbeResult {
        server_id: server.id.clone(),
        ok: false,
        server_name: None,
        protocol_version: None,
        tools: Vec::new(),
        error: Some("Локальный stdio MCP доступен только на ПК; на Android используйте HTTP/SSE".to_string()),
    }
}

#[cfg(not(target_os = "android"))]
async fn call_stdio_mcp(
    server: &McpServerConfig,
    tool_name: &str,
    arguments: serde_json::Value,
) -> McpCallResult {
    let call_req = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": arguments
        }
    });
    match run_stdio_exchange(server, call_req).await {
        Ok((_, call_val)) => extract_call_output(&call_val),
        Err(err) => McpCallResult {
            ok: false,
            output: err,
            is_error: true,
        },
    }
}

#[cfg(target_os = "android")]
async fn call_stdio_mcp(
    _server: &McpServerConfig,
    _tool_name: &str,
    _arguments: serde_json::Value,
) -> McpCallResult {
    McpCallResult {
        ok: false,
        output: "Локальный stdio MCP доступен только на ПК; на Android используйте HTTP/SSE".to_string(),
        is_error: true,
    }
}

pub async fn probe_mcp_server(server: &McpServerConfig) -> McpProbeResult {
    match server.transport {
        McpTransport::HttpSse => probe_http_mcp(server).await,
        McpTransport::Stdio => probe_stdio_mcp(server).await,
    }
}

pub async fn call_mcp_tool(
    server: &McpServerConfig,
    tool_name: &str,
    arguments: serde_json::Value,
) -> McpCallResult {
    match server.transport {
        McpTransport::HttpSse => call_http_mcp(server, tool_name, arguments).await,
        McpTransport::Stdio => call_stdio_mcp(server, tool_name, arguments).await,
    }
}

pub fn default_mcp_servers() -> Vec<McpServerConfig> {
    vec![
        McpServerConfig {
            id: "mcp-1".to_string(),
            name: "Local Docs MCP".to_string(),
            transport: McpTransport::HttpSse,
            target: "http://127.0.0.1:8787/mcp".to_string(),
            args: Vec::new(),
            enabled: false,
            learned_notes: Some("Пример внешнего HTTP/SSE MCP-сервера для поиска по локальной документации (не встроен в mwai — требует запущенного сервера на порту 8787).".to_string()),
            auth_token: None,
            auto_learn: Some(true),
            rules: Vec::new(),
        },
        McpServerConfig {
            id: "mcp-2".to_string(),
            name: "Filesystem Analyzer (stdio)".to_string(),
            transport: McpTransport::Stdio,
            target: "npx -y @modelcontextprotocol/server-filesystem".to_string(),
            args: Vec::new(),
            enabled: false,
            learned_notes: Some("Пример внешнего stdio MCP-сервера для анализа файлов (не встроен в mwai — работает на ПК и требует установленный Node.js / npx).".to_string()),
            auth_token: None,
            auto_learn: Some(true),
            rules: Vec::new(),
        },
    ]
}
