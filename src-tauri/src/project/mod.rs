pub mod assets;
pub mod preview;
pub mod pty;
pub mod sandbox;

use base64::Engine as _;
use regex::Regex;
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
pub struct GitSyncStatus {
    pub branch: String,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub dirty_count: usize,
    pub clean: bool,
    pub last_commit: Option<String>,
    pub has_git: bool,
    pub message: String,
    pub output: String,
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

#[derive(Clone, Debug)]
struct GitignoreRule {
    negated: bool,
    dir_only: bool,
    anchored: bool,
    parts: Vec<String>,
    raw_pattern: String,
}

fn glob_match_str(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_idx, mut match_idx) = (None::<usize>, 0usize);
    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star_idx = Some(pi);
            match_idx = ti;
            pi += 1;
        } else if let Some(si) = star_idx {
            pi = si + 1;
            match_idx += 1;
            ti = match_idx;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn glob_match_segments(pat: &[String], path: &[&str]) -> bool {
    if pat.is_empty() {
        return path.is_empty();
    }
    if pat[0] == "**" {
        if glob_match_segments(&pat[1..], path) {
            return true;
        }
        if !path.is_empty() {
            return glob_match_segments(pat, &path[1..]);
        }
        return false;
    }
    if path.is_empty() {
        return false;
    }
    if glob_match_str(&pat[0], path[0]) {
        return glob_match_segments(&pat[1..], &path[1..]);
    }
    false
}

fn load_gitignore_rules(root: &Path) -> Vec<GitignoreRule> {
    let path = root.join(".gitignore");
    let Ok(content) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let mut rules = Vec::new();
    for raw_line in content.lines() {
        let trimmed = raw_line.trim_end();
        if trimmed.trim().is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut pat = trimmed.to_string();
        let mut negated = false;
        if pat.starts_with("\\#") || pat.starts_with("\\!") {
            pat = pat[1..].to_string();
        } else if pat.starts_with('!') {
            negated = true;
            pat = pat[1..].to_string();
        }
        let mut pat = pat.replace('\\', "/").trim().to_string();
        if pat.is_empty() {
            continue;
        }
        let dir_only = pat.ends_with('/');
        if dir_only {
            pat = pat.trim_end_matches('/').to_string();
        }
        if pat.is_empty() {
            continue;
        }
        let anchored = pat.starts_with('/') || pat.contains('/');
        let pat = pat.trim_start_matches('/').to_string();
        if pat.is_empty() {
            continue;
        }
        let parts: Vec<String> = pat
            .split('/')
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
        rules.push(GitignoreRule {
            negated,
            dir_only,
            anchored,
            parts,
            raw_pattern: pat,
        });
    }
    rules
}

fn is_rel_path_gitignored(rel: &str, is_dir: bool, rules: &[GitignoreRule]) -> bool {
    if rel.is_empty() || rel == ".gitignore" || rules.is_empty() {
        return false;
    }
    let clean = rel.trim_start_matches('/').trim_end_matches('/');
    let segs: Vec<&str> = clean.split('/').filter(|s| !s.is_empty()).collect();
    if segs.is_empty() {
        return false;
    }
    let mut ignored = false;
    for rule in rules {
        let matched = if rule.dir_only {
            if is_dir {
                rule_matches_path(rule, &segs)
            } else if segs.len() > 1 {
                // Match any ancestor directory
                (1..segs.len()).any(|end| rule_matches_path(rule, &segs[..end]))
            } else {
                false
            }
        } else {
            rule_matches_path(rule, &segs)
                || (segs.len() > 1 && (1..segs.len()).any(|end| rule_matches_path(rule, &segs[..end])))
        };
        if matched {
            ignored = !rule.negated;
        }
    }
    ignored
}

fn rule_matches_path(rule: &GitignoreRule, segs: &[&str]) -> bool {
    if rule.anchored {
        glob_match_segments(&rule.parts, segs)
    } else if rule.parts.len() == 1 {
        segs.last()
            .map(|last| glob_match_str(&rule.raw_pattern, last))
            .unwrap_or(false)
    } else {
        (0..segs.len()).any(|start| glob_match_segments(&rule.parts, &segs[start..]))
    }
}

pub fn list_project_files_sandboxed(
    root_path: &str,
    max_entries: usize,
) -> Result<Vec<ProjectFileEntry>, String> {
    list_project_files_sandboxed_with_options(root_path, max_entries, false)
}

fn is_mwai_preview_rel_path(rel: &str) -> bool {
    rel == ".mwai_preview" || rel.starts_with(".mwai_preview/")
}

pub fn list_project_files_sandboxed_with_options(
    root_path: &str,
    max_entries: usize,
    include_gitignored: bool,
) -> Result<Vec<ProjectFileEntry>, String> {
    list_project_files_sandboxed_internal(root_path, max_entries, include_gitignored, false)
}

pub fn list_project_files_for_agent_sandboxed(
    root_path: &str,
    max_entries: usize,
) -> Result<Vec<ProjectFileEntry>, String> {
    list_project_files_sandboxed_internal(root_path, max_entries, false, true)
}

pub fn list_project_files_in_dir_for_agent_sandboxed(
    root_path: &str,
    subdir: &str,
    max_entries: usize,
) -> Result<Vec<ProjectFileEntry>, String> {
    let trimmed = subdir
        .trim()
        .replace('\\', "/");
    let trimmed = trimmed.trim_matches('/');
    if trimmed.is_empty() || trimmed == "." {
        return list_project_files_for_agent_sandboxed(root_path, max_entries);
    }
    let clean = validate_non_git_relative_path(trimmed)?;
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
    let target = resolve_sandboxed_path(root, &clean)?;
    if !target.exists() {
        return Err(format!("Каталог «{clean}» не найден"));
    }
    if !target.is_dir() {
        return Err(format!("Путь «{clean}» является файлом, а не каталогом"));
    }
    if !target.starts_with(&canonical_root) {
        return Err(format!("Путь выходит за пределы проекта: {subdir}"));
    }

    let gitignore_rules = load_gitignore_rules(&canonical_root);
    let mut out = Vec::new();
    let walker = WalkDir::new(&target)
        .min_depth(1)
        .max_depth(6)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            if entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name) {
                return false;
            }
            if let Ok(rel_p) = entry.path().strip_prefix(&canonical_root) {
                let rel = rel_p.to_string_lossy().replace('\\', "/");
                if !is_mwai_preview_rel_path(&rel)
                    && is_rel_path_gitignored(&rel, entry.file_type().is_dir(), &gitignore_rules)
                {
                    return false;
                }
            }
            true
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

fn list_project_files_sandboxed_internal(
    root_path: &str,
    max_entries: usize,
    include_gitignored: bool,
    always_include_mwai_preview: bool,
) -> Result<Vec<ProjectFileEntry>, String> {
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;

    let gitignore_rules = if include_gitignored {
        Vec::new()
    } else {
        load_gitignore_rules(&canonical_root)
    };

    let mut out = Vec::new();
    let walker = WalkDir::new(&canonical_root)
        .min_depth(1)
        .max_depth(6)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            if entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name) {
                return false;
            }
            if !include_gitignored {
                if let Ok(rel_p) = entry.path().strip_prefix(&canonical_root) {
                    let rel = rel_p.to_string_lossy().replace('\\', "/");
                    if !(always_include_mwai_preview && is_mwai_preview_rel_path(&rel))
                        && is_rel_path_gitignored(&rel, entry.file_type().is_dir(), &gitignore_rules)
                    {
                        return false;
                    }
                }
            }
            true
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectBinaryFilePayload {
    pub data_base64: String,
    pub size_bytes: u64,
}

const MAX_PROJECT_BINARY_BYTES: u64 = 24 * 1024 * 1024;

pub fn read_project_binary_file_sandboxed(
    root_path: &str,
    relative_path: &str,
) -> Result<ProjectBinaryFilePayload, String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    if !meta.is_file() {
        return Err("Указанный путь не является файлом".to_string());
    }
    if meta.len() > MAX_PROJECT_BINARY_BYTES {
        return Err(format!(
            "Файл превышает лимит 24 МБ ({} МБ)",
            meta.len() / (1024 * 1024)
        ));
    }
    let bytes = fs::read(&target).map_err(|e| format!("Ошибка чтения бинарного файла: {e}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(ProjectBinaryFilePayload {
        data_base64: encoded,
        size_bytes: bytes.len() as u64,
    })
}

