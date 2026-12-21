import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTriggerDigestAttachment,
  createDefaultTelegramTriggerConfig,
  formatTelegramTriggerMessage,
  isAuthorizedTelegramChat,
  isTriggerEnabled,
  parseIncomingTelegramReply,
} from './triggersTelegram';

test('isTriggerEnabled checks enabled flag, token, chat id, and per-event toggle', () => {
  const cfg = createDefaultTelegramTriggerConfig();
  assert.equal(isTriggerEnabled(cfg, 'ci_failed'), false);

  cfg.enabled = true;
  cfg.botToken = '123456:ABCDEF';
  cfg.targetChatId = '987654321';
  assert.equal(isTriggerEnabled(cfg, 'ci_failed'), true);
  assert.equal(isTriggerEnabled(cfg, 'ci_passed'), false);
});

test('isAuthorizedTelegramChat strictly filters unauthorized Telegram users', () => {
  assert.equal(isAuthorizedTelegramChat('111222', 111222), true);
  assert.equal(isAuthorizedTelegramChat('111222, -100555', -100555), true);
  assert.equal(isAuthorizedTelegramChat('111222', 999999, 888888), false);
  assert.equal(isAuthorizedTelegramChat('', 111222), false);
});

test('parseIncomingTelegramReply recognizes quick commands and free-form prompts', () => {
  assert.deepEqual(parseIncomingTelegramReply('/status'), { type: 'status' });
  assert.deepEqual(parseIncomingTelegramReply('Стоп'), { type: 'stop' });
  assert.deepEqual(parseIncomingTelegramReply('/watch'), { type: 'watch_check' });
  assert.deepEqual(parseIncomingTelegramReply('/plan'), { type: 'plan' });
  assert.deepEqual(parseIncomingTelegramReply('Исправь падение Windows build'), {
    type: 'prompt',
    text: 'Исправь падение Windows build',
  });
});

test('formatTelegramTriggerMessage and buildTriggerDigestAttachment produce clean text & md', () => {
  const text = formatTelegramTriggerMessage({
    kind: 'ci_failed',
    projectName: 'mwttt',
    title: 'Сборка CI #508 упала',
    summary: 'Job build-windows failed on step cargo test',
    url: 'https://github.com/mwarr/mwttt/actions/runs/508',
  });
  assert.match(text, /mwai · mwttt/);
  assert.match(text, /Сборка CI #508 упала/);
  assert.match(text, /https:\/\/github\.com\/mwarr\/mwttt/);

  const att = buildTriggerDigestAttachment({
    kind: 'ci_failed',
    projectName: 'mwttt',
    title: 'CI #508 failed',
    summary: 'cargo test failed',
  });
  assert.equal(att.filename, 'mwttt-ci_failed.md');
  assert.match(att.content, /# CI #508 failed/);
});
