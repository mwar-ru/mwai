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

function encodeUtf8Base64(value: string): string {
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
  return Buffer.from(value, 'utf-8').toString('base64');
}

/**
 * Strips BOM/XML prolog/comments, script tags, and inline event handlers from SVG text,
 * ensures `xmlns="http://www.w3.org/2000/svg"` is present, and encodes as UTF-8 base64
 * so visual previews render reliably in Chromium, WebView2, and Android WebView.
 */
export function buildSafeSvgDataUrl(svgSource: string): string | null {
  const withoutBom = svgSource.replace(/^\uFEFF/, '').trim();
  if (!withoutBom) return null;

  const svgStartMatch = /<svg[\s>/]/i.exec(withoutBom);
  if (!svgStartMatch) return null;

  let sanitized = withoutBom
    .slice(svgStartMatch.index)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

  const openTagMatch = /^<svg\b[^>]*>/i.exec(sanitized);
  if (openTagMatch && !/\sxmlns\s*=/i.test(openTagMatch[0])) {
    const injected = openTagMatch[0].replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    sanitized = injected + sanitized.slice(openTagMatch[0].length);
  }

  return `data:image/svg+xml;base64,${encodeUtf8Base64(sanitized)}`;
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

export const MIN_PREVIEW_ZOOM = 0.02;
export const MAX_PREVIEW_ZOOM = 8;

export interface PreviewTransformState {
  zoom: number;
  panX: number;
  panY: number;
}

export function clampPreviewZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, zoom));
}

/**
 * Computes the largest scale <= 1 that fits an image completely inside BOTH the width
 * and height of a viewport box with adaptive padding on small panes.
 */
export function computeFitZoom(
  viewportWidth: number,
  viewportHeight: number,
  imageWidth: number,
  imageHeight: number,
  paddingPx = 16,
): number {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return 1;
  }
  const effectivePad = Math.max(
    2,
    Math.min(paddingPx, Math.floor(Math.min(viewportWidth, viewportHeight) * 0.12)),
  );
  const availW = Math.max(16, viewportWidth - effectivePad * 2);
  const availH = Math.max(16, viewportHeight - effectivePad * 2);
  const fit = Math.min(availW / imageWidth, availH / imageHeight, 1);
  return clampPreviewZoom(Math.round(fit * 1000) / 1000);
}

/**
 * Zooms toward a focal point `(focalX, focalY)` expressed relative to the viewport center
 * so the pixel under the cursor or pinch midpoint stays anchored.
 */
export function computeZoomAtPoint(
  current: PreviewTransformState,
  nextZoomRaw: number,
  focalOffsetX: number,
  focalOffsetY: number,
): PreviewTransformState {
  const prevZoom = clampPreviewZoom(current.zoom);
  const nextZoom = clampPreviewZoom(nextZoomRaw);
  if (Math.abs(nextZoom - prevZoom) < 1e-6) {
    return { zoom: nextZoom, panX: current.panX, panY: current.panY };
  }
  const ratio = nextZoom / prevZoom;
  const panX = focalOffsetX - (focalOffsetX - current.panX) * ratio;
  const panY = focalOffsetY - (focalOffsetY - current.panY) * ratio;
  return {
    zoom: Math.round(nextZoom * 1000) / 1000,
    panX: Math.round(panX * 100) / 100,
    panY: Math.round(panY * 100) / 100,
  };
}

/**
 * Computes wheel zoom multiplier from a WheelEvent deltaY (negative = zoom in).
 */
export function computeWheelNextZoom(currentZoom: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampPreviewZoom(currentZoom);
  const clampedDelta = Math.max(-240, Math.min(240, deltaY));
  const factor = Math.exp(-clampedDelta * 0.0025);
  return clampPreviewZoom(currentZoom * factor);
}

/**
 * Computes combined zoom + pan from a 2-pointer pinch gesture.
 */
export function computePinchTransform(params: {
  startState: PreviewTransformState;
  startDistance: number;
  currentDistance: number;
  startMidOffsetX: number;
  startMidOffsetY: number;
  currentMidOffsetX: number;
  currentMidOffsetY: number;
}): PreviewTransformState {
  const {
    startState,
    startDistance,
    currentDistance,
    startMidOffsetX,
    startMidOffsetY,
    currentMidOffsetX,
    currentMidOffsetY,
  } = params;
  if (!Number.isFinite(startDistance) || startDistance <= 1 || !Number.isFinite(currentDistance)) {
    return startState;
  }
  const targetZoom = clampPreviewZoom(startState.zoom * (currentDistance / startDistance));
  const anchored = computeZoomAtPoint(startState, targetZoom, startMidOffsetX, startMidOffsetY);
  return {
    zoom: anchored.zoom,
    panX: Math.round((anchored.panX + (currentMidOffsetX - startMidOffsetX)) * 100) / 100,
    panY: Math.round((anchored.panY + (currentMidOffsetY - startMidOffsetY)) * 100) / 100,
  };
}

