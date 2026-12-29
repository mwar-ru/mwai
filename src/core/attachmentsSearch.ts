import type { AttachmentItem } from '../types/mwai';
import {
  detectOfficeDocumentFormat,
  extractDocumentContent,
  getOfficeMimeType,
  isRichOfficeDocumentPath,
  MAX_OFFICE_DOCUMENT_BYTES,
} from './officeDocuments';

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResponse {
  query: string;
  engine: string;
  hits: WebSearchHit[];
}

export interface LlmAttachmentPayload {
  name: string;
  kind: 'image' | 'audio' | 'video' | 'pdf' | 'code' | 'document';
  mime_type?: string | null;
  data_base64?: string | null;
  text_content?: string | null;
}

const MAX_TEXT_ATTACHMENT_CHARS = 48_000;
const MAX_IMAGE_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_PDF_ATTACHMENT_BYTES = 16 * 1024 * 1024;

export function classifyAttachmentKind(
  name: string,
  mimeType = '',
): AttachmentItem['kind'] {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || /\.(wav|mp3|ogg|opus|m4a|aac|flac|oga|weba)$/i.test(name)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|mkv|avi|m4v|webm)$/i.test(name)) {
    return 'video';
  }
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) {
    return 'pdf';
  }
  if (
    /\.(ts|tsx|js|jsx|mjs|cjs|rs|py|go|java|kt|c|cpp|h|hpp|cs|rb|php|sh|bash|ps1|sql|json|toml|md|yml|yaml|css|scss|html|xml|env|txt|log|csv|ini|cfg|conf|lock)$/i.test(
      name,
    ) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript'
  ) {
    return 'code';
  }
  return 'document';
}

export function inferAudioFormat(mimeType?: string | null, name = ''): string {
  const mime = (mimeType ?? '').toLowerCase();
  const lowerName = name.toLowerCase();
  if (mime.includes('wav') || lowerName.endsWith('.wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3') || lowerName.endsWith('.mp3')) return 'mp3';
  if (mime.includes('ogg') || mime.includes('opus') || lowerName.endsWith('.ogg') || lowerName.endsWith('.oga') || lowerName.endsWith('.opus')) return 'ogg';
  if (mime.includes('flac') || lowerName.endsWith('.flac')) return 'flac';
  if (mime.includes('mp4') || mime.includes('m4a') || lowerName.endsWith('.m4a')) return 'm4a';
  if (mime.includes('aac') || lowerName.endsWith('.aac')) return 'aac';
  if (mime.includes('webm') || lowerName.endsWith('.webm') || lowerName.endsWith('.weba')) return 'webm';
  return 'wav';
}

export function inferFallbackMimeType(kind: AttachmentItem['kind'], name = ''): string {
  if (kind === 'image') return 'image/png';
  if (kind === 'pdf') return 'application/pdf';
  if (kind === 'audio') {
    const fmt = inferAudioFormat('', name);
    if (fmt === 'mp3') return 'audio/mpeg';
    if (fmt === 'm4a') return 'audio/mp4';
    if (fmt === 'ogg') return 'audio/ogg';
    if (fmt === 'flac') return 'audio/flac';
    if (fmt === 'aac') return 'audio/aac';
    if (fmt === 'webm') return 'audio/webm';
    return 'audio/wav';
  }
  if (kind === 'video') {
    if (/\.webm$/i.test(name)) return 'video/webm';
    if (/\.mov$/i.test(name)) return 'video/quicktime';
    if (/\.mkv$/i.test(name)) return 'video/x-matroska';
    return 'video/mp4';
  }
  const officeFmt = detectOfficeDocumentFormat(name);
  if (officeFmt) return getOfficeMimeType(officeFmt);
  if (kind === 'code') return 'text/plain';
  return 'application/octet-stream';
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Encodes normalized mono float samples [-1, 1] into a standard 16-bit PCM WAV byte buffer.
 * Useful for converting browser WebM/Opus recordings into universal WAV accepted by
 * OpenAI `input_audio`, Gemini `inlineData`, and local audio models.
 */
export function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

export function isLikelyBinaryBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 2048);
  if (limit === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < limit; i += 1) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 0x09 || (b > 0x0d && b < 0x20)) {
      suspicious += 1;
    }
  }
  return suspicious / limit > 0.1;
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function extractBase64FromDataUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

async function readFileAsDataUrl(file: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  }).catch(() => '');
}

