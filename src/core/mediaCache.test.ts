import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMediaCacheKey,
  buildProjectSeedFromChat,
  collectReferencedMediaKeys,
  inferMediaFileExtension,
  isHistoryMediaMirrorEnabled,
  resolveHistoryMediaBaseDir,
  stripBinaryAttachmentsForLocalStorage,
} from './mediaCache';
import { mapAttachmentsToLlmPayloads } from './attachmentsSearch';
import { mapRustMessagesToUi, mapUiMessagesToRust } from './persistence';
import type { ChatSession, MessageItem } from '../types/mwai';

test('buildMediaCacheKey and inferMediaFileExtension produce safe deterministic filenames', () => {
  assert.equal(inferMediaFileExtension('image/png', 'shot.png', 'image'), 'png');
  assert.equal(inferMediaFileExtension('audio/ogg;codecs=opus', 'voice.ogg', 'audio'), 'ogg');
  assert.equal(inferMediaFileExtension('', 'clip.MP4', 'video'), 'mp4');

  const key = buildMediaCacheKey({
    id: 'att-123/456',
    name: 'screenshot.png',
    kind: 'image',
    mimeType: 'image/png',
  });
  assert.equal(key, 'att-123_456.png');
  assert.equal(
    buildMediaCacheKey({
      id: 'att-999',
      name: 'voice.wav',
      kind: 'audio',
      mimeType: 'audio/wav',
      mediaCacheKey: 'existing-key.wav',
    }),
    'existing-key.wav',
  );
});

test('collectReferencedMediaKeys and stripBinaryAttachmentsForLocalStorage preserve keys and drop heavy blobs', () => {
  const msgs: MessageItem[] = [
    {
      id: 'u-1',
      role: 'user',
      content: 'Посмотри скрин',
      createdAt: '2026-12-24T10:00:00.000Z',
      inContext: true,
      temporaryContext: false,
      attachments: [
        {
          id: 'att-img-1',
          name: 'screen.png',
          sizeBytes: 12000,
          kind: 'image',
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,AAAA',
          dataBase64: 'AAAA',
          skipBinaryForLlm: true,
        },
        {
          id: 'att-audio-1',
          name: 'voice.wav',
          sizeBytes: 8000,
          kind: 'audio',
          mimeType: 'audio/wav',
          dataUrl: 'data:audio/wav;base64,BBBB',
          dataBase64: 'BBBB',
          mediaCacheKey: 'att-audio-1.wav',
        },
      ],
    },
  ];

  // skipBinaryForLlm must prevent sending raw base64 to text-only LLMs while preserving native ones
  const llmPayloads = mapAttachmentsToLlmPayloads(msgs[0].attachments);
  assert.equal(llmPayloads[0].data_base64, null);
  assert.equal(llmPayloads[1].data_base64, 'BBBB');

  const slim = stripBinaryAttachmentsForLocalStorage(msgs);
  assert.equal(slim[0].attachments?.[0].dataUrl, undefined);
  assert.equal(slim[0].attachments?.[0].dataBase64, undefined);
  assert.equal(slim[0].attachments?.[0].mediaCacheKey, 'att-img-1.png');
  assert.equal(slim[0].attachments?.[1].mediaCacheKey, 'att-audio-1.wav');

  const refs = collectReferencedMediaKeys(slim);
  assert.deepEqual(refs.sort(), ['att-audio-1.wav', 'att-img-1.png']);

  // Rust persistence roundtrip preserves attachments + mediaCacheKey + skipBinaryForLlm
  const rustMsgs = mapUiMessagesToRust(slim);
  assert.equal(rustMsgs[0].attachments?.length, 2);
  assert.equal(rustMsgs[0].attachments?.[0].media_cache_key, 'att-img-1.png');
  assert.equal(rustMsgs[0].attachments?.[0].skip_binary_for_llm, true);
  const backToUi = mapRustMessagesToUi(rustMsgs);
  assert.equal(backToUi[0].attachments?.[0].mediaCacheKey, 'att-img-1.png');
  assert.equal(backToUi[0].attachments?.[0].skipBinaryForLlm, true);
  assert.equal(backToUi[0].attachments?.[1].mediaCacheKey, 'att-audio-1.wav');
});

test('resolveHistoryMediaBaseDir respects separate toggles for chats and projects', () => {
  const baseSettings = {
    chatsFolder: 'C:\\OneDrive\\mwai\\chats',
    projectsContextFolder: 'C:\\OneDrive\\mwai\\projects',
    saveChatMediaToHistoryFolder: false,
    saveProjectMediaToHistoryFolder: false,
  };
  assert.equal(isHistoryMediaMirrorEnabled('chat', baseSettings), false);
  assert.equal(resolveHistoryMediaBaseDir('chat', baseSettings), null);
  assert.equal(resolveHistoryMediaBaseDir('agent', baseSettings), null);

  assert.equal(
    resolveHistoryMediaBaseDir('chat', { ...baseSettings, saveChatMediaToHistoryFolder: true }),
    'C:\\OneDrive\\mwai\\chats',
  );
  assert.equal(
    resolveHistoryMediaBaseDir('agent', {
      ...baseSettings,
      saveProjectMediaToHistoryFolder: true,
    }),
    'C:\\OneDrive\\mwai\\projects',
  );
  assert.equal(
    resolveHistoryMediaBaseDir('agent', {
      ...baseSettings,
      projectsContextFolder: '<AppData>/projects',
      saveProjectMediaToHistoryFolder: true,
    }),
    'C:\\OneDrive\\mwai\\chats',
  );
});

test('buildProjectSeedFromChat carries messages, system prompt, and media keys cleanly', () => {
  const chat: ChatSession = {
    id: 'chat-1',
    title: 'Архитектура бота',
    autoTitled: false,
    systemPrompt: 'Пиши на TypeScript строго без any.',
    storageFile: 'chat-1.json',
    updatedAt: '2026-12-24T10:00:00.000Z',
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: 'Сделаем бота',
        createdAt: '2026-12-24T10:00:00.000Z',
        inContext: true,
        temporaryContext: false,
        interrupted: true,
        attachments: [
          {
            id: 'att-1',
            name: 'schema.png',
            sizeBytes: 5000,
            kind: 'image',
            mimeType: 'image/png',
            mediaCacheKey: 'att-1.png',
          },
        ],
      },
    ],
  };

  const fullSeed = buildProjectSeedFromChat(chat, {
    projectName: 'Новый бот',
    includeMessages: true,
    includeSystemPrompt: true,
  });
  assert.match(fullSeed.description, /Пиши на TypeScript/);
  assert.match(fullSeed.description, /Архитектура бота/);
  assert.equal(fullSeed.initialMessages.length, 1);
  assert.equal(fullSeed.initialMessages[0].interrupted, undefined);
  assert.deepEqual(fullSeed.referencedMediaKeys, ['att-1.png']);

  const emptySeed = buildProjectSeedFromChat(chat, {
    projectName: 'Архитектура бота',
    includeMessages: false,
    includeSystemPrompt: false,
  });
  assert.equal(emptySeed.initialMessages.length, 0);
  assert.deepEqual(emptySeed.referencedMediaKeys, []);
});
