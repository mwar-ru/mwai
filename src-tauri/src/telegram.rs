use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
pub struct TelegramBotInfo {
    pub id: i64,
    pub username: String,
    pub first_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelegramBotCommandDef {
    pub command: String,
    pub description: String,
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
    pub callback_query_id: Option<String>,
    pub is_callback: bool,
    pub update_kind: String,
    pub reply_to_message_id: Option<i64>,
    pub reply_to_text: Option<String>,
    pub callback_message_text: Option<String>,
    pub raw_json: Option<String>,
    pub voice_file_id: Option<String>,
    pub voice_mime_type: Option<String>,
    pub voice_duration_secs: Option<i64>,
    pub voice_file_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelegramDownloadedFile {
    pub file_name: String,
    pub mime_type: String,
    pub base64: String,
    pub size_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelegramPollResult {
    pub next_offset: i64,
    pub messages: Vec<TelegramIncomingMessage>,
}

#[derive(Debug, Clone, Serialize)]
pub struct HttpWebhookResponse {
    pub status: u16,
    pub ok: bool,
    pub body: String,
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

pub async fn set_my_commands(
    bot_token: &str,
    commands: Vec<TelegramBotCommandDef>,
) -> Result<String, String> {
    let token = clean_token(bot_token)?;
    let client = build_client(15)?;
    let cleaned: Vec<TelegramBotCommandDef> = commands
        .into_iter()
        .filter_map(|c| {
            let cmd = c.command.trim().trim_start_matches('/').to_ascii_lowercase();
            let desc = c.description.trim().chars().take(250).collect::<String>();
            if cmd.is_empty() || desc.is_empty() {
                None
            } else {
                Some(TelegramBotCommandDef {
                    command: cmd,
                    description: desc,
                })
            }
        })
        .take(100)
        .collect();

    let url = format!("https://api.telegram.org/bot{token}/setMyCommands");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({ "commands": cleaned }))
        .send()
        .await
        .map_err(|e| format!("Ошибка setMyCommands: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ setMyCommands: {e}"))?;
    check_telegram_json(&json, "setMyCommands")?;

    let menu_url = format!("https://api.telegram.org/bot{token}/setChatMenuButton");
    let _ = client
        .post(&menu_url)
        .json(&serde_json::json!({ "menu_button": { "type": "commands" } }))
        .send()
        .await;

    Ok(format!("В Telegram добавлены команды меню ({}).", cleaned.len()))
}

pub async fn send_message(
    bot_token: &str,
    chat_id: &str,
    text: &str,
    reply_markup: Option<Value>,
    parse_mode: Option<&str>,
) -> Result<i64, String> {
    let token = clean_token(bot_token)?;
    let chat = chat_id.trim();
    if chat.is_empty() {
        return Err("Укажите ID чата или пользователя Telegram.".to_string());
    }
    let client = build_client(20)?;
    let url = format!("https://api.telegram.org/bot{token}/sendMessage");
    let mut payload = serde_json::json!({
        "chat_id": chat,
        "text": text,
        "disable_web_page_preview": true
    });
    if let Some(mode) = parse_mode.map(str::trim).filter(|s| !s.is_empty()) {
        payload["parse_mode"] = serde_json::json!(mode);
    }
    if let Some(markup) = reply_markup {
        if !markup.is_null() {
            payload["reply_markup"] = markup;
        }
    }
    let resp = client
        .post(&url)
        .json(&payload)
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

pub async fn edit_message_text(
    bot_token: &str,
    chat_id: &str,
    message_id: i64,
    text: &str,
    reply_markup: Option<Value>,
) -> Result<(), String> {
    let token = clean_token(bot_token)?;
    let chat = chat_id.trim();
    if chat.is_empty() || message_id <= 0 {
        return Err("Некорректные chat_id/message_id для обновления сообщения.".to_string());
    }
    let client = build_client(20)?;
    let url = format!("https://api.telegram.org/bot{token}/editMessageText");
    let mut payload = serde_json::json!({
        "chat_id": chat,
        "message_id": message_id,
        "text": text,
        "disable_web_page_preview": true
    });
    if let Some(markup) = reply_markup {
        if !markup.is_null() {
            payload["reply_markup"] = markup;
        }
    }
    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Ошибка editMessageText в Telegram: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ editMessageText: {e}"))?;
    if json.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        return Ok(());
    }
    let desc = json
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if desc.to_ascii_lowercase().contains("message is not modified") {
        return Ok(());
    }
    check_telegram_json(&json, "editMessageText")?;
    Ok(())
}

pub async fn answer_callback_query(
    bot_token: &str,
    callback_query_id: &str,
    text: Option<&str>,
) -> Result<(), String> {
    let token = clean_token(bot_token)?;
    let cq_id = callback_query_id.trim();
    if cq_id.is_empty() {
        return Ok(());
    }
    let client = build_client(12)?;
    let url = format!("https://api.telegram.org/bot{token}/answerCallbackQuery");
    let mut payload = serde_json::json!({
        "callback_query_id": cq_id
    });
    if let Some(note) = text.map(str::trim).filter(|s| !s.is_empty()) {
        payload["text"] = serde_json::json!(note.chars().take(190).collect::<String>());
    }
    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Ошибка answerCallbackQuery: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ answerCallbackQuery: {e}"))?;
    let _ = check_telegram_json(&json, "answerCallbackQuery");
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
pub struct TelegramDocumentUpload {
    pub filename: String,
    pub content: String,
    pub caption: Option<String>,
}

fn sanitize_md_filename(filename: &str, fallback: &str) -> String {
    let safe_name: String = filename
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe_name.is_empty() {
        fallback.to_string()
    } else {
        safe_name
    }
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
    let final_name = sanitize_md_filename(filename, "digest.md");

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

/// Sends 2..=10 markdown documents as a single grouped Telegram message via `sendMediaGroup`.
pub async fn send_documents_group(
    bot_token: &str,
    chat_id: &str,
    documents: &[TelegramDocumentUpload],
) -> Result<Vec<i64>, String> {
    if documents.is_empty() {
        return Ok(Vec::new());
    }
    if documents.len() == 1 {
        let doc = &documents[0];
        let msg_id = send_document(
            bot_token,
            chat_id,
            &doc.filename,
            &doc.content,
            doc.caption.as_deref(),
        )
        .await?;
        return Ok(vec![msg_id]);
    }

    let token = clean_token(bot_token)?;
    let chat = chat_id.trim();
    if chat.is_empty() {
        return Err("Укажите ID чата или пользователя Telegram.".to_string());
    }

    let limited = &documents[..documents.len().min(10)];
    let mut media_items: Vec<Value> = Vec::with_capacity(limited.len());
    for (idx, doc) in limited.iter().enumerate() {
        let attach_name = format!("file{idx}");
        let mut item = serde_json::json!({
            "type": "document",
            "media": format!("attach://{attach_name}"),
        });
        if let Some(cap) = doc.caption.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let clipped: String = cap.chars().take(1000).collect();
            item["caption"] = Value::String(clipped);
        }
        media_items.push(item);
    }
    let media_json = serde_json::to_string(&media_items)
        .map_err(|e| format!("Ошибка сериализации media для sendMediaGroup: {e}"))?;

    let boundary = format!("----mwaiTelegramMediaGroup{}", uuid::Uuid::new_v4().simple());
    let mut body: Vec<u8> = Vec::new();

    // chat_id field
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"chat_id\"\r\n\r\n");
    body.extend_from_slice(chat.as_bytes());
    body.extend_from_slice(b"\r\n");

    // media JSON field
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"media\"\r\n\r\n");
    body.extend_from_slice(media_json.as_bytes());
    body.extend_from_slice(b"\r\n");

    // attached document parts
    for (idx, doc) in limited.iter().enumerate() {
        let fallback_name = format!("digest-{}.md", idx + 1);
        let final_name = sanitize_md_filename(&doc.filename, &fallback_name);
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(
            format!(
                "Content-Disposition: form-data; name=\"file{idx}\"; filename=\"{final_name}\"\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(b"Content-Type: text/markdown; charset=utf-8\r\n\r\n");
        body.extend_from_slice(doc.content.as_bytes());
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());

    let client = build_client(45)?;
    let url = format!("https://api.telegram.org/bot{token}/sendMediaGroup");
    let resp = client
        .post(&url)
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Ошибка отправки группы файлов в Telegram: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ sendMediaGroup: {e}"))?;
    let result = check_telegram_json(&json, "sendMediaGroup")?;
    let ids = result
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("message_id").and_then(|v| v.as_i64()))
                .collect::<Vec<i64>>()
        })
        .unwrap_or_default();
    Ok(ids)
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
        "allowed_updates": ["message", "callback_query"]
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
            if let Some(cb) = item.get("callback_query") {
                let cq_id = cb
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                let Some(data) = cb.get("data").and_then(|v| v.as_str()) else {
                    continue;
                };
                let msg = cb.get("message");
                let chat_id = msg
                    .and_then(|m| m.get("chat"))
                    .and_then(|c| c.get("id"))
                    .and_then(|v| v.as_i64())
                    .or_else(|| cb.get("from").and_then(|f| f.get("id")).and_then(|v| v.as_i64()))
                    .map(|n| n.to_string())
                    .unwrap_or_default();
                if chat_id.is_empty() {
                    continue;
                }
                let from_id = cb
                    .get("from")
                    .and_then(|f| f.get("id"))
                    .and_then(|v| v.as_i64())
                    .map(|n| n.to_string());
                let from_name = cb.get("from").and_then(|f| {
                    f.get("username")
                        .and_then(|v| v.as_str())
                        .map(|u| format!("@{u}"))
                        .or_else(|| {
                            f.get("first_name")
                                .and_then(|v| v.as_str())
                                .map(ToString::to_string)
                        })
                });
                let message_id = msg
                    .and_then(|m| m.get("message_id"))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let date_unix = msg
                    .and_then(|m| m.get("date"))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let callback_message_text = msg.and_then(|m| {
                    m.get("text")
                        .or_else(|| m.get("caption"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.chars().take(1200).collect::<String>())
                });
                let raw_json = serde_json::to_string_pretty(item)
                    .ok()
                    .map(|s| s.chars().take(4000).collect::<String>());
                messages.push(TelegramIncomingMessage {
                    update_id,
                    message_id,
                    chat_id,
                    from_id,
                    from_name,
                    text: data.to_string(),
                    date_unix,
                    callback_query_id: cq_id,
                    is_callback: true,
                    update_kind: "callback_query".to_string(),
                    reply_to_message_id: None,
                    reply_to_text: None,
                    callback_message_text,
                    raw_json,
                    voice_file_id: None,
                    voice_mime_type: None,
                    voice_duration_secs: None,
                    voice_file_name: None,
                });
                continue;
            }
            let Some(msg) = item.get("message") else {
                continue;
            };
            let message_id = msg.get("message_id").and_then(|v| v.as_i64()).unwrap_or(0);
            let text_opt = msg
                .get("text")
                .or_else(|| msg.get("caption"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let (voice_file_id, voice_mime_type, voice_duration_secs, voice_file_name) =
                if let Some(voice) = msg.get("voice") {
                    let fid = voice.get("file_id").and_then(|v| v.as_str()).map(ToString::to_string);
                    let mime = voice
                        .get("mime_type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("audio/ogg")
                        .to_string();
                    let dur = voice.get("duration").and_then(|v| v.as_i64());
                    let ext = if mime.contains("mp4") || mime.contains("m4a") {
                        "m4a"
                    } else if mime.contains("mpeg") || mime.contains("mp3") {
                        "mp3"
                    } else if mime.contains("wav") {
                        "wav"
                    } else {
                        "ogg"
                    };
                    (
                        fid,
                        Some(mime),
                        dur,
                        Some(format!("telegram-voice-{message_id}.{ext}")),
                    )
                } else if let Some(audio) = msg.get("audio") {
                    let fid = audio.get("file_id").and_then(|v| v.as_str()).map(ToString::to_string);
                    let mime = audio
                        .get("mime_type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("audio/mpeg")
                        .to_string();
                    let dur = audio.get("duration").and_then(|v| v.as_i64());
                    let fname = audio
                        .get("file_name")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string)
                        .unwrap_or_else(|| format!("telegram-audio-{message_id}.mp3"));
                    (fid, Some(mime), dur, Some(fname))
                } else if let Some(vnote) = msg.get("video_note") {
                    let fid = vnote.get("file_id").and_then(|v| v.as_str()).map(ToString::to_string);
                    let dur = vnote.get("duration").and_then(|v| v.as_i64());
                    (
                        fid,
                        Some("video/mp4".to_string()),
                        dur,
                        Some(format!("telegram-videonote-{message_id}.mp4")),
                    )
                } else {
                    (None, None, None, None)
                };

            if text_opt.is_none() && voice_file_id.is_none() {
                continue;
            }
            let text = text_opt.unwrap_or_default();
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
            let date_unix = msg.get("date").and_then(|v| v.as_i64()).unwrap_or(0);
            let reply_msg = msg.get("reply_to_message");
            let reply_to_message_id = reply_msg
                .and_then(|m| m.get("message_id"))
                .and_then(|v| v.as_i64());
            let reply_to_text = reply_msg.and_then(|m| {
                m.get("text")
                    .or_else(|| m.get("caption"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(1200).collect::<String>())
            });
            let raw_json = serde_json::to_string_pretty(item)
                .ok()
                .map(|s| s.chars().take(4000).collect::<String>());
            let update_kind = if voice_file_id.is_some() {
                "voice".to_string()
            } else {
                "message".to_string()
            };
            messages.push(TelegramIncomingMessage {
                update_id,
                message_id,
                chat_id,
                from_id,
                from_name,
                text,
                date_unix,
                callback_query_id: None,
                is_callback: false,
                update_kind,
                reply_to_message_id,
                reply_to_text,
                callback_message_text: None,
                raw_json,
                voice_file_id,
                voice_mime_type,
                voice_duration_secs,
                voice_file_name,
            });
        }
    }

    Ok(TelegramPollResult {
        next_offset,
        messages,
    })
}

/// Downloads a Telegram file (voice note, audio attachment, etc.) via `getFile` and returns it as base64.
pub async fn download_file_base64(
    bot_token: &str,
    file_id: &str,
) -> Result<TelegramDownloadedFile, String> {
    use base64::Engine as _;
    let token = clean_token(bot_token)?;
    let fid = file_id.trim();
    if fid.is_empty() {
        return Err("Пустой file_id для скачивания файла из Telegram.".to_string());
    }
    let client = build_client(45)?;
    let get_file_url = format!("https://api.telegram.org/bot{token}/getFile");
    let resp = client
        .post(&get_file_url)
        .json(&serde_json::json!({ "file_id": fid }))
        .send()
        .await
        .map_err(|e| format!("Ошибка Telegram getFile: {e}"))?;
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ Telegram getFile: {e}"))?;
    let result = check_telegram_json(&json, "getFile")?;
    let file_path = result
        .get("file_path")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Telegram getFile не вернул file_path.".to_string())?;

    let download_url = format!("https://api.telegram.org/file/bot{token}/{file_path}");
    let file_resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания файла из Telegram: {e}"))?;
    if !file_resp.status().is_success() {
        return Err(format!(
            "Telegram вернул HTTP {} при скачивании файла.",
            file_resp.status()
        ));
    }
    let bytes = file_resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения файла из Telegram: {e}"))?;
    const MAX_BYTES: usize = 25 * 1024 * 1024;
    if bytes.len() > MAX_BYTES {
        return Err("Аудиофайл из Telegram превышает лимит 25 МБ.".to_string());
    }
    let file_name = std::path::Path::new(file_path)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("telegram-voice.ogg")
        .to_string();
    let lower = file_name.to_ascii_lowercase();
    let mime_type = if lower.ends_with(".ogg") || lower.ends_with(".oga") || lower.ends_with(".opus") {
        "audio/ogg"
    } else if lower.ends_with(".mp3") {
        "audio/mpeg"
    } else if lower.ends_with(".m4a") {
        "audio/mp4"
    } else if lower.ends_with(".wav") {
        "audio/wav"
    } else if lower.ends_with(".mp4") {
        "video/mp4"
    } else {
        "application/octet-stream"
    }
    .to_string();
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(TelegramDownloadedFile {
        file_name,
        mime_type,
        base64: encoded,
        size_bytes: bytes.len(),
    })
}

/// Outbound HTTP request helper for generic webhooks, reply polling, and `tgcloud` relay endpoints.
pub async fn http_webhook_request(
    url: &str,
    method: Option<&str>,
    body: Option<&str>,
    auth_header_name: Option<&str>,
    auth_header_value: Option<&str>,
    timeout_secs: Option<u64>,
) -> Result<HttpWebhookResponse, String> {
    let target = url.trim();
    if !(target.starts_with("https://") || target.starts_with("http://")) {
        return Err("Поддерживаются только URL с протоколом http:// или https://.".to_string());
    }
    let timeout = timeout_secs.unwrap_or(15).clamp(2, 60);
    let client = build_client(timeout)?;
    let verb = method.unwrap_or("POST").trim().to_ascii_uppercase();
    let mut req = match verb.as_str() {
        "GET" => client.get(target),
        "PUT" => client.put(target),
        _ => client.post(target),
    };
    if let (Some(h_name), Some(h_val)) = (
        auth_header_name.map(str::trim).filter(|s| !s.is_empty()),
        auth_header_value.map(str::trim).filter(|s| !s.is_empty()),
    ) {
        req = req.header(h_name, h_val);
    }
    if let Some(payload) = body {
        if verb != "GET" {
            req = req
                .header("Content-Type", "application/json; charset=utf-8")
                .body(payload.to_string());
        }
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Ошибка HTTP-запроса webhook/relay: {e}"))?;
    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let text = resp
        .text()
        .await
        .unwrap_or_default()
        .chars()
        .take(32000)
        .collect::<String>();
    Ok(HttpWebhookResponse {
        status,
        ok,
        body: text,
    })
}
