use crate::app_state::AgentPolicy;
use crate::project;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GuardrailTrigger {
    TruncatedToolCall,
    IntentNudge,
    HallucinationGuard,
    SelfCheckGuard,
    ReasoningLoopDetector,
    StreamErrorRetry,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentStepRecord {
    pub step_number: u32,
    pub issue_label: Option<String>,
    pub system_trigger: Option<String>,
    pub in_context: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentToolExecutionResult {
    pub status: String, // "ok" | "blocked" | "error"
    pub tool_name: String,
    pub summary: String,
    pub output: String,
}

/// Enforces `Auto` / `Plan` / `Build` policy rules:
/// in `Plan` mode, mutating file, git write, and shell commands are strictly blocked.
pub fn is_tool_allowed(policy: AgentPolicy, tool_name: &str) -> bool {
    if policy != AgentPolicy::Plan {
        return true;
    }

    !matches!(
        tool_name,
        "project_write_file"
            | "project_edit_file"
            | "project_delete_file"
            | "project_run_command"
            | "git_commit"
            | "git_push"
            | "git_restore"
            | "git_repair_state"
    )
}

fn arg_str<'a>(args: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for key in keys {
        if let Some(s) = args.get(*key).and_then(|v| v.as_str()) {
            return Some(s);
        }
    }
    None
}

fn truncate_output(text: String, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text;
    }
    let head: String = text.chars().take(max_chars).collect();
    format!("{head}\n… [вывод обрезан до {max_chars} символов]")
}

/// Dispatches a sandboxed Agent tool call inside the active project root.
pub fn execute_project_tool(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
) -> AgentToolExecutionResult {
    let normalized = tool_name.trim();
    if !is_tool_allowed(policy, normalized) {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("Заблокировано политикой Plan (только чтение): {normalized}"),
            output: "Переключите политику агента в Auto или Build, чтобы выполнять изменения файлов.".to_string(),
        };
    }

    match normalized {
        "project_list_files" => match project::list_project_files_sandboxed(root_path, 300) {
            Ok(entries) => {
                let count = entries.len();
                let preview = entries
                    .iter()
                    .take(200)
                    .map(|e| format!("{} {}", if e.kind == "dir" { "[dir]" } else { "[file]" }, e.path))
                    .collect::<Vec<_>>()
                    .join("\n");
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Получено записей проекта: {count}"),
                    output: truncate_output(preview, 8000),
                }
            }
            Err(err) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: normalized.to_string(),
                summary: "Ошибка чтения списка файлов".to_string(),
                output: err,
            },
        },
        "project_read_file" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"relative/file.rs\"}".to_string(),
                };
            };
            match project::read_project_file_sandboxed(root_path, path) {
                Ok(content) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Прочитан файл {path} ({} байт)", content.len()),
                    output: truncate_output(content, 12000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка чтения {path}"),
                    output: err,
                },
            }
        }
        "project_search_text" => {
            let Some(query) = arg_str(args, &["query", "pattern", "text"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр query".to_string(),
                    output: "Ожидается {\"query\": \"search_term\"}".to_string(),
                };
            };
            let max_results = args
                .get("max_results")
                .and_then(|v| v.as_u64())
                .map(|n| n as usize)
                .unwrap_or(50);
            match project::search_project_text_sandboxed(root_path, query, max_results) {
                Ok(hits) => {
                    let count = hits.len();
                    let body = if hits.is_empty() {
                        format!("Совпадений для «{query}» не найдено.")
                    } else {
                        hits.iter()
                            .map(|h| format!("{}:{}: {}", h.path, h.line, h.text))
                            .collect::<Vec<_>>()
                            .join("\n")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("Поиск «{query}»: найдено {count}"),
                        output: truncate_output(body, 8000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка поиска «{query}»"),
                    output: err,
                },
            }
        }
        "project_write_file" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"...\", \"content\": \"...\"}".to_string(),
                };
            };
            let content = arg_str(args, &["content", "text"]).unwrap_or("");
            match project::write_project_file_sandboxed(root_path, path, content) {
                Ok(()) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Записан файл {path} ({} байт)", content.len()),
                    output: format!("Файл {path} успешно сохранён."),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка записи {path}"),
                    output: err,
                },
            }
        }
        "project_edit_file" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"...\", \"old_text\": \"...\", \"new_text\": \"...\"}".to_string(),
                };
            };
            let Some(old_text) = arg_str(args, &["old_text", "search", "target"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр old_text".to_string(),
                    output: "Укажите точный фрагмент для замены.".to_string(),
                };
            };
            let new_text = arg_str(args, &["new_text", "replacement"]).unwrap_or("");
            match project::edit_project_file_sandboxed(root_path, path, old_text, new_text) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: msg.clone(),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка редактирования {path}"),
                    output: err,
                },
            }
        }
        "project_delete_file" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"relative/file\"}".to_string(),
                };
            };
            match project::delete_project_file_sandboxed(root_path, path) {
                Ok(()) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Удалён файл {path}"),
                    output: format!("Файл {path} удалён из проекта."),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка удаления {path}"),
                    output: err,
                },
            }
        }
        "git_status" => match project::get_git_status_summary(root_path, git_dir_override) {
            Ok(summary) => AgentToolExecutionResult {
                status: "ok".to_string(),
                tool_name: normalized.to_string(),
                summary: format!(
                    "git status: ветка {} ({})",
                    summary.branch,
                    if summary.clean { "чисто" } else { "есть изменения" }
                ),
                output: truncate_output(summary.raw, 6000),
            },
            Err(err) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: normalized.to_string(),
                summary: "Ошибка git status".to_string(),
                output: err,
            },
        },
        other => AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: other.to_string(),
            summary: format!("Неизвестный инструмент: {other}"),
            output: "Доступные инструменты: project_list_files, project_read_file, project_search_text, project_write_file, project_edit_file, project_delete_file, git_status, project_run_command".to_string(),
        },
    }
}

