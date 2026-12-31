import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  appendOrCoalesceSystemEvent,
  buildFeedDisplayItems,
  classifySystemEventTone,
  cleanCompactEventSummary,
  splitHighlightedStatusText,
} from './feedEvents';

test('classifySystemEventTone detects error, success, running, warning, and info accurately', () => {
  assert.equal(
    classifySystemEventTone('Watch: обнаружен сбой CI — Ошибка сборки — #52349962269 · main — failure'),
    'error',
  );
  assert.equal(
    classifySystemEventTone('Watch: новый релиз v0.9.65'),
    'success',
  );
  assert.equal(
    classifySystemEventTone('Watch: сборка восстановлена — #52349999999 · main'),
    'success',
  );
  assert.equal(
    classifySystemEventTone('Watch: CI всё ещё выполняется (20:31) — В очереди / выполняется — #52347482701'),
    'running',
  );
  assert.equal(
    classifySystemEventTone('⚙️ Супервизор: продолжение задачи до полного завершения'),
    'warning',
  );
  assert.equal(
    classifySystemEventTone('📁 Ручные изменения в дереве файлов (2)'),
    'info',
  );
});

test('cleanCompactEventSummary removes repetitive prefixes while preserving run ID, branch, and version', () => {
  const running = cleanCompactEventSummary(
    'Watch: CI всё ещё выполняется (20:31) — В очереди / выполняется — CI (mwar-ru/mwTasky): #52347482701 · main — in_progress (ожидание)',
    { stripWatchPrefix: true, projectName: 'mwTasky' },
  );
  assert.equal(running, 'Выполняется CI — #52347482701 · main');

  const failed = cleanCompactEventSummary(
    'Watch: обнаружен сбой CI — Ошибка сборки — CI (mwar-ru/mwTasky): #52349962269 · main — failure',
    { stripWatchPrefix: true, projectName: 'mwTasky' },
  );
  assert.equal(failed, 'Ошибка сборки CI — #52349962269 · main · failure');

  const rel = cleanCompactEventSummary('Watch: новый релиз v0.9.65', {
    stripWatchPrefix: true,
    projectName: 'mwTasky',
  });
  assert.equal(rel, 'Новый релиз v0.9.65');
});

test('splitHighlightedStatusText highlights key success/error/running phrases semantically', () => {
  const errSegs = splitHighlightedStatusText('Ошибка сборки CI — #52349962269 · main · failure', 'error');
  assert.ok(errSegs.some((s) => s.tone === 'error' && /Ошибка сборки CI/i.test(s.text)));
  assert.ok(errSegs.some((s) => s.tone === 'error' && /failure/i.test(s.text)));
  assert.ok(errSegs.some((s) => !s.tone && s.text.includes('#52349962269')));

  const okSegs = splitHighlightedStatusText('Новый релиз v0.9.65', 'success');
  assert.ok(okSegs.some((s) => s.tone === 'success' && s.text === 'Новый релиз v0.9.65'));

  const runSegs = splitHighlightedStatusText('Выполняется CI — #52347482701 · main', 'running');
  assert.ok(runSegs.some((s) => s.tone === 'running' && /Выполняется CI/i.test(s.text)));
});

test('appendOrCoalesceSystemEvent merges full Watch build->fail->fix->release cycle into one updating message while preserving start timestamp', () => {
  let msgs: MessageItem[] = [];

  // 1. CI started at 20:31
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-pending-1',
    summary: 'Watch: выполняется CI — В очереди / выполняется — CI (mwar-ru/mwTasky): #52347482701 · main — in_progress (ожидание)',
    content: '**Watch [mwTasky]**: запущен новый Actions/CI — #52347482701',
    timestamp: '2026-12-28T20:31:00.000Z',
    kind: 'watch_ci',
  });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].createdAt, '2026-12-28T20:31:00.000Z');
  assert.equal(msgs[0].systemEventTone, 'running');
  assert.equal(msgs[0].systemEvents?.length, 1);

  // 2. CI failed at 21:10
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-alert-2',
    summary: 'Watch: обнаружен сбой CI — Ошибка сборки — CI (mwar-ru/mwTasky): #52349962269 · main — failure',
    content: '**Watch [mwTasky]**: Ошибка сборки — #52349962269',
    timestamp: '2026-12-28T21:10:00.000Z',
    kind: 'watch_ci',
  });
  assert.equal(msgs.length, 1);
  // Start timestamp of the block MUST remain 20:31!
  assert.equal(msgs[0].createdAt, '2026-12-28T20:31:00.000Z');
  assert.equal(msgs[0].systemEventTone, 'error');
  assert.equal(msgs[0].systemEvents?.length, 2);
  assert.equal(msgs[0].systemEvents?.[1].timestamp, '2026-12-28T21:10:00.000Z');

  // 3. Deferred AI analysis at 21:12 keeps cycle tone as error (still broken until fixed)
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-alert-ai-3',
    summary: 'Watch: отложенная ИИ-выжимка по сбою CI (qwen3-coder)',
    content: 'Причина падения: unused mut в src/lib.rs',
    timestamp: '2026-12-28T21:12:00.000Z',
    kind: 'watch_ai',
  });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].systemEventTone, 'error');
  assert.equal(msgs[0].systemEvents?.length, 3);

  // 4. Retried CI started at 23:20 -> recovered at 23:29 -> release v0.9.65 at 23:30
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-pending-4',
    summary: 'Watch: выполняется CI — CI (mwar-ru/mwTasky): #52351000001 · main',
    content: '**Watch [mwTasky]**: повторная сборка',
    timestamp: '2026-12-28T23:20:00.000Z',
    kind: 'watch_ci',
  });
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-ok-5',
    summary: 'Watch: сборка восстановлена — CI (mwar-ru/mwTasky): #52351000001 · main',
    content: '**Watch [mwTasky]**: сборка зелёная',
    timestamp: '2026-12-28T23:29:00.000Z',
    kind: 'watch_ci',
  });
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-release-6',
    summary: 'Watch: новый релиз v0.9.65',
    content: '**Watch [mwTasky]**: опубликован релиз `v0.9.65`',
    timestamp: '2026-12-28T23:30:00.000Z',
    kind: 'watch_release',
  });

  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].createdAt, '2026-12-28T20:31:00.000Z');
  assert.equal(msgs[0].systemEventTone, 'success');
  assert.equal(msgs[0].systemEvents?.length, 6);
  assert.equal(msgs[0].systemEvents?.[5].timestamp, '2026-12-28T23:30:00.000Z');

  // 5. After v0.9.65 release completed, a brand-new CI run starts a NEW cycle block!
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-pending-7',
    summary: 'Watch: выполняется CI — CI (mwar-ru/mwTasky): #52360000000 · main',
    content: '**Watch [mwTasky]**: новый запуск для следующей версии',
    timestamp: '2026-12-29T09:00:00.000Z',
    kind: 'watch_ci',
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].createdAt, '2026-12-29T09:00:00.000Z');
  assert.equal(msgs[1].systemEventTone, 'running');
});

