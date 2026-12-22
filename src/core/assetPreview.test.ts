import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeSvgDataUrl,
  clampPreviewZoom,
  classifyProjectAsset,
  computeFitZoom,
  computePinchTransform,
  computeWheelNextZoom,
  computeZoomAtPoint,
  formatBytesCompact,
  MAX_PREVIEW_ZOOM,
  MIN_PREVIEW_ZOOM,
  normalizeAssetPreviewFromRaw,
} from './assetPreview';

test('classifyProjectAsset recognizes png, ico, svg, audio, and code files', () => {
  assert.deepEqual(classifyProjectAsset('assets/icon.png'), {
    kind: 'image',
    mimeType: 'image/png',
    ext: 'png',
  });
  assert.deepEqual(classifyProjectAsset('src-tauri/icons/icon.ico'), {
    kind: 'image',
    mimeType: 'image/x-icon',
    ext: 'ico',
  });
  assert.deepEqual(classifyProjectAsset('public/logo.SVG'), {
    kind: 'svg',
    mimeType: 'image/svg+xml',
    ext: 'svg',
  });
  assert.deepEqual(classifyProjectAsset('assets/chime.wav'), {
    kind: 'audio',
    mimeType: 'audio/wav',
    ext: 'wav',
  });
  assert.equal(classifyProjectAsset('src/App.tsx').kind, 'text');
});

test('buildSafeSvgDataUrl strips script tags, inline handlers, XML prolog and injects xmlns', () => {
  const dirty = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<!-- comment -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(2)</script><circle cx="12" cy="12" r="10" fill="#0ea5e9"/><text>Привет</text></svg>`;
  const url = buildSafeSvgDataUrl(dirty);
  assert.ok(url && url.startsWith('data:image/svg+xml;base64,'));
  const b64 = url.slice('data:image/svg+xml;base64,'.length);
  const decoded = Buffer.from(b64, 'base64').toString('utf-8');
  assert.ok(decoded.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.doesNotMatch(decoded, /<script/i);
  assert.doesNotMatch(decoded, /onload=/i);
  assert.match(decoded, /fill="#0ea5e9"/);
  assert.match(decoded, /<text>Привет<\/text>/);
  assert.equal(buildSafeSvgDataUrl('not an svg'), null);
});

test('normalizeAssetPreviewFromRaw and formatBytesCompact produce expected payloads', () => {
  const svgPreview = normalizeAssetPreviewFromRaw(
    'assets/logo.svg',
    '<svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>',
  );
  assert.equal(svgPreview.kind, 'svg');
  assert.ok(svgPreview.text?.includes('<rect'));
  assert.ok(svgPreview.dataUrl?.startsWith('data:image/svg+xml'));

  const imgPreview = normalizeAssetPreviewFromRaw(
    'assets/icon.png',
    'data:image/png;base64,iVBORw0KGgo=',
    2048,
  );
  assert.equal(imgPreview.kind, 'image');
  assert.equal(imgPreview.dataUrl, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(formatBytesCompact(512), '512 Б');
  assert.equal(formatBytesCompact(2048), '2.0 КБ');
});

test('preview pan/zoom/pinch math clamps bounds, anchors focal point, and tracks 2-finger pinch', () => {
  assert.equal(clampPreviewZoom(0.01), MIN_PREVIEW_ZOOM);
  assert.equal(clampPreviewZoom(99), MAX_PREVIEW_ZOOM);
  assert.equal(clampPreviewZoom(Number.NaN), 1);

  // Large 2000x1000 image fits inside 448x248 box (minus 24px padding each side -> 400x200)
  assert.equal(computeFitZoom(448, 248, 2000, 1000, 24), 0.2);
  // Small 128x128 icon stays at 100% rather than upscaling on fit
  assert.equal(computeFitZoom(448, 248, 128, 128, 24), 1);
  // Tall portrait screenshot fits BOTH width and height inside a short pane without clamping to 10%
  const tallFit = computeFitZoom(220, 120, 771, 1367, 12);
  assert.ok(tallFit < 0.1 && tallFit > 0.05, `expected tallFit in (0.05, 0.1), got ${tallFit}`);
  assert.ok(1367 * tallFit <= 120);

  // Wheel up zooms in, wheel down zooms out
  assert.ok(computeWheelNextZoom(1, -120) > 1);
  assert.ok(computeWheelNextZoom(1, 120) < 1);

  // Zooming 2x toward focal point (50, 0) shifts panX to -50 so the focal point stays stationary
  const anchored = computeZoomAtPoint({ zoom: 1, panX: 0, panY: 0 }, 2, 50, 0);
  assert.equal(anchored.zoom, 2);
  assert.equal(anchored.panX, -50);
  assert.equal(anchored.panY, 0);

  // 2-finger pinch doubling distance & shifting midpoint by (+20, -10)
  const pinched = computePinchTransform({
    startState: { zoom: 1, panX: 0, panY: 0 },
    startDistance: 100,
    currentDistance: 200,
    startMidOffsetX: 10,
    startMidOffsetY: 0,
    currentMidOffsetX: 30,
    currentMidOffsetY: -10,
  });
  assert.equal(pinched.zoom, 2);
  assert.equal(pinched.panX, 10); // -10 (anchor) + 20 (mid shift)
  assert.equal(pinched.panY, -10);
});

