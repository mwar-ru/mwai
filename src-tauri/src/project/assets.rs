use crate::project::resolve_sandboxed_path;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

const MAX_TEXT_PREVIEW_BYTES: u64 = 512 * 1024;
const MAX_SVG_PREVIEW_BYTES: u64 = 2 * 1024 * 1024;
const MAX_BINARY_ASSET_BYTES: u64 = 15 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectFilePreviewPayload {
    pub kind: String, // "text" | "svg" | "image" | "audio"
    pub mime_type: String,
    pub size_bytes: u64,
    pub text: Option<String>,
    pub data_url: Option<String>,
}

fn classify_ext(path: &Path) -> (&'static str, &'static str) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "svg" => ("svg", "image/svg+xml"),
        "png" => ("image", "image/png"),
        "ico" => ("image", "image/x-icon"),
        "jpg" | "jpeg" => ("image", "image/jpeg"),
        "webp" => ("image", "image/webp"),
        "gif" => ("image", "image/gif"),
        "bmp" => ("image", "image/bmp"),
        "avif" => ("image", "image/avif"),
        "wav" => ("audio", "audio/wav"),
        "mp3" => ("audio", "audio/mpeg"),
        "ogg" => ("audio", "audio/ogg"),
        "flac" => ("audio", "audio/flac"),
        "m4a" => ("audio", "audio/mp4"),
        "webm" => ("audio", "audio/webm"),
        _ => ("text", "text/plain;charset=utf-8"),
    }
}

