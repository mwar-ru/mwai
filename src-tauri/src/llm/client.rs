use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::sync::watch;

use crate::llm::stream_registry::StreamUsageDetails;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaSwapProps {
    pub context_length: Option<usize>,
    pub reasoning_efforts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredModelMeta {
    pub id: String,
    pub supports_thinking: Option<bool>,
    pub supported_levels: Vec<String>,
    pub context_length: Option<usize>,
    #[serde(default)]
    pub supports_vision: Option<bool>,
    #[serde(default)]
    pub supports_audio: Option<bool>,
    #[serde(default)]
    pub supports_video: Option<bool>,
    #[serde(default)]
    pub supports_pdf: Option<bool>,
    #[serde(default)]
    pub supports_text: Option<bool>,
    #[serde(default)]
    pub ttl_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunningLocalModelEntry {
    pub model: String,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LocalRunningModelsProbe {
    pub supported: bool,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub models: Vec<RunningLocalModelEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderDiscovery {
    pub models: Vec<String>,
    pub context_length: Option<usize>,
    pub reasoning_efforts: Vec<String>,
    #[serde(default)]
    pub model_meta: Vec<DiscoveredModelMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmAttachmentInput {
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub data_base64: Option<String>,
    #[serde(default)]
    pub text_content: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmMessageInput {
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub attachments: Vec<LlmAttachmentInput>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GenerationParamsInput {
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub top_p: Option<f32>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct StreamToolCallDelta {
    pub index: usize,
    pub name: String,
    pub arguments: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct StreamDelta {
    pub content: String,
    pub reasoning: String,
    pub tool_calls: Vec<StreamToolCallDelta>,
    pub finish_reason: Option<String>,
    pub usage_tokens: Option<usize>,
    pub usage: Option<StreamUsageDetails>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderProtocol {
    GeminiOpenAi,
    GeminiNative,
    Anthropic,
    Ollama,
    F5aiV2,
    OpenAiCompat,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderAuthHeader {
    Auto,
    Bearer,
    XAuthToken,
    XApiKey,
    XGoogApiKey,
    None,
}

pub fn normalize_base_url(base_url: &str) -> String {
    let mut url = base_url.trim().trim_end_matches('/').to_string();
    if let Some(q_idx) = url.to_ascii_lowercase().find("/models?") {
        url.truncate(q_idx);
        url = url.trim_end_matches('/').to_string();
    }
    for suffix in [
        "/chat/completions",
        "/responses",
        "/conversations",
        "/messages",
        "/models",
        "/api/tags",
    ] {
        if url.len() >= suffix.len() && url[url.len() - suffix.len()..].eq_ignore_ascii_case(suffix) {
            url.truncate(url.len() - suffix.len());
            url = url.trim_end_matches('/').to_string();
        }
    }
    if url.to_ascii_lowercase().ends_with("/v1/v1") {
        let new_len = url.len() - 3;
        url.truncate(new_len);
    }
    let lower = url.to_ascii_lowercase();
    if lower == "https://generativelanguage.googleapis.com"
        || lower == "http://generativelanguage.googleapis.com"
    {
        url.push_str("/v1beta/openai");
    } else if lower == "https://api.f5ai.ru" || lower == "http://api.f5ai.ru" {
        url.push_str("/v2");
    }
    url
}

pub fn detect_protocol(base_url: &str) -> ProviderProtocol {
    let lower = normalize_base_url(base_url).to_ascii_lowercase();
    if lower.contains("api.f5ai.ru") {
        ProviderProtocol::F5aiV2
    } else if lower.contains("generativelanguage.googleapis.com") {
        if lower.contains("/openai") {
            ProviderProtocol::GeminiOpenAi
        } else {
            ProviderProtocol::GeminiNative
        }
    } else if lower.contains("api.anthropic.com") {
        ProviderProtocol::Anthropic
    } else if lower.contains(":11434") || lower.contains("/api/tags") {
        ProviderProtocol::Ollama
    } else {
        ProviderProtocol::OpenAiCompat
    }
}

pub fn resolve_protocol(base_url: &str, protocol_override: Option<&str>) -> ProviderProtocol {
    match protocol_override
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("f5ai_v2") => ProviderProtocol::F5aiV2,
        Some("gemini_openai") => ProviderProtocol::GeminiOpenAi,
        Some("gemini_native") => ProviderProtocol::GeminiNative,
        Some("anthropic") => ProviderProtocol::Anthropic,
        Some("ollama") => ProviderProtocol::Ollama,
        Some("openai_compat") => ProviderProtocol::OpenAiCompat,
        _ => detect_protocol(base_url),
    }
}

pub fn resolve_auth_header(
    protocol: ProviderProtocol,
    auth_override: Option<&str>,
) -> ProviderAuthHeader {
    match auth_override
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("bearer") => ProviderAuthHeader::Bearer,
        Some("x-auth-token") => ProviderAuthHeader::XAuthToken,
        Some("x-api-key") => ProviderAuthHeader::XApiKey,
        Some("x-goog-api-key") => ProviderAuthHeader::XGoogApiKey,
        Some("none") => ProviderAuthHeader::None,
        _ => match protocol {
            ProviderProtocol::F5aiV2 => ProviderAuthHeader::XAuthToken,
            ProviderProtocol::GeminiNative => ProviderAuthHeader::XGoogApiKey,
            ProviderProtocol::Anthropic => ProviderAuthHeader::XApiKey,
            _ => ProviderAuthHeader::Bearer,
        },
    }
}

fn apply_auth_headers(
    mut req: reqwest::RequestBuilder,
    protocol: ProviderProtocol,
    auth_header: ProviderAuthHeader,
    api_key: Option<&str>,
) -> reqwest::RequestBuilder {
    if protocol == ProviderProtocol::Anthropic {
        req = req.header("anthropic-version", "2023-06-01");
    }
    if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
        match auth_header {
            ProviderAuthHeader::None => {}
            ProviderAuthHeader::XAuthToken => {
                req = req.header("X-Auth-Token", key);
            }
            ProviderAuthHeader::XApiKey => {
                req = req.header("x-api-key", key);
            }
            ProviderAuthHeader::XGoogApiKey => {
                req = req.header("x-goog-api-key", key);
            }
            ProviderAuthHeader::Bearer | ProviderAuthHeader::Auto => {
                req = req.bearer_auth(key);
            }
        }
    }
    req
}

pub fn strip_model_prefix(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() > 7 && trimmed[..7].eq_ignore_ascii_case("models/") {
        trimmed[7..].to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn should_retry_without_optional_fields(status: reqwest::StatusCode, body: &str) -> bool {
    if status != reqwest::StatusCode::BAD_REQUEST && status != reqwest::StatusCode::UNPROCESSABLE_ENTITY {
        return false;
    }
    let lower = body.to_ascii_lowercase();
    lower.contains("reasoning_effort")
        || lower.contains("chat_template_kwargs")
        || lower.contains("stream_options")
        || lower.contains("include_usage")
        || lower.contains("temperature")
        || lower.contains("top_p")
        || lower.contains("max_tokens")
        || lower.contains("max_output_tokens")
        || lower.contains("unknown name")
        || lower.contains("unknown field")
        || lower.contains("unrecognized")
        || lower.contains("extra inputs are not permitted")
}

pub fn parse_models_json(body: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    let collect_items = |arr: &Vec<serde_json::Value>, allow_name_fallback: bool, out: &mut Vec<String>| {
        for item in arr {
            if item.get("available").and_then(|v| v.as_bool()) == Some(false) {
                continue;
            }
            let raw = item
                .get("code")
                .or_else(|| item.get("id"))
                .or_else(|| if allow_name_fallback { item.get("name") } else { None })
                .and_then(|v| v.as_str());
            if let Some(id) = raw {
                let clean = strip_model_prefix(id);
                if !clean.is_empty() && !out.iter().any(|x| x == &clean) {
                    out.push(clean);
                }
            }
        }
    };

    if let Some(arr) = body.as_array() {
        collect_items(arr, true, &mut out);
        return out;
    }
    if let Some(arr) = body.get("data").and_then(|v| v.as_array()) {
        collect_items(arr, false, &mut out);
    }
    if out.is_empty() {
        if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
            collect_items(arr, true, &mut out);
        }
    }
    out
}

pub fn parse_models_meta_json(body: &serde_json::Value) -> Vec<DiscoveredModelMeta> {
    let (items, allow_name_fallback) = if let Some(arr) = body.as_array() {
        (arr, true)
    } else if let Some(arr) = body.get("data").and_then(|v| v.as_array()) {
        (arr, false)
    } else if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
        (arr, true)
    } else {
        return Vec::new();
    };

    let pick_ctx = |item: &serde_json::Value| -> Option<usize> {
        let candidates = [
            item.get("context_length").and_then(|v| v.as_u64()),
            item.get("context_window").and_then(|v| v.as_u64()),
            item.get("max_context_length").and_then(|v| v.as_u64()),
            item.pointer("/meta/context_length").and_then(|v| v.as_u64()),
            item.pointer("/meta/max_context_length").and_then(|v| v.as_u64()),
            item.pointer("/meta/llamaswap/context_length").and_then(|v| v.as_u64()),
            item.pointer("/metadata/context_length").and_then(|v| v.as_u64()),
            item.pointer("/metadata/max_context_length").and_then(|v| v.as_u64()),
        ];
        candidates
            .into_iter()
            .flatten()
            .find(|v| *v >= 1024)
            .map(|v| v as usize)
    };

    let mut out = Vec::new();
    for item in items {
        if item.get("available").and_then(|v| v.as_bool()) == Some(false) {
            continue;
        }
        let raw_id = item
            .get("code")
            .or_else(|| item.get("id"))
            .or_else(|| if allow_name_fallback { item.get("name") } else { None })
            .and_then(|v| v.as_str());
        let Some(raw_id) = raw_id else {
            continue;
        };
        let id = strip_model_prefix(raw_id);
        if id.is_empty() {
            continue;
        }

        let context_length = pick_ctx(item);

        let mut supports_thinking: Option<bool> = None;
        let mut supported_levels: Vec<String> = Vec::new();

        if let Some(rm) = item
            .pointer("/meta/llamaswap/reasoning_mode")
            .or_else(|| item.pointer("/metadata/reasoning_mode"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
        {
            match rm.as_str() {
                "always" => {
                    supports_thinking = Some(true);
                    supported_levels = vec![
                        "low".to_string(),
                        "medium".to_string(),
                        "high".to_string(),
                    ];
                }
                "hybrid" | "toggle" | "auto" => {
                    supports_thinking = Some(true);
                    supported_levels = vec![
                        "none".to_string(),
                        "low".to_string(),
                        "medium".to_string(),
                        "high".to_string(),
                    ];
                }
                "none" | "off" | "disabled" => {
                    supports_thinking = Some(false);
                    supported_levels = vec!["none".to_string()];
                }
                _ => {}
            }
        }

        if let Some(arr_eff) = item
            .pointer("/meta/llamaswap/reasoning_efforts")
            .or_else(|| item.pointer("/metadata/reasoning_efforts"))
            .or_else(|| item.get("reasoning_efforts"))
            .and_then(|v| v.as_array())
        {
            let lvls: Vec<String> = arr_eff
                .iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_ascii_lowercase()))
                .filter(|s| !s.is_empty())
                .collect();
            if !lvls.is_empty() {
                supports_thinking = Some(lvls.iter().any(|l| l != "none"));
                supported_levels = lvls;
            }
        } else if let Some(params) = item.get("supported_parameters").and_then(|v| v.as_array()) {
            let has_think = params.iter().filter_map(|v| v.as_str()).any(|p| {
                let lp = p.to_ascii_lowercase();
                lp.contains("reasoning") || lp.contains("thinking")
            });
            if has_think && supports_thinking.is_none() {
                supports_thinking = Some(true);
                supported_levels = vec![
                    "none".to_string(),
                    "low".to_string(),
                    "medium".to_string(),
                    "high".to_string(),
                ];
            }
        }

        let mut supports_vision: Option<bool> = None;
        let mut supports_audio: Option<bool> = None;
        let mut supports_video: Option<bool> = None;
        let mut supports_pdf: Option<bool> = None;
        let mut supports_text: Option<bool> = None;

        let mut collected_modalities: Vec<String> = Vec::new();
        for ptr in [
            "/architecture/input_modalities",
            "/metadata/architecture/input_modalities",
            "/meta/architecture/input_modalities",
            "/meta/llamaswap/architecture/input_modalities",
            "/input_modalities",
            "/modalities",
            "/meta/llamaswap/input_modalities",
            "/meta/llamaswap/modalities",
            "/meta/input_modalities",
            "/meta/modalities",
            "/metadata/input_modalities",
            "/metadata/modalities",
        ] {
            if let Some(arr) = item.pointer(ptr).and_then(|v| v.as_array()) {
                for entry in arr {
                    if let Some(s) = entry.as_str() {
                        let ls = s.trim().to_ascii_lowercase();
                        if !ls.is_empty() {
                            collected_modalities.push(ls);
                        }
                    }
                }
            }
        }
        if !collected_modalities.is_empty() {
            supports_vision = Some(
                collected_modalities
                    .iter()
                    .any(|m| m == "image" || m == "images" || m == "vision"),
            );
            supports_audio = Some(
                collected_modalities
                    .iter()
                    .any(|m| m == "audio" || m == "speech" || m == "sound" || m == "voice"),
            );
            supports_video = Some(
                collected_modalities
                    .iter()
                    .any(|m| m == "video" || m == "videos"),
            );
            supports_pdf = Some(
                collected_modalities
                    .iter()
                    .any(|m| m == "pdf" || m == "file" || m == "document"),
            );
            supports_text = Some(
                collected_modalities
                    .iter()
                    .any(|m| m == "text" || m == "multimodal"),
            );
        }
        if let Some(caps) = item.get("capabilities").and_then(|v| v.as_array()) {
            for entry in caps {
                if let Some(s) = entry.as_str() {
                    match s.trim().to_ascii_lowercase().as_str() {
                        "vision" | "image" => supports_vision = Some(true),
                        "audio" | "speech" | "voice" => supports_audio = Some(true),
                        "video" => supports_video = Some(true),
                        "pdf" | "document" => supports_pdf = Some(true),
                        _ => {}
                    }
                }
            }
        }
        if let Some(b) = item.get("supports_vision").and_then(|v| v.as_bool()) {
            supports_vision = Some(b);
        }
        if let Some(b) = item.get("vision").and_then(|v| v.as_bool()) {
            supports_vision = Some(b);
        }
        if let Some(b) = item.get("supports_audio").and_then(|v| v.as_bool()) {
            supports_audio = Some(b);
        }
        if let Some(b) = item.get("supports_video").and_then(|v| v.as_bool()) {
            supports_video = Some(b);
        }
        if let Some(b) = item.get("supports_pdf").and_then(|v| v.as_bool()) {
            supports_pdf = Some(b);
        }
        if let Some(b) = item.pointer("/meta/vision").and_then(|v| v.as_bool()) {
            supports_vision = Some(b);
        }
        if let Some(b) = item.pointer("/meta/audio").and_then(|v| v.as_bool()) {
            supports_audio = Some(b);
        }
        if let Some(b) = item.pointer("/metadata/vision").and_then(|v| v.as_bool()) {
            supports_vision = Some(b);
        }
        if let Some(b) = item.pointer("/metadata/audio").and_then(|v| v.as_bool()) {
            supports_audio = Some(b);
        }

        let ttl_sec = [
            item.get("ttl").and_then(|v| v.as_u64()),
            item.get("ttl_sec").and_then(|v| v.as_u64()),
            item.get("ttl_seconds").and_then(|v| v.as_u64()),
            item.pointer("/meta/llamaswap/ttl").and_then(|v| v.as_u64()),
            item.pointer("/meta/llamaswap/ttl_sec").and_then(|v| v.as_u64()),
            item.pointer("/meta/ttl").and_then(|v| v.as_u64()),
            item.pointer("/meta/ttl_sec").and_then(|v| v.as_u64()),
            item.pointer("/metadata/ttl").and_then(|v| v.as_u64()),
            item.pointer("/metadata/ttl_sec").and_then(|v| v.as_u64()),
        ]
        .into_iter()
        .flatten()
        .find(|v| *v > 0);

        out.push(DiscoveredModelMeta {
            id,
            supports_thinking,
            supported_levels,
            context_length,
            supports_vision,
            supports_audio,
            supports_video,
            supports_pdf,
            supports_text,
            ttl_sec,
        });
    }
    out
}

pub fn parse_sse_chunk(data_payload: &str) -> Option<StreamDelta> {
    let trimmed = data_payload.trim();
    if trimmed.is_empty() || trimmed == "[DONE]" {
        return None;
    }
    let json: serde_json::Value = serde_json::from_str(trimmed).ok()?;
    let mut delta = StreamDelta::default();
    let mut usage = StreamUsageDetails::default();
    let mut has_usage = false;

    // 1. OpenAI / OpenRouter / DeepSeek / Groq / llama-swap usage object
    if let Some(u) = json.get("usage").and_then(|v| v.as_object()) {
        if let Some(v) = u.get("prompt_tokens").or_else(|| u.get("input_tokens")).and_then(|v| v.as_u64()) {
            usage.input_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = u.get("completion_tokens").or_else(|| u.get("output_tokens")).and_then(|v| v.as_u64()) {
            usage.output_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = u.get("total_tokens").and_then(|v| v.as_u64()) {
            usage.total_tokens = Some(v as usize);
            delta.usage_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = json
            .pointer("/usage/completion_tokens_details/reasoning_tokens")
            .or_else(|| json.pointer("/usage/output_tokens_details/reasoning_tokens"))
            .or_else(|| u.get("reasoning_tokens"))
            .and_then(|v| v.as_u64())
        {
            usage.reasoning_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = json
            .pointer("/usage/prompt_tokens_details/cached_tokens")
            .or_else(|| u.get("prompt_cache_hit_tokens"))
            .or_else(|| u.get("cache_read_input_tokens"))
            .and_then(|v| v.as_u64())
        {
            usage.cached_input_tokens = Some(v as usize);
            has_usage = true;
        }
    }

    // 2. llama.cpp / llama-swap timings block (prefill + generation exact timings)
    if let Some(t) = json.get("timings").and_then(|v| v.as_object()) {
        if let Some(v) = t.get("prompt_n").and_then(|v| v.as_u64()) {
            if usage.input_tokens.is_none() {
                usage.input_tokens = Some(v as usize);
            }
            has_usage = true;
        }
        if let Some(v) = t.get("predicted_n").and_then(|v| v.as_u64()) {
            if usage.output_tokens.is_none() {
                usage.output_tokens = Some(v as usize);
            }
            has_usage = true;
        }
        if let Some(v) = t.get("prompt_ms").and_then(|v| v.as_f64()) {
            usage.prefill_ms = Some(v.round() as u64);
            has_usage = true;
        }
        if let Some(v) = t.get("prompt_per_second").and_then(|v| v.as_f64()) {
            usage.prefill_tok_per_sec = Some(v as f32);
            has_usage = true;
        }
        if let Some(v) = t.get("predicted_ms").and_then(|v| v.as_f64()) {
            usage.generation_ms = Some(v.round() as u64);
            has_usage = true;
        }
        if let Some(v) = t.get("predicted_per_second").and_then(|v| v.as_f64()) {
            usage.tok_per_sec = Some(v as f32);
            has_usage = true;
        }
        if let Some(v) = t.get("cache_n").and_then(|v| v.as_u64()) {
            if usage.cached_input_tokens.is_none() && v > 0 {
                usage.cached_input_tokens = Some(v as usize);
            }
            has_usage = true;
        }
    }

    // 3. Gemini Native usageMetadata
    if let Some(um) = json.get("usageMetadata").and_then(|v| v.as_object()) {
        if let Some(v) = um.get("promptTokenCount").and_then(|v| v.as_u64()) {
            usage.input_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = um.get("candidatesTokenCount").and_then(|v| v.as_u64()) {
            usage.output_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = um.get("thoughtsTokenCount").and_then(|v| v.as_u64()) {
            usage.reasoning_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = um.get("cachedContentTokenCount").and_then(|v| v.as_u64()) {
            usage.cached_input_tokens = Some(v as usize);
            has_usage = true;
        }
        if let Some(v) = um.get("totalTokenCount").and_then(|v| v.as_u64()) {
            usage.total_tokens = Some(v as usize);
            delta.usage_tokens = Some(v as usize);
            has_usage = true;
        }
    }

    // 4. OpenAI-compatible choices delta/message
    if let Some(choice) = json
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
    {
        if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
            delta.finish_reason = Some(fr.to_string());
            usage.finish_reason = Some(fr.to_string());
            has_usage = true;
        }
        let push_tool_calls_from = |obj: &serde_json::Value, out: &mut Vec<StreamToolCallDelta>| {
            if let Some(tcs) = obj.get("tool_calls").and_then(|v| v.as_array()) {
                for (fallback_idx, tc) in tcs.iter().enumerate() {
                    let index = tc
                        .get("index")
                        .and_then(|v| v.as_u64())
                        .map(|v| v as usize)
                        .unwrap_or(fallback_idx);
                    let fn_obj = tc.get("function");
                    let name = fn_obj
                        .and_then(|f| f.get("name"))
                        .or_else(|| tc.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let arguments = match fn_obj.and_then(|f| f.get("arguments")).or_else(|| tc.get("arguments")) {
                        Some(serde_json::Value::String(s)) => s.clone(),
                        Some(v) if !v.is_null() => v.to_string(),
                        _ => String::new(),
                    };
                    if !name.is_empty() || !arguments.is_empty() {
                        out.push(StreamToolCallDelta {
                            index,
                            name,
                            arguments,
                        });
                    }
                }
            }
        };
        if let Some(d) = choice.get("delta") {
            if let Some(c) = d.get("content").and_then(|v| v.as_str()) {
                delta.content.push_str(c);
            }
            if let Some(r) = d
                .get("reasoning_content")
                .or_else(|| d.get("reasoning"))
                .and_then(|v| v.as_str())
            {
                delta.reasoning.push_str(r);
            }
            push_tool_calls_from(d, &mut delta.tool_calls);
        } else if let Some(msg) = choice.get("message") {
            if let Some(c) = msg.get("content").and_then(|v| v.as_str()) {
                delta.content.push_str(c);
            }
            if let Some(r) = msg
                .get("reasoning_content")
                .or_else(|| msg.get("reasoning"))
                .and_then(|v| v.as_str())
            {
                delta.reasoning.push_str(r);
            }
            push_tool_calls_from(msg, &mut delta.tool_calls);
        }
    }

    // 5. Native Gemini streamGenerateContent SSE shape
    if let Some(cand) = json
        .get("candidates")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
    {
        if let Some(fr) = cand.get("finishReason").and_then(|v| v.as_str()) {
            delta.finish_reason = Some(fr.to_string());
            usage.finish_reason = Some(fr.to_string());
            has_usage = true;
        }
        if let Some(parts) = cand.pointer("/content/parts").and_then(|v| v.as_array()) {
            for part in parts {
                if let Some(txt) = part.get("text").and_then(|v| v.as_str()) {
                    let is_thought = part.get("thought").and_then(|v| v.as_bool()).unwrap_or(false);
                    if is_thought {
                        delta.reasoning.push_str(txt);
                    } else {
                        delta.content.push_str(txt);
                    }
                }
            }
        }
    }

    // 6. Anthropic /v1/messages SSE shape
    if let Some(ev_type) = json.get("type").and_then(|v| v.as_str()) {
        if ev_type == "message_start" {
            if let Some(in_tok) = json.pointer("/message/usage/input_tokens").and_then(|v| v.as_u64()) {
                usage.input_tokens = Some(in_tok as usize);
                has_usage = true;
            }
            if let Some(cached) = json
                .pointer("/message/usage/cache_read_input_tokens")
                .and_then(|v| v.as_u64())
            {
                usage.cached_input_tokens = Some(cached as usize);
                has_usage = true;
            }
        } else if ev_type == "content_block_delta" {
            if let Some(d) = json.get("delta") {
                match d.get("type").and_then(|v| v.as_str()) {
                    Some("text_delta") => {
                        if let Some(t) = d.get("text").and_then(|v| v.as_str()) {
                            delta.content.push_str(t);
                        }
                    }
                    Some("thinking_delta") => {
                        if let Some(t) = d.get("thinking").and_then(|v| v.as_str()) {
                            delta.reasoning.push_str(t);
                        }
                    }
                    _ => {}
                }
            }
        } else if ev_type == "message_delta" {
            if let Some(stop) = json.pointer("/delta/stop_reason").and_then(|v| v.as_str()) {
                delta.finish_reason = Some(stop.to_string());
                usage.finish_reason = Some(stop.to_string());
                has_usage = true;
            }
            if let Some(out_tok) = json.pointer("/usage/output_tokens").and_then(|v| v.as_u64()) {
                usage.output_tokens = Some(out_tok as usize);
                delta.usage_tokens = Some(out_tok as usize);
                has_usage = true;
            }
        } else if ev_type == "response.output_text.delta" {
            if let Some(t) = json.get("delta").and_then(|v| v.as_str()) {
                delta.content.push_str(t);
            }
        } else if ev_type == "response.reasoning_summary_text.delta"
            || ev_type == "response.reasoning_text.delta"
            || ev_type == "response.reasoning.delta"
        {
            if let Some(t) = json.get("delta").and_then(|v| v.as_str()) {
                delta.reasoning.push_str(t);
            }
        } else if ev_type == "response.completed"
            || ev_type == "response.incomplete"
            || ev_type == "response.failed"
            || ev_type == "response.cancelled"
        {
            if let Some(resp_obj) = json.get("response") {
                if let Some(ru) = resp_obj.get("usage").and_then(|v| v.as_object()) {
                    if let Some(v) = ru.get("input_tokens").and_then(|v| v.as_u64()) {
                        usage.input_tokens = Some(v as usize);
                        has_usage = true;
                    }
                    if let Some(v) = ru.get("output_tokens").and_then(|v| v.as_u64()) {
                        usage.output_tokens = Some(v as usize);
                        has_usage = true;
                    }
                    if let Some(v) = ru.get("total_tokens").and_then(|v| v.as_u64()) {
                        usage.total_tokens = Some(v as usize);
                        delta.usage_tokens = Some(v as usize);
                        has_usage = true;
                    }
                    if let Some(v) = resp_obj
                        .pointer("/usage/output_tokens_details/reasoning_tokens")
                        .or_else(|| ru.get("reasoning_tokens"))
                        .and_then(|v| v.as_u64())
                    {
                        usage.reasoning_tokens = Some(v as usize);
                        has_usage = true;
                    }
                    if let Some(v) = resp_obj
                        .pointer("/usage/input_tokens_details/cached_tokens")
                        .and_then(|v| v.as_u64())
                    {
                        usage.cached_input_tokens = Some(v as usize);
                        has_usage = true;
                    }
                }
                if ev_type == "response.failed"
                    || resp_obj.get("status").and_then(|v| v.as_str()) == Some("failed")
                {
                    if let Some(err_val) = resp_obj.get("error").filter(|v| !v.is_null()) {
                        let msg = err_val
                            .get("message")
                            .and_then(|v| v.as_str())
                            .or_else(|| err_val.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(ToString::to_string)
                            .unwrap_or_else(|| err_val.to_string());
                        if !msg.is_empty() {
                            delta.error = Some(msg);
                        }
                    } else {
                        delta.error = Some("F5AI response failed".to_string());
                    }
                } else {
                    let mapped_reason = match resp_obj.get("status").and_then(|v| v.as_str()) {
                        Some("incomplete") => "length",
                        Some("cancelled") => "cancelled",
                        _ => "stop",
                    };
                    delta.finish_reason = Some(mapped_reason.to_string());
                    usage.finish_reason = Some(mapped_reason.to_string());
                    has_usage = true;
                }
            }
        } else if ev_type == "message_stop" {
            if usage.finish_reason.is_none() {
                usage.finish_reason = Some("end_turn".to_string());
                delta.finish_reason = Some("end_turn".to_string());
                has_usage = true;
            }
        }
    }

    // 6b. Non-streaming F5AI / OpenAI Responses JSON object fallback
    if json.get("type").is_none()
        && (json.get("object").and_then(|v| v.as_str()) == Some("response")
            || (json.get("output").and_then(|v| v.as_array()).is_some()
                && json.get("status").is_some()))
    {
        if let Some(output_arr) = json.get("output").and_then(|v| v.as_array()) {
            for item in output_arr {
                if let Some(content_arr) = item.get("content").and_then(|v| v.as_array()) {
                    for part in content_arr {
                        if part.get("type").and_then(|v| v.as_str()) == Some("output_text")
                            || part.get("type").and_then(|v| v.as_str()) == Some("text")
                        {
                            if let Some(txt) = part.get("text").and_then(|v| v.as_str()) {
                                delta.content.push_str(txt);
                            }
                        }
                    }
                }
            }
        }
        if let Some(st) = json.get("status").and_then(|v| v.as_str()) {
            let reason = match st {
                "incomplete" => "length",
                "cancelled" => "cancelled",
                "failed" => "error",
                _ => "stop",
            };
            delta.finish_reason = Some(reason.to_string());
            usage.finish_reason = Some(reason.to_string());
            has_usage = true;
        }
    }

    // 7. Ollama NDJSON chat chunk & F5AI legacy /v2/chat/completions root message shape
    if json.get("done").and_then(|v| v.as_bool()) == Some(true) {
        let reason = json
            .get("done_reason")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("stop");
        delta.finish_reason = Some(reason.to_string());
        usage.finish_reason = Some(reason.to_string());
        has_usage = true;
    } else if json.get("message").is_some() {
        if let Some(fr) = json
            .get("finish_reason")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
        {
            delta.finish_reason = Some(fr.to_string());
            usage.finish_reason = Some(fr.to_string());
            has_usage = true;
        }
    }
    if let Some(msg) = json.get("message").and_then(|v| v.as_object()) {
        if let Some(c) = msg.get("content").and_then(|v| v.as_str()) {
            delta.content.push_str(c);
        }
        if let Some(t) = msg.get("thinking").and_then(|v| v.as_str()) {
            delta.reasoning.push_str(t);
        }
    }
    if let Some(pe) = json.get("prompt_eval_count").and_then(|v| v.as_u64()) {
        usage.input_tokens = Some(pe as usize);
        has_usage = true;
    }
    if let Some(ec) = json.get("eval_count").and_then(|v| v.as_u64()) {
        usage.output_tokens = Some(ec as usize);
        has_usage = true;
    }
    if let Some(ped) = json.get("prompt_eval_duration").and_then(|v| v.as_u64()) {
        let ms = ped / 1_000_000;
        usage.prefill_ms = Some(ms);
        if let Some(pe) = usage.input_tokens {
            if ped > 0 {
                usage.prefill_tok_per_sec = Some((pe as f64 / (ped as f64 / 1_000_000_000.0)) as f32);
            }
        }
        has_usage = true;
    }
    if let Some(ed) = json.get("eval_duration").and_then(|v| v.as_u64()) {
        let ms = ed / 1_000_000;
        usage.generation_ms = Some(ms);
        if let Some(ec) = usage.output_tokens {
            if ed > 0 {
                usage.tok_per_sec = Some((ec as f64 / (ed as f64 / 1_000_000_000.0)) as f32);
            }
        }
        has_usage = true;
    }
    if let Some(td) = json.get("total_duration").and_then(|v| v.as_u64()) {
        usage.total_duration_ms = Some(td / 1_000_000);
        has_usage = true;
    }

    if let Some(err_val) = json.get("error") {
        let msg = err_val
            .get("message")
            .and_then(|v| v.as_str())
            .or_else(|| err_val.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| err_val.to_string());
        if !msg.is_empty() {
            delta.error = Some(msg);
        }
    }

    if has_usage {
        delta.usage = Some(usage);
    }

    if delta.content.is_empty()
        && delta.reasoning.is_empty()
        && delta.tool_calls.is_empty()
        && delta.finish_reason.is_none()
        && delta.usage_tokens.is_none()
        && delta.usage.is_none()
        && delta.error.is_none()
    {
        return None;
    }
    Some(delta)
}

fn infer_openai_audio_format(mime: Option<&str>, name: &str) -> &'static str {
    let m = mime.unwrap_or("").trim().to_ascii_lowercase();
    let lower_name = name.trim().to_ascii_lowercase();
    let ext = lower_name.rsplit('.').next().unwrap_or("");
    if m.contains("wav") || ext == "wav" {
        "wav"
    } else if m.contains("mpeg") || m.contains("mp3") || ext == "mp3" {
        "mp3"
    } else if m.contains("ogg") || m.contains("opus") || ext == "ogg" || ext == "opus" {
        "ogg"
    } else if m.contains("flac") || ext == "flac" {
        "flac"
    } else if m.contains("webm") || ext == "webm" {
        "webm"
    } else if m.contains("mp4") || m.contains("m4a") || ext == "m4a" || ext == "mp4" {
        "m4a"
    } else {
        "wav"
    }
}

fn is_binary_media_kind(kind: &str) -> bool {
    matches!(kind, "image" | "audio" | "video" | "pdf")
}

fn default_mime_for_kind(kind: &str) -> &'static str {
    match kind {
        "image" => "image/png",
        "audio" => "audio/wav",
        "video" => "video/mp4",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn compose_text_with_file_attachments(m: &LlmMessageInput) -> String {
    let mut text = m.content.clone();
    for att in &m.attachments {
        if !is_binary_media_kind(&att.kind) {
            if let Some(body) = att.text_content.as_deref().filter(|s| !s.trim().is_empty()) {
                if !text.is_empty() {
                    text.push_str("\n\n");
                }
                text.push_str(&format!("--- Вложенный файл: {} ---\n```\n{}\n```", att.name, body));
            }
        }
    }
    text
}

fn build_openai_messages_json(messages: &[LlmMessageInput]) -> Vec<serde_json::Value> {
    messages
        .iter()
        .map(|m| {
            let combined_text = compose_text_with_file_attachments(m);
            let media: Vec<&LlmAttachmentInput> = m
                .attachments
                .iter()
                .filter(|a| {
                    is_binary_media_kind(&a.kind)
                        && a.data_base64.as_deref().is_some_and(|s| !s.is_empty())
                })
                .collect();

            if media.is_empty() {
                serde_json::json!({
                    "role": m.role,
                    "content": combined_text
                })
            } else {
                let mut parts = Vec::new();
                if !combined_text.trim().is_empty() {
                    parts.push(serde_json::json!({ "type": "text", "text": combined_text }));
                }
                for att in media {
                    let mime = att
                        .mime_type
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| default_mime_for_kind(&att.kind));
                    let b64 = att.data_base64.as_deref().unwrap_or("");
                    match att.kind.as_str() {
                        "image" => {
                            parts.push(serde_json::json!({
                                "type": "image_url",
                                "image_url": { "url": format!("data:{mime};base64,{b64}") }
                            }));
                        }
                        "audio" => {
                            let fmt = infer_openai_audio_format(att.mime_type.as_deref(), &att.name);
                            parts.push(serde_json::json!({
                                "type": "input_audio",
                                "input_audio": {
                                    "data": b64,
                                    "format": fmt
                                }
                            }));
                        }
                        "video" => {
                            parts.push(serde_json::json!({
                                "type": "video_url",
                                "video_url": { "url": format!("data:{mime};base64,{b64}") }
                            }));
                        }
                        "pdf" => {
                            parts.push(serde_json::json!({
                                "type": "file",
                                "file": {
                                    "filename": att.name,
                                    "file_data": format!("data:{mime};base64,{b64}")
                                }
                            }));
                        }
                        _ => {}
                    }
                }
                serde_json::json!({
                    "role": m.role,
                    "content": parts
                })
            }
        })
        .collect()
}

fn build_gemini_native_payload(
    messages: &[LlmMessageInput],
    reasoning_effort: Option<&str>,
    generation_params: Option<&GenerationParamsInput>,
) -> serde_json::Value {
    let mut system_parts = Vec::new();
    let mut contents = Vec::new();

    for m in messages {
        if m.role == "system" {
            if !m.content.trim().is_empty() {
                system_parts.push(serde_json::json!({ "text": m.content }));
            }
        } else {
            let role = if m.role == "assistant" { "model" } else { "user" };
            let combined_text = compose_text_with_file_attachments(m);
            let mut parts = Vec::new();
            if !combined_text.trim().is_empty() {
                parts.push(serde_json::json!({ "text": combined_text }));
            }
            for att in &m.attachments {
                if is_binary_media_kind(&att.kind) {
                    if let Some(b64) = att.data_base64.as_deref().filter(|s| !s.is_empty()) {
                        let mime = att
                            .mime_type
                            .as_deref()
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or_else(|| default_mime_for_kind(&att.kind));
                        parts.push(serde_json::json!({
                            "inlineData": {
                                "mimeType": mime,
                                "data": b64
                            }
                        }));
                    }
                }
            }
            if parts.is_empty() {
                parts.push(serde_json::json!({ "text": "" }));
            }
            contents.push(serde_json::json!({
                "role": role,
                "parts": parts
            }));
        }
    }

    let mut payload = serde_json::json!({ "contents": contents });
    if !system_parts.is_empty() {
        payload["systemInstruction"] = serde_json::json!({ "parts": system_parts });
    }
    let mut gen_cfg = serde_json::Map::new();
    if let Some(gp) = generation_params {
        if let Some(t) = gp.temperature {
            if let Some(n) = serde_json::Number::from_f64((t as f64).clamp(0.0, 2.0)) {
                gen_cfg.insert("temperature".to_string(), serde_json::Value::Number(n));
            }
        }
        if let Some(tp) = gp.top_p {
            if let Some(n) = serde_json::Number::from_f64((tp as f64).clamp(0.05, 1.0)) {
                gen_cfg.insert("topP".to_string(), serde_json::Value::Number(n));
            }
        }
        if let Some(mt) = gp.max_tokens.filter(|v| *v > 0) {
            gen_cfg.insert("maxOutputTokens".to_string(), serde_json::json!(mt));
        }
    }
    if let Some(eff) = reasoning_effort.map(str::trim) {
        let budget = match eff {
            "minimal" | "low" => Some(1024),
            "medium" => Some(4096),
            "high" => Some(8192),
            "xhigh" => Some(16384),
            _ => None,
        };
        if let Some(b) = budget {
            gen_cfg.insert(
                "thinkingConfig".to_string(),
                serde_json::json!({ "thinkingBudget": b }),
            );
        }
    }
    if !gen_cfg.is_empty() {
        payload["generationConfig"] = serde_json::Value::Object(gen_cfg);
    }
    payload
}

fn build_anthropic_payload(
    model: &str,
    messages: &[LlmMessageInput],
    generation_params: Option<&GenerationParamsInput>,
) -> serde_json::Value {
    let mut system_texts = Vec::new();
    let mut chat_msgs = Vec::new();
    for m in messages {
        if m.role == "system" {
            if !m.content.trim().is_empty() {
                system_texts.push(m.content.clone());
            }
        } else {
            let role = if m.role == "assistant" { "assistant" } else { "user" };
            let mut combined_text = compose_text_with_file_attachments(m);
            let mut media_blocks = Vec::new();
            for att in &m.attachments {
                let Some(b64) = att.data_base64.as_deref().filter(|s| !s.is_empty()) else {
                    continue;
                };
                match att.kind.as_str() {
                    "image" => {
                        media_blocks.push(serde_json::json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": att.mime_type.as_deref().unwrap_or("image/png"),
                                "data": b64
                            }
                        }));
                    }
                    "pdf" => {
                        media_blocks.push(serde_json::json!({
                            "type": "document",
                            "source": {
                                "type": "base64",
                                "media_type": "application/pdf",
                                "data": b64
                            }
                        }));
                    }
                    "audio" | "video" => {
                        let label = if att.kind == "audio" { "Аудио" } else { "Видео" };
                        if !combined_text.is_empty() {
                            combined_text.push_str("\n\n");
                        }
                        combined_text.push_str(&format!(
                            "[Вложение {} «{}» не поддерживается напрямую Anthropic Messages API]",
                            label, att.name
                        ));
                    }
                    _ => {}
                }
            }
            if media_blocks.is_empty() {
                chat_msgs.push(serde_json::json!({ "role": role, "content": combined_text }));
            } else {
                if !combined_text.trim().is_empty() {
                    media_blocks.push(serde_json::json!({ "type": "text", "text": combined_text }));
                }
                chat_msgs.push(serde_json::json!({ "role": role, "content": media_blocks }));
            }
        }
    }
    let max_tok = generation_params
        .and_then(|g| g.max_tokens)
        .filter(|v| *v > 0)
        .unwrap_or(8192);
    let mut payload = serde_json::json!({
        "model": model,
        "max_tokens": max_tok,
        "stream": true,
        "messages": chat_msgs
    });
    if let Some(gp) = generation_params {
        if let Some(t) = gp.temperature {
            if let Some(n) = serde_json::Number::from_f64((t as f64).clamp(0.0, 1.0)) {
                payload["temperature"] = serde_json::Value::Number(n);
            }
        }
        if let Some(tp) = gp.top_p {
            if let Some(n) = serde_json::Number::from_f64((tp as f64).clamp(0.05, 1.0)) {
                payload["top_p"] = serde_json::Value::Number(n);
            }
        }
    }
    if !system_texts.is_empty() {
        payload["system"] = serde_json::Value::String(system_texts.join("\n\n"));
    }
    payload
}

fn build_f5ai_responses_payload(
    model: &str,
    messages: &[LlmMessageInput],
    reasoning_effort: Option<&str>,
    generation_params: Option<&GenerationParamsInput>,
) -> serde_json::Value {
    let mut instructions = Vec::new();
    let mut input_items = Vec::new();

    for m in messages {
        if m.role == "system" {
            if !m.content.trim().is_empty() {
                instructions.push(m.content.clone());
            }
            continue;
        }

        let role = if m.role == "assistant" { "assistant" } else { "user" };
        let text_type = if role == "assistant" { "output_text" } else { "input_text" };
        let combined_text = compose_text_with_file_attachments(m);
        let mut content_parts = Vec::new();

        if !combined_text.trim().is_empty() || m.attachments.is_empty() {
            content_parts.push(serde_json::json!({
                "type": text_type,
                "text": combined_text
            }));
        }

        for att in &m.attachments {
            if att.kind == "image" {
                if let Some(b64) = att.data_base64.as_deref().filter(|s| !s.is_empty()) {
                    let mime = att
                        .mime_type
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or("image/png");
                    content_parts.push(serde_json::json!({
                        "type": "input_image",
                        "image_url": format!("data:{mime};base64,{b64}")
                    }));
                }
            }
        }

        input_items.push(serde_json::json!({
            "type": "message",
            "role": role,
            "content": content_parts
        }));
    }

    let mut payload = serde_json::json!({
        "model": model,
        "input": input_items,
        "background": false,
        "stream": true
    });

    if let Some(obj) = payload.as_object_mut() {
        if !instructions.is_empty() {
            obj.insert(
                "instructions".to_string(),
                serde_json::Value::String(instructions.join("\n\n")),
            );
        }
        if let Some(effort) = reasoning_effort.map(str::trim).filter(|e| !e.is_empty()) {
            if !effort.eq_ignore_ascii_case("none") {
                let mapped = if effort.eq_ignore_ascii_case("xhigh") || effort.eq_ignore_ascii_case("max") {
                    "high"
                } else {
                    effort
                };
                obj.insert(
                    "reasoning_effort".to_string(),
                    serde_json::Value::String(mapped.to_string()),
                );
            }
        }
        if let Some(gp) = generation_params {
            if let Some(t) = gp.temperature {
                if let Some(n) = serde_json::Number::from_f64((t as f64).clamp(0.0, 2.0)) {
                    obj.insert("temperature".to_string(), serde_json::Value::Number(n));
                }
            }
            if let Some(tp) = gp.top_p {
                if let Some(n) = serde_json::Number::from_f64((tp as f64).clamp(0.05, 1.0)) {
                    obj.insert("top_p".to_string(), serde_json::Value::Number(n));
                }
            }
            if let Some(mt) = gp.max_tokens.filter(|v| *v > 0) {
                obj.insert("max_output_tokens".to_string(), serde_json::json!(mt));
            }
        }
    }

    payload
}

pub struct LlmHttpClient {
    http: Client,
    pub timeout_secs: u64,
    pub max_retries: u8,
}

impl LlmHttpClient {
    pub fn new(timeout_secs: u64) -> Result<Self, reqwest::Error> {
        let clamped = timeout_secs.clamp(30, 1800);
        let http = Client::builder()
            .http2_adaptive_window(true)
            .connect_timeout(Duration::from_secs(30))
            .read_timeout(Duration::from_secs(clamped))
            .build()?;

        Ok(Self {
            http,
            timeout_secs: clamped,
            max_retries: 2,
        })
    }

    pub async fn fetch_llama_props(&self, base_url: &str) -> Option<LlamaSwapProps> {
        let normalized = normalize_base_url(base_url);
        let root = normalized.trim_end_matches("/v1").trim_end_matches('/');
        let url = format!("{root}/props");
        let resp = self
            .http
            .get(&url)
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let body: serde_json::Value = resp.json().await.ok()?;
        let n_ctx = body
            .pointer("/default_generation_settings/n_ctx")
            .and_then(|v| v.as_u64())
            .or_else(|| body.pointer("/meta/context_length").and_then(|v| v.as_u64()))
            .or_else(|| body.pointer("/slots/0/n_ctx").and_then(|v| v.as_u64()))
            .map(|v| v as usize);

        let efforts = body
            .pointer("/meta/llamaswap/reasoning_efforts")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(ToString::to_string))
                    .collect()
            })
            .unwrap_or_default();

        Some(LlamaSwapProps {
            context_length: n_ctx,
            reasoning_efforts: efforts,
        })
    }

    async fn fetch_optional_json_short(
        &self,
        url: &str,
        api_key: Option<&str>,
    ) -> Option<serde_json::Value> {
        let mut req = self
            .http
            .get(url)
            .header("Accept", "application/json")
            .timeout(Duration::from_millis(1600));
        if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
            req = req.bearer_auth(key);
        }
        let resp = req.send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<serde_json::Value>().await.ok()
    }

    /// Probes local inference servers (llama-swap `/running`, Ollama `/api/ps`) for models
    /// currently loaded in VRAM/memory so Watch AI can reuse them without forcing an unload/reload.
    pub async fn fetch_running_local_models(
        &self,
        base_url: &str,
        api_key: Option<&str>,
    ) -> LocalRunningModelsProbe {
        let normalized = normalize_base_url(base_url);
        if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
            return LocalRunningModelsProbe::default();
        }
        let root = normalized
            .trim_end_matches("/openai/v1")
            .trim_end_matches("/v1")
            .trim_end_matches('/');

        if let Some(body) = self
            .fetch_optional_json_short(&format!("{root}/running"), api_key)
            .await
        {
            if let Some(arr) = body.get("running").and_then(|v| v.as_array()) {
                let mut models = Vec::new();
                for item in arr {
                    let Some(name) = item
                        .get("model")
                        .or_else(|| item.get("id"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    else {
                        continue;
                    };
                    let state = item
                        .get("state")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_ascii_lowercase());
                    if matches!(
                        state.as_deref(),
                        Some("stopped" | "unloaded" | "stopping")
                    ) {
                        continue;
                    }
                    models.push(RunningLocalModelEntry {
                        model: name.to_string(),
                        state,
                        expires_at: None,
                    });
                }
                return LocalRunningModelsProbe {
                    supported: true,
                    source: Some("llama-swap".to_string()),
                    models,
                };
            }
        }

        if let Some(body) = self
            .fetch_optional_json_short(&format!("{root}/api/ps"), api_key)
            .await
        {
            if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
                let mut models = Vec::new();
                for item in arr {
                    let Some(name) = item
                        .get("name")
                        .or_else(|| item.get("model"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    else {
                        continue;
                    };
                    let expires_at = item
                        .get("expires_at")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());
                    models.push(RunningLocalModelEntry {
                        model: name.to_string(),
                        state: Some("ready".to_string()),
                        expires_at,
                    });
                }
                return LocalRunningModelsProbe {
                    supported: true,
                    source: Some("ollama".to_string()),
                    models,
                };
            }
        }

        LocalRunningModelsProbe::default()
    }

    async fn try_fetch_models_detailed_once(
        &self,
        url: &str,
        protocol: ProviderProtocol,
        auth_header: ProviderAuthHeader,
        api_key: Option<&str>,
    ) -> Result<(Vec<String>, Vec<DiscoveredModelMeta>), String> {
        let req = self
            .http
            .get(url)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(15));
        let req = apply_auth_headers(req, protocol, auth_header, api_key);

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Не удалось подключиться к {url}: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body_txt = resp.text().await.unwrap_or_default();
            let snippet: String = body_txt.chars().take(180).collect();
            return Err(format!("HTTP {status} при запросе {url}: {snippet}"));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка разбора JSON от {url}: {e}"))?;
        let models = parse_models_json(&body);
        if models.is_empty() {
            return Err("Сервер ответил успешно, но список моделей пуст".to_string());
        }
        let model_meta = parse_models_meta_json(&body);
        Ok((models, model_meta))
    }

    pub async fn fetch_models_detailed(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        protocol_override: Option<&str>,
        auth_override: Option<&str>,
    ) -> Result<(Vec<String>, Vec<DiscoveredModelMeta>), String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
            return Err("Некорректный Base URL (ожидается http:// или https://)".to_string());
        }

        let protocol = resolve_protocol(&normalized, protocol_override);
        let auth_header = resolve_auth_header(protocol, auth_override);
        let mut candidates: Vec<(String, ProviderProtocol, ProviderAuthHeader)> = Vec::new();

        match protocol {
            ProviderProtocol::F5aiV2 => {
                candidates.push((
                    format!("{normalized}/models?type=llm"),
                    ProviderProtocol::F5aiV2,
                    auth_header,
                ));
                candidates.push((
                    format!("{normalized}/models"),
                    ProviderProtocol::F5aiV2,
                    auth_header,
                ));
            }
            ProviderProtocol::GeminiOpenAi => {
                candidates.push((
                    format!("{normalized}/models"),
                    ProviderProtocol::GeminiOpenAi,
                    auth_header,
                ));
                if auth_override.is_none() || auth_override == Some("auto") {
                    let native_base = normalized.trim_end_matches("/openai").trim_end_matches('/');
                    candidates.push((
                        format!("{native_base}/models"),
                        ProviderProtocol::GeminiNative,
                        ProviderAuthHeader::XGoogApiKey,
                    ));
                }
            }
            ProviderProtocol::Ollama => {
                candidates.push((
                    format!("{normalized}/models"),
                    ProviderProtocol::Ollama,
                    auth_header,
                ));
                let root = normalized.trim_end_matches("/v1").trim_end_matches('/');
                candidates.push((
                    format!("{root}/api/tags"),
                    ProviderProtocol::Ollama,
                    auth_header,
                ));
            }
            ProviderProtocol::OpenAiCompat => {
                candidates.push((
                    format!("{normalized}/models"),
                    ProviderProtocol::OpenAiCompat,
                    auth_header,
                ));
                let lower = normalized.to_ascii_lowercase();
                if !lower.contains("/v1")
                    && !lower.contains("/v2")
                    && !lower.contains("/v4")
                    && !lower.contains("perplexity.ai")
                {
                    candidates.push((
                        format!("{normalized}/v1/models"),
                        ProviderProtocol::OpenAiCompat,
                        auth_header,
                    ));
                }
            }
            _ => {
                candidates.push((format!("{normalized}/models"), protocol, auth_header));
            }
        }

        let mut last_err = String::from("Не удалось получить список моделей");
        for (url, proto, auth) in candidates {
            match self
                .try_fetch_models_detailed_once(&url, proto, auth, api_key)
                .await
            {
                Ok(res) => return Ok(res),
                Err(e) => last_err = e,
            }
        }
        Err(last_err)
    }

    pub async fn fetch_models(
        &self,
        base_url: &str,
        api_key: Option<&str>,
    ) -> Result<Vec<String>, String> {
        let (models, _) = self
            .fetch_models_detailed(base_url, api_key, None, None)
            .await?;
        Ok(models)
    }

    pub async fn discover_provider(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        protocol_override: Option<&str>,
        auth_override: Option<&str>,
    ) -> Result<ProviderDiscovery, String> {
        let (models, model_meta) = self
            .fetch_models_detailed(base_url, api_key, protocol_override, auth_override)
            .await?;
        let is_local = base_url.contains("127.0.0.1")
            || base_url.contains("localhost")
            || base_url.contains("192.168.")
            || base_url.contains("10.");
        let props = if is_local {
            self.fetch_llama_props(base_url).await
        } else {
            None
        };
        let max_model_ctx = model_meta.iter().filter_map(|m| m.context_length).max();
        let props_ctx = props.as_ref().and_then(|p| p.context_length);
        Ok(ProviderDiscovery {
            models,
            context_length: max_model_ctx.or(props_ctx),
            reasoning_efforts: props.map(|p| p.reasoning_efforts).unwrap_or_default(),
            model_meta,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn transcribe_audio(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        protocol_override: Option<&str>,
        auth_override: Option<&str>,
        model: &str,
        file_name: &str,
        mime_type: Option<&str>,
        audio_bytes: &[u8],
        language: Option<&str>,
    ) -> Result<String, String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
            return Err("Некорректный Base URL STT-провайдера".to_string());
        }
        let lower = normalized.to_ascii_lowercase();
        let endpoint = if lower.ends_with("/audio/transcriptions") {
            normalized.clone()
        } else if lower.ends_with("/v1")
            || lower.ends_with("/v2")
            || lower.ends_with("/v4")
            || lower.ends_with("/openai")
        {
            format!("{normalized}/audio/transcriptions")
        } else {
            format!("{normalized}/v1/audio/transcriptions")
        };

        let boundary = format!("----mwai-stt-{}", uuid::Uuid::new_v4().simple());
        let mut body: Vec<u8> = Vec::with_capacity(audio_bytes.len() + 1024);

        let safe_name = file_name.replace('"', "").replace('\r', "").replace('\n', "");
        let file_label = if safe_name.trim().is_empty() {
            "voice.wav"
        } else {
            safe_name.trim()
        };
        let mime = mime_type
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("audio/wav");

        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{}\r\n",
                model.trim()
            )
            .as_bytes(),
        );
        if let Some(lang) = language
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto"))
        {
            body.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n{lang}\r\n"
                )
                .as_bytes(),
            );
        }
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{file_label}\"\r\nContent-Type: {mime}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(audio_bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let protocol = resolve_protocol(&normalized, protocol_override);
        let auth_header = resolve_auth_header(protocol, auth_override);
        let req = self
            .http
            .post(&endpoint)
            .header(
                "Content-Type",
                format!("multipart/form-data; boundary={boundary}"),
            )
            .timeout(Duration::from_secs(180))
            .body(body);
        let req = apply_auth_headers(req, protocol, auth_header, api_key);

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Ошибка подключения к STT {endpoint}: {e}"))?;
        let status = resp.status();
        let text_body = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            let snippet: String = text_body.chars().take(240).collect();
            return Err(format!("HTTP {status} от STT {endpoint}: {snippet}"));
        }
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text_body) {
            if let Some(t) = json.get("text").and_then(|v| v.as_str()) {
                return Ok(t.trim().to_string());
            }
        }
        Ok(text_body.trim().to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn ocr_image_api(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        protocol_override: Option<&str>,
        auth_override: Option<&str>,
        model: &str,
        mime_type: Option<&str>,
        image_base64: &str,
        prompt: &str,
    ) -> Result<String, String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
            return Err("Некорректный Base URL OCR-провайдера".to_string());
        }
        let protocol = resolve_protocol(&normalized, protocol_override);
        let auth_header = resolve_auth_header(protocol, auth_override);
        let lower = normalized.to_ascii_lowercase();
        let mime = mime_type
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("image/png");
        let data_url = format!("data:{mime};base64,{}", image_base64.trim());
        let prompt_text = if prompt.trim().is_empty() {
            "Text Recognition: Extract all visible text from this image accurately, preserving layout, tables (Markdown), and formulas (LaTeX). Output only the extracted content."
        } else {
            prompt.trim()
        };

        let (endpoint, payload) = if protocol == ProviderProtocol::F5aiV2 {
            (
                format!("{normalized}/responses"),
                serde_json::json!({
                    "model": model.trim(),
                    "background": false,
                    "stream": false,
                    "temperature": 0,
                    "max_output_tokens": 4096,
                    "input": [
                        {
                            "type": "message",
                            "role": "user",
                            "content": [
                                { "type": "input_text", "text": prompt_text },
                                { "type": "input_image", "image_url": data_url }
                            ]
                        }
                    ]
                }),
            )
        } else {
            let ep = if lower.ends_with("/chat/completions") {
                normalized.clone()
            } else if lower.ends_with("/v1")
                || lower.ends_with("/v2")
                || lower.ends_with("/v4")
                || lower.ends_with("/openai")
            {
                format!("{normalized}/chat/completions")
            } else {
                format!("{normalized}/v1/chat/completions")
            };
            (
                ep,
                serde_json::json!({
                    "model": model.trim(),
                    "temperature": 0,
                    "max_tokens": 4096,
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                { "type": "text", "text": prompt_text },
                                { "type": "image_url", "image_url": { "url": data_url } }
                            ]
                        }
                    ]
                }),
            )
        };

        let req = self
            .http
            .post(&endpoint)
            .header("Content-Type", "application/json")
            .timeout(Duration::from_secs(180))
            .json(&payload);
        let req = apply_auth_headers(req, protocol, auth_header, api_key);

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Ошибка подключения к OCR {endpoint}: {e}"))?;
        let status = resp.status();
        let text_body = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            let snippet: String = text_body.chars().take(240).collect();
            return Err(format!("HTTP {status} от OCR {endpoint}: {snippet}"));
        }
        let json: serde_json::Value = serde_json::from_str(&text_body)
            .map_err(|e| format!("Некорректный JSON-ответ от OCR {endpoint}: {e}"))?;
        let raw_content = if protocol == ProviderProtocol::F5aiV2 {
            json.get("output")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| item.get("content").and_then(|c| c.as_array()))
                        .flatten()
                        .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                        .collect::<Vec<_>>()
                        .join("")
                })
                .unwrap_or_default()
        } else {
            json.get("choices")
                .and_then(|c| c.get(0))
                .and_then(|c0| c0.get("message"))
                .and_then(|m| m.get("content"))
                .map(|val| {
                    if let Some(s) = val.as_str() {
                        s.to_string()
                    } else if let Some(arr) = val.as_array() {
                        arr.iter()
                            .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                            .collect::<Vec<_>>()
                            .join("")
                    } else {
                        String::new()
                    }
                })
                .unwrap_or_default()
        };

        let think_re = regex::Regex::new(r"(?is)<think>.*?</think>").ok();
        let cleaned = if let Some(re) = think_re.as_ref() {
            re.replace_all(&raw_content, "").to_string()
        } else {
            raw_content
        };
        Ok(cleaned.trim().to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn stream_chat_completion<F>(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        protocol_override: Option<&str>,
        auth_override: Option<&str>,
        model: &str,
        messages: &[LlmMessageInput],
        reasoning_effort: Option<&str>,
        generation_params: Option<&GenerationParamsInput>,
        mut cancel_rx: watch::Receiver<bool>,
        mut on_delta: F,
    ) -> Result<(bool, Option<StreamUsageDetails>), String>
    where
        F: FnMut(&StreamDelta),
    {
        let normalized = normalize_base_url(base_url);
        let protocol = resolve_protocol(&normalized, protocol_override);
        let auth_header = resolve_auth_header(protocol, auth_override);
        let clean_model = strip_model_prefix(model);

        let (url, initial_payload) = match protocol {
            ProviderProtocol::GeminiNative => (
                format!("{normalized}/models/{clean_model}:streamGenerateContent?alt=sse"),
                build_gemini_native_payload(messages, reasoning_effort, generation_params),
            ),
            ProviderProtocol::Anthropic => (
                format!("{normalized}/messages"),
                build_anthropic_payload(&clean_model, messages, generation_params),
            ),
            ProviderProtocol::F5aiV2 => (
                format!("{normalized}/responses"),
                build_f5ai_responses_payload(
                    &clean_model,
                    messages,
                    reasoning_effort,
                    generation_params,
                ),
            ),
            _ => {
                let mut payload = serde_json::json!({
                    "model": clean_model,
                    "messages": build_openai_messages_json(messages),
                    "stream": true,
                    "stream_options": { "include_usage": true },
                });
                let is_local_endpoint = normalized.contains("127.0.0.1")
                    || normalized.contains("localhost")
                    || normalized.contains("192.168.")
                    || normalized.contains("10.");
                if let Some(obj) = payload.as_object_mut() {
                    if let Some(effort) = reasoning_effort.map(str::trim).filter(|e| !e.is_empty()) {
                        if effort.eq_ignore_ascii_case("none") {
                            if is_local_endpoint {
                                obj.insert(
                                    "reasoning_effort".to_string(),
                                    serde_json::Value::String("none".to_string()),
                                );
                                obj.insert(
                                    "chat_template_kwargs".to_string(),
                                    serde_json::json!({ "enable_thinking": false }),
                                );
                            }
                        } else {
                            let mapped_effort: &str = if is_local_endpoint {
                                if effort.eq_ignore_ascii_case("xhigh")
                                    || effort.eq_ignore_ascii_case("max")
                                {
                                    "high"
                                } else if effort.eq_ignore_ascii_case("minimal") {
                                    "low"
                                } else {
                                    effort
                                }
                            } else {
                                effort
                            };
                            obj.insert(
                                "reasoning_effort".to_string(),
                                serde_json::Value::String(mapped_effort.to_string()),
                            );
                        }
                    }
                    if let Some(gp) = generation_params {
                        if let Some(t) = gp.temperature {
                            if let Some(n) = serde_json::Number::from_f64((t as f64).clamp(0.0, 2.0)) {
                                obj.insert("temperature".to_string(), serde_json::Value::Number(n));
                            }
                        }
                        if let Some(tp) = gp.top_p {
                            if let Some(n) = serde_json::Number::from_f64((tp as f64).clamp(0.05, 1.0)) {
                                obj.insert("top_p".to_string(), serde_json::Value::Number(n));
                            }
                        }
                        if let Some(mt) = gp.max_tokens.filter(|v| *v > 0) {
                            obj.insert("max_tokens".to_string(), serde_json::json!(mt));
                        }
                    }
                }
                (format!("{normalized}/chat/completions"), payload)
            }
        };

        let send_request = |body: &serde_json::Value| {
            let req = self
                .http
                .post(&url)
                .header("Accept", "text/event-stream")
                .header("Content-Type", "application/json")
                .json(body);
            let req = apply_auth_headers(req, protocol, auth_header, api_key);
            req.send()
        };

        if *cancel_rx.borrow() {
            return Ok((true, None));
        }

        let mut resp = tokio::select! {
            _ = cancel_rx.wait_for(|v| *v) => {
                return Ok((true, None));
            }
            res = send_request(&initial_payload) => res.map_err(|e| format!("Ошибка соединения с LLM ({url}): {e}"))?,
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();

            // Retry once without optional fields (reasoning_effort / chat_template_kwargs / stream_options / generation params) if rejected
            if (initial_payload.get("reasoning_effort").is_some()
                || initial_payload.get("chat_template_kwargs").is_some()
                || initial_payload.get("stream_options").is_some()
                || initial_payload.get("temperature").is_some()
                || initial_payload.get("top_p").is_some()
                || initial_payload.get("max_tokens").is_some()
                || initial_payload.get("max_output_tokens").is_some())
                && should_retry_without_optional_fields(status, &text)
            {
                let mut fallback_payload = initial_payload.clone();
                if let Some(obj) = fallback_payload.as_object_mut() {
                    obj.remove("reasoning_effort");
                    obj.remove("chat_template_kwargs");
                    obj.remove("stream_options");
                    obj.remove("temperature");
                    obj.remove("top_p");
                    obj.remove("max_tokens");
                    obj.remove("max_output_tokens");
                }
                resp = tokio::select! {
                    _ = cancel_rx.wait_for(|v| *v) => {
                        return Ok((true, None));
                    }
                    res = send_request(&fallback_payload) => res.map_err(|e| format!("Ошибка соединения с LLM ({url}): {e}"))?,
                };
                if !resp.status().is_success() {
                    let retry_status = resp.status();
                    let retry_text = resp.text().await.unwrap_or_default();
                    let snippet: String = retry_text.chars().take(320).collect();
                    return Err(format!("Ошибка LLM HTTP {retry_status}: {snippet}"));
                }
            } else {
                let snippet: String = text.chars().take(320).collect();
                return Err(format!("Ошибка LLM HTTP {status}: {snippet}"));
            }
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();

        if content_type.contains("application/json") && !content_type.contains("ndjson") {
            let text = resp
                .text()
                .await
                .map_err(|e| format!("Ошибка чтения ответа LLM: {e}"))?;
            if let Some(delta) = parse_sse_chunk(&text) {
                if let Some(err) = delta.error.as_deref() {
                    return Err(format!("Ошибка LLM: {err}"));
                }
                let usage = delta.usage.clone();
                on_delta(&delta);
                return Ok((false, usage));
            }
            return Err("Не удалось разобрать JSON-ответ LLM".to_string());
        }

        let mut stream = resp.bytes_stream();
        let mut raw_buf: Vec<u8> = Vec::with_capacity(4096);
        let mut final_usage: Option<StreamUsageDetails> = None;
        let mut saw_done_marker = false;

        let handle_line = |raw_line: &str,
                           final_usage: &mut Option<StreamUsageDetails>,
                           saw_done_marker: &mut bool,
                           on_delta: &mut F|
         -> Result<bool, String> {
            let line = raw_line.trim();
            if line.is_empty() || line.starts_with(':') || line.starts_with("event:") {
                return Ok(false);
            }
            let payload = if let Some(data) = line.strip_prefix("data:") {
                data.trim()
            } else if line.starts_with('{') {
                // Support NDJSON streams (e.g. Ollama)
                line
            } else {
                return Ok(false);
            };
            if payload == "[DONE]" {
                *saw_done_marker = true;
                return Ok(true);
            }
            if let Some(delta) = parse_sse_chunk(payload) {
                if let Some(err) = delta.error.as_deref() {
                    return Err(format!("Ошибка LLM в потоке: {err}"));
                }
                if let Some(u) = delta.usage.as_ref() {
                    match final_usage {
                        Some(existing) => {
                            if u.input_tokens.is_some() { existing.input_tokens = u.input_tokens; }
                            if u.output_tokens.is_some() { existing.output_tokens = u.output_tokens; }
                            if u.reasoning_tokens.is_some() { existing.reasoning_tokens = u.reasoning_tokens; }
                            if u.cached_input_tokens.is_some() { existing.cached_input_tokens = u.cached_input_tokens; }
                            if u.total_tokens.is_some() { existing.total_tokens = u.total_tokens; }
                            if u.prefill_ms.is_some() { existing.prefill_ms = u.prefill_ms; }
                            if u.prefill_tok_per_sec.is_some() { existing.prefill_tok_per_sec = u.prefill_tok_per_sec; }
                            if u.generation_ms.is_some() { existing.generation_ms = u.generation_ms; }
                            if u.tok_per_sec.is_some() { existing.tok_per_sec = u.tok_per_sec; }
                            if u.total_duration_ms.is_some() { existing.total_duration_ms = u.total_duration_ms; }
                            if u.finish_reason.is_some() { existing.finish_reason = u.finish_reason.clone(); }
                        }
                        None => *final_usage = Some(u.clone()),
                    }
                }
                on_delta(&delta);
            }
            Ok(false)
        };

        loop {
            if *cancel_rx.borrow() {
                return Ok((true, final_usage));
            }
            tokio::select! {
                _ = cancel_rx.wait_for(|v| *v) => {
                    return Ok((true, final_usage));
                }
                next_item = stream.next() => {
                    match next_item {
                        Some(Ok(bytes)) => {
                            raw_buf.extend_from_slice(&bytes);

                            while let Some(pos) = raw_buf.iter().position(|&b| b == b'\n') {
                                let line_bytes: Vec<u8> = raw_buf.drain(..=pos).collect();
                                let line_str = String::from_utf8_lossy(&line_bytes);
                                if handle_line(&line_str, &mut final_usage, &mut saw_done_marker, &mut on_delta)? {
                                    return Ok((false, final_usage));
                                }
                            }
                        }
                        Some(Err(e)) => {
                            return Err(format!("Обрыв SSE-потока LLM: {e}"));
                        }
                        None => break,
                    }
                }
            }
        }

        if !raw_buf.is_empty() {
            let tail = String::from_utf8_lossy(&raw_buf);
            let _ = handle_line(&tail, &mut final_usage, &mut saw_done_marker, &mut on_delta)?;
        }

        Ok((false, finalize_sse_eof_usage(saw_done_marker, final_usage)))
    }
}

pub fn finalize_sse_eof_usage(
    saw_done_marker: bool,
    final_usage: Option<StreamUsageDetails>,
) -> Option<StreamUsageDetails> {
    if saw_done_marker {
        return final_usage;
    }
    let has_finish_reason = final_usage
        .as_ref()
        .and_then(|u| u.finish_reason.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_some();
    if has_finish_reason {
        return final_usage;
    }
    let mut updated = final_usage.unwrap_or_default();
    updated.finish_reason = Some("stream_eof".to_string());
    Some(updated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_and_detect_protocol() {
        assert_eq!(
            normalize_base_url("https://generativelanguage.googleapis.com/"),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        assert_eq!(
            detect_protocol("https://generativelanguage.googleapis.com/v1beta/openai"),
            ProviderProtocol::GeminiOpenAi
        );
        assert_eq!(
            detect_protocol("https://generativelanguage.googleapis.com/v1beta"),
            ProviderProtocol::GeminiNative
        );
        assert_eq!(
            detect_protocol("https://api.anthropic.com/v1/messages"),
            ProviderProtocol::Anthropic
        );
        assert_eq!(
            detect_protocol("http://127.0.0.1:11434/v1"),
            ProviderProtocol::Ollama
        );
    }

    #[test]
    fn test_parse_models_json_openai_ollama_and_gemini() {
        let openai = serde_json::json!({
            "data": [{ "id": "qwen3-coder-30b" }, { "id": "models/gemini-2.5-flash" }]
        });
        assert_eq!(
            parse_models_json(&openai),
            vec!["qwen3-coder-30b", "gemini-2.5-flash"]
        );

        let gemini_native = serde_json::json!({
            "models": [{ "name": "models/gemini-2.5-pro" }]
        });
        assert_eq!(parse_models_json(&gemini_native), vec!["gemini-2.5-pro"]);

        let llamaswap = serde_json::json!({
            "data": [
                {
                    "id": "qwen4",
                    "meta": { "llamaswap": { "context_length": 524288, "reasoning_mode": "hybrid" } }
                },
                {
                    "id": "glimmer15",
                    "meta": { "llamaswap": { "context_length": 131072, "reasoning_mode": "hybrid" } }
                }
            ]
        });
        let metas = parse_models_meta_json(&llamaswap);
        assert_eq!(metas.len(), 2);
        assert_eq!(metas[0].id, "qwen4");
        assert_eq!(metas[0].context_length, Some(524288));
        assert_eq!(metas[0].supports_thinking, Some(true));
        assert_eq!(metas[1].context_length, Some(131072));
    }

    #[test]
    fn test_parse_sse_chunk_openai_gemini_and_anthropic() {
        let openai_raw = r#"{"choices":[{"delta":{"reasoning_content":"step 1","content":"Hello"}}]}"#;
        let delta = parse_sse_chunk(openai_raw).expect("delta");
        assert_eq!(delta.reasoning, "step 1");
        assert_eq!(delta.content, "Hello");

        let gemini_raw = r#"{"candidates":[{"content":{"parts":[{"text":"Think","thought":true},{"text":"Answer"}]}}],"usageMetadata":{"totalTokenCount":42}}"#;
        let g = parse_sse_chunk(gemini_raw).expect("gemini");
        assert_eq!(g.reasoning, "Think");
        assert_eq!(g.content, "Answer");
        assert_eq!(g.usage_tokens, Some(42));

        let anthropic_raw = r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi Claude"}}"#;
        let a = parse_sse_chunk(anthropic_raw).expect("anthropic");
        assert_eq!(a.content, "Hi Claude");

        let err_raw = r#"{"error":{"code":500,"message":"slot failed: exceed n_ctx"}}"#;
        let err_delta = parse_sse_chunk(err_raw).expect("error chunk");
        assert_eq!(err_delta.error.as_deref(), Some("slot failed: exceed n_ctx"));

        let tool_raw = r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"git_status","arguments":"{}"}}]}}]}"#;
        let tool_delta = parse_sse_chunk(tool_raw).expect("tool delta");
        assert_eq!(tool_delta.tool_calls.len(), 1);
        assert_eq!(tool_delta.tool_calls[0].name, "git_status");
        assert_eq!(tool_delta.tool_calls[0].arguments, "{}");

        assert!(parse_sse_chunk("[DONE]").is_none());
    }

    #[test]
    fn test_finalize_sse_eof_usage_flags_premature_drop() {
        let dropped = finalize_sse_eof_usage(false, None).expect("usage");
        assert_eq!(dropped.finish_reason.as_deref(), Some("stream_eof"));

        let clean_done = finalize_sse_eof_usage(true, None);
        assert!(clean_done.is_none());

        let clean_reason = finalize_sse_eof_usage(
            false,
            Some(StreamUsageDetails {
                finish_reason: Some("stop".to_string()),
                ..Default::default()
            }),
        )
        .expect("usage");
        assert_eq!(clean_reason.finish_reason.as_deref(), Some("stop"));
    }

    #[test]
    fn test_f5ai_protocol_auth_models_sse_and_payload() {
        assert_eq!(
            normalize_base_url("https://api.f5ai.ru/"),
            "https://api.f5ai.ru/v2"
        );
        assert_eq!(
            normalize_base_url("https://api.f5ai.ru/v2/models?type=llm"),
            "https://api.f5ai.ru/v2"
        );
        assert_eq!(
            detect_protocol("https://api.f5ai.ru/v2"),
            ProviderProtocol::F5aiV2
        );
        assert_eq!(
            resolve_protocol("https://custom.gateway/v2", Some("f5ai_v2")),
            ProviderProtocol::F5aiV2
        );
        assert_eq!(
            resolve_auth_header(ProviderProtocol::F5aiV2, None),
            ProviderAuthHeader::XAuthToken
        );
        assert_eq!(
            resolve_auth_header(ProviderProtocol::OpenAiCompat, Some("x-auth-token")),
            ProviderAuthHeader::XAuthToken
        );

        let f5ai_models = serde_json::json!([
            { "code": "gpt-5-mini", "available": true, "vision": true, "context_window": 400000 },
            { "code": "hidden-model", "available": false, "vision": false, "context_window": 128000 }
        ]);
        assert_eq!(parse_models_json(&f5ai_models), vec!["gpt-5-mini"]);
        let f5ai_meta = parse_models_meta_json(&f5ai_models);
        assert_eq!(f5ai_meta.len(), 1);
        assert_eq!(f5ai_meta[0].context_length, Some(400000));
        assert_eq!(f5ai_meta[0].supports_vision, Some(true));

        let delta_raw = r#"{"type":"response.output_text.delta","delta":"Привет"}"#;
        let d = parse_sse_chunk(delta_raw).expect("f5ai text delta");
        assert_eq!(d.content, "Привет");

        let done_raw = r#"{"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":12,"output_tokens":7,"total_tokens":19}}}"#;
        let done = parse_sse_chunk(done_raw).expect("f5ai completed");
        assert_eq!(done.finish_reason.as_deref(), Some("stop"));
        assert_eq!(done.usage_tokens, Some(19));

        let msgs = vec![
            LlmMessageInput {
                role: "system".to_string(),
                content: "You are concise.".to_string(),
                attachments: vec![],
            },
            LlmMessageInput {
                role: "user".to_string(),
                content: "Hi".to_string(),
                attachments: vec![],
            },
        ];
        let payload = build_f5ai_responses_payload("gpt-5-mini", &msgs, Some("medium"), None);
        assert_eq!(payload["model"], "gpt-5-mini");
        assert_eq!(payload["background"], false);
        assert_eq!(payload["stream"], true);
        assert_eq!(payload["instructions"], "You are concise.");
        assert_eq!(payload["reasoning_effort"], "medium");
        assert_eq!(payload["input"][0]["type"], "message");
        assert_eq!(payload["input"][0]["content"][0]["type"], "input_text");
    }
}
