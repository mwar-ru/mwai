import type { ProviderConfig } from '../types/mwai';
import { normalizeBaseUrl } from './llmClient';

export const DEFAULT_OCR_MODEL_STORAGE_KEY = 'mwai_default_ocr_model_v1';
export const LOCAL_OCR_CONFIG_STORAGE_KEY = 'mwai_local_ocr_config_v1';

export const DEFAULT_OCR_PROMPT =
  'Text Recognition: Extract all visible text from this image accurately, preserving layout, tables (Markdown), and formulas (LaTeX). Output only the extracted content.';

export interface DefaultOcrModelRef {
  providerId: string;
  modelId: string;
}

export type LocalOcrEngine = 'off' | 'browser_tesseract' | 'tesseract_cli';

export interface LocalOcrConfig {
  enabled: boolean;
  engine: LocalOcrEngine;
  enginePath: string;
  language: string;
  prompt: string;
  browserPackInstalled: boolean;
}

export const DEFAULT_LOCAL_OCR_CONFIG: LocalOcrConfig = {
  enabled: false,
  engine: 'browser_tesseract',
  enginePath: '',
  language: 'rus+eng',
  prompt: DEFAULT_OCR_PROMPT,
  browserPackInstalled: false,
};

export type ImageInputMode = 'native' | 'ocr_api' | 'ocr_local_cli' | 'ocr_browser' | 'none';

export interface ResolvedImageInputStrategy {
  mode: ImageInputMode;
  label: string;
  provider?: ProviderConfig;
  modelId?: string;
}

export interface RecommendedOcrInstallCommand {
  os: 'Windows' | 'macOS' | 'Linux';
  command: string;
  note: string;
}

export const RECOMMENDED_TESSERACT_INSTALL_COMMANDS: RecommendedOcrInstallCommand[] = [
  {
    os: 'Windows',
    command: 'winget install --id UB-Mannheim.TesseractOCR -e',
    note: 'Официальная сборка Tesseract OCR (при установке отметьте пакет Russian)',
  },
  {
    os: 'macOS',
    command: 'brew install tesseract tesseract-lang',
    note: 'Устанавливает Tesseract вместе со всеми языковыми пакетами',
  },
  {
    os: 'Linux',
    command: 'sudo apt install -y tesseract-ocr tesseract-ocr-rus tesseract-ocr-eng',
    note: 'Debian / Ubuntu с русским и английским языками',
  },
];

export function isDefaultOcrModel(
  ref: DefaultOcrModelRef | null | undefined,
  providerId: string,
  modelId: string,
): boolean {
  if (!ref) return false;
  return ref.providerId === providerId && ref.modelId === modelId;
}

export function toggleDefaultOcrModel(
  current: DefaultOcrModelRef | null | undefined,
  providerId: string,
  modelId: string,
): DefaultOcrModelRef | null {
  const cleanProv = providerId.trim();
  const cleanModel = modelId.trim();
  if (!cleanProv || !cleanModel) return current ?? null;
  if (current && current.providerId === cleanProv && current.modelId === cleanModel) {
    return null;
  }
  return { providerId: cleanProv, modelId: cleanModel };
}

export function resolveDefaultOcrModel(
  ref: DefaultOcrModelRef | null | undefined,
  providers: ProviderConfig[],
): { provider: ProviderConfig; modelId: string } | null {
  if (!ref || !ref.providerId.trim() || !ref.modelId.trim()) return null;
  const prov = providers.find((p) => p.id === ref.providerId);
  if (!prov) return null;
  const modelId = ref.modelId.trim();
  if (Array.isArray(prov.models) && prov.models.length > 0 && !prov.models.includes(modelId)) {
    return null;
  }
  return { provider: prov, modelId };
}

export function isLocalTesseractCliConfigured(cfg: LocalOcrConfig | null | undefined): boolean {
  return Boolean(
    cfg && cfg.enabled && cfg.engine === 'tesseract_cli' && cfg.enginePath.trim().length > 0,
  );
}

export function isBrowserTesseractReady(cfg: LocalOcrConfig | null | undefined): boolean {
  return Boolean(
    cfg && cfg.enabled && cfg.engine === 'browser_tesseract' && cfg.browserPackInstalled,
  );
}

/**
 * Decides how image attachments should be handled for the active model:
 * 1. If the active model natively supports vision -> 'native'
 * 2. Else if a device-local default OCR model (provider + model, e.g. glm-ocr) is configured -> 'ocr_api'
 * 3. Else if local Tesseract CLI binary path is enabled & filled -> 'ocr_local_cli'
 * 4. Else if built-in installable Tesseract.js pack is enabled & installed -> 'ocr_browser'
 * 5. Else -> 'none'
 */
