import type { PlatformKind } from '../types/mwai';
import { parseChangelogMarkdownSections, type ReleaseHistoryItem } from './patchNotes';

export const DEFAULT_GITHUB_REPO = 'mwar-ru/mwai';
export const FALLBACK_APP_VERSION = '0.7.10';

export interface AppVersionInfo {
  version: string;
  os: string;
  arch: string;
  platform_key: string;
  repo: string;
  os_display?: string;
  device_name?: string;
}

export interface ReleaseAssetInfo {
  name: string;
  size: number;
  sha256: string;
  download_url: string;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  tag: string;
  has_update: boolean;
  release_url: string;
  published_at: string;
  notes: string;
  platform_key: string;
  matched_asset: ReleaseAssetInfo | null;
}

export interface UpdateProgress {
  active: boolean;
  asset_name: string;
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  stage: string;
}

export interface InstallOutcome {
  status: string;
  file_path: string;
  sha256_verified: boolean;
  message: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  html_url?: string;
  published_at?: string;
  body?: string;
  assets?: Array<{
    name?: string;
    size?: number;
    browser_download_url?: string;
  }>;
}

interface MwaiAndroidBridge {
  installApk?: (filePath: string) => string;
  setSystemBarTheme?: (isDark: boolean) => void;
}

declare global {
  interface Window {
    MwaiAndroid?: MwaiAndroidBridge;
  }
}

interface ReleaseManifestPayload {
  assets?: Array<{
    name?: string;
    sha256?: string;
  }>;
}

export function normalizeSemver(raw: string): [number, number, number, string | null] {
  const cleaned = raw.trim().replace(/^[vV]+/, '');
  const dashIdx = cleaned.indexOf('-');
  const core = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const pre = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : null;
  const parts = core.split('.');
  const major = Number.parseInt(parts[0] ?? '0', 10) || 0;
  const minor = Number.parseInt(parts[1] ?? '0', 10) || 0;
  const patch = Number.parseInt(parts[2] ?? '0', 10) || 0;
  return [major, minor, patch, pre];
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const [ma, nia, pa, prea] = normalizeSemver(a);
  const [mb, nib, pb, preb] = normalizeSemver(b);
  if (ma !== mb) return ma > mb ? 1 : -1;
  if (nia !== nib) return nia > nib ? 1 : -1;
  if (pa !== pb) return pa > pb ? 1 : -1;
  if (prea === preb) return 0;
  if (prea === null) return 1;
  if (preb === null) return -1;
  return prea > preb ? 1 : -1;
}

export function platformKindToKey(platform: PlatformKind): string {
  switch (platform) {
    case 'windows':
      return 'windows-x64';
    case 'linux':
      return 'linux-x64';
    case 'android':
      return 'android-arm64';
    case 'macos':
      return 'macos-arm64';
    default:
      return 'windows-x64';
  }
}

export function selectAssetForPlatform(
  assets: ReleaseAssetInfo[],
  platformKey: string,
): ReleaseAssetInfo | null {
  const suffixes =
    platformKey === 'windows-x64'
      ? ['windows-x64.exe', 'windows-x64.msi']
      : platformKey === 'linux-x64'
        ? ['linux-x64.appimage', 'linux-x64.deb']
        : platformKey === 'android-arm64'
          ? ['android-arm64.apk', '.apk']
          : [];

  for (const suffix of suffixes) {
    const match = assets.find((a) => a.name.toLowerCase().endsWith(suffix));
    if (match) return match;
  }
  return null;
}

/**
 * Builds the deterministic GitHub Releases CDN direct asset descriptor
 * matching `.github/workflows/release.yml` naming rules so 1-click download
 * works from patch notes (`CHANGELOG.md`) even when GitHub REST API returns 403.
 */
export function buildDirectReleaseAsset(
  repo: string,
  tag: string,
  version: string,
  platformKey: string,
): ReleaseAssetInfo | null {
  const safeRepo = sanitizeRepo(repo);
  const cleanVer = version.trim().replace(/^[vV]+/, '');
  if (!cleanVer) return null;
  const safeTag = tag.trim() || `v${cleanVer}`;
  let name = '';
  if (platformKey === 'windows-x64') {
    name = `mwai-v${cleanVer}-windows-x64.exe`;
  } else if (platformKey === 'linux-x64') {
    name = `mwai-v${cleanVer}-linux-x64.AppImage`;
  } else if (platformKey === 'android-arm64') {
    name = `mwai-v${cleanVer}-android-arm64.apk`;
  } else {
    return null;
  }
  return {
    name,
    size: 0,
    sha256: '',
    download_url: `https://github.com/${safeRepo}/releases/download/${safeTag}/${name}`,
  };
}

