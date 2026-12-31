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
            | "project_delete_directory"
            | "project_generate_svg"
            | "project_generate_image"
            | "project_generate_icon"
            | "project_generate_png"
            | "project_generate_ico"
            | "project_generate_audio"
            | "project_generate_wav"
            | "project_run_command"
            | "git_init"
            | "git_commit"
            | "git_tag"
            | "git_push"
            | "git_pull"
            | "git_restore"
            | "git_repair_state"
            | "github_repo_create"
    )
}

pub fn is_tool_mutating_for_cross_guard(tool_name: &str, args: &Value) -> bool {
    let tool = tool_name.trim();
    if !is_tool_allowed(AgentPolicy::Plan, tool) {
        return true;
    }
    if tool == "git_branch" || tool == "git_remote" {
        let action = arg_str(args, &["action"])
            .unwrap_or("list")
            .trim()
            .to_ascii_lowercase();
        return action != "list";
    }
    if tool == "git_ci_rerun_failed" {
        return true;
    }
    if tool == "github_repo_manage" {
        let action = arg_str(args, &["action"])
            .unwrap_or("repo_info")
            .trim()
            .to_ascii_lowercase();
        return matches!(
            action.as_str(),
            "create_issue"
                | "update_issue"
                | "comment_issue"
                | "create_pull"
                | "comment_pull"
                | "create_release"
                | "update_repo"
                | "rerun_failed_jobs"
        );
    }
    false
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
    // Keep tiny inline error/snippet caps (<= 600 chars) compact, while allowing full tool outputs
    // (>= 4000 chars) to flow into the frontend ToolOutputBuffer without premature data loss.
    let effective_max = if max_chars >= 4000 {
        max_chars.max(160_000)
    } else {
        max_chars
    };
    if text.chars().count() <= effective_max {
        return text;
    }
    let head: String = text.chars().take(effective_max).collect();
    format!("{head}\n… [вывод обрезан до {effective_max} символов]")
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
    execute_project_tool_with_options(
        root_path,
        git_dir_override,
        policy,
        tool_name,
        args,
        trusted_auto_release,
        false,
    )
}