pub fn write_project_binary_file_sandboxed(
    root_path: &str,
    relative_path: &str,
    data_base64: &str,
) -> Result<u64, String> {
    let cleaned = data_base64.trim();
    let payload_b64 = match cleaned.find(',') {
        Some(idx) if cleaned.starts_with("data:") => &cleaned[idx + 1..],
        _ => cleaned,
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload_b64.replace(['\r', '\n', ' '], ""))
        .map_err(|e| format!("Некорректный base64: {e}"))?;
    if bytes.len() as u64 > MAX_PROJECT_BINARY_BYTES {
        return Err("Размер генерируемого файла превышает лимит 24 МБ".to_string());
    }
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }
    fs::write(&target, &bytes).map_err(|e| format!("Ошибка записи бинарного файла: {e}"))?;
    Ok(bytes.len() as u64)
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

fn is_transient_windows_lock(err: &std::io::Error) -> bool {
    err.kind() == std::io::ErrorKind::PermissionDenied
        || matches!(err.raw_os_error(), Some(5) | Some(32))
}

#[allow(clippy::permissions_set_readonly_false)]
fn clear_readonly_flag(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return;
        }
        let mut perms = meta.permissions();
        if perms.readonly() {
            perms.set_readonly(false);
            let _ = fs::set_permissions(path, perms);
        }
    }
}

fn clear_readonly_recursive(dir: &Path) {
    let entries: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(rd) => rd.flatten().map(|e| e.path()).collect(),
        Err(_) => {
            clear_readonly_flag(dir);
            return;
        }
    };
    for child in entries {
        if child
            .file_name()
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case(".git"))
            .unwrap_or(false)
        {
            continue;
        }
        if let Ok(meta) = fs::symlink_metadata(&child) {
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                clear_readonly_recursive(&child);
            } else {
                clear_readonly_flag(&child);
            }
        }
    }
    clear_readonly_flag(dir);
}

fn remove_file_with_retry(path: &Path) -> std::io::Result<()> {
    let delays_ms = [0u64, 50, 120, 250];
    let mut cleared = false;
    let mut last_err = None;
    for delay in delays_ms {
        if delay > 0 {
            std::thread::sleep(std::time::Duration::from_millis(delay));
        }
        match fs::remove_file(path) {
            Ok(()) => return Ok(()),
            Err(err) if is_transient_windows_lock(&err) => {
                if !cleared {
                    clear_readonly_flag(path);
                    cleared = true;
                }
                last_err = Some(err);
            }
            Err(err) => return Err(err),
        }
    }
    Err(last_err.unwrap_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::PermissionDenied, "permission denied")
    }))
}