export function resolveImageInputStrategy(input: {
  activeModelSupportsVision: boolean;
  defaultOcrModel?: DefaultOcrModelRef | null;
  localOcrConfig?: LocalOcrConfig | null;
  providers: ProviderConfig[];
}): ResolvedImageInputStrategy {
  if (input.activeModelSupportsVision) {
    return { mode: 'native', label: 'Нативное зрение модели' };
  }
  const ocrApi = resolveDefaultOcrModel(input.defaultOcrModel, input.providers);
  if (ocrApi) {
    return {
      mode: 'ocr_api',
      label: `OCR: ${ocrApi.modelId} (${ocrApi.provider.name})`,
      provider: ocrApi.provider,
      modelId: ocrApi.modelId,
    };
  }
  if (isLocalTesseractCliConfigured(input.localOcrConfig)) {
    return {
      mode: 'ocr_local_cli',
      label: 'Локальный Tesseract',
    };
  }
  if (isBrowserTesseractReady(input.localOcrConfig)) {
    const lang = input.localOcrConfig?.language?.trim() || 'rus+eng';
    return {
      mode: 'ocr_browser',
      label: `Встроенный OCR (${lang})`,
    };
  }
  return { mode: 'none', label: '' };
}

export function normalizeOcrChatEndpoint(baseUrl: string): string {
  const clean = normalizeBaseUrl(baseUrl);
  if (!clean) return '';
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/(v\d+|openai)$/i.test(clean)) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

export function stripOcrThinkingTags(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|begin_of_thought\|>[\s\S]*?<\|end_of_thought\|>/gi, '')
    .trim();
}

export function loadDefaultOcrModel(): DefaultOcrModelRef | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEFAULT_OCR_MODEL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DefaultOcrModelRef>;
    if (
      parsed &&
      typeof parsed.providerId === 'string' &&
      parsed.providerId.trim() &&
      typeof parsed.modelId === 'string' &&
      parsed.modelId.trim()
    ) {
      return {
        providerId: parsed.providerId.trim(),
        modelId: parsed.modelId.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveDefaultOcrModel(ref: DefaultOcrModelRef | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!ref || !ref.providerId.trim() || !ref.modelId.trim()) {
      window.localStorage.removeItem(DEFAULT_OCR_MODEL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        DEFAULT_OCR_MODEL_STORAGE_KEY,
        JSON.stringify({ providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }),
      );
    }
  } catch {
    // ignore
  }
}

export function loadLocalOcrConfig(): LocalOcrConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_LOCAL_OCR_CONFIG };
  try {
    const raw = window.localStorage.getItem(LOCAL_OCR_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_OCR_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LocalOcrConfig>;
    const engine: LocalOcrEngine =
      parsed?.engine === 'off' ||
      parsed?.engine === 'browser_tesseract' ||
      parsed?.engine === 'tesseract_cli'
        ? parsed.engine
        : 'browser_tesseract';
    return {
      enabled: Boolean(parsed?.enabled),
      engine,
      enginePath: typeof parsed?.enginePath === 'string' ? parsed.enginePath : '',
      language:
        typeof parsed?.language === 'string' && parsed.language.trim()
          ? parsed.language.trim()
          : 'rus+eng',
      prompt:
        typeof parsed?.prompt === 'string' && parsed.prompt.trim()
          ? parsed.prompt.trim()
          : DEFAULT_OCR_PROMPT,
      browserPackInstalled: Boolean(parsed?.browserPackInstalled),
    };
  } catch {
    return { ...DEFAULT_LOCAL_OCR_CONFIG };
  }
}

export function saveLocalOcrConfig(cfg: LocalOcrConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_OCR_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export async function extractTextViaOcrApiWeb(input: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  mimeType?: string;
  base64: string;
  prompt?: string;
}): Promise<string> {
  const endpoint = normalizeOcrChatEndpoint(input.baseUrl);
  if (!endpoint) {
    throw new Error('Не указан адрес OCR-провайдера');
  }
  const mime = input.mimeType?.trim() || 'image/png';
  const dataUrl = `data:${mime};base64,${input.base64.trim()}`;
  const promptText = input.prompt?.trim() || DEFAULT_OCR_PROMPT;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (input.apiKey?.trim()) {
    headers.Authorization = `Bearer ${input.apiKey.trim()}`;
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: input.model,
      temperature: 0,
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: promptText },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 240) || resp.statusText}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const content = data?.choices?.[0]?.message?.content;
  const raw =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => part?.text ?? '').join('')
        : '';
  return stripOcrThinkingTags(raw);
}