test('appendOrCoalesceSystemEvent does NOT merge across an intervening user or assistant message', () => {
  let msgs: MessageItem[] = [];
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-alert-1',
    summary: 'Watch: обнаружен сбой CI — #100',
    content: 'fail',
    timestamp: '2026-12-28T20:00:00.000Z',
    kind: 'watch_ci',
  });
  msgs.push({
    id: 'user-1',
    role: 'user',
    content: 'Почини сборку',
    createdAt: '2026-12-28T20:05:00.000Z',
    inContext: true,
    temporaryContext: false,
  });
  msgs = appendOrCoalesceSystemEvent(msgs, {
    id: 'watch-ok-2',
    summary: 'Watch: сборка восстановлена — #101',
    content: 'ok',
    timestamp: '2026-12-28T20:15:00.000Z',
    kind: 'watch_ci',
  });
  assert.equal(msgs.length, 3);
  assert.equal(msgs[0].systemEvents?.length, 1);
  assert.equal(msgs[2].systemEvents?.length, 1);
});

test('buildFeedDisplayItems transparently groups legacy consecutive Watch messages (user screenshot scenario)', () => {
  const legacyMessages: MessageItem[] = [
    {
      id: 'watch-pending-1',
      role: 'assistant',
      isSystemTrigger: true,
      systemTriggerSummary:
        'Watch: CI всё ещё выполняется (20:31) — В очереди / выполняется — CI (mwar-ru/mwTasky): #52347482701 · main — in_progress (ожидание)',
      content:
        'Watch [mwTasky]: запущен новый Actions/CI — В очереди / выполняется — CI (mwar-ru/mwTasky): #52347482701 · main — in_progress (ожидание)\n\n_🔄 Проверено вручную в 20:31 — статус без изменений._',
      createdAt: '2026-12-28T20:31:00.000Z',
      inContext: false,
      temporaryContext: false,
    },
    {
      id: 'watch-alert-2',
      role: 'assistant',
      isSystemTrigger: true,
      systemTriggerSummary:
        'Watch: обнаружен сбой CI — Ошибка сборки — CI (mwar-ru/mwTasky): #52349962269 · main — failure',
      content:
        'Watch [mwTasky]: Ошибка сборки — CI (mwar-ru/mwTasky): #52349962269 · main — failure',
      createdAt: '2026-12-28T23:30:00.000Z',
      inContext: false,
      temporaryContext: false,
    },
    {
      id: 'watch-release-3',
      role: 'assistant',
      isSystemTrigger: true,
      systemTriggerSummary: 'Watch: новый релиз v0.9.65',
      content: 'Watch [mwTasky]: опубликован релиз v0.9.65',
      createdAt: '2026-12-28T23:30:40.000Z',
      inContext: false,
      temporaryContext: false,
    },
  ];

  const items = buildFeedDisplayItems(legacyMessages);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'system_group');
  if (items[0].kind === 'system_group') {
    assert.equal(items[0].startedAt, '2026-12-28T20:31:00.000Z');
    assert.equal(items[0].latestAt, '2026-12-28T23:30:40.000Z');
    assert.equal(items[0].projectName, 'mwTasky');
    assert.equal(items[0].groupTitle, 'Watch · mwTasky');
    assert.equal(items[0].headlineTone, 'success');
    assert.equal(items[0].versionTag, 'v0.9.65');
    assert.equal(items[0].events.length, 3);
    assert.equal(items[0].events[0].tone, 'running');
    assert.equal(items[0].events[0].lastCheckedAt, '20:31');
    assert.ok(!items[0].events[0].content.includes('_🔄'));
    assert.equal(items[0].events[1].tone, 'error');
    assert.equal(items[0].events[2].tone, 'success');
  }
});