export function isTrustedDownloadUrl(url: string): boolean {
  return (
    url.startsWith('https://github.com/') ||
    url.startsWith('https://objects.githubusercontent.com/') ||
    url.startsWith('https://release-assets.githubusercontent.com/')
  );
}

export function sanitizeRepo(raw?: string): string {
  const candidate = (raw ?? DEFAULT_GITHUB_REPO).trim();
  if (/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(candidate)) {
    return candidate;
  }
  return DEFAULT_GITHUB_REPO;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function parseGitHubReleaseCheck(
  payload: GitHubReleasePayload,
  currentVersion: string,
  platformKey: string,
  manifest?: ReleaseManifestPayload | null,
): UpdateCheckResult {
  const tag = String(payload.tag_name ?? '').trim();
  const latestVersion = tag.replace(/^[vV]+/, '');
  const shaMap = new Map<string, string>();
  for (const item of manifest?.assets ?? []) {
    if (item.name && item.sha256) {
      shaMap.set(item.name, item.sha256);
    }
  }
  const assets: ReleaseAssetInfo[] = (payload.assets ?? [])
    .filter((a) => a.name && a.name !== 'release-manifest.json' && a.browser_download_url)
    .map((a) => {
      const name = String(a.name);
      return {
        name,
        size: Number(a.size ?? 0),
        sha256: shaMap.get(name) ?? '',
        download_url: String(a.browser_download_url),
      };
    });

  return {
    current_version: currentVersion,
    latest_version: latestVersion || currentVersion,
    tag: tag || `v${currentVersion}`,
    has_update: Boolean(latestVersion) && compareSemver(latestVersion, currentVersion) === 1,
    release_url: String(payload.html_url ?? `https://github.com/${DEFAULT_GITHUB_REPO}/releases`),
    published_at: String(payload.published_at ?? ''),
    notes: String(payload.body ?? ''),
    platform_key: platformKey,
    matched_asset: selectAssetForPlatform(assets, platformKey),
  };
}

export interface ReleaseManifestJson {
  version?: string;
  tag?: string;
  published_at?: string;
  assets?: Array<{
    name?: string;
    size?: number;
    sha256?: string;
    download_url?: string;
  }>;
}

export function parseReleaseManifestCheck(
  manifest: ReleaseManifestJson,
  repo: string,
  currentVersion: string,
  platformKey: string,
  notes = '',
): UpdateCheckResult {
  const safeRepo = sanitizeRepo(repo);
  const rawTag = String(manifest.tag ?? '').trim();
  const rawVersion = String(manifest.version ?? '').trim().replace(/^[vV]+/, '');
  const latestVersion = rawVersion || rawTag.replace(/^[vV]+/, '') || currentVersion;
  const tag = rawTag || `v${latestVersion}`;
  const assets: ReleaseAssetInfo[] = (manifest.assets ?? [])
    .filter((a) => a.name && a.name !== 'release-manifest.json')
    .map((a) => {
      const name = String(a.name);
      return {
        name,
        size: Number(a.size ?? 0),
        sha256: String(a.sha256 ?? ''),
        download_url:
          String(a.download_url ?? '').trim() ||
          `https://github.com/${safeRepo}/releases/download/${tag}/${name}`,
      };
    });

  return {
    current_version: currentVersion,
    latest_version: latestVersion,
    tag,
    has_update: compareSemver(latestVersion, currentVersion) === 1,
    release_url: `https://github.com/${safeRepo}/releases/tag/${tag}`,
    published_at: String(manifest.published_at ?? ''),
    notes,
    platform_key: platformKey,
    matched_asset: selectAssetForPlatform(assets, platformKey),
  };
}

export function parseChangelogHistoryFromRaw(
  markdown: string,
  repo: string,
): ReleaseHistoryItem[] {
  const safeRepo = sanitizeRepo(repo);
  return parseChangelogMarkdownSections(markdown).map((item) => ({
    ...item,
    html_url: `https://github.com/${safeRepo}/releases/tag/${item.tag}`,
    source: 'github' as const,
  }));
}

export function isTransientUpdaterError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  if (!msg) return false;
  return (
    /unreachable|timeout|timed out|network|dns|connect|connection|reset|eof|tls|ssl|socket|broken pipe|http\s*(408|425|429|5\d\d)|manifest.*(unreachable|http\s*5\d\d|http\s*429|parse|read error)|failed to fetch|temporarily|bad gateway|service unavailable|gateway timeout/.test(
      msg,
    )
  );
}

export async function runUpdaterCheckWithRetry<T>(
  fn: () => Promise<T>,
  opts?: {
    maxAttempts?: number;
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<T> {
  const maxAttempts = Math.max(1, opts?.maxAttempts ?? 2);
  const baseDelayMs = Math.max(0, opts?.delayMs ?? 1200);
  const sleep =
    opts?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientUpdaterError(err)) {
        throw err;
      }
      await sleep(baseDelayMs * attempt);
    }
  }
  throw lastErr;
}

