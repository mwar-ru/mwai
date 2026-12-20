use crate::llm::concurrency::ConcurrencyManager;
use crate::llm::vendors::default_providers;
use crate::system::KeepAwakeCoordinator;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    pub thinking: Option<String>,
    pub in_context: bool,
    pub temporary_context: bool,
    pub is_system_trigger: bool,
    pub step_number: Option<u32>,
    pub step_issue_label: Option<String>,
    pub created_at: DateTime<Utc>,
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
    pub git_dir_override: Option<String>,
    pub policy: AgentPolicy,
    pub has_agents_md: bool,
    pub preview_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceSnapshot {
    pub mode: AppMode,
    pub chats_dir: String,
    pub chats: Vec<ChatSession>,
    pub projects: Vec<ProjectEntry>,
    pub providers: Vec<ProviderConfig>,
    pub active_requests: usize,
    pub keep_awake_enabled: bool,
    pub keep_awake_active: bool,
    pub is_desktop: bool,
}

pub struct AppState {
    pub mode: AppMode,
    pub chats_dir: PathBuf,
    pub chats: Vec<ChatSession>,
    pub projects: Vec<ProjectEntry>,
    pub providers: Vec<ProviderConfig>,
    pub concurrency: ConcurrencyManager,
    pub keep_awake: KeepAwakeCoordinator,
}

impl AppState {
    pub fn load_or_default() -> Self {
        let base_dir = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("mwai");
        let chats_dir = base_dir.join("chats");
        let _ = fs::create_dir_all(&chats_dir);

        let now = Utc::now();
        let initial_chat = ChatSession {
            id: "chat-default".to_string(),
            title: "Новый чат".to_string(),
            auto_titled: true,
            system_prompt: String::new(),
            storage_file: chats_dir.join("chat-default.json").to_string_lossy().into_owned(),
            created_at: now,
            updated_at: now,
            messages: Vec::new(),
        };

        Self {
            mode: AppMode::Chat,
            chats_dir,
            chats: vec![initial_chat],
            projects: Vec::new(),
            providers: default_providers(),
            concurrency: ConcurrencyManager::new(),
            keep_awake: KeepAwakeCoordinator::new(true),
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
            Ok(())
        } else {
            Err(format!("Chat not found: {chat_id}"))
        }
    }

    pub fn upsert_provider(&mut self, provider: ProviderConfig) {
        if let Some(existing) = self.providers.iter_mut().find(|p| p.id == provider.id) {
            *existing = provider;
        } else {
            self.providers.push(provider);
        }
    }

    pub fn set_keep_awake_enabled(&mut self, enabled: bool) {
        self.keep_awake.set_enabled(enabled, self.concurrency.total_active());
    }

    fn persist_chat(&self, chat: &ChatSession) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.chats_dir);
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
            active_requests: self.concurrency.total_active(),
            keep_awake_enabled: self.keep_awake.is_enabled(),
            keep_awake_active: self.keep_awake.is_active(),
            is_desktop: cfg!(not(target_os = "android")),
        }
    }
}
