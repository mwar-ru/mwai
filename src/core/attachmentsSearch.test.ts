import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAttachmentKind,
  encodePcm16MonoWav,
  extractBase64FromDataUrl,
  formatAttachmentSize,
  formatRecordingDuration,
  formatWebSearchContext,
  inferAudioFormat,
  isLikelyBinaryBytes,
  mapAttachmentsToLlmPayloads,
  simulatePreviewWebSearch,
} from './attachmentsSearch';
import type { AttachmentItem } from '../types/mwai';

test('classifyAttachmentKind detects images, audio, video, pdf, code, and binary documents', () => {
  assert.equal(classifyAttachmentKind('screen.png', 'image/png'), 'image');
  assert.equal(classifyAttachmentKind('photo.webp', ''), 'image');
  assert.equal(classifyAttachmentKind('voice.wav', 'audio/wav'), 'audio');
  assert.equal(classifyAttachmentKind('clip.mp3', ''), 'audio');
  assert.equal(classifyAttachmentKind('demo.mp4', 'video/mp4'), 'video');
  assert.equal(classifyAttachmentKind('spec.pdf', 'application/pdf'), 'pdf');
  assert.equal(classifyAttachmentKind('main.rs', ''), 'code');
  assert.equal(classifyAttachmentKind('notes.txt', 'text/plain'), 'code');
  assert.equal(classifyAttachmentKind('archive.zip', 'application/zip'), 'document');
});

test('inferAudioFormat, formatRecordingDuration, isLikelyBinaryBytes, and encodePcm16MonoWav work cleanly', () => {
  assert.equal(inferAudioFormat('audio/wav', 'note.bin'), 'wav');
  assert.equal(inferAudioFormat('audio/mpeg', 'track.mp3'), 'mp3');
  assert.equal(inferAudioFormat('', 'voice.ogg'), 'ogg');
  assert.equal(formatRecordingDuration(0), '0:00');
  assert.equal(formatRecordingDuration(75), '1:15');

  assert.equal(isLikelyBinaryBytes(new Uint8Array([0x00, 0x01, 0x02, 0x65])), true);
  assert.equal(isLikelyBinaryBytes(new TextEncoder().encode('hello world\nline 2')), false);

  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = encodePcm16MonoWav(samples, 16000);
  assert.equal(wav.byteLength, 44 + samples.length * 2);
  const ascii = new TextDecoder().decode(wav.slice(0, 12));
  assert.equal(ascii.slice(0, 4), 'RIFF');
  assert.equal(ascii.slice(8, 12), 'WAVE');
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

test('simulatePreviewWebSearch compacts multi-line prompts to a short URL query', () => {
  const res = simulatePreviewWebSearch(
    'Создай интерактивное HTML-демо проекта «llama-swap-configs» строго во встроенной папке\n\n1. Много деталей',
  );
  assert.ok(res.query.length <= 64);
  assert.ok(!res.hits[0].url.includes('%0A'));
  assert.ok(res.hits[0].url.length < 350);
});
