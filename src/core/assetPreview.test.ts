import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeSvgDataUrl,
  classifyProjectAsset,
  formatBytesCompact,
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

test('buildSafeSvgDataUrl strips script tags and inline event handlers', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="alert(1)"><script>alert(2)</script><circle cx="12" cy="12" r="10" fill="#0ea5e9"/></svg>`;
  const url = buildSafeSvgDataUrl(dirty);
  assert.ok(url && url.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.doesNotMatch(decoded, /<script/i);
  assert.doesNotMatch(decoded, /onload=/i);
  assert.match(decoded, /<circle/);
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
