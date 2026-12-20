export interface ReleaseFilesResponse {
  app: string;
  identifier: string;
  version: string;
  fileCount: number;
  totalBytes: number;
  files: Array<{
    relativePath: string;
    size: number;
    category: 'frontend' | 'rust' | 'ci' | 'docs' | 'config';
  }>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export async function invokeBackend<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return window.__TAURI_INTERNALS__!.invoke<T>(command, args);
}

export async function fetchReleaseManifestFiles(): Promise<ReleaseFilesResponse> {
  const response = await fetch('/api/release-files');
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json() as Promise<ReleaseFilesResponse>;
}

export function getExportZipUrl(version: string): string {
  const safe = encodeURIComponent(version.replace(/^v/, '').trim() || '0.1.0');
  return `/api/export-zip?version=${safe}`;
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