pub fn execute_project_tool_with_options(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    trusted_auto_release: bool,
    allow_recursive_dir_delete: bool,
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
        "project_list_files" => {
            let subdir = arg_str(args, &["path", "relative_path", "dir", "directory"])
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty() && s != "." && s != "/");
            let list_res = match subdir.as_deref() {
                Some(dir) => project::list_project_files_in_dir_for_agent_sandboxed(root_path, dir, 500),
                None => project::list_project_files_for_agent_sandboxed(root_path, 1000),
            };
            match list_res {
                Ok(entries) => {
                    let count = entries.len();
                    let preview_limit = 300usize;
                    let body = if count == 0 {
                        match subdir.as_deref() {
                            Some(dir) => format!("Каталог «{dir}» существует, но пуст."),
                            None => "(каталог проекта пуст)".to_string(),
                        }
                    } else {
                        let mut lines: Vec<String> = entries
                            .iter()
                            .take(preview_limit)
                            .map(|e| format!("{} {}", if e.kind == "dir" { "[dir]" } else { "[file]" }, e.path))
                            .collect();
                        if count > preview_limit {
                            lines.push(format!(
                                "... показаны первые {preview_limit} из {count}; укажите {{\"path\": \"подпапка\"}} для просмотра конкретного каталога."
                            ));
                        }
                        lines.join("\n")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: match subdir.as_deref() {
                            Some(dir) => format!("Каталог «{dir}»: записей {count}"),
                            None => format!("Получено записей проекта: {count}"),
                        },
                        output: truncate_output(body, 10000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка чтения списка файлов".to_string(),
                    output: err,
                },
            }
        }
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
            let include_dirs = args.get("include_dirs").and_then(|v| v.as_bool());
            match project::glob_project_entries_sandboxed(root_path, pattern, max_results, include_dirs) {
                Ok(matches) => {
                    let count = matches.len();
                    let body = if matches.is_empty() {
                        format!("Совпадений по шаблону «{pattern}» не найдено.")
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
        "project_delete_directory" => {
            let Some(path) = arg_str(args, &["path", "relative_path", "dir", "directory"]) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Не указан параметр path".to_string(),
                    output: "Ожидается {\"path\": \"relative/dir\"}".to_string(),
                };
            };
            let requested_recursive = args
                .get("recursive")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let effective_recursive = allow_recursive_dir_delete && requested_recursive;
            if requested_recursive && !allow_recursive_dir_delete {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Рекурсивное удаление каталога {path} отключено в настройках"),
                    output: "Рекурсивное удаление непустых папок отключено по умолчанию. Сначала удалите файлы внутри через project_delete_file (тогда пустой каталог удалится безопасно) или попросите пользователя включить опцию «Рекурсивное удаление непустых папок» в Настройках → Инструменты.".to_string(),
                };
            }
            match project::delete_project_directory_sandboxed(root_path, path, effective_recursive) {
                Ok(msg) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: msg.clone(),
                    output: msg,
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка удаления каталога {path}"),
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
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20).clamp(1, 500);
            let all_refs = args.get("all").and_then(|v| v.as_bool()).unwrap_or(false);
            let count_only = args.get("count_only").and_then(|v| v.as_bool()).unwrap_or(false);
            let branch = arg_str(args, &["branch", "ref", "range"]).map(str::trim).filter(|s| !s.is_empty());
            let author = arg_str(args, &["author"]).map(str::trim).filter(|s| !s.is_empty());
            let since = arg_str(args, &["since"]).map(str::trim).filter(|s| !s.is_empty());
            let until = arg_str(args, &["until"]).map(str::trim).filter(|s| !s.is_empty());
            let grep_pat = arg_str(args, &["grep"]).map(str::trim).filter(|s| !s.is_empty());
            let path_filter = arg_str(args, &["path"]).map(str::trim).filter(|s| !s.is_empty());

            let head_count = project::run_git_args(root_path, git_dir_override, &["rev-list", "--count", "HEAD"])
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok());
            let all_count = project::run_git_args(root_path, git_dir_override, &["rev-list", "--count", "--all"])
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok());

            let mut rev_count_args: Vec<String> = vec!["rev-list".to_string(), "--count".to_string()];
            if all_refs {
                rev_count_args.push("--all".to_string());
            } else if let Some(b) = branch {
                rev_count_args.push(b.to_string());
            } else {
                rev_count_args.push("HEAD".to_string());
            }
            if let Some(a) = author {
                rev_count_args.push(format!("--author={a}"));
            }
            if let Some(s) = since {
                rev_count_args.push(format!("--since={s}"));
            }
            if let Some(u) = until {
                rev_count_args.push(format!("--until={u}"));
            }
            if let Some(g) = grep_pat {
                rev_count_args.push(format!("--grep={g}"));
            }
            if let Some(p) = path_filter {
                rev_count_args.push("--".to_string());
                rev_count_args.push(p.to_string());
            }
            let rev_count_refs: Vec<&str> = rev_count_args.iter().map(String::as_str).collect();
            let filtered_count = project::run_git_args(root_path, git_dir_override, &rev_count_refs)
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok());

            let mut header_parts: Vec<String> = Vec::new();
            if let Some(hc) = head_count {
                header_parts.push(format!("Всего коммитов в HEAD: {hc}"));
            }
            if let Some(ac) = all_count {
                header_parts.push(format!("Во всех ветках (--all): {ac}"));
            }
            if let Some(fc) = filtered_count {
                let has_custom_filter = all_refs
                    || branch.is_some()
                    || author.is_some()
                    || since.is_some()
                    || until.is_some()
                    || grep_pat.is_some()
                    || path_filter.is_some();
                if has_custom_filter {
                    header_parts.push(format!("По заданному фильтру: {fc}"));
                }
            }
            let header = if header_parts.is_empty() {
                String::new()
            } else {
                format!("{}\n", header_parts.join(" · "))
            };

            if count_only {
                let summary_count = filtered_count
                    .or(head_count)
                    .or(all_count)
                    .map(|n| format!("git log count: {n}"))
                    .unwrap_or_else(|| "git log count".to_string());
                return AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: summary_count,
                    output: if header.is_empty() {
                        "Коммитов пока нет (репозиторий пуст).".to_string()
                    } else {
                        header.trim().to_string()
                    },
                };
            }

            let mut log_args: Vec<String> = vec!["log".to_string()];
            if all_refs {
                log_args.push("--all".to_string());
            } else if let Some(b) = branch {
                log_args.push(b.to_string());
            }
            log_args.push(format!("-n{limit}"));
            log_args.push("--oneline".to_string());
            log_args.push("--decorate".to_string());
            if let Some(a) = author {
                log_args.push(format!("--author={a}"));
            }
            if let Some(s) = since {
                log_args.push(format!("--since={s}"));
            }
            if let Some(u) = until {
                log_args.push(format!("--until={u}"));
            }
            if let Some(g) = grep_pat {
                log_args.push(format!("--grep={g}"));
            }
            if let Some(p) = path_filter {
                log_args.push("--".to_string());
                log_args.push(p.to_string());
            }
            let log_refs: Vec<&str> = log_args.iter().map(String::as_str).collect();
            match project::run_git_args(root_path, git_dir_override, &log_refs) {
                Ok(out) => {
                    let combined = format!("{header}{out}");
                    let total_suffix = head_count
                        .map(|n| format!(", всего в HEAD: {n}"))
                        .unwrap_or_default();
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: format!("git log (показано до {limit}{total_suffix})"),
                        output: truncate_output(combined, 16000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка git log".to_string(),
                    output: err,
                },
            }
        }
        "git_repo_stats" => {
            if project::run_git_args(root_path, git_dir_override, &["rev-parse", "--is-inside-work-tree"]).is_err() {
                return AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Локальный Git-репозиторий не инициализирован".to_string(),
                    output: "В папке проекта отсутствует .git. Используйте git_init (с разрешения пользователя), чтобы инициализировать локальный репозиторий.".to_string(),
                };
            }
            let branch = project::run_git_args(root_path, git_dir_override, &["rev-parse", "--abbrev-ref", "HEAD"])
                .unwrap_or_else(|_| "unknown".to_string());
            let head_commits = project::run_git_args(root_path, git_dir_override, &["rev-list", "--count", "HEAD"])
                .unwrap_or_else(|_| "0".to_string());
            let all_commits = project::run_git_args(root_path, git_dir_override, &["rev-list", "--count", "--all"])
                .unwrap_or_else(|_| "0".to_string());
            let branches = project::run_git_args(root_path, git_dir_override, &["branch", "-a"])
                .unwrap_or_default();
            let tags_raw = project::run_git_args(root_path, git_dir_override, &["tag", "--sort=-creatordate"])
                .unwrap_or_default();
            let tag_list: Vec<&str> = tags_raw
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty() && !l.starts_with("git "))
                .collect();
            let tags_preview = tag_list.iter().take(20).copied().collect::<Vec<_>>().join(", ");
            let remotes = project::run_git_args(root_path, git_dir_override, &["remote", "-v"])
                .unwrap_or_else(|_| "(нет remotes)".to_string());
            let contributors = project::run_git_args(root_path, git_dir_override, &["shortlog", "-sn", "--all"])
                .unwrap_or_default();
            let latest = project::run_git_args(
                root_path,
                git_dir_override,
                &["log", "-n1", "--format=%h · %ad · %an — %s", "--date=short"],
            )
            .unwrap_or_else(|_| "(нет коммитов)".to_string());
            let first = project::run_git_args(
                root_path,
                git_dir_override,
                &["log", "--reverse", "--format=%h · %ad · %an — %s", "--date=short"],
            )
            .ok()
            .and_then(|s| s.lines().next().map(ToString::to_string))
            .unwrap_or_else(|| "(нет коммитов)".to_string());
            let status_porcelain = project::run_git_args(root_path, git_dir_override, &["status", "--porcelain"])
                .unwrap_or_default();
            let dirty_count = status_porcelain
                .lines()
                .filter(|l| !l.trim().is_empty() && !l.starts_with("git "))
                .count();

            let report = format!(
                "Текущая ветка: {branch}\nКоммитов в HEAD: {head_commits}\nКоммитов во всех ветках (--all): {all_commits}\nНезакоммиченных изменений: {dirty_count}\nПоследний коммит: {latest}\nПервый коммит: {first}\nТегов всего: {}{}\n\nRemotes:\n{remotes}\n\nВетки:\n{branches}\n\nАвторы (shortlog -sn --all):\n{contributors}",
                tag_list.len(),
                if tags_preview.is_empty() {
                    String::new()
                } else {
                    format!(" (последние: {tags_preview})")
                }
            );
            AgentToolExecutionResult {
                status: "ok".to_string(),
                tool_name: normalized.to_string(),
                summary: format!("Git статистика: {head_commits} коммитов в {branch}, {} тегов", tag_list.len()),
                output: truncate_output(report, 12000),
            }
        }
        "git_init" => {
            let default_branch = arg_str(args, &["branch", "default_branch"])
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("main");
            let remote_url = arg_str(args, &["remote_url", "origin"]).map(str::trim).filter(|s| !s.is_empty());
            let separate_git_dir = arg_str(args, &["separate_git_dir", "separateGitDir", "git_dir"])
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or(git_dir_override);

            let init_res = if let Some(ext_git_dir) = separate_git_dir {
                if let Some(parent) = std::path::Path::new(ext_git_dir).parent() {
                    if !parent.as_os_str().is_empty() {
                        let _ = std::fs::create_dir_all(parent);
                    }
                }
                let sep_arg = format!("--separate-git-dir={ext_git_dir}");
                project::run_git_args(root_path, None, &["init", &sep_arg, "-b", default_branch])
                    .or_else(|_| project::run_git_args(root_path, None, &["init", &sep_arg]))
            } else {
                project::run_git_args(root_path, None, &["init", "-b", default_branch])
                    .or_else(|_| project::run_git_args(root_path, None, &["init"]))
            };
            match init_res {
                Ok(mut out) => {
                    if let Some(ext_git_dir) = separate_git_dir {
                        out.push_str(&format!("\nВнешний Git-каталог: {ext_git_dir}"));
                    }
                    if let Some(url) = remote_url {
                        let remote_res = project::run_git_args(root_path, separate_git_dir, &["remote", "add", "origin", url])
                            .or_else(|_| project::run_git_args(root_path, separate_git_dir, &["remote", "set-url", "origin", url]));
                        match remote_res {
                            Ok(r_out) => {
                                out.push_str(&format!("\norigin -> {url} ({r_out})"));
                            }
                            Err(r_err) => {
                                out.push_str(&format!("\nПредупреждение remote origin: {r_err}"));
                            }
                        }
                    }
                    let summary = if let Some(ext_git_dir) = separate_git_dir {
                        format!("Инициализирован внешний Git-репозиторий ({ext_git_dir}, ветка {default_branch})")
                    } else {
                        format!("Инициализирован Git-репозиторий (ветка {default_branch})")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary,
                        output: truncate_output(out, 4000),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: "Ошибка git init".to_string(),
                    output: err,
                },
            }
        }
        "git_remote" => {
            let action = arg_str(args, &["action"]).unwrap_or("list").trim().to_ascii_lowercase();
            let remote_name = arg_str(args, &["name", "remote"]).unwrap_or("origin").trim();
            let remote_url = arg_str(args, &["url"]).map(str::trim).filter(|s| !s.is_empty());

            if action != "list" && (policy == AgentPolicy::Plan || policy == AgentPolicy::Watch) {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Заблокировано политикой только чтение: git_remote ({action})"),
                    output: "Изменение remote запрещено в режиме Plan/Watch.".to_string(),
                };
            }

            match action.as_str() {
                "list" => match project::run_git_args(root_path, git_dir_override, &["remote", "-v"]) {
                    Ok(out) => AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: "Список git remotes".to_string(),
                        output: truncate_output(out, 4000),
                    },
                    Err(err) => AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: normalized.to_string(),
                        summary: "Ошибка git remote -v".to_string(),
                        output: err,
                    },
                },
                "add" => {
                    let Some(url) = remote_url else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указан параметр url для git_remote add".to_string(),
                            output: "Ожидается {\"action\": \"add\", \"name\": \"origin\", \"url\": \"https://github.com/owner/repo.git\"}".to_string(),
                        };
                    };
                    match project::run_git_args(root_path, git_dir_override, &["remote", "add", remote_name, url]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Добавлен remote {remote_name} -> {url}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка добавления remote {remote_name}"),
                            output: err,
                        },
                    }
                }
                "set_url" => {
                    if !trusted_auto_release {
                        return AgentToolExecutionResult {
                            status: "blocked".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("RepoBoundaryLock: требуется подтверждение для смены URL remote {remote_name}"),
                            output: "Смена URL существующего remote требует одобрения пользователя.".to_string(),
                        };
                    }
                    let Some(url) = remote_url else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указан параметр url для git_remote set_url".to_string(),
                            output: "Ожидается {\"action\": \"set_url\", \"name\": \"origin\", \"url\": \"https://github.com/owner/repo.git\"}".to_string(),
                        };
                    };
                    match project::run_git_args(root_path, git_dir_override, &["remote", "set-url", remote_name, url]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Обновлён remote {remote_name} -> {url}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка смены URL remote {remote_name}"),
                            output: err,
                        },
                    }
                }
                "remove" => {
                    if !trusted_auto_release {
                        return AgentToolExecutionResult {
                            status: "blocked".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("RepoBoundaryLock: требуется подтверждение для удаления remote {remote_name}"),
                            output: "Удаление remote требует одобрения пользователя.".to_string(),
                        };
                    }
                    match project::run_git_args(root_path, git_dir_override, &["remote", "remove", remote_name]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Удалён remote {remote_name}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка удаления remote {remote_name}"),
                            output: err,
                        },
                    }
                }
                other => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Неизвестное действие git_remote: {other}"),
                    output: "Допустимые действия: list, add, set_url, remove".to_string(),
                },
            }
        }
        "git_branch" => {
            let action = arg_str(args, &["action"]).unwrap_or("list").trim().to_ascii_lowercase();
            if action != "list" && (policy == AgentPolicy::Plan || policy == AgentPolicy::Watch) {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Заблокировано политикой только чтение: git_branch ({action})"),
                    output: "Изменение веток запрещено в режиме Plan/Watch.".to_string(),
                };
            }
            match action.as_str() {
                "list" => match project::run_git_args(root_path, git_dir_override, &["branch", "-a", "-vv"]) {
                    Ok(out) => AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: normalized.to_string(),
                        summary: "Список веток Git".to_string(),
                        output: truncate_output(out, 6000),
                    },
                    Err(err) => AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: normalized.to_string(),
                        summary: "Ошибка git branch -a".to_string(),
                        output: err,
                    },
                },
                "create" => {
                    let Some(name) = arg_str(args, &["name", "branch"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указано имя ветки".to_string(),
                            output: "Ожидается {\"action\": \"create\", \"name\": \"feature/x\"}".to_string(),
                        };
                    };
                    let mut b_args = vec!["checkout", "-b", name];
                    if let Some(from) = arg_str(args, &["from"]).map(str::trim).filter(|s| !s.is_empty()) {
                        b_args.push(from);
                    }
                    match project::run_git_args(root_path, git_dir_override, &b_args) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Создана и выбрана ветка {name}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка создания ветки {name}"),
                            output: err,
                        },
                    }
                }
                "checkout" => {
                    let Some(name) = arg_str(args, &["name", "branch"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указано имя ветки для checkout".to_string(),
                            output: "Ожидается {\"action\": \"checkout\", \"name\": \"main\"}".to_string(),
                        };
                    };
                    match project::run_git_args(root_path, git_dir_override, &["checkout", name]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Переключено на ветку {name}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка переключения на ветку {name}"),
                            output: err,
                        },
                    }
                }
                "delete" => {
                    let Some(name) = arg_str(args, &["name", "branch"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указано имя ветки для удаления".to_string(),
                            output: "Ожидается {\"action\": \"delete\", \"name\": \"old-branch\"}".to_string(),
                        };
                    };
                    let force = args.get("force").and_then(|v| v.as_bool()).unwrap_or(false);
                    let flag = if force { "-D" } else { "-d" };
                    match project::run_git_args(root_path, git_dir_override, &["branch", flag, name]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Удалена локальная ветка {name}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка удаления ветки {name}"),
                            output: err,
                        },
                    }
                }
                "rename" => {
                    let Some(new_name) = arg_str(args, &["new_name", "name"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: "Не указано новое имя ветки".to_string(),
                            output: "Ожидается {\"action\": \"rename\", \"new_name\": \"main\"}".to_string(),
                        };
                    };
                    match project::run_git_args(root_path, git_dir_override, &["branch", "-M", new_name]) {
                        Ok(out) => AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Текущая ветка переименована в {new_name}"),
                            output: truncate_output(out, 4000),
                        },
                        Err(err) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!("Ошибка переименования ветки в {new_name}"),
                            output: err,
                        },
                    }
                }
                other => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Неизвестное действие git_branch: {other}"),
                    output: "Допустимые действия: list, create, checkout, delete, rename".to_string(),
                },
            }
        }
        "git_pull" => {
            let remote = arg_str(args, &["remote"]).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("origin");
            let branch = arg_str(args, &["branch"]).map(str::trim).filter(|s| !s.is_empty());
            let rebase = args.get("rebase").and_then(|v| v.as_bool()).unwrap_or(false);
            let mut pull_args: Vec<&str> = vec!["pull"];
            if rebase {
                pull_args.push("--rebase");
            }
            pull_args.push(remote);
            if let Some(b) = branch {
                pull_args.push(b);
            }
            match project::run_git_args(root_path, git_dir_override, &pull_args) {
                Ok(out) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Выполнен git pull {remote}{}", branch.map(|b| format!(" {b}")).unwrap_or_default()),
                    output: truncate_output(out, 6000),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: normalized.to_string(),
                    summary: format!("Ошибка git pull {remote}"),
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
            output: "Доступные инструменты: project_list_files, project_glob, project_read_file, project_grep, project_search_text, project_write_file, project_edit_file, project_multi_edit, project_delete_file, project_delete_directory, project_generate_svg, project_generate_image, project_generate_icon, project_generate_audio, git_status, git_diff, git_log, git_repo_stats, git_init, git_remote, git_branch, git_pull, git_commit, git_tag, git_push, git_restore, git_repair_state, git_ci_status, git_ci_wait, git_ci_rerun_failed, github_repo_find, github_repo_create, github_repo_manage, project_run_command, web_search".to_string(),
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

fn is_ci_noise_line(line: &str) -> bool {
    let trimmed = line.trim();
    let low = trimmed.to_ascii_lowercase();
    low.starts_with("post job cleanup")
        || low.starts_with("cleaning up orphan processes")
        || low.starts_with("stop and remove container:")
        || low.starts_with("remove container network:")
        || low.starts_with("temporarily overriding home=")
        || low.starts_with("adding repository directory to the temporary git global config")
        || low.starts_with("sha256 digest of uploaded artifact")
        || low.starts_with("finalizing artifact upload")
        || (low.starts_with("artifact ") && low.contains("successfully uploaded"))
        || (low.starts_with("artifact ") && low.contains("successfully finalized"))
        || low.starts_with("artifact download url:")
        || low.starts_with("##[command]/usr/bin/docker ")
        || low.starts_with("[command]/usr/bin/git config ")
        || low.starts_with("[command]/usr/bin/git submodule foreach")
        || low.starts_with("[command]/usr/bin/git version")
        || low.starts_with("git version ")
        || low.starts_with("github_network_")
}

fn is_ci_post_failure_group(line: &str) -> bool {
    let low = line.to_ascii_lowercase();
    low.contains("actions/upload-artifact")
        || low.contains("post run ")
        || low.contains("post job cleanup")
        || low.contains("complete job")
        || low.contains("run actions/cache") && low.contains("post")
}

fn is_ci_step_header(line: &str) -> bool {
    let trimmed = strip_ci_timestamp_prefix(line).trim_start();
    trimmed.starts_with("##[group]Run ") || trimmed.starts_with("Run ")
}

fn is_ci_diagnostic_anchor(line: &str) -> bool {
    let low = line.to_ascii_lowercase();
    low.contains("##[error]")
        || low.contains("traceback (most recent call last)")
        || low.contains("assertionerror")
        || low.contains("typeerror:")
        || low.contains("referenceerror:")
        || low.contains("syntaxerror:")
        || low.contains("valueerror:")
        || low.contains("keyerror:")
        || low.contains("attributeerror:")
        || low.contains("runtimeerror:")
        || low.contains("nameerror:")
        || low.contains("modulenotfounderror:")
        || low.contains("importerror:")
        || low.contains("timeouterror:")
        || low.contains("call log:")
        || low.contains("waiting for locator(")
        || low.contains("waiting for ")
        || low.contains("locatorassertions")
        || low.contains("actual value:")
        || low.contains("expected:")
        || low.contains("received:")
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
}

pub fn extract_ci_log_excerpt(raw: &str, max_chars: usize) -> String {
    let cleaned_lines: Vec<&str> = raw.lines().map(strip_ci_timestamp_prefix).collect();
    if cleaned_lines.is_empty() {
        return String::new();
    }

    // Track where post-failure boilerplate sections (upload-artifact / Post job cleanup) start.
    let mut in_noise_group = vec![false; cleaned_lines.len()];
    let mut skipping_group = false;
    let mut seen_any_failure = false;
    for (i, line) in cleaned_lines.iter().enumerate() {
        let low = line.to_ascii_lowercase();
        if low.contains("##[error]")
            || low.contains("traceback (most recent call last)")
            || low.contains("assertionerror")
            || low.contains("panicked at")
            || low.contains("process completed with exit code")
        {
            seen_any_failure = true;
        }
        if low.trim_start().starts_with("##[group]") {
            skipping_group = is_ci_post_failure_group(line);
        } else if low.trim_start().starts_with("##[endgroup]") {
            in_noise_group[i] = skipping_group;
            skipping_group = false;
            continue;
        } else if seen_any_failure && line.trim_start().to_ascii_lowercase().starts_with("post job cleanup") {
            skipping_group = true;
        }
        if skipping_group || is_ci_noise_line(line) {
            in_noise_group[i] = true;
        }
    }

    let mut anchor_indices: Vec<usize> = Vec::new();
    for (idx, line) in cleaned_lines.iter().enumerate() {
        if in_noise_group[idx] {
            continue;
        }
        if is_ci_diagnostic_anchor(line) {
            anchor_indices.push(idx);
        }
    }

    let mut picked: Vec<String> = Vec::new();
    if !anchor_indices.is_empty() {
        let mut include = vec![false; cleaned_lines.len()];
        let mut last_step_included: Option<usize> = None;

        for &ai in anchor_indices.iter().take(48) {
            let low = cleaned_lines[ai].to_ascii_lowercase();

            // Preserve the nearest preceding `Run ...` command so the developer knows which step failed.
            for back in (0..ai).rev() {
                if in_noise_group[back] {
                    continue;
                }
                if is_ci_step_header(cleaned_lines[back]) {
                    if last_step_included != Some(back) {
                        include[back] = true;
                        last_step_included = Some(back);
                    }
                    break;
                }
                if ai.saturating_sub(back) > 120 {
                    break;
                }
            }

            // Expand generous context for tracebacks, Playwright Call logs, and assertion failures.
            let (before, after) = if low.contains("traceback (most recent call last)") {
                (2usize, 36usize)
            } else if low.contains("call log:") || low.contains("waiting for locator") {
                (6usize, 10usize)
            } else if low.contains("assertionerror") || low.contains("actual value:") || low.contains("expected:") {
                (10usize, 10usize)
            } else if low.contains("panicked at") {
                (3usize, 14usize)
            } else if low.contains("process completed with exit code") {
                (8usize, 1usize)
            } else {
                (2usize, 4usize)
            };

            let from = ai.saturating_sub(before);
            let to = (ai + after + 1).min(cleaned_lines.len());
            for j in from..to {
                if in_noise_group[j] {
                    // Stop forward expansion when entering upload-artifact / Post job cleanup.
                    if j > ai {
                        break;
                    }
                    continue;
                }
                include[j] = true;
            }
        }

        let mut prev_included = true;
        for (i, line) in cleaned_lines.iter().enumerate() {
            if include[i] && !in_noise_group[i] {
                if !prev_included && !picked.is_empty() {
                    picked.push("…".to_string());
                }
                picked.push(line.trim_end().to_string());
                prev_included = true;
            } else if !in_noise_group[i] {
                prev_included = false;
            }
        }
    } else {
        let non_noise: Vec<&str> = cleaned_lines
            .iter()
            .enumerate()
            .filter(|(i, _)| !in_noise_group[*i])
            .map(|(_, l)| l.trim_end())
            .collect();
        let start = non_noise.len().saturating_sub(60);
        for line in &non_noise[start..] {
            picked.push((*line).to_string());
        }
    }

    let joined = picked.join("\n");
    if joined.chars().count() <= max_chars {
        return joined;
    }
    let truncated: String = joined.chars().take(max_chars).collect();
    format!("{truncated}\n…(обрезано снизу)…")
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
                let excerpt = extract_ci_log_excerpt(&raw_text, 6500);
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
    execute_project_tool_async_guarded(
        root_path,
        git_dir_override,
        policy,
        tool_name,
        args,
        allow_local_shell,
        shell_approved,
        trusted_auto_release,
        false,
        git_service,
        git_service_url,
        git_service_token,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn execute_project_tool_async_guarded(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    allow_local_shell: bool,
    shell_approved: bool,
    trusted_auto_release: bool,
    cross_project_read_only: bool,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
) -> AgentToolExecutionResult {
    execute_project_tool_async_full(
        root_path,
        git_dir_override,
        policy,
        tool_name,
        args,
        allow_local_shell,
        shell_approved,
        trusted_auto_release,
        cross_project_read_only,
        false,
        None,
        None,
        git_service,
        git_service_url,
        git_service_token,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn execute_project_tool_async_full(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    allow_local_shell: bool,
    shell_approved: bool,
    trusted_auto_release: bool,
    cross_project_read_only: bool,
    allow_recursive_dir_delete: bool,
    sandbox: Option<&project::sandbox::SandboxRegistry>,
    project_id: Option<&str>,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
) -> AgentToolExecutionResult {
    let normalized = tool_name.trim();
    if cross_project_read_only && is_tool_mutating_for_cross_guard(normalized, args) {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: format!("Заблокировано межпроектным режимом «Только чтение»: {normalized}"),
            output: "Доступ к другим проектам и сторонним репозиториям по умолчанию ограничен только чтением (вне зависимости от Auto/Build). Изменить право можно в Настройках проекта → Межпроектный доступ.".to_string(),
        };
    }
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
        let min_created_at_ms = if target_run_id.is_some() {
            None
        } else {
            args.get("min_created_at_ms").and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_u64().and_then(|n| i64::try_from(n).ok()))
                    .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
            })
        };
        let expected_head_sha = if target_run_id.is_some() {
            None
        } else {
            arg_str(args, &["expected_head_sha", "head_sha"])
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
        };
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

        fn parse_rfc3339_ms(raw: Option<&str>) -> Option<i64> {
            let trimmed = raw?.trim();
            if trimmed.is_empty() {
                return None;
            }
            chrono::DateTime::parse_from_rfc3339(trimmed)
                .ok()
                .map(|dt| dt.timestamp_millis())
        }
        fn ci_run_matches_freshness(
            created_at: Option<&str>,
            run_sha: Option<&str>,
            min_created_at_ms: Option<i64>,
            expected_sha: Option<&str>,
        ) -> bool {
            if let (Some(exp), Some(actual)) = (
                expected_sha.map(str::trim).filter(|s| !s.is_empty()),
                run_sha.map(str::trim).filter(|s| !s.is_empty()),
            ) {
                let exp_low = exp.to_ascii_lowercase();
                let act_low = actual.to_ascii_lowercase();
                return act_low.starts_with(&exp_low) || exp_low.starts_with(&act_low);
            }
            if let (Some(min_ms), Some(created_ms)) =
                (min_created_at_ms, parse_rfc3339_ms(created_at))
            {
                return created_ms >= min_ms;
            }
            true
        }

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
                        let picked = if target_run_id.is_some() {
                            runs.first()
                        } else {
                            runs.iter().find(|r| {
                                ci_run_matches_freshness(
                                    r.get("created_at").and_then(|v| v.as_str()),
                                    r.get("sha").and_then(|v| v.as_str()),
                                    min_created_at_ms,
                                    expected_head_sha.as_deref(),
                                )
                            })
                        };
                        let Some(latest_run) = picked else {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!(
                                    "GitLab CI ({slug}): ожидание регистрации нового пайплайна после push"
                                ),
                                output: format!(
                                    "[CI_STATE:pending]\n[CI_NO_FRESH_RUN]\nПредыдущие пайплайны до push отфильтрованы. Ожидаем появления нового пайплайна…\n{service_base}/{slug}/-/pipelines"
                                ),
                            };
                        };
                        let latest_status = latest_run.get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
                        let latest_id = latest_run.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                        if should_wait && is_pending_ci_state(latest_status) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .filter(|r| {
                                target_run_id.is_some()
                                    || ci_run_matches_freshness(
                                        r.get("created_at").and_then(|v| v.as_str()),
                                        r.get("sha").and_then(|v| v.as_str()),
                                        min_created_at_ms,
                                        expected_head_sha.as_deref(),
                                    )
                            })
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
                        let target_opt = if let Some(rid) = target_run_id {
                            runs.iter()
                                .find(|r| r.get("id").and_then(|v| v.as_u64()) == Some(rid))
                                .or_else(|| runs.first())
                        } else {
                            runs.iter().find(|r| {
                                ci_run_matches_freshness(
                                    r.get("created_at")
                                        .or_else(|| r.get("created"))
                                        .and_then(|v| v.as_str()),
                                    r.get("head_sha")
                                        .or_else(|| r.get("sha"))
                                        .and_then(|v| v.as_str()),
                                    min_created_at_ms,
                                    expected_head_sha.as_deref(),
                                )
                            })
                        };
                        let Some(target) = target_opt else {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!(
                                    "Gitea/Forgejo CI ({slug}): ожидание регистрации нового запуска после push"
                                ),
                                output: format!(
                                    "[CI_STATE:pending]\n[CI_NO_FRESH_RUN]\nПредыдущие запуски до push отфильтрованы. Ожидаем появления нового запуска CI…\n{service_base}/{slug}/actions"
                                ),
                            };
                        };
                        let raw_status = target.get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
                        let raw_conc = target.get("conclusion").and_then(|v| v.as_str()).unwrap_or("");
                        let latest_state = if !raw_conc.is_empty() { raw_conc } else { raw_status };
                        if should_wait && is_pending_ci_state(latest_state) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .filter(|r| {
                                target_run_id.is_some()
                                    || ci_run_matches_freshness(
                                        r.get("created_at")
                                            .or_else(|| r.get("created"))
                                            .and_then(|v| v.as_str()),
                                        r.get("head_sha")
                                            .or_else(|| r.get("sha"))
                                            .and_then(|v| v.as_str()),
                                        min_created_at_ms,
                                        expected_head_sha.as_deref(),
                                    )
                            })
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
                        let picked_bb = if let Some(rid) = target_run_id {
                            runs.iter()
                                .find(|r| r.get("build_number").and_then(|v| v.as_u64()) == Some(rid))
                                .or_else(|| runs.first())
                        } else {
                            runs.iter().find(|r| {
                                ci_run_matches_freshness(
                                    r.get("created_on").and_then(|v| v.as_str()),
                                    r.get("target")
                                        .and_then(|t| t.get("commit"))
                                        .and_then(|c| c.get("hash"))
                                        .and_then(|v| v.as_str()),
                                    min_created_at_ms,
                                    expected_head_sha.as_deref(),
                                )
                            })
                        };
                        let Some(latest_bb) = picked_bb else {
                            if should_wait && std::time::Instant::now() < deadline {
                                tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                                continue;
                            }
                            return AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: normalized.to_string(),
                                summary: format!(
                                    "Bitbucket CI ({slug}): ожидание регистрации нового запуска после push"
                                ),
                                output: format!(
                                    "[CI_STATE:pending]\n[CI_NO_FRESH_RUN]\nПредыдущие запуски до push отфильтрованы. Ожидаем появления нового запуска CI…\nhttps://bitbucket.org/{slug}/pipelines"
                                ),
                            };
                        };
                        let latest_state = state_of(latest_bb);
                        if should_wait && is_pending_ci_state(&latest_state) && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        let mut lines: Vec<String> = runs
                            .iter()
                            .filter(|r| {
                                target_run_id.is_some()
                                    || ci_run_matches_freshness(
                                        r.get("created_on").and_then(|v| v.as_str()),
                                        r.get("target")
                                            .and_then(|t| t.get("commit"))
                                            .and_then(|c| c.get("hash"))
                                            .and_then(|v| v.as_str()),
                                        min_created_at_ms,
                                        expected_head_sha.as_deref(),
                                    )
                            })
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
                    let picked_gh = if target_run_id.is_some() {
                        runs.first()
                    } else {
                        runs.iter().find(|r| {
                            ci_run_matches_freshness(
                                r.get("created_at")
                                    .or_else(|| r.get("run_started_at"))
                                    .and_then(|v| v.as_str()),
                                r.get("head_sha").and_then(|v| v.as_str()),
                                min_created_at_ms,
                                expected_head_sha.as_deref(),
                            )
                        })
                    };
                    let Some(latest) = picked_gh else {
                        if should_wait && std::time::Instant::now() < deadline {
                            tokio::time::sleep(std::time::Duration::from_secs(poll_interval_secs)).await;
                            continue;
                        }
                        return AgentToolExecutionResult {
                            status: "ok".to_string(),
                            tool_name: normalized.to_string(),
                            summary: format!(
                                "CI ({slug}): ожидание регистрации нового запуска после push"
                            ),
                            output: format!(
                                "[CI_STATE:pending]\n[CI_NO_FRESH_RUN]\nПредыдущие запуски до push отфильтрованы. Ожидаем появления нового запуска CI…\nhttps://github.com/{slug}/actions"
                            ),
                        };
                    };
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
                    for r in runs
                        .iter()
                        .filter(|r| {
                            target_run_id.is_some()
                                || ci_run_matches_freshness(
                                    r.get("created_at")
                                        .or_else(|| r.get("run_started_at"))
                                        .and_then(|v| v.as_str()),
                                    r.get("head_sha").and_then(|v| v.as_str()),
                                    min_created_at_ms,
                                    expected_head_sha.as_deref(),
                                )
                        })
                        .take(limit as usize)
                    {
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
                            "Не удалось получить список запусков для {slug} (HTTP {code}). Если репозиторий приватный, проверьте GitHub-токен (Actions: Read / repo). Вручную: https://github.com/{slug}/actions"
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
    if normalized == "remote_repo_list_user_repos"
        || normalized == "remote_repo_list_files"
        || normalized == "remote_repo_read_file"
        || normalized == "remote_repo_search_code"
    {
        return execute_remote_repo_read_tool(
            root_path,
            git_dir_override,
            normalized,
            args,
            git_service,
            git_service_url,
            git_service_token,
        )
        .await;
    }
    if normalized == "github_repo_find"
        || normalized == "github_repo_create"
        || normalized == "github_repo_manage"
        || normalized == "git_ci_rerun_failed"
    {
        return execute_github_repo_tool(
            root_path,
            git_dir_override,
            policy,
            normalized,
            args,
            trusted_auto_release || shell_approved,
            git_service,
            git_service_url,
            git_service_token,
        )
        .await;
    }
    if normalized != "project_run_command" {
        return execute_project_tool_with_options(
            root_path,
            git_dir_override,
            policy,
            normalized,
            args,
            trusted_auto_release || shell_approved,
            allow_recursive_dir_delete,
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

    let sandbox_active = match (sandbox, project_id) {
        (Some(sbx), Some(pid)) => sbx.has_active(pid).await,
        _ => false,
    };

    if !allow_local_shell && !sandbox_active {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: "Локальный shell для агента отключён (opt-in)".to_string(),
            output: "Включите «Локальный shell (opt-in)» в Настройках → Инструменты или запустите контейнерную песочницу проекта.".to_string(),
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

    if is_forbidden_repo_delete_shell_command(command) {
        return AgentToolExecutionResult {
            status: "blocked".to_string(),
            tool_name: normalized.to_string(),
            summary: "Удаление репозитория запрещено политикой безопасности mwai".to_string(),
            output: "Команда содержит попытку удалить удалённый репозиторий (gh repo delete / API DELETE /repos/...). Удаление репозиториев всегда заблокировано.".to_string(),
        };
    }

    if !sandbox_active
        && project::requires_boundary_approval(command)
        && !shell_approved
        && !trusted_auto_release
    {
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

    let run_result = if sandbox_active {
        let sbx = sandbox.unwrap();
        let pid = project_id.unwrap();
        sbx.exec_in_sandbox(pid, command, timeout_secs).await
    } else {
        project::pty::run_oneshot_shell_command(root_path, command, timeout_secs).await
    };

    match run_result {
        Ok(out) => {
            let status = if out.timed_out || out.exit_code != 0 {
                "error"
            } else {
                "ok"
            };
            let prefix = if sandbox_active { "[sandbox] " } else { "" };
            let summary = if out.timed_out {
                format!("{prefix}Таймаут команды `{command}`")
            } else {
                format!("{prefix}`{command}` → exit {}", out.exit_code)
            };
            let body = if out.combined.trim().is_empty() {
                format!("{prefix}Команда завершилась с кодом {}", out.exit_code)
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
            summary: format!(
                "{}Ошибка выполнения `{command}`",
                if sandbox_active { "[sandbox] " } else { "" }
            ),
            output: err,
        },
    }
}

pub fn is_forbidden_repo_delete_shell_command(command: &str) -> bool {
    let lower = command.to_ascii_lowercase();
    if lower.contains("gh repo delete") || lower.contains("gh api -x delete") && lower.contains("/repos/") {
        return true;
    }
    if lower.contains("delete")
        && (lower.contains("api.github.com/repos/") || lower.contains("/api/v3/repos/"))
        && (lower.contains("-x delete")
            || lower.contains("--request delete")
            || lower.contains("--method delete")
            || lower.contains("-m delete"))
    {
        return true;
    }
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteGitRepoSummary {
    pub full_name: String,
    pub name: String,
    pub owner: String,
    pub html_url: String,
    pub description: Option<String>,
    pub is_private: bool,
    pub default_branch: String,
    pub updated_at: Option<String>,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLatestReleaseInfo {
    pub service: String,
    pub repo_slug: String,
    pub tag_name: String,
    pub name: String,
    pub body: String,
    pub html_url: String,
    pub target_commitish: Option<String>,
    pub published_at: Option<String>,
    pub prerelease: bool,
    pub draft: bool,
    pub assets_count: usize,
}

fn extract_remote_slug_for_service(raw: &str, service: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path_part = if let Some(rest) = trimmed.strip_prefix("git@") {
        rest.split_once(':').map(|(_, p)| p).unwrap_or("")
    } else if let Some(idx) = trimmed.find("://") {
        let after = &trimmed[idx + 3..];
        after.split_once('/').map(|(_, p)| p).unwrap_or("")
    } else {
        trimmed
    };
    let clean = path_part
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_matches('/')
        .trim_end_matches(".git")
        .trim_matches('/');
    let parts: Vec<&str> = clean.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() < 2 {
        return None;
    }
    if service == "gitlab" {
        Some(parts.join("/"))
    } else {
        Some(format!("{}/{}", parts[0], parts[1]))
    }
}

fn decode_atom_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn strip_atom_html_to_text(input: &str) -> String {
    let normalized = input
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("<br>", "\n")
        .replace("</li>", "\n")
        .replace("</p>", "\n\n")
        .replace("</h1>", "\n\n")
        .replace("</h2>", "\n\n")
        .replace("</h3>", "\n\n")
        .replace("<li>", "- ");
    let mut out = String::with_capacity(normalized.len());
    let mut in_tag = false;
    for ch in normalized.chars() {
        if ch == '<' {
            in_tag = true;
        } else if ch == '>' {
            in_tag = false;
        } else if !in_tag {
            out.push(ch);
        }
    }
    out.trim().to_string()
}

fn extract_atom_tag_body(block: &str, tag_name: &str) -> Option<String> {
    let open_prefix = format!("<{tag_name}");
    let start_pos = block.find(&open_prefix)?;
    let after_open = &block[start_pos + open_prefix.len()..];
    let gt_pos = after_open.find('>')?;
    let content_start = &after_open[gt_pos + 1..];
    let close_tag = format!("</{tag_name}>");
    let end_pos = content_start.find(&close_tag)?;
    Some(content_start[..end_pos].to_string())
}

fn parse_latest_github_atom_entry(
    xml: &str,
    web_base: &str,
    slug: &str,
) -> Option<ProjectLatestReleaseInfo> {
    let entry_start = xml.find("<entry>")?;
    let rest = &xml[entry_start + "<entry>".len()..];
    let entry_end = rest.find("</entry>")?;
    let block = &rest[..entry_end];

    let href = block
        .find("href=\"")
        .and_then(|i| {
            let tail = &block[i + 6..];
            let end = tail.find('"')?;
            Some(decode_atom_xml_entities(&tail[..end]).trim().to_string())
        })
        .unwrap_or_default();

    let tag_from_href = href
        .split("/releases/tag/")
        .nth(1)
        .map(|s| s.split(['?', '#']).next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty());

    let title_raw = extract_atom_tag_body(block, "title")
        .map(|s| decode_atom_xml_entities(&s).trim().to_string())
        .unwrap_or_default();

    let tag_name = tag_from_href.or_else(|| {
        if !title_raw.is_empty() {
            Some(title_raw.clone())
        } else {
            None
        }
    })?;

    let updated = extract_atom_tag_body(block, "updated")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let body = extract_atom_tag_body(block, "content")
        .map(|s| strip_atom_html_to_text(&decode_atom_xml_entities(&s)))
        .unwrap_or_default();

    let html_url = if !href.is_empty() {
        href
    } else {
        format!("{}/{}/releases/tag/{}", web_base.trim_end_matches('/'), slug, tag_name)
    };

    Some(ProjectLatestReleaseInfo {
        service: "github".to_string(),
        repo_slug: slug.to_string(),
        tag_name: tag_name.clone(),
        name: if title_raw.is_empty() {
            tag_name
        } else {
            title_raw
        },
        body,
        html_url,
        target_commitish: None,
        published_at: updated,
        prerelease: false,
        draft: false,
        assets_count: 0,
    })
}

fn parse_github_release_json(v: &Value, service: &str, slug: &str) -> Option<ProjectLatestReleaseInfo> {
    let tag_name = v
        .get("tag_name")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let name = v
        .get("name")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&tag_name)
        .to_string();
    let body = v
        .get("body")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let html_url = v
        .get("html_url")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let target_commitish = v
        .get("target_commitish")
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let published_at = v
        .get("published_at")
        .or_else(|| v.get("created_at"))
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let prerelease = v.get("prerelease").and_then(|x| x.as_bool()).unwrap_or(false);
    let draft = v.get("draft").and_then(|x| x.as_bool()).unwrap_or(false);
    let assets_count = v
        .get("assets")
        .and_then(|x| x.as_array())
        .map(|arr| arr.len())
        .unwrap_or(0);

    Some(ProjectLatestReleaseInfo {
        service: service.to_string(),
        repo_slug: slug.to_string(),
        tag_name,
        name,
        body,
        html_url,
        target_commitish,
        published_at,
        prerelease,
        draft,
        assets_count,
    })
}

pub async fn fetch_project_latest_release_api(
    root_path: Option<&str>,
    git_dir_override: Option<&str>,
    remote_repo: Option<&str>,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
) -> Result<Option<ProjectLatestReleaseInfo>, String> {
    let (service, api_base) = resolve_git_api_endpoint(git_service, git_service_url);
    let origin_remote = root_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|rp| {
            project::run_git_args(rp, git_dir_override, &["remote", "get-url", "origin"]).ok()
        })
        .unwrap_or_default();

    let slug = remote_repo
        .and_then(|r| extract_remote_slug_for_service(r, service))
        .or_else(|| extract_remote_slug_for_service(&origin_remote, service));
    let Some(slug) = slug else {
        return Ok(None);
    };

    let token = resolve_github_token(git_service_token);
    let client = build_github_client()?;

    if service == "gitlab" {
        let encoded = percent_encode_component(&slug);
        let url = format!("{api_base}/projects/{encoded}/releases?per_page=1");
        let mut req = client.get(&url).header("Accept", "application/json");
        if let Some(ref tok) = token {
            req = req.header("PRIVATE-TOKEN", tok.as_str());
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Сетевая ошибка при получении релиза GitLab: {e}"))?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !resp.status().is_success() {
            return Err(format!(
                "GitLab releases вернул HTTP {}",
                resp.status()
            ));
        }
        let items: Vec<Value> = resp.json().await.unwrap_or_default();
        let Some(first) = items.first() else {
            return Ok(None);
        };
        let Some(tag_name) = first
            .get("tag_name")
            .and_then(|x| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
        else {
            return Ok(None);
        };
        let name = first
            .get("name")
            .and_then(|x| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&tag_name)
            .to_string();
        let body = first
            .get("description")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let web_base = git_service_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("https://gitlab.com")
            .trim_end_matches('/');
        let html_url = first
            .get("_links")
            .and_then(|l| l.get("self"))
            .and_then(|x| x.as_str())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("{web_base}/{slug}/-/releases/{tag_name}"));
        let target_commitish = first
            .get("commit")
            .and_then(|c| c.get("id"))
            .and_then(|x| x.as_str())
            .map(ToString::to_string);
        let published_at = first
            .get("released_at")
            .or_else(|| first.get("created_at"))
            .and_then(|x| x.as_str())
            .map(ToString::to_string);
        let prerelease = first
            .get("upcoming_release")
            .and_then(|x| x.as_bool())
            .unwrap_or(false);
        let links_count = first
            .get("assets")
            .and_then(|a| a.get("links"))
            .and_then(|x| x.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        let sources_count = first
            .get("assets")
            .and_then(|a| a.get("sources"))
            .and_then(|x| x.as_array())
            .map(|a| a.len())
            .unwrap_or(0);

        return Ok(Some(ProjectLatestReleaseInfo {
            service: "gitlab".to_string(),
            repo_slug: slug,
            tag_name,
            name,
            body,
            html_url,
            target_commitish,
            published_at,
            prerelease,
            draft: false,
            assets_count: links_count + sources_count,
        }));
    }

    if service == "gitea" {
        let mut req = client
            .get(format!("{api_base}/repos/{slug}/releases/latest"))
            .header("Accept", "application/json");
        if let Some(ref tok) = token {
            req = req.header("Authorization", format!("token {tok}"));
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Сетевая ошибка при получении релиза Gitea: {e}"))?;
        if resp.status().is_success() {
            let v: Value = resp.json().await.unwrap_or_default();
            return Ok(parse_github_release_json(&v, "gitea", &slug));
        }
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            let mut list_req = client
                .get(format!("{api_base}/repos/{slug}/releases?limit=5&draft=false"))
                .header("Accept", "application/json");
            if let Some(ref tok) = token {
                list_req = list_req.header("Authorization", format!("token {tok}"));
            }
            if let Ok(lr) = list_req.send().await {
                if lr.status().is_success() {
                    let arr: Vec<Value> = lr.json().await.unwrap_or_default();
                    for item in arr {
                        if let Some(parsed) = parse_github_release_json(&item, "gitea", &slug) {
                            if !parsed.draft {
                                return Ok(Some(parsed));
                            }
                        }
                    }
                }
            }
            return Ok(None);
        }
        return Err(format!("Gitea releases вернул HTTP {}", resp.status()));
    }

    // GitHub: prefer authenticated REST API when token is set; otherwise / on rate-limit use zero-quota releases.atom
    if let Some(ref tok) = token {
        let latest_resp = client
            .get(format!("{api_base}/repos/{slug}/releases/latest"))
            .header("Accept", "application/vnd.github+json")
            .bearer_auth(tok.as_str())
            .send()
            .await;

        match latest_resp {
            Ok(r) if r.status().is_success() => {
                let v: Value = r.json().await.unwrap_or_default();
                return Ok(parse_github_release_json(&v, "github", &slug));
            }
            Ok(r) if r.status() == reqwest::StatusCode::NOT_FOUND => {
                // Fallback: repository may only have prereleases; check recent releases list
                if let Ok(lr) = client
                    .get(format!("{api_base}/repos/{slug}/releases?per_page=5"))
                    .header("Accept", "application/vnd.github+json")
                    .bearer_auth(tok.as_str())
                    .send()
                    .await
                {
                    if lr.status().is_success() {
                        let arr: Vec<Value> = lr.json().await.unwrap_or_default();
                        for item in arr {
                            if let Some(parsed) = parse_github_release_json(&item, "github", &slug) {
                                if !parsed.draft {
                                    return Ok(Some(parsed));
                                }
                            }
                        }
                    }
                }
                return Ok(None);
            }
            Ok(r) if matches!(r.status().as_u16(), 403 | 429) => {
                // Fall through to Atom feed below
            }
            Ok(r) => {
                return Err(format!("GitHub releases вернул HTTP {}", r.status()));
            }
            Err(e) => {
                return Err(format!("Сетевая ошибка при получении релиза GitHub: {e}"));
            }
        }
    }

    // Zero-quota public Atom feed fallback for GitHub
    let web_base = git_service_url
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains("api.github.com"))
        .unwrap_or("https://github.com")
        .trim_end_matches('/');
    let atom_url = format!("{web_base}/{slug}/releases.atom");
    if let Ok(resp) = client.get(&atom_url).send().await {
        if resp.status().is_success() {
            if let Ok(xml) = resp.text().await {
                if let Some(atom_release) = parse_latest_github_atom_entry(&xml, web_base, &slug) {
                    // GitHub's releases.atom includes bare/annotated Git tags (e.g. `git tag -a v0.8.18 -m "Release v0.8.18"`)
                    // BEFORE `publish-release` actually publishes the GitHub Release with CHANGELOG notes & assets.
                    // When the Atom entry looks like a tag-only stub and we did not already hit a rate-limit with a token,
                    // verify whether a real GitHub Release exists for that tag.
                    if token.is_none() && is_stub_release_body(&atom_release.tag_name, &atom_release.body) {
                        let encoded_tag = percent_encode_component(&atom_release.tag_name);
                        let tag_release_url = format!("{api_base}/repos/{slug}/releases/tags/{encoded_tag}");
                        if let Ok(tag_resp) = client
                            .get(&tag_release_url)
                            .header("Accept", "application/vnd.github+json")
                            .send()
                            .await
                        {
                            if tag_resp.status().is_success() {
                                let v: Value = tag_resp.json().await.unwrap_or_default();
                                if let Some(parsed) = parse_github_release_json(&v, "github", &slug) {
                                    if !parsed.draft {
                                        return Ok(Some(parsed));
                                    }
                                }
                            } else if tag_resp.status() == reqwest::StatusCode::NOT_FOUND {
                                // Confirmed: this tag is ONLY a bare Git tag, NOT a published GitHub Release yet.
                                // Fall back to the actual latest published release (if any) instead of announcing a premature stub.
                                if let Ok(latest_pub) = client
                                    .get(format!("{api_base}/repos/{slug}/releases/latest"))
                                    .header("Accept", "application/vnd.github+json")
                                    .send()
                                    .await
                                {
                                    if latest_pub.status().is_success() {
                                        let v: Value = latest_pub.json().await.unwrap_or_default();
                                        return Ok(parse_github_release_json(&v, "github", &slug));
                                    }
                                }
                                return Ok(None);
                            }
                        }
                    }
                    return Ok(Some(atom_release));
                }
            }
        }
    }
    Ok(None)
}

fn is_stub_release_body(tag_name: &str, raw_body: &str) -> bool {
    let non_empty: Vec<&str> = raw_body
        .lines()
        .map(|l| l.trim().trim_start_matches('#').trim())
        .filter(|l| !l.is_empty())
        .collect();
    if non_empty.is_empty() {
        return true;
    }
    if non_empty.len() > 1 {
        return false;
    }
    let single = non_empty[0]
        .trim_end_matches(|c: char| matches!(c, '.' | '!' | '…' | ' '))
        .to_lowercase();
    let tag_lower = tag_name
        .trim()
        .trim_start_matches("refs/tags/")
        .to_lowercase();
    let ver_lower = tag_lower.trim_start_matches('v').to_string();
    if single == tag_lower
        || (!ver_lower.is_empty() && single == ver_lower)
        || single == format!("release {tag_lower}")
        || (!ver_lower.is_empty() && single == format!("release {ver_lower}"))
        || single == format!("tag {tag_lower}")
        || single == format!("релиз {tag_lower}")
    {
        return true;
    }
    false
}

fn percent_encode_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.as_bytes() {
        let ch = *byte as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        }
    }
    out
}

fn resolve_git_api_endpoint(
    git_service: Option<&str>,
    git_service_url: Option<&str>,
) -> (&'static str, String) {
    let svc_lower = git_service.map(str::trim).unwrap_or("").to_ascii_lowercase();
    let raw_url = git_service_url
        .map(str::trim)
        .unwrap_or("")
        .trim_end_matches('/');
    let combined = format!("{svc_lower} {}", raw_url.to_ascii_lowercase());

    if combined.contains("gitlab") {
        let base = if raw_url.is_empty() || raw_url.eq_ignore_ascii_case("https://gitlab.com") {
            "https://gitlab.com/api/v4".to_string()
        } else if raw_url.ends_with("/api/v4") {
            raw_url.to_string()
        } else {
            format!("{raw_url}/api/v4")
        };
        return ("gitlab", base);
    }

    if svc_lower == "gitea"
        || combined.contains("gitea")
        || combined.contains("forgejo")
        || combined.contains("codeberg.org")
    {
        let base = if raw_url.is_empty() {
            "https://codeberg.org/api/v1".to_string()
        } else if raw_url.ends_with("/api/v1") {
            raw_url.to_string()
        } else {
            format!("{raw_url}/api/v1")
        };
        return ("gitea", base);
    }

    ("github", resolve_github_api_base(git_service_url))
}

pub async fn list_user_git_repos_api(
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
    query: Option<&str>,
    limit: Option<u64>,
) -> Result<Vec<RemoteGitRepoSummary>, String> {
    let token = resolve_github_token(git_service_token).ok_or_else(|| {
        "Токен Git-сервиса не задан. Укажите токен в Настройках → Git-хостинг.".to_string()
    })?;
    let (service, api_base) = resolve_git_api_endpoint(git_service, git_service_url);
    let client = build_github_client()?;
    let eff_limit = limit.unwrap_or(60).clamp(1, 100);
    let q_trim = query.map(str::trim).unwrap_or("").to_ascii_lowercase();

    let url = match service {
        "gitlab" => {
            if q_trim.is_empty() {
                format!("{api_base}/projects?membership=true&simple=false&order_by=last_activity_at&sort=desc&per_page={eff_limit}")
            } else {
                format!(
                    "{api_base}/projects?membership=true&simple=false&order_by=last_activity_at&sort=desc&per_page={eff_limit}&search={}",
                    percent_encode_component(&q_trim)
                )
            }
        }
        "gitea" => format!("{api_base}/user/repos?limit={eff_limit}"),
        _ => format!(
            "{api_base}/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page={eff_limit}"
        ),
    };

    let mut req = client.get(&url);
    req = match service {
        "gitlab" => req
            .header("Accept", "application/json")
            .header("PRIVATE-TOKEN", token.as_str()),
        "gitea" => req
            .header("Accept", "application/json")
            .header("Authorization", format!("token {token}")),
        _ => req
            .header("Accept", "application/vnd.github+json")
            .bearer_auth(token.as_str()),
    };

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Сетевая ошибка при получении репозиториев ({service}): {e}"))?;
    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Git API ({service}) вернул HTTP {code}: {}",
            truncate_output(body, 300)
        ));
    }

    let items: Vec<Value> = resp
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора списка репозиториев ({service}): {e}"))?;

    let mut repos: Vec<RemoteGitRepoSummary> = items
        .into_iter()
        .map(|v| {
            if service == "gitlab" {
                let full_name = v
                    .get("path_with_namespace")
                    .or_else(|| v.get("name"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let name = v
                    .get("path")
                    .or_else(|| v.get("name"))
                    .and_then(|x| x.as_str())
                    .unwrap_or(&full_name)
                    .to_string();
                let owner = v
                    .get("namespace")
                    .and_then(|n| n.get("full_path"))
                    .and_then(|x| x.as_str())
                    .map(ToString::to_string)
                    .unwrap_or_else(|| full_name.split('/').next().unwrap_or("").to_string());
                let vis = v
                    .get("visibility")
                    .and_then(|x| x.as_str())
                    .unwrap_or("private");
                RemoteGitRepoSummary {
                    full_name,
                    name,
                    owner,
                    html_url: v
                        .get("web_url")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    description: v
                        .get("description")
                        .and_then(|x| x.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(ToString::to_string),
                    is_private: vis != "public",
                    default_branch: v
                        .get("default_branch")
                        .and_then(|x| x.as_str())
                        .unwrap_or("main")
                        .to_string(),
                    updated_at: v
                        .get("last_activity_at")
                        .and_then(|x| x.as_str())
                        .map(ToString::to_string),
                    language: None,
                }
            } else {
                let owner = v
                    .get("owner")
                    .and_then(|o| o.get("login").or_else(|| o.get("username")))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let name = v
                    .get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let full_name = v
                    .get("full_name")
                    .and_then(|x| x.as_str())
                    .map(ToString::to_string)
                    .unwrap_or_else(|| {
                        if !owner.is_empty() && !name.is_empty() {
                            format!("{owner}/{name}")
                        } else {
                            name.clone()
                        }
                    });
                RemoteGitRepoSummary {
                    full_name,
                    name,
                    owner,
                    html_url: v
                        .get("html_url")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                    description: v
                        .get("description")
                        .and_then(|x| x.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(ToString::to_string),
                    is_private: v.get("private").and_then(|x| x.as_bool()).unwrap_or(false),
                    default_branch: v
                        .get("default_branch")
                        .and_then(|x| x.as_str())
                        .unwrap_or("main")
                        .to_string(),
                    updated_at: v
                        .get("updated_at")
                        .or_else(|| v.get("pushed_at"))
                        .and_then(|x| x.as_str())
                        .map(ToString::to_string),
                    language: v
                        .get("language")
                        .and_then(|x| x.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(ToString::to_string),
                }
            }
        })
        .collect();

    if !q_trim.is_empty() {
        repos.retain(|r| {
            r.full_name.to_ascii_lowercase().contains(&q_trim)
                || r.description
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(&q_trim)
        });
    }
    repos.truncate(eff_limit as usize);
    Ok(repos)
}

#[allow(clippy::too_many_arguments)]
async fn execute_remote_repo_read_tool(
    root_path: &str,
    git_dir_override: Option<&str>,
    tool_name: &str,
    args: &Value,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
) -> AgentToolExecutionResult {
    let (service, api_base) = resolve_git_api_endpoint(git_service, git_service_url);
    let token = resolve_github_token(git_service_token);

    if tool_name == "remote_repo_list_user_repos" {
        let query = arg_str(args, &["query", "q"]);
        let limit = args.get("limit").and_then(|v| v.as_u64());
        return match list_user_git_repos_api(
            git_service,
            git_service_url,
            git_service_token,
            query,
            limit,
        )
        .await
        {
            Ok(repos) => {
                let body = if repos.is_empty() {
                    "Репозиториев не найдено.".to_string()
                } else {
                    repos
                        .iter()
                        .map(|r| {
                            format!(
                                "- {} ({}, ветка: {}){}{}",
                                r.full_name,
                                if r.is_private { "private" } else { "public" },
                                r.default_branch,
                                r.language
                                    .as_deref()
                                    .map(|l| format!(" · {l}"))
                                    .unwrap_or_default(),
                                r.description
                                    .as_deref()
                                    .map(|d| format!(" — {}", truncate_output(d.to_string(), 100)))
                                    .unwrap_or_default()
                            )
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                };
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Найдено репозиториев пользователя: {}", repos.len()),
                    output: truncate_output(body, 9000),
                }
            }
            Err(err) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Не удалось получить список репозиториев".to_string(),
                output: err,
            },
        };
    }

    let client = match build_github_client() {
        Ok(c) => c,
        Err(err) => {
            return AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Ошибка HTTP-клиента".to_string(),
                output: err,
            };
        }
    };

    let apply_auth = |mut rb: reqwest::RequestBuilder, accept: &str| -> reqwest::RequestBuilder {
        rb = rb.header("Accept", accept);
        if let Some(ref tok) = token {
            rb = match service {
                "gitlab" => rb.header("PRIVATE-TOKEN", tok.as_str()),
                "gitea" => rb.header("Authorization", format!("token {tok}")),
                _ => rb.bearer_auth(tok.as_str()),
            };
        }
        rb
    };

    if tool_name == "remote_repo_search_code" {
        let Some(query) = arg_str(args, &["query", "q"]).map(str::trim).filter(|s| !s.is_empty()) else {
            return AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Не указан параметр query".to_string(),
                output: "Ожидается {\"query\": \"текст\", \"repo\": \"owner/repo (опц.)\"}".to_string(),
            };
        };
        let repo_slug = arg_str(args, &["repo"]).and_then(extract_github_slug_from_remote);
        if service == "gitlab" {
            let Some(ref slug) = repo_slug else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Для поиска в GitLab укажите repo (group/project)".to_string(),
                    output: "Передайте {\"query\": \"...\", \"repo\": \"group/project\"}.".to_string(),
                };
            };
            let url = format!(
                "{api_base}/projects/{}/search?scope=blobs&search={}",
                percent_encode_component(slug),
                percent_encode_component(query)
            );
            return match apply_auth(client.get(&url), "application/json").send().await {
                Ok(r) if r.status().is_success() => {
                    let rows: Vec<Value> = r.json().await.unwrap_or_default();
                    let body = if rows.is_empty() {
                        format!("Совпадений по «{query}» в {slug} не найдено.")
                    } else {
                        rows.iter()
                            .take(25)
                            .map(|it| {
                                let p = it.get("path").and_then(|x| x.as_str()).unwrap_or("");
                                let ln = it.get("startline").and_then(|x| x.as_u64()).unwrap_or(1);
                                let data = it.get("data").and_then(|x| x.as_str()).unwrap_or("").trim();
                                format!("- {slug}:{p}:{ln} → {}", truncate_output(data.to_string(), 160))
                            })
                            .collect::<Vec<_>>()
                            .join("\n")
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("Поиск кода GitLab: найдено {}", rows.len()),
                        output: truncate_output(body, 9000),
                    }
                }
                Ok(r) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Ошибка поиска GitLab HTTP {}", r.status()),
                    output: truncate_output(r.text().await.unwrap_or_default(), 600),
                },
                Err(e) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Сетевая ошибка поиска кода".to_string(),
                    output: e.to_string(),
                },
            };
        }

        let q_expr = if let Some(ref slug) = repo_slug {
            format!("{query} repo:{slug}")
        } else {
            query.to_string()
        };
        let url = format!(
            "{api_base}/search/code?q={}&per_page=25",
            percent_encode_component(&q_expr)
        );
        return match apply_auth(client.get(&url), "application/vnd.github.text-match+json")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => {
                let data: Value = r.json().await.unwrap_or_default();
                let total = data.get("total_count").and_then(|x| x.as_u64()).unwrap_or(0);
                let items = data
                    .get("items")
                    .and_then(|x| x.as_array())
                    .cloned()
                    .unwrap_or_default();
                let body = if items.is_empty() {
                    format!("Совпадений по «{query}» не найдено.")
                } else {
                    items
                        .iter()
                        .map(|it| {
                            let rname = it
                                .get("repository")
                                .and_then(|r| r.get("full_name"))
                                .and_then(|x| x.as_str())
                                .unwrap_or_else(|| repo_slug.as_deref().unwrap_or(""));
                            let p = it.get("path").and_then(|x| x.as_str()).unwrap_or("");
                            format!("- {rname}: {p}")
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                };
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Поиск кода ({}): {} (всего {total})", service, items.len()),
                    output: truncate_output(body, 9000),
                }
            }
            Ok(r) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: format!("Ошибка поиска кода HTTP {}", r.status()),
                output: truncate_output(r.text().await.unwrap_or_default(), 600),
            },
            Err(e) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Сетевая ошибка поиска кода".to_string(),
                output: e.to_string(),
            },
        };
    }

    let remote_origin = if !root_path.trim().is_empty() {
        project::run_git_args(root_path, git_dir_override, &["remote", "get-url", "origin"])
            .unwrap_or_default()
    } else {
        String::new()
    };
    let Some(slug) = arg_str(args, &["repo"])
        .and_then(extract_github_slug_from_remote)
        .or_else(|| extract_github_slug_from_remote(&remote_origin))
    else {
        return AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: tool_name.to_string(),
            summary: "Не указан репозиторий (owner/repo)".to_string(),
            output: "Передайте {\"repo\": \"owner/repo\", ...}.".to_string(),
        };
    };

    if tool_name == "remote_repo_list_files" {
        let path = arg_str(args, &["path", "dir"])
            .unwrap_or("")
            .trim()
            .trim_matches('/');
        let branch = arg_str(args, &["branch", "ref"])
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let recursive = args
            .get("recursive")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        if service == "gitlab" {
            let mut url = format!(
                "{api_base}/projects/{}/repository/tree?per_page=100",
                percent_encode_component(&slug)
            );
            if !path.is_empty() {
                url.push_str(&format!("&path={}", percent_encode_component(path)));
            }
            if let Some(b) = branch {
                url.push_str(&format!("&ref={}", percent_encode_component(b)));
            }
            if recursive {
                url.push_str("&recursive=true");
            }
            return match apply_auth(client.get(&url), "application/json").send().await {
                Ok(r) if r.status().is_success() => {
                    let rows: Vec<Value> = r.json().await.unwrap_or_default();
                    let body = rows
                        .iter()
                        .take(220)
                        .map(|e| {
                            let kind = e.get("type").and_then(|x| x.as_str()).unwrap_or("blob");
                            let p = e.get("path").and_then(|x| x.as_str()).unwrap_or("");
                            format!("{} {p}", if kind == "tree" { "[dir]" } else { "[file]" })
                        })
                        .collect::<Vec<_>>()
                        .join("\n");
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("{slug}: записей {}", rows.len()),
                        output: truncate_output(body, 9000),
                    }
                }
                Ok(r) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("GitLab tree HTTP {}", r.status()),
                    output: truncate_output(r.text().await.unwrap_or_default(), 600),
                },
                Err(e) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Сетевая ошибка list_files".to_string(),
                    output: e.to_string(),
                },
            };
        }

        if recursive && service == "github" {
            let ref_name = if let Some(b) = branch {
                b.to_string()
            } else {
                let info_url = format!("{api_base}/repos/{slug}");
                match apply_auth(client.get(&info_url), "application/vnd.github+json")
                    .send()
                    .await
                {
                    Ok(r) if r.status().is_success() => {
                        let v: Value = r.json().await.unwrap_or_default();
                        v.get("default_branch")
                            .and_then(|x| x.as_str())
                            .unwrap_or("main")
                            .to_string()
                    }
                    _ => "main".to_string(),
                }
            };
            let url = format!(
                "{api_base}/repos/{slug}/git/trees/{}?recursive=1",
                percent_encode_component(&ref_name)
            );
            return match apply_auth(client.get(&url), "application/vnd.github+json")
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => {
                    let v: Value = r.json().await.unwrap_or_default();
                    let tree = v
                        .get("tree")
                        .and_then(|x| x.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let filtered: Vec<String> = tree
                        .iter()
                        .filter_map(|e| {
                            let p = e.get("path").and_then(|x| x.as_str())?;
                            if !path.is_empty() && !p.starts_with(path) {
                                return None;
                            }
                            let t = e.get("type").and_then(|x| x.as_str()).unwrap_or("blob");
                            Some(format!("{} {p}", if t == "tree" { "[dir]" } else { "[file]" }))
                        })
                        .collect();
                    let count = filtered.len();
                    let body = filtered.into_iter().take(250).collect::<Vec<_>>().join("\n");
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("{slug} ({ref_name}): записей {count}"),
                        output: truncate_output(body, 9000),
                    }
                }
                Ok(r) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("GitHub tree HTTP {}", r.status()),
                    output: truncate_output(r.text().await.unwrap_or_default(), 600),
                },
                Err(e) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Сетевая ошибка list_files".to_string(),
                    output: e.to_string(),
                },
            };
        }

        let encoded_path = path
            .split('/')
            .filter(|s| !s.is_empty())
            .map(percent_encode_component)
            .collect::<Vec<_>>()
            .join("/");
        let mut url = if encoded_path.is_empty() {
            format!("{api_base}/repos/{slug}/contents")
        } else {
            format!("{api_base}/repos/{slug}/contents/{encoded_path}")
        };
        if let Some(b) = branch {
            url.push_str(&format!("?ref={}", percent_encode_component(b)));
        }
        return match apply_auth(client.get(&url), "application/vnd.github+json")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => {
                let v: Value = r.json().await.unwrap_or_default();
                let items = if let Some(arr) = v.as_array() {
                    arr.clone()
                } else {
                    vec![v]
                };
                let body = items
                    .iter()
                    .take(220)
                    .map(|it| {
                        let t = it.get("type").and_then(|x| x.as_str()).unwrap_or("file");
                        let p = it.get("path").and_then(|x| x.as_str()).unwrap_or("");
                        let sz = it.get("size").and_then(|x| x.as_u64());
                        if t != "dir" {
                            if let Some(s) = sz {
                                return format!("[file] {p} ({s} B)");
                            }
                        }
                        format!("{} {p}", if t == "dir" { "[dir]" } else { "[file]" })
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("{slug}/{}: записей {}", if path.is_empty() { "." } else { path }, items.len()),
                    output: truncate_output(body, 9000),
                }
            }
            Ok(r) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: format!("HTTP {} при чтении {slug}/{path}", r.status()),
                output: truncate_output(r.text().await.unwrap_or_default(), 600),
            },
            Err(e) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Сетевая ошибка list_files".to_string(),
                output: e.to_string(),
            },
        };
    }

    if tool_name == "remote_repo_read_file" {
        let Some(path) = arg_str(args, &["path", "file", "relative_path"])
            .map(|s| s.trim().trim_start_matches('/'))
            .filter(|s| !s.is_empty())
        else {
            return AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: "Не указан параметр path".to_string(),
                output: "Ожидается {\"repo\": \"owner/repo\", \"path\": \"src/main.ts\"}".to_string(),
            };
        };
        let branch = arg_str(args, &["branch", "ref"])
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let offset = args
            .get("offset")
            .or_else(|| args.get("start_line"))
            .and_then(|v| v.as_u64())
            .unwrap_or(1)
            .max(1) as usize;
        let limit = args
            .get("limit")
            .or_else(|| args.get("line_count"))
            .and_then(|v| v.as_u64())
            .unwrap_or(250)
            .clamp(1, 800) as usize;

        let raw_text_res: Result<String, String> = if service == "gitlab" {
            let ref_param = branch.unwrap_or("HEAD");
            let url = format!(
                "{api_base}/projects/{}/repository/files/{}/raw?ref={}",
                percent_encode_component(&slug),
                percent_encode_component(path),
                percent_encode_component(ref_param)
            );
            match apply_auth(client.get(&url), "text/plain").send().await {
                Ok(r) if r.status().is_success() => r.text().await.map_err(|e| e.to_string()),
                Ok(r) => Err(format!(
                    "HTTP {}: {}",
                    r.status(),
                    truncate_output(r.text().await.unwrap_or_default(), 400)
                )),
                Err(e) => Err(e.to_string()),
            }
        } else {
            let encoded_path = path
                .split('/')
                .filter(|s| !s.is_empty())
                .map(percent_encode_component)
                .collect::<Vec<_>>()
                .join("/");
            let mut url = format!("{api_base}/repos/{slug}/contents/{encoded_path}");
            if let Some(b) = branch {
                url.push_str(&format!("?ref={}", percent_encode_component(b)));
            }
            match apply_auth(client.get(&url), "application/vnd.github+json")
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => {
                    let v: Value = r.json().await.unwrap_or_default();
                    let enc = v.get("encoding").and_then(|x| x.as_str()).unwrap_or("");
                    if let Some(b64) = v.get("content").and_then(|x| x.as_str()).filter(|_| enc == "base64") {
                        use base64::Engine as _;
                        let cleaned: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
                        base64::engine::general_purpose::STANDARD
                            .decode(&cleaned)
                            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
                            .map_err(|e| format!("Ошибка декодирования base64: {e}"))
                    } else if let Some(dl) = v.get("download_url").and_then(|x| x.as_str()) {
                        match client.get(dl).send().await {
                            Ok(dr) if dr.status().is_success() => {
                                dr.text().await.map_err(|e| e.to_string())
                            }
                            Ok(dr) => Err(format!("download_url HTTP {}", dr.status())),
                            Err(e) => Err(e.to_string()),
                        }
                    } else {
                        Err("API не вернул содержимое файла (возможно, это директория).".to_string())
                    }
                }
                Ok(r) => Err(format!(
                    "HTTP {}: {}",
                    r.status(),
                    truncate_output(r.text().await.unwrap_or_default(), 400)
                )),
                Err(e) => Err(e.to_string()),
            }
        };

        return match raw_text_res {
            Ok(content) => {
                let lines: Vec<&str> = content.lines().collect();
                let total = lines.len();
                let start_idx = offset.saturating_sub(1).min(total);
                let end_idx = (start_idx + limit).min(total);
                let numbered = lines[start_idx..end_idx]
                    .iter()
                    .enumerate()
                    .map(|(i, l)| format!("{}: {}", start_idx + i + 1, l))
                    .collect::<Vec<_>>()
                    .join("\n");
                AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!(
                        "Прочитан {slug}:{path} (строки {}–{} из {total})",
                        if total == 0 { 0 } else { start_idx + 1 },
                        end_idx
                    ),
                    output: truncate_output(numbered, 12000),
                }
            }
            Err(err) => AgentToolExecutionResult {
                status: "error".to_string(),
                tool_name: tool_name.to_string(),
                summary: format!("Ошибка чтения {slug}:{path}"),
                output: err,
            },
        };
    }

    AgentToolExecutionResult {
        status: "error".to_string(),
        tool_name: tool_name.to_string(),
        summary: format!("Неизвестный инструмент: {tool_name}"),
        output: "Используйте remote_repo_list_user_repos, remote_repo_list_files, remote_repo_read_file или remote_repo_search_code.".to_string(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubRepoSummary {
    pub full_name: String,
    pub name: String,
    pub owner: String,
    pub html_url: String,
    pub clone_url: String,
    pub ssh_url: String,
    pub private: bool,
    pub default_branch: String,
    pub description: String,
    pub open_issues_count: u64,
    pub stargazers_count: u64,
    pub forks_count: u64,
}

fn resolve_github_api_base(git_service_url: Option<&str>) -> String {
    let raw = git_service_url
        .map(str::trim)
        .unwrap_or("")
        .trim_end_matches('/');
    if raw.is_empty()
        || raw.eq_ignore_ascii_case("https://github.com")
        || raw.eq_ignore_ascii_case("http://github.com")
        || raw.eq_ignore_ascii_case("github.com")
    {
        return "https://api.github.com".to_string();
    }
    if raw.contains("api.github.com") || raw.ends_with("/api/v3") {
        return raw.to_string();
    }
    format!("{raw}/api/v3")
}

fn resolve_github_token(ui_token: Option<&str>) -> Option<String> {
    if let Some(t) = ui_token.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(t.to_string());
    }
    std::env::var("GITHUB_TOKEN")
        .ok()
        .or_else(|| std::env::var("GH_TOKEN").ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn build_github_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent(concat!("mwai-desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Ошибка создания HTTP-клиента GitHub: {e}"))
}

fn parse_github_repo_summary(v: &Value) -> GitHubRepoSummary {
    let name = v
        .get("name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let owner = v
        .get("owner")
        .and_then(|o| o.get("login"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let full_name = v
        .get("full_name")
        .and_then(|x| x.as_str())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            if !owner.is_empty() && !name.is_empty() {
                format!("{owner}/{name}")
            } else {
                name.clone()
            }
        });
    GitHubRepoSummary {
        full_name,
        name,
        owner,
        html_url: v
            .get("html_url")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        clone_url: v
            .get("clone_url")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        ssh_url: v
            .get("ssh_url")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        private: v.get("private").and_then(|x| x.as_bool()).unwrap_or(false),
        default_branch: v
            .get("default_branch")
            .and_then(|x| x.as_str())
            .unwrap_or("main")
            .to_string(),
        description: v
            .get("description")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        open_issues_count: v
            .get("open_issues_count")
            .and_then(|x| x.as_u64())
            .unwrap_or(0),
        stargazers_count: v
            .get("stargazers_count")
            .and_then(|x| x.as_u64())
            .unwrap_or(0),
        forks_count: v.get("forks_count").and_then(|x| x.as_u64()).unwrap_or(0),
    }
}

fn extract_github_slug_from_remote(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path_part = if let Some(rest) = trimmed.strip_prefix("git@") {
        rest.split_once(':').map(|(_, p)| p).unwrap_or("")
    } else if let Some(idx) = trimmed.find("://") {
        let after = &trimmed[idx + 3..];
        after.split_once('/').map(|(_, p)| p).unwrap_or("")
    } else {
        trimmed
    };
    let clean = path_part
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_matches('/')
        .trim_end_matches(".git")
        .trim_matches('/');
    let parts: Vec<&str> = clean.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() >= 2 {
        Some(format!("{}/{}", parts[0], parts[1]))
    } else {
        None
    }
}

fn sanitize_repo_name_for_github(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some((_, repo)) = trimmed.rsplit_once('/') {
        repo.trim().trim_end_matches(".git").to_string()
    } else {
        trimmed.trim_end_matches(".git").to_string()
    }
}

async fn fetch_authenticated_github_login(
    client: &reqwest::Client,
    api_base: &str,
    token: &str,
) -> Result<String, String> {
    let resp = client
        .get(format!("{api_base}/user"))
        .header("Accept", "application/vnd.github+json")
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("Сетевая ошибка при запросе /user: {e}"))?;
    if !resp.status().is_success() {
        let code = resp.status();
        return Err(format!(
            "Не удалось определить аккаунт GitHub (HTTP {code}). Проверьте токен GitHub."
        ));
    }
    let body: Value = resp.json().await.unwrap_or_default();
    body.get("login")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "GitHub API /user не вернул поле login".to_string())
}

pub async fn github_find_repo_exact(
    repo_name: &str,
    owner: Option<&str>,
    service_url: Option<&str>,
    token_opt: Option<&str>,
) -> Result<Option<GitHubRepoSummary>, String> {
    let trimmed_input = repo_name.trim();
    if trimmed_input.is_empty() {
        return Err("Не указано имя репозитория для поиска на GitHub".to_string());
    }
    let api_base = resolve_github_api_base(service_url);
    let token = resolve_github_token(token_opt);
    let client = build_github_client()?;

    let slug = if let Some(parsed) = extract_github_slug_from_remote(trimmed_input) {
        if trimmed_input.contains('/') {
            parsed
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    let (resolved_owner, resolved_name) = if !slug.is_empty() {
        let mut parts = slug.splitn(2, '/');
        (
            parts.next().unwrap_or("").to_string(),
            parts.next().unwrap_or("").to_string(),
        )
    } else {
        let clean_name = sanitize_repo_name_for_github(trimmed_input);
        let owner_name = if let Some(o) = owner.map(str::trim).filter(|s| !s.is_empty()) {
            o.to_string()
        } else if let Some(ref tok) = token {
            fetch_authenticated_github_login(&client, &api_base, tok).await?
        } else {
            return Err(
                "Укажите владельца (owner/repo) или настройте токен GitHub, чтобы искать по точному имени репозитория."
                    .to_string(),
            );
        };
        (owner_name, clean_name)
    };

    let url = format!("{api_base}/repos/{resolved_owner}/{resolved_name}");
    let mut req = client
        .get(&url)
        .header("Accept", "application/vnd.github+json");
    if let Some(ref tok) = token {
        req = req.bearer_auth(tok);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Сетевая ошибка при поиске репозитория {resolved_owner}/{resolved_name}: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        let code = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!(
            "GitHub API вернул HTTP {code} для {resolved_owner}/{resolved_name}: {}",
            truncate_output(text, 400)
        ));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора ответа GitHub API: {e}"))?;
    Ok(Some(parse_github_repo_summary(&json)))
}

#[allow(clippy::too_many_arguments)]
pub async fn github_create_repo_api(
    repo_name: &str,
    owner: Option<&str>,
    description: Option<&str>,
    private: bool,
    auto_init: bool,
    service_url: Option<&str>,
    token_opt: Option<&str>,
) -> Result<GitHubRepoSummary, String> {
    let token = resolve_github_token(token_opt).ok_or_else(|| {
        "Для создания репозитория на GitHub требуется токен доступа (укажите его в Настройках → Git-хостинг)."
            .to_string()
    })?;
    let trimmed_input = repo_name.trim();
    if trimmed_input.is_empty() {
        return Err("Не указано имя нового репозитория".to_string());
    }

    let (parsed_owner, parsed_name) = if let Some((o, n)) = trimmed_input.split_once('/') {
        (Some(o.trim().to_string()), sanitize_repo_name_for_github(n))
    } else {
        (
            owner.map(str::trim).filter(|s| !s.is_empty()).map(ToString::to_string),
            sanitize_repo_name_for_github(trimmed_input),
        )
    };
    if parsed_name.is_empty() {
        return Err("Некорректное имя репозитория для GitHub".to_string());
    }

    let api_base = resolve_github_api_base(service_url);
    let client = build_github_client()?;
    let auth_login = fetch_authenticated_github_login(&client, &api_base, &token).await?;

    let create_url = match parsed_owner.as_deref() {
        Some(target_owner) if !target_owner.eq_ignore_ascii_case(&auth_login) => {
            format!("{api_base}/orgs/{target_owner}/repos")
        }
        _ => format!("{api_base}/user/repos"),
    };

    let payload = serde_json::json!({
        "name": parsed_name,
        "description": description.unwrap_or("").trim(),
        "private": private,
        "auto_init": auto_init,
    });

    let resp = client
        .post(&create_url)
        .header("Accept", "application/vnd.github+json")
        .bearer_auth(&token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Сетевая ошибка при создании репозитория: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "GitHub API не смог создать репозиторий (HTTP {code}): {}",
            truncate_output(err_body, 600)
        ));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора ответа создания репозитория: {e}"))?;
    Ok(parse_github_repo_summary(&json))
}

fn extract_last_page_from_link_header(link: &str) -> Option<u64> {
    for part in link.split(',') {
        if part.contains("rel=\"last\"") {
            if let Some(page_pos) = part.find("page=") {
                let tail = &part[page_pos + 5..];
                let digits: String = tail.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(n) = digits.parse::<u64>() {
                    return Some(n);
                }
            }
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
async fn execute_github_repo_tool(
    root_path: &str,
    git_dir_override: Option<&str>,
    policy: AgentPolicy,
    tool_name: &str,
    args: &Value,
    write_approved: bool,
    git_service: Option<&str>,
    git_service_url: Option<&str>,
    git_service_token: Option<&str>,
) -> AgentToolExecutionResult {
    match tool_name {
        "github_repo_find" => {
            let explicit_name = arg_str(args, &["name", "repo", "project_name"])
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let owner = arg_str(args, &["owner", "org"]).map(str::trim).filter(|s| !s.is_empty());
            let link_remote = args.get("link_remote").and_then(|v| v.as_bool()).unwrap_or(false);

            let Some(repo_query) = explicit_name else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Не указано имя репозитория для поиска".to_string(),
                    output: "Ожидается {\"name\": \"my-repo\", \"owner\": \"optional-owner\"}".to_string(),
                };
            };

            match github_find_repo_exact(repo_query, owner, git_service_url, git_service_token).await {
                Ok(Some(summary)) => {
                    let mut notes = Vec::new();
                    if link_remote && !root_path.trim().is_empty() && write_approved && policy != AgentPolicy::Plan && policy != AgentPolicy::Watch {
                        if project::run_git_args(root_path, git_dir_override, &["rev-parse", "--is-inside-work-tree"]).is_ok() {
                            let existing = project::run_git_args(root_path, git_dir_override, &["remote", "get-url", "origin"]);
                            if existing.is_err() && !summary.clone_url.is_empty() {
                                if project::run_git_args(root_path, git_dir_override, &["remote", "add", "origin", &summary.clone_url]).is_ok() {
                                    notes.push(format!("Добавлен локальный remote origin -> {}", summary.clone_url));
                                }
                            }
                        }
                    }
                    let extra = if notes.is_empty() {
                        String::new()
                    } else {
                        format!("\n{}", notes.join("\n"))
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("Репозиторий найден на GitHub: {}", summary.full_name),
                        output: format!(
                            "FOUND: true\nREPO_FULL_NAME: {}\nREPO_URL: {}\nCLONE_URL: {}\nVISIBILITY: {}\nDEFAULT_BRANCH: {}\nDESCRIPTION: {}\nSTARS: {} · FORKS: {} · OPEN_ISSUES: {}{extra}",
                            summary.full_name,
                            summary.html_url,
                            summary.clone_url,
                            if summary.private { "private" } else { "public" },
                            summary.default_branch,
                            if summary.description.is_empty() { "—" } else { &summary.description },
                            summary.stargazers_count,
                            summary.forks_count,
                            summary.open_issues_count
                        ),
                    }
                }
                Ok(None) => AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Репозиторий «{repo_query}» на GitHub не найден (точное совпадение)"),
                    output: format!(
                        "FOUND: false\nРепозиторий с точным именем «{repo_query}» не найден. Если пользователь явно разрешил/инициировал работу на GitHub, можно создать его через github_repo_create."
                    ),
                },
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Ошибка поиска репозитория «{repo_query}»"),
                    output: err,
                },
            }
        }
        "github_repo_create" => {
            if policy == AgentPolicy::Plan || policy == AgentPolicy::Watch {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Создание репозитория заблокировано в режиме Plan/Watch".to_string(),
                    output: "Переключите политику агента в Auto или Build.".to_string(),
                };
            }
            if !write_approved {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Требуется разрешение пользователя на создание репозитория на GitHub".to_string(),
                    output: "Подтвердите создание репозитория или включите разрешение «Запись в GitHub» для проекта.".to_string(),
                };
            }
            let Some(name) = arg_str(args, &["name", "repo", "project_name"]).map(str::trim).filter(|s| !s.is_empty()) else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Не указано имя нового репозитория".to_string(),
                    output: "Ожидается {\"name\": \"my-project\", \"private\": true, \"description\": \"...\"}".to_string(),
                };
            };
            let owner = arg_str(args, &["owner", "org"]).map(str::trim).filter(|s| !s.is_empty());
            let description = arg_str(args, &["description", "desc"]);
            let private = args.get("private").and_then(|v| v.as_bool()).unwrap_or(true);
            let auto_init = args.get("auto_init").and_then(|v| v.as_bool()).unwrap_or(false);
            let init_local_git = args.get("init_local_git").and_then(|v| v.as_bool()).unwrap_or(true);
            let link_origin = args.get("link_origin").and_then(|v| v.as_bool()).unwrap_or(true);

            // Check exact match first to avoid accidental duplicate creation
            if let Ok(Some(existing)) = github_find_repo_exact(name, owner, git_service_url, git_service_token).await {
                let mut local_note = String::new();
                if link_origin && !root_path.trim().is_empty() && !existing.clone_url.is_empty() {
                    if init_local_git && project::run_git_args(root_path, git_dir_override, &["rev-parse", "--is-inside-work-tree"]).is_err() {
                        let _ = project::run_git_args(root_path, None, &["init", "-b", "main"])
                            .or_else(|_| project::run_git_args(root_path, None, &["init"]));
                    }
                    if project::run_git_args(root_path, git_dir_override, &["remote", "get-url", "origin"]).is_err() {
                        if project::run_git_args(root_path, git_dir_override, &["remote", "add", "origin", &existing.clone_url]).is_ok() {
                            local_note = format!("\nПодключён локальный remote origin -> {}", existing.clone_url);
                        }
                    }
                }
                return AgentToolExecutionResult {
                    status: "ok".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Репозиторий {} уже существует на GitHub (переиспользован)", existing.full_name),
                    output: format!(
                        "CREATED: false\nEXISTING: true\nREPO_FULL_NAME: {}\nREPO_URL: {}\nCLONE_URL: {}\nVISIBILITY: {}{local_note}",
                        existing.full_name,
                        existing.html_url,
                        existing.clone_url,
                        if existing.private { "private" } else { "public" }
                    ),
                };
            }

            match github_create_repo_api(
                name,
                owner,
                description,
                private,
                auto_init,
                git_service_url,
                git_service_token,
            )
            .await
            {
                Ok(created) => {
                    let mut notes: Vec<String> = Vec::new();
                    if !root_path.trim().is_empty() && std::path::Path::new(root_path).is_dir() {
                        let mut has_git = project::run_git_args(root_path, git_dir_override, &["rev-parse", "--is-inside-work-tree"]).is_ok();
                        if init_local_git && !has_git {
                            match project::run_git_args(root_path, None, &["init", "-b", "main"])
                                .or_else(|_| project::run_git_args(root_path, None, &["init"]))
                            {
                                Ok(_) => {
                                    has_git = true;
                                    notes.push("Инициализирован локальный .git (ветка main)".to_string());
                                }
                                Err(e) => notes.push(format!("Предупреждение git init: {e}")),
                            }
                        }
                        if link_origin && has_git && !created.clone_url.is_empty() {
                            let existing_origin = project::run_git_args(root_path, git_dir_override, &["remote", "get-url", "origin"]);
                            if existing_origin.is_err() {
                                match project::run_git_args(root_path, git_dir_override, &["remote", "add", "origin", &created.clone_url]) {
                                    Ok(_) => notes.push(format!("Добавлен remote origin -> {}", created.clone_url)),
                                    Err(e) => notes.push(format!("Предупреждение remote add origin: {e}")),
                                }
                            } else {
                                notes.push("Локальный remote origin уже задан (не перезаписан)".to_string());
                            }
                        }
                    }
                    let extra = if notes.is_empty() {
                        String::new()
                    } else {
                        format!("\n{}", notes.join("\n"))
                    };
                    AgentToolExecutionResult {
                        status: "ok".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("Создан репозиторий на GitHub: {}", created.full_name),
                        output: format!(
                            "CREATED: true\nREPO_FULL_NAME: {}\nREPO_URL: {}\nCLONE_URL: {}\nVISIBILITY: {}\nDEFAULT_BRANCH: {}{extra}",
                            created.full_name,
                            created.html_url,
                            created.clone_url,
                            if created.private { "private" } else { "public" },
                            created.default_branch
                        ),
                    }
                }
                Err(err) => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Не удалось создать репозиторий «{name}»"),
                    output: err,
                },
            }
        }
        "github_repo_manage" | "git_ci_rerun_failed" => {
            let action = if tool_name == "git_ci_rerun_failed" {
                "rerun_failed_jobs".to_string()
            } else {
                arg_str(args, &["action"])
                    .unwrap_or("repo_info")
                    .trim()
                    .to_ascii_lowercase()
            };

            // Hard invariant: repository deletion is NEVER allowed
            if action.contains("delete") && (action.contains("repo") || action == "delete") {
                return AgentToolExecutionResult {
                    status: "blocked".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Удаление репозитория строго запрещено политикой безопасности mwai".to_string(),
                    output: "Инструмент github_repo_manage никогда не удаляет репозитории. Удаление возможно только вручную на сайте GitHub.".to_string(),
                };
            }

            let is_rerun_failed = action == "rerun_failed_jobs";
            let is_write = is_rerun_failed
                || matches!(
                    action.as_str(),
                    "create_issue"
                        | "update_issue"
                        | "comment_issue"
                        | "create_pull"
                        | "comment_pull"
                        | "create_release"
                        | "update_repo"
                );

            if is_rerun_failed {
                if policy == AgentPolicy::Plan {
                    return AgentToolExecutionResult {
                        status: "blocked".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: "Перезапуск упавших джоб CI запрещён в режиме Plan".to_string(),
                        output: "Переключите режим проекта в Auto, Build или Watch с включённым правом «Перезапуск упавших джоб CI».".to_string(),
                    };
                }
                if !write_approved {
                    return AgentToolExecutionResult {
                        status: "blocked".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: "Требуется разрешение на перезапуск упавших джоб GitHub Actions".to_string(),
                        output: "Включите «Перезапуск упавших джоб CI (в т.ч. Watch)» в настройках проекта или подтвердите действие.".to_string(),
                    };
                }
            } else {
                if is_write && (policy == AgentPolicy::Plan || policy == AgentPolicy::Watch) {
                    return AgentToolExecutionResult {
                        status: "blocked".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("Действие GitHub «{action}» запрещено в режиме Plan/Watch"),
                        output: "Переключите политику агента в Auto или Build.".to_string(),
                    };
                }
                if is_write && !write_approved {
                    return AgentToolExecutionResult {
                        status: "blocked".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: format!("Требуется подтверждение пользователя для GitHub «{action}»"),
                        output: "Разрешите действие в баннере подтверждения или включите «Запись в GitHub» в настройках проекта.".to_string(),
                    };
                }
            }

            let remote_origin = project::run_git_args(root_path, git_dir_override, &["remote", "get-url", "origin"])
                .unwrap_or_default();
            let slug = arg_str(args, &["repo"])
                .and_then(extract_github_slug_from_remote)
                .or_else(|| extract_github_slug_from_remote(&remote_origin));

            let Some(slug) = slug else {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: "Не удалось определить owner/repo для GitHub".to_string(),
                    output: "Укажите параметр {\"repo\": \"owner/repo\"} или подключите локальный remote origin.".to_string(),
                };
            };

            let api_base = resolve_github_api_base(git_service_url);
            let token = resolve_github_token(git_service_token);
            if is_write && token.is_none() {
                return AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Нет токена GitHub для «{action}»"),
                    output: "Укажите токен GitHub в Настройках → Git-хостинг.".to_string(),
                };
            }

            let client = match build_github_client() {
                Ok(c) => c,
                Err(err) => {
                    return AgentToolExecutionResult {
                        status: "error".to_string(),
                        tool_name: tool_name.to_string(),
                        summary: "Ошибка HTTP-клиента".to_string(),
                        output: err,
                    };
                }
            };

            let apply_headers = |mut rb: reqwest::RequestBuilder| -> reqwest::RequestBuilder {
                rb = rb.header("Accept", "application/vnd.github+json");
                if let Some(ref tok) = token {
                    rb = rb.bearer_auth(tok);
                }
                rb
            };

            match action.as_str() {
                "repo_info" => {
                    let resp = apply_headers(client.get(format!("{api_base}/repos/{slug}"))).send().await;
                    match resp {
                        Ok(r) if r.status().is_success() => {
                            let v: Value = r.json().await.unwrap_or_default();
                            let s = parse_github_repo_summary(&v);
                            let pushed_at = v.get("pushed_at").and_then(|x| x.as_str()).unwrap_or("—");
                            let language = v.get("language").and_then(|x| x.as_str()).unwrap_or("—");
                            let size_kb = v.get("size").and_then(|x| x.as_u64()).unwrap_or(0);
                            let archived = v.get("archived").and_then(|x| x.as_bool()).unwrap_or(false);
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub repo_info: {}", s.full_name),
                                output: format!(
                                    "REPO_FULL_NAME: {}\nURL: {}\nCLONE_URL: {}\nВидимость: {} · Ветка по умолчанию: {} · Архив: {}\nЯзык: {} · Размер: {} KB · Последний push: {}\nStars: {} · Forks: {} · Open issues: {}\nОписание: {}",
                                    s.full_name,
                                    s.html_url,
                                    s.clone_url,
                                    if s.private { "private" } else { "public" },
                                    s.default_branch,
                                    if archived { "да" } else { "нет" },
                                    language,
                                    size_kb,
                                    pushed_at,
                                    s.stargazers_count,
                                    s.forks_count,
                                    s.open_issues_count,
                                    if s.description.is_empty() { "—" } else { &s.description }
                                ),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub repo_info вернул HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка repo_info".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_commits" => {
                    let per_page = args.get("per_page").or_else(|| args.get("limit")).and_then(|v| v.as_u64()).unwrap_or(30).clamp(1, 100);
                    let base_commits_url = format!("{api_base}/repos/{slug}/commits");
                    let per_page_str = per_page.to_string();
                    let mut list_params: Vec<(&str, &str)> = vec![("per_page", &per_page_str)];
                    let sha_opt = arg_str(args, &["branch", "sha"]).map(str::trim).filter(|s| !s.is_empty());
                    let author_opt = arg_str(args, &["author"]).map(str::trim).filter(|s| !s.is_empty());
                    let path_opt = arg_str(args, &["path"]).map(str::trim).filter(|s| !s.is_empty());
                    if let Some(sha) = sha_opt {
                        list_params.push(("sha", sha));
                    }
                    if let Some(author) = author_opt {
                        list_params.push(("author", author));
                    }
                    if let Some(path) = path_opt {
                        list_params.push(("path", path));
                    }
                    // Also fetch 1-per-page HEAD commit count via Link header for exact remote commit count
                    let mut count_params: Vec<(&str, &str)> = vec![("per_page", "1")];
                    if let Some(sha) = sha_opt {
                        count_params.push(("sha", sha));
                    }
                    let exact_remote_count = match apply_headers(client.get(&base_commits_url).query(&count_params)).send().await {
                        Ok(cr) if cr.status().is_success() => {
                            let link = cr
                                .headers()
                                .get("link")
                                .and_then(|v| v.to_str().ok())
                                .unwrap_or("")
                                .to_string();
                            if let Some(last) = extract_last_page_from_link_header(&link) {
                                Some(last)
                            } else {
                                let arr: Value = cr.json().await.unwrap_or_default();
                                arr.as_array().map(|a| a.len() as u64)
                            }
                        }
                        _ => None,
                    };

                    match apply_headers(client.get(&base_commits_url).query(&list_params)).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|c| {
                                    let sha = c.get("sha").and_then(|x| x.as_str()).unwrap_or("").chars().take(7).collect::<String>();
                                    let msg = c.get("commit").and_then(|x| x.get("message")).and_then(|x| x.as_str()).unwrap_or("").lines().next().unwrap_or("");
                                    let author = c.get("commit").and_then(|x| x.get("author")).and_then(|x| x.get("name")).and_then(|x| x.as_str()).unwrap_or("—");
                                    let date = c.get("commit").and_then(|x| x.get("author")).and_then(|x| x.get("date")).and_then(|x| x.as_str()).unwrap_or("").chars().take(10).collect::<String>();
                                    format!("{sha} · {date} · {author} — {msg}")
                                })
                                .collect();
                            let header = match exact_remote_count {
                                Some(total) => format!("Всего коммитов на GitHub ({slug}): {total} (показано {})\n", lines.len()),
                                None => format!("Показано {} коммитов ({slug}):\n", lines.len()),
                            };
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub commits ({slug}): показаны последние {}", lines.len()),
                                output: truncate_output(format!("{header}{}", lines.join("\n")), 14000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_commits вернул HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_commits".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_branches" => {
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/branches?per_page=100"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|b| {
                                    let name = b.get("name").and_then(|x| x.as_str()).unwrap_or("?");
                                    let sha = b.get("commit").and_then(|c| c.get("sha")).and_then(|x| x.as_str()).unwrap_or("").chars().take(7).collect::<String>();
                                    let protected = b.get("protected").and_then(|x| x.as_bool()).unwrap_or(false);
                                    format!("{name} ({sha}){}", if protected { " [protected]" } else { "" })
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub ветки ({slug}): {}", lines.len()),
                                output: truncate_output(lines.join("\n"), 8000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_branches HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_branches".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_tags" => {
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/tags?per_page=100"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|t| {
                                    let name = t.get("name").and_then(|x| x.as_str()).unwrap_or("?");
                                    let sha = t.get("commit").and_then(|c| c.get("sha")).and_then(|x| x.as_str()).unwrap_or("").chars().take(7).collect::<String>();
                                    format!("{name} ({sha})")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub теги ({slug}): {}", lines.len()),
                                output: truncate_output(lines.join("\n"), 8000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_tags HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_tags".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_releases" => {
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/releases?per_page=30"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|rel| {
                                    let tag = rel.get("tag_name").and_then(|x| x.as_str()).unwrap_or("?");
                                    let name = rel.get("name").and_then(|x| x.as_str()).unwrap_or("");
                                    let published = rel.get("published_at").and_then(|x| x.as_str()).unwrap_or("draft").chars().take(10).collect::<String>();
                                    let assets = rel.get("assets").and_then(|x| x.as_array()).map(|a| a.len()).unwrap_or(0);
                                    format!("{tag} · {name} · {published} · assets: {assets}")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub релизы ({slug}): {}", lines.len()),
                                output: truncate_output(lines.join("\n"), 8000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_releases HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_releases".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_issues" => {
                    let state = arg_str(args, &["state"]).unwrap_or("open");
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/issues?state={state}&per_page=30"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .filter(|i| i.get("pull_request").is_none())
                                .map(|i| {
                                    let num = i.get("number").and_then(|x| x.as_u64()).unwrap_or(0);
                                    let title = i.get("title").and_then(|x| x.as_str()).unwrap_or("");
                                    let st = i.get("state").and_then(|x| x.as_str()).unwrap_or("");
                                    format!("#{num} [{st}] {title}")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub issues ({slug}, {state}): {}", lines.len()),
                                output: if lines.is_empty() {
                                    "Задач (issues) с таким статусом нет.".to_string()
                                } else {
                                    truncate_output(lines.join("\n"), 8000)
                                },
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_issues HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_issues".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "get_issue" => {
                    let Some(number) = args.get("number").and_then(|v| v.as_u64()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан номер issue (number)".to_string(),
                            output: "Ожидается {\"action\": \"get_issue\", \"number\": 1}".to_string(),
                        };
                    };
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/issues/{number}"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let i: Value = r.json().await.unwrap_or_default();
                            let title = i.get("title").and_then(|x| x.as_str()).unwrap_or("");
                            let state = i.get("state").and_then(|x| x.as_str()).unwrap_or("");
                            let body = i.get("body").and_then(|x| x.as_str()).unwrap_or("(пусто)");
                            let html_url = i.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Issue #{number} [{state}]: {title}"),
                                output: truncate_output(format!("#{number} [{state}] {title}\n{html_url}\n\n{body}"), 10000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub get_issue #{number} HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка get_issue".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_pulls" => {
                    let state = arg_str(args, &["state"]).unwrap_or("open");
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/pulls?state={state}&per_page=30"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let items: Vec<Value> = r.json().await.unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|pr| {
                                    let num = pr.get("number").and_then(|x| x.as_u64()).unwrap_or(0);
                                    let title = pr.get("title").and_then(|x| x.as_str()).unwrap_or("");
                                    let st = pr.get("state").and_then(|x| x.as_str()).unwrap_or("");
                                    let head = pr.get("head").and_then(|h| h.get("ref")).and_then(|x| x.as_str()).unwrap_or("");
                                    let base = pr.get("base").and_then(|b| b.get("ref")).and_then(|x| x.as_str()).unwrap_or("");
                                    format!("PR #{num} [{st}] {title} ({head} -> {base})")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub PRs ({slug}, {state}): {}", lines.len()),
                                output: if lines.is_empty() {
                                    "Pull Request с таким статусом нет.".to_string()
                                } else {
                                    truncate_output(lines.join("\n"), 8000)
                                },
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_pulls HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_pulls".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "get_pull" => {
                    let Some(number) = args.get("number").and_then(|v| v.as_u64()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан номер PR (number)".to_string(),
                            output: "Ожидается {\"action\": \"get_pull\", \"number\": 1}".to_string(),
                        };
                    };
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/pulls/{number}"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let pr: Value = r.json().await.unwrap_or_default();
                            let title = pr.get("title").and_then(|x| x.as_str()).unwrap_or("");
                            let state = pr.get("state").and_then(|x| x.as_str()).unwrap_or("");
                            let body = pr.get("body").and_then(|x| x.as_str()).unwrap_or("(пусто)");
                            let url = pr.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            let mergeable = pr.get("mergeable_state").and_then(|x| x.as_str()).unwrap_or("unknown");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("PR #{number} [{state}]: {title}"),
                                output: truncate_output(format!("PR #{number} [{state}] (mergeable: {mergeable}) {title}\n{url}\n\n{body}"), 10000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub get_pull #{number} HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка get_pull".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_workflows" => {
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/actions/workflows"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let body: Value = r.json().await.unwrap_or_default();
                            let items = body.get("workflows").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|w| {
                                    let id = w.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                                    let name = w.get("name").and_then(|x| x.as_str()).unwrap_or("?");
                                    let path = w.get("path").and_then(|x| x.as_str()).unwrap_or("");
                                    let state = w.get("state").and_then(|x| x.as_str()).unwrap_or("");
                                    format!("#{id} {name} ({path}) [{state}]")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub workflows ({slug}): {}", lines.len()),
                                output: truncate_output(lines.join("\n"), 6000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_workflows HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_workflows".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_runs" => {
                    match apply_headers(client.get(format!("{api_base}/repos/{slug}/actions/runs?per_page=15"))).send().await {
                        Ok(r) if r.status().is_success() => {
                            let body: Value = r.json().await.unwrap_or_default();
                            let items = body.get("workflow_runs").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                            let lines: Vec<String> = items
                                .iter()
                                .map(|run| {
                                    let id = run.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                                    let name = run.get("name").and_then(|x| x.as_str()).unwrap_or("?");
                                    let status = run.get("status").and_then(|x| x.as_str()).unwrap_or("");
                                    let conclusion = run.get("conclusion").and_then(|x| x.as_str()).unwrap_or("running");
                                    let branch = run.get("head_branch").and_then(|x| x.as_str()).unwrap_or("");
                                    format!("#{id} {name} · {branch} · {status}/{conclusion}")
                                })
                                .collect();
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("GitHub runs ({slug}): {}", lines.len()),
                                output: truncate_output(lines.join("\n"), 6000),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("GitHub list_runs HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка list_runs".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "create_issue" => {
                    let Some(title) = arg_str(args, &["title"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан title для create_issue".to_string(),
                            output: "Ожидается {\"action\": \"create_issue\", \"title\": \"...\", \"body\": \"...\"}".to_string(),
                        };
                    };
                    let mut payload = serde_json::json!({
                        "title": title,
                        "body": arg_str(args, &["body"]).unwrap_or(""),
                    });
                    if let Some(labels) = args.get("labels").and_then(|v| v.as_array()) {
                        payload["labels"] = Value::Array(labels.clone());
                    }
                    match apply_headers(client.post(format!("{api_base}/repos/{slug}/issues"))).json(&payload).send().await {
                        Ok(r) if r.status().is_success() => {
                            let created: Value = r.json().await.unwrap_or_default();
                            let num = created.get("number").and_then(|x| x.as_u64()).unwrap_or(0);
                            let url = created.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Создан issue #{num} в {slug}"),
                                output: format!("Создан issue #{num}: {title}\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка create_issue HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка create_issue".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "update_issue" => {
                    let Some(number) = args.get("number").and_then(|v| v.as_u64()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан номер issue (number)".to_string(),
                            output: "Ожидается {\"action\": \"update_issue\", \"number\": 1, \"state\": \"closed\"}".to_string(),
                        };
                    };
                    let mut map = serde_json::Map::new();
                    if let Some(t) = arg_str(args, &["title"]) {
                        map.insert("title".to_string(), Value::String(t.to_string()));
                    }
                    if let Some(b) = arg_str(args, &["body"]) {
                        map.insert("body".to_string(), Value::String(b.to_string()));
                    }
                    if let Some(s) = arg_str(args, &["state"]) {
                        map.insert("state".to_string(), Value::String(s.to_string()));
                    }
                    if let Some(labels) = args.get("labels").and_then(|v| v.as_array()) {
                        map.insert("labels".to_string(), Value::Array(labels.clone()));
                    }
                    match apply_headers(client.patch(format!("{api_base}/repos/{slug}/issues/{number}"))).json(&Value::Object(map)).send().await {
                        Ok(r) if r.status().is_success() => {
                            let updated: Value = r.json().await.unwrap_or_default();
                            let url = updated.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Обновлён issue #{number} в {slug}"),
                                output: format!("Issue #{number} обновлён.\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка update_issue HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка update_issue".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "comment_issue" | "comment_pull" => {
                    let Some(number) = args.get("number").and_then(|v| v.as_u64()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан номер issue/PR (number)".to_string(),
                            output: "Ожидается {\"action\": \"comment_issue\", \"number\": 1, \"body\": \"...\"}".to_string(),
                        };
                    };
                    let Some(body) = arg_str(args, &["body", "comment"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан текст комментария (body)".to_string(),
                            output: "Ожидается непустой параметр body.".to_string(),
                        };
                    };
                    let payload = serde_json::json!({ "body": body });
                    match apply_headers(client.post(format!("{api_base}/repos/{slug}/issues/{number}/comments"))).json(&payload).send().await {
                        Ok(r) if r.status().is_success() => {
                            let created: Value = r.json().await.unwrap_or_default();
                            let url = created.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Добавлен комментарий к #{number} в {slug}"),
                                output: format!("Комментарий добавлен.\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка комментария HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка комментария".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "create_pull" => {
                    let Some(title) = arg_str(args, &["title"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан title для create_pull".to_string(),
                            output: "Ожидается {\"action\": \"create_pull\", \"title\": \"...\", \"head\": \"feature\", \"base\": \"main\"}".to_string(),
                        };
                    };
                    let Some(head) = arg_str(args, &["head"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указана ветка head для create_pull".to_string(),
                            output: "Ожидается параметр head (исходная ветка).".to_string(),
                        };
                    };
                    let base = arg_str(args, &["base"]).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("main");
                    let payload = serde_json::json!({
                        "title": title,
                        "head": head,
                        "base": base,
                        "body": arg_str(args, &["body"]).unwrap_or(""),
                        "draft": args.get("draft").and_then(|v| v.as_bool()).unwrap_or(false),
                    });
                    match apply_headers(client.post(format!("{api_base}/repos/{slug}/pulls"))).json(&payload).send().await {
                        Ok(r) if r.status().is_success() => {
                            let pr: Value = r.json().await.unwrap_or_default();
                            let num = pr.get("number").and_then(|x| x.as_u64()).unwrap_or(0);
                            let url = pr.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Создан PR #{num} ({head} -> {base})"),
                                output: format!("Pull Request #{num}: {title}\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка create_pull HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка create_pull".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "create_release" => {
                    let Some(tag_name) = arg_str(args, &["tag_name", "tag"]).map(str::trim).filter(|s| !s.is_empty()) else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указан tag_name для create_release".to_string(),
                            output: "Ожидается {\"action\": \"create_release\", \"tag_name\": \"v0.5.0\", \"name\": \"...\", \"body\": \"...\"}".to_string(),
                        };
                    };
                    let mut payload = serde_json::json!({
                        "tag_name": tag_name,
                        "name": arg_str(args, &["name"]).unwrap_or(tag_name),
                        "body": arg_str(args, &["body"]).unwrap_or(""),
                        "draft": args.get("draft").and_then(|v| v.as_bool()).unwrap_or(false),
                        "prerelease": args.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false),
                    });
                    if let Some(target) = arg_str(args, &["target_commitish"]).map(str::trim).filter(|s| !s.is_empty()) {
                        payload["target_commitish"] = Value::String(target.to_string());
                    }
                    match apply_headers(client.post(format!("{api_base}/repos/{slug}/releases"))).json(&payload).send().await {
                        Ok(r) if r.status().is_success() => {
                            let rel: Value = r.json().await.unwrap_or_default();
                            let url = rel.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Создан релиз {tag_name} в {slug}"),
                                output: format!("Релиз {tag_name} создан.\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка create_release HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка create_release".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "update_repo" => {
                    let mut map = serde_json::Map::new();
                    if let Some(d) = arg_str(args, &["description"]) {
                        map.insert("description".to_string(), Value::String(d.to_string()));
                    }
                    if let Some(h) = arg_str(args, &["homepage"]) {
                        map.insert("homepage".to_string(), Value::String(h.to_string()));
                    }
                    if let Some(b) = arg_str(args, &["default_branch"]) {
                        map.insert("default_branch".to_string(), Value::String(b.to_string()));
                    }
                    if let Some(p) = args.get("private").and_then(|v| v.as_bool()) {
                        map.insert("private".to_string(), Value::Bool(p));
                    }
                    if let Some(hi) = args.get("has_issues").and_then(|v| v.as_bool()) {
                        map.insert("has_issues".to_string(), Value::Bool(hi));
                    }
                    if let Some(hw) = args.get("has_wiki").and_then(|v| v.as_bool()) {
                        map.insert("has_wiki".to_string(), Value::Bool(hw));
                    }
                    if map.is_empty() {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Не указаны поля для update_repo".to_string(),
                            output: "Передайте хотя бы одно поле: description, homepage, private, default_branch, has_issues, has_wiki.".to_string(),
                        };
                    }
                    match apply_headers(client.patch(format!("{api_base}/repos/{slug}"))).json(&Value::Object(map)).send().await {
                        Ok(r) if r.status().is_success() => {
                            let updated: Value = r.json().await.unwrap_or_default();
                            let url = updated.get("html_url").and_then(|x| x.as_str()).unwrap_or("");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Настройки репозитория {slug} обновлены"),
                                output: format!("Репозиторий {slug} успешно обновлён.\n{url}"),
                            }
                        }
                        Ok(r) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Ошибка update_repo HTTP {}", r.status()),
                            output: truncate_output(r.text().await.unwrap_or_default(), 600),
                        },
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: "Сетевая ошибка update_repo".to_string(),
                            output: e.to_string(),
                        },
                    }
                }
                "list_user_repos" => {
                    execute_remote_repo_read_tool(
                        root_path,
                        git_dir_override,
                        "remote_repo_list_user_repos",
                        args,
                        git_service,
                        git_service_url,
                        git_service_token,
                    )
                    .await
                }
                "list_files" => {
                    execute_remote_repo_read_tool(
                        root_path,
                        git_dir_override,
                        "remote_repo_list_files",
                        args,
                        git_service,
                        git_service_url,
                        git_service_token,
                    )
                    .await
                }
                "read_file" => {
                    execute_remote_repo_read_tool(
                        root_path,
                        git_dir_override,
                        "remote_repo_read_file",
                        args,
                        git_service,
                        git_service_url,
                        git_service_token,
                    )
                    .await
                }
                "search_code" => {
                    execute_remote_repo_read_tool(
                        root_path,
                        git_dir_override,
                        "remote_repo_search_code",
                        args,
                        git_service,
                        git_service_url,
                        git_service_token,
                    )
                    .await
                }
                "rerun_failed_jobs" => {
                    let explicit_run_id = args
                        .get("run_id")
                        .and_then(|v| {
                            v.as_u64()
                                .or_else(|| v.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
                        })
                        .filter(|id| *id > 0);
                    let branch_filter = arg_str(args, &["branch"])
                        .map(str::trim)
                        .filter(|s| !s.is_empty());

                    let resolved_run_id: Option<u64> = if let Some(id) = explicit_run_id {
                        Some(id)
                    } else {
                        let mut runs_url = format!("{api_base}/repos/{slug}/actions/runs?per_page=10");
                        if let Some(br) = branch_filter {
                            runs_url.push_str(&format!("&branch={br}"));
                        }
                        match apply_headers(client.get(&runs_url))
                            .header("X-GitHub-Api-Version", "2022-11-28")
                            .send()
                            .await
                        {
                            Ok(r) if r.status().is_success() => {
                                let json: Value = r.json().await.unwrap_or_default();
                                json.get("workflow_runs")
                                    .and_then(|v| v.as_array())
                                    .and_then(|arr| {
                                        arr.iter().find_map(|run| {
                                            let conclusion = run
                                                .get("conclusion")
                                                .and_then(|c| c.as_str())
                                                .unwrap_or("")
                                                .to_ascii_lowercase();
                                            if matches!(
                                                conclusion.as_str(),
                                                "failure"
                                                    | "cancelled"
                                                    | "timed_out"
                                                    | "startup_failure"
                                                    | "action_required"
                                            ) {
                                                run.get("id").and_then(|id| id.as_u64())
                                            } else {
                                                None
                                            }
                                        })
                                    })
                            }
                            Ok(r) => {
                                return AgentToolExecutionResult {
                                    status: "error".to_string(),
                                    tool_name: tool_name.to_string(),
                                    summary: format!(
                                        "Не удалось получить список запусков CI для {slug}: HTTP {}",
                                        r.status()
                                    ),
                                    output: truncate_output(r.text().await.unwrap_or_default(), 600),
                                };
                            }
                            Err(e) => {
                                return AgentToolExecutionResult {
                                    status: "error".to_string(),
                                    tool_name: tool_name.to_string(),
                                    summary: format!("Сетевая ошибка поиска запуска CI для {slug}"),
                                    output: e.to_string(),
                                };
                            }
                        }
                    };

                    let Some(run_id) = resolved_run_id else {
                        return AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Упавший запуск GitHub Actions в {slug} не найден"),
                            output: "Передайте явный run_id или убедитесь, что последний запуск действительно завершился с ошибкой/отменой.".to_string(),
                        };
                    };

                    let rerun_url =
                        format!("{api_base}/repos/{slug}/actions/runs/{run_id}/rerun-failed-jobs");
                    match apply_headers(client.post(&rerun_url))
                        .header("X-GitHub-Api-Version", "2022-11-28")
                        .send()
                        .await
                    {
                        Ok(r) if r.status().is_success() => {
                            let web_url = format!("https://github.com/{slug}/actions/runs/{run_id}");
                            AgentToolExecutionResult {
                                status: "ok".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Перезапущены упавшие джобы CI #{run_id} ({slug})"),
                                output: format!(
                                    "GitHub Actions принял запрос на перезапуск упавших джоб запуска #{run_id} в репозитории {slug}.\nСсылка: {web_url}"
                                ),
                            }
                        }
                        Ok(r) => {
                            let status = r.status();
                            let body = truncate_output(r.text().await.unwrap_or_default(), 600);
                            let hint = if status.as_u16() == 403 || status.as_u16() == 404 {
                                "\nПроверьте, что у токена GitHub выдано право actions:write (или scope workflow/repo) и запуск ещё можно перезапустить."
                            } else {
                                ""
                            };
                            AgentToolExecutionResult {
                                status: "error".to_string(),
                                tool_name: tool_name.to_string(),
                                summary: format!("Ошибка перезапуска джоб #{run_id}: HTTP {status}"),
                                output: format!("{body}{hint}"),
                            }
                        }
                        Err(e) => AgentToolExecutionResult {
                            status: "error".to_string(),
                            tool_name: tool_name.to_string(),
                            summary: format!("Сетевая ошибка перезапуска джоб #{run_id}"),
                            output: e.to_string(),
                        },
                    }
                }
                other => AgentToolExecutionResult {
                    status: "error".to_string(),
                    tool_name: tool_name.to_string(),
                    summary: format!("Неизвестное действие github_repo_manage: {other}"),
                    output: "Допустимые действия: repo_info, list_commits, list_branches, list_tags, list_releases, list_issues, get_issue, list_pulls, get_pull, list_workflows, list_runs, rerun_failed_jobs, list_user_repos, list_files, read_file, search_code, create_issue, update_issue, comment_issue, create_pull, comment_pull, create_release, update_repo (удаление репозиториев запрещено).".to_string(),
                },
            }
        }
        _ => AgentToolExecutionResult {
            status: "error".to_string(),
            tool_name: tool_name.to_string(),
            summary: format!("Неизвестный GitHub-инструмент: {tool_name}"),
            output: "Используйте github_repo_find, github_repo_create или github_repo_manage.".to_string(),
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

    #[test]
    fn test_extract_ci_log_excerpt_keeps_full_playwright_traceback_and_drops_cleanup() {
        let sample = [
            "2026-12-23T15:10:00.000Z ##[group]Run python tests/ui_navigation.py",
            "2026-12-23T15:10:01.000Z Traceback (most recent call last):",
            "2026-12-23T15:10:01.001Z   File \"/__w/mwTasky/mwTasky/tests/ui_navigation.py\", line 524, in <module>",
            "2026-12-23T15:10:01.002Z     expect(actions).to_be_visible()",
            "2026-12-23T15:10:01.003Z   File \"/usr/local/lib/python3.12/dist-packages/playwright/_impl/_assertions.py\", line 74, in _expect_impl",
            "2026-12-23T15:10:01.004Z     raise AssertionError(",
            "2026-12-23T15:10:01.005Z AssertionError: Locator expected to be visible",
            "2026-12-23T15:10:01.006Z Actual value: <element(s) not found>",
            "2026-12-23T15:10:01.007Z Call log:",
            "2026-12-23T15:10:01.008Z   - LocatorAssertions.to_be_visible with timeout 5000ms",
            "2026-12-23T15:10:01.009Z   -   - waiting for locator(\".entity-actions\")",
            "2026-12-23T15:10:01.010Z ##[error]Process completed with exit code 1.",
            "2026-12-23T15:10:02.000Z ##[group]Run actions/upload-artifact@v6",
            "2026-12-23T15:10:03.000Z Artifact mwTasky-ui has been successfully uploaded!",
            "2026-12-23T15:10:04.000Z ##[endgroup]",
            "2026-12-23T15:10:05.000Z Post job cleanup.",
            "2026-12-23T15:10:06.000Z ##[command]/usr/bin/docker rm --force bf13194723",
            "2026-12-23T15:10:07.000Z Cleaning up orphan processes",
        ]
        .join("\n");
        let excerpt = extract_ci_log_excerpt(&sample, 4000);
        assert!(excerpt.contains("Run python tests/ui_navigation.py"));
        assert!(excerpt.contains("tests/ui_navigation.py\", line 524"));
        assert!(excerpt.contains("expect(actions).to_be_visible()"));
        assert!(excerpt.contains("waiting for locator(\".entity-actions\")"));
        assert!(!excerpt.contains("upload-artifact"));
        assert!(!excerpt.contains("Post job cleanup"));
        assert!(!excerpt.contains("docker rm"));
    }
}
