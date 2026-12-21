import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramInteractiveMenu,
  buildTelegramOffsetStorageKey,
  buildTriggerDigestAttachment,
  createDefaultTelegramTriggerConfig,
  formatTelegramTriggerMessage,
  isAuthorizedTelegramChat,
  isTriggerEnabled,
  parseIncomingTelegramReply,
  summarizeForTelegramMessage,
  TELEGRAM_BOT_COMMANDS,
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

test('parseIncomingTelegramReply recognizes commands, bot suffixes, callbacks, and prompts', () => {
  assert.deepEqual(parseIncomingTelegramReply('/menu'), { type: 'menu', view: 'main' });
  assert.deepEqual(parseIncomingTelegramReply('/start@my_mwai_bot'), { type: 'menu', view: 'main' });
  assert.deepEqual(parseIncomingTelegramReply('/status'), { type: 'status' });
  assert.deepEqual(parseIncomingTelegramReply('Стоп'), { type: 'stop' });
  assert.deepEqual(parseIncomingTelegramReply('/build@mwai_bot'), { type: 'set_policy', policy: 'build' });
  assert.deepEqual(parseIncomingTelegramReply('/watch'), { type: 'set_policy', policy: 'watch' });
  assert.deepEqual(parseIncomingTelegramReply('/mode plan'), { type: 'set_policy', policy: 'plan' });
  assert.deepEqual(parseIncomingTelegramReply('/plan'), { type: 'plan', switchPolicy: true });
  assert.deepEqual(parseIncomingTelegramReply('/check'), { type: 'watch_check' });
  assert.deepEqual(parseIncomingTelegramReply('/ci'), { type: 'ci_check' });
  assert.deepEqual(parseIncomingTelegramReply('/compact'), { type: 'compact' });
  assert.deepEqual(parseIncomingTelegramReply('/projects'), { type: 'list_projects' });
  assert.deepEqual(parseIncomingTelegramReply('/project mwttt'), { type: 'select_project', query: 'mwttt' });
  assert.deepEqual(parseIncomingTelegramReply('/run /test'), { type: 'run_action', command: '/test' });
  assert.deepEqual(parseIncomingTelegramReply('mw:mode:build'), { type: 'set_policy', policy: 'build' });
  assert.deepEqual(parseIncomingTelegramReply('mw:proj:2'), { type: 'select_project', query: '2' });
  assert.deepEqual(parseIncomingTelegramReply('mw:act:/deploy'), { type: 'run_action', command: '/deploy' });
  assert.deepEqual(parseIncomingTelegramReply('Исправь падение Windows build'), {
    type: 'prompt',
    text: 'Исправь падение Windows build',
  });
});

test('buildTelegramInteractiveMenu builds main, projects, and actions inline keyboards', () => {
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'build'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'watch'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'menu'));

  const main = buildTelegramInteractiveMenu({
    projectName: 'mwttt',
    projectId: 'p1',
    policy: 'watch',
    watchRunning: true,
    activeRequestsCount: 1,
    projects: [
      { id: 'p1', name: 'mwttt', policy: 'watch' },
      { id: 'p2', name: 'mwai', policy: 'build' },
    ],
    actions: [{ command: '/test', description: 'Run tests' }],
  });
  assert.match(main.text, /mwai · mwttt/);
  assert.equal(main.replyMarkup.inline_keyboard[0][3].text, '✓ Watch');
  assert.equal(main.replyMarkup.inline_keyboard[1][1].callback_data, 'mw:watch_toggle');

  const projs = buildTelegramInteractiveMenu({
    view: 'projects',
    projectName: 'mwttt',
    projectId: 'p1',
    policy: 'watch',
    watchRunning: true,
    activeRequestsCount: 0,
    projects: [
      { id: 'p1', name: 'mwttt', policy: 'watch' },
      { id: 'p2', name: 'mwai', policy: 'build' },
    ],
    actions: [],
  });
  assert.equal(projs.replyMarkup.inline_keyboard[0][0].callback_data, 'mw:proj:1');
  assert.equal(projs.replyMarkup.inline_keyboard[0][1].callback_data, 'mw:proj:2');

  const acts = buildTelegramInteractiveMenu({
    view: 'actions',
    projectName: 'mwttt',
    projectId: 'p1',
    policy: 'build',
    watchRunning: false,
    activeRequestsCount: 0,
    projects: [{ id: 'p1', name: 'mwttt', policy: 'build' }],
    actions: [{ command: '/test', description: 'Run tests' }],
  });
  assert.equal(acts.replyMarkup.inline_keyboard[0][0].callback_data, 'mw:act:/test');
});

test('buildTelegramOffsetStorageKey avoids storing the secret bot token', () => {
  const key = buildTelegramOffsetStorageKey('987654:SECRET_PART_HERE');
  assert.ok(key.startsWith('mwai_tg_offset_v1_987654_'));
  assert.equal(key.includes('SECRET_PART_HERE'), false);
});

test('formatTelegramTriggerMessage and summarizeForTelegramMessage produce concise result + expected action', () => {
  const compact = summarizeForTelegramMessage('# Заголовок\n```ts\nconst huge = 1;\n```\nЗадача выполнена, тесты зелёные.', 120);
  assert.equal(compact.includes('const huge'), false);
  assert.match(compact, /Задача выполнена/);

  const text = formatTelegramTriggerMessage({
    kind: 'ci_failed',
    projectName: 'mwttt',
    title: 'Сборка CI #508 упала',
    summary: 'Job build-windows failed on step cargo test',
    url: 'https://github.com/mwarr/mwttt/actions/runs/508',
  });
  assert.match(text, /mwai · mwttt/);
  assert.match(text, /Итог: Job build-windows failed/);
  assert.match(text, /Ожидается от вас:/);
  assert.match(text, /https:\/\/github\.com\/mwarr\/mwttt/);

  const doneNoAction = formatTelegramTriggerMessage({
    kind: 'agent_finished',
    projectName: 'mwttt',
    title: 'Готово',
    summary: 'Обновление v0.3.1 готово.',
  });
  assert.equal(doneNoAction.includes('Ожидается от вас'), false);

  const att = buildTriggerDigestAttachment({
    kind: 'ci_failed',
    projectName: 'mwttt',
    title: 'CI #508 failed',
    summary: 'cargo test failed',
  });
  assert.equal(att.filename, 'mwttt-ci_failed.md');
  assert.match(att.content, /# CI #508 failed/);
});

