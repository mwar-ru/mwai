pub mod pty;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectFileEntry {
    pub path: String,
    pub name: String,
    pub kind: String, // "file" | "dir"
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatusSummary {
    pub branch: String,
    pub clean: bool,
    pub lines: Vec<String>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSearchHit {
    pub path: String,
    pub line: usize,
    pub text: String,
}

const SKIPPED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "dist-ssr",
    ".playwright-cli",
];

const MAX_READ_BYTES: u64 = 512 * 1024;

/// Sandboxes a relative path strictly inside a project root directory.
pub fn resolve_sandboxed_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let trimmed = relative.trim().trim_start_matches(['/', '\\']);
    if trimmed.is_empty() {
        return Err("Relative path must not be empty".to_string());
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Failed to resolve project root: {e}"))?;
    let candidate = canonical_root.join(trimmed);

    // Reject explicit parent traversals before filesystem canonicalization
    for comp in Path::new(trimmed).components() {
        if matches!(comp, std::path::Component::ParentDir) {
            return Err(format!("Path escapes project sandbox: {relative}"));
        }
    }

    let normalized = candidate
        .canonicalize()
        .unwrap_or_else(|_| candidate.clone());

    if !normalized.starts_with(&canonical_root) {
        return Err(format!("Path escapes project sandbox: {relative}"));
    }
    Ok(normalized)
}

/// Checks whether a git operation crosses repository boundary constraints
/// (`RepoBoundaryLock`), requiring explicit user approval before execution.
pub fn requires_boundary_approval(command: &str) -> bool {
    let lower = command.to_lowercase();
    lower.contains("--force")
        || lower.contains("reset --hard")
        || lower.contains("remote set-url")
        || lower.contains("clean -fd")
}

pub fn list_project_files_sandboxed(
    root_path: &str,
    max_entries: usize,
) -> Result<Vec<ProjectFileEntry>, String> {
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;

    let mut out = Vec::new();
    let walker = WalkDir::new(&canonical_root)
        .min_depth(1)
        .max_depth(6)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !(entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name))
        });

    for entry in walker.flatten() {
        if out.len() >= max_entries.max(50) {
            break;
        }
        let rel = match entry.path().strip_prefix(&canonical_root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        let kind = if entry.file_type().is_dir() { "dir" } else { "file" };
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push(ProjectFileEntry {
            path: rel,
            name: entry.file_name().to_string_lossy().into_owned(),
            kind: kind.to_string(),
            size_bytes,
        });
    }

    out.sort_by(|a, b| {
        let dir_ord = (b.kind == "dir").cmp(&(a.kind == "dir"));
        dir_ord.then_with(|| a.path.to_lowercase().cmp(&b.path.to_lowercase()))
    });
    Ok(out)
}

pub fn read_project_file_sandboxed(root_path: &str, relative_path: &str) -> Result<String, String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    if !meta.is_file() {
        return Err("Указанный путь не является файлом".to_string());
    }
    if meta.len() > MAX_READ_BYTES {
        return Err(format!(
            "Файл слишком большой для предпросмотра ({} КБ > 512 КБ)",
            meta.len() / 1024
        ));
    }
    fs::read_to_string(&target).map_err(|e| format!("Ошибка чтения файла: {e}"))
}

pub fn write_project_file_sandboxed(
    root_path: &str,
    relative_path: &str,
    content: &str,
) -> Result<(), String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }
    fs::write(&target, content).map_err(|e| format!("Ошибка записи файла: {e}"))
}

pub fn edit_project_file_sandboxed(
    root_path: &str,
    relative_path: &str,
    old_text: &str,
    new_text: &str,
) -> Result<String, String> {
    if old_text.is_empty() {
        return Err("old_text не должен быть пустым".to_string());
    }
    let current = read_project_file_sandboxed(root_path, relative_path)?;
    let normalized_current = current.replace("\r\n", "\n");
    let normalized_old = old_text.replace("\r\n", "\n");
    let normalized_new = new_text.replace("\r\n", "\n");
    let count = normalized_current.matches(&normalized_old).count();
    if count == 0 {
        return Err(format!("Фрагмент old_text не найден в {relative_path}"));
    }
    if count > 1 {
        return Err(format!(
            "Фрагмент old_text найден {count} раза в {relative_path}; уточните контекст замены"
        ));
    }
    let updated = normalized_current.replacen(&normalized_old, &normalized_new, 1);
    let final_text = if current.contains("\r\n") && !new_text.contains("\r\n") {
        updated.replace('\n', "\r\n")
    } else {
        updated
    };
    write_project_file_sandboxed(root_path, relative_path, &final_text)?;
    Ok(format!("Обновлён файл {relative_path} (1 замена)"))
}