fn remove_dir_with_retry(path: &Path, recursive: bool) -> std::io::Result<()> {
    let delays_ms = [0u64, 50, 120, 250];
    let mut cleared = false;
    let mut last_err = None;
    for delay in delays_ms {
        if delay > 0 {
            std::thread::sleep(std::time::Duration::from_millis(delay));
        }
        let res = if recursive {
            fs::remove_dir_all(path)
        } else {
            fs::remove_dir(path)
        };
        match res {
            Ok(()) => return Ok(()),
            Err(err) if is_transient_windows_lock(&err) => {
                if !cleared {
                    if recursive {
                        clear_readonly_recursive(path);
                    } else {
                        clear_readonly_flag(path);
                    }
                    cleared = true;
                }
                last_err = Some(err);
            }
            Err(err) => return Err(err),
        }
    }
    Err(last_err.unwrap_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::PermissionDenied, "permission denied")
    }))
}

pub fn delete_project_file_sandboxed(root_path: &str, relative_path: &str) -> Result<(), String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Файл не найден: {e}"))?;
    if !meta.is_file() {
        return Err(
            "Указанный путь является каталогом. Для удаления папок используйте инструмент project_delete_directory."
                .to_string(),
        );
    }
    remove_file_with_retry(&target).map_err(|e| format!("Ошибка удаления файла: {e}"))
}

/// Safely removes a directory inside the project root.
/// By default (`allow_recursive == false`) only empty directories can be deleted.
/// Always rejects project root, `.git`, symlinks, and any path escaping the project root.
pub fn delete_project_directory_sandboxed(
    root_path: &str,
    relative_path: &str,
    allow_recursive: bool,
) -> Result<String, String> {
    let trimmed = relative_path.trim().trim_start_matches(['/', '\\']).trim_end_matches(['/', '\\']);
    if trimmed.is_empty() || trimmed == "." {
        return Err("Удаление корневой папки проекта запрещено".to_string());
    }
    for comp in Path::new(trimmed).components() {
        match comp {
            std::path::Component::ParentDir | std::path::Component::RootDir | std::path::Component::Prefix(_) => {
                return Err(format!("Путь выходит за пределы проекта: {relative_path}"));
            }
            std::path::Component::Normal(seg) => {
                if seg.to_string_lossy().eq_ignore_ascii_case(".git") {
                    return Err("Удаление служебного каталога .git запрещено".to_string());
                }
            }
            _ => {}
        }
    }

    let canonical_root = Path::new(root_path)
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
    let raw_candidate = canonical_root.join(trimmed);

    // Check symlink_metadata BEFORE canonicalization so symlinks are never followed or deleted recursively
    let sym_meta = fs::symlink_metadata(&raw_candidate)
        .map_err(|e| format!("Каталог не найден: {e}"))?;
    if sym_meta.file_type().is_symlink() {
        return Err("Удаление символических ссылок через project_delete_directory запрещено".to_string());
    }
    if !sym_meta.is_dir() {
        return Err("Указанный путь не является каталогом (для удаления файлов используйте project_delete_file)".to_string());
    }

    let target = resolve_sandboxed_path(Path::new(root_path), trimmed)?;
    if target == canonical_root {
        return Err("Удаление корневой папки проекта запрещено".to_string());
    }
    if let Ok(rel_after) = target.strip_prefix(&canonical_root) {
        for comp in rel_after.components() {
            if let std::path::Component::Normal(seg) = comp {
                if seg.to_string_lossy().eq_ignore_ascii_case(".git") {
                    return Err("Удаление служебного каталога .git запрещено".to_string());
                }
            }
        }
    } else {
        return Err(format!("Путь выходит за пределы проекта: {relative_path}"));
    }

    // Explicitly close the ReadDir handle before removing the directory:
    // on Windows an open ReadDir handle causes remove_dir to fail with ERROR_ACCESS_DENIED (os error 5).
    let is_empty = {
        let mut entries = fs::read_dir(&target)
            .map_err(|e| format!("Не удалось прочитать каталог {trimmed}: {e}"))?;
        let empty = entries.next().is_none();
        drop(entries);
        empty
    };

    if is_empty {
        remove_dir_with_retry(&target, false)
            .map_err(|e| format!("Ошибка удаления пустого каталога: {e}"))?;
        return Ok(format!("Удалён пустой каталог {trimmed}"));
    }

    if !allow_recursive {
        return Err(format!(
            "Каталог «{trimmed}» не пустой. По умолчанию project_delete_directory удаляет только пустые каталоги. Удалите файлы внутри или включите опцию «Рекурсивное удаление непустых папок» в Настройках → Инструменты."
        ));
    }

    remove_dir_with_retry(&target, true)
        .map_err(|e| format!("Ошибка рекурсивного удаления каталога: {e}"))?;
    Ok(format!("Рекурсивно удалён каталог {trimmed}"))
}

