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

/// Enforces `Auto` / `Plan` / `Build` / `Watch` policy rules:
/// in `Plan` and `Watch` modes, mutating file, git write, and shell commands are strictly blocked.
pub fn is_tool_allowed(policy: AgentPolicy, tool_name: &str) -> bool {
    if policy != AgentPolicy::Plan && policy != AgentPolicy::Watch {
        return true;
    }

    !matches!(
        tool_name,
        "project_write_file"
            | "project_edit_file"
            | "project_multi_edit"
            | "project_delete_file"
            | "project_generate_svg"
            | "project_generate_image"
            | "project_generate_icon"
            | "project_generate_png"
            | "project_generate_ico"
            | "project_generate_audio"
            | "project_generate_wav"
            | "project_run_command"
            | "git_commit"
            | "git_tag"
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
    execute_project_tool_with_trust(root_path, git_dir_override, policy, tool_name, args, false)
}

pub fn execute_project_tool_with_trust(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    trusted_auto_release: bool,
) -> AgentToolExecutionResult {
    let normalized = tool_name.trim();
    if !is_tool_allowed(policy, normalized) {
        let mode_label = if policy == AgentPolicy::Watch {
            "Watch (Слежение — только чтение)"
        } else {
            "Plan (только чтение)"
        };
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("Заблокировано политикой {mode_label}: {normalized}"),
            output: "Переключите политику агента в Auto или Build, чтобы выполнять изменения файлов, Git-запись или shell-команды.".to_string(),
        };
    }

    match normalized {
        "project_list_files" => match project::list_project_files_sandboxed(root_path, 350) {
            Ok(entries) => {
                let count = entries.len();
                let preview = entries
                    .iter()
                    .take(220)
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
        "project_glob" => {
            let Some(pattern) = arg_str(args, &["pattern", "glob"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр pattern".to_string(),
                    output: "Ожидается {\"pattern\": \"**/*.ts\"}".to_string(),
                };
            };
            let max_results = args
                .get("max_results")
                .and_then(|v| v.as_u64())
                .map(|n| n as usize)
                .unwrap_or(100);
            match project::glob_project_files_sandboxed(root_path, pattern, max_results) {
                Ok(matches) => {
                    let count = matches.len();
                    let body = if matches.is_empty() {
                        format!("Файлов по шаблону «{pattern}» не найдено.")
                    } else {
                        matches.join("\n")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("Glob «{pattern}»: найдено {count}"),
                        output: truncate_output(body, 8000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка glob «{pattern}»"),
                    output: err,
                },
            }
        }
        "project_read_file" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"relative/file.rs\", \"offset\": 1, \"limit\": 200}".to_string(),
                };
            };
            let offset = args
                .get("offset")
                .or_else(|| args.get("start_line"))
                .and_then(|v| v.as_u64())
                .map(|n| n as usize);
            let limit = args
                .get("limit")
                .or_else(|| args.get("line_count"))
                .and_then(|v| v.as_u64())
                .map(|n| n as usize);
            match project::read_project_file_range_sandboxed(root_path, path, offset, limit) {
                Ok((content, from_line, to_line, total_lines)) => {
                    let summary = if offset.is_some() || limit.is_some() {
                        format!("Прочитан {path} (строки {from_line}–{to_line} из {total_lines})")
                    } else {
                        format!("Прочитан файл {path} ({} байт, {} строк)", content.len(), total_lines)
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary,
                        output: truncate_output(content, 12000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка чтения {path}"),
                    output: err,
                },
            }
        }
        "project_grep" => {
            let Some(pattern) = arg_str(args, &["pattern", "regex", "query"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр pattern".to_string(),
                    output: "Ожидается {\"pattern\": \"fn\\\\s+main\", \"glob\": \"*.rs\"}".to_string(),
                };
            };
            let glob_filter = arg_str(args, &["glob", "include"]);
            let context_lines = args
                .get("context_lines")
                .and_then(|v| v.as_u64())
                .map(|n| n as usize)
                .unwrap_or(1);
            let max_results = args
                .get("max_results")
                .and_then(|v| v.as_u64())
                .map(|n| n as usize)
                .unwrap_or(50);
            match project::grep_project_regex_sandboxed(
                root_path,
                pattern,
                glob_filter,
                context_lines,
                max_results,
            ) {
                Ok(hits) => {
                    let count = hits.len();
                    let body = if hits.is_empty() {
                        format!("Совпадений regex «{pattern}» не найдено.")
                    } else {
                        hits.join("\n")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("Regex «{pattern}»: найдено {count}"),
                        output: truncate_output(body, 9000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка grep «{pattern}»"),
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
        "project_multi_edit" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"...\", \"edits\": [{\"old_text\": \"...\", \"new_text\": \"...\"}]}".to_string(),
                };
            };
            let raw_edits = args.get("edits").and_then(|v| v.as_array());
            let mut pairs = Vec::new();
            if let Some(arr) = raw_edits {
                for item in arr {
                    let old_t = arg_str(item, &["old_text", "search", "target"]).unwrap_or("");
                    let new_t = arg_str(item, &["new_text", "replacement"]).unwrap_or("");
                    pairs.push((old_t.to_string(), new_t.to_string()));
                }
            }
            match project::multi_edit_project_file_sandboxed(root_path, path, &pairs) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: msg.clone(),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка мульти-правки {path}"),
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
        "git_diff" => {
            let staged = args.get("staged").and_then(|v| v.as_bool()).unwrap_or(false);
            let target_path = arg_str(args, &["path"]);
            let mut git_args = vec!["diff"];
            if staged {
                git_args.push("--cached");
            }
            if let Some(p) = target_path.filter(|s| !s.trim().is_empty()) {
                git_args.push("--");
                git_args.push(p);
            }
            match project::run_git_args(root_path, git_dir_override, &git_args) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: if staged { "git diff --cached".to_string() } else { "git diff".to_string() },
                    output: truncate_output(out, 10000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка git diff".to_string(),
                    output: err,
                },
            }
        }
        "git_log" => {
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(12).clamp(1, 50);
            let n_arg = format!("-n{limit}");
            match project::run_git_args(root_path, git_dir_override, &["log", &n_arg, "--oneline", "--decorate"]) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("git log (последние {limit})"),
                    output: truncate_output(out, 6000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка git log".to_string(),
                    output: err,
                },
            }
        }
        "git_commit" => {
            let Some(message) = arg_str(args, &["message", "msg"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указано сообщение коммита".to_string(),
                    output: "Ожидается {\"message\": \"feat: ...\", \"add_all\": true}".to_string(),
                };
            };
            let add_all = args.get("add_all").and_then(|v| v.as_bool()).unwrap_or(true);
            if add_all {
                if let Err(err) = project::run_git_args(root_path, git_dir_override, &["add", "-A"]) {
                    return AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: normalized.to_string(),
                        summary: "Ошибка git add -A".to_string(),
                        output: err,
                    };
                }
            }
            match project::run_git_args(root_path, git_dir_override, &["commit", "-m", message]) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Создан коммит: {}", message.chars().take(60).collect::<String>()),
                    output: truncate_output(out, 6000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка git commit".to_string(),
                    output: err,
                },
            }
        }
        "git_tag" => {
            let Some(name) = arg_str(args, &["name", "tag"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указано имя тега".to_string(),
                    output: "Ожидается {\"name\": \"v0.1.18\", \"message\": \"Release v0.1.18\"}".to_string(),
                };
            };
            let msg = arg_str(args, &["message", "msg"]).unwrap_or(name);
            match project::run_git_args(root_path, git_dir_override, &["tag", "-a", name, "-m", msg]) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Создан тег {name}"),
                    output: truncate_output(out, 4000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка создания тега {name}"),
                    output: err,
                },
            }
        }
        "git_push" => {
            let remote = arg_str(args, &["remote"]).unwrap_or("origin");
            let branch = arg_str(args, &["branch"]).unwrap_or("HEAD");
            let push_tags = args.get("tags").and_then(|v| v.as_bool()).unwrap_or(false);
            if !trusted_auto_release {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("RepoBoundaryLock: требуется одобрение для git push {remote} {branch}"),
                    output: "Включите «Доверенный авто-релиз» для проекта или подтвердите отправку в баннере.".to_string(),
                };
            }
            let mut push_args = vec!["push", remote, branch];
            if push_tags {
                push_args.push("--follow-tags");
            }
            match project::run_git_args(root_path, git_dir_override, &push_args) {
                Ok(out) => {
                    let mut combined = out;
                    if push_tags {
                        if let Ok(tag_out) = project::run_git_args(root_path, git_dir_override, &["push", remote, "--tags"]) {
                            combined.push('\n');
                            combined.push_str(&tag_out);
                        }
                    }
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("Выполнен git push {remote} {branch}{}", if push_tags { " + tags" } else { "" }),
                        output: truncate_output(combined, 6000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка git push {remote} {branch}"),
                    output: err,
                },
            }
        }
        "git_restore" => {
            let Some(path) = arg_str(args, &["path", "file"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path для git_restore".to_string(),
                    output: "Ожидается {\"path\": \"relative/file\"}".to_string(),
                };
            };
            match project::run_git_args(root_path, git_dir_override, &["checkout", "--", path]) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Восстановлен файл {path} из HEAD"),
                    output: truncate_output(out, 4000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка git_restore {path}"),
                    output: err,
                },
            }
        }
        "git_repair_state" => {
            let action = arg_str(args, &["action"]).unwrap_or("status");
            let git_args: Vec<&str> = match action {
                "abort_merge" => vec!["merge", "--abort"],
                "abort_rebase" => vec!["rebase", "--abort"],
                "abort_cherry_pick" => vec!["cherry-pick", "--abort"],
                _ => vec!["status", "--short", "--branch"],
            };
            match project::run_git_args(root_path, git_dir_override, &git_args) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("git_repair_state ({action}) выполнен"),
                    output: truncate_output(out, 5000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка git_repair_state ({action})"),
                    output: err,
                },
            }
        }
        "project_generate_svg" => {
            let Some(path) = arg_str(args, &["path", "file", "file_path"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"assets/logo.svg\", \"svg\": \"<svg ...>...</svg>\"}".to_string(),
                };
            };
            let Some(svg) = arg_str(args, &["svg", "content", "markup"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр svg".to_string(),
                    output: "Ожидается строка с разметкой <svg ...>...</svg>.".to_string(),
                };
            };
            match project::assets::generate_svg_asset_sandboxed(root_path, path, svg) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Сгенерирован SVG {path}"),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка генерации SVG {path}"),
                    output: err,
                },
            }
        }
        "project_generate_image"
        | "project_generate_icon"
        | "project_generate_png"
        | "project_generate_ico" => {
            let Some(path) = arg_str(args, &["path", "file", "file_path"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"assets/icon.png\", \"width\": 256, \"shape\": \"squircle\", \"background\": \"#0ea5e9\", \"symbol\": \"MW\"}".to_string(),
                };
            };
            match project::assets::generate_raster_asset_sandboxed(root_path, path, args) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Сгенерирован растровый ассет {path}"),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка генерации изображения {path}"),
                    output: err,
                },
            }
        }
        "project_generate_audio" | "project_generate_wav" => {
            let Some(path) = arg_str(args, &["path", "file", "file_path"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"assets/notify.wav\", \"preset\": \"chime|success|error|click|notification|levelup|beep\"}".to_string(),
                };
            };
            match project::assets::generate_wav_asset_sandboxed(root_path, path, args) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Сгенерирован аудио-ассет {path}"),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка генерации аудио {path}"),
                    output: err,
                },
            }
        }
        other => AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: other.to_string(),
            summary: format!("Неизвестный инструмент: {other}"),
            output: "Доступные инструменты: project_list_files, project_glob, project_read_file, project_grep, project_search_text, project_write_file, project_edit_file, project_multi_edit, project_delete_file, project_generate_svg, project_generate_image, project_generate_icon, project_generate_audio, git_status, git_diff, git_log, git_commit, git_tag, git_push, git_restore, git_repair_state, git_ci_status, git_ci_wait, project_run_command, web_search".to_string(),
        },
    }
}

