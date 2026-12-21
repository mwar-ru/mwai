import { invokeBackend, isTauriRuntime } from './transport';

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