fn validate_non_git_relative_path(relative_path: &str) -> Result<String, String> {
    let trimmed = relative_path
        .trim()
        .trim_start_matches(['/', '\\'])
        .trim_end_matches(['/', '\\']);
    if trimmed.is_empty() || trimmed == "." {
        return Err("Относительный путь не должен быть пустым или указывать на корень проекта".to_string());
    }
    for comp in Path::new(trimmed).components() {
        match comp {
            std::path::Component::ParentDir
            | std::path::Component::RootDir
            | std::path::Component::Prefix(_) => {
                return Err(format!("Путь выходит за пределы проекта: {relative_path}"));
            }
            std::path::Component::Normal(seg) => {
                if seg.to_string_lossy().eq_ignore_ascii_case(".git") {
                    return Err("Операции со служебным каталогом .git запрещены".to_string());
                }
            }
            _ => {}
        }
    }
    Ok(trimmed.replace('\\', "/"))
}

/// Safely creates a directory (including missing parent directories) inside the project root.
pub fn create_project_directory_sandboxed(
    root_path: &str,
    relative_path: &str,
) -> Result<(), String> {
    let clean = validate_non_git_relative_path(relative_path)?;
    let target = resolve_sandboxed_path(Path::new(root_path), &clean)?;
    if target.exists() {
        return if target.is_dir() {
            Err(format!("Папка «{clean}» уже существует"))
        } else {
            Err(format!("По пути «{clean}» уже существует файл"))
        };
    }
    fs::create_dir_all(&target).map_err(|e| format!("Ошибка создания папки «{clean}»: {e}"))
}

/// Safely renames or moves a file or directory strictly inside the project root.
pub fn rename_project_entry_sandboxed(
    root_path: &str,
    from_relative_path: &str,
    to_relative_path: &str,
) -> Result<(), String> {
    let from_clean = validate_non_git_relative_path(from_relative_path)?;
    let to_clean = validate_non_git_relative_path(to_relative_path)?;
    if from_clean == to_clean {
        return Ok(());
    }
    let root = Path::new(root_path);
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
    let from_raw = canonical_root.join(&from_clean);
    let sym_meta = fs::symlink_metadata(&from_raw)
        .map_err(|e| format!("Исходный файл или папка не найдены: {e}"))?;
    if sym_meta.file_type().is_symlink() {
        return Err("Переименование или перенос символических ссылок запрещены".to_string());
    }
    let from_target = resolve_sandboxed_path(root, &from_clean)?;
    let to_target = resolve_sandboxed_path(root, &to_clean)?;
    if from_target == canonical_root || to_target == canonical_root {
        return Err("Операция с корневой папкой проекта запрещена".to_string());
    }
    if sym_meta.is_dir() && to_target.starts_with(&from_target) {
        return Err("Нельзя переместить папку внутрь самой себя".to_string());
    }
    if to_target.exists() {
        let same_ci_file = from_clean.eq_ignore_ascii_case(&to_clean);
        if !same_ci_file {
            return Err(format!("Целевой путь «{to_clean}» уже существует"));
        }
    }
    if let Some(parent) = to_target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать родительскую папку: {e}"))?;
    }
    fs::rename(&from_target, &to_target)
        .map_err(|e| format!("Ошибка переименования/перемещения: {e}"))
}

fn copy_dir_recursive_safe(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Не удалось создать папку назначения: {e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("Ошибка чтения папки источника: {e}"))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("Ошибка чтения элемента папки: {e}"))?;
        let file_name = entry.file_name();
        if file_name.to_string_lossy().eq_ignore_ascii_case(".git") {
            continue;
        }
        let src_child = entry.path();
        let dst_child = dst.join(&file_name);
        let meta = fs::symlink_metadata(&src_child)
            .map_err(|e| format!("Не удалось прочитать метаданные: {e}"))?;
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            copy_dir_recursive_safe(&src_child, &dst_child)?;
        } else if meta.is_file() {
            fs::copy(&src_child, &dst_child)
                .map_err(|e| format!("Ошибка копирования файла: {e}"))?;
        }
    }
    Ok(())
}

