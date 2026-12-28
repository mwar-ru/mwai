use crate::app_state::{AgentPolicy, AppState, ProjectEntry, ProviderConfig, ProviderStatus};
use crate::llm::vendors::mask_api_key;
use crate::mcp::{McpServerConfig, McpTransport};
use crate::slash::SlashCommandDef;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GodotMigrationCandidate {
    pub path: String,
    pub detected_items: usize,
    pub source_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GodotImportReport {
    pub providers_imported: usize,
    pub projects_imported: usize,
    pub mcp_servers_imported: usize,
    pub slash_commands_imported: usize,
    pub warnings: Vec<String>,
}

/// Scans standard OS user data directories for legacy `mwai_godot` configuration files
/// without hardcoding any user-specific path.
pub fn detect_mwai_godot_configs() -> Vec<GodotMigrationCandidate> {
    let mut candidates = Vec::new();
    let mut search_roots: Vec<PathBuf> = Vec::new();

    if let Some(roaming) = dirs::data_dir() {
        search_roots.push(roaming.join("Godot").join("app_userdata").join("mwai"));
        search_roots.push(roaming.join("Godot").join("app_userdata").join("mwai_godot"));
    }
    if let Some(local) = dirs::data_local_dir() {
        search_roots.push(local.join("mwai_godot"));
    }

    for dir in search_roots {
        for filename in ["settings.json", "config.json"] {
            let cfg = dir.join(filename);
            if cfg.is_file() {
                let detected_items = std::fs::read_to_string(&cfg)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                    .map(|val| {
                        let v_cnt = val
                            .get("vendors")
                            .or_else(|| val.get("providers"))
                            .and_then(|v| v.as_array())
                            .map(|a| a.len())
                            .unwrap_or(0);
                        let p_cnt = val
                            .get("recent_projects")
                            .or_else(|| val.get("projects"))
                            .and_then(|v| v.as_array())
                            .map(|a| a.len())
                            .unwrap_or(0);
                        (v_cnt + p_cnt).max(1)
                    })
                    .unwrap_or(1);

                candidates.push(GodotMigrationCandidate {
                    path: cfg.to_string_lossy().into_owned(),
                    detected_items,
                    source_label: format!("mwai_godot ({filename})"),
                });
            }
        }
    }

    candidates
}

pub fn read_godot_config_file(path: &str) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Путь к файлу конфигурации пуст".to_string());
    }
    let meta = std::fs::metadata(trimmed)
        .map_err(|e| format!("Файл конфигурации не найден ({trimmed}): {e}"))?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err("Файл конфигурации превышает 2 МБ".to_string());
    }
    std::fs::read_to_string(trimmed).map_err(|e| format!("Не удалось прочитать файл: {e}"))
}

