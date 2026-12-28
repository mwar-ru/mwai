use serde::{Deserialize, Serialize};

fn default_category() -> String {
    "custom".to_string()
}

fn default_execution_mode() -> String {
    "background".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlashCommandDef {
    pub command: String,
    pub description: String,
    #[serde(default = "default_category")]
    pub category: String,
    #[serde(default)]
    pub run_on_startup: bool,
    #[serde(default, alias = "available_to_agent")]
    pub agent_available: bool,
    #[serde(default)]
    pub agent_access_mode: Option<String>,
    #[serde(default = "default_execution_mode")]
    pub execution_mode: String,
    #[serde(default, alias = "shell_script")]
    pub script: Option<String>,
}

pub fn builtin_slash_commands() -> Vec<SlashCommandDef> {
    vec![
        SlashCommandDef { command: "/help".into(), description: "Показать список доступных команд".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/compact".into(), description: "Сжать контекст текущего диалога".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/clear".into(), description: "Очистить активную ленту".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/status".into(), description: "Показать статус провайдеров, параллельных слотов и Keep-Awake".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/model".into(), description: "Переключить активную модель (/model <имя>)".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/think".into(), description: "Задать уровень reasoning_effort (/think low|medium|high)".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/search".into(), description: "Выполнить живой веб-поиск (/search <запрос>)".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/mcp".into(), description: "Показать активные MCP-серверы и их инструменты".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/auto".into(), description: "Режим агента Auto".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/plan".into(), description: "Режим агента Plan (только чтение)".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/build".into(), description: "Режим агента Build (полные права)".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/project".into(), description: "Выбрать или переключить папку проекта".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
        SlashCommandDef { command: "/remote".into(), description: "Управление Remote Host / Client".into(), category: "builtin".into(), run_on_startup: false, agent_available: false, agent_access_mode: None, execution_mode: default_execution_mode(), script: None },
    ]
}