/// Async dispatcher supporting both sandboxed file/git tools and opt-in `project_run_command`.
pub async fn execute_project_tool_async(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    allow_local_shell: bool,
    shell_approved: bool,
) -> AgentToolExecutionResult {
    let normalized = tool_name.trim();
    if normalized == "web_search" {
        let Some(query) = arg_str(args, &["query", "q", "text"]) else {
            return AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: normalized.to_string(),
                summary: "Не указан параметр query".to_string(),
                output: "Ожидается {\"query\": \"поисковый запрос\"}".to_string(),
            };
        };
        let max_results = args
            .get("max_results")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize)
            .unwrap_or(5);
        return match crate::llm::search::search_web_live(query, max_results).await {
            Ok(res) => {
                let count = res.hits.len();
                let body = if res.hits.is_empty() {
                    format!("Совпадений для «{query}» не найдено.")
                } else {
                    res.hits
                        .iter()
                        .enumerate()
                        .map(|(i, h)| format!("{}. {} ({})\n   {}", i + 1, h.title, h.url, h.snippet))
                        .collect::<Vec<_>>()
                        .join("\n")
                };
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Веб-поиск ({}): найдено {count}", res.engine),
                    output: truncate_output(body, 8000),
                }
            }
            Err(err) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: normalized.to_string(),
                summary: format!("Ошибка веб-поиска «{query}»"),
                output: err,
            },
        };
    }
    if normalized != "project_run_command" {
        return execute_project_tool(root_path, git_dir_override, policy, normalized, args);
    }

    if !is_tool_allowed(policy, normalized) {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: "Заблокировано политикой Plan (только чтение): project_run_command".to_string(),
            output: "Переключите политику агента в Auto или Build, чтобы выполнять shell-команды.".to_string(),
        };
    }

    if !allow_local_shell {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: "Локальный shell для агента отключён (opt-in)".to_string(),
            output: "Включите «Локальный shell (opt-in)» в Настройках → Инструменты.".to_string(),
        };
    }

    let Some(command) = arg_str(args, &["command", "cmd", "script"]) else {
        return AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: normalized.to_string(),
            summary: "Не указан параметр command".to_string(),
            output: "Ожидается {\"command\": \"cargo check\"}".to_string(),
        };
    };

    if project::requires_boundary_approval(command) && !shell_approved {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("RepoBoundaryLock требует подтверждения для `{command}`"),
            output: "Команда содержит потенциально разрушительную операцию и требует явного одобрения пользователя.".to_string(),
        };
    }

    let timeout_secs = args
        .get("timeout_secs")
        .and_then(|v| v.as_u64())
        .unwrap_or(60);

    match project::pty::run_oneshot_shell_command(root_path, command, timeout_secs).await {
        Ok(out) => {
            let status = if out.timed_out || out.exit_code != 0 {
                "error"
            } else {
                "ok"
            };
            let summary = if out.timed_out {
                format!("Таймаут команды `{command}`")
            } else {
                format!("`{command}` → exit {}", out.exit_code)
            };
            let body = if out.combined.trim().is_empty() {
                format!("Команда завершилась с кодом {}", out.exit_code)
            } else {
                truncate_output(out.combined, 8000)
            };
            AgentToolExecutionResult {
                status: status.to_string(),
                tool_name: normalized.to_string(),
                summary,
                output: body,
            }
        }
        Err(err) => AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("Ошибка выполнения `{command}`"),
            output: err,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_plan_mode_blocks_mutating_tools() {
        let base = std::env::temp_dir().join(format!("mwai_agent_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&base).unwrap();
        let root_str = base.to_string_lossy().to_string();

        let blocked = execute_project_tool(
            &root_str,
            None,
            AgentPolicy::Plan,
            "project_write_file",
            &serde_json::json!({ "path": "x.txt", "content": "nope" }),
        );
        assert_eq!(blocked.status, "blocked");
        assert!(!base.join("x.txt").exists());

        let allowed = execute_project_tool(
            &root_str,
            None,
            AgentPolicy::Auto,
            "project_write_file",
            &serde_json::json!({ "path": "x.txt", "content": "hello" }),
        );
        assert_eq!(allowed.status, "ok");

        let read = execute_project_tool(
            &root_str,
            None,
            AgentPolicy::Plan,
            "project_read_file",
            &serde_json::json!({ "path": "x.txt" }),
        );
        assert_eq!(read.status, "ok");
        assert_eq!(read.output, "hello");

        let _ = std::fs::remove_dir_all(&base);
    }
}
