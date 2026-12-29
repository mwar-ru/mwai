import { invokeBackend, isTauriRuntime } from './transport';

export interface SyncBackupMeta {
  path: string;
  file_name: string;
  saved_at: string;
  device_name: string;
  platform: string;
  size_bytes: number;
  summary: string;
}

interface MwaiAndroidBridge {
  pickDirectory?: (callbackId: string, title?: string) => void;
  pickFile?: (callbackId: string, title?: string) => void;
  pickSaveFile?: (callbackId: string, title?: string, defaultName?: string, mimeType?: string) => void;
  readUriText?: (uri: string) => string;
  writeUriText?: (uri: string, content: string) => string;
}

interface PendingPicker {
  resolve: (value: string | null) => void;
  reject: (err: Error) => void;
}

type MwaiPickerWindow = Window & {
  MwaiAndroid?: MwaiAndroidBridge;
  __mwaiAndroidPickerResolve?: (callbackId: string, value: string | null) => void;
  __mwaiAndroidPickerReject?: (callbackId: string, message: string) => void;
};

const pendingAndroidPickers = new Map<string, PendingPicker>();
let pickerSeq = 0;

function getAndroidBridge(): MwaiAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as MwaiPickerWindow;
  if (!win.MwaiAndroid) return null;
  if (!win.__mwaiAndroidPickerResolve) {
    win.__mwaiAndroidPickerResolve = (callbackId: string, value: string | null) => {
      const entry = pendingAndroidPickers.get(callbackId);
      if (!entry) return;
      pendingAndroidPickers.delete(callbackId);
      const cleaned = typeof value === 'string' && value.trim() ? value.trim() : null;
      entry.resolve(cleaned);
    };
  }
  if (!win.__mwaiAndroidPickerReject) {
    win.__mwaiAndroidPickerReject = (callbackId: string, message: string) => {
      const entry = pendingAndroidPickers.get(callbackId);
      if (!entry) return;
      pendingAndroidPickers.delete(callbackId);
      entry.reject(new Error(message || 'Не удалось открыть системный диалог Android.'));
    };
  }
  return win.MwaiAndroid;
}

