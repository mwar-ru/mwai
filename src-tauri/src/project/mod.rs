use std::path::{Path, PathBuf};

/// Sandboxes a relative path strictly inside a project root directory.
pub fn resolve_sandboxed_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Failed to resolve project root: {e}"))?;
    let candidate = canonical_root.join(relative);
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
