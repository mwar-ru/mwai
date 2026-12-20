use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlashCommandDef {
    pub command: String,
    pub description: String,
    pub run_on_startup: bool,
    pub shell_script: Option<String>,
}

pub fn builtin_slash_commands() -> Vec<SlashCommandDef> {
    vec![
        SlashCommandDef { command: "/help".into(), description: "Показать список доступных команд".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/compact".into(), description: "Сжать контекст текущего диалога".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/clear".into(), description: "Очистить активную ленту".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/status".into(), description: "Показать статус провайдеров, параллельных слотов и Keep-Awake".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/model".into(), description: "Переключить активную модель".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/think".into(), description: "Задать уровень reasoning_effort".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/auto".into(), description: "Режим агента Auto".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/plan".into(), description: "Режим агента Plan (только чтение)".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/build".into(), description: "Режим агента Build (полные права)".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/project".into(), description: "Выбрать или переключить папку проекта".into(), run_on_startup: false, shell_script: None },
        SlashCommandDef { command: "/remote".into(), description: "Управление Remote Host / Client".into(), run_on_startup: false, shell_script: None },
    ]
}