function runAndroidPicker(
  invoke: (bridge: MwaiAndroidBridge, callbackId: string) => boolean,
): Promise<string | null> {
  const bridge = getAndroidBridge();
  if (!bridge) {
    return Promise.reject(
      new Error('Системный диалог выбора недоступен в этой сборке Android.'),
    );
  }
  const callbackId = `picker-${Date.now()}-${++pickerSeq}`;
  return new Promise<string | null>((resolve, reject) => {
    pendingAndroidPickers.set(callbackId, { resolve, reject });
    try {
      const started = invoke(bridge, callbackId);
      if (!started) {
        pendingAndroidPickers.delete(callbackId);
        reject(new Error('Обновите APK mwai до v0.4.6 для системного выбора папок и файлов на Android.'));
      }
    } catch (err) {
      pendingAndroidPickers.delete(callbackId);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function isContentUri(path: string): boolean {
  return path.trim().startsWith('content://');
}

function inferMimeType(defaultName?: string, extensions?: string[]): string {
  const lowerName = (defaultName ?? '').toLowerCase();
  const extList = (extensions ?? []).map((e) => e.toLowerCase().replace(/^\./, ''));
  if (lowerName.endsWith('.json') || extList.includes('json')) return 'application/json';
  if (lowerName.endsWith('.md') || extList.includes('md')) return 'text/markdown';
  if (lowerName.endsWith('.txt') || extList.includes('txt')) return 'text/plain';
  if (lowerName.endsWith('.csv') || extList.includes('csv')) return 'text/csv';
  if (lowerName.endsWith('.pdf') || extList.includes('pdf')) return 'application/pdf';
  if (lowerName.endsWith('.docx') || extList.includes('docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lowerName.endsWith('.xlsx') || extList.includes('xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lowerName.endsWith('.pptx') || extList.includes('pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lowerName.endsWith('.png') || extList.includes('png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || extList.includes('jpg')) return 'image/jpeg';
  if (lowerName.endsWith('.svg') || extList.includes('svg')) return 'image/svg+xml';
  if (lowerName.endsWith('.mp3') || extList.includes('mp3')) return 'audio/mpeg';
  if (lowerName.endsWith('.wav') || extList.includes('wav')) return 'audio/wav';
  return 'application/octet-stream';
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export async function pickSystemDirectory(options?: {
  title?: string;
  defaultPath?: string;
}): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  if (isAndroidDevice()) {
    return runAndroidPicker((bridge, id) => {
      if (typeof bridge.pickDirectory !== 'function') return false;
      bridge.pickDirectory(id, options?.title ?? 'Выберите папку');
      return true;
    });
  }
  const res = await invokeBackend<string | null>('pick_directory', {
    title: options?.title ?? 'Выберите папку',
    defaultPath: options?.defaultPath?.trim() || null,
  });
  return res && res.trim() ? res.trim() : null;
}

export async function pickSystemFile(options?: {
  title?: string;
  defaultPath?: string;
  filterName?: string;
  extensions?: string[];
}): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  if (isAndroidDevice()) {
    return runAndroidPicker((bridge, id) => {
      if (typeof bridge.pickFile !== 'function') return false;
      bridge.pickFile(id, options?.title ?? 'Выберите файл');
      return true;
    });
  }
  const res = await invokeBackend<string | null>('pick_file', {
    title: options?.title ?? 'Выберите файл',
    defaultPath: options?.defaultPath?.trim() || null,
    filterName: options?.filterName ?? null,
    extensions: options?.extensions ?? null,
  });
  return res && res.trim() ? res.trim() : null;
}

export async function pickSystemSaveFile(options?: {
  title?: string;
  defaultPath?: string;
  defaultName?: string;
  filterName?: string;
  extensions?: string[];
}): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  if (isAndroidDevice()) {
    const mime = inferMimeType(options?.defaultName, options?.extensions);
    return runAndroidPicker((bridge, id) => {
      if (typeof bridge.pickSaveFile !== 'function') return false;
      bridge.pickSaveFile(
        id,
        options?.title ?? 'Сохранить файл',
        options?.defaultName ?? 'mwai-settings.json',
        mime,
      );
      return true;
    });
  }
  const res = await invokeBackend<string | null>('pick_save_file', {
    title: options?.title ?? 'Сохранить файл',
    defaultPath: options?.defaultPath?.trim() || null,
    defaultName: options?.defaultName ?? null,
    filterName: options?.filterName ?? null,
    extensions: options?.extensions ?? null,
  });
  return res && res.trim() ? res.trim() : null;
}

export async function readAbsTextFile(path: string): Promise<string | null> {
  const trimmed = path.trim();
  if (!isTauriRuntime() || !trimmed) return null;
  if (isAndroidDevice() && isContentUri(trimmed)) {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.readUriText !== 'function') {
      throw new Error('Чтение content:// URI недоступно в этой сборке Android.');
    }
    const parsed = JSON.parse(bridge.readUriText(trimmed)) as {
      ok: boolean;
      text?: string;
      error?: string;
    };
    if (!parsed.ok) {
      throw new Error(parsed.error || 'Не удалось прочитать выбранный файл Android.');
    }
    return parsed.text ?? '';
  }
  return invokeBackend<string>('read_text_file_abs', { path: trimmed });
}

export async function writeAbsTextFile(path: string, content: string): Promise<boolean> {
  const trimmed = path.trim();
  if (!isTauriRuntime() || !trimmed) return false;
  if (isAndroidDevice() && isContentUri(trimmed)) {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.writeUriText !== 'function') {
      throw new Error('Запись content:// URI недоступна в этой сборке Android.');
    }
    const parsed = JSON.parse(bridge.writeUriText(trimmed, content)) as {
      ok: boolean;
      error?: string;
    };
    if (!parsed.ok) {
      throw new Error(parsed.error || 'Не удалось записать выбранный файл Android.');
    }
    return true;
  }
  await invokeBackend<void>('write_text_file_abs', { path: trimmed, content });
  return true;
}

export async function writeSyncSettingsWithBackup(options: {
  path: string;
  content: string;
  deviceName?: string;
  platform?: string;
}): Promise<SyncBackupMeta[]> {
  const trimmed = options.path.trim();
  if (!isTauriRuntime() || !trimmed) return [];
  if (isAndroidDevice() && isContentUri(trimmed)) {
    await writeAbsTextFile(trimmed, options.content);
    return [];
  }
  return (
    (await invokeBackend<SyncBackupMeta[]>('write_sync_settings_with_backup', {
      path: trimmed,
      content: options.content,
      deviceName: options.deviceName?.trim() || null,
      platform: options.platform?.trim() || null,
    })) ?? []
  );
}

export async function listSyncSettingsBackups(path: string): Promise<SyncBackupMeta[]> {
  const trimmed = path.trim();
  if (!isTauriRuntime() || !trimmed || (isAndroidDevice() && isContentUri(trimmed))) return [];
  return (
    (await invokeBackend<SyncBackupMeta[]>('list_sync_settings_backups', { path: trimmed })) ?? []
  );
}

export async function restoreSyncSettingsBackup(backupPath: string): Promise<string> {
  const res = await invokeBackend<string>('restore_sync_settings_backup', {
    backupPath: backupPath.trim(),
  });
  if (res === null) {
    throw new Error('Не удалось прочитать резервную копию.');
  }
  return res;
}
