use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
pub struct TelegramBotInfo {
    pub id: i64,
    pub username: String,
    pub first_name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelegramIncomingMessage {
    pub update_id: i64,
    pub message_id: i64,
    pub chat_id: String,
    pub from_id: Option<String>,
    pub from_name: Option<String>,
    pub text: String,
    pub date_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelegramPollResult {
    pub next_offset: i64,
    pub messages: Vec<TelegramIncomingMessage>,
}

fn build_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .user_agent(concat!("mwai-telegram/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Не удалось создать HTTP-клиент Telegram: {e}"))
}

fn clean_token(raw: &str) -> Result<String, String> {
    let token = raw.trim().to_string();
    if token.is_empty() || !token.contains(':') {
        return Err("Укажите корректный токен Telegram-бота (формат 123456:ABC...).".to_string());
    }
    Ok(token)
}

fn check_telegram_json(json: &Value, action: &str) -> Result<Value, String> {
    if json.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        return Ok(json.get("result").cloned().unwrap_or(Value::Null));
    }
    let desc = json
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("Неизвестная ошибка Telegram API");
    Err(format!("Telegram {action}: {desc}"))
}

pub async fn get_me(bot_token: &str) -> Result<TelegramBotInfo, String> {
    let token = clean_token(bot_token)?;
    let client = build_client(15)?;
    let url = format!("https://api.telegram.org/bot{token}/getMe");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Ошибка подключения к Telegram API: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный JSON от Telegram API: {e}"))?;
    let result = check_telegram_json(&json, "getMe")?;
    Ok(TelegramBotInfo {
        id: result.get("id").and_then(|v| v.as_i64()).unwrap_or(0),
        username: result
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        first_name: result
            .get("first_name")
            .and_then(|v| v.as_str())
            .unwrap_or("Bot")
            .to_string(),
    })
}

pub async fn update_profile(
    bot_token: &str,
    name: Option<&str>,
    short_description: Option<&str>,
    description: Option<&str>,
) -> Result<String, String> {
    let token = clean_token(bot_token)?;
    let client = build_client(15)?;
    let mut updated: Vec<&str> = Vec::new();

    if let Some(n) = name.map(str::trim).filter(|s| !s.is_empty()) {
        let url = format!("https://api.telegram.org/bot{token}/setMyName");
        let resp = client
            .post(&url)
            .json(&serde_json::json!({ "name": n }))
            .send()
            .await
            .map_err(|e| format!("Ошибка setMyName: {e}"))?;
        let json: Value = resp.json().await.unwrap_or_default();
        check_telegram_json(&json, "setMyName")?;
        updated.push("имя");
    }

    if let Some(sd) = short_description.map(str::trim) {
        let url = format!("https://api.telegram.org/bot{token}/setMyShortDescription");
        let resp = client
            .post(&url)
            .json(&serde_json::json!({ "short_description": sd }))
            .send()
            .await
            .map_err(|e| format!("Ошибка setMyShortDescription: {e}"))?;
        let json: Value = resp.json().await.unwrap_or_default();
        check_telegram_json(&json, "setMyShortDescription")?;
        updated.push("короткое описание");
    }

    if let Some(desc) = description.map(str::trim) {
        let url = format!("https://api.telegram.org/bot{token}/setMyDescription");
        let resp = client
            .post(&url)
            .json(&serde_json::json!({ "description": desc }))
            .send()
            .await
            .map_err(|e| format!("Ошибка setMyDescription: {e}"))?;
        let json: Value = resp.json().await.unwrap_or_default();
        check_telegram_json(&json, "setMyDescription")?;
        updated.push("описание");
    }

    if updated.is_empty() {
        Ok("Нет полей для обновления профиля бота.".to_string())
    } else {
        Ok(format!("Профиль бота обновлён: {}.", updated.join(", ")))
    }
}

