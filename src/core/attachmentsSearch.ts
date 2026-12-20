import type { AttachmentItem } from '../types/mwai';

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
  kind: 'image' | 'code' | 'document';
  mime_type?: string | null;
  data_base64?: string | null;
  text_content?: string | null;
}

const MAX_TEXT_ATTACHMENT_CHARS = 48_000;
const MAX_IMAGE_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export function classifyAttachmentKind(
  name: string,
  mimeType = '',
): AttachmentItem['kind'] {
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) {
    return 'image';
  }
  if (
    /\.(ts|tsx|js|jsx|mjs|cjs|rs|py|go|java|kt|c|cpp|h|hpp|cs|rb|php|sh|bash|ps1|sql|json|toml|md|yml|yaml|css|scss|html|xml|env|txt|log|csv)$/i.test(
      name,
    ) ||
    mimeType.startsWith('text/') ||
    mimeType === 'application/json'
  ) {
    return 'code';
  }
  return 'document';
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

export async function readBrowserFileAsAttachment(
  file: File,
  idx = 0,
): Promise<AttachmentItem> {
  const kind = classifyAttachmentKind(file.name, file.type);
  const id = `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

  if (kind === 'image') {
    if (file.size > MAX_IMAGE_ATTACHMENT_BYTES) {
      return {
        id,
        name: file.name,
        sizeBytes: file.size,
        kind,
        mimeType: file.type || 'image/png',
        previewText: `Изображение превышает лимит 8 МБ (${formatAttachmentSize(file.size)})`,
      };
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      reader.readAsDataURL(file);
    }).catch(() => '');

    return {
      id,
      name: file.name,
      sizeBytes: file.size,
      kind,
      mimeType: file.type || 'image/png',
      dataUrl: dataUrl || undefined,
      dataBase64: dataUrl ? extractBase64FromDataUrl(dataUrl) : undefined,
      previewText: `${file.type || 'image'} · ${formatAttachmentSize(file.size)}`,
    };
  }

  if (kind === 'code' || file.size <= 512 * 1024) {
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
      mimeType: file.type || 'text/plain',
      textContent: clipped || undefined,
      previewText:
        lineCount > 0
          ? `${lineCount} стр. · ${formatAttachmentSize(file.size)}`
          : formatAttachmentSize(file.size),
    };
  }

  return {
    id,
    name: file.name,
    sizeBytes: file.size,
    kind,
    mimeType: file.type || 'application/octet-stream',
    previewText: formatAttachmentSize(file.size),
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
    data_base64: att.dataBase64 ?? null,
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
  const clean = query.trim() || 'mwai';
  return {
    query: clean,
    engine: 'DuckDuckGo (Превью)',
    hits: [
      {
        title: `Результаты поиска: ${clean}`,
        url: `https://duckduckgo.com/?q=${encodeURIComponent(clean)}`,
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
