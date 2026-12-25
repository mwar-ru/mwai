import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedNotificationEnvelope,
  createDefaultTelegramChannel,
  createDefaultWebhookChannel,
  getMatchingNotificationChannels,
  parseWebhookReplyBody,
  resolveEffectiveNotificationChannels,
  validateWebhookUrl,
} from './notificationChannels';
import { createDefaultTelegramTriggerConfig } from './triggersTelegram';

test('resolveEffectiveNotificationChannels preserves backward compatibility with legacy telegramConfig', () => {
  const tg = {
    ...createDefaultTelegramTriggerConfig(),
    enabled: true,
    botToken: '123:ABC',
    targetChatId: '42',
    botUsername: 'mwai_bot',
  };
  const virtual = resolveEffectiveNotificationChannels({ telegramConfig: tg });
  assert.equal(virtual.length, 1);
  assert.equal(virtual[0].type, 'telegram');
  assert.equal(virtual[0].telegramChatId, '42');
  assert.equal(virtual[0].projectScope, 'all');

  const explicit = [
    createDefaultWebhookChannel({
      id: 'wh-1',
      name: 'CI Hook',
      webhookUrl: 'https://example.com/hook',
      projectScope: ['p1'],
    }),
  ];
  const resolved = resolveEffectiveNotificationChannels({
    telegramConfig: tg,
    notificationChannels: explicit,
  });
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].id, 'wh-1');
});

test('getMatchingNotificationChannels filters by project scope, event toggle, and URL validity', () => {
  const tgAll = createDefaultTelegramChannel(undefined, {
    id: 'tg-all',
    enabled: true,
    telegramChatId: '100',
    projectScope: 'all',
  });
  const whP1 = createDefaultWebhookChannel({
    id: 'wh-p1',
    enabled: true,
    webhookUrl: 'https://hooks.example.com/p1',
    projectScope: ['p1'],
    events: {
      ci_failed: true,
      ci_passed: true,
      release_published: false,
      watch_alert: false,
      agent_finished: false,
      agent_approval_needed: false,
      agent_error: true,
    },
  });
  const whInvalid = createDefaultWebhookChannel({
    id: 'wh-bad',
    enabled: true,
    webhookUrl: 'ftp://invalid.local/hook',
    projectScope: 'all',
  });

  const all = [tgAll, whP1, whInvalid];
  assert.deepEqual(
    getMatchingNotificationChannels(all, 'ci_passed', 'p1').map((c) => c.id),
    ['wh-p1'],
  );
  assert.deepEqual(
    getMatchingNotificationChannels(all, 'ci_failed', 'p1').map((c) => c.id),
    ['tg-all', 'wh-p1'],
  );
  assert.deepEqual(
    getMatchingNotificationChannels(all, 'ci_failed', 'p2').map((c) => c.id),
    ['tg-all'],
  );
  assert.equal(validateWebhookUrl('https://example.com/a').ok, true);
  assert.equal(validateWebhookUrl('http://localhost:8080/hook').ok, true);
  assert.equal(validateWebhookUrl('javascript:alert(1)').ok, false);
});

test('buildUnifiedNotificationEnvelope produces mwai-event-v1 schema with device metadata', () => {
  const env = buildUnifiedNotificationEnvelope(
    {
      kind: 'ci_passed',
      projectId: 'proj-mwai',
      projectName: 'mwai',
      title: 'Сборка завершена',
      summary: 'v0.4.0 success',
      url: 'https://github.com/mwar-ru/mwai/actions/runs/999',
    },
    'HOME-PC',
    true,
  );
  assert.equal(env.format, 'mwai-event-v1');
  assert.equal(env.kind, 'ci_passed');
  assert.equal(env.deviceName, 'HOME-PC');
  assert.ok(env.deviceTag.length > 0);
  assert.ok(env.availableActions.includes('ci'));
  assert.equal(env.projectId, 'proj-mwai');
});

test('parseWebhookReplyBody handles JSON commands, plain text replies, and ack payloads', () => {
  assert.deepEqual(parseWebhookReplyBody(''), { hasReply: false, text: '' });
  assert.deepEqual(parseWebhookReplyBody('{"ok": true}'), { hasReply: false, text: '' });
  assert.deepEqual(parseWebhookReplyBody('ok'), { hasReply: false, text: '' });

  const actionReply = parseWebhookReplyBody(
    JSON.stringify({ action: 'build', reply: '', targetDeviceTag: 'abc12' }),
  );
  assert.equal(actionReply.hasReply, true);
  assert.equal(actionReply.action, 'build');
  assert.equal(actionReply.targetDeviceTag, 'abc12');

  const promptReply = parseWebhookReplyBody(JSON.stringify({ message: 'Исправь тест' }));
  assert.equal(promptReply.hasReply, true);
  assert.equal(promptReply.action, 'prompt');
  assert.equal(promptReply.text, 'Исправь тест');

  const plainReply = parseWebhookReplyBody('Запусти сборку');
  assert.equal(plainReply.hasReply, true);
  assert.equal(plainReply.action, 'prompt');
  assert.equal(plainReply.text, 'Запусти сборку');
});