pub async fn send_message(bot_token: &str, chat_id: &str, text: &str) -> Result<i64, String> {
    let token = clean_token(bot_token)?;
    let chat = chat_id.trim();
    if chat.is_empty() {
        return Err("Укажите ID чата или пользователя Telegram.".to_string());
    }
    let client = build_client(20)?;
    let url = format!("https://api.telegram.org/bot{token}/sendMessage");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({
            "chat_id": chat,
            "text": text,
            "disable_web_page_preview": true
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка отправки в Telegram: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ sendMessage: {e}"))?;
    let result = check_telegram_json(&json, "sendMessage")?;
    Ok(result.get("message_id").and_then(|v| v.as_i64()).unwrap_or(0))
}

pub async fn send_document(
    bot_token: &str,
    chat_id: &str,
    filename: &str,
    content: &str,
    caption: Option<&str>,
) -> Result<i64, String> {
    let token = clean_token(bot_token)?;
    let chat = chat_id.trim();
    if chat.is_empty() {
        return Err("Укажите ID чата или пользователя Telegram.".to_string());
    }
    let safe_name: String = filename
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let final_name = if safe_name.is_empty() {
        "digest.md".to_string()
    } else {
        safe_name
    };

    let boundary = format!("----mwaiTelegramBoundary{}", uuid::Uuid::new_v4().simple());
    let mut body: Vec<u8> = Vec::new();

    // chat_id field
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"chat_id\"\r\n\r\n");
    body.extend_from_slice(chat.as_bytes());
    body.extend_from_slice(b"\r\n");

    // optional caption field
    if let Some(cap) = caption.map(str::trim).filter(|s| !s.is_empty()) {
        let clipped: String = cap.chars().take(1000).collect();
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(b"Content-Disposition: form-data; name=\"caption\"\r\n\r\n");
        body.extend_from_slice(clipped.as_bytes());
        body.extend_from_slice(b"\r\n");
    }

    // document file field
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"document\"; filename=\"{final_name}\"\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(b"Content-Type: text/markdown; charset=utf-8\r\n\r\n");
    body.extend_from_slice(content.as_bytes());
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let client = build_client(30)?;
    let url = format!("https://api.telegram.org/bot{token}/sendDocument");
    let resp = client
        .post(&url)
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Ошибка отправки файла в Telegram: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ sendDocument: {e}"))?;
    let result = check_telegram_json(&json, "sendDocument")?;
    Ok(result.get("message_id").and_then(|v| v.as_i64()).unwrap_or(0))
}

/// Serverless outbound long-polling via `getUpdates`: works behind NAT without any external server.
pub async fn poll_updates(
    bot_token: &str,
    offset: Option<i64>,
    timeout_secs: Option<u64>,
) -> Result<TelegramPollResult, String> {
    let token = clean_token(bot_token)?;
    let poll_timeout = timeout_secs.unwrap_or(0).min(25);
    let client = build_client(poll_timeout + 12)?;
    let url = format!("https://api.telegram.org/bot{token}/getUpdates");
    let mut payload = serde_json::json!({
        "timeout": poll_timeout,
        "allowed_updates": ["message"]
    });
    if let Some(off) = offset {
        payload["offset"] = serde_json::json!(off);
    }

    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Ошибка опроса Telegram getUpdates: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ getUpdates: {e}"))?;
    let result = check_telegram_json(&json, "getUpdates")?;

    let mut next_offset = offset.unwrap_or(0);
    let mut messages = Vec::new();
    if let Some(arr) = result.as_array() {
        for item in arr {
            let update_id = item.get("update_id").and_then(|v| v.as_i64()).unwrap_or(0);
            if update_id >= next_offset {
                next_offset = update_id + 1;
            }
            let Some(msg) = item.get("message") else {
                continue;
            };
            let Some(text) = msg.get("text").and_then(|v| v.as_str()) else {
                continue;
            };
            let chat_id = msg
                .get("chat")
                .and_then(|c| c.get("id"))
                .and_then(|v| v.as_i64())
                .map(|n| n.to_string())
                .unwrap_or_default();
            if chat_id.is_empty() {
                continue;
            }
            let from_id = msg
                .get("from")
                .and_then(|f| f.get("id"))
                .and_then(|v| v.as_i64())
                .map(|n| n.to_string());
            let from_name = msg.get("from").and_then(|f| {
                f.get("username")
                    .and_then(|v| v.as_str())
                    .map(|u| format!("@{u}"))
                    .or_else(|| f.get("first_name").and_then(|v| v.as_str()).map(ToString::to_string))
            });
            let message_id = msg.get("message_id").and_then(|v| v.as_i64()).unwrap_or(0);
            let date_unix = msg.get("date").and_then(|v| v.as_i64()).unwrap_or(0);
            messages.push(TelegramIncomingMessage {
                update_id,
                message_id,
                chat_id,
                from_id,
                from_name,
                text: text.to_string(),
                date_unix,
            });
        }
    }

    Ok(TelegramPollResult {
        next_offset,
        messages,
    })
}
