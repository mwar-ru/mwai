use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::sync::watch;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaSwapProps {
    pub context_length: Option<usize>,
    pub reasoning_efforts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderDiscovery {
    pub models: Vec<String>,
    pub context_length: Option<usize>,
    pub reasoning_efforts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmMessageInput {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StreamDelta {
    pub content: String,
    pub reasoning: String,
    pub finish_reason: Option<String>,
    pub usage_tokens: Option<usize>,
}

pub fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

pub fn parse_models_json(body: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = body.get("data").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                let clean = id.trim();
                if !clean.is_empty() && !out.iter().any(|x| x == clean) {
                    out.push(clean.to_string());
                }
            }
        }
    }
    if out.is_empty() {
        if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                let name = item
                    .get("name")
                    .or_else(|| item.get("id"))
                    .and_then(|v| v.as_str());
                if let Some(n) = name {
                    let clean = n.trim();
                    if !clean.is_empty() && !out.iter().any(|x| x == clean) {
                        out.push(clean.to_string());
                    }
                }
            }
        }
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

    if let Some(total) = json
        .pointer("/usage/total_tokens")
        .and_then(|v| v.as_u64())
    {
        delta.usage_tokens = Some(total as usize);
    }

    if let Some(choice) = json
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
    {
        if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
            delta.finish_reason = Some(fr.to_string());
        }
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
        }
    }

    if delta.content.is_empty()
        && delta.reasoning.is_empty()
        && delta.finish_reason.is_none()
        && delta.usage_tokens.is_none()
    {
        return None;
    }
    Some(delta)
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
            .timeout(Duration::from_secs(clamped))
            .build()?;

        Ok(Self {
            http,
            timeout_secs: clamped,
            max_retries: 2,
        })
    }

    /// Reads `/props` metadata from local llama.cpp / llama-swap endpoints
    /// to auto-discover `n_ctx` and supported reasoning effort levels.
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

    pub async fn fetch_models(
        &self,
        base_url: &str,
        api_key: Option<&str>,
    ) -> Result<Vec<String>, String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
            return Err("Некорректный Base URL (ожидается http:// или https://)".to_string());
        }

        let url = format!("{normalized}/models");
        let mut req = self.http.get(&url).timeout(Duration::from_secs(15));
        if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
            req = req.bearer_auth(key);
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Не удалось подключиться к {url}: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body_txt = resp.text().await.unwrap_or_default();
            let snippet: String = body_txt.chars().take(180).collect();
            return Err(format!("HTTP {status} при запросе /models: {snippet}"));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка разбора JSON от /models: {e}"))?;
        let models = parse_models_json(&body);
        if models.is_empty() {
            return Err("Сервер ответил успешно, но список моделей пуст".to_string());
        }
        Ok(models)
    }

    pub async fn discover_provider(
        &self,
        base_url: &str,
        api_key: Option<&str>,
    ) -> Result<ProviderDiscovery, String> {
        let models = self.fetch_models(base_url, api_key).await?;
        let is_local = base_url.contains("127.0.0.1")
            || base_url.contains("localhost")
            || base_url.contains("192.168.")
            || base_url.contains("10.");
        let props = if is_local {
            self.fetch_llama_props(base_url).await
        } else {
            None
        };
        Ok(ProviderDiscovery {
            models,
            context_length: props.as_ref().and_then(|p| p.context_length),
            reasoning_efforts: props.map(|p| p.reasoning_efforts).unwrap_or_default(),
        })
    }

    pub async fn stream_chat_completion<F>(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        model: &str,
        messages: &[LlmMessageInput],
        reasoning_effort: Option<&str>,
        mut cancel_rx: watch::Receiver<bool>,
        mut on_delta: F,
    ) -> Result<(bool, Option<usize>), String>
    where
        F: FnMut(&StreamDelta),
    {
        let normalized = normalize_base_url(base_url);
        let url = format!("{normalized}/chat/completions");

        let mut payload = serde_json::json!({
            "model": model,
            "messages": messages,
            "stream": true,
        });
        if let Some(effort) = reasoning_effort.map(str::trim) {
            if !effort.is_empty() && effort != "none" {
                if let Some(obj) = payload.as_object_mut() {
                    obj.insert(
                        "reasoning_effort".to_string(),
                        serde_json::Value::String(effort.to_string()),
                    );
                }
            }
        }

        let mut req = self
            .http
            .post(&url)
            .header("Accept", "text/event-stream")
            .header("Content-Type", "application/json")
            .json(&payload);

        if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
            req = req.bearer_auth(key);
        }

        let resp = tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    return Ok((true, None));
                }
                return Err("Отменено".to_string());
            }
            res = req.send() => res.map_err(|e| format!("Ошибка соединения с LLM ({url}): {e}"))?,
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            let snippet: String = text.chars().take(320).collect();
            return Err(format!("Ошибка LLM HTTP {status}: {snippet}"));
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();

        // Fallback if server ignores stream:true and returns plain JSON
        if content_type.contains("application/json") {
            let text = resp
                .text()
                .await
                .map_err(|e| format!("Ошибка чтения ответа LLM: {e}"))?;
            if let Some(delta) = parse_sse_chunk(&text) {
                let usage = delta.usage_tokens;
                on_delta(&delta);
                return Ok((false, usage));
            }
            return Err("Не удалось разобрать JSON-ответ LLM".to_string());
        }

        let mut stream = resp.bytes_stream();
        let mut line_buf = String::new();
        let mut usage_tokens: Option<usize> = None;

        loop {
            tokio::select! {
                _ = cancel_rx.changed() => {
                    if *cancel_rx.borrow() {
                        return Ok((true, usage_tokens));
                    }
                }
                next_item = stream.next() => {
                    match next_item {
                        Some(Ok(bytes)) => {
                            let chunk_str = String::from_utf8_lossy(&bytes);
                            line_buf.push_str(&chunk_str);

                            while let Some(pos) = line_buf.find('\n') {
                                let raw_line = line_buf[..pos].trim_end_matches('\r').to_string();
                                line_buf.drain(..=pos);
                                if let Some(data) = raw_line.strip_prefix("data:") {
                                    let trimmed = data.trim();
                                    if trimmed == "[DONE]" {
                                        return Ok((false, usage_tokens));
                                    }
                                    if let Some(delta) = parse_sse_chunk(trimmed) {
                                        if delta.usage_tokens.is_some() {
                                            usage_tokens = delta.usage_tokens;
                                        }
                                        on_delta(&delta);
                                    }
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

        // Process any remaining buffered line
        if let Some(data) = line_buf.trim().strip_prefix("data:") {
            if let Some(delta) = parse_sse_chunk(data) {
                if delta.usage_tokens.is_some() {
                    usage_tokens = delta.usage_tokens;
                }
                on_delta(&delta);
            }
        }

        Ok((false, usage_tokens))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_models_json_openai_and_ollama() {
        let openai = serde_json::json!({
            "data": [{ "id": "qwen3-coder-30b" }, { "id": "deepseek-r1" }]
        });
        assert_eq!(parse_models_json(&openai), vec!["qwen3-coder-30b", "deepseek-r1"]);

        let ollama = serde_json::json!({
            "models": [{ "name": "qwen2.5-coder:14b" }]
        });
        assert_eq!(parse_models_json(&ollama), vec!["qwen2.5-coder:14b"]);
    }

    #[test]
    fn test_parse_sse_chunk_content_and_reasoning() {
        let raw = r#"{"choices":[{"delta":{"reasoning_content":"step 1","content":"Hello"}}]}"#;
        let delta = parse_sse_chunk(raw).expect("delta");
        assert_eq!(delta.reasoning, "step 1");
        assert_eq!(delta.content, "Hello");
        assert!(parse_sse_chunk("[DONE]").is_none());
    }
}
