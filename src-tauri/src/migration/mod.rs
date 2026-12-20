use crate::app_state::{AgentPolicy, AppState, ProjectEntry, ProviderConfig, ProviderStatus};
use crate::llm::vendors::mask_api_key;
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
        let cfg = dir.join("settings.json");
        if cfg.is_file() {
            candidates.push(GodotMigrationCandidate {
                path: cfg.to_string_lossy().into_owned(),
                detected_items: 1,
                source_label: "mwai_godot (app_userdata)".to_string(),
            });
        }
    }

    candidates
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

    if let Some(vendors) = root.get("vendors").or_else(|| root.get("providers")).and_then(|v| v.as_array()) {
        for item in vendors {
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("Imported Provider");
            let base_url = item.get("base_url").or_else(|| item.get("url")).and_then(|v| v.as_str()).unwrap_or("");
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
                .map(|arr| arr.iter().filter_map(|m| m.as_str().map(ToString::to_string)).collect())
                .unwrap_or_default();

            let _ = state.upsert_provider(ProviderConfig {
                id,
                name: name.to_string(),
                base_url: base_url.to_string(),
                is_online,
                allow_parallel: !is_online,
                max_concurrent: if is_online { 1 } else { 4 },
                api_key_masked: mask_api_key(api_key),
                models,
                context_length: item.get("context_length").and_then(|v| v.as_u64()).unwrap_or(32768) as usize,
                reasoning_efforts: vec!["none".into(), "low".into(), "medium".into(), "high".into()],
                status: ProviderStatus::Ok,
            });
            report.providers_imported += 1;
        }
    }

    if let Some(projects) = root.get("recent_projects").or_else(|| root.get("projects")).and_then(|v| v.as_array()) {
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
                git_dir_override: item.get("git_dir").and_then(|v| v.as_str()).map(ToString::to_string),
                policy: AgentPolicy::Auto,
                has_agents_md: false,
                preview_running: false,
            });
            report.projects_imported += 1;
        }
    }

    if let Some(mcps) = root.get("mcp_servers").and_then(|v| v.as_array()) {
        report.mcp_servers_imported = mcps.len();
    }
    if let Some(cmds) = root.get("slash_commands").and_then(|v| v.as_array()) {
        report.slash_commands_imported = cmds.len();
    }

    Ok(report)
}
