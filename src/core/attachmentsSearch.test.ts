import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAttachmentKind,
  extractBase64FromDataUrl,
  formatAttachmentSize,
  formatWebSearchContext,
  mapAttachmentsToLlmPayloads,
  simulatePreviewWebSearch,
} from './attachmentsSearch';
import type { AttachmentItem } from '../types/mwai';

test('classifyAttachmentKind detects images, code, and binary documents', () => {
  assert.equal(classifyAttachmentKind('screen.png', 'image/png'), 'image');
  assert.equal(classifyAttachmentKind('photo.webp', ''), 'image');
  assert.equal(classifyAttachmentKind('main.rs', ''), 'code');
  assert.equal(classifyAttachmentKind('notes.txt', 'text/plain'), 'code');
  assert.equal(classifyAttachmentKind('archive.zip', 'application/zip'), 'document');
});

test('formatAttachmentSize formats bytes, KB, and MB', () => {
  assert.equal(formatAttachmentSize(0), '0 Б');
  assert.equal(formatAttachmentSize(512), '512 Б');
  assert.equal(formatAttachmentSize(2048), '2.0 КБ');
  assert.equal(formatAttachmentSize(2 * 1024 * 1024), '2.0 МБ');
});

test('extractBase64FromDataUrl strips data URI prefix', () => {
  assert.equal(extractBase64FromDataUrl('data:image/png;base64,iVBORw0KGgo='), 'iVBORw0KGgo=');
  assert.equal(extractBase64FromDataUrl('rawbase64'), 'rawbase64');
});

test('mapAttachmentsToLlmPayloads preserves image base64 and file text', () => {
  const items: AttachmentItem[] = [
    {
      id: '1',
      name: 'ui.png',
      sizeBytes: 1200,
      kind: 'image',
      mimeType: 'image/png',
      dataBase64: 'AAAA',
    },
    {
      id: '2',
      name: 'lib.rs',
      sizeBytes: 50,
      kind: 'code',
      mimeType: 'text/plain',
      textContent: 'fn main() {}',
    },
  ];
  const mapped = mapAttachmentsToLlmPayloads(items);
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].data_base64, 'AAAA');
  assert.equal(mapped[0].mime_type, 'image/png');
  assert.equal(mapped[1].text_content, 'fn main() {}');
});

test('formatWebSearchContext formats hits with links', () => {
  const res = simulatePreviewWebSearch('tauri v2');
  const ctx = formatWebSearchContext(res);
  assert.ok(ctx.includes('tauri v2'));
  assert.ok(ctx.includes('https://v2.tauri.app/'));
});