/// Safely copies a file or directory (recursively) strictly inside the project root.
pub fn copy_project_entry_sandboxed(
    root_path: &str,
    from_relative_path: &str,
    to_relative_path: &str,
) -> Result<(), String> {
    let from_clean = validate_non_git_relative_path(from_relative_path)?;
    let to_clean = validate_non_git_relative_path(to_relative_path)?;
    let root = Path::new(root_path);
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;
    let from_raw = canonical_root.join(&from_clean);
    let sym_meta = fs::symlink_metadata(&from_raw)
        .map_err(|e| format!("Исходный файл или папка не найдены: {e}"))?;
    if sym_meta.file_type().is_symlink() {
        return Err("Копирование символических ссылок запрещено".to_string());
    }
    let from_target = resolve_sandboxed_path(root, &from_clean)?;
    let to_target = resolve_sandboxed_path(root, &to_clean)?;
    if from_target == canonical_root || to_target == canonical_root {
        return Err("Операция с корневой папкой проекта запрещена".to_string());
    }
    if sym_meta.is_dir() && to_target.starts_with(&from_target) {
        return Err("Нельзя скопировать папку внутрь самой себя".to_string());
    }
    if to_target.exists() {
        return Err(format!("Целевой путь «{to_clean}» уже существует"));
    }
    if let Some(parent) = to_target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать родительскую папку: {e}"))?;
    }
    if sym_meta.is_dir() {
        copy_dir_recursive_safe(&from_target, &to_target)
    } else {
        fs::copy(&from_target, &to_target)
            .map(|_| ())
            .map_err(|e| format!("Ошибка копирования файла: {e}"))
    }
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
    cmd.stdin(std::process::Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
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

pub fn read_project_file_range_sandboxed(
    root_path: &str,
    relative_path: &str,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<(String, usize, usize, usize), String> {
    let full = read_project_file_sandboxed(root_path, relative_path)?;
    let lines: Vec<&str> = full.lines().collect();
    let total = lines.len();
    if offset.is_none() && limit.is_none() {
        return Ok((full, 1, total, total));
    }
    let start_line = offset.unwrap_or(1).max(1);
    let max_lines = limit.unwrap_or(200).clamp(1, 1000);
    if start_line > total && total > 0 {
        return Ok((
            format!("(Диапазон за пределами файла: всего строк {total})"),
            start_line,
            total,
            total,
        ));
    }
    let start_idx = start_line.saturating_sub(1).min(total);
    let end_idx = (start_idx + max_lines).min(total);
    let numbered = lines[start_idx..end_idx]
        .iter()
        .enumerate()
        .map(|(i, line)| format!("{:>5}: {}", start_idx + i + 1, line))
        .collect::<Vec<_>>()
        .join("\n");
    Ok((numbered, start_idx + 1, end_idx, total))
}

pub fn multi_edit_project_file_sandboxed(
    root_path: &str,
    relative_path: &str,
    edits: &[(String, String)],
) -> Result<String, String> {
    if edits.is_empty() {
        return Err("Список правок edits не должен быть пустым".to_string());
    }
    let original = read_project_file_sandboxed(root_path, relative_path)?;
    let had_crlf = original.contains("\r\n");
    let mut working = original.replace("\r\n", "\n");

    for (idx, (old_text, new_text)) in edits.iter().enumerate() {
        if old_text.is_empty() {
            return Err(format!("Правка #{}: old_text пуст", idx + 1));
        }
        let norm_old = old_text.replace("\r\n", "\n");
        let norm_new = new_text.replace("\r\n", "\n");
        let matches = working.matches(&norm_old).count();
        if matches == 0 {
            return Err(format!(
                "Правка #{}: фрагмент не найден в {relative_path} (ни одна правка не записана)",
                idx + 1
            ));
        }
        if matches > 1 {
            return Err(format!(
                "Правка #{}: найдено {matches} совпадений в {relative_path}; уточните контекст",
                idx + 1
            ));
        }
        working = working.replacen(&norm_old, &norm_new, 1);
    }

    let final_text = if had_crlf {
        working.replace('\n', "\r\n")
    } else {
        working
    };
    write_project_file_sandboxed(root_path, relative_path, &final_text)?;
    Ok(format!(
        "Атомарно применено правок: {} в файле {relative_path}",
        edits.len()
    ))
}

fn glob_to_regex(pattern: &str) -> Result<Regex, String> {
    let mut re = String::from("^");
    let chars: Vec<char> = pattern.trim().replace('\\', "/").chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '*' => {
                if i + 1 < chars.len() && chars[i + 1] == '*' {
                    re.push_str(".*");
                    i += 2;
                    if i < chars.len() && chars[i] == '/' {
                        re.push_str("(?:.*/)?");
                        i += 1;
                    }
                    continue;
                }
                re.push_str("[^/]*");
            }
            '?' => re.push_str("[^/]"),
            '.' | '+' | '(' | ')' | '|' | '^' | '$' | '{' | '}' | '[' | ']' => {
                re.push('\\');
                re.push(chars[i]);
            }
            c => re.push(c),
        }
        i += 1;
    }
    re.push('$');
    Regex::new(&re).map_err(|e| format!("Некорректный glob-шаблон «{pattern}»: {e}"))
}

fn glob_pattern_targets_dirs(pattern: &str) -> bool {
    let norm = pattern.trim().replace('\\', "/");
    if norm.ends_with('/') {
        return true;
    }
    let last = norm.rsplit('/').next().unwrap_or(&norm);
    if last.is_empty() || last == "*" || last == "**" {
        return true;
    }
    !last.contains('.')
}

fn extract_static_glob_prefix(pattern: &str) -> Option<String> {
    let norm = pattern.trim().replace('\\', "/");
    let segments: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() <= 1 {
        return None;
    }
    let mut prefix = Vec::new();
    for seg in &segments {
        if seg.contains('*') || seg.contains('?') || seg.contains('[') || seg.contains(']') {
            break;
        }
        prefix.push(*seg);
    }
    if prefix.is_empty() || prefix.len() >= segments.len() {
        None
    } else {
        Some(prefix.join("/"))
    }
}

pub fn glob_project_files_sandboxed(
    root_path: &str,
    pattern: &str,
    max_results: usize,
) -> Result<Vec<String>, String> {
    glob_project_entries_sandboxed(root_path, pattern, max_results, None)
}

pub fn glob_project_entries_sandboxed(
    root_path: &str,
    pattern: &str,
    max_results: usize,
    include_dirs: Option<bool>,
) -> Result<Vec<String>, String> {
    let normalized = pattern.trim().replace('\\', "/");
    if normalized.is_empty() {
        return Err("Параметр pattern не должен быть пустым".to_string());
    }
    let show_dirs = include_dirs.unwrap_or_else(|| glob_pattern_targets_dirs(&normalized));
    let dir_normalized = if normalized.ends_with('/') {
        format!("{normalized}*")
    } else {
        normalized.clone()
    };
    let effective = if dir_normalized.contains('/') || dir_normalized.starts_with("**") {
        dir_normalized
    } else {
        format!("**/{dir_normalized}")
    };
    let re = glob_to_regex(&effective)?;
    let entries = match extract_static_glob_prefix(&effective) {
        Some(prefix) => match list_project_files_in_dir_for_agent_sandboxed(root_path, &prefix, 3000)
        {
            Ok(list) => list,
            Err(_) => list_project_files_for_agent_sandboxed(root_path, 3000)?,
        },
        None => list_project_files_for_agent_sandboxed(root_path, 3000)?,
    };
    let limit = max_results.clamp(1, 300);
    let mut out = Vec::new();
    for entry in entries {
        if entry.kind == "dir" && !show_dirs {
            continue;
        }
        if re.is_match(&entry.path) {
            if entry.kind == "dir" {
                out.push(format!("{}/", entry.path));
            } else {
                out.push(entry.path);
            }
            if out.len() >= limit {
                break;
            }
        }
    }
    Ok(out)
}

