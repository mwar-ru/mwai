use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedToolCall {
    pub name: String,
    pub arguments: serde_json::Value,
    pub raw_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedAssistantOutput {
    pub thinking: Option<String>,
    pub visible_text: String,
    pub tool_calls: Vec<ParsedToolCall>,
}

fn find_real_think_close(raw: &str, content_start: usize) -> Option<(usize, usize)> {
    let bytes = raw.as_bytes();
    let mut i = content_start;
    let mut in_fence = false;
    let mut in_inline_code = false;
    let mut inline_code_start = 0usize;
    let close_tag = b"</think>";

    while i < bytes.len() {
        if !in_inline_code && bytes[i..].starts_with(b"```") {
            in_fence = !in_fence;
            i += 3;
            continue;
        }
        if in_fence {
            i += 1;
            continue;
        }
        if bytes[i] == b'`' {
            if !in_inline_code {
                if let Some(rel_next) = bytes[i + 1..].iter().position(|&b| b == b'`') {
                    if rel_next <= 260 {
                        in_inline_code = true;
                        inline_code_start = i;
                    }
                }
            } else {
                in_inline_code = false;
            }
            i += 1;
            continue;
        }
        if in_inline_code {
            if i.saturating_sub(inline_code_start) > 260 {
                in_inline_code = false;
            } else {
                i += 1;
                continue;
            }
        }
        if i + close_tag.len() <= bytes.len()
            && bytes[i..i + close_tag.len()].eq_ignore_ascii_case(close_tag)
        {
            return Some((i, i + close_tag.len()));
        }
        i += 1;
    }
    None
}

/// Extracts `<think>...</think>` blocks safely (ignoring quoted `</think>` in code/backticks)
/// and strips empty `<details>` wrappers.
pub fn parse_assistant_output(raw: &str) -> ParsedAssistantOutput {
    let mut thinking_parts = Vec::new();
    let mut remaining = String::with_capacity(raw.len());
    let mut cursor = 0usize;
    let lower = raw.to_ascii_lowercase();

    while cursor < raw.len() {
        let Some(rel_open) = lower[cursor..].find("<think>") else {
            remaining.push_str(&raw[cursor..]);
            break;
        };
        let open_start = cursor + rel_open;
        let content_start = open_start + 7;
        remaining.push_str(&raw[cursor..open_start]);

        if let Some((close_start, close_end)) = find_real_think_close(raw, content_start) {
            let inner = raw[content_start..close_start].trim();
            if !inner.is_empty() {
                thinking_parts.push(inner.to_string());
            }
            cursor = close_end;
        } else {
            let inner = raw[content_start..].trim();
            if !inner.is_empty() {
                thinking_parts.push(inner.to_string());
            }
            cursor = raw.len();
        }
    }

    // Remove empty <details><summary>...</summary></details> shells
    let visible = remaining.replace("<details></details>", "").trim().to_string();

    let thinking = if thinking_parts.is_empty() {
        None
    } else {
        Some(thinking_parts.join("\n\n"))
    };

    ParsedAssistantOutput {
        thinking,
        visible_text: visible,
        tool_calls: Vec::new(),
    }
}