export interface BrowserOcrProgress {
  status: string;
  progress: number;
}

type TesseractWorkerLike = {
  recognize: (image: string) => Promise<{ data?: { text?: string } }>;
  terminate: () => Promise<unknown>;
};

async function createTesseractWorker(
  language: string,
  onProgress?: (p: BrowserOcrProgress) => void,
): Promise<TesseractWorkerLike> {
  const mod = await import('tesseract.js');
  const createWorker = mod.createWorker ?? (mod.default as { createWorker?: typeof mod.createWorker })?.createWorker;
  if (typeof createWorker !== 'function') {
    throw new Error('Модуль tesseract.js не удалось загрузить.');
  }
  const lang = language.trim() || 'rus+eng';
  const worker = await createWorker(lang, 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (onProgress && typeof m?.status === 'string') {
        onProgress({
          status: m.status,
          progress: typeof m.progress === 'number' ? Math.max(0, Math.min(1, m.progress)) : 0,
        });
      }
    },
  });
  return worker as unknown as TesseractWorkerLike;
}

/**
 * Pre-downloads and caches the Tesseract.js WASM core and language data on demand
 * without increasing the base installer size.
 */
export async function installRecommendedBrowserOcr(input?: {
  language?: string;
  onProgress?: (p: BrowserOcrProgress) => void;
}): Promise<void> {
  const worker = await createTesseractWorker(input?.language || 'rus+eng', input?.onProgress);
  try {
    input?.onProgress?.({ status: 'ready', progress: 1 });
  } finally {
    await worker.terminate().catch(() => {});
  }
}

export async function extractTextViaBrowserTesseract(input: {
  base64: string;
  mimeType?: string;
  language?: string;
  onProgress?: (p: BrowserOcrProgress) => void;
}): Promise<string> {
  const mime = input.mimeType?.trim() || 'image/png';
  const dataUrl = `data:${mime};base64,${input.base64.trim()}`;
  const worker = await createTesseractWorker(input.language || 'rus+eng', input.onProgress);
  try {
    const res = await worker.recognize(dataUrl);
    return (res?.data?.text ?? '').trim();
  } finally {
    await worker.terminate().catch(() => {});
  }
}

/**
 * Pure state update when uninstalling the built-in browser Tesseract.js pack:
 * marks `browserPackInstalled: false` and disables OCR if `browser_tesseract`
 * was the currently active local engine (preserving CLI engine settings if any).
 */
export function applyBrowserOcrUninstall(cfg: LocalOcrConfig): LocalOcrConfig {
  const wasBrowserEngine = cfg.engine === 'browser_tesseract';
  return {
    ...cfg,
    browserPackInstalled: false,
    enabled: wasBrowserEngine ? false : cfg.enabled,
  };
}

/**
 * Removes cached Tesseract.js `.traineddata` dictionaries and WASM cache entries
 * from IndexedDB (`keyval-store`, used by `tesseract.js` / `idb-keyval`) and
 * Cache Storage without touching any other app databases.
 */
export async function uninstallRecommendedBrowserOcr(): Promise<{ clearedKeys: number }> {
  let clearedKeys = 0;
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      try {
        const openReq = indexedDB.open('keyval-store');
        openReq.onerror = () => resolve();
        openReq.onsuccess = () => {
          const db = openReq.result;
          if (!db.objectStoreNames.contains('keyval')) {
            db.close();
            resolve();
            return;
          }
          try {
            const tx = db.transaction('keyval', 'readwrite');
            const store = tx.objectStore('keyval');
            const keysReq = store.getAllKeys();
            keysReq.onsuccess = () => {
              const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
              for (const k of keys) {
                const keyStr = String(k ?? '').toLowerCase();
                if (
                  keyStr.includes('traineddata') ||
                  keyStr.includes('tesseract') ||
                  /^(rus|eng|osd)(\.|$)/.test(keyStr)
                ) {
                  try {
                    store.delete(k);
                    clearedKeys += 1;
                  } catch {
                    // ignore per-key delete error
                  }
                }
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => {
              db.close();
              resolve();
            };
          } catch {
            db.close();
            resolve();
          }
        };
      } catch {
        resolve();
      }
    });
  }

  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    try {
      const names = await caches.keys();
      for (const name of names) {
        if (/tesseract/i.test(name)) {
          await caches.delete(name);
          clearedKeys += 1;
        }
      }
    } catch {
      // ignore Cache API errors
    }
  }

  return { clearedKeys };
}