fn strip_ci_timestamp_prefix(line: &str) -> &str {
    // GitHub Actions logs start with "2026-12-21T12:00:00.1234567Z "
    if line.len() > 28 && line.as_bytes().get(4) == Some(&b'-') && line.as_bytes().get(10) == Some(&b'T') {
        if let Some(pos) = line.find("Z ") {
            if pos <= 32 {
                return &line[pos + 2..];
            }
        }
    }
    line
}

pub fn extract_ci_log_excerpt(raw: &str, max_chars: usize) -> String {
    let lines: Vec<&str> = raw.lines().collect();
    if lines.is_empty() {
        return String::new();
    }

    let mut error_indices: Vec<usize> = Vec::new();
    for (idx, line) in lines.iter().enumerate() {
        let low = line.to_ascii_lowercase();
        if low.contains("##[error]")
            || low.contains("error:")
            || low.contains("error[")
            || low.contains("error •")
            || low.contains("warning •")
            || low.contains("info •")
            || low.contains("fatal:")
            || low.contains("failed:")
            || low.contains("failed to ")
            || low.contains("panicked at")
            || low.contains("process completed with exit code")
            || low.contains("exited with code")
            || low.contains("issues found")
            || low.contains("analyze failed")
            || low.contains("test failed")
        {
            error_indices.push(idx);
        }
    }

    let mut picked: Vec<String> = Vec::new();
    if !error_indices.is_empty() {
        // Pick tight windows around the first few & last few diagnostic lines
        let mut include = vec![false; lines.len()];
        let tail_start = lines.len().saturating_sub(25);
        for flag in &mut include[tail_start..] {
            *flag = true;
        }
        for &ei in error_indices.iter().take(40) {
            let from = ei.saturating_sub(1);
            let to = (ei + 2).min(lines.len());
            for flag in &mut include[from..to] {
                *flag = true;
            }
        }
        let mut prev_included = true;
        for (i, line) in lines.iter().enumerate() {
            if include[i] {
                if !prev_included && !picked.is_empty() {
                    picked.push("…".to_string());
                }
                picked.push(strip_ci_timestamp_prefix(line).trim_end().to_string());
                prev_included = true;
            } else {
                prev_included = false;
            }
        }
    } else {
        let start = lines.len().saturating_sub(60);
        for line in &lines[start..] {
            picked.push(strip_ci_timestamp_prefix(line).trim_end().to_string());
        }
    }

    let joined = picked.join("\n");
    if joined.chars().count() <= max_chars {
        return joined;
    }
    let truncated: String = joined.chars().rev().take(max_chars).collect::<Vec<char>>().into_iter().rev().collect();
    format!("…(обрезано сверху)…\n{truncated}")
}

