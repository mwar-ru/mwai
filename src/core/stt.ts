import type { ProviderConfig } from '../types/mwai';
import { normalizeBaseUrl } from './llmClient';

export const DEFAULT_STT_MODEL_STORAGE_KEY = 'mwai_default_stt_model_v1';
export const LOCAL_WHISPER_CONFIG_STORAGE_KEY = 'mwai_local_whisper_config_v1';

export interface DefaultSttModelRef {
  providerId: string;
  modelId: string;
}

export interface LocalWhisperConfig {
  enabled: boolean;
  enginePath: string;
  modelPath: string;
  language: string;
}

export const DEFAULT_LOCAL_WHISPER_CONFIG: LocalWhisperConfig = {
  enabled: false,
  enginePath: '',
  modelPath: '',
  language: 'auto',
};

export type AudioInputMode = 'native' | 'stt_api' | 'stt_local' | 'none';

export interface ResolvedAudioInputStrategy {
  mode: AudioInputMode;
  label: string;
  provider?: ProviderConfig;
  modelId?: string;
}

export const LLAMA_SWAP_CONFIG_EXAMPLE_YAML = `healthCheckTimeout: 300
logLevel: info
# logLevel: debug
logToStdout: "proxy,upstream"
store:
  path: C:\\Other\\AI\\System\\metrics.db
  persistCaptures: true
captureBuffer: 50
models:
  "qwen4-fast":
    aliases: ["qwen4-chat", "fast"]
    metadata:
      context_length: 65536
      max_output_tokens: 16384
      reasoning_mode: "none"
      reasoning_effort: "none"
      architecture:
        input_modalities: ["text"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\llama-cpp\\llama-server.exe
      -m C:\\Other\\AI\\Models\\qwen4\\UD-IQ3_XXS\\Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf
      --host 127.0.0.1 --port \${PORT}
      --jinja -np 1 -c 65536 -b 1024 -ub 256 -fa auto -ctk q8_0 -ctv q8_0
      --load-mode mmap --lazy-mode on --fit on --fit-target 8192
      --reasoning off --temp 0.7 --top-p 0.8 --top-k 20 --min-p 0.0 --presence-penalty 1.5
    ttl: 300

  "qwen4":
    aliases: ["qwen4-35b", "coding"]
    metadata:
      context_length: 65536
      max_output_tokens: 16384
      reasoning_mode: "always"
      reasoning_effort: "high"
      architecture:
        input_modalities: ["text"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\llama-cpp\\llama-server.exe
      -m C:\\Other\\AI\\Models\\qwen4\\UD-IQ3_XXS\\Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf
      --host 127.0.0.1 --port \${PORT}
      --jinja -np 1 -c 65536 -b 1024 -ub 256 -fa auto -ctk q8_0 -ctv q8_0
      --load-mode mmap --lazy-mode on --fit on --fit-target 8192
      --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0.0
    ttl: 300

  "gemma4-e4b":
    aliases: ["gemma4-fast", "battery", "vision"]
    metadata:
      context_length: 32768
      max_output_tokens: 8192
      reasoning_mode: "none"
      reasoning_effort: "none"
      architecture:
        input_modalities: ["text", "image", "audio"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\llama-cpp\\llama-server.exe
      -m C:\\Other\\AI\\Models\\gemma4-e4b\\gemma-4-E4B-it-Q4_K_M.gguf
      --mmproj C:\\Other\\AI\\Models\\gemma4-e4b\\mmproj-F16.gguf
      --host 127.0.0.1 --port \${PORT}
      --jinja -np 1 -c 32768 -b 1024 -ub 256 -fa auto --fit on --fit-target 1024
      --temp 1.0 --top-p 0.95 --top-k 64
    ttl: 300

  "whisper":
    aliases: ["stt", "whisper-large-v3-turbo"]
    checkEndpoint: /
    metadata:
      architecture:
        input_modalities: ["audio"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\whisper\\whisper-server.exe
      -m C:\\Other\\AI\\Models\\whisper\\ggml-large-v3-turbo-q5_0.bin
      --host 127.0.0.1 --port \${PORT}
      --inference-path /v1/audio/transcriptions
      --convert -l auto -t 4
    ttl: 300

  "glm-ocr":
    aliases: ["glm-ocr"]
    metadata:
      context_length: 8192
      max_output_tokens: 4096
      architecture:
        input_modalities: ["text", "image"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\llama-cpp\\llama-server.exe
      -m C:\\Other\\AI\\Models\\glm-ocr\\GLM-OCR-Q8_0.gguf
      --mmproj C:\\Other\\AI\\Models\\glm-ocr\\mmproj-GLM-OCR-Q8_0.gguf
      --host 127.0.0.1 --port \${PORT}
      --jinja -ngl 0 -t 4 -np 1 -c 8192
    ttl: 180

groups:
  "llm":
    swap: true
    exclusive: true
    members:
      - "qwen4-fast"
      - "qwen4"
      - "gemma4-e4b"

  "audio":
    swap: false
    exclusive: false
    persistent: true
    members:
      - "whisper"

  "ocr":
    swap: false
    exclusive: false
    persistent: true
    members:
      - "glm-ocr"
`;

export function isDefaultSttModel(
  ref: DefaultSttModelRef | null | undefined,
  providerId: string,
  modelId: string,
): boolean {
  if (!ref) return false;
  return ref.providerId === providerId && ref.modelId === modelId;
}

