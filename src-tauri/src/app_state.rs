use crate::llm::concurrency::ConcurrencyManager;
use crate::llm::vendors::{default_providers, mask_api_key};
use crate::mcp::{default_mcp_servers, McpServerConfig};
use crate::slash::{builtin_slash_commands, SlashCommandDef};
use crate::system::{KeepAwakeCoordinator, KeepAwakeMode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppMode {
    Chat,
    Agent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentPolicy {
    Auto,
    Plan,
    Build,
    Watch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderStatus {
    Ok,
    Limit,
    Unavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub is_online: bool,
    pub allow_parallel: bool,
    pub max_concurrent: usize,
    pub api_key_masked: Option<String>,
    pub models: Vec<String>,
    pub context_length: usize,
    pub reasoning_efforts: Vec<String>,
    pub status: ProviderStatus,
    #[serde(default)]
    pub protocol: Option<String>,
    #[serde(default)]
    pub auth_header: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedToolCall {
    pub id: String,
    pub tool_name: String,
    pub timestamp: String,
    pub status: String,
    pub summary: String,
    pub args_preview: String,
    #[serde(default)]
    pub args_text: Option<String>,
    #[serde(default)]
    pub output_text: Option<String>,
    #[serde(default)]
    pub duration_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedAttachment {
    pub id: String,
    pub name: String,
    pub size_bytes: u64,
    pub kind: String,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub preview_text: Option<String>,
    #[serde(default)]
    pub text_content: Option<String>,
    #[serde(default)]
    pub duration_sec: Option<f64>,
    #[serde(default)]
    pub media_cache_key: Option<String>,
    #[serde(default)]
    pub disk_path: Option<String>,
    #[serde(default)]
    pub source_disk_path: Option<String>,
    #[serde(default)]
    pub allow_original_edit: bool,
    #[serde(default)]
    pub edited_in_place: bool,
    #[serde(default)]
    pub original_backup_media_id: Option<String>,
    #[serde(default)]
    pub change_summary: Option<String>,
    #[serde(default)]
    pub diff_text: Option<String>,
    #[serde(default)]
    pub skip_binary_for_llm: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedSystemEvent {
    pub id: String,
    pub timestamp: String,
    pub summary: String,
    pub content: String,
    #[serde(default)]
    pub tone: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub run_id: Option<String>,
    #[serde(default)]
    pub version_tag: Option<String>,
    #[serde(default)]
    pub checked_count: Option<u32>,
    #[serde(default)]
    pub last_checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub raw_content: Option<String>,
    pub thinking: Option<String>,
    pub in_context: bool,
    pub temporary_context: bool,
    pub is_system_trigger: bool,
    pub step_number: Option<u32>,
    pub step_issue_label: Option<String>,
    pub created_at: DateTime<Utc>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub tokens_used: Option<u64>,
    #[serde(default)]
    pub tok_per_sec: Option<f64>,
    #[serde(default)]
    pub system_trigger_summary: Option<String>,
    #[serde(default)]
    pub system_events: Option<Vec<PersistedSystemEvent>>,
    #[serde(default)]
    pub system_event_group_key: Option<String>,
    #[serde(default)]
    pub system_event_tone: Option<String>,
    #[serde(default)]
    pub source_device: Option<String>,
    #[serde(default)]
    pub tool_calls: Option<Vec<PersistedToolCall>>,
    #[serde(default)]
    pub attachments: Option<Vec<PersistedAttachment>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatSession {
    pub id: String,
    pub title: String,
    pub auto_titled: bool,
    pub system_prompt: String,
    pub storage_file: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub messages: Vec<ChatMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectEntry {
    pub id: String,
    pub name: String,
    pub root_path: String,
    #[serde(default)]
    pub remote_repo: Option<String>,
    #[serde(default)]
    pub git_connection_id: Option<String>,
    #[serde(default)]
    pub extra_remote_targets: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub description: Option<String>,
    pub git_dir_override: Option<String>,
    pub policy: AgentPolicy,
    pub has_agents_md: bool,
    pub preview_running: bool,
    #[serde(default)]
    pub cross_access: Option<serde_json::Value>,
    #[serde(default)]
    pub messages: Vec<ChatMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceSnapshot {
    pub mode: AppMode,
    pub chats_dir: String,
    pub chats: Vec<ChatSession>,
    pub projects: Vec<ProjectEntry>,
    pub providers: Vec<ProviderConfig>,
    pub mcp_servers: Vec<McpServerConfig>,
    pub slash_commands: Vec<SlashCommandDef>,
    pub active_requests: usize,
    pub keep_awake_enabled: bool,
    pub keep_awake_mode: KeepAwakeMode,
    pub keep_awake_mode_saved: Option<KeepAwakeMode>,
    pub keep_awake_active: bool,
    pub minimize_to_tray: bool,
    pub autostart_enabled: bool,
    pub is_desktop: bool,
    #[serde(default)]
    pub project_plans: HashMap<String, serde_json::Value>,
    #[serde(default)]
    pub self_learning_rules: Vec<serde_json::Value>,
    #[serde(default)]
    pub pending_approvals: HashMap<String, Vec<serde_json::Value>>,
    #[serde(default)]
    pub pty_tails: HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivedMessagesPage {
    pub messages: Vec<ChatMessage>,
    pub total_archived: usize,
    pub remaining: usize,
}

fn sanitize_storage_id(raw: &str, fallback: &str) -> String {
    let safe: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe.is_empty() {
        fallback.to_string()
    } else {
        safe
    }
}

fn copy_json_dir_if_missing(src_dir: &std::path::Path, dest_dir: &std::path::Path) {
    if !src_dir.is_dir() {
        return;
    }
    let _ = fs::create_dir_all(dest_dir);
    if let Ok(entries) = fs::read_dir(src_dir) {
        for entry in entries.flatten() {
            let src_path = entry.path();
            if src_path.is_file() && src_path.extension().and_then(|e| e.to_str()) == Some("json") {
                if let Some(name) = src_path.file_name() {
                    let dest_path = dest_dir.join(name);
                    if !dest_path.exists() {
                        let _ = fs::copy(&src_path, &dest_path);
                    }
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedDesktopPrefs {
    #[serde(default = "default_true")]
    minimize_to_tray: bool,
    #[serde(default)]
    autostart_enabled: bool,
    #[serde(default)]
    chats_dir: Option<String>,
    #[serde(default)]
    keep_awake_mode: Option<KeepAwakeMode>,
}

fn resolve_persisted_chats_dir(raw: Option<&str>) -> Option<PathBuf> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.starts_with("<AppData>") {
        return None;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let bytes = trimmed.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return None;
        }
    }
    Some(PathBuf::from(trimmed))
}

fn default_true() -> bool {
    true
}

pub struct AppState {
    pub mode: AppMode,
    pub data_dir: PathBuf,
    pub chats_dir: PathBuf,
    pub chats: Vec<ChatSession>,
    pub projects: Vec<ProjectEntry>,
    pub providers: Vec<ProviderConfig>,
    pub mcp_servers: Vec<McpServerConfig>,
    pub slash_commands: Vec<SlashCommandDef>,
    secrets: HashMap<String, String>,
    pub concurrency: ConcurrencyManager,
    pub keep_awake: KeepAwakeCoordinator,
    pub keep_awake_mode: Option<KeepAwakeMode>,
    pub minimize_to_tray: bool,
    pub autostart_enabled: bool,
    pub project_plans: HashMap<String, serde_json::Value>,
    pub self_learning_rules: Vec<serde_json::Value>,
    pub pending_approvals: HashMap<String, Vec<serde_json::Value>>,
    pub pty_tails: HashMap<String, Vec<String>>,
    /// Explicitly user-authorized external attachment paths that tools may edit in-place.
    pub authorized_attachment_paths: HashSet<PathBuf>,
    /// Explicitly user-configured read-only external reference folders (templates, docs).
    pub authorized_reference_folders: HashSet<PathBuf>,
}

impl AppState {
    pub fn load_or_default() -> Self {
        let base_dir = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("mwai");
        Self::load_with_base_dir(base_dir)
    }

    pub fn load_with_base_dir(base_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&base_dir);

        let prefs_path = base_dir.join("settings.json");
        let prefs: PersistedDesktopPrefs = fs::read_to_string(&prefs_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(PersistedDesktopPrefs {
                minimize_to_tray: true,
                autostart_enabled: false,
                chats_dir: None,
                keep_awake_mode: None,
            });

        let chats_dir = resolve_persisted_chats_dir(prefs.chats_dir.as_deref())
            .filter(|dir| fs::create_dir_all(dir).is_ok())
            .unwrap_or_else(|| base_dir.join("chats"));
        let _ = fs::create_dir_all(&chats_dir);

        let secrets_path = base_dir.join("secrets.json");
        let secrets: HashMap<String, String> = fs::read_to_string(&secrets_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let providers_path = base_dir.join("providers.json");
        let mut providers: Vec<ProviderConfig> = fs::read_to_string(&providers_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .filter(|v: &Vec<ProviderConfig>| !v.is_empty())
            .unwrap_or_else(default_providers);

        for prov in &mut providers {
            prov.api_key_masked = secrets.get(&prov.id).and_then(|k| mask_api_key(k));
        }

        let mut chats: Vec<ChatSession> = Vec::new();
        if let Ok(entries) = fs::read_dir(&chats_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Ok(raw) = fs::read_to_string(&path) {
                        if let Ok(session) = serde_json::from_str::<ChatSession>(&raw) {
                            chats.push(session);
                        }
                    }
                }
            }
        }
        chats.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));

        if chats.is_empty() {
            let now = Utc::now();
            chats.push(ChatSession {
                id: "chat-default".to_string(),
                title: "Новый чат".to_string(),
                auto_titled: true,
                system_prompt: String::new(),
                storage_file: chats_dir
                    .join("chat-default.json")
                    .to_string_lossy()
                    .into_owned(),
                created_at: now,
                updated_at: now,
                messages: Vec::new(),
            });
        }

        let legacy_project_chats_dir = base_dir.join("project_chats");
        let shared_project_chats_dir = chats_dir.join("projects");
        let _ = fs::create_dir_all(&shared_project_chats_dir);
        let _ = fs::create_dir_all(chats_dir.join("archive"));
        copy_json_dir_if_missing(&legacy_project_chats_dir, &shared_project_chats_dir);

        let projects_path = base_dir.join("projects.json");
        let mut projects: Vec<ProjectEntry> = fs::read_to_string(&projects_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        for proj in &mut projects {
            let safe_id = sanitize_storage_id(&proj.id, "");
            if safe_id.is_empty() {
                continue;
            }
            let shared_path = shared_project_chats_dir.join(format!("{safe_id}.json"));
            let legacy_path = legacy_project_chats_dir.join(format!("{safe_id}.json"));
            let chat_path = if shared_path.is_file() {
                shared_path
            } else {
                legacy_path
            };
            if let Ok(raw) = fs::read_to_string(&chat_path) {
                if let Ok(msgs) = serde_json::from_str::<Vec<ChatMessage>>(&raw) {
                    proj.messages = msgs;
                }
            }
        }

        let mcp_path = base_dir.join("mcp_servers.json");
        let mcp_servers: Vec<McpServerConfig> = fs::read_to_string(&mcp_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(default_mcp_servers);

        let slash_path = base_dir.join("slash_commands.json");
        let slash_commands: Vec<SlashCommandDef> = fs::read_to_string(&slash_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .filter(|v: &Vec<SlashCommandDef>| !v.is_empty())
            .unwrap_or_else(builtin_slash_commands);

        let autostart_enabled = if cfg!(not(target_os = "android")) {
            crate::system::is_autostart_enabled()
        } else {
            false
        };

        let plans_path = base_dir.join("project_plans.json");
        let project_plans: HashMap<String, serde_json::Value> = fs::read_to_string(&plans_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let rules_path = base_dir.join("self_learning.json");
        let self_learning_rules: Vec<serde_json::Value> = fs::read_to_string(&rules_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        Self {
            mode: AppMode::Chat,
            data_dir: base_dir,
            chats_dir,
            chats,
            projects,
            providers,
            mcp_servers,
            slash_commands,
            secrets,
            concurrency: ConcurrencyManager::new(),
            keep_awake: KeepAwakeCoordinator::new(prefs.keep_awake_mode.unwrap_or_default()),
            keep_awake_mode: prefs.keep_awake_mode,
            minimize_to_tray: prefs.minimize_to_tray,
            autostart_enabled,
            project_plans,
            self_learning_rules,
            pending_approvals: HashMap::new(),
            pty_tails: HashMap::new(),
            authorized_attachment_paths: HashSet::new(),
            authorized_reference_folders: HashSet::new(),
        }
    }

    pub fn create_chat(
        &mut self,
        title: Option<String>,
        system_prompt: Option<String>,
    ) -> Result<ChatSession, String> {
        let id = format!("chat-{}", Uuid::new_v4());
        let file_path = self.chats_dir.join(format!("{id}.json"));
        let now = Utc::now();
        let clean_title = title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| "Новый чат".to_string());

        let chat = ChatSession {
            id,
            title: clean_title,
            auto_titled: true,
            system_prompt: system_prompt.unwrap_or_default(),
            storage_file: file_path.to_string_lossy().into_owned(),
            created_at: now,
            updated_at: now,
            messages: Vec::new(),
        };

        self.persist_chat(&chat)?;
        self.chats.insert(0, chat.clone());
        Ok(chat)
    }

    pub fn update_chat(
        &mut self,
        chat_id: &str,
        title: Option<String>,
        system_prompt: Option<String>,
    ) -> Result<ChatSession, String> {
        let chat = self
            .chats
            .iter_mut()
            .find(|c| c.id == chat_id)
            .ok_or_else(|| format!("Chat not found: {chat_id}"))?;

        if let Some(t) = title {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                chat.title = trimmed.to_string();
                chat.auto_titled = false;
            }
        }
        if let Some(prompt) = system_prompt {
            chat.system_prompt = prompt;
        }
        chat.updated_at = Utc::now();
        let cloned = chat.clone();
        self.persist_chat(&cloned)?;
        Ok(cloned)
    }

    pub fn delete_chat(&mut self, chat_id: &str) -> Result<(), String> {
        if let Some(pos) = self.chats.iter().position(|c| c.id == chat_id) {
            let removed = self.chats.remove(pos);
            let path = PathBuf::from(&removed.storage_file);
            if path.exists() {
                let _ = fs::remove_file(path);
            }
            let archive_path = self.archive_file("chat", chat_id);
            if archive_path.exists() {
                let _ = fs::remove_file(archive_path);
            }
            let _ = self.delete_scope_media_cache("chat", chat_id, None);
            Ok(())
        } else {
            Err(format!("Chat not found: {chat_id}"))
        }
    }

    pub fn save_chat_session(&mut self, mut chat: ChatSession) -> Result<ChatSession, String> {
        let safe_id: String = chat
            .id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        let effective_id = if safe_id.is_empty() {
            format!("chat-{}", Uuid::new_v4())
        } else {
            safe_id
        };
        if chat.id.trim().is_empty() {
            chat.id = effective_id.clone();
        }
        let storage_path = std::path::Path::new(&chat.storage_file);
        let inside_chats_dir = storage_path.is_absolute()
            && !chat.storage_file.contains("<AppData>")
            && storage_path.starts_with(&self.chats_dir);
        if !inside_chats_dir {
            chat.storage_file = self
                .chats_dir
                .join(format!("{effective_id}.json"))
                .to_string_lossy()
                .into_owned();
        }
        if let Some(earliest_msg_ts) = chat.messages.iter().map(|m| m.created_at).min() {
            if earliest_msg_ts < chat.created_at {
                chat.created_at = earliest_msg_ts;
            }
        }
        if let Some(latest_msg_ts) = chat.messages.iter().map(|m| m.created_at).max() {
            if latest_msg_ts > chat.updated_at {
                chat.updated_at = latest_msg_ts;
            }
        }
        self.persist_chat(&chat)?;
        if let Some(existing) = self.chats.iter_mut().find(|c| c.id == chat.id) {
            *existing = chat.clone();
        } else {
            self.chats.insert(0, chat.clone());
        }
        Ok(chat)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_project(
        &mut self,
        name: String,
        root_path: String,
        git_dir_override: Option<String>,
        remote_repo: Option<String>,
        initial_policy: Option<AgentPolicy>,
        cross_access: Option<serde_json::Value>,
        git_connection_id: Option<String>,
        extra_remote_targets: Option<Vec<serde_json::Value>>,
    ) -> Result<ProjectEntry, String> {
        let trimmed_root = root_path.trim().to_string();
        let trimmed_remote = remote_repo
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let is_manager = cross_access
            .as_ref()
            .and_then(|v| v.get("isManagerMode"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        if trimmed_root.is_empty() && trimmed_remote.is_none() && !is_manager {
            return Err("Укажите папку проекта или удалённый репозиторий (для режима Watch).".to_string());
        }
        if !trimmed_root.is_empty() {
            if let Some(existing) = self.projects.iter().find(|p| p.root_path == trimmed_root) {
                return Ok(existing.clone());
            }
        } else if let Some(ref rem) = trimmed_remote {
            if let Some(existing) = self
                .projects
                .iter()
                .find(|p| p.root_path.is_empty() && p.remote_repo.as_deref() == Some(rem.as_str()))
            {
                return Ok(existing.clone());
            }
        }

        let has_agents_md = !trimmed_root.is_empty()
            && std::path::Path::new(&trimmed_root).join("AGENTS.md").is_file();
        let clean_name = if name.trim().is_empty() {
            if !trimmed_root.is_empty() {
                PathBuf::from(&trimmed_root)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "Project".to_string())
            } else {
                trimmed_remote
                    .as_deref()
                    .and_then(|r| r.rsplit('/').next())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Watch Project")
                    .to_string()
            }
        } else {
            name.trim().to_string()
        };
        let policy = initial_policy.unwrap_or_else(|| {
            if trimmed_root.is_empty() && !is_manager {
                AgentPolicy::Watch
            } else {
                AgentPolicy::Auto
            }
        });
        let entry = ProjectEntry {
            id: format!("proj-{}", Uuid::new_v4()),
            name: clean_name,
            root_path: trimmed_root,
            remote_repo: trimmed_remote,
            git_connection_id: git_connection_id
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            extra_remote_targets: extra_remote_targets.filter(|v| !v.is_empty()),
            description: None,
            git_dir_override: git_dir_override.filter(|s| !s.trim().is_empty()),
            policy,
            has_agents_md,
            preview_running: false,
            cross_access,
            messages: Vec::new(),
        };
        self.projects.insert(0, entry.clone());
        self.save_projects()?;
        Ok(entry)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_project(
        &mut self,
        project_id: &str,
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
        let existing_idx = self.projects.iter().position(|p| p.id == project_id);
        let idx = match existing_idx {
            Some(i) => i,
            None => {
                let resolved_name = name
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Project")
                    .to_string();
                let resolved_root = root_path
                    .as_deref()
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string();
                let has_agents = !resolved_root.is_empty()
                    && std::path::Path::new(&resolved_root).join("AGENTS.md").is_file();
                let entry = ProjectEntry {
                    id: project_id.to_string(),
                    name: resolved_name,
                    root_path: resolved_root,
                    remote_repo: remote_repo
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    git_connection_id: git_connection_id
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    extra_remote_targets: extra_remote_targets
                        .clone()
                        .filter(|v| !v.is_empty()),
                    description: description
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    git_dir_override: git_dir_override
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    policy: policy.unwrap_or(AgentPolicy::Auto),
                    has_agents_md: has_agents,
                    preview_running: false,
                    cross_access: cross_access.clone(),
                    messages: Vec::new(),
                };
                self.projects.insert(0, entry);
                0
            }
        };

        let proj = &mut self.projects[idx];

        if let Some(n) = name {
            let trimmed = n.trim();
            if !trimmed.is_empty() {
                proj.name = trimmed.to_string();
            }
        }
        if let Some(rp) = root_path {
            let trimmed = rp.trim().to_string();
            proj.has_agents_md = !trimmed.is_empty()
                && std::path::Path::new(&trimmed).join("AGENTS.md").is_file();
            proj.root_path = trimmed;
        }
        if let Some(gd) = git_dir_override {
            let trimmed = gd.trim().to_string();
            proj.git_dir_override = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        if let Some(rr) = remote_repo {
            let trimmed = rr.trim().to_string();
            proj.remote_repo = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        if let Some(desc) = description {
            let trimmed = desc.trim().to_string();
            proj.description = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        if let Some(pol) = policy {
            proj.policy = pol;
        }
        if let Some(ca) = cross_access {
            proj.cross_access = Some(ca);
        }
        if let Some(cid) = git_connection_id {
            let trimmed = cid.trim().to_string();
            proj.git_connection_id = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        if let Some(targets) = extra_remote_targets {
            proj.extra_remote_targets = if targets.is_empty() {
                None
            } else {
                Some(targets)
            };
        }
        let cloned = proj.clone();
        self.save_projects()?;
        Ok(cloned)
    }

    fn project_chat_file(&self, project_id: &str) -> PathBuf {
        let safe_id = sanitize_storage_id(project_id, "default");
        let dir = self.chats_dir.join("projects");
        let _ = fs::create_dir_all(&dir);
        dir.join(format!("{safe_id}.json"))
    }

    fn legacy_project_chat_file(&self, project_id: &str) -> PathBuf {
        let safe_id = sanitize_storage_id(project_id, "default");
        self.data_dir
            .join("project_chats")
            .join(format!("{safe_id}.json"))
    }

    fn archive_file(&self, scope_type: &str, scope_id: &str) -> PathBuf {
        let safe_scope = if scope_type.eq_ignore_ascii_case("agent") {
            "agent"
        } else {
            "chat"
        };
        let safe_id = sanitize_storage_id(scope_id, "default");
        let dir = self.chats_dir.join("archive");
        let _ = fs::create_dir_all(&dir);
        dir.join(format!("{safe_scope}_{safe_id}.json"))
    }

    fn load_archive_vec(&self, scope_type: &str, scope_id: &str) -> Vec<ChatMessage> {
        let path = self.archive_file(scope_type, scope_id);
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<ChatMessage>>(&raw).ok())
            .unwrap_or_default()
    }

    pub fn archive_scope_messages(
        &self,
        scope_type: &str,
        scope_id: &str,
        new_messages: Vec<ChatMessage>,
    ) -> Result<usize, String> {
        if new_messages.is_empty() {
            return Ok(self.get_archived_scope_count(scope_type, scope_id));
        }
        let mut by_id: HashMap<String, ChatMessage> = self
            .load_archive_vec(scope_type, scope_id)
            .into_iter()
            .map(|m| (m.id.clone(), m))
            .collect();
        for msg in new_messages {
            by_id.entry(msg.id.clone()).or_insert(msg);
        }
        let mut combined: Vec<ChatMessage> = by_id.into_values().collect();
        combined.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
        let total = combined.len();
        let path = self.archive_file(scope_type, scope_id);
        let serialized = serde_json::to_string_pretty(&combined).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())?;
        Ok(total)
    }

    pub fn load_archived_scope_messages(
        &self,
        scope_type: &str,
        scope_id: &str,
        before_count: Option<usize>,
        limit: Option<usize>,
    ) -> Result<ArchivedMessagesPage, String> {
        let all = self.load_archive_vec(scope_type, scope_id);
        let total_archived = all.len();
        let already_loaded = before_count.unwrap_or(0).min(total_archived);
        let end = total_archived.saturating_sub(already_loaded);
        let page_size = limit.unwrap_or(40).clamp(1, 200);
        let start = end.saturating_sub(page_size);
        let messages = all[start..end].to_vec();
        Ok(ArchivedMessagesPage {
            messages,
            total_archived,
            remaining: start,
        })
    }

    pub fn get_archived_scope_count(&self, scope_type: &str, scope_id: &str) -> usize {
        self.load_archive_vec(scope_type, scope_id).len()
    }

    pub fn save_project_messages(
        &mut self,
        project_id: &str,
        messages: Vec<ChatMessage>,
    ) -> Result<usize, String> {
        let count = messages.len();
        if let Some(proj) = self.projects.iter_mut().find(|p| p.id == project_id) {
            proj.messages = messages.clone();
        }
        let path = self.project_chat_file(project_id);
        let serialized = serde_json::to_string_pretty(&messages).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())?;
        Ok(count)
    }

    pub fn set_project_policy(&mut self, project_id: &str, policy: AgentPolicy) -> Result<(), String> {
        if let Some(proj) = self.projects.iter_mut().find(|p| p.id == project_id) {
            proj.policy = policy;
        }
        self.save_projects()
    }

    pub fn remove_project(&mut self, project_id: &str) -> Result<(), String> {
        self.projects.retain(|p| p.id != project_id);
        let chat_path = self.project_chat_file(project_id);
        if chat_path.exists() {
            let _ = fs::remove_file(chat_path);
        }
        let legacy_path = self.legacy_project_chat_file(project_id);
        if legacy_path.exists() {
            let _ = fs::remove_file(legacy_path);
        }
        let archive_path = self.archive_file("agent", project_id);
        if archive_path.exists() {
            let _ = fs::remove_file(archive_path);
        }
        let _ = self.delete_scope_media_cache("agent", project_id, None);
        self.save_projects()
    }

    fn normalize_media_scope_folder(scope_type: &str, scope_id: &str) -> String {
        let safe_scope = if scope_type.eq_ignore_ascii_case("agent") {
            "agent"
        } else {
            "chat"
        };
        let safe_id = sanitize_storage_id(scope_id, "default");
        format!("{safe_scope}_{safe_id}")
    }

    fn sanitize_media_filename(cache_key: &str) -> Result<String, String> {
        let clean = cache_key.trim();
        if clean.is_empty()
            || clean.contains('/')
            || clean.contains('\\')
            || clean.contains("..")
        {
            return Err("Некорректное имя файла медиа-кэша".to_string());
        }
        let safe: String = clean
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
            .collect();
        if safe.is_empty() || safe.starts_with('.') {
            return Err("Некорректное имя файла медиа-кэша".to_string());
        }
        Ok(safe)
    }

    fn local_media_scope_dir(&self, scope_type: &str, scope_id: &str) -> PathBuf {
        self.data_dir
            .join("media_cache")
            .join(Self::normalize_media_scope_folder(scope_type, scope_id))
    }

    fn history_media_scope_dir(
        &self,
        scope_type: &str,
        scope_id: &str,
        custom_history_dir: Option<&str>,
    ) -> PathBuf {
        let folder = Self::normalize_media_scope_folder(scope_type, scope_id);
        if let Some(custom) = custom_history_dir
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.contains("<AppData>"))
        {
            return PathBuf::from(custom).join("_media").join(folder);
        }
        if scope_type.eq_ignore_ascii_case("agent") {
            self.chats_dir.join("projects").join("_media").join(folder)
        } else {
            self.chats_dir.join("_media").join(folder)
        }
    }

    pub fn resolve_attachment_files_dirs(
        &self,
        scope_type: &str,
        scope_id: &str,
        save_to_history_folder: bool,
        custom_history_dir: Option<&str>,
    ) -> (PathBuf, Option<PathBuf>) {
        let local_files_dir = self.local_media_scope_dir(scope_type, scope_id).join("files");
        if save_to_history_folder {
            let hist_files_dir = self
                .history_media_scope_dir(scope_type, scope_id, custom_history_dir)
                .join("files");
            (hist_files_dir, Some(local_files_dir))
        } else {
            (local_files_dir, None)
        }
    }

    pub fn save_media_cache_item(
        &self,
        scope_type: &str,
        scope_id: &str,
        cache_key: &str,
        data_base64: &str,
        save_to_history_folder: bool,
        custom_history_dir: Option<&str>,
    ) -> Result<(), String> {
        use base64::Engine as _;
        let safe_name = Self::sanitize_media_filename(cache_key)?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data_base64.trim())
            .map_err(|e| format!("Ошибка декодирования base64 медиа: {e}"))?;

        let local_dir = self.local_media_scope_dir(scope_type, scope_id);
        fs::create_dir_all(&local_dir)
            .map_err(|e| format!("Не удалось создать папку локального кэша медиа: {e}"))?;
        fs::write(local_dir.join(&safe_name), &bytes)
            .map_err(|e| format!("Не удалось записать локальный кэш медиа: {e}"))?;

        if save_to_history_folder {
            let hist_dir = self.history_media_scope_dir(scope_type, scope_id, custom_history_dir);
            if fs::create_dir_all(&hist_dir).is_ok() {
                let _ = fs::write(hist_dir.join(&safe_name), &bytes);
            }
        }
        Ok(())
    }

    pub fn load_media_cache_item(
        &self,
        scope_type: &str,
        scope_id: &str,
        cache_key: &str,
        custom_history_dir: Option<&str>,
    ) -> Result<Option<String>, String> {
        use base64::Engine as _;
        let safe_name = Self::sanitize_media_filename(cache_key)?;
        let local_path = self.local_media_scope_dir(scope_type, scope_id).join(&safe_name);
        if let Ok(bytes) = fs::read(&local_path) {
            return Ok(Some(base64::engine::general_purpose::STANDARD.encode(bytes)));
        }
        let hist_path = self
            .history_media_scope_dir(scope_type, scope_id, custom_history_dir)
            .join(&safe_name);
        if let Ok(bytes) = fs::read(&hist_path) {
            return Ok(Some(base64::engine::general_purpose::STANDARD.encode(bytes)));
        }
        let default_hist_path = self
            .history_media_scope_dir(scope_type, scope_id, None)
            .join(&safe_name);
        if default_hist_path != hist_path {
            if let Ok(bytes) = fs::read(&default_hist_path) {
                return Ok(Some(base64::engine::general_purpose::STANDARD.encode(bytes)));
            }
        }
        Ok(None)
    }

    fn prune_media_dir(dir: &std::path::Path, keep_set: &std::collections::HashSet<String>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut remaining = 0usize;
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                remaining += 1;
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if !keep_set.contains(&name) {
                let _ = fs::remove_file(&path);
            } else {
                remaining += 1;
            }
        }
        if remaining == 0 {
            let _ = fs::remove_dir(dir);
        }
    }

    pub fn prune_scope_media_cache(
        &self,
        scope_type: &str,
        scope_id: &str,
        keep_keys: &[String],
        custom_history_dir: Option<&str>,
    ) -> Result<(), String> {
        let keep_set: std::collections::HashSet<String> = keep_keys
            .iter()
            .filter_map(|k| Self::sanitize_media_filename(k).ok())
            .collect();
        let local_dir = self.local_media_scope_dir(scope_type, scope_id);
        Self::prune_media_dir(&local_dir, &keep_set);
        let hist_dir = self.history_media_scope_dir(scope_type, scope_id, custom_history_dir);
        Self::prune_media_dir(&hist_dir, &keep_set);
        let default_hist_dir = self.history_media_scope_dir(scope_type, scope_id, None);
        if default_hist_dir != hist_dir {
            Self::prune_media_dir(&default_hist_dir, &keep_set);
        }
        Ok(())
    }

    pub fn delete_scope_media_cache(
        &self,
        scope_type: &str,
        scope_id: &str,
        custom_history_dir: Option<&str>,
    ) -> Result<(), String> {
        let local_dir = self.local_media_scope_dir(scope_type, scope_id);
        if local_dir.exists() {
            let _ = fs::remove_dir_all(&local_dir);
        }
        let hist_dir = self.history_media_scope_dir(scope_type, scope_id, custom_history_dir);
        if hist_dir.exists() {
            let _ = fs::remove_dir_all(&hist_dir);
        }
        let default_hist_dir = self.history_media_scope_dir(scope_type, scope_id, None);
        if default_hist_dir != hist_dir && default_hist_dir.exists() {
            let _ = fs::remove_dir_all(&default_hist_dir);
        }
        Ok(())
    }

    pub fn copy_scope_media_cache(
        &self,
        from_scope_type: &str,
        from_scope_id: &str,
        to_scope_type: &str,
        to_scope_id: &str,
        cache_keys: &[String],
        save_to_history_folder: bool,
        from_custom_history_dir: Option<&str>,
        to_custom_history_dir: Option<&str>,
    ) -> Result<usize, String> {
        let mut copied = 0usize;
        for key in cache_keys {
            if let Ok(Some(b64)) =
                self.load_media_cache_item(from_scope_type, from_scope_id, key, from_custom_history_dir)
            {
                if self
                    .save_media_cache_item(
                        to_scope_type,
                        to_scope_id,
                        key,
                        &b64,
                        save_to_history_folder,
                        to_custom_history_dir,
                    )
                    .is_ok()
                {
                    copied += 1;
                }
            }
        }
        Ok(copied)
    }

    pub fn save_projects(&self) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("projects.json");
        let serialized = serde_json::to_string_pretty(&self.projects).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn upsert_provider(&mut self, mut provider: ProviderConfig) -> Result<(), String> {
        provider.api_key_masked = self.secrets.get(&provider.id).and_then(|k| mask_api_key(k));
        if let Some(existing) = self.providers.iter_mut().find(|p| p.id == provider.id) {
            *existing = provider;
        } else {
            self.providers.push(provider);
        }
        self.save_providers()
    }

    pub fn delete_provider(&mut self, provider_id: &str) -> Result<(), String> {
        self.providers.retain(|p| p.id != provider_id);
        self.secrets.remove(provider_id);
        self.save_providers()?;
        self.save_secrets()
    }

    pub fn set_provider_api_key(
        &mut self,
        provider_id: &str,
        raw_key: &str,
    ) -> Result<Option<String>, String> {
        let trimmed = raw_key.trim();
        let masked = if trimmed.is_empty() {
            self.secrets.remove(provider_id);
            None
        } else {
            self.secrets.insert(provider_id.to_string(), trimmed.to_string());
            mask_api_key(trimmed)
        };
        if let Some(prov) = self.providers.iter_mut().find(|p| p.id == provider_id) {
            prov.api_key_masked = masked.clone();
        }
        self.save_secrets()?;
        self.save_providers()?;
        Ok(masked)
    }

    pub fn get_provider_api_key(&self, provider_id: &str) -> Option<String> {
        self.secrets
            .get(provider_id)
            .cloned()
            .filter(|k| !k.trim().is_empty())
    }

    pub fn set_keep_awake_enabled(&mut self, enabled: bool) {
        let next_mode = if enabled {
            KeepAwakeMode::Model
        } else {
            KeepAwakeMode::Off
        };
        self.keep_awake
            .set_enabled(enabled, self.concurrency.total_active());
        if self.keep_awake_mode != Some(next_mode) {
            self.keep_awake_mode = Some(next_mode);
            let _ = self.save_desktop_prefs();
        }
    }

    pub fn sync_keep_awake_state(
        &mut self,
        mode: KeepAwakeMode,
        active_watch_project_ids: Vec<String>,
    ) -> Result<bool, String> {
        self.keep_awake.set_mode(mode);
        self.keep_awake
            .set_watch_projects(active_watch_project_ids);
        self.keep_awake.sync(self.concurrency.total_active());
        if self.keep_awake_mode != Some(mode) {
            self.keep_awake_mode = Some(mode);
            self.save_desktop_prefs()?;
        }
        Ok(self.keep_awake.is_active())
    }

    pub fn set_minimize_to_tray(&mut self, enabled: bool) -> Result<(), String> {
        self.minimize_to_tray = enabled;
        self.save_desktop_prefs()
    }

    pub fn set_autostart_enabled(&mut self, enabled: bool) -> Result<(), String> {
        self.autostart_enabled = enabled;
        self.save_desktop_prefs()
    }

    fn save_desktop_prefs(&self) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("settings.json");
        let prefs = PersistedDesktopPrefs {
            minimize_to_tray: self.minimize_to_tray,
            autostart_enabled: self.autostart_enabled,
            chats_dir: Some(self.chats_dir.to_string_lossy().into_owned()),
            keep_awake_mode: self.keep_awake_mode,
        };
        let serialized = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn set_chats_dir(&mut self, new_dir: &str) -> Result<(String, Vec<ChatSession>), String> {
        let trimmed = new_dir.trim();
        let target_dir = if trimmed.is_empty() || trimmed.starts_with("<AppData>") {
            self.data_dir.join("chats")
        } else {
            resolve_persisted_chats_dir(Some(trimmed))
                .ok_or_else(|| format!("Несовместимый путь папки чатов: {trimmed}"))?
        };

        fs::create_dir_all(&target_dir).map_err(|e| {
            format!(
                "Не удалось открыть или создать папку чатов «{}»: {e}",
                target_dir.display()
            )
        })?;

        let target_projects_dir = target_dir.join("projects");
        let target_archive_dir = target_dir.join("archive");
        let _ = fs::create_dir_all(&target_projects_dir);
        let _ = fs::create_dir_all(&target_archive_dir);

        if target_dir != self.chats_dir {
            // Migrate existing chats into the target folder if they are not already present there
            for chat in &self.chats {
                if chat.messages.is_empty() && chat.id == "chat-default" {
                    continue;
                }
                let safe_id = sanitize_storage_id(&chat.id, "");
                if safe_id.is_empty() {
                    continue;
                }
                let dest = target_dir.join(format!("{safe_id}.json"));
                if !dest.exists() {
                    let mut migrated = chat.clone();
                    migrated.storage_file = dest.to_string_lossy().into_owned();
                    if let Ok(serialized) = serde_json::to_string_pretty(&migrated) {
                        let _ = fs::write(&dest, serialized);
                    }
                }
            }
            copy_json_dir_if_missing(&self.chats_dir.join("projects"), &target_projects_dir);
            copy_json_dir_if_missing(&self.data_dir.join("project_chats"), &target_projects_dir);
            copy_json_dir_if_missing(&self.chats_dir.join("archive"), &target_archive_dir);
        }

        // Load all chat sessions present in the selected directory
        let mut by_id: HashMap<String, ChatSession> = HashMap::new();
        if let Ok(entries) = fs::read_dir(&target_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Ok(raw) = fs::read_to_string(&path) {
                        if let Ok(mut session) = serde_json::from_str::<ChatSession>(&raw) {
                            session.storage_file = path.to_string_lossy().into_owned();
                            let replace = by_id
                                .get(&session.id)
                                .map(|cur| session.updated_at > cur.updated_at)
                                .unwrap_or(true);
                            if replace {
                                by_id.insert(session.id.clone(), session);
                            }
                        }
                    }
                }
            }
        }

        // Reload project histories from the shared chats_dir/projects folder (fallback legacy)
        for proj in &mut self.projects {
            let safe_id = sanitize_storage_id(&proj.id, "");
            if safe_id.is_empty() {
                continue;
            }
            let shared_path = target_projects_dir.join(format!("{safe_id}.json"));
            let legacy_path = self.data_dir.join("project_chats").join(format!("{safe_id}.json"));
            let chat_path = if shared_path.is_file() {
                shared_path
            } else {
                legacy_path
            };
            if let Ok(raw) = fs::read_to_string(&chat_path) {
                if let Ok(msgs) = serde_json::from_str::<Vec<ChatMessage>>(&raw) {
                    proj.messages = msgs;
                }
            }
        }

        let mut next_chats: Vec<ChatSession> = by_id.into_values().collect();
        next_chats.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        if next_chats.is_empty() {
            let now = Utc::now();
            next_chats.push(ChatSession {
                id: "chat-default".to_string(),
                title: "Новый чат".to_string(),
                auto_titled: true,
                system_prompt: String::new(),
                storage_file: target_dir
                    .join("chat-default.json")
                    .to_string_lossy()
                    .into_owned(),
                created_at: now,
                updated_at: now,
                messages: Vec::new(),
            });
        }

        self.chats_dir = target_dir.clone();
        self.chats = next_chats.clone();
        self.save_desktop_prefs()?;
        Ok((target_dir.to_string_lossy().into_owned(), next_chats))
    }

    pub fn save_providers(&self) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir)
            .map_err(|e| format!("Не удалось создать папку данных {}: {e}", self.data_dir.display()))?;
        let path = self.data_dir.join("providers.json");
        let serialized = serde_json::to_string_pretty(&self.providers).map_err(|e| e.to_string())?;
        fs::write(&path, serialized)
            .map_err(|e| format!("Не удалось сохранить {}: {e}", path.display()))
    }

    fn save_secrets(&self) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir)
            .map_err(|e| format!("Не удалось создать папку данных {}: {e}", self.data_dir.display()))?;
        let path = self.data_dir.join("secrets.json");
        let serialized = serde_json::to_string_pretty(&self.secrets).map_err(|e| e.to_string())?;
        fs::write(&path, serialized)
            .map_err(|e| format!("Не удалось сохранить {}: {e}", path.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o600);
                let _ = fs::set_permissions(&path, perms);
            }
        }
        Ok(())
    }

    pub fn upsert_mcp_server(&mut self, server: McpServerConfig) -> Result<(), String> {
        if let Some(existing) = self.mcp_servers.iter_mut().find(|m| m.id == server.id) {
            *existing = server;
        } else {
            self.mcp_servers.push(server);
        }
        self.save_mcp_servers()
    }

    pub fn delete_mcp_server(&mut self, mcp_id: &str) -> Result<(), String> {
        self.mcp_servers.retain(|m| m.id != mcp_id);
        self.save_mcp_servers()
    }

    pub fn save_mcp_servers(&self) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("mcp_servers.json");
        let serialized = serde_json::to_string_pretty(&self.mcp_servers).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn save_slash_commands(&mut self, commands: Vec<SlashCommandDef>) -> Result<(), String> {
        self.slash_commands = commands;
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("slash_commands.json");
        let serialized = serde_json::to_string_pretty(&self.slash_commands).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn save_project_plan(
        &mut self,
        project_id: &str,
        plan: Option<serde_json::Value>,
    ) -> Result<(), String> {
        match plan {
            Some(val) if !val.is_null() => {
                self.project_plans.insert(project_id.to_string(), val);
            }
            _ => {
                self.project_plans.remove(project_id);
            }
        }
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("project_plans.json");
        let serialized =
            serde_json::to_string_pretty(&self.project_plans).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn append_plan_comment(
        &mut self,
        project_id: &str,
        step_id: Option<String>,
        text: &str,
    ) -> Result<serde_json::Value, String> {
        let clean = text.trim();
        if clean.is_empty() {
            return Err("Комментарий не может быть пустым".to_string());
        }
        let now_iso = Utc::now().to_rfc3339();
        let comment = serde_json::json!({
            "id": format!("cmt-remote-{}", Uuid::new_v4().simple()),
            "author": "user",
            "stepId": step_id,
            "text": clean,
            "createdAt": now_iso,
            "acknowledged": false,
        });
        let entry = self
            .project_plans
            .entry(project_id.to_string())
            .or_insert_with(|| {
                serde_json::json!({
                    "id": format!("plan-{}", Uuid::new_v4().simple()),
                    "title": "План (из Remote Host)",
                    "goal": clean,
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "steps": [],
                    "comments": [],
                })
            });
        if let Some(obj) = entry.as_object_mut() {
            obj.insert("updatedAt".to_string(), serde_json::json!(now_iso));
            let comments_val = obj
                .entry("comments".to_string())
                .or_insert_with(|| serde_json::json!([]));
            if let Some(arr) = comments_val.as_array_mut() {
                arr.push(comment.clone());
            }
        }
        let updated_plan = entry.clone();
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("project_plans.json");
        let serialized =
            serde_json::to_string_pretty(&self.project_plans).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())?;
        Ok(updated_plan)
    }

    pub fn save_self_learning_rules(
        &mut self,
        rules: Vec<serde_json::Value>,
    ) -> Result<(), String> {
        self.self_learning_rules = rules;
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("self_learning.json");
        let serialized =
            serde_json::to_string_pretty(&self.self_learning_rules).map_err(|e| e.to_string())?;
        fs::write(&path, serialized).map_err(|e| e.to_string())
    }

    pub fn sync_project_runtime(
        &mut self,
        project_id: &str,
        approvals: Option<Vec<serde_json::Value>>,
        pty_lines: Option<Vec<String>>,
    ) {
        if let Some(list) = approvals {
            self.pending_approvals.insert(project_id.to_string(), list);
        }
        if let Some(lines) = pty_lines {
            let start = lines.len().saturating_sub(120);
            self.pty_tails
                .insert(project_id.to_string(), lines[start..].to_vec());
        }
    }

    pub fn resolve_project_approval(
        &mut self,
        project_id: &str,
        approval_id: &str,
        approved: bool,
    ) -> Result<(), String> {
        let next_status = if approved { "approved" } else { "rejected" };
        let Some(list) = self.pending_approvals.get_mut(project_id) else {
            return Err(format!("Нет активных запросов одобрения для проекта {project_id}"));
        };
        let mut found = false;
        for item in list.iter_mut() {
            if item.get("id").and_then(|v| v.as_str()) == Some(approval_id) {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("status".to_string(), serde_json::json!(next_status));
                    found = true;
                }
            }
        }
        if !found {
            return Err(format!("Запрос одобрения не найден: {approval_id}"));
        }
        Ok(())
    }

    fn persist_chat(&self, chat: &ChatSession) -> Result<(), String> {
        fs::create_dir_all(&self.chats_dir)
            .map_err(|e| format!("Не удалось создать папку чатов {}: {e}", self.chats_dir.display()))?;
        if let Some(parent) = std::path::Path::new(&chat.storage_file).parent() {
            let _ = fs::create_dir_all(parent);
        }
        let serialized = serde_json::to_string_pretty(chat).map_err(|e| e.to_string())?;
        fs::write(&chat.storage_file, serialized).map_err(|e| e.to_string())
    }

    pub fn snapshot(&self) -> WorkspaceSnapshot {
        WorkspaceSnapshot {
            mode: self.mode,
            chats_dir: self.chats_dir.to_string_lossy().into_owned(),
            chats: self.chats.clone(),
            projects: self.projects.clone(),
            providers: self.providers.clone(),
            mcp_servers: self.mcp_servers.clone(),
            slash_commands: self.slash_commands.clone(),
            active_requests: self.concurrency.total_active(),
            keep_awake_enabled: self.keep_awake.is_enabled(),
            keep_awake_mode: self.keep_awake.mode(),
            keep_awake_mode_saved: self.keep_awake_mode,
            keep_awake_active: self.keep_awake.is_active(),
            minimize_to_tray: self.minimize_to_tray,
            autostart_enabled: self.autostart_enabled,
            is_desktop: cfg!(not(target_os = "android")),
            project_plans: self.project_plans.clone(),
            self_learning_rules: self.self_learning_rules.clone(),
            pending_approvals: self.pending_approvals.clone(),
            pty_tails: self.pty_tails.clone(),
        }
    }
}