async fn fetch_github_failed_job_details(
    client: &reqwest::Client,
    gh_api_base: &str,
    slug: &str,
    job_id: u64,
    token: Option<&str>,
) -> Vec<String> {
    let mut details: Vec<String> = Vec::new();

    // 1. Check-run annotations often have concise file:line compiler/analyzer diagnostics
    let ann_url = format!("{gh_api_base}/repos/{slug}/check-runs/{job_id}/annotations?per_page=30");
    let mut areq = client.get(&ann_url).header("Accept", "application/vnd.github+json");
    if let Some(t) = token.map(str::trim).filter(|s| !s.is_empty()) {
        areq = areq.bearer_auth(t);
    }
    if let Ok(aresp) = areq.send().await {
        if aresp.status().is_success() {
            if let Ok(anns) = aresp.json::<Vec<Value>>().await {
                for a in anns.iter().take(15) {
                    let level = a.get("annotation_level").and_then(|v| v.as_str()).unwrap_or("notice");
                    let path = a.get("path").and_then(|v| v.as_str()).unwrap_or("");
                    let line = a.get("start_line").and_then(|v| v.as_u64()).unwrap_or(0);
                    let msg = a.get("message").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if !msg.is_empty() {
                        details.push(format!("    [{level}] {path}:{line}: {msg}"));
                    }
                }
            }
        }
    }

    // 2. Full plain-text job logs (automatically follows 302 redirect from GitHub API)
    let logs_url = format!("{gh_api_base}/repos/{slug}/actions/jobs/{job_id}/logs");
    let mut lreq = client.get(&logs_url).header("Accept", "application/vnd.github+json");
    if let Some(t) = token.map(str::trim).filter(|s| !s.is_empty()) {
        lreq = lreq.bearer_auth(t);
    }
    match lreq.send().await {
        Ok(lresp) if lresp.status().is_success() => {
            if let Ok(raw_text) = lresp.text().await {
                let excerpt = extract_ci_log_excerpt(&raw_text, 4200);
                if !excerpt.trim().is_empty() {
                    details.push("    Лог упавшей джобы:".to_string());
                    for line in excerpt.lines() {
                        details.push(format!("      {line}"));
                    }
                }
            }
        }
        Ok(lresp) => {
            details.push(format!(
                "    (Лог джобы #{job_id} недоступен: HTTP {}; проверьте право actions:read у токена)",
                lresp.status()
            ));
        }
        Err(err) => {
            details.push(format!("    (Не удалось скачать лог джобы #{job_id}: {err})"));
        }
    }

    details
}