fn strip_ascii_ci_tag_block(input: &str, tag_name: &str) -> String {
    let open_pat = format!("<{tag_name}");
    let close_pat = format!("</{tag_name}>");
    let mut out = String::with_capacity(input.len());
    let mut rest = input;

    while let Some(pos) = rest.to_ascii_lowercase().find(&open_pat) {
        let after_name = pos + open_pat.len();
        let valid_boundary = rest
            .as_bytes()
            .get(after_name)
            .map(|b| b.is_ascii_whitespace() || *b == b'>' || *b == b'/')
            .unwrap_or(false);
        if !valid_boundary {
            out.push_str(&rest[..after_name]);
            rest = &rest[after_name..];
            continue;
        }
        out.push_str(&rest[..pos]);
        let tail = &rest[pos..];
        let tail_lower = tail.to_ascii_lowercase();
        let gt_pos = match tail.find('>') {
            Some(g) => g,
            None => return out,
        };
        let opening = &tail[..gt_pos];
        if opening.trim_end().ends_with('/') {
            rest = &tail[gt_pos + 1..];
            continue;
        }
        if let Some(close_rel) = tail_lower[gt_pos + 1..].find(&close_pat) {
            rest = &tail[gt_pos + 1 + close_rel + close_pat.len()..];
        } else {
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn strip_inline_event_attrs_in_tag(tag: &str) -> String {
    let mut out = String::with_capacity(tag.len());
    let bytes = tag.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_whitespace() {
            let ws_start = i;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            let attr_start = i;
            if i + 2 < bytes.len()
                && bytes[i].eq_ignore_ascii_case(&b'o')
                && bytes[i + 1].eq_ignore_ascii_case(&b'n')
                && bytes[i + 2].is_ascii_alphabetic()
            {
                let mut j = i + 2;
                while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                    j += 1;
                }
                let mut k = j;
                while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                    k += 1;
                }
                if k < bytes.len() && bytes[k] == b'=' {
                    k += 1;
                    while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                        k += 1;
                    }
                    if k < bytes.len() && (bytes[k] == b'"' || bytes[k] == b'\'') {
                        let q = bytes[k];
                        k += 1;
                        while k < bytes.len() && bytes[k] != q {
                            k += 1;
                        }
                        if k < bytes.len() {
                            k += 1;
                        }
                    } else {
                        while k < bytes.len()
                            && !bytes[k].is_ascii_whitespace()
                            && bytes[k] != b'>'
                            && bytes[k] != b'/'
                        {
                            k += 1;
                        }
                    }
                    i = k;
                    continue;
                }
            }
            out.push_str(&tag[ws_start..attr_start]);
            continue;
        }
        let ch = tag[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn sanitize_svg_for_data_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    let svg_start = lower.find("<svg")?;
    let after_svg = svg_start + 4;
    let valid_svg_tag = trimmed
        .as_bytes()
        .get(after_svg)
        .map(|b| b.is_ascii_whitespace() || *b == b'>' || *b == b'/')
        .unwrap_or(false);
    if !valid_svg_tag {
        return None;
    }
    let mut svg = strip_ascii_ci_tag_block(&trimmed[svg_start..], "script");
    // Strip case-insensitive javascript: URIs
    loop {
        let l = svg.to_ascii_lowercase();
        if let Some(idx) = l.find("javascript:") {
            svg.replace_range(idx..idx + "javascript:".len(), "");
        } else {
            break;
        }
    }
    // Strip inline on*= handlers inside tags and ensure xmlns on root <svg>
    let mut cleaned = String::with_capacity(svg.len() + 36);
    let mut pos = 0;
    let mut is_first_tag = true;
    while let Some(lt_rel) = svg[pos..].find('<') {
        let lt = pos + lt_rel;
        cleaned.push_str(&svg[pos..lt]);
        if let Some(gt_rel) = svg[lt..].find('>') {
            let gt = lt + gt_rel;
            let raw_tag = &svg[lt..=gt];
            let mut safe_tag = if raw_tag.starts_with("</") || raw_tag.starts_with("<!--") {
                raw_tag.to_string()
            } else {
                strip_inline_event_attrs_in_tag(raw_tag)
            };
            if is_first_tag && safe_tag.to_ascii_lowercase().starts_with("<svg") {
                is_first_tag = false;
                if !safe_tag.to_ascii_lowercase().contains("xmlns=") {
                    if let Some(insert_at) = safe_tag.to_ascii_lowercase().find("<svg").map(|x| x + 4) {
                        safe_tag.insert_str(insert_at, " xmlns=\"http://www.w3.org/2000/svg\"");
                    }
                }
            }
            cleaned.push_str(&safe_tag);
            pos = gt + 1;
        } else {
            cleaned.push_str(&svg[lt..]);
            pos = svg.len();
            break;
        }
    }
    if pos < svg.len() {
        cleaned.push_str(&svg[pos..]);
    }
    Some(cleaned)
}

fn build_safe_svg_data_url(raw: &str) -> Option<String> {
    let sanitized = sanitize_svg_for_data_url(raw)?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(sanitized.as_bytes());
    Some(format!("data:image/svg+xml;base64,{encoded}"))
}

pub fn read_project_file_preview_sandboxed(
    root_path: &str,
    relative_path: &str,
) -> Result<ProjectFilePreviewPayload, String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    let meta = fs::metadata(&target).map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
    if !meta.is_file() {
        return Err("Указанный путь не является файлом".to_string());
    }
    let size_bytes = meta.len();
    let (kind, mime) = classify_ext(&target);

    match kind {
        "svg" => {
            if size_bytes > MAX_SVG_PREVIEW_BYTES {
                return Err(format!(
                    "SVG-файл слишком большой для предпросмотра ({} КБ > 2048 КБ)",
                    size_bytes / 1024
                ));
            }
            let text =
                fs::read_to_string(&target).map_err(|e| format!("Ошибка чтения SVG: {e}"))?;
            let data_url = build_safe_svg_data_url(&text);
            Ok(ProjectFilePreviewPayload {
                kind: "svg".to_string(),
                mime_type: mime.to_string(),
                size_bytes,
                text: Some(text),
                data_url,
            })
        }
        "image" | "audio" => {
            if size_bytes > MAX_BINARY_ASSET_BYTES {
                return Err(format!(
                    "Медиафайл слишком большой для предпросмотра ({} МБ > 15 МБ)",
                    size_bytes / (1024 * 1024)
                ));
            }
            let bytes = fs::read(&target).map_err(|e| format!("Ошибка чтения медиафайла: {e}"))?;
            let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
            Ok(ProjectFilePreviewPayload {
                kind: kind.to_string(),
                mime_type: mime.to_string(),
                size_bytes,
                text: None,
                data_url: Some(format!("data:{mime};base64,{encoded}")),
            })
        }
        _ => {
            if size_bytes > MAX_TEXT_PREVIEW_BYTES {
                return Err(format!(
                    "Файл слишком большой для предпросмотра ({} КБ > 512 КБ)",
                    size_bytes / 1024
                ));
            }
            let text =
                fs::read_to_string(&target).map_err(|e| format!("Бинарный или нечитаемый файл: {e}"))?;
            Ok(ProjectFilePreviewPayload {
                kind: "text".to_string(),
                mime_type: mime.to_string(),
                size_bytes,
                text: Some(text),
                data_url: None,
            })
        }
    }
}

