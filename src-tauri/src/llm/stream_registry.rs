use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

use crate::llm::client::StreamToolCallDelta;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct StreamUsageDetails {
    pub input_tokens: Option<usize>,
    pub output_tokens: Option<usize>,
    pub reasoning_tokens: Option<usize>,
    pub cached_input_tokens: Option<usize>,
    pub total_tokens: Option<usize>,
    pub prefill_ms: Option<u64>,
    pub prefill_tok_per_sec: Option<f32>,
    pub generation_ms: Option<u64>,
    pub tok_per_sec: Option<f32>,
    pub total_duration_ms: Option<u64>,
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamSnapshot {
    pub request_id: String,
    pub status: String, // "streaming" | "done" | "stopped" | "error"
    pub content: String,
    pub reasoning: String,
    pub error: Option<String>,
    pub tokens_used: usize,
    pub tok_per_sec: f32,
    pub usage: StreamUsageDetails,
}

struct StreamEntry {
    snapshot: StreamSnapshot,
    started_at_ms: u128,
    first_token_at_ms: Option<u128>,
    saw_native_gen_ms: bool,
    saw_native_tps: bool,
    saw_native_reasoning_tokens: bool,
    in_think_tag: bool,
    think_tag_buf: String,
    pending_tool_calls: BTreeMap<usize, (String, String)>,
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

fn round1(val: f32) -> f32 {
    (val * 10.0).round() / 10.0
}

fn merge_usage(dst: &mut StreamUsageDetails, src: &StreamUsageDetails) {
    if src.input_tokens.is_some() {
        dst.input_tokens = src.input_tokens;
    }
    if src.output_tokens.is_some() {
        dst.output_tokens = src.output_tokens;
    }
    if src.reasoning_tokens.is_some() {
        dst.reasoning_tokens = src.reasoning_tokens;
    }
    if src.cached_input_tokens.is_some() {
        dst.cached_input_tokens = src.cached_input_tokens;
    }
    if src.total_tokens.is_some() {
        dst.total_tokens = src.total_tokens;
    }
    if src.prefill_ms.is_some() {
        dst.prefill_ms = src.prefill_ms;
    }
    if src.prefill_tok_per_sec.is_some() {
        dst.prefill_tok_per_sec = src.prefill_tok_per_sec;
    }
    if src.generation_ms.is_some() {
        dst.generation_ms = src.generation_ms;
    }
    if src.tok_per_sec.is_some() {
        dst.tok_per_sec = src.tok_per_sec;
    }
    if src.total_duration_ms.is_some() {
        dst.total_duration_ms = src.total_duration_ms;
    }
    if src.finish_reason.is_some() {
        dst.finish_reason = src.finish_reason.clone();
    }
}

/// Finds an ASCII tag (e.g. "<think>" or "</think>") case-insensitively on valid UTF-8 boundaries.
fn find_ascii_tag_ci(haystack: &str, needle_ascii: &str) -> Option<usize> {
    let h = haystack.as_bytes();
    let n = needle_ascii.as_bytes();
    if n.is_empty() || h.len() < n.len() {
        return None;
    }
    for i in 0..=(h.len() - n.len()) {
        if h[i..i + n.len()].eq_ignore_ascii_case(n) {
            return Some(i);
        }
    }
    None
}

/// Returns how many trailing bytes of `s` match a strict prefix of `tag_ascii` (case-insensitive).
/// This guarantees normal text like Cyrillic words (`выполненным.`) is flushed immediately
/// instead of being held back in `think_tag_buf`.
fn trailing_partial_tag_len(s: &str, tag_ascii: &str) -> usize {
    let sb = s.as_bytes();
    let tb = tag_ascii.as_bytes();
    let max_k = (tb.len().saturating_sub(1)).min(sb.len());
    for k in (1..=max_k).rev() {
        if sb[sb.len() - k..].eq_ignore_ascii_case(&tb[..k]) {
            return k;
        }
    }
    0
}

/// Materializes OpenAI `delta.tool_calls` (emitted by llama.cpp `--jinja` / glimmer15) into
/// canonical `<tool_call>` blocks when they were not already present in `content`.
fn materialize_pending_tool_calls(entry: &mut StreamEntry) {
    if entry.pending_tool_calls.is_empty() {
        return;
    }
    let mut blocks: Vec<String> = Vec::new();
    for (_idx, (name, raw_args)) in entry.pending_tool_calls.iter() {
        let clean_name = name.trim();
        if clean_name.is_empty() {
            continue;
        }
        let args_val: serde_json::Value = serde_json::from_str(raw_args.trim())
            .unwrap_or_else(|_| serde_json::json!({}));
        let payload = serde_json::json!({
            "name": clean_name,
            "args": args_val,
        });
        blocks.push(format!("<tool_call>{payload}</tool_call>"));
    }
    entry.pending_tool_calls.clear();
    if blocks.is_empty() {
        return;
    }
    let lower_content = entry.snapshot.content.to_ascii_lowercase();
    if lower_content.contains("<tool_call") || lower_content.contains("<function=") {
        return;
    }
    if !entry.snapshot.content.trim().is_empty() && !entry.snapshot.content.ends_with('\n') {
        entry.snapshot.content.push_str("\n\n");
    }
    entry.snapshot.content.push_str(&blocks.join("\n"));
}

/// Splits streaming `<think>...</think>` blocks embedded in content chunks in real time.
fn process_inline_think_chunk(
    in_think: &mut bool,
    pending_buf: &mut String,
    chunk: &str,
    out_content: &mut String,
    out_reasoning: &mut String,
) {
    if chunk.is_empty() {
        return;
    }
    pending_buf.push_str(chunk);

    loop {
        if *in_think {
            if let Some(end_idx) = find_ascii_tag_ci(pending_buf, "</think>") {
                out_reasoning.push_str(&pending_buf[..end_idx]);
                pending_buf.drain(..end_idx + "</think>".len());
                *in_think = false;
                continue;
            }
            let keep = trailing_partial_tag_len(pending_buf, "</think>");
            let flush_len = pending_buf.len() - keep;
            if flush_len > 0 {
                out_reasoning.push_str(&pending_buf[..flush_len]);
                pending_buf.drain(..flush_len);
            }
            break;
        } else {
            if let Some(start_idx) = find_ascii_tag_ci(pending_buf, "<think>") {
                out_content.push_str(&pending_buf[..start_idx]);
                pending_buf.drain(..start_idx + "<think>".len());
                *in_think = true;
                continue;
            }
            let keep = trailing_partial_tag_len(pending_buf, "<think>");
            let flush_len = pending_buf.len() - keep;
            if flush_len > 0 {
                out_content.push_str(&pending_buf[..flush_len]);
                pending_buf.drain(..flush_len);
            }
            break;
        }
    }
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
                usage: StreamUsageDetails::default(),
            },
            started_at_ms: now_ms(),
            first_token_at_ms: None,
            saw_native_gen_ms: false,
            saw_native_tps: false,
            saw_native_reasoning_tokens: false,
            in_think_tag: false,
            think_tag_buf: String::new(),
            pending_tool_calls: BTreeMap::new(),
            cancel_tx: tx,
        };
        if let Ok(mut guard) = self.entries.lock() {
            guard.insert(request_id.to_string(), entry);
        }
        rx
    }

    pub fn append_delta(
        &self,
        request_id: &str,
        content_delta: &str,
        reasoning_delta: &str,
        tool_calls_delta: &[StreamToolCallDelta],
        usage_delta: Option<&StreamUsageDetails>,
        finish_reason: Option<&str>,
    ) -> Option<StreamSnapshot> {
        let mut guard = self.entries.lock().ok()?;
        let entry = guard.get_mut(request_id)?;
        let now = now_ms();

        if (!content_delta.is_empty() || !reasoning_delta.is_empty() || !tool_calls_delta.is_empty())
            && entry.first_token_at_ms.is_none()
        {
            entry.first_token_at_ms = Some(now);
            let ttft = now.saturating_sub(entry.started_at_ms) as u64;
            if entry.snapshot.usage.prefill_ms.is_none() {
                entry.snapshot.usage.prefill_ms = Some(ttft);
            }
        }

        if !reasoning_delta.is_empty() {
            entry.snapshot.reasoning.push_str(reasoning_delta);
        }

        if !content_delta.is_empty() {
            process_inline_think_chunk(
                &mut entry.in_think_tag,
                &mut entry.think_tag_buf,
                content_delta,
                &mut entry.snapshot.content,
                &mut entry.snapshot.reasoning,
            );
        }

        for tc in tool_calls_delta {
            let slot = entry
                .pending_tool_calls
                .entry(tc.index)
                .or_insert_with(|| (String::new(), String::new()));
            if !tc.name.is_empty() {
                if slot.0.is_empty() {
                    slot.0.push_str(&tc.name);
                } else if !slot.0.ends_with(&tc.name) {
                    slot.0.push_str(&tc.name);
                }
            }
            if !tc.arguments.is_empty() {
                slot.1.push_str(&tc.arguments);
            }
        }

        if let Some(u) = usage_delta {
            if u.generation_ms.is_some() {
                entry.saw_native_gen_ms = true;
            }
            if u.tok_per_sec.is_some() {
                entry.saw_native_tps = true;
            }
            if u.reasoning_tokens.is_some() {
                entry.saw_native_reasoning_tokens = true;
            }
            merge_usage(&mut entry.snapshot.usage, u);
        }
        if let Some(fr) = finish_reason {
            entry.snapshot.usage.finish_reason = Some(fr.to_string());
        }

        let total_ms = now.saturating_sub(entry.started_at_ms) as u64;
        let gen_start = entry.first_token_at_ms.unwrap_or(entry.started_at_ms);
        let wall_gen_ms = now.saturating_sub(gen_start) as u64;
        entry.snapshot.usage.total_duration_ms = Some(total_ms);
        if !entry.saw_native_gen_ms && wall_gen_ms > 0 {
            entry.snapshot.usage.generation_ms = Some(wall_gen_ms);
        }

        let content_chars = entry.snapshot.content.chars().count();
        let reasoning_chars = entry.snapshot.reasoning.chars().count();
        let tool_chars: usize = entry
            .pending_tool_calls
            .values()
            .map(|(n, a)| n.chars().count() + a.chars().count())
            .sum();
        let approx_out = (((content_chars + reasoning_chars + tool_chars) as f32) / 3.5).round() as usize;
        let approx_reasoning = ((reasoning_chars as f32) / 3.5).round() as usize;

        let effective_out = entry.snapshot.usage.output_tokens.unwrap_or(approx_out);
        if !entry.saw_native_reasoning_tokens && approx_reasoning > 0 {
            entry.snapshot.usage.reasoning_tokens = Some(approx_reasoning);
        }

        let total_tok = entry
            .snapshot
            .usage
            .total_tokens
            .unwrap_or_else(|| entry.snapshot.usage.input_tokens.unwrap_or(0) + effective_out);
        entry.snapshot.tokens_used = total_tok.max(effective_out);

        let effective_gen_ms = if entry.saw_native_gen_ms {
            entry.snapshot.usage.generation_ms.unwrap_or(wall_gen_ms)
        } else {
            wall_gen_ms
        };
        let gen_secs = (effective_gen_ms as f32) / 1000.0;
        if entry.saw_native_tps {
            if let Some(native_tps) = entry.snapshot.usage.tok_per_sec {
                entry.snapshot.tok_per_sec = round1(native_tps);
            }
        } else if gen_secs >= 0.35 && effective_out > 0 {
            let tps = round1((effective_out as f32) / gen_secs);
            entry.snapshot.tok_per_sec = tps;
        }

        Some(entry.snapshot.clone())
    }

    pub fn finish_ok(
        &self,
        request_id: &str,
        final_usage: Option<StreamUsageDetails>,
    ) -> Option<StreamSnapshot> {
        let mut guard = self.entries.lock().ok()?;
        let entry = guard.get_mut(request_id)?;
        let now = now_ms();

        // Flush any remaining buffered characters from `<think>` tag parser
        if !entry.think_tag_buf.is_empty() {
            if entry.in_think_tag {
                entry.snapshot.reasoning.push_str(&entry.think_tag_buf);
            } else {
                entry.snapshot.content.push_str(&entry.think_tag_buf);
            }
            entry.think_tag_buf.clear();
        }
        materialize_pending_tool_calls(entry);

        if entry.snapshot.status == "streaming" {
            entry.snapshot.status = "done".to_string();
        }

        if let Some(u) = final_usage.as_ref() {
            if u.generation_ms.is_some() {
                entry.saw_native_gen_ms = true;
            }
            if u.tok_per_sec.is_some() {
                entry.saw_native_tps = true;
            }
            if u.reasoning_tokens.is_some() {
                entry.saw_native_reasoning_tokens = true;
            }
            merge_usage(&mut entry.snapshot.usage, u);
        }

        let total_ms = now.saturating_sub(entry.started_at_ms) as u64;
        let prefill_ms = entry
            .snapshot
            .usage
            .prefill_ms
            .unwrap_or_else(|| {
                entry
                    .first_token_at_ms
                    .map(|t| t.saturating_sub(entry.started_at_ms) as u64)
                    .unwrap_or(total_ms)
            });
        let wall_gen_ms = entry
            .first_token_at_ms
            .map(|t| now.saturating_sub(t) as u64)
            .unwrap_or_else(|| total_ms.saturating_sub(prefill_ms));
        let gen_ms = if entry.saw_native_gen_ms {
            entry.snapshot.usage.generation_ms.unwrap_or(wall_gen_ms)
        } else {
            wall_gen_ms.max(total_ms.saturating_sub(prefill_ms))
        };

        entry.snapshot.usage.prefill_ms = Some(prefill_ms);
        entry.snapshot.usage.generation_ms = Some(gen_ms);
        entry.snapshot.usage.total_duration_ms = Some(total_ms);

        let approx_out = (((entry.snapshot.content.chars().count()
            + entry.snapshot.reasoning.chars().count()) as f32)
            / 3.5)
            .round() as usize;
        if entry.snapshot.usage.output_tokens.is_none() && approx_out > 0 {
            entry.snapshot.usage.output_tokens = Some(approx_out);
        }
        let approx_reasoning =
            ((entry.snapshot.reasoning.chars().count() as f32) / 3.5).round() as usize;
        if !entry.saw_native_reasoning_tokens && approx_reasoning > 0 {
            entry.snapshot.usage.reasoning_tokens = Some(approx_reasoning);
        }

        let in_tok = entry.snapshot.usage.input_tokens.unwrap_or(0);
        let out_tok = entry.snapshot.usage.output_tokens.unwrap_or(approx_out);
        if entry.snapshot.usage.total_tokens.is_none() && (in_tok + out_tok) > 0 {
            entry.snapshot.usage.total_tokens = Some(in_tok + out_tok);
        }

        if entry.snapshot.usage.prefill_tok_per_sec.is_none() && in_tok > 0 && prefill_ms > 20 {
            entry.snapshot.usage.prefill_tok_per_sec =
                Some(round1((in_tok as f32) / (prefill_ms as f32 / 1000.0)));
        }

        if entry.saw_native_tps {
            if let Some(native_tps) = entry.snapshot.usage.tok_per_sec {
                entry.snapshot.tok_per_sec = round1(native_tps);
            }
        } else if out_tok > 0 && gen_ms >= 200 {
            let tps = round1((out_tok as f32) / (gen_ms as f32 / 1000.0));
            entry.snapshot.usage.tok_per_sec = Some(tps);
            entry.snapshot.tok_per_sec = tps;
        } else if out_tok > 0 && total_ms >= 200 {
            let tps = round1((out_tok as f32) / (total_ms as f32 / 1000.0));
            entry.snapshot.usage.tok_per_sec = Some(tps);
            entry.snapshot.tok_per_sec = tps;
        } else {
            entry.snapshot.usage.tok_per_sec = None;
            entry.snapshot.tok_per_sec = 0.0;
        }

        entry.snapshot.tokens_used = entry
            .snapshot
            .usage
            .total_tokens
            .unwrap_or(out_tok)
            .max(out_tok);

        Some(entry.snapshot.clone())
    }

    pub fn finish_stopped(&self, request_id: &str) -> Option<StreamSnapshot> {
        let mut guard = self.entries.lock().ok()?;
        let entry = guard.get_mut(request_id)?;
        let now = now_ms();
        if !entry.think_tag_buf.is_empty() {
            if entry.in_think_tag {
                entry.snapshot.reasoning.push_str(&entry.think_tag_buf);
            } else {
                entry.snapshot.content.push_str(&entry.think_tag_buf);
            }
            entry.think_tag_buf.clear();
        }
        materialize_pending_tool_calls(entry);
        let total_ms = now.saturating_sub(entry.started_at_ms) as u64;
        entry.snapshot.usage.total_duration_ms = Some(total_ms);
        if let Some(ft) = entry.first_token_at_ms {
            let wall_gen_ms = now.saturating_sub(ft) as u64;
            if !entry.saw_native_gen_ms {
                entry.snapshot.usage.generation_ms = Some(wall_gen_ms);
            }
        }
        entry.snapshot.status = "stopped".to_string();
        Some(entry.snapshot.clone())
    }

    pub fn finish_error(&self, request_id: &str, err: String) -> Option<StreamSnapshot> {
        let mut guard = self.entries.lock().ok()?;
        let entry = guard.get_mut(request_id)?;
        entry.snapshot.status = "error".to_string();
        entry.snapshot.error = Some(err);
        Some(entry.snapshot.clone())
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