pub fn delete_project_file_sandboxed(root_path: &str, relative_path: &str) -> Result<(), String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Файл не найден: {e}"))?;
    if !meta.is_file() {
        return Err("Удаление каталогов запрещено".to_string());
    }
    fs::remove_file(&target).map_err(|e| format!("Ошибка удаления файла: {e}"))
}

pub fn search_project_text_sandboxed(
    root_path: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<ProjectSearchHit>, String> {
    let needle = query.trim();
    if needle.is_empty() {
        return Err("Поисковый запрос не должен быть пустым".to_string());
    }
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
    let needle_lower = needle.to_lowercase();
    let limit = max_results.clamp(1, 200);
    let mut hits = Vec::new();

    let walker = WalkDir::new(&canonical_root)
        .min_depth(1)
        .max_depth(8)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !(entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name))
        });

    for entry in walker.flatten() {
        if hits.len() >= limit {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.len() > MAX_READ_BYTES {
            continue;
        }
        let content = match fs::read_to_string(entry.path()) {
            Ok(c) => c,
            Err(_) => continue, // Skip binary/non-UTF-8 files
        };
        let rel = match entry.path().strip_prefix(&canonical_root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        for (idx, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(&needle_lower) {
                let preview: String = line.trim().chars().take(240).collect();
                hits.push(ProjectSearchHit {
                    path: rel.clone(),
                    line: idx + 1,
                    text: preview,
                });
                if hits.len() >= limit {
                    break;
                }
            }
        }
    }

    Ok(hits)
}

pub fn get_git_status_summary(
    root_path: &str,
    git_dir_override: Option<&str>,
) -> Result<GitStatusSummary, String> {
    let mut cmd = Command::new("git");
    if let Some(git_dir) = git_dir_override.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.arg(format!("--git-dir={git_dir}"));
        cmd.arg(format!("--work-tree={root_path}"));
    } else {
        cmd.current_dir(root_path);
    }
    cmd.args(["status", "--short", "--branch"]);

    let output = cmd
        .output()
        .map_err(|e| format!("Не удалось запустить git: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git status завершился с ошибкой".to_string()
        } else {
            stderr
        });
    }

    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let mut lines_iter = raw.lines();
    let header = lines_iter.next().unwrap_or("");
    let branch = header
        .strip_prefix("## ")
        .map(|s| s.split("...").next().unwrap_or(s).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "unknown".to_string());
    let changes: Vec<String> = lines_iter
        .map(|l| l.to_string())
        .filter(|l| !l.trim().is_empty())
        .collect();

    Ok(GitStatusSummary {
        branch,
        clean: changes.is_empty(),
        lines: changes,
        raw,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_requires_boundary_approval() {
        assert!(requires_boundary_approval("git push --force origin main"));
        assert!(requires_boundary_approval("git reset --hard HEAD~1"));
        assert!(!requires_boundary_approval("git status --short"));
    }

    #[test]
    fn test_resolve_sandboxed_path_blocks_traversal() {
        let root = std::env::temp_dir();
        assert!(resolve_sandboxed_path(&root, "../secret.txt").is_err());
        assert!(resolve_sandboxed_path(&root, "a/../../secret.txt").is_err());
    }

    #[test]
    fn test_search_edit_delete_in_temp_sandbox() {
        let base = std::env::temp_dir().join(format!("mwai_proj_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&base).unwrap();
        let root_str = base.to_string_lossy().to_string();

        write_project_file_sandboxed(&root_str, "notes.txt", "hello world\nsecond line\n").unwrap();
        let hits = search_project_text_sandboxed(&root_str, "WORLD", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "notes.txt");
        assert_eq!(hits[0].line, 1);

        let edit_msg = edit_project_file_sandboxed(&root_str, "notes.txt", "world", "mwai").unwrap();
        assert!(edit_msg.contains("notes.txt"));
        assert_eq!(
            read_project_file_sandboxed(&root_str, "notes.txt").unwrap(),
            "hello mwai\nsecond line\n"
        );

        delete_project_file_sandboxed(&root_str, "notes.txt").unwrap();
        assert!(!base.join("notes.txt").exists());
        let _ = fs::remove_dir_all(&base);
    }
}