pub fn grep_project_regex_sandboxed(
    root_path: &str,
    pattern: &str,
    glob_filter: Option<&str>,
    context_lines: usize,
    max_results: usize,
) -> Result<Vec<String>, String> {
    let trimmed = pattern.trim();
    if trimmed.is_empty() {
        return Err("Регулярное выражение pattern не должно быть пустым".to_string());
    }
    let re = Regex::new(trimmed).map_err(|e| format!("Ошибка regex «{trimmed}»: {e}"))?;
    let glob_re = match glob_filter.map(str::trim).filter(|s| !s.is_empty()) {
        Some(g) => {
            let eff = if g.contains('/') || g.starts_with("**") {
                g.to_string()
            } else {
                format!("**/{g}")
            };
            Some(glob_to_regex(&eff)?)
        }
        None => None,
    };

    let root = Path::new(root_path);
    if !root.is_dir() {
        return Err(format!("Папка проекта не найдена: {root_path}"));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;

    let ctx = context_lines.min(5);
    let limit = max_results.clamp(1, 150);
    let mut blocks = Vec::new();

    let walker = WalkDir::new(&canonical_root)
        .min_depth(1)
        .max_depth(8)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !(entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name))
        });

    for entry in walker.flatten() {
        if blocks.len() >= limit {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = match entry.path().strip_prefix(&canonical_root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        if let Some(ref gr) = glob_re {
            if !gr.is_match(&rel) {
                continue;
            }
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.len() > MAX_READ_BYTES {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let lines: Vec<&str> = content.lines().collect();
        for (idx, line) in lines.iter().enumerate() {
            if re.is_match(line) {
                if ctx == 0 {
                    let snippet: String = line.trim().chars().take(240).collect();
                    blocks.push(format!("{rel}:{}: {snippet}", idx + 1));
                } else {
                    let from = idx.saturating_sub(ctx);
                    let to = (idx + ctx + 1).min(lines.len());
                    let mut chunk = vec![format!("--- {rel}:{} ---", idx + 1)];
                    for (j, l) in lines[from..to].iter().enumerate() {
                        let marker = if from + j == idx { ">" } else { " " };
                        let snippet: String = l.chars().take(220).collect();
                        chunk.push(format!("{marker}{:>5}: {snippet}", from + j + 1));
                    }
                    blocks.push(chunk.join("\n"));
                }
                if blocks.len() >= limit {
                    break;
                }
            }
        }
    }

    Ok(blocks)
}

pub fn collect_agents_md_hierarchy(root_path: &str) -> Result<(usize, String), String> {
    let root = Path::new(root_path);
    if !root.is_dir() {
        return Ok((0, String::new()));
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Не удалось открыть папку проекта: {e}"))?;

    let mut found: Vec<(String, String)> = Vec::new();
    let walker = WalkDir::new(&canonical_root)
        .min_depth(1)
        .max_depth(4)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !(entry.file_type().is_dir() && SKIPPED_DIRS.iter().any(|s| *s == name))
        });

    for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy();
        if fname.eq_ignore_ascii_case("AGENTS.md") {
            let rel = entry
                .path()
                .strip_prefix(&canonical_root)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| "AGENTS.md".to_string());
            if let Ok(content) = fs::read_to_string(entry.path()) {
                found.push((rel, content));
            }
        }
    }

    found.sort_by(|a, b| a.0.len().cmp(&b.0.len()).then_with(|| a.0.cmp(&b.0)));
    let count = found.len();
    let mut combined = String::new();
    for (rel, body) in found {
        let trimmed = body.trim();
        if trimmed.is_empty() {
            continue;
        }
        let section = format!("### {rel}\n{}\n\n", trimmed.chars().take(5000).collect::<String>());
        if combined.len() + section.len() > 12000 && !combined.is_empty() {
            break;
        }
        combined.push_str(&section);
    }

    Ok((count, combined.trim().to_string()))
}

fn build_git_command(root_path: &str, git_dir_override: Option<&str>) -> Command {
    let mut cmd = Command::new("git");
    cmd.stdin(std::process::Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if let Some(git_dir) = git_dir_override.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.arg(format!("--git-dir={git_dir}"));
        cmd.arg(format!("--work-tree={root_path}"));
    } else {
        cmd.current_dir(root_path);
    }
    cmd
}

pub fn run_git_args(
    root_path: &str,
    git_dir_override: Option<&str>,
    args: &[&str],
) -> Result<String, String> {
    let mut cmd = build_git_command(root_path, git_dir_override);
    cmd.args(args);
    let output = cmd
        .output()
        .map_err(|e| format!("Не удалось запустить git: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !output.status.success() {
        return Err(if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            format!("git {} завершился с ошибкой", args.join(" "))
        });
    }
    if stdout.is_empty() && !stderr.is_empty() {
        Ok(stderr)
    } else if stdout.is_empty() {
        Ok(format!("git {} выполнен успешно", args.join(" ")))
    } else {
        Ok(stdout)
    }
}

