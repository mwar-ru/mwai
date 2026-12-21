export type ProjectAssetKind = 'image' | 'svg' | 'audio' | 'text';

export interface ProjectFilePreviewData {
  kind: ProjectAssetKind;
  mimeType: string;
  sizeBytes?: number;
  text?: string;
  dataUrl?: string;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  ico: 'image/x-icon',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
};

export function getFileExtension(pathOrName: string): string {
  const clean = pathOrName.trim().split(/[?#]/)[0] ?? '';
  const base = clean.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

export function classifyProjectAsset(pathOrName: string): {
  kind: ProjectAssetKind;
  mimeType: string;
  ext: string;
} {
  const ext = getFileExtension(pathOrName);
  if (ext === 'svg') {
    return { kind: 'svg', mimeType: 'image/svg+xml', ext };
  }
  if (ext && IMAGE_MIME_BY_EXT[ext]) {
    return { kind: 'image', mimeType: IMAGE_MIME_BY_EXT[ext], ext };
  }
  if (ext && AUDIO_MIME_BY_EXT[ext]) {
    return { kind: 'audio', mimeType: AUDIO_MIME_BY_EXT[ext], ext };
  }
  return { kind: 'text', mimeType: 'text/plain;charset=utf-8', ext };
}

export function formatBytesCompact(sizeBytes?: number): string {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) return '';
  if (sizeBytes < 1024) return `${Math.round(sizeBytes)} Б`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} КБ`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} МБ`;
}

/**
 * Strips script tags and inline event handlers from SVG text before rendering
 * inside an <img> data URL so visual previews are always safe and sandboxed.
 */
export function buildSafeSvgDataUrl(svgSource: string): string | null {
  const trimmed = svgSource.trim();
  if (!trimmed || !/<svg[\s>]/i.test(trimmed)) return null;
  const sanitized = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
  const encoded = encodeURIComponent(sanitized)
    .replace(/'/g, '%27')
    .replace(/"/g, '%22');
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}

export function normalizeAssetPreviewFromRaw(
  pathOrName: string,
  rawContent: string,
  sizeBytes?: number,
): ProjectFilePreviewData {
  const { kind, mimeType } = classifyProjectAsset(pathOrName);
  if (kind === 'svg') {
    const isDataUrl = rawContent.trim().startsWith('data:image/svg+xml');
    const dataUrl = isDataUrl ? rawContent.trim() : buildSafeSvgDataUrl(rawContent) ?? undefined;
    return {
      kind: 'svg',
      mimeType,
      sizeBytes: sizeBytes ?? rawContent.length,
      text: isDataUrl ? undefined : rawContent,
      dataUrl,
    };
  }
  if (kind === 'image' || kind === 'audio') {
    const trimmed = rawContent.trim();
    const dataUrl = trimmed.startsWith('data:')
      ? trimmed
      : trimmed
        ? `data:${mimeType};base64,${trimmed}`
        : undefined;
    return {
      kind,
      mimeType,
      sizeBytes,
      dataUrl,
    };
  }
  return {
    kind: 'text',
    mimeType,
    sizeBytes: sizeBytes ?? rawContent.length,
    text: rawContent,
  };
}
