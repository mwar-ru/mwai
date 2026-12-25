use crate::app_state::{ProviderConfig, ProviderStatus};

pub fn mask_api_key(key: &str) -> Option<String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.len() <= 8 {
        return Some("••••••••".to_string());
    }
    let prefix = &trimmed[..4];
    let suffix = &trimmed[trimmed.len() - 4..];
    Some(format!("{prefix}••••{suffix}"))
}

pub fn default_providers() -> Vec<ProviderConfig> {
    vec![
        ProviderConfig {
            id: "pollinations".to_string(),
            name: "Pollinations AI (Free)".to_string(),
            base_url: "https://text.pollinations.ai/openai".to_string(),
            is_online: true,
            allow_parallel: true,
            max_concurrent: 3,
            api_key_masked: None,
            models: vec![
                "openai-fast".to_string(),
                "openai".to_string(),
            ],
            context_length: 32768,
            reasoning_efforts: vec!["none".into(), "low".into(), "medium".into()],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "llama-swap".to_string(),
            name: "llama-swap (Local)".to_string(),
            base_url: "http://127.0.0.1:8080/v1".to_string(),
            is_online: false,
            allow_parallel: true,
            max_concurrent: 4,
            api_key_masked: None,
            models: vec![
                "qwen3-coder-30b-a3b".to_string(),
                "deepseek-r1-distill-32b".to_string(),
            ],
            context_length: 65536,
            reasoning_efforts: vec![
                "none".into(),
                "low".into(),
                "medium".into(),
                "high".into(),
            ],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "ollama".to_string(),
            name: "Ollama (Local)".to_string(),
            base_url: "http://127.0.0.1:11434/v1".to_string(),
            is_online: false,
            allow_parallel: true,
            max_concurrent: 3,
            api_key_masked: None,
            models: vec!["qwen2.5-coder:14b".to_string(), "llama3.3:70b".to_string()],
            context_length: 32768,
            reasoning_efforts: vec!["none".into(), "medium".into()],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "openrouter".to_string(),
            name: "OpenRouter".to_string(),
            base_url: "https://openrouter.ai/api/v1".to_string(),
            is_online: true,
            allow_parallel: false,
            max_concurrent: 1,
            api_key_masked: None,
            models: vec![
                "anthropic/claude-sonnet-4".to_string(),
                "openai/gpt-4.1".to_string(),
                "google/gemini-2.5-pro".to_string(),
            ],
            context_length: 200000,
            reasoning_efforts: vec![
                "none".into(),
                "minimal".into(),
                "low".into(),
                "medium".into(),
                "high".into(),
            ],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "openai".to_string(),
            name: "OpenAI".to_string(),
            base_url: "https://api.openai.com/v1".to_string(),
            is_online: true,
            allow_parallel: true,
            max_concurrent: 3,
            api_key_masked: None,
            models: vec!["gpt-4.1".to_string(), "o3-mini".to_string()],
            context_length: 128000,
            reasoning_efforts: vec!["low".into(), "medium".into(), "high".into()],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "anthropic".to_string(),
            name: "Anthropic Claude".to_string(),
            base_url: "https://api.anthropic.com/v1".to_string(),
            is_online: true,
            allow_parallel: true,
            max_concurrent: 2,
            api_key_masked: None,
            models: vec!["claude-sonnet-4-20250514".to_string()],
            context_length: 200000,
            reasoning_efforts: vec!["none".into(), "medium".into(), "high".into()],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
        ProviderConfig {
            id: "gemini".to_string(),
            name: "Google Gemini".to_string(),
            base_url: "https://generativelanguage.googleapis.com/v1beta/openai".to_string(),
            is_online: true,
            allow_parallel: true,
            max_concurrent: 4,
            api_key_masked: None,
            models: vec!["gemini-2.5-pro".to_string(), "gemini-2.5-flash".to_string()],
            context_length: 1048576,
            reasoning_efforts: vec!["none".into(), "low".into(), "medium".into(), "high".into()],
            status: ProviderStatus::Ok,
            protocol: None,
            auth_header: None,
        },
    ]
}