/// Async dispatcher supporting both sandboxed file/git tools and opt-in `project_run_command`.
#[allow(clippy::too_many_arguments)]
pub async fn execute_project_tool_async(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    allow_local_shell: bool,
    shell_approved: bool,
    trusted_auto_release: bool,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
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
    if normalized == "git_ci_status" || normalized == "git_ci_wait" {
        let remote_url = project::run_git_args(
            root_path,
            git_dir_override,
            &["remote", "get-url", "origin"],
        )
        .unwrap_or_default();
        let trimmed_remote = remote_url.trim();
        let explicit_service = arg_str(args, &["service"])
            .or_else(|| git_service.filter(|s| !s.trim().is_empty() && s.trim() != "custom"))
            .map(|s| s.trim().to_ascii_lowercase());
        let explicit_base = arg_str(args, &["service_url"])
            .or_else(|| git_service_url.filter(|s| !s.trim().is_empty()))
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());
        let explicit_repo = arg_str(args, &["repo"]).map(ToString::to_string);
        let ui_token = git_service_token
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        // Default git_ci_wait uses non-blocking background watcher handoff so the LLM slot stays free.
        // Set blocking=true only if synchronous in-tool polling is explicitly requested.
        let should_wait = args
            .get("blocking")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || (normalized == "git_ci_status"
                && args.get("wait").and_then(|v| v.as_bool()).unwrap_or(false));
        let target_run_id = args.get("run_id").and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
        });
        let branch_filter = arg_str(args, &["branch"]).map(|s| s.trim().to_string());
        let max_wait_secs = args
            .get("max_wait_secs")
            .and_then(|v| v.as_u64())
            .map(|n| n.clamp(15, 900))
            .unwrap_or(300);
        let poll_interval_secs = args
            .get("poll_interval_secs")
            .and_then(|v| v.as_u64())
            .map(|n| n.clamp(5, 60))
            .unwrap_or(15);

        let service_hint = format!(
            "{trimmed_remote} {}",
            explicit_repo.as_deref().unwrap_or("")
        );
        let detected_service = explicit_service.unwrap_or_else(|| {
            let low = service_hint.to_ascii_lowercase();
            if low.contains("gitlab") {
                "gitlab".to_string()
            } else if low.contains("gitea") || low.contains("forgejo") || low.contains("codeberg.org") {
                "gitea".to_string()
            } else if low.contains("bitbucket.org") {
                "bitbucket".to_string()
            } else {
                "github".to_string()
            }
        });

        let clean_repo_slug_path = |raw_path: &str, multi_segment_group: bool| -> String {
            let trimmed = raw_path
                .split(['?', '#'])
                .next()
                .unwrap_or("")
                .trim_matches('/')
                .trim_end_matches(".git")
                .trim_matches('/');
            let mut parts: Vec<&str> = trimmed.split('/').filter(|p| !p.is_empty()).collect();
            if parts.len() < 2 {
                return String::new();
            }
            if !multi_segment_group && parts.len() > 2 {
                parts.truncate(2);
            } else if multi_segment_group {
                if let Some(dash_idx) = parts.iter().position(|p| *p == "-") {
                    if dash_idx >= 2 {
                        parts.truncate(dash_idx);
                    }
                } else if parts.len() > 2
                    && matches!(
                        parts.last().map(|s| s.to_ascii_lowercase()).as_deref(),
                        Some(
                            "issues"
                                | "merge_requests"
                                | "pipelines"
                                | "jobs"
                                | "branches"
                                | "tags"
                                | "releases"
                                | "commits"
                                | "settings"
                                | "wiki"
                        )
                    )
                {
                    parts.pop();
                }
            }
            parts.join("/")
        };

        let extract_host_and_slug = |raw: &str| -> (Option<String>, String) {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return (None, String::new());
            }
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("ssh://") {
                let rest = &trimmed[6..];
                let without_user = rest.rsplit('@').next().unwrap_or(rest);
                if let Some((host_port, path)) = without_user.split_once('/') {
                    let clean_host = host_port
                        .split(':')
                        .next()
                        .unwrap_or(host_port)
                        .trim_start_matches("www.");
                    let is_gitlab = clean_host.to_ascii_lowercase().contains("gitlab");
                    let slug = clean_repo_slug_path(path, is_gitlab);
                    if !clean_host.is_empty() && slug.contains('/') {
                        return (Some(format!("https://{clean_host}")), slug);
                    }
                }
            }
            if lower.starts_with("https://") || lower.starts_with("http://") {
                let is_https = lower.starts_with("https://");
                let scheme = if is_https { "https://" } else { "http://" };
                let rest = &trimmed[scheme.len()..];
                if let Some((authority, path)) = rest.split_once('/') {
                    let clean_host = authority
                        .rsplit('@')
                        .next()
                        .unwrap_or(authority)
                        .trim_start_matches("www.");
                    let is_gitlab = clean_host.to_ascii_lowercase().contains("gitlab");
                    let slug = clean_repo_slug_path(path, is_gitlab);
                    if !clean_host.is_empty() && slug.contains('/') {
                        return (Some(format!("{scheme}{clean_host}")), slug);
                    }
                }
            }
            if let Some(at_pos) = trimmed.find('@') {
                let after_at = &trimmed[at_pos + 1..];
                if let Some((host, path)) = after_at.split_once(':') {
                    let clean_host = host.trim().trim_start_matches("www.");
                    let is_gitlab = clean_host.to_ascii_lowercase().contains("gitlab");
                    let slug = clean_repo_slug_path(path, is_gitlab);
                    if !clean_host.is_empty() && slug.contains('/') {
                        return (Some(format!("https://{clean_host}")), slug);
                    }
                }
            }
            for known in [
                "github.com/",
                "www.github.com/",
                "gitlab.com/",
                "www.gitlab.com/",
                "bitbucket.org/",
                "www.bitbucket.org/",
                "codeberg.org/",
            ] {
                if lower.starts_with(known) {
                    let rest = &trimmed[known.len()..];
                    let host = known.trim_end_matches('/').trim_start_matches("www.");
                    let is_gitlab = host.contains("gitlab");
                    let slug = clean_repo_slug_path(rest, is_gitlab);
                    if slug.contains('/') {
                        return (Some(format!("https://{host}")), slug);
                    }
                }
            }
            (None, String::new())
        };

        let (explicit_origin_base, explicit_parsed_slug) = explicit_repo
            .as_deref()
            .map(&extract_host_and_slug)
            .unwrap_or((None, String::new()));
        let (remote_origin_base, remote_slug) = extract_host_and_slug(trimmed_remote);
        let slug = if !explicit_parsed_slug.is_empty() {
            explicit_parsed_slug
        } else {
            explicit_repo
                .as_deref()
                .map(|s| {
                    s.trim()
                        .trim_matches('/')
                        .trim_end_matches(".git")
                        .trim_matches('/')
                        .to_string()
                })
                .filter(|s| s.contains('/'))
                .unwrap_or(remote_slug)
        };

        if !slug.contains('/') {
            return AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: normalized.to_string(),
                summary: "Не удалось определить репозиторий (origin)".to_string(),
                output: format!(
                    "origin={trimmed_remote}. Укажите аргумент {{\"repo\": \"owner/name\"}}."
                ),
            };
        }

        let limit = args
            .get("limit")
            .and_then(|v| v.as_u64())
            .map(|n| n.clamp(1, 10))
            .unwrap_or(5);

        let client = match reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .user_agent(concat!("mwai-agent/", env!("CARGO_PKG_VERSION")))
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка создания HTTP-клиента".to_string(),
                    output: e.to_string(),
                };
            }
        };

        let service_base = explicit_base
            .or(explicit_origin_base)
            .or(remote_origin_base)
            .unwrap_or_else(|| match detected_service.as_str() {
                "gitlab" => "https://gitlab.com".to_string(),
                "bitbucket" => "https://bitbucket.org".to_string(),
                "gitea" => "https://codeberg.org".to_string(),
                _ => "https://github.com".to_string(),
            });

        let is_pending_ci_state = |s: &str| -> bool {
            let low = s.trim().to_ascii_lowercase();
            matches!(
                low.as_str(),
                "queued"
                    | "in_progress"
                    | "waiting"
                    | "requested"
                    | "pending"
                    | "running"
                    | "created"
                    | "preparing"
                    | "scheduled"
                    | "manual"
                    | "building"
            )
        };
        let is_failed_ci_state = |s: &str| -> bool {
            let low = s.trim().to_ascii_lowercase();
            matches!(
                low.as_str(),
                "failure" | "failed" | "timed_out" | "cancelled" | "canceled" | "action_required" | "error" | "stopped"
            )
        };

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(max_wait_secs);
        let mut polls = 0u32;

        loop {
            polls += 1;

            if detected_service == "gitlab" {
                let encoded_slug = slug.replace('/', "%2F");
                let api_url = if let Some(rid) = target_run_id {
                    format!("{service_base}/api/v4/projects/{encoded_slug}/pipelines/{rid}")
                } else if let Some(ref br) = branch_filter {
                    format!("{service_base}/api/v4/projects/{encoded_slug}/pipelines?ref={br}&per_page={limit}")
                } else {
                    format!("{service_base}/api/v4/projects/{encoded_slug}/pipelines?per_page={limit}")
                };
                let mut req = client.get(&api_url);
                let tok = ui_token
                    .clone()
                    .or_else(|| std::env::var("GITLAB_TOKEN").ok());
                if let Some(ref t) = tok {
                    let clean = t.trim();
                    if !clean.is_empty() {
                        req = req.header("PRIVATE-TOKEN", clean);
                    }
                }
                match req.send().await {
                    Ok(resp) if resp.status().is_success() => {
                        let runs: Vec<Value> = if target_run_id.is_some() {
                            resp.json::<Value>().await.ok().into_iter().collect()
                        } else {
                            resp.json().await.unwrap_or_default()
                        };
                        if runs.is_empty() {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!("GitLab CI ({slug}): пайплайнов пока нет"),
                                output: format!("{service_base}/{slug}/-/pipelines"),
                            };
                        }
                        let latest_status = runs[0].get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
                        let latest_id = runs[0].get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                        if should_wait && is_pending_ci_state(latest_status) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .take(limit as usize)
                            .map(|r| {
                                let status = r.get("status").and_then(|v| v.as_str()).unwrap_or("?");
                                let ref_name = r.get("ref").and_then(|v| v.as_str()).unwrap_or("-");
                                let id = r.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                                let url = r.get("web_url").and_then(|v| v.as_str()).unwrap_or("");
                                format!("- [{status}] #{id} ({ref_name})\n  {url}")
                            })
                            .collect();
                        if is_failed_ci_state(latest_status) && latest_id > 0 {
                            let jobs_url = format!("{service_base}/api/v4/projects/{encoded_slug}/pipelines/{latest_id}/jobs");
                            let mut jreq = client.get(&jobs_url);
                            if let Some(ref t) = tok {
                                if !t.trim().is_empty() {
                                    jreq = jreq.header("PRIVATE-TOKEN", t.trim());
                                }
                            }
                            if let Ok(jresp) = jreq.send().await {
                                if jresp.status().is_success() {
                                    let jobs: Vec<Value> = jresp.json().await.unwrap_or_default();
                                    let mut fail_lines: Vec<String> = Vec::new();
                                    let mut fetched_traces = 0usize;
                                    for j in jobs
                                        .iter()
                                        .filter(|j| is_failed_ci_state(j.get("status").and_then(|v| v.as_str()).unwrap_or("")))
                                    {
                                        let jid = j.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                                        let jn = j.get("name").and_then(|v| v.as_str()).unwrap_or("job");
                                        let ju = j.get("web_url").and_then(|v| v.as_str()).unwrap_or("");
                                        fail_lines.push(format!("  ✗ Упала джоба: {jn} (#{jid}) {ju}"));
                                        if jid > 0 && fetched_traces < 2 {
                                            fetched_traces += 1;
                                            let trace_url = format!("{service_base}/api/v4/projects/{encoded_slug}/jobs/{jid}/trace");
                                            let mut treq = client.get(&trace_url);
                                            if let Some(ref t) = tok {
                                                if !t.trim().is_empty() {
                                                    treq = treq.header("PRIVATE-TOKEN", t.trim());
                                                }
                                            }
                                            if let Ok(tresp) = treq.send().await {
                                                if tresp.status().is_success() {
                                                    if let Ok(trace_text) = tresp.text().await {
                                                        let excerpt = extract_ci_log_excerpt(&trace_text, 4200);
                                                        if !excerpt.trim().is_empty() {
                                                            fail_lines.push("    Лог ошибки CI (хвост / совпадения):".to_string());
                                                            for l in excerpt.lines() {
                                                                fail_lines.push(format!("      {l}"));
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    if !fail_lines.is_empty() {
                                        lines.push(String::new());
                                        lines.extend(fail_lines);
                                    }
                                }
                            }
                        }
                        let state_tag = if is_failed_ci_state(latest_status) {
                            "[CI_STATE:failure]"
                        } else if is_pending_ci_state(latest_status) {
                            "[CI_STATE:pending]"
                        } else {
                            "[CI_STATE:success]"
                        };
                        if should_wait && is_pending_ci_state(latest_status) {
                            lines.push(format!("\nТаймаут ожидания ({max_wait_secs} с, опросов: {polls}): пайплайн ещё {latest_status}."));
                        }
                        return AgentToolExecutionResult {
                            status: if is_failed_ci_state(latest_status) { "error" } else { "ok" }.to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("GitLab CI ({slug}): #{latest_id} — {latest_status}"),
                            output: truncate_output(format!("{state_tag}\n{}", lines.join("\n")), 10500),
                        };
                    }
                    Ok(resp) => {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("GitLab API вернул HTTP {}", resp.status()),
                            output: format!("Проверьте вручную: {service_base}/{slug}/-/pipelines"),
                        };
                    }
                    Err(err) => {
                        if should_wait && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Сетевая ошибка GitLab CI ({slug})"),
                            output: err.to_string(),
                        };
                    }
                }
            }

            if detected_service == "gitea" || detected_service == "forgejo" {
                let api_url = format!("{service_base}/api/v1/repos/{slug}/actions/runs?limit={limit}");
                let mut req = client.get(&api_url);
                let tok = ui_token
                    .clone()
                    .or_else(|| std::env::var("GITEA_TOKEN").ok());
                if let Some(ref t) = tok {
                    let clean = t.trim();
                    if !clean.is_empty() {
                        req = req.header("Authorization", format!("token {clean}"));
                    }
                }
                match req.send().await {
                    Ok(resp) if resp.status().is_success() => {
                        let json: Value = resp.json().await.unwrap_or_default();
                        let runs = json
                            .get("workflow_runs")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        if runs.is_empty() {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!("Gitea/Forgejo Actions ({slug}): запусков пока нет"),
                                output: format!("{service_base}/{slug}/actions"),
                            };
                        }
                        let target = target_run_id
                            .and_then(|rid| runs.iter().find(|r| r.get("id").and_then(|v| v.as_u64()) == Some(rid)))
                            .unwrap_or(&runs[0]);
                        let raw_status = target.get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
                        let raw_conc = target.get("conclusion").and_then(|v| v.as_str()).unwrap_or("");
                        let latest_state = if !raw_conc.is_empty() { raw_conc } else { raw_status };
                        if should_wait && is_pending_ci_state(latest_state) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .take(limit as usize)
                            .map(|r| {
                                let status = r.get("status").and_then(|v| v.as_str()).unwrap_or("?");
                                let conclusion = r.get("conclusion").and_then(|v| v.as_str()).unwrap_or("pending");
                                let name = r.get("name").and_then(|v| v.as_str()).unwrap_or("workflow");
                                let url = r.get("html_url").and_then(|v| v.as_str()).unwrap_or("");
                                format!("- [{status}/{conclusion}] {name}\n  {url}")
                            })
                            .collect();
                        let state_tag = if is_failed_ci_state(latest_state) {
                            "[CI_STATE:failure]"
                        } else if is_pending_ci_state(latest_state) {
                            "[CI_STATE:pending]"
                        } else {
                            "[CI_STATE:success]"
                        };
                        if should_wait && is_pending_ci_state(latest_state) {
                            lines.push(format!("\nТаймаут ожидания ({max_wait_secs} с, опросов: {polls}): запуск ещё {latest_state}."));
                        }
                        return AgentToolExecutionResult {
                            status: if is_failed_ci_state(latest_state) { "error" } else { "ok" }.to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Gitea/Forgejo CI ({slug}): {latest_state}"),
                            output: truncate_output(format!("{state_tag}\n{}", lines.join("\n")), 6000),
                        };
                    }
                    Ok(resp) => {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Gitea/Forgejo API вернул HTTP {}", resp.status()),
                            output: format!("Проверьте вручную: {service_base}/{slug}/actions"),
                        };
                    }
                    Err(err) => {
                        if should_wait && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Сетевая ошибка Gitea/Forgejo CI ({slug})"),
                            output: err.to_string(),
                        };
                    }
                }
            }

            if detected_service == "bitbucket" {
                let api_url = format!(
                    "https://api.bitbucket.org/2.0/repositories/{slug}/pipelines/?sort=-created_on&pagelen={limit}"
                );
                let mut req = client.get(&api_url);
                let tok = ui_token
                    .clone()
                    .or_else(|| std::env::var("BITBUCKET_TOKEN").ok());
                if let Some(ref t) = tok {
                    let clean = t.trim();
                    if !clean.is_empty() {
                        req = req.bearer_auth(clean);
                    }
                }
                match req.send().await {
                    Ok(resp) if resp.status().is_success() => {
                        let json: Value = resp.json().await.unwrap_or_default();
                        let runs = json
                            .get("values")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        if runs.is_empty() {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!("Bitbucket Pipelines ({slug}): запусков пока нет"),
                                output: format!("https://bitbucket.org/{slug}/pipelines"),
                            };
                        }
                        let state_of = |r: &Value| -> String {
                            r.get("state")
                                .and_then(|s| s.get("result"))
                                .and_then(|x| x.get("name"))
                                .or_else(|| r.get("state").and_then(|s| s.get("name")))
                                .and_then(|v| v.as_str())
                                .unwrap_or("?")
                                .to_string()
                        };
                        let latest_state = state_of(&runs[0]);
                        if should_wait && is_pending_ci_state(&latest_state) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .take(limit as usize)
                            .map(|r| {
                                let state = state_of(r);
                                let num = r.get("build_number").and_then(|v| v.as_u64()).unwrap_or(0);
                                let branch = r
                                    .get("target")
                                    .and_then(|t| t.get("ref_name"))
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("-");
                                format!("- [{state}] #{num} ({branch})")
                            })
                            .collect();
                        let state_tag = if is_failed_ci_state(&latest_state) {
                            "[CI_STATE:failure]"
                        } else if is_pending_ci_state(&latest_state) {
                            "[CI_STATE:pending]"
                        } else {
                            "[CI_STATE:success]"
                        };
                        if should_wait && is_pending_ci_state(&latest_state) {
                            lines.push(format!("\nТаймаут ожидания ({max_wait_secs} с, опросов: {polls}): запуск ещё {latest_state}."));
                        }
                        return AgentToolExecutionResult {
                            status: if is_failed_ci_state(&latest_state) { "error" } else { "ok" }.to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Bitbucket CI ({slug}): {latest_state}"),
                            output: truncate_output(format!("{state_tag}\n{}", lines.join("\n")), 6000),
                        };
                    }
                    Ok(resp) => {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Bitbucket API вернул HTTP {}", resp.status()),
                            output: format!("Проверьте вручную: https://bitbucket.org/{slug}/pipelines"),
                        };
                    }
                    Err(err) => {
                        if should_wait && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Сетевая ошибка Bitbucket CI ({slug})"),
                            output: err.to_string(),
                        };
                    }
                }
            }

            // Default: GitHub Actions
            let norm_base = service_base.trim().trim_end_matches('/');
            let gh_api_base = if norm_base.eq_ignore_ascii_case("https://github.com")
                || norm_base.eq_ignore_ascii_case("http://github.com")
                || norm_base.eq_ignore_ascii_case("https://www.github.com")
                || norm_base.eq_ignore_ascii_case("http://www.github.com")
                || norm_base.is_empty()
            {
                "https://api.github.com".to_string()
            } else if norm_base.to_ascii_lowercase().contains("api.github.com") {
                norm_base.to_string()
            } else {
                format!("{norm_base}/api/v3")
            };
            let api_url = if let Some(rid) = target_run_id {
                format!("{gh_api_base}/repos/{slug}/actions/runs/{rid}")
            } else if let Some(ref br) = branch_filter {
                format!("{gh_api_base}/repos/{slug}/actions/runs?branch={br}&per_page={limit}")
            } else {
                format!("{gh_api_base}/repos/{slug}/actions/runs?per_page={limit}")
            };
            let mut req = client
                .get(&api_url)
                .header("Accept", "application/vnd.github+json");
            let tok = ui_token
                .clone()
                .or_else(|| std::env::var("GITHUB_TOKEN").ok());
            if let Some(ref t) = tok {
                let clean_tok = t.trim();
                if !clean_tok.is_empty() {
                    req = req.bearer_auth(clean_tok);
                }
            }
            match req.send().await {
                Ok(resp) if resp.status().is_success() => {
                    let json: Value = resp.json().await.unwrap_or_default();
                    let runs: Vec<Value> = if target_run_id.is_some() {
                        vec![json]
                    } else {
                        json.get("workflow_runs")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default()
                    };
                    if runs.is_empty() {
                        if should_wait && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        return AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("CI ({slug}): запусков пока нет"),
                            output: format!("https://github.com/{slug}/actions"),
                        };
                    }
                    let latest = &runs[0];
                    let latest_id = latest.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                    let latest_branch = latest
                        .get("head_branch")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let latest_status = latest.get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
                    let latest_conclusion = latest
                        .get("conclusion")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let effective_state = if !latest_conclusion.is_empty() {
                        latest_conclusion
                    } else {
                        latest_status
                    };
                    if should_wait
                        && (is_pending_ci_state(latest_status) || (latest_status != "completed" && latest_conclusion.is_empty()))
                        && std::time::Instant::now() < deadline
                    {
                        tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                        continue;
                    }

                    let mut lines: Vec<String> = Vec::new();
                    for r in runs.iter().take(limit as usize) {
                        let id = r.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                        let name = r.get("name").and_then(|v| v.as_str()).unwrap_or("workflow");
                        let status = r.get("status").and_then(|v| v.as_str()).unwrap_or("?");
                        let conclusion = r
                            .get("conclusion")
                            .and_then(|v| v.as_str())
                            .unwrap_or("pending");
                        let branch = r
                            .get("head_branch")
                            .and_then(|v| v.as_str())
                            .unwrap_or("-");
                        let title = r
                            .get("display_title")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let url = r.get("html_url").and_then(|v| v.as_str()).unwrap_or("");
                        lines.push(format!(
                            "- [{status}/{conclusion}] #{id} {name} ({branch}) — {title}\n  {url}"
                        ));
                    }

                    // Fetch failing job & step details automatically when CI fails so the agent can fix immediately.
                    if is_failed_ci_state(effective_state) && latest_id > 0 {
                        let jobs_url = format!("{gh_api_base}/repos/{slug}/actions/runs/{latest_id}/jobs?per_page=20");
                        let mut jreq = client
                            .get(&jobs_url)
                            .header("Accept", "application/vnd.github+json");
                        if let Some(ref t) = tok {
                            if !t.trim().is_empty() {
                                jreq = jreq.bearer_auth(t.trim());
                            }
                        }
                        if let Ok(jresp) = jreq.send().await {
                            if jresp.status().is_success() {
                                let jjson: Value = jresp.json().await.unwrap_or_default();
                                if let Some(jobs) = jjson.get("jobs").and_then(|v| v.as_array()) {
                                    let mut fail_lines = Vec::new();
                                    let mut fetched_logs_for = 0usize;
                                    for j in jobs {
                                        let jc = j.get("conclusion").and_then(|v| v.as_str()).unwrap_or("");
                                        if is_failed_ci_state(jc) {
                                            let jid = j.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                                            let jn = j.get("name").and_then(|v| v.as_str()).unwrap_or("job");
                                            let ju = j.get("html_url").and_then(|v| v.as_str()).unwrap_or("");
                                            let failed_steps: Vec<String> = j
                                                .get("steps")
                                                .and_then(|v| v.as_array())
                                                .map(|arr| {
                                                    arr.iter()
                                                        .filter(|st| is_failed_ci_state(st.get("conclusion").and_then(|v| v.as_str()).unwrap_or("")))
                                                        .filter_map(|st| st.get("name").and_then(|v| v.as_str()).map(ToString::to_string))
                                                        .collect()
                                                })
                                                .unwrap_or_default();
                                            let step_note = if failed_steps.is_empty() {
                                                String::new()
                                            } else {
                                                format!(" (шаги: {})", failed_steps.join(", "))
                                            };
                                            fail_lines.push(format!("  ✗ Джоба «{jn}» (#{jid}) [{jc}]{step_note}\n    {ju}"));
                                            if jid > 0 && fetched_logs_for < 3 {
                                                fetched_logs_for += 1;
                                                let job_details = fetch_github_failed_job_details(
                                                    &client,
                                                    &gh_api_base,
                                                    &slug,
                                                    jid,
                                                    tok.as_deref(),
                                                )
                                                .await;
                                                fail_lines.extend(job_details);
                                            }
                                        }
                                    }
                                    if !fail_lines.is_empty() {
                                        lines.push("\nУпавшие джобы:".to_string());
                                        lines.extend(fail_lines);
                                    }
                                }
                            }
                        }
                    }

                    let still_running = latest_status != "completed" && latest_conclusion.is_empty();
                    let state_tag = if is_failed_ci_state(effective_state) {
                        "[CI_STATE:failure]"
                    } else if still_running || is_pending_ci_state(latest_status) {
                        "[CI_STATE:pending]"
                    } else {
                        "[CI_STATE:success]"
                    };
                    if should_wait && still_running {
                        lines.push(format!(
                            "\nТаймаут ожидания ({max_wait_secs} с, опросов: {polls}): запуск #{latest_id} всё ещё {latest_status}."
                        ));
                    }
                    return AgentToolExecutionResult {
                        status: if is_failed_ci_state(effective_state) { "error" } else { "ok" }.to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!(
                            "CI ({slug}): #{latest_id}{} — {effective_state}{}",
                            if latest_branch.is_empty() {
                                String::new()
                            } else {
                                format!(" · {latest_branch}")
                            },
                            if still_running { " (ожидание)" } else { "" }
                        ),
                        output: truncate_output(format!("{state_tag}\n{}", lines.join("\n")), 16000),
                    };
                }
                Ok(resp) => {
                    let code = resp.status();
                    let remaining = resp
                        .headers()
                        .get("x-ratelimit-remaining")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    let is_rate_limited = code.as_u16() == 429 || (code.as_u16() == 403 && remaining == "0");
                    let summary = if is_rate_limited {
                        "GitHub API rate limit (HTTP 403/429 — укажите GITHUB_TOKEN или увеличьте интервал Watch)".to_string()
                    } else if code.as_u16() == 404 {
                        format!("GitHub Actions API вернул HTTP 404 (репозиторий {slug} не найден или приватный без токена)")
                    } else {
                        format!("GitHub Actions API вернул HTTP {code}")
                    };
                    return AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: normalized.to_string(),
                        summary,
                        output: format!(
                            "Не удалось получить список запусков для {slug} ({api_url}). Если репозиторий приватный, проверьте GitHub-токен (Actions: Read / repo). Вручную: https://github.com/{slug}/actions"
                        ),
                    };
                }
                Err(err) => {
                    if should_wait && std::time::Instant::now() < deadline {
                        tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                        continue;
                    }
                    return AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("Сетевая ошибка при проверке CI ({slug})"),
                        output: format!("{err}\nhttps://github.com/{slug}/actions"),
                    };
                }
            }
        }
    }
    if normalized != "project_run_command" {
        return execute_project_tool_with_trust(
            root_path,
            git_dir_override,
            policy,
            normalized,
            args,
            trusted_auto_release || shell_approved,
        );
    }

    if !is_tool_allowed(policy, normalized) {
        let mode_label = if policy == AgentPolicy::Watch {
            "Watch (Слежение — только чтение)"
        } else {
            "Plan (только чтение)"
        };
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("Заблокировано политикой {mode_label}: project_run_command"),
            output: "Переключите политику агента в Auto или Build, чтобы выполнять shell-команды.".to_string(),
        };
    }

    if !allow_local_shell {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: "Локальный shell для агента отключён (opt-in)".to_string(),
            output: "Включите «Локальный shell (opt-in)» в Настройках → Агент и Git.".to_string(),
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

    if project::requires_boundary_approval(command) && !shell_approved && !trusted_auto_release {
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
        .unwrap_or(90);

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

    #[test]
    fn test_extract_ci_log_excerpt_keeps_analyzer_diagnostics() {
        let sample = [
            "2026-12-21T10:00:00.123Z ##[group]Run flutter analyze",
            "2026-12-21T10:00:01.000Z Analyzing mwttt...",
            "2026-12-21T10:00:02.000Z warning • The value of the local variable 'x' isn't used • lib/main.dart:42:9 • unused_local_variable",
            "2026-12-21T10:00:03.000Z 1 issue found. (ran in 2.0s)",
            "2026-12-21T10:00:03.001Z ##[error]Process completed with exit code 1.",
        ]
        .join("\n");
        let excerpt = extract_ci_log_excerpt(&sample, 2000);
        assert!(excerpt.contains("unused_local_variable"));
        assert!(excerpt.contains("Process completed with exit code 1."));
        assert!(!excerpt.contains("2026-12-21T10:00:02.000Z "));
    }
}
