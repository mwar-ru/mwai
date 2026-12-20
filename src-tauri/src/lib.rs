pub mod agent;
pub mod app_state;
pub mod llm;
pub mod logging;
pub mod mcp;
pub mod migration;
pub mod project;
pub mod remote;
pub mod slash;
pub mod system;
pub mod updater;

use app_state::{AppMode, AppState, ChatSession, ProviderConfig, WorkspaceSnapshot};
use migration::{GodotImportReport, GodotMigrationCandidate};
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

pub type SharedState = Arc<RwLock<AppState>>;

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
    guard.upsert_provider(provider);
    Ok(guard.snapshot())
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
async fn detect_godot_migration() -> Result<Vec<GodotMigrationCandidate>, String> {
    Ok(migration::detect_mwai_godot_configs())
}

#[tauri::command]
async fn import_godot_config(
    state: State<'_, SharedState>,
    raw_json: String,
) -> Result<GodotImportReport, String> {
    let mut guard = state.write().await;
    migration::import_from_json(&mut guard, &raw_json)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::init_tracing();
    let app_state = Arc::new(RwLock::new(AppState::load_or_default()));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            get_workspace_snapshot,
            set_app_mode,
            create_chat_session,
            update_chat_session,
            delete_chat_session,
            upsert_provider,
            set_keep_awake_enabled,
            detect_godot_migration,
            import_godot_config,
        ])
        .run(tauri::generate_context!())
        .expect("error while running mwai tauri application");
}