export function toggleDefaultSttModel(
  current: DefaultSttModelRef | null | undefined,
  providerId: string,
  modelId: string,
): DefaultSttModelRef | null {
  const cleanProv = providerId.trim();
  const cleanModel = modelId.trim();
  if (!cleanProv || !cleanModel) return current ?? null;
  if (current && current.providerId === cleanProv && current.modelId === cleanModel) {
    return null;
  }
  return { providerId: cleanProv, modelId: cleanModel };
}

export function resolveDefaultSttModel(
  ref: DefaultSttModelRef | null | undefined,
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

export function isLocalWhisperConfigured(cfg: LocalWhisperConfig | null | undefined): boolean {
  return Boolean(cfg && cfg.enabled && cfg.enginePath.trim() && cfg.modelPath.trim());
}

/**
 * Decides how voice recordings and audio attachments should be handled for the active model:
 * 1. If the active model natively supports audio -> 'native'
 * 2. Else if a device-local default STT model (provider + model) is configured and available -> 'stt_api'
 * 3. Else if local whisper binary + model paths are enabled & filled -> 'stt_local'
 * 4. Else -> 'none'
 */
export function resolveAudioInputStrategy(input: {
  activeModelSupportsAudio: boolean;
  defaultSttModel?: DefaultSttModelRef | null;
  localWhisperConfig?: LocalWhisperConfig | null;
  providers: ProviderConfig[];
}): ResolvedAudioInputStrategy {
  if (input.activeModelSupportsAudio) {
    return { mode: 'native', label: 'Нативное аудио модели' };
  }
  const sttApi = resolveDefaultSttModel(input.defaultSttModel, input.providers);
  if (sttApi) {
    return {
      mode: 'stt_api',
      label: `STT: ${sttApi.modelId} (${sttApi.provider.name})`,
      provider: sttApi.provider,
      modelId: sttApi.modelId,
    };
  }
  if (isLocalWhisperConfigured(input.localWhisperConfig)) {
    return {
      mode: 'stt_local',
      label: 'Локальный Whisper',
    };
  }
  return { mode: 'none', label: '' };
}

export function normalizeTranscriptionsEndpoint(baseUrl: string): string {
  const clean = normalizeBaseUrl(baseUrl);
  if (!clean) return '';
  if (/\/audio\/transcriptions$/i.test(clean)) return clean;
  if (/\/(v\d+|openai)$/i.test(clean)) return `${clean}/audio/transcriptions`;
  return `${clean}/v1/audio/transcriptions`;
}

export function stripWhisperTimestamps(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*\[\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}\]\s*/, '')
        .trim(),
    )
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleanly appends a background-transcribed voice snippet into the user's current composer draft
 * without clobbering what they typed in the meantime.
 */
export function mergeVoiceTranscriptIntoDraft(existingDraft: string, transcript: string): string {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) return existingDraft;
  if (!existingDraft.trim()) return cleanTranscript;
  const endsWithWhitespace = /\s$/.test(existingDraft);
  if (endsWithWhitespace) {
    return `${existingDraft}${cleanTranscript}`;
  }
  return `${existingDraft} ${cleanTranscript}`;
}

export function loadDefaultSttModel(): DefaultSttModelRef | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEFAULT_STT_MODEL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DefaultSttModelRef>;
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

export function saveDefaultSttModel(ref: DefaultSttModelRef | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!ref || !ref.providerId.trim() || !ref.modelId.trim()) {
      window.localStorage.removeItem(DEFAULT_STT_MODEL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        DEFAULT_STT_MODEL_STORAGE_KEY,
        JSON.stringify({ providerId: ref.providerId.trim(), modelId: ref.modelId.trim() }),
      );
    }
  } catch {
    // ignore
  }
}

export function loadLocalWhisperConfig(): LocalWhisperConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_LOCAL_WHISPER_CONFIG };
  try {
    const raw = window.localStorage.getItem(LOCAL_WHISPER_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_WHISPER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LocalWhisperConfig>;
    return {
      enabled: Boolean(parsed?.enabled),
      enginePath: typeof parsed?.enginePath === 'string' ? parsed.enginePath : '',
      modelPath: typeof parsed?.modelPath === 'string' ? parsed.modelPath : '',
      language:
        typeof parsed?.language === 'string' && parsed.language.trim()
          ? parsed.language.trim()
          : 'auto',
    };
  } catch {
    return { ...DEFAULT_LOCAL_WHISPER_CONFIG };
  }
}

export function saveLocalWhisperConfig(cfg: LocalWhisperConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_WHISPER_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export async function transcribeAudioWeb(input: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  fileName: string;
  mimeType?: string;
  base64: string;
  language?: string;
}): Promise<string> {
  const endpoint = normalizeTranscriptionsEndpoint(input.baseUrl);
  if (!endpoint) {
    throw new Error('Не указан адрес STT-провайдера');
  }
  const binaryStr = atob(input.base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: input.mimeType || 'audio/wav' });
  const form = new FormData();
  form.append('file', blob, input.fileName || 'voice.wav');
  form.append('model', input.model);
  if (input.language && input.language !== 'auto') {
    form.append('language', input.language);
  }

  const headers: Record<string, string> = {};
  if (input.apiKey?.trim()) {
    headers.Authorization = `Bearer ${input.apiKey.trim()}`;
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: form,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 200) || resp.statusText}`);
  }
  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = (await resp.json()) as { text?: string };
    return (data?.text ?? '').trim();
  }
  return (await resp.text()).trim();
}