fn parse_hex_rgba(raw: &str, default: [u8; 4]) -> [u8; 4] {
    let trimmed = raw.trim();
    if trimmed.eq_ignore_ascii_case("transparent") || trimmed.eq_ignore_ascii_case("none") {
        return [0, 0, 0, 0];
    }
    let hex = trimmed.strip_prefix('#').unwrap_or(trimmed);
    let parse_byte = |s: &str| u8::from_str_radix(s, 16).ok();
    match hex.len() {
        3 => {
            let b: Vec<u8> = hex
                .chars()
                .filter_map(|c| c.to_digit(16).map(|d| (d as u8) * 17))
                .collect();
            if b.len() == 3 {
                [b[0], b[1], b[2], 255]
            } else {
                default
            }
        }
        6 => match (
            parse_byte(&hex[0..2]),
            parse_byte(&hex[2..4]),
            parse_byte(&hex[4..6]),
        ) {
            (Some(r), Some(g), Some(b)) => [r, g, b, 255],
            _ => default,
        },
        8 => match (
            parse_byte(&hex[0..2]),
            parse_byte(&hex[2..4]),
            parse_byte(&hex[4..6]),
            parse_byte(&hex[6..8]),
        ) {
            (Some(r), Some(g), Some(b), Some(a)) => [r, g, b, a],
            _ => default,
        },
        _ => default,
    }
}

