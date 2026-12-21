use axum::Router;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tokio::sync::{oneshot, Mutex};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::ServeDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreviewServerStatus {
    pub running: bool,
    pub port: u16,
    pub url: String,
    pub root_path: String,
    pub preview_dir: String,
    pub has_index_html: bool,
    pub gitignore_updated: bool,
    pub reload_version: u64,
    pub error: Option<String>,
}

struct ActivePreviewHandle {
    shutdown_tx: oneshot::Sender<()>,
    port: u16,
    root_path: String,
    preview_dir: String,
    gitignore_updated: bool,
}

#[derive(Default)]
pub struct PreviewServerManager {
    handles: Mutex<HashMap<String, ActivePreviewHandle>>,
}

fn ensure_preview_gitignore(root: &Path) -> bool {
    let gitignore_path = root.join(".gitignore");
    if gitignore_path.is_file() {
        if let Ok(content) = fs::read_to_string(&gitignore_path) {
            let already = content
                .lines()
                .any(|l| l.trim() == ".mwai_preview" || l.trim() == ".mwai_preview/");
            if already {
                return false;
            }
            let sep = if content.ends_with('\n') || content.is_empty() {
                ""
            } else {
                "\n"
            };
            let next = format!("{content}{sep}.mwai_preview/\n");
            return fs::write(&gitignore_path, next).is_ok();
        }
    } else if root.join(".git").exists() {
        return fs::write(&gitignore_path, ".mwai_preview/\n").is_ok();
    }
    false
}

fn ensure_preview_dir(root: &Path) -> Result<(PathBuf, bool), String> {
    let preview_dir = root.join(".mwai_preview");
    fs::create_dir_all(&preview_dir)
        .map_err(|e| format!("Не удалось создать папку .mwai_preview/: {e}"))?;
    let index_path = preview_dir.join("index.html");
    if !index_path.is_file() {
        let project_name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Project".to_string());
        let starter = format!(
            r#"<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{project_name} · .mwai_preview</title>
  <style>
    body{{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:#0b1220;color:#e2e8f0;padding:24px;}}
    .box{{max-width:520px;border:1px solid #24324c;background:#11192a;border-radius:14px;padding:22px;}}
    h1{{margin:0 0 8px;font-size:18px;color:#38bdf8;}}
    p{{margin:0 0 10px;font-size:13px;line-height:1.55;color:#94a3b8;}}
    code{{background:#1e293b;color:#f8fafc;padding:2px 6px;border-radius:4px;font-size:12px;}}
  </style>
</head>
<body>
  <div class="box">
    <h1>{project_name} · Live HTML Preview</h1>
    <p>Локальный сервер раздаёт реальные файлы из папки <code>.mwai_preview/</code>.</p>
    <p>Агент или пользователь может обновлять <code>.mwai_preview/index.html</code>, CSS и JS — страница готова к мгновенному обновлению.</p>
  </div>
</body>
</html>"#
        );
        let _ = fs::write(&index_path, starter);
    }
    let gitignore_updated = ensure_preview_gitignore(root);
    Ok((preview_dir, gitignore_updated))
}

fn compute_dir_fingerprint(dir: &Path) -> u64 {
    let mut hash: u64 = 14695981039346656037;
    let mut stack: Vec<PathBuf> = vec![dir.to_path_buf()];
    let mut count = 0usize;
    while let Some(current) = stack.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            count += 1;
            if count > 250 {
                break;
            }
            let path = entry.path();
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    stack.push(path);
                } else {
                    let len = meta.len();
                    let modified = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let file_name = entry.file_name();
                    let name = file_name.to_string_lossy();
                    for b in name.bytes() {
                        hash ^= b as u64;
                        hash = hash.wrapping_mul(1099511628211);
                    }
                    hash ^= len;
                    hash = hash.wrapping_mul(1099511628211);
                    hash ^= modified;
                    hash = hash.wrapping_mul(1099511628211);
                }
            }
        }
    }
    hash
}

impl PreviewServerManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn start_preview(
        &self,
        project_id: &str,
        root_path: &str,
    ) -> Result<PreviewServerStatus, String> {
        let root = Path::new(root_path);
        if !root.is_dir() {
            return Err(format!("Папка проекта не найдена: {root_path}"));
        }

        self.stop_preview(project_id).await;

        let (preview_dir, gitignore_updated) = ensure_preview_dir(root)?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Не удалось открыть локальный порт для превью: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Не удалось определить порт превью: {e}"))?
            .port();

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let serve_dir = ServeDir::new(&preview_dir).append_index_html_on_directories(true);
        let version_dir = preview_dir.clone();
        let cors = CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any);

        let router = Router::new()
            .route(
                "/__mwai_version",
                axum::routing::get(move || {
                    let d = version_dir.clone();
                    async move { compute_dir_fingerprint(&d).to_string() }
                }),
            )
            .fallback_service(serve_dir)
            .layer(cors);

        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            });
            let _ = server.await;
        });

        let preview_dir_str = preview_dir.to_string_lossy().into_owned();
        let has_index_html = preview_dir.join("index.html").is_file();

        {
            let mut map = self.handles.lock().await;
            map.insert(
                project_id.to_string(),
                ActivePreviewHandle {
                    shutdown_tx,
                    port,
                    root_path: root_path.to_string(),
                    preview_dir: preview_dir_str.clone(),
                    gitignore_updated,
                },
            );
        }

        let reload_version = compute_dir_fingerprint(&preview_dir);
        Ok(PreviewServerStatus {
            running: true,
            port,
            url: format!("http://127.0.0.1:{port}/index.html"),
            root_path: root_path.to_string(),
            preview_dir: preview_dir_str,
            has_index_html,
            gitignore_updated,
            reload_version,
            error: None,
        })
    }

    pub async fn stop_preview(&self, project_id: &str) -> PreviewServerStatus {
        let existing = {
            let mut map = self.handles.lock().await;
            map.remove(project_id)
        };
        if let Some(handle) = existing {
            let _ = handle.shutdown_tx.send(());
            return PreviewServerStatus {
                running: false,
                port: 0,
                url: String::new(),
                root_path: handle.root_path,
                preview_dir: handle.preview_dir,
                has_index_html: false,
                gitignore_updated: handle.gitignore_updated,
                reload_version: 0,
                error: None,
            };
        }
        PreviewServerStatus {
            running: false,
            port: 0,
            url: String::new(),
            root_path: String::new(),
            preview_dir: String::new(),
            has_index_html: false,
            gitignore_updated: false,
            reload_version: 0,
            error: None,
        }
    }

    pub async fn status(&self, project_id: &str) -> PreviewServerStatus {
        let map = self.handles.lock().await;
        if let Some(handle) = map.get(project_id) {
            let preview_path = Path::new(&handle.preview_dir);
            let has_index = preview_path.join("index.html").is_file();
            let reload_version = compute_dir_fingerprint(preview_path);
            PreviewServerStatus {
                running: true,
                port: handle.port,
                url: format!("http://127.0.0.1:{}/index.html", handle.port),
                root_path: handle.root_path.clone(),
                preview_dir: handle.preview_dir.clone(),
                has_index_html: has_index,
                gitignore_updated: handle.gitignore_updated,
                reload_version,
                error: None,
            }
        } else {
            PreviewServerStatus {
                running: false,
                port: 0,
                url: String::new(),
                root_path: String::new(),
                preview_dir: String::new(),
                has_index_html: false,
                gitignore_updated: false,
                reload_version: 0,
                error: None,
            }
        }
    }
}