export async function readBrowserFileAsAttachment(
  file: File,
  idx = 0,
): Promise<AttachmentItem> {
  const kind = classifyAttachmentKind(file.name, file.type);
  const id = `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
  const resolvedMime = file.type || inferFallbackMimeType(kind, file.name);

  if (kind === 'image' || kind === 'audio' || kind === 'video' || kind === 'pdf') {
    const limitBytes =
      kind === 'image'
        ? MAX_IMAGE_ATTACHMENT_BYTES
        : kind === 'pdf'
          ? MAX_PDF_ATTACHMENT_BYTES
          : kind === 'audio'
            ? MAX_AUDIO_ATTACHMENT_BYTES
            : MAX_VIDEO_ATTACHMENT_BYTES;
    const labelMap: Record<'image' | 'audio' | 'video' | 'pdf', string> = {
      image: 'Изображение',
      audio: 'Аудио',
      video: 'Видео',
      pdf: 'PDF',
    };
    if (file.size > limitBytes) {
      const limitMb = Math.round(limitBytes / (1024 * 1024));
      return {
        id,
        name: file.name,
        sizeBytes: file.size,
        kind,
        mimeType: resolvedMime,
        previewText: `${labelMap[kind]} превышает лимит ${limitMb} МБ (${formatAttachmentSize(file.size)})`,
      };
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      id,
      name: file.name,
      sizeBytes: file.size,
      kind,
      mimeType: resolvedMime,
      dataUrl: dataUrl || undefined,
      dataBase64: dataUrl ? extractBase64FromDataUrl(dataUrl) : undefined,
      previewText: `${kind === 'pdf' ? 'PDF' : resolvedMime} · ${formatAttachmentSize(file.size)}`,
    };
  }

  if (kind === 'code') {
    const rawText = await file.text().catch(() => '');
    const clipped =
      rawText.length > MAX_TEXT_ATTACHMENT_CHARS
        ? `${rawText.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n… [обрезано до ${MAX_TEXT_ATTACHMENT_CHARS} символов]`
        : rawText;
    const lineCount = rawText ? rawText.split(/\r?\n/).length : 0;
    return {
      id,
      name: file.name,
      sizeBytes: file.size,
      kind,
      mimeType: resolvedMime,
      textContent: clipped || undefined,
      previewText:
        lineCount > 0
          ? `${lineCount} стр. · ${formatAttachmentSize(file.size)}`
          : formatAttachmentSize(file.size),
    };
  }

  // Office documents (.docx, .xlsx, .pptx, .odt, .ods, .odp, .rtf, .epub):
  // extract clean Markdown/tables for ANY model while preserving original binary for download/cache.
  if (isRichOfficeDocumentPath(file.name, resolvedMime)) {
    if (file.size > MAX_OFFICE_DOCUMENT_BYTES) {
      const limitMb = Math.round(MAX_OFFICE_DOCUMENT_BYTES / (1024 * 1024));
      return {
        id,
        name: file.name,
        sizeBytes: file.size,
        kind,
        mimeType: resolvedMime,
        previewText: `Документ превышает лимит ${limitMb} МБ (${formatAttachmentSize(file.size)})`,
      };
    }
    const [buf, dataUrl] = await Promise.all([
      file.arrayBuffer().catch(() => null),
      readFileAsDataUrl(file),
    ]);
    if (buf) {
      try {
        const extracted = await extractDocumentContent(
          new Uint8Array(buf),
          file.name,
          { maxChars: MAX_TEXT_ATTACHMENT_CHARS },
          resolvedMime,
        );
        return {
          id,
          name: file.name,
          sizeBytes: file.size,
          kind,
          mimeType: resolvedMime,
          dataUrl: dataUrl || undefined,
          dataBase64: dataUrl ? extractBase64FromDataUrl(dataUrl) : undefined,
          textContent: extracted.text || undefined,
          skipBinaryForLlm: true,
          previewText: `${extracted.summary} · ${formatAttachmentSize(file.size)}`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'не удалось разобрать файл';
        return {
          id,
          name: file.name,
          sizeBytes: file.size,
          kind,
          mimeType: resolvedMime,
          dataUrl: dataUrl || undefined,
          dataBase64: dataUrl ? extractBase64FromDataUrl(dataUrl) : undefined,
          skipBinaryForLlm: true,
          previewText: `Документ (${msg}) · ${formatAttachmentSize(file.size)}`,
        };
      }
    }
  }

  // Unknown document: sniff first bytes so binary files (.zip, .exe) are never decoded as broken text
  if (file.size <= 512 * 1024) {
    const buf = await file.arrayBuffer().catch(() => null);
    if (buf && !isLikelyBinaryBytes(new Uint8Array(buf))) {
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      const clipped =
        rawText.length > MAX_TEXT_ATTACHMENT_CHARS
          ? `${rawText.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n… [обрезано до ${MAX_TEXT_ATTACHMENT_CHARS} символов]`
          : rawText;
      const lineCount = rawText ? rawText.split(/\r?\n/).length : 0;
      return {
        id,
        name: file.name,
        sizeBytes: file.size,
        kind,
        mimeType: resolvedMime,
        textContent: clipped || undefined,
        previewText:
          lineCount > 0
            ? `${lineCount} стр. · ${formatAttachmentSize(file.size)}`
            : formatAttachmentSize(file.size),
      };
    }
  }

  return {
    id,
    name: file.name,
    sizeBytes: file.size,
    kind,
    mimeType: resolvedMime,
    previewText: `Бинарный файл · ${formatAttachmentSize(file.size)}`,
  };
}

export interface PickedAttachmentFilePayload {
  path: string;
  name: string;
  size_bytes: number;
  data_base64?: string | null;
  too_large?: boolean;
}

/**
 * Converts a desktop-picked / natively dropped file payload from Rust into an
 * AttachmentItem while preserving `sourceDiskPath` (the real OS path on disk).
 */
export async function readPickedPayloadAsAttachment(
  payload: PickedAttachmentFilePayload,
  idx = 0,
): Promise<AttachmentItem> {
  const cleanName = payload.name || payload.path.split(/[/\\]/).pop() || 'file';
  const kind = classifyAttachmentKind(cleanName, '');
  const mimeType = inferFallbackMimeType(kind, cleanName);
  const id = `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

  if (payload.too_large || !payload.data_base64) {
    return {
      id,
      name: cleanName,
      sizeBytes: payload.size_bytes || 0,
      kind,
      mimeType,
      sourceDiskPath: payload.path,
      diskPath: payload.path,
      previewText: payload.too_large
        ? `Файл превышает лимит 20 МБ (${formatAttachmentSize(payload.size_bytes || 0)})`
        : formatAttachmentSize(payload.size_bytes || 0),
    };
  }

  // Decode base64 into a standard File so all office/text/media parsing logic stays 100% unified
  const binary = atob(payload.data_base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const file = new File([bytes], cleanName, { type: mimeType });
  const parsed = await readBrowserFileAsAttachment(file, idx);
  return {
    ...parsed,
    sourceDiskPath: payload.path,
    diskPath: payload.path,
    dataBase64: parsed.dataBase64 ?? payload.data_base64,
  };
}

export function mapAttachmentsToLlmPayloads(
  attachments?: AttachmentItem[],
): LlmAttachmentPayload[] {
  if (!attachments || attachments.length === 0) return [];
  return attachments.map((att) => ({
    name: att.name,
    kind: att.kind,
    mime_type: att.mimeType ?? null,
    data_base64: att.skipBinaryForLlm ? null : (att.dataBase64 ?? null),
    text_content: att.textContent ?? null,
  }));
}

export function formatWebSearchContext(response: WebSearchResponse): string {
  if (!response.hits.length) {
    return `Результаты веб-поиска (${response.engine}) по запросу «${response.query}»: совпадений не найдено.`;
  }
  const rows = response.hits.map(
    (hit, idx) =>
      `${idx + 1}. **${hit.title}** (${hit.url})${hit.snippet ? `\n   ${hit.snippet}` : ''}`,
  );
  return [
    `### Актуальные результаты веб-поиска (${response.engine})`,
    `Запрос: «${response.query}»`,
    '',
    ...rows,
    '',
    'Используй эти факты в ответе и при необходимости ссылайся на источники.',
  ].join('\n');
}

export function simulatePreviewWebSearch(query: string): WebSearchResponse {
  const firstLine =
    query
      .split(/\r?\n/)
      .map((line) => line.replace(/[`*_#<>]/g, ' ').replace(/\s+/g, ' ').trim())
      .find((line) => line.length > 0) || 'mwai';
  const clean =
    firstLine.length > 64 ? `${firstLine.slice(0, 61).trimEnd()}...` : firstLine;
  const urlQuery =
    firstLine.length > 48 ? firstLine.slice(0, 48).trimEnd() : firstLine;
  return {
    query: clean,
    engine: 'DuckDuckGo (Превью)',
    hits: [
      {
        title: `Результаты поиска: ${clean}`,
        url: `https://duckduckgo.com/?q=${encodeURIComponent(urlQuery)}`,
        snippet: `В собранном приложении Tauri v2 (Windows/Linux/Android) веб-поиск выполняется напрямую из Rust-бэкенда без CORS и без API-ключей.`,
      },
      {
        title: 'Документация Tauri v2 & MCP Protocol',
        url: 'https://v2.tauri.app/',
        snippet: 'Кроссплатформенный runtime, потоковые SSE-запросы и безопасные инструменты агента.',
      },
    ],
  };
}
