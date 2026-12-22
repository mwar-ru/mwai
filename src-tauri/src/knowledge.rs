use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct KnowledgeFileInfo {
    pub relative_path: String,
    pub size_bytes: u64,
    pub updated_at: Option<String>,
}

fn sanitize_slug(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        "project".to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

fn resolve_base_knowledge_dir(app_data_dir: &Path, base_folder: Option<&str>) -> PathBuf {
    let default_base = app_data_dir.join("projects-knowledge");

    let Some(raw) = base_folder.map(str::trim).filter(|s| !s.is_empty()) else {
        return default_base;
    };

    if let Some(rest) = raw
        .strip_prefix("<AppData>/mwai/")
        .or_else(|| raw.strip_prefix("<AppData>\\mwai\\"))
    {
        return app_data_dir.join(rest);
    }

    if let Some(rest) = raw
        .strip_prefix("<AppData>/")
        .or_else(|| raw.strip_prefix("<AppData>\\"))
    {
        return app_data_dir
            .parent()
            .unwrap_or(app_data_dir)
            .join(rest);
    }

    #[cfg(target_os = "android")]
    {
        let bytes = raw.as_bytes();
        let looks_windows = (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
            || raw.starts_with("\\\\");
        if looks_windows {
            return default_base;
        }
    }

    PathBuf::from(raw)
}

fn resolve_safe_relative_path(base_dir: &Path, relative_file: &str) -> Result<PathBuf, String> {
    let trimmed = relative_file.trim().trim_start_matches(['/', '\\']);
    if trimmed.is_empty() {
        return Err("Имя файла документа не указано.".to_string());
    }
    let rel = Path::new(trimmed);
    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Недопустимый относительный путь файла знаний.".to_string());
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Имя файла документа не указано.".to_string());
    }
    Ok(base_dir.join(clean))
}

pub fn save_project_knowledge_doc(
    app_data_dir: &Path,
    base_folder: Option<&str>,
    project_slug: &str,
    relative_file: &str,
    content: &str,
) -> Result<String, String> {
    let root = resolve_base_knowledge_dir(app_data_dir, base_folder).join(sanitize_slug(project_slug));
    let target = resolve_safe_relative_path(&root, relative_file)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать папку базы знаний: {e}"))?;
    }
    fs::write(&target, content.as_bytes())
        .map_err(|e| format!("Не удалось сохранить документ «{}»: {e}", target.display()))?;
    Ok(target.to_string_lossy().into_owned())
}

pub fn read_project_knowledge_doc(
    app_data_dir: &Path,
    base_folder: Option<&str>,
    project_slug: &str,
    relative_file: &str,
) -> Result<Option<String>, String> {
    let root = resolve_base_knowledge_dir(app_data_dir, base_folder).join(sanitize_slug(project_slug));
    let target = resolve_safe_relative_path(&root, relative_file)?;
    if !target.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(&target)
        .map_err(|e| format!("Не удалось прочитать документ «{}»: {e}", target.display()))?;
    Ok(Some(text))
}

pub fn list_project_knowledge_files(
    app_data_dir: &Path,
    base_folder: Option<&str>,
    project_slug: &str,
) -> Result<Vec<KnowledgeFileInfo>, String> {
    let root = resolve_base_knowledge_dir(app_data_dir, base_folder).join(sanitize_slug(project_slug));
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in walkdir::WalkDir::new(&root)
        .max_depth(4)
        .into_iter()
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Ok(rel) = entry.path().strip_prefix(&root) else {
            continue;
        };
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let updated_at = meta.and_then(|m| m.modified().ok()).map(|st| {
            let dt: chrono::DateTime<chrono::Utc> = st.into();
            dt.to_rfc3339()
        });
        out.push(KnowledgeFileInfo {
            relative_path: rel.to_string_lossy().replace('\\', "/"),
            size_bytes,
            updated_at,
        });
    }
    out.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(out)
}

pub fn save_project_plan_files(
    app_data_dir: &Path,
    base_folder: Option<&str>,
    project_slug: &str,
    plan_json: &str,
    plan_markdown: &str,
) -> Result<String, String> {
    let json_path =
        save_project_knowledge_doc(app_data_dir, base_folder, project_slug, "PLAN.json", plan_json)?;
    let _ = save_project_knowledge_doc(
        app_data_dir,
        base_folder,
        project_slug,
        "PLAN.md",
        plan_markdown,
    )?;
    Ok(json_path)
}