pub fn inspect_git_sync_status(
    root_path: &str,
    git_dir_override: Option<&str>,
    fetch_remote: bool,
) -> Result<GitSyncStatus, String> {
    let trimmed_root = root_path.trim();
    if trimmed_root.is_empty() {
        return Err("Локальная папка проекта не указана".to_string());
    }
    if !Path::new(trimmed_root).is_dir() {
        return Err(format!("Папка проекта не найдена: {trimmed_root}"));
    }

    if run_git_args(trimmed_root, git_dir_override, &["rev-parse", "--is-inside-work-tree"]).is_err()
    {
        return Ok(GitSyncStatus {
            branch: "—".to_string(),
            upstream: None,
            ahead: 0,
            behind: 0,
            dirty_count: 0,
            clean: true,
            last_commit: None,
            has_git: false,
            message: "В этой папке не найден локальный Git-репозиторий".to_string(),
            output: String::new(),
        });
    }

    let mut log_lines: Vec<String> = Vec::new();
    let mut fetch_error: Option<String> = None;
    if fetch_remote {
        match run_git_args(trimmed_root, git_dir_override, &["fetch", "--all", "--prune"]) {
            Ok(out) => {
                if !out.trim().is_empty() {
                    log_lines.push(out);
                }
            }
            Err(err) => {
                fetch_error = Some(err.clone());
                log_lines.push(format!("fetch warning: {err}"));
            }
        }
    }

    let branch = run_git_args(
        trimmed_root,
        git_dir_override,
        &["rev-parse", "--abbrev-ref", "HEAD"],
    )
    .unwrap_or_else(|_| "unknown".to_string());

    let upstream = run_git_args(
        trimmed_root,
        git_dir_override,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    )
    .ok()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

    let (ahead, behind) = if upstream.is_some() {
        match run_git_args(
            trimmed_root,
            git_dir_override,
            &["rev-list", "--left-right", "--count", "HEAD...@{u}"],
        ) {
            Ok(counts) => {
                let mut parts = counts.split_whitespace();
                let a = parts.next().and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
                let b = parts.next().and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
                (a, b)
            }
            Err(_) => (0, 0),
        }
    } else {
        (0, 0)
    };

    let status_out = run_git_args(trimmed_root, git_dir_override, &["status", "--porcelain"])
        .unwrap_or_default();
    let dirty_count = status_out
        .lines()
        .filter(|l| !l.trim().is_empty() && !l.starts_with("git "))
        .count();
    let clean = dirty_count == 0;

    let last_commit = run_git_args(
        trimmed_root,
        git_dir_override,
        &["log", "-1", "--oneline"],
    )
    .ok()
    .filter(|s| !s.trim().is_empty());

    let message = if let Some(err) = fetch_error {
        format!("Не удалось проверить remote: {err}")
    } else if upstream.is_none() {
        format!("Ветка {branch} не привязана к удалённой upstream-ветке")
    } else if behind > 0 && ahead > 0 {
        format!(
            "Ветка {branch} разошлась с {up}: отстаёт на {behind}, впереди на {ahead}",
            up = upstream.as_deref().unwrap_or("remote")
        )
    } else if behind > 0 {
        format!(
            "Локальный Git отстаёт от {up} на {behind} коммит(ов)",
            up = upstream.as_deref().unwrap_or("remote")
        )
    } else if ahead > 0 {
        format!(
            "Локальная ветка {branch} впереди {up} на {ahead} коммит(ов)",
            up = upstream.as_deref().unwrap_or("remote")
        )
    } else {
        format!(
            "Локальный Git актуален ({branch} == {up})",
            up = upstream.as_deref().unwrap_or("remote")
        )
    };

    Ok(GitSyncStatus {
        branch,
        upstream,
        ahead,
        behind,
        dirty_count,
        clean,
        last_commit,
        has_git: true,
        message,
        output: log_lines.join("\n"),
    })
}