/// Imports supported providers, projects, MCP endpoints, and slash commands from a legacy
/// `mwai_godot` JSON configuration payload while discarding deprecated RPG/quest fields.
pub fn import_from_json(state: &mut AppState, raw_json: &str) -> Result<GodotImportReport, String> {
    let root: serde_json::Value =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid JSON: {e}"))?;

    let mut report = GodotImportReport {
        providers_imported: 0,
        projects_imported: 0,
        mcp_servers_imported: 0,
        slash_commands_imported: 0,
        warnings: Vec::new(),
    };

    if root.get("quest").is_some() || root.get("sandbox").is_some() {
        report.warnings.push(
            "Игровые разделы (quest / sandbox) пропущены согласно архитектуре mwai.".to_string(),
        );
    }

    if let Some(vendors) = root
        .get("vendors")
        .or_else(|| root.get("providers"))
        .and_then(|v| v.as_array())
    {
        for item in vendors {
            let name = item
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Imported Provider");
            let base_url = item
                .get("base_url")
                .or_else(|| item.get("url"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if base_url.is_empty() {
                continue;
            }
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("imported-{}", Uuid::new_v4()));
            let is_online = !(base_url.contains("127.0.0.1") || base_url.contains("localhost"));
            let api_key = item.get("api_key").and_then(|v| v.as_str()).unwrap_or("");
            let models: Vec<String> = item
                .get("models")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.as_str().map(ToString::to_string))
                        .collect()
                })
                .unwrap_or_default();

            let _ = state.upsert_provider(ProviderConfig {
                id: id.clone(),
                name: name.to_string(),
                base_url: base_url.to_string(),
                is_online,
                allow_parallel: !is_online,
                max_concurrent: if is_online { 1 } else { 4 },
                api_key_masked: mask_api_key(api_key),
                models,
                context_length: item
                    .get("context_length")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(32768) as usize,
                reasoning_efforts: vec![
                    "none".into(),
                    "low".into(),
                    "medium".into(),
                    "high".into(),
                ],
                status: ProviderStatus::Ok,
                protocol: item
                    .get("protocol")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
                auth_header: item
                    .get("auth_header")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
            });
            if !api_key.trim().is_empty() {
                let _ = state.set_provider_api_key(&id, api_key);
            }
            report.providers_imported += 1;
        }
    }

    if let Some(projects) = root
        .get("recent_projects")
        .or_else(|| root.get("projects"))
        .and_then(|v| v.as_array())
    {
        for item in projects {
            let path_str = item
                .as_str()
                .or_else(|| item.get("path").and_then(|v| v.as_str()))
                .or_else(|| item.get("root_path").and_then(|v| v.as_str()))
                .unwrap_or("");
            if path_str.is_empty() {
                continue;
            }
            let already_exists = state.projects.iter().any(|p| p.root_path == path_str);
            if already_exists {
                continue;
            }
            let name = PathBuf::from(path_str)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Project".to_string());

            state.projects.push(ProjectEntry {
                id: format!("proj-{}", Uuid::new_v4()),
                name,
                root_path: path_str.to_string(),
                remote_repo: None,
                git_connection_id: None,
                extra_remote_targets: None,
                description: None,
                git_dir_override: item
                    .get("git_dir")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
                policy: AgentPolicy::Auto,
                has_agents_md: std::path::Path::new(path_str).join("AGENTS.md").is_file(),
                preview_running: false,
                cross_access: None,
                messages: Vec::new(),
            });
            report.projects_imported += 1;
        }
        if report.projects_imported > 0 {
            let _ = state.save_projects();
        }
    }

    if let Some(mcps) = root.get("mcp_servers").and_then(|v| v.as_array()) {
        for item in mcps {
            let name = item
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Imported MCP");
            let target = item
                .get("url")
                .or_else(|| item.get("target"))
                .or_else(|| item.get("command"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if target.trim().is_empty() {
                continue;
            }
            let transport_raw = item
                .get("transport")
                .and_then(|v| v.as_str())
                .unwrap_or("http_sse");
            let transport = if transport_raw.eq_ignore_ascii_case("stdio") {
                McpTransport::Stdio
            } else {
                McpTransport::HttpSse
            };
            let _ = state.upsert_mcp_server(McpServerConfig {
                id: format!("mcp-imp-{}", Uuid::new_v4()),
                name: name.to_string(),
                transport,
                target: target.trim().to_string(),
                args: Vec::new(),
                enabled: item.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true),
                learned_notes: item
                    .get("learned_notes")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
                auth_token: item
                    .get("auth_token")
                    .or_else(|| item.get("token"))
                    .or_else(|| item.get("api_key"))
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
                auto_learn: item.get("auto_learn").and_then(|v| v.as_bool()),
                rules: item
                    .get("rules")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default(),
            });
            report.mcp_servers_imported += 1;
        }
    }

    if let Some(cmds) = root.get("slash_commands").and_then(|v| v.as_array()) {
        let mut next_cmds = state.slash_commands.clone();
        for item in cmds {
            let raw_cmd = item.get("command").and_then(|v| v.as_str()).unwrap_or("");
            if raw_cmd.trim().is_empty() {
                continue;
            }
            let cmd = if raw_cmd.starts_with('/') {
                raw_cmd.trim().to_string()
            } else {
                format!("/{}", raw_cmd.trim())
            };
            if next_cmds.iter().any(|c| c.command.eq_ignore_ascii_case(&cmd)) {
                continue;
            }
            next_cmds.push(SlashCommandDef {
                command: cmd,
                description: item
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Импортированная команда")
                    .to_string(),
                category: "custom".to_string(),
                run_on_startup: item
                    .get("run_on_startup")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false),
                agent_available: item
                    .get("agent_available")
                    .or_else(|| item.get("available_to_agent"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false),
                agent_access_mode: item
                    .get("agent_access_mode")
                    .and_then(|v| v.as_str())
                    .filter(|s| *s == "off" || *s == "ask" || *s == "always")
                    .map(ToString::to_string),
                execution_mode: item
                    .get("execution_mode")
                    .and_then(|v| v.as_str())
                    .filter(|s| *s == "terminal" || *s == "background")
                    .unwrap_or("background")
                    .to_string(),
                script: item
                    .get("script")
                    .or_else(|| item.get("shell_script"))
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string),
            });
            report.slash_commands_imported += 1;
        }
        if report.slash_commands_imported > 0 {
            let _ = state.save_slash_commands(next_cmds);
        }
    }

    Ok(report)
}