export async function checkForUpdatesWeb(
  repo: string,
  currentVersion: string,
  platform: PlatformKind,
): Promise<UpdateCheckResult> {
  const safeRepo = sanitizeRepo(repo);
  const platformKey = platformKindToKey(platform);

  // 1. Primary (zero GitHub API rate limit): raw CHANGELOG.md on raw.githubusercontent.com (CORS-friendly)
  let rawHistory: ReleaseHistoryItem[] = [];
  try {
    const rawRes = await fetch(`https://raw.githubusercontent.com/${safeRepo}/main/CHANGELOG.md`);
    if (rawRes.ok) {
      const md = await rawRes.text();
      rawHistory = parseChangelogHistoryFromRaw(md, safeRepo);
    }
  } catch {
    // Continue to next source
  }

  // Try raw package.json as lightweight version corroboration (zero API quota)
  let rawPkgVersion = '';
  try {
    const pkgRes = await fetch(`https://raw.githubusercontent.com/${safeRepo}/main/package.json`);
    if (pkgRes.ok) {
      const pkg = (await pkgRes.json()) as { version?: string };
      if (typeof pkg.version === 'string') {
        rawPkgVersion = pkg.version.trim().replace(/^[vV]+/, '');
      }
    }
  } catch {
    // Ignore
  }

  if (rawHistory.length > 0 || rawPkgVersion) {
    const topHist = rawHistory[0];
    const latestVersion =
      topHist && (!rawPkgVersion || compareSemver(topHist.version, rawPkgVersion) >= 0)
        ? topHist.version
        : rawPkgVersion;
    const tag = `v${latestVersion}`;
    const hasUpdate = compareSemver(latestVersion, currentVersion) === 1;
    return {
      current_version: currentVersion,
      latest_version: latestVersion,
      tag,
      has_update: hasUpdate,
      release_url: `https://github.com/${safeRepo}/releases/tag/${tag}`,
      published_at: topHist?.published_at ?? '',
      notes: topHist?.body ?? '',
      platform_key: platformKey,
      matched_asset: hasUpdate
        ? buildDirectReleaseAsset(safeRepo, tag, latestVersion, platformKey)
        : null,
    };
  }

  // 2. Fallback: GitHub REST API
  const res = await fetch(`https://api.github.com/repos/${safeRepo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    throw new Error(`GitHub HTTP ${res.status}`);
  }
  const payload = (await res.json()) as GitHubReleasePayload;
  return parseGitHubReleaseCheck(payload, currentVersion, platformKey, null);
}

export async function fetchAllReleasesWeb(repo: string): Promise<ReleaseHistoryItem[]> {
  const safeRepo = sanitizeRepo(repo);

  // 1. Primary (zero GitHub API rate limit): raw CHANGELOG.md
  try {
    const rawRes = await fetch(`https://raw.githubusercontent.com/${safeRepo}/main/CHANGELOG.md`);
    if (rawRes.ok) {
      const md = await rawRes.text();
      const parsed = parseChangelogHistoryFromRaw(md, safeRepo);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback to REST API below
  }

  // 2. Fallback: GitHub REST API
  const res = await fetch(`https://api.github.com/repos/${safeRepo}/releases?per_page=100`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const list = (await res.json()) as GitHubReleasePayload[];
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => !item.draft && item.tag_name)
    .map((item) => {
      const tag = String(item.tag_name ?? '').trim();
      const version = tag.replace(/^[vV]+/, '');
      return {
        version,
        tag,
        name: String(item.name ?? tag),
        published_at: String(item.published_at ?? ''),
        body: String(item.body ?? ''),
        html_url: String(item.html_url ?? `https://github.com/${safeRepo}/releases/tag/${tag}`),
        source: 'github' as const,
      };
    });
}

export function installAndroidApk(
  filePath: string,
): 'launched' | 'needs_permission' | 'unavailable' | string {
  const bridge = typeof window !== 'undefined' ? window.MwaiAndroid : undefined;
  if (!bridge || typeof bridge.installApk !== 'function') {
    return 'unavailable';
  }
  try {
    return bridge.installApk(filePath) || 'launched';
  } catch (err) {
    return err instanceof Error ? `error:${err.message}` : 'error:unknown';
  }
}

export function setNativeSystemBarTheme(isDark: boolean): void {
  const bridge = typeof window !== 'undefined' ? window.MwaiAndroid : undefined;
  if (!bridge || typeof bridge.setSystemBarTheme !== 'function') return;
  try {
    bridge.setSystemBarTheme(isDark);
  } catch {
    // Ignore on non-Android or older shell
  }
}