pub fn sync_git_pull(
    root_path: &str,
    git_dir_override: Option<&str>,
    mode: &str,
) -> Result<GitSyncStatus, String> {
    let trimmed_root = root_path.trim();
    if trimmed_root.is_empty() {
        return Err("Локальная папка проекта не указана".to_string());
    }
    if !Path::new(trimmed_root).is_dir() {
        return Err(format!("Папка проекта не найдена: {trimmed_root}"));
    }

    let fetch_out = run_git_args(trimmed_root, git_dir_override, &["fetch", "--all", "--prune"])?;
    let pull_args: Vec<&str> = match mode {
        "rebase_autostash" => vec!["pull", "--rebase", "--autostash"],
        _ => vec!["pull", "--ff-only"],
    };
    let pull_out = run_git_args(trimmed_root, git_dir_override, &pull_args)?;
    let mut refreshed = inspect_git_sync_status(trimmed_root, git_dir_override, false)?;
    refreshed.output = [fetch_out, pull_out]
        .into_iter()
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    if refreshed.behind == 0 {
        refreshed.message = format!(
            "Локальный Git актуализирован ({})",
            refreshed.upstream.as_deref().unwrap_or(&refreshed.branch)
        );
    }
    Ok(refreshed)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitFileChangeDto {
    pub path: String,
    pub status: String,
    pub old_path: Option<String>,
    pub additions: u32,
    pub deletions: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHistoryCommitDto {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub email: String,
    pub date: String,
    pub relative_date: String,
    pub subject: String,
    pub body: Option<String>,
    pub refs: Vec<String>,
    pub parents: Vec<String>,
    pub files: Vec<GitCommitFileChangeDto>,
}

pub fn get_git_history_list(
    root_path: &str,
    git_dir_override: Option<&str>,
    file_path: Option<&str>,
    limit: Option<u32>,
) -> Result<Vec<GitHistoryCommitDto>, String> {
    let max_items = limit.unwrap_or(80).clamp(1, 300);
    let max_arg = format!("-n{max_items}");
    let pretty = "--pretty=format:%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%ai%x1f%ar%x1f%D%x1f%P%x1f%s%x1f%b%x1d";
    let mut args: Vec<String> = vec![
        "log".to_string(),
        max_arg,
        pretty.to_string(),
        "--numstat".to_string(),
    ];
    let trimmed_file = file_path.map(str::trim).filter(|s| !s.is_empty());
    if let Some(fp) = trimmed_file {
        args.push("--follow".to_string());
        args.push("--".to_string());
        args.push(fp.to_string());
    }
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let raw = run_git_args(root_path, git_dir_override, &arg_refs)?;
    if raw.starts_with("git log ") && raw.contains("выполнен успешно") {
        return Ok(Vec::new());
    }

    let mut commits: Vec<GitHistoryCommitDto> = Vec::new();
    for record in raw.split('\x1e') {
        let rec = record.trim();
        if rec.is_empty() {
            continue;
        }
        let (meta_part, files_part) = match rec.split_once('\x1d') {
            Some((m, f)) => (m, f),
            None => (rec, ""),
        };
        let parts: Vec<&str> = meta_part.split('\x1f').collect();
        if parts.len() < 9 {
            continue;
        }
        let refs: Vec<String> = parts[6]
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
        let parents: Vec<String> = parts[7]
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
        let body = parts
            .get(9)
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        let mut files: Vec<GitCommitFileChangeDto> = Vec::new();
        for line in files_part.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let cols: Vec<&str> = trimmed.split('\t').collect();
            if cols.len() >= 3 {
                let additions = cols[0].parse::<u32>().unwrap_or(0);
                let deletions = cols[1].parse::<u32>().unwrap_or(0);
                let path = cols[2].trim().to_string();
                files.push(GitCommitFileChangeDto {
                    path,
                    status: "M".to_string(),
                    old_path: None,
                    additions,
                    deletions,
                });
            }
        }

        commits.push(GitHistoryCommitDto {
            hash: parts[0].to_string(),
            short_hash: parts[1].to_string(),
            author: parts[2].to_string(),
            email: parts[3].to_string(),
            date: parts[4].to_string(),
            relative_date: parts[5].to_string(),
            subject: parts[8].to_string(),
            body,
            refs,
            parents,
            files,
        });
    }
    Ok(commits)
}

pub fn get_git_commit_detail(
    root_path: &str,
    git_dir_override: Option<&str>,
    hash: &str,
    file_path: Option<&str>,
) -> Result<String, String> {
    let trimmed_hash = hash.trim();
    if trimmed_hash.is_empty()
        || !trimmed_hash
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == '~' || c == '^')
    {
        return Err("Некорректный хеш коммита".to_string());
    }
    let mut args: Vec<String> = vec![
        "show".to_string(),
        "--format=".to_string(),
        "--unified=3".to_string(),
        "--no-color".to_string(),
        trimmed_hash.to_string(),
    ];
    if let Some(fp) = file_path.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--".to_string());
        args.push(fp.to_string());
    }
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let out = run_git_args(root_path, git_dir_override, &arg_refs)?;
    if out.len() > 220_000 {
        let mut truncated = out[..220_000].to_string();
        truncated.push_str("\n... [diff обрезан по лимиту 220 КБ]");
        return Ok(truncated);
    }
    Ok(out)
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

    #[test]
    fn test_agent_tools_see_and_write_mwai_preview_even_when_gitignored() {
        let base = std::env::temp_dir().join(format!("mwai_preview_gi_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&base).unwrap();
        let root_str = base.to_string_lossy().to_string();

        write_project_file_sandboxed(&root_str, ".gitignore", ".mwai_preview/\nignored_dir/\n").unwrap();
        write_project_file_sandboxed(&root_str, ".mwai_preview/index.html", "<h1>demo</h1>").unwrap();
        write_project_file_sandboxed(&root_str, "ignored_dir/secret.txt", "skip").unwrap();

        let ui_entries = list_project_files_sandboxed(&root_str, 100).unwrap();
        assert!(!ui_entries.iter().any(|e| e.path.starts_with(".mwai_preview")));
        assert!(!ui_entries.iter().any(|e| e.path.starts_with("ignored_dir")));

        let agent_entries = list_project_files_for_agent_sandboxed(&root_str, 100).unwrap();
        assert!(agent_entries.iter().any(|e| e.path == ".mwai_preview/index.html"));
        assert!(!agent_entries.iter().any(|e| e.path.starts_with("ignored_dir")));

        let glob_hits = glob_project_files_sandboxed(&root_str, ".mwai_preview/*.html", 20).unwrap();
        assert_eq!(glob_hits, vec![".mwai_preview/index.html".to_string()]);
        assert_eq!(
            read_project_file_sandboxed(&root_str, ".mwai_preview/index.html").unwrap(),
            "<h1>demo</h1>"
        );

        let _ = fs::remove_dir_all(&base);
    }
}
