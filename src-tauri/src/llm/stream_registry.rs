use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamSnapshot {
    pub request_id: String,
    pub status: String, // "streaming" | "done" | "stopped" | "error"
    pub content: String,
    pub reasoning: String,
    pub error: Option<String>,
    pub tokens_used: usize,
    pub tok_per_sec: f32,
}

struct StreamEntry {
    snapshot: StreamSnapshot,
    started_at_ms: u128,
    cancel_tx: watch::Sender<bool>,
}

#[derive(Default)]
pub struct StreamRegistry {
    entries: Mutex<HashMap<String, StreamEntry>>,
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

impl StreamRegistry {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }

    pub fn register(&self, request_id: &str) -> watch::Receiver<bool> {
        let (tx, rx) = watch::channel(false);
        let entry = StreamEntry {
            snapshot: StreamSnapshot {
                request_id: request_id.to_string(),
                status: "streaming".to_string(),
                content: String::new(),
                reasoning: String::new(),
                error: None,
                tokens_used: 0,
                tok_per_sec: 0.0,
            },
            started_at_ms: now_ms(),
            cancel_tx: tx,
        };
        if let Ok(mut guard) = self.entries.lock() {
            guard.insert(request_id.to_string(), entry);
        }
        rx
    }

    pub fn append_delta(&self, request_id: &str, content_delta: &str, reasoning_delta: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(request_id) {
                if !content_delta.is_empty() {
                    entry.snapshot.content.push_str(content_delta);
                }
                if !reasoning_delta.is_empty() {
                    entry.snapshot.reasoning.push_str(reasoning_delta);
                }
                let elapsed_secs = (now_ms().saturating_sub(entry.started_at_ms) as f32) / 1000.0;
                let char_count = entry.snapshot.content.chars().count()
                    + entry.snapshot.reasoning.chars().count();
                let approx_tokens = ((char_count as f32) / 3.5).round() as usize;
                entry.snapshot.tokens_used = approx_tokens;
                if elapsed_secs > 0.2 && approx_tokens > 0 {
                    entry.snapshot.tok_per_sec = ((approx_tokens as f32) / elapsed_secs * 10.0).round() / 10.0;
                }
            }
        }
    }

    pub fn finish_ok(&self, request_id: &str, usage_tokens: Option<usize>) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(request_id) {
                if entry.snapshot.status == "streaming" {
                    entry.snapshot.status = "done".to_string();
                }
                if let Some(toks) = usage_tokens {
                    if toks > 0 {
                        entry.snapshot.tokens_used = toks;
                    }
                }
                let elapsed_secs = (now_ms().saturating_sub(entry.started_at_ms) as f32) / 1000.0;
                if elapsed_secs > 0.1 && entry.snapshot.tokens_used > 0 {
                    entry.snapshot.tok_per_sec =
                        ((entry.snapshot.tokens_used as f32) / elapsed_secs * 10.0).round() / 10.0;
                }
            }
        }
    }

    pub fn finish_stopped(&self, request_id: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(request_id) {
                entry.snapshot.status = "stopped".to_string();
            }
        }
    }

    pub fn finish_error(&self, request_id: &str, err: String) {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(request_id) {
                entry.snapshot.status = "error".to_string();
                entry.snapshot.error = Some(err);
            }
        }
    }

    pub fn request_cancel(&self, request_id: &str) -> bool {
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(request_id) {
                let _ = entry.cancel_tx.send(true);
                if entry.snapshot.status == "streaming" {
                    entry.snapshot.status = "stopped".to_string();
                }
                return true;
            }
        }
        false
    }

    pub fn snapshot(&self, request_id: &str) -> Option<StreamSnapshot> {
        self.entries
            .lock()
            .ok()
            .and_then(|guard| guard.get(request_id).map(|e| e.snapshot.clone()))
    }

    pub fn remove(&self, request_id: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.remove(request_id);
        }
    }
}