fn blend_pixel(dst: &mut [u8; 4], src: [u8; 4]) {
    let sa = src[3] as f32 / 255.0;
    if sa <= 0.0 {
        return;
    }
    if sa >= 0.999 {
        *dst = src;
        return;
    }
    let da = dst[3] as f32 / 255.0;
    let out_a = sa + da * (1.0 - sa);
    if out_a <= 0.0001 {
        *dst = [0, 0, 0, 0];
        return;
    }
    for c in 0..3 {
        let val = (src[c] as f32 * sa + dst[c] as f32 * da * (1.0 - sa)) / out_a;
        dst[c] = val.round().clamp(0.0, 255.0) as u8;
    }
    dst[3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
}

fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch.to_ascii_uppercase() {
        'A' => [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        'B' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
        'C' => [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
        'D' => [0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100],
        'E' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
        'F' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
        'G' => [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110],
        'H' => [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        'I' => [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        'J' => [0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100],
        'K' => [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
        'L' => [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
        'M' => [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
        'N' => [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
        'O' | '0' => [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        'P' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
        'Q' => [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
        'R' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
        'S' => [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
        'T' => [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
        'U' => [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        'V' => [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
        'W' => [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
        'X' => [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
        'Y' => [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
        'Z' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
        '1' => [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        '2' => [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
        '3' => [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
        '4' => [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
        '5' => [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
        '6' => [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
        '7' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
        '8' => [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
        '9' => [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
        '+' => [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
        '*' => [0b00000, 0b10101, 0b01110, 0b11111, 0b01110, 0b10101, 0b00000],
        '!' => [0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00000, 0b00100],
        '?' => [0b01110, 0b10001, 0b00010, 0b00100, 0b00100, 0b00000, 0b00100],
        _ => [0b00100, 0b01110, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000],
    }
}

fn render_procedural_rgba(width: u32, height: u32, args: &Value) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let mut buf = vec![0u8; w * h * 4];

    let bg = args
        .get("background")
        .or_else(|| args.get("bg"))
        .and_then(|v| v.as_str())
        .map(|s| parse_hex_rgba(s, [14, 165, 233, 255]))
        .unwrap_or([14, 165, 233, 255]);
    let grad_to = args
        .get("gradient_to")
        .or_else(|| args.get("bg2"))
        .and_then(|v| v.as_str())
        .map(|s| parse_hex_rgba(s, [59, 130, 246, 255]));
    let fg = args
        .get("foreground")
        .or_else(|| args.get("fg"))
        .or_else(|| args.get("accent"))
        .and_then(|v| v.as_str())
        .map(|s| parse_hex_rgba(s, [248, 250, 252, 255]))
        .unwrap_or([248, 250, 252, 255]);
    let shape = args
        .get("shape")
        .and_then(|v| v.as_str())
        .unwrap_or("squircle")
        .to_ascii_lowercase();
    let corner_ratio = args
        .get("corner_radius")
        .and_then(|v| v.as_f64())
        .map(|n| (n as f32).clamp(0.0, 0.5))
        .unwrap_or(0.24);

    let wf = width as f32;
    let hf = height as f32;
    let cx = wf * 0.5;
    let cy = hf * 0.5;
    let rx = wf * 0.46;
    let ry = hf * 0.46;

    for py in 0..h {
        for px in 0..w {
            let x = px as f32 + 0.5;
            let y = py as f32 + 0.5;
            let t = ((x / wf) * 0.65 + (y / hf) * 0.35).clamp(0.0, 1.0);
            let mut col = if let Some(g2) = grad_to {
                [
                    (bg[0] as f32 * (1.0 - t) + g2[0] as f32 * t).round() as u8,
                    (bg[1] as f32 * (1.0 - t) + g2[1] as f32 * t).round() as u8,
                    (bg[2] as f32 * (1.0 - t) + g2[2] as f32 * t).round() as u8,
                    (bg[3] as f32 * (1.0 - t) + g2[3] as f32 * t).round() as u8,
                ]
            } else {
                bg
            };

            let cov = match shape.as_str() {
                "rect" | "square" => 1.0f32,
                "circle" => {
                    let dx = (x - cx) / rx.max(1.0);
                    let dy = (y - cy) / ry.max(1.0);
                    let d = (dx * dx + dy * dy).sqrt();
                    ((1.0 - d) * rx.min(ry) + 0.5).clamp(0.0, 1.0)
                }
                "diamond" => {
                    let d = ((x - cx).abs() / rx.max(1.0)) + ((y - cy).abs() / ry.max(1.0));
                    ((1.0 - d) * rx.min(ry) * 0.7 + 0.5).clamp(0.0, 1.0)
                }
                "ring" => {
                    let dx = (x - cx) / rx.max(1.0);
                    let dy = (y - cy) / ry.max(1.0);
                    let d = (dx * dx + dy * dy).sqrt();
                    let outer = ((1.0 - d) * rx.min(ry) + 0.5).clamp(0.0, 1.0);
                    let inner = ((d - 0.62) * rx.min(ry) + 0.5).clamp(0.0, 1.0);
                    outer.min(inner)
                }
                _ => {
                    // Rounded rect / squircle with soft anti-aliased edges
                    let pad = wf.min(hf) * 0.04;
                    let half_w = wf * 0.5 - pad;
                    let half_h = hf * 0.5 - pad;
                    let rad = (half_w.min(half_h) * 2.0 * corner_ratio).min(half_w.min(half_h));
                    let qx = (x - cx).abs() - (half_w - rad);
                    let qy = (y - cy).abs() - (half_h - rad);
                    let dist = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt()
                        + qx.max(qy).min(0.0)
                        - rad;
                    (0.5 - dist).clamp(0.0, 1.0)
                }
            };

            if cov > 0.0 {
                col[3] = ((col[3] as f32) * cov).round().clamp(0.0, 255.0) as u8;
                let idx = (py * w + px) * 4;
                let mut dst = [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]];
                blend_pixel(&mut dst, col);
                buf[idx..idx + 4].copy_from_slice(&dst);
            }
        }
    }

    // Optional extra primitives: shapes: [{type: "circle"|"rect"|"ring", x, y, w, h, r, color}]
    if let Some(shapes) = args.get("shapes").and_then(|v| v.as_array()) {
        for item in shapes.iter().take(64) {
            let kind = item
                .get("type")
                .and_then(|v| v.as_str())
                .unwrap_or("circle")
                .to_ascii_lowercase();
            let col = item
                .get("color")
                .and_then(|v| v.as_str())
                .map(|s| parse_hex_rgba(s, fg))
                .unwrap_or(fg);
            let norm_or_px = |raw: f64, dim: f32| -> f32 {
                let v = raw as f32;
                if v <= 1.0 && v >= 0.0 {
                    v * dim
                } else {
                    v
                }
            };
            if kind == "circle" || kind == "ring" {
                let sx = item
                    .get("x")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, wf))
                    .unwrap_or(cx);
                let sy = item
                    .get("y")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, hf))
                    .unwrap_or(cy);
                let sr = item
                    .get("r")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, wf.min(hf)))
                    .unwrap_or(wf.min(hf) * 0.22)
                    .max(1.0);
                let stroke = item
                    .get("stroke")
                    .and_then(|v| v.as_f64())
                    .map(|v| (v as f32).max(1.0))
                    .unwrap_or((sr * 0.22).max(2.0));
                for py in 0..h {
                    for px in 0..w {
                        let d = ((px as f32 + 0.5 - sx).powi(2) + (py as f32 + 0.5 - sy).powi(2))
                            .sqrt();
                        let cov = if kind == "ring" {
                            (0.5 - ((d - sr).abs() - stroke * 0.5)).clamp(0.0, 1.0)
                        } else {
                            (sr - d + 0.5).clamp(0.0, 1.0)
                        };
                        if cov > 0.0 {
                            let mut c = col;
                            c[3] = ((c[3] as f32) * cov).round() as u8;
                            let idx = (py * w + px) * 4;
                            let mut dst = [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]];
                            blend_pixel(&mut dst, c);
                            buf[idx..idx + 4].copy_from_slice(&dst);
                        }
                    }
                }
            } else if kind == "rect" {
                let rx0 = item
                    .get("x")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, wf))
                    .unwrap_or(wf * 0.2);
                let ry0 = item
                    .get("y")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, hf))
                    .unwrap_or(hf * 0.2);
                let rw = item
                    .get("w")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, wf))
                    .unwrap_or(wf * 0.6);
                let rh = item
                    .get("h")
                    .and_then(|v| v.as_f64())
                    .map(|v| norm_or_px(v, hf))
                    .unwrap_or(hf * 0.6);
                for py in (ry0.max(0.0) as usize)..((ry0 + rh).min(hf) as usize) {
                    for px in (rx0.max(0.0) as usize)..((rx0 + rw).min(wf) as usize) {
                        let idx = (py * w + px) * 4;
                        let mut dst = [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]];
                        blend_pixel(&mut dst, col);
                        buf[idx..idx + 4].copy_from_slice(&dst);
                    }
                }
            }
        }
    }

    // Optional monogram / symbol (1..=3 chars) rendered cleanly centered
    if let Some(symbol) = args
        .get("symbol")
        .or_else(|| args.get("text"))
        .and_then(|v| v.as_str())
    {
        let chars: Vec<char> = symbol.trim().chars().take(3).collect();
        if !chars.is_empty() {
            let total_cols = chars.len() * 6 - 1;
            let cell = ((wf * 0.62) / (total_cols as f32))
                .min((hf * 0.56) / 7.0)
                .max(1.0);
            let total_w = total_cols as f32 * cell;
            let total_h = 7.0 * cell;
            let ox = (wf - total_w) * 0.5;
            let oy = (hf - total_h) * 0.5;
            for (ci, ch) in chars.iter().enumerate() {
                let rows = glyph_5x7(*ch);
                for (r, bits) in rows.iter().enumerate() {
                    for col_bit in 0..5 {
                        if (bits >> (4 - col_bit)) & 1 == 1 {
                            let gx0 = (ox + (ci * 6 + col_bit) as f32 * cell).floor() as i32;
                            let gy0 = (oy + r as f32 * cell).floor() as i32;
                            let gx1 = (ox + (ci * 6 + col_bit + 1) as f32 * cell).ceil() as i32;
                            let gy1 = (oy + (r + 1) as f32 * cell).ceil() as i32;
                            for py in gy0.max(0)..gy1.min(h as i32) {
                                for px in gx0.max(0)..gx1.min(w as i32) {
                                    let idx = (py as usize * w + px as usize) * 4;
                                    let mut dst =
                                        [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]];
                                    blend_pixel(&mut dst, fg);
                                    buf[idx..idx + 4].copy_from_slice(&dst);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    buf
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            if crc & 1 != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    const MOD_ADLER: u32 = 65521;
    let mut a = 1u32;
    let mut b = 0u32;
    for &byte in data {
        a = (a + byte as u32) % MOD_ADLER;
        b = (b + a) % MOD_ADLER;
    }
    (b << 16) | a
}

fn push_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let mut crc_buf = Vec::with_capacity(4 + data.len());
    crc_buf.extend_from_slice(chunk_type);
    crc_buf.extend_from_slice(data);
    out.extend_from_slice(&crc32_ieee(&crc_buf).to_be_bytes());
}

/// Encodes RGBA8 pixels into a spec-compliant PNG using stored DEFLATE blocks (zero external deps).
pub fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut png = Vec::with_capacity(rgba.len() + 1024);
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // color type RGBA
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    push_png_chunk(&mut png, b"IHDR", &ihdr);

    let stride = (width as usize) * 4;
    let mut raw_scanlines = Vec::with_capacity((stride + 1) * (height as usize));
    for y in 0..(height as usize) {
        raw_scanlines.push(0u8); // filter type 0 (None)
        let row_start = y * stride;
        raw_scanlines.extend_from_slice(&rgba[row_start..row_start + stride]);
    }

    // Zlib container with uncompressed DEFLATE blocks (max 65535 bytes per block)
    let mut zlib = Vec::with_capacity(raw_scanlines.len() + 64);
    zlib.push(0x78); // CMF
    zlib.push(0x01); // FLG (no preset dict, FCHECK valid: 0x7801 % 31 == 0)
    let chunks: Vec<&[u8]> = if raw_scanlines.is_empty() {
        vec![&[]]
    } else {
        raw_scanlines.chunks(65535).collect()
    };
    for (idx, chunk) in chunks.iter().enumerate() {
        let is_last = idx + 1 == chunks.len();
        zlib.push(if is_last { 0x01 } else { 0x00 });
        let len = chunk.len() as u16;
        let nlen = !len;
        zlib.extend_from_slice(&len.to_le_bytes());
        zlib.extend_from_slice(&nlen.to_le_bytes());
        zlib.extend_from_slice(chunk);
    }
    zlib.extend_from_slice(&adler32(&raw_scanlines).to_be_bytes());

    push_png_chunk(&mut png, b"IDAT", &zlib);
    push_png_chunk(&mut png, b"IEND", &[]);
    png
}

/// Packs one or more PNG frames into a standard multi-size `.ico` container.
pub fn encode_png_frames_to_ico(frames: &[(u32, Vec<u8>)]) -> Vec<u8> {
    let count = frames.len() as u16;
    let header_size = 6 + (frames.len() * 16);
    let total_payload: usize = frames.iter().map(|(_, b)| b.len()).sum();
    let mut ico = Vec::with_capacity(header_size + total_payload);

    // ICONDIR
    ico.extend_from_slice(&0u16.to_le_bytes()); // reserved
    ico.extend_from_slice(&1u16.to_le_bytes()); // type = ICO
    ico.extend_from_slice(&count.to_le_bytes());

    let mut offset = header_size as u32;
    for (size, png_bytes) in frames {
        let dim = if *size >= 256 { 0u8 } else { *size as u8 };
        ico.push(dim); // width
        ico.push(dim); // height
        ico.push(0); // color count
        ico.push(0); // reserved
        ico.extend_from_slice(&1u16.to_le_bytes()); // planes
        ico.extend_from_slice(&32u16.to_le_bytes()); // bit count
        ico.extend_from_slice(&(png_bytes.len() as u32).to_le_bytes());
        ico.extend_from_slice(&offset.to_le_bytes());
        offset += png_bytes.len() as u32;
    }
    for (_, png_bytes) in frames {
        ico.extend_from_slice(png_bytes);
    }
    ico
}

pub fn generate_svg_asset_sandboxed(
    root_path: &str,
    relative_path: &str,
    svg_content: &str,
) -> Result<String, String> {
    let trimmed = svg_content.trim();
    if !trimmed.to_ascii_lowercase().contains("<svg") {
        return Err("SVG-содержимое должно содержать корневой тег <svg ...>".to_string());
    }
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }
    fs::write(&target, trimmed.as_bytes()).map_err(|e| format!("Ошибка записи SVG: {e}"))?;
    Ok(format!(
        "Создан векторный ассет {relative_path} ({} байт)",
        trimmed.len()
    ))
}

pub fn generate_raster_asset_sandboxed(
    root_path: &str,
    relative_path: &str,
    args: &Value,
) -> Result<String, String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }

    // Optional direct base64 write (e.g. PNG/JPG/WebP/ICO payload)
    if let Some(raw_b64) = args
        .get("base64")
        .or_else(|| args.get("data_base64"))
        .and_then(|v| v.as_str())
    {
        let clean = raw_b64
            .trim()
            .split_once("base64,")
            .map(|(_, rhs)| rhs)
            .unwrap_or(raw_b64.trim());
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(clean)
            .map_err(|e| format!("Некорректные base64-данные изображения: {e}"))?;
        if bytes.len() as u64 > MAX_BINARY_ASSET_BYTES {
            return Err("Размер изображения превышает лимит 15 МБ".to_string());
        }
        fs::write(&target, &bytes).map_err(|e| format!("Ошибка записи изображения: {e}"))?;
        return Ok(format!(
            "Сохранён растровый ассет {relative_path} ({} байт)",
            bytes.len()
        ));
    }

    let is_ico = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.eq_ignore_ascii_case("ico"))
        .unwrap_or(false);

    if is_ico {
        let sizes: Vec<u32> = args
            .get("sizes")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|n| n.as_u64().map(|v| (v as u32).clamp(16, 256)))
                    .collect()
            })
            .filter(|v: &Vec<u32>| !v.is_empty())
            .unwrap_or_else(|| vec![16, 32, 48, 64, 128, 256]);
        let frames: Vec<(u32, Vec<u8>)> = sizes
            .iter()
            .map(|&s| {
                let rgba = render_procedural_rgba(s, s, args);
                (s, encode_rgba_to_png(s, s, &rgba))
            })
            .collect();
        let ico_bytes = encode_png_frames_to_ico(&frames);
        fs::write(&target, &ico_bytes).map_err(|e| format!("Ошибка записи ICO: {e}"))?;
        let dims: Vec<String> = sizes.iter().map(|s| format!("{s}×{s}")).collect();
        return Ok(format!(
            "Создана иконка {relative_path} (размеры: {}, {} байт)",
            dims.join(", "),
            ico_bytes.len()
        ));
    }

    let width = args
        .get("width")
        .or_else(|| args.get("size"))
        .and_then(|v| v.as_u64())
        .map(|n| (n as u32).clamp(16, 512))
        .unwrap_or(256);
    let height = args
        .get("height")
        .or_else(|| args.get("size"))
        .and_then(|v| v.as_u64())
        .map(|n| (n as u32).clamp(16, 512))
        .unwrap_or(width);
    let rgba = render_procedural_rgba(width, height, args);
    let png_bytes = encode_rgba_to_png(width, height, &rgba);
    fs::write(&target, &png_bytes).map_err(|e| format!("Ошибка записи PNG: {e}"))?;
    Ok(format!(
        "Создано PNG-изображение {relative_path} ({width}×{height}, {} байт)",
        png_bytes.len()
    ))
}

#[derive(Clone, Copy)]
struct AudioNote {
    freq: f32,
    duration_ms: u32,
    wave: u8, // 0=sine, 1=triangle, 2=square, 3=sawtooth
    gain: f32,
}

fn preset_notes(preset: &str) -> Vec<AudioNote> {
    match preset.to_ascii_lowercase().as_str() {
        "success" => vec![
            AudioNote { freq: 523.25, duration_ms: 110, wave: 0, gain: 0.42 },
            AudioNote { freq: 659.25, duration_ms: 110, wave: 0, gain: 0.45 },
            AudioNote { freq: 783.99, duration_ms: 210, wave: 0, gain: 0.48 },
        ],
        "error" => vec![
            AudioNote { freq: 349.23, duration_ms: 150, wave: 1, gain: 0.48 },
            AudioNote { freq: 261.63, duration_ms: 240, wave: 1, gain: 0.46 },
        ],
        "click" => vec![AudioNote {
            freq: 1320.0,
            duration_ms: 35,
            wave: 1,
            gain: 0.35,
        }],
        "beep" => vec![AudioNote {
            freq: 880.0,
            duration_ms: 180,
            wave: 0,
            gain: 0.42,
        }],
        "levelup" => vec![
            AudioNote { freq: 523.25, duration_ms: 90, wave: 1, gain: 0.4 },
            AudioNote { freq: 659.25, duration_ms: 90, wave: 1, gain: 0.42 },
            AudioNote { freq: 783.99, duration_ms: 90, wave: 1, gain: 0.44 },
            AudioNote { freq: 1046.5, duration_ms: 240, wave: 0, gain: 0.48 },
        ],
        "notification" => vec![
            AudioNote { freq: 587.33, duration_ms: 120, wave: 0, gain: 0.4 },
            AudioNote { freq: 880.0, duration_ms: 200, wave: 0, gain: 0.44 },
        ],
        _ => vec![
            // "chime" default
            AudioNote { freq: 659.25, duration_ms: 130, wave: 0, gain: 0.42 },
            AudioNote { freq: 987.77, duration_ms: 220, wave: 0, gain: 0.42 },
        ],
    }
}

pub fn generate_wav_asset_sandboxed(
    root_path: &str,
    relative_path: &str,
    args: &Value,
) -> Result<String, String> {
    let target = resolve_sandboxed_path(Path::new(root_path), relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    }

    let sample_rate = args
        .get("sample_rate")
        .and_then(|v| v.as_u64())
        .map(|n| (n as u32).clamp(8000, 48000))
        .unwrap_or(22050);

    let mut notes: Vec<AudioNote> = Vec::new();
    if let Some(arr) = args.get("notes").and_then(|v| v.as_array()) {
        for n in arr.iter().take(64) {
            let freq = n
                .get("freq")
                .or_else(|| n.get("hz"))
                .and_then(|v| v.as_f64())
                .map(|v| (v as f32).clamp(0.0, 12000.0))
                .unwrap_or(440.0);
            let duration_ms = n
                .get("duration_ms")
                .or_else(|| n.get("ms"))
                .and_then(|v| v.as_u64())
                .map(|v| (v as u32).clamp(15, 4000))
                .unwrap_or(160);
            let wave = match n
                .get("wave")
                .and_then(|v| v.as_str())
                .unwrap_or("sine")
                .to_ascii_lowercase()
                .as_str()
            {
                "triangle" => 1,
                "square" => 2,
                "sawtooth" => 3,
                _ => 0,
            };
            let gain = n
                .get("gain")
                .and_then(|v| v.as_f64())
                .map(|v| (v as f32).clamp(0.0, 0.95))
                .unwrap_or(0.45);
            notes.push(AudioNote {
                freq,
                duration_ms,
                wave,
                gain,
            });
        }
    }
    if notes.is_empty() {
        let preset = args
            .get("preset")
            .and_then(|v| v.as_str())
            .unwrap_or("chime");
        notes = preset_notes(preset);
    }

    let max_samples = (sample_rate as usize) * 15;
    let mut pcm: Vec<i16> = Vec::new();
    let tau = std::f32::consts::TAU;

    for note in &notes {
        let count = ((sample_rate as u64 * note.duration_ms as u64) / 1000) as usize;
        let fade_samples = ((sample_rate as usize) * 8 / 1000).max(1).min(count / 2 + 1);
        for i in 0..count {
            if pcm.len() >= max_samples {
                break;
            }
            let t = i as f32 / sample_rate as f32;
            let raw = if note.freq <= 1.0 {
                0.0
            } else {
                let phase = (t * note.freq).fract();
                match note.wave {
                    1 => 4.0 * (phase - 0.5).abs() - 1.0, // triangle
                    2 => if phase < 0.5 { 0.7 } else { -0.7 }, // square
                    3 => 2.0 * phase - 1.0, // sawtooth
                    _ => (tau * note.freq * t).sin(), // sine
                }
            };
            let env_in = if i < fade_samples {
                i as f32 / fade_samples as f32
            } else {
                1.0
            };
            let rem = count.saturating_sub(i);
            let env_out = if rem < fade_samples {
                rem as f32 / fade_samples as f32
            } else {
                1.0
            };
            let sample = (raw * note.gain * env_in.min(env_out) * 32767.0)
                .round()
                .clamp(-32767.0, 32767.0) as i16;
            pcm.push(sample);
        }
    }

    let data_bytes = (pcm.len() * 2) as u32;
    let mut wav = Vec::with_capacity(44 + data_bytes as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    wav.extend_from_slice(&1u16.to_le_bytes()); // audio format = PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // channels = mono
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // byte rate
    wav.extend_from_slice(&2u16.to_le_bytes()); // block align
    wav.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_bytes.to_le_bytes());
    for s in &pcm {
        wav.extend_from_slice(&s.to_le_bytes());
    }

    fs::write(&target, &wav).map_err(|e| format!("Ошибка записи WAV: {e}"))?;
    let dur_ms = (pcm.len() as u64 * 1000) / (sample_rate.max(1) as u64);
    Ok(format!(
        "Создан аудио-ассет {relative_path} (WAV {sample_rate} Гц, {dur_ms} мс, {} байт)",
        wav.len()
    ))
}
