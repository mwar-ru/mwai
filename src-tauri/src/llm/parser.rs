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

/// Extracts `<think>...</think>` blocks and strips empty `<details>` wrappers.
pub fn parse_assistant_output(raw: &str) -> ParsedAssistantOutput {
    let mut thinking_parts = Vec::new();
    let mut visible = raw.to_string();

    while let (Some(start), Some(end)) = (visible.find("<think>"), visible.find("</think>")) {
        if end > start + 7 {
            thinking_parts.push(visible[start + 7..end].trim().to_string());
            visible.replace_range(start..end + 8, "");
        } else {
            break;
        }
    }

    // Remove empty <details><summary>...</summary></details> shells
    visible = visible.replace("<details></details>", "").trim().to_string();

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
