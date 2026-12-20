use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaSwapProps {
    pub context_length: Option<usize>,
    pub reasoning_efforts: Vec<String>,
}

pub struct LlmHttpClient {
    http: Client,
    pub timeout_secs: u64,
    pub max_retries: u8,
}

impl LlmHttpClient {
    pub fn new(timeout_secs: u64) -> Result<Self, reqwest::Error> {
        let clamped = timeout_secs.clamp(120, 1800);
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
        let root = base_url.trim_end_matches("/v1").trim_end_matches('/');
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
}
