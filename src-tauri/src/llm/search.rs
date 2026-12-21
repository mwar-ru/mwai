use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebSearchHit {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebSearchResponse {
    pub query: String,
    pub engine: String,
    pub hits: Vec<WebSearchHit>,
}

fn decode_html_entities(raw: &str) -> String {
    raw.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

fn strip_html_tags(raw: &str) -> String {
    let re = Regex::new(r"<[^>]+>").unwrap();
    let stripped = re.replace_all(raw, " ");
    let decoded = decode_html_entities(&stripped);
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn percent_encode_query(q: &str) -> String {
    let mut out = String::with_capacity(q.len() * 2);
    for b in q.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(s) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(s, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn unwrap_ddg_url(href: &str) -> String {
    let decoded_amp = decode_html_entities(href.trim());
    if let Some(pos) = decoded_amp.find("uddg=") {
        let rest = &decoded_amp[pos + 5..];
        let encoded = rest.split('&').next().unwrap_or(rest);
        let unwrapped = percent_decode(encoded);
        if unwrapped.starts_with("http://") || unwrapped.starts_with("https://") {
            return unwrapped;
        }
    }
    if decoded_amp.starts_with("//") {
        return format!("https:{decoded_amp}");
    }
    decoded_amp
}

fn parse_ddg_html_hits(html: &str, max_results: usize) -> Vec<WebSearchHit> {
    let link_re = Regex::new(
        r#"(?is)<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>"#,
    )
    .unwrap();
    let snippet_re = Regex::new(
        r#"(?is)<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</(?:a|div)>"#,
    )
    .unwrap();

    let snippets: Vec<String> = snippet_re
        .captures_iter(html)
        .filter_map(|c| c.get(1).map(|m| strip_html_tags(m.as_str())))
        .collect();

    let mut hits = Vec::new();
    for (idx, cap) in link_re.captures_iter(html).enumerate() {
        if hits.len() >= max_results {
            break;
        }
        let href = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        let title = cap
            .get(2)
            .map(|m| strip_html_tags(m.as_str()))
            .unwrap_or_default();
        let url = unwrap_ddg_url(href);
        if title.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
            continue;
        }
        let snippet = snippets.get(idx).cloned().unwrap_or_default();
        hits.push(WebSearchHit {
            title,
            url,
            snippet,
        });
    }
    hits
}

fn is_ddg_bot_challenge(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    lower.contains("anomaly-modal")
        || lower.contains("bots use duckduckgo")
        || lower.contains("challenge-form")
        || lower.contains("captcha")
}

fn parse_ddg_lite_hits(html: &str, max_results: usize) -> Vec<WebSearchHit> {
    let link_re = Regex::new(
        r#"(?is)<a[^>]*class=['"][^'"]*result-link[^'"]*['"][^>]*href=['"]([^'"]+)['"][^>]*>(.*?)</a>"#,
    )
    .unwrap();
    let snippet_re = Regex::new(
        r#"(?is)<td[^>]*class=['"][^'"]*result-snippet[^'"]*['"][^>]*>(.*?)</td>"#,
    )
    .unwrap();

    let snippets: Vec<String> = snippet_re
        .captures_iter(html)
        .filter_map(|c| c.get(1).map(|m| strip_html_tags(m.as_str())))
        .collect();

    let mut hits = Vec::new();
    for (idx, cap) in link_re.captures_iter(html).enumerate() {
        if hits.len() >= max_results {
            break;
        }
        let href = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        let title = cap
            .get(2)
            .map(|m| strip_html_tags(m.as_str()))
            .unwrap_or_default();
        let url = unwrap_ddg_url(href);
        if title.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
            continue;
        }
        let snippet = snippets.get(idx).cloned().unwrap_or_default();
        hits.push(WebSearchHit {
            title,
            url,
            snippet,
        });
    }
    hits
}

fn has_cyrillic(s: &str) -> bool {
    s.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c))
}

async fn search_wikipedia_fallback(
    client: &Client,
    query: &str,
    encoded: &str,
    limit: usize,
) -> Vec<WebSearchHit> {
    let host = if has_cyrillic(query) {
        "ru.wikipedia.org"
    } else {
        "en.wikipedia.org"
    };
    let url = format!(
        "https://{host}/w/api.php?action=query&list=search&srsearch={encoded}&utf8=1&format=json&srlimit={limit}"
    );
    let Ok(resp) = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(json) = resp.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let mut hits = Vec::new();
    if let Some(items) = json.pointer("/query/search").and_then(|v| v.as_array()) {
        for item in items.iter().take(limit) {
            let Some(title) = item.get("title").and_then(|v| v.as_str()) else {
                continue;
            };
            let snippet = item
                .get("snippet")
                .and_then(|v| v.as_str())
                .map(strip_html_tags)
                .unwrap_or_default();
            let page_url = format!(
                "https://{host}/wiki/{}",
                percent_encode_query(&title.replace(' ', "_"))
            );
            hits.push(WebSearchHit {
                title: title.to_string(),
                url: page_url,
                snippet,
            });
        }
    }
    hits
}

pub async fn search_web_live(
    query: &str,
    max_results: usize,
) -> Result<WebSearchResponse, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Поисковый запрос не может быть пустым".to_string());
    }
    let limit = max_results.clamp(1, 10);
    let encoded = percent_encode_query(trimmed);
    let mut saw_bot_challenge = false;
    let mut last_network_err: Option<String> = None;

    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36")
        .build()
        .map_err(|e| format!("Не удалось создать HTTP-клиент поиска: {e}"))?;

    // 1. Primary: DuckDuckGo HTML POST (avoids many GET query blocks)
    match client
        .post("https://html.duckduckgo.com/html/")
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(format!("q={encoded}&kl=wt-wt"))
        .send()
        .await
    {
        Ok(resp) => {
            if resp.status().is_success() {
                if let Ok(body) = resp.text().await {
                    if is_ddg_bot_challenge(&body) {
                        saw_bot_challenge = true;
                    } else {
                        let hits = parse_ddg_html_hits(&body, limit);
                        if !hits.is_empty() {
                            return Ok(WebSearchResponse {
                                query: trimmed.to_string(),
                                engine: "DuckDuckGo".to_string(),
                                hits,
                            });
                        }
                    }
                }
            } else {
                last_network_err = Some(format!("DDG HTML POST вернул HTTP {}", resp.status()));
            }
        }
        Err(e) => last_network_err = Some(format!("DDG HTML POST: {e}")),
    }

    // 2. Secondary: DuckDuckGo Lite (lightweight table markup, different rate limit pool)
    match client
        .post("https://lite.duckduckgo.com/lite/")
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(format!("q={encoded}"))
        .send()
        .await
    {
        Ok(resp) => {
            if resp.status().is_success() {
                if let Ok(body) = resp.text().await {
                    if is_ddg_bot_challenge(&body) {
                        saw_bot_challenge = true;
                    } else {
                        let hits = parse_ddg_lite_hits(&body, limit);
                        if !hits.is_empty() {
                            return Ok(WebSearchResponse {
                                query: trimmed.to_string(),
                                engine: "DuckDuckGo Lite".to_string(),
                                hits,
                            });
                        }
                    }
                }
            }
        }
        Err(e) => {
            if last_network_err.is_none() {
                last_network_err = Some(format!("DDG Lite: {e}"));
            }
        }
    }

    // 3. Tertiary: DuckDuckGo HTML GET
    let html_url = format!("https://html.duckduckgo.com/html/?q={encoded}");
    if let Ok(resp) = client
        .get(&html_url)
        .header("Accept", "text/html,application/xhtml+xml")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                if is_ddg_bot_challenge(&body) {
                    saw_bot_challenge = true;
                } else {
                    let hits = parse_ddg_html_hits(&body, limit);
                    if !hits.is_empty() {
                        return Ok(WebSearchResponse {
                            query: trimmed.to_string(),
                            engine: "DuckDuckGo".to_string(),
                            hits,
                        });
                    }
                }
            }
        }
    }

    // 4. Fallback: DuckDuckGo Instant Answer JSON API
    let ia_url = format!("https://api.duckduckgo.com/?q={encoded}&format=json&no_html=1&skip_disambig=1");
    let mut hits = Vec::new();
    if let Ok(resp) = client
        .get(&ia_url)
        .header("Accept", "application/json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let (Some(text), Some(url)) = (
                    json.get("AbstractText").and_then(|v| v.as_str()).filter(|s| !s.is_empty()),
                    json.get("AbstractURL").and_then(|v| v.as_str()).filter(|s| !s.is_empty()),
                ) {
                    let heading = json
                        .get("Heading")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(trimmed);
                    hits.push(WebSearchHit {
                        title: heading.to_string(),
                        url: url.to_string(),
                        snippet: text.to_string(),
                    });
                }

                if let Some(related) = json.get("RelatedTopics").and_then(|v| v.as_array()) {
                    for item in related {
                        if hits.len() >= limit {
                            break;
                        }
                        if let (Some(text), Some(url)) = (
                            item.get("Text").and_then(|v| v.as_str()),
                            item.get("FirstURL").and_then(|v| v.as_str()),
                        ) {
                            let title = text.split(" - ").next().unwrap_or(text).trim().to_string();
                            hits.push(WebSearchHit {
                                title,
                                url: url.to_string(),
                                snippet: text.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    if !hits.is_empty() {
        return Ok(WebSearchResponse {
            query: trimmed.to_string(),
            engine: "DuckDuckGo Instant".to_string(),
            hits,
        });
    }

    // 5. Fallback: Wikipedia Open Search API (reliable, keyless)
    let wiki_hits = search_wikipedia_fallback(&client, trimmed, &encoded, limit).await;
    if !wiki_hits.is_empty() {
        return Ok(WebSearchResponse {
            query: trimmed.to_string(),
            engine: if has_cyrillic(trimmed) {
                "Wikipedia (RU)"
            } else {
                "Wikipedia (EN)"
            }
            .to_string(),
            hits: wiki_hits,
        });
    }

    if saw_bot_challenge {
        return Err(
            "DuckDuckGo временно ограничил автоматические запросы (CAPTCHA / anti-bot) с вашего IP или VPN/прокси. Попробуйте позже или отключите VPN для поиска."
                .to_string(),
        );
    }

    if let Some(err) = last_network_err {
        return Err(format!("Ошибка сетевого поиска: {err}"));
    }

    Ok(WebSearchResponse {
        query: trimmed.to_string(),
        engine: "DuckDuckGo".to_string(),
        hits: Vec::new(),
    })
}
