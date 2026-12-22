import { invokeBackend, isTauriRuntime } from './transport';

export interface StorageRootInfo {
  label: string;
  path: string;
  writable: boolean;
}

export interface FsBrowseEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size_bytes?: number | null;
}

export interface FsBrowseResult {
  current_path: string;
  parent_path?: string | null;
  entries: FsBrowseEntry[];
}

export interface SyncBackupMeta {
  path: string;
  file_name: string;
  saved_at: string;
  device_name: string;
  platform: string;
  size_bytes: number;
  summary: string;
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
  if (!isTauriRuntime() || !path.trim()) return null;
  return invokeBackend<string>('read_text_file_abs', { path: path.trim() });
}

export async function writeAbsTextFile(path: string, content: string): Promise<boolean> {
  if (!isTauriRuntime() || !path.trim()) return false;
  await invokeBackend<void>('write_text_file_abs', { path: path.trim(), content });
  return true;
}

export async function getPlatformStorageRoots(): Promise<StorageRootInfo[]> {
  if (!isTauriRuntime()) return [];
  return (await invokeBackend<StorageRootInfo[]>('get_platform_storage_roots')) ?? [];
}

export async function listFilesystemEntries(options: {
  path?: string;
  includeFiles?: boolean;
  extensions?: string[];
}): Promise<FsBrowseResult> {
  const res = await invokeBackend<FsBrowseResult>('list_filesystem_entries', {
    path: options.path?.trim() || null,
    includeFiles: Boolean(options.includeFiles),
    extensions: options.extensions && options.extensions.length > 0 ? options.extensions : null,
  });
  if (!res) {
    throw new Error('Файловая система недоступна в текущем окружении.');
  }
  return res;
}

export async function createDirectoryAbs(path: string): Promise<string> {
  const res = await invokeBackend<string>('create_directory_abs', { path: path.trim() });
  if (!res) {
    throw new Error('Не удалось создать папку.');
  }
  return res;
}

export async function writeSyncSettingsWithBackup(options: {
  path: string;
  content: string;
  deviceName?: string;
  platform?: string;
}): Promise<SyncBackupMeta[]> {
  if (!isTauriRuntime() || !options.path.trim()) return [];
  return (
    (await invokeBackend<SyncBackupMeta[]>('write_sync_settings_with_backup', {
      path: options.path.trim(),
      content: options.content,
      deviceName: options.deviceName?.trim() || null,
      platform: options.platform?.trim() || null,
    })) ?? []
  );
}

export async function listSyncSettingsBackups(path: string): Promise<SyncBackupMeta[]> {
  if (!isTauriRuntime() || !path.trim()) return [];
  return (
    (await invokeBackend<SyncBackupMeta[]>('list_sync_settings_backups', { path: path.trim() })) ??
    []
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
