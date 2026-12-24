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
captureBuffer: 20
models:
  "qwen4":
    aliases: ["qwen4-35b", "coding"]
    metadata:
      context_length: 524288
      max_output_tokens: 32768
      reasoning_mode: "always"
      reasoning_effort: "high"
      architecture:
        input_modalities: ["text", "image", "video"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\basalt\\bin\\basalt.exe serve
      C:\\Other\\AI\\Models\\qwen4-basalt\\Qwen4-35B-A3B-NVFP4.basalt
      --gpu 0 --host 127.0.0.1 --port \${PORT}
      --max-context 524288 --kv int8 --ple-io ram --vision dynamic --vram-reserve-mib 400
      --temperature 1.0 --top-p 0.95 --top-k 20 --min-p 0.0
    ttl: 600

  "qwen4-fast":
    aliases: ["qwen4-chat", "fast"]
    metadata:
      context_length: 524288
      max_output_tokens: 16384
      reasoning_mode: "none"
      reasoning_effort: "none"
      architecture:
        input_modalities: ["text", "image", "video"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\basalt\\bin\\basalt.exe serve
      C:\\Other\\AI\\Models\\qwen4-basalt\\Qwen4-35B-A3B-NVFP4.basalt
      --gpu 0 --host 127.0.0.1 --port \${PORT}
      --max-context 524288 --kv int8 --ple-io ram --vision dynamic --vram-reserve-mib 400
      --reasoning-effort none --temperature 0.7 --top-p 0.8 --top-k 20 --min-p 0.0 --presence-penalty 1.5
    ttl: 600

  "glimmer15-basalt":
    aliases: ["muse", "glimmer", "vision"]
    metadata:
      context_length: 98304
      max_output_tokens: 16384
      reasoning_mode: "hybrid"
      reasoning_effort: "high"
      architecture:
        input_modalities: ["text", "image", "video"]
        output_modalities: ["text"]
    proxy: "http://127.0.0.1:\${PORT}"
    cmd: >
      C:\\Other\\AI\\Engines\\basalt\\bin\\basalt.exe serve
      C:\\Other\\AI\\Models\\glimmer15-basalt\\Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt
      --gpu 0 --host 127.0.0.1 --port \${PORT}
      --max-context 98304 --kv int8 --spec 16 --vision dynamic --vram-reserve-mib 300
    ttl: 600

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

groups:
  "llm":
    swap: true
    exclusive: true
    members:
      - "qwen4"
      - "qwen4-fast"
      - "glimmer15-basalt"

  "audio":
    swap: false
    exclusive: false
    persistent: true
    members:
      - "whisper"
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
