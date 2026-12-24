import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTelegramHookLog,
  buildCiFailureDigestMarkdown,
  buildTelegramDeviceCard,
  buildTelegramDeviceTag,
  buildTelegramInteractiveMenu,
  buildTelegramManual,
  buildTelegramOffsetStorageKey,
  buildTelegramVoicePromptText,
  buildTriggerDigestAttachment,
  buildTriggerDigestAttachments,
  buildTriggerQuickActionsMarkup,
  classifyTelegramHookCategory,
  createDefaultTelegramTriggerConfig,
  decodeTelegramCallbackData,
  deriveTelegramHookLogSidecarPath,
  encodeTelegramCallbackData,
  evaluateTelegramUpdateTarget,
  extractTargetDeviceFromText,
  filterTelegramHookLogs,
  forgetTelegramUser,
  formatTelegramTriggerMessage,
  formatTelegramTriggerMessageHtml,
  generateTelegramRelaySecret,
  isAuthorizedTelegramChat,
  isTriggerEnabled,
  matchesTelegramDeviceQuery,
  mergeTelegramHookLogs,
  parseExplicitTelegramDevicePrefix,
  parseIncomingTelegramReply,
  parseRelayPollResponse,
  parseTelegramHookLogsSidecar,
  recordTelegramUserContact,
  resolveTelegramHookLogFilePath,
  serializeTelegramHookLogsSidecar,
  summarizeForTelegramMessage,
  TELEGRAM_BOT_COMMANDS,
  toggleSaveTelegramUser,
  updateTelegramUserAlias,
  withTelegramDeviceSignature,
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
  assert.deepEqual(parseIncomingTelegramReply('/manual'), { type: 'help' });
  assert.deepEqual(parseIncomingTelegramReply('/?'), { type: 'help' });
  assert.deepEqual(parseIncomingTelegramReply('/start@my_mwai_bot'), { type: 'menu', view: 'main' });
  assert.deepEqual(parseIncomingTelegramReply('/status'), { type: 'status' });
  assert.deepEqual(parseIncomingTelegramReply('Стоп'), { type: 'stop' });
  assert.deepEqual(parseIncomingTelegramReply('/build@mwai_bot'), { type: 'set_policy', policy: 'build' });
  assert.deepEqual(parseIncomingTelegramReply('/watch'), { type: 'set_policy', policy: 'watch' });
  assert.deepEqual(parseIncomingTelegramReply('/watch on'), { type: 'watch_set', running: true });
  assert.deepEqual(parseIncomingTelegramReply('/watch off'), { type: 'watch_set', running: false });
  assert.deepEqual(parseIncomingTelegramReply('/mode plan'), { type: 'set_policy', policy: 'plan' });
  assert.deepEqual(parseIncomingTelegramReply('/plan'), { type: 'plan', switchPolicy: true });
  assert.deepEqual(parseIncomingTelegramReply('/check'), { type: 'watch_check' });
  assert.deepEqual(parseIncomingTelegramReply('/ci'), { type: 'ci_check' });
  assert.deepEqual(parseIncomingTelegramReply('/compact'), { type: 'compact' });
  assert.deepEqual(parseIncomingTelegramReply('/projects'), { type: 'list_projects' });
  assert.deepEqual(parseIncomingTelegramReply('/project mwttt'), { type: 'select_project', query: 'mwttt' });
  assert.deepEqual(parseIncomingTelegramReply('/chats'), { type: 'list_chats' });
  assert.deepEqual(parseIncomingTelegramReply('/chat 2'), { type: 'select_chat', query: '2' });
  assert.deepEqual(parseIncomingTelegramReply('/newchat Релиз 0.3.2'), { type: 'new_chat', title: 'Релиз 0.3.2' });
  assert.deepEqual(parseIncomingTelegramReply('/models'), { type: 'list_models' });
  assert.deepEqual(parseIncomingTelegramReply('/model glimmer15'), { type: 'select_model', query: 'glimmer15' });
  assert.deepEqual(parseIncomingTelegramReply('/providers'), { type: 'list_providers' });
  assert.deepEqual(parseIncomingTelegramReply('/provider llama'), { type: 'select_provider', query: 'llama' });
  assert.deepEqual(parseIncomingTelegramReply('/effort high'), { type: 'set_effort', effort: 'high' });
  assert.deepEqual(parseIncomingTelegramReply('/appmode chat'), { type: 'set_app_mode', mode: 'chat' });
  assert.deepEqual(parseIncomingTelegramReply('/run /test'), { type: 'run_action', command: '/test' });
  assert.deepEqual(parseIncomingTelegramReply('mw:mode:build'), { type: 'set_policy', policy: 'build' });
  assert.deepEqual(parseIncomingTelegramReply('mw:proj:2'), { type: 'select_project', query: '2' });
  assert.deepEqual(parseIncomingTelegramReply('mw:model:3'), { type: 'select_model', query: '3' });
  assert.deepEqual(parseIncomingTelegramReply('mw:act:/deploy'), { type: 'run_action', command: '/deploy' });
  assert.deepEqual(parseIncomingTelegramReply('Исправь падение Windows build'), {
    type: 'prompt',
    text: 'Исправь падение Windows build',
  });
});

test('buildTelegramInteractiveMenu and buildTelegramManual include full views and custom commands', () => {
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'manual'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'models'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'build'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'watch'));
  assert.ok(TELEGRAM_BOT_COMMANDS.some((c) => c.command === 'menu'));

  const manual = buildTelegramManual({
    activeProjectName: 'mwai',
    activePolicy: 'watch',
    selectedProviderName: 'llama-swap',
    selectedModel: 'glimmer15',
    models: ['qwen4', 'glimmer15'],
    customActions: [{ command: '/release', kind: 'shell', description: 'Собрать релиз' }],
  });
  assert.match(manual.shortText, /\/project/);
  assert.match(manual.shortText, /\/model/);
  assert.match(manual.markdown, /glimmer15/);
  assert.match(manual.markdown, /\/run \/release/);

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
  assert.match(main.text, /mwai ·/);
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

  const cleanBoundary = summarizeForTelegramMessage(
    'Первое предложение готово полностью. Второе предложение уже слишком длинное и не должно обрываться на полуслове посередине.',
    65,
  );
  assert.equal(cleanBoundary, 'Первое предложение готово полностью.');

  const ciDigest = buildCiFailureDigestMarkdown({
    projectName: 'mwai',
    summary: 'CI (mwar-ru/mwai): #508 — failure',
    runId: 508,
    branch: 'main',
    webUrl: 'https://github.com/mwar-ru/mwai/actions/runs/508',
    rawOutput:
      '[CI_STATE:failure]\n- [completed/success] #500 old run\nУпавшие джобы:\n  ✗ Джоба «build-android» (#12) [failure] (шаги: Build Android)\n    error[E0609]: no field timeout_sec',
  });
  assert.match(ciDigest, /CI Error Digest/);
  assert.match(ciDigest, /error\[E0609\]: no field timeout_sec/);
  assert.equal(ciDigest.includes('#500 old run'), false);
});

test('device signatures, 64-byte callback tags, and reply routing isolate multi-device bots', () => {
  const pcName = 'Windows 11 · HOME-PC';
  const laptopName = 'Linux Laptop';
  const pcTag = buildTelegramDeviceTag(pcName);
  const laptopTag = buildTelegramDeviceTag(laptopName);
  assert.ok(pcTag.length >= 4);
  assert.notEqual(pcTag, laptopTag);

  const signedTrigger = formatTelegramTriggerMessage({
    kind: 'ci_passed',
    projectName: 'mwai',
    deviceName: pcName,
    title: 'CI зелёный',
    summary: 'Сборка прошла.',
  });
  assert.match(signedTrigger, /Устройство: Windows 11 · HOME-PC/);
  assert.equal(extractTargetDeviceFromText(signedTrigger), pcName);

  const signedPlain = withTelegramDeviceSignature('📊 Статус\nГотово', laptopName);
  assert.equal(signedPlain, '📊 Статус\n💻 Устройство: Linux Laptop\nГотово');
  // Idempotent when signature already exists
  assert.equal(withTelegramDeviceSignature(signedPlain, pcName), signedPlain);

  const encoded = encodeTelegramCallbackData('mw:mode:build', pcTag);
  assert.equal(encoded, `mw@${pcTag}:mode:build`);
  assert.deepEqual(decodeTelegramCallbackData(encoded), {
    targetDeviceTag: pcTag,
    data: 'mw:mode:build',
  });
  assert.deepEqual(parseIncomingTelegramReply(encoded), {
    type: 'set_policy',
    policy: 'build',
  });

  // Callback payload must stay strictly within 64 UTF-8 bytes even for long commands
  const longEncoded = encodeTelegramCallbackData(
    'mw:act:/очень-длинная-пользовательская-команда-для-деплоя-проекта',
    pcTag,
  );
  assert.ok(new TextEncoder().encode(longEncoded).length <= 64);

  const quick = buildTriggerQuickActionsMarkup(pcName);
  assert.equal(quick.inline_keyboard[0][0].callback_data, `mw@${pcTag}:menu`);

  const menu = buildTelegramInteractiveMenu({
    deviceName: pcName,
    projectName: 'mwai',
    projectId: 'p1',
    policy: 'auto',
    watchRunning: false,
    activeRequestsCount: 0,
    projects: [{ id: 'p1', name: 'mwai', policy: 'auto' }],
    actions: [],
  });
  assert.match(menu.text, /Устройство: Windows 11 · HOME-PC/);
  assert.equal(menu.replyMarkup.inline_keyboard[0][0].callback_data, `mw@${pcTag}:mode:auto`);

  // Routing by callback tag
  const cbMatch = evaluateTelegramUpdateTarget({
    ownDeviceName: pcName,
    isCallback: true,
    callbackData: `mw@${pcTag}:mode:build`,
  });
  assert.equal(cbMatch.targetedToThisDevice, true);
  assert.equal(cbMatch.reason, 'callback_tag_match');

  const cbOther = evaluateTelegramUpdateTarget({
    ownDeviceName: laptopName,
    isCallback: true,
    callbackData: `mw@${pcTag}:mode:build`,
  });
  assert.equal(cbOther.targetedToThisDevice, false);
  assert.equal(cbOther.reason, 'callback_tag_other');

  // Routing by reply_to_message device signature
  const replyMatch = evaluateTelegramUpdateTarget({
    ownDeviceName: pcName,
    isCallback: false,
    replyToText: signedTrigger,
  });
  assert.equal(replyMatch.targetedToThisDevice, true);
  assert.equal(replyMatch.reason, 'reply_match');

  const replyOther = evaluateTelegramUpdateTarget({
    ownDeviceName: laptopName,
    isCallback: false,
    replyToText: signedTrigger,
  });
  assert.equal(replyOther.targetedToThisDevice, false);
  assert.equal(replyOther.reason, 'reply_other');
  assert.equal(replyOther.targetLabel, pcName);

  // Untagged fresh command stays available to this device
  const untargeted = evaluateTelegramUpdateTarget({
    ownDeviceName: laptopName,
    isCallback: false,
    replyToText: null,
  });
  assert.equal(untargeted.targetedToThisDevice, true);
  assert.equal(untargeted.reason, 'untargeted');
});

test('Telegram hook log classifier and filter support start, buttons, messages, and other devices', () => {
  assert.equal(classifyTelegramHookCategory({ text: '/start' }), 'bot_start');
  assert.equal(classifyTelegramHookCategory({ text: '/start@my_bot' }), 'bot_start');
  assert.equal(classifyTelegramHookCategory({ text: 'mw@abc12:menu', isCallback: true }), 'button_click');
  assert.equal(classifyTelegramHookCategory({ text: '/status' }), 'command');
  assert.equal(classifyTelegramHookCategory({ text: 'Исправь ошибку' }), 'message');
  assert.equal(classifyTelegramHookCategory({ text: '/status', authorized: false }), 'unauthorized');
  assert.equal(classifyTelegramHookCategory({ text: 'mw@abc12:menu', isCallback: true, targetedToThisDevice: false }), 'other_device');
  assert.equal(classifyTelegramHookCategory({ isError: true }), 'error');

  let logs = appendTelegramHookLog([], {
    category: 'bot_start',
    status: 'handled',
    direction: 'in',
    deviceName: 'HOME-PC',
    fromName: '@alice',
    chatId: '100',
    action: '/start',
    summary: 'Запуск бота (/start)',
  });
  logs = appendTelegramHookLog(logs, {
    category: 'button_click',
    status: 'handled',
    direction: 'in',
    deviceName: 'HOME-PC',
    fromName: '@alice',
    chatId: '100',
    action: 'mw@abc12:ci',
    summary: 'Нажата кнопка проверки CI',
  });
  logs = appendTelegramHookLog(logs, {
    category: 'other_device',
    status: 'skipped',
    direction: 'in',
    deviceName: 'HOME-PC',
    targetDevice: 'Linux Laptop',
    chatId: '100',
    action: 'mw@xyz99:plan',
    summary: 'Пропущено: другое устройство',
  });

  assert.equal(filterTelegramHookLogs(logs, { category: 'all' }).length, 3);
  assert.equal(filterTelegramHookLogs(logs, { category: 'bot_start' }).length, 1);
  assert.equal(filterTelegramHookLogs(logs, { category: 'button_click' }).length, 1);
  assert.equal(filterTelegramHookLogs(logs, { category: 'all', query: 'linux laptop' }).length, 1);
});

test('v0.4.0 classifies external_start/webhook, filters/sorts by target device, manages Telegram users, and parses relay payloads', () => {
  assert.equal(
    classifyTelegramHookCategory({ text: '/start', authorized: false }),
    'external_start',
  );
  assert.equal(
    classifyTelegramHookCategory({ text: '/start ref123', authorized: false }),
    'external_start',
  );
  assert.equal(
    classifyTelegramHookCategory({ text: 'hello', authorized: false }),
    'unauthorized',
  );
  assert.equal(
    classifyTelegramHookCategory({ isWebhook: true }),
    'webhook',
  );

  const logs = [
    ...appendTelegramHookLog([], {
      id: 'l1',
      timestamp: '2026-12-22T10:00:00.000Z',
      category: 'command',
      status: 'handled',
      direction: 'in',
      deviceName: 'HOME-PC',
      targetDevice: 'Zeta-Node',
      summary: 'A',
    }),
    ...appendTelegramHookLog([], {
      id: 'l2',
      timestamp: '2026-12-22T10:05:00.000Z',
      category: 'webhook',
      status: 'sent',
      direction: 'out',
      deviceName: 'HOME-PC',
      targetDevice: null,
      summary: 'B',
    }),
    ...appendTelegramHookLog([], {
      id: 'l3',
      timestamp: '2026-12-22T10:02:00.000Z',
      category: 'other_device',
      status: 'skipped',
      direction: 'in',
      deviceName: 'HOME-PC',
      targetDevice: 'Alpha-Laptop',
      summary: 'C',
    }),
  ];

  assert.equal(
    filterTelegramHookLogs(logs, { category: 'all', targetDevice: 'Alpha-Laptop' })[0]?.id,
    'l3',
  );
  assert.equal(
    filterTelegramHookLogs(logs, { category: 'all', targetDevice: 'untargeted' })[0]?.id,
    'l2',
  );
  assert.deepEqual(
    filterTelegramHookLogs(logs, { category: 'all', sortBy: 'oldest' }).map((l) => l.id),
    ['l1', 'l3', 'l2'],
  );
  assert.deepEqual(
    filterTelegramHookLogs(logs, { category: 'all', sortBy: 'device' }).map((l) => l.id),
    ['l3', 'l2', 'l1'],
  );

  let users = recordTelegramUserContact([], {
    chatId: '500',
    fromId: '500',
    fromName: '@stranger',
    action: '/start',
    category: 'external_start',
    isAuthorized: false,
    timestamp: '2026-12-22T10:00:00.000Z',
  });
  users = recordTelegramUserContact(users, {
    chatId: '500',
    fromId: '500',
    fromName: '@stranger',
    action: 'hi',
    category: 'unauthorized',
    isAuthorized: false,
    timestamp: '2026-12-22T10:01:00.000Z',
  });
  assert.equal(users.length, 1);
  assert.equal(users[0].interactionsCount, 2);

  users = toggleSaveTelegramUser(users, users[0].key);
  assert.equal(users[0].saved, true);
  users = updateTelegramUserAlias(users, users[0].key, 'Коллега');
  assert.equal(users[0].alias, 'Коллега');
  users = forgetTelegramUser(users, users[0].key);
  assert.equal(users.length, 0);

  const relayRes = parseRelayPollResponse(
    JSON.stringify({
      ok: true,
      next_offset: 77,
      events: [
        {
          updateId: 76,
          chatId: '12345',
          fromId: '12345',
          fromName: '@mwar',
          text: '/status',
          isCallback: false,
        },
      ],
    }),
  );
  assert.equal(relayRes.next_offset, 77);
  assert.equal(relayRes.messages.length, 1);
  assert.equal(relayRes.messages[0].chat_id, '12345');
  assert.equal(relayRes.messages[0].text, '/status');

  const secA = generateTelegramRelaySecret();
  const secB = generateTelegramRelaySecret();
  assert.match(secA, /^mwai-relay-[0-9a-f]{32}$/);
  assert.notEqual(secA, secB);
});

test('deriveTelegramHookLogSidecarPath and resolveTelegramHookLogFilePath work across platforms', () => {
  assert.equal(
    deriveTelegramHookLogSidecarPath('C:\\Users\\user\\OneDrive\\mwai-settings.json'),
    'C:\\Users\\user\\OneDrive\\mwai-settings.telegram-events.json',
  );
  assert.equal(
    deriveTelegramHookLogSidecarPath('/home/user/Syncthing/mwai-settings.json'),
    '/home/user/Syncthing/mwai-settings.telegram-events.json',
  );
  assert.equal(
    deriveTelegramHookLogSidecarPath('/sync/my-config'),
    '/sync/my-config.telegram-events.json',
  );
  assert.equal(deriveTelegramHookLogSidecarPath(''), null);
  assert.equal(
    deriveTelegramHookLogSidecarPath('content://com.android.externalstorage.documents/document/primary%3Amwai.json'),
    null,
  );
  assert.equal(
    resolveTelegramHookLogFilePath('/sync/mwai-settings.json', ''),
    '/sync/mwai-settings.telegram-events.json',
  );
  assert.equal(
    resolveTelegramHookLogFilePath('/sync/mwai-settings.json', '/custom/events.json'),
    '/custom/events.json',
  );
});

test('mergeTelegramHookLogs deduplicates shared Telegram updates and prefers handled over skipped', () => {
  const skippedOnPhone = {
    id: 'phone-1',
    timestamp: '2026-12-23T10:00:01.000Z',
    updateId: 500,
    category: 'other_device' as const,
    status: 'skipped' as const,
    direction: 'in' as const,
    deviceName: 'Pixel-8',
    targetDevice: 'MainPC',
    chatId: '12345',
    summary: 'Пропущено (адресовано MainPC)',
  };
  const handledOnPc = {
    id: 'pc-1',
    timestamp: '2026-12-23T10:00:00.500Z',
    updateId: 500,
    category: 'command' as const,
    status: 'handled' as const,
    direction: 'in' as const,
    deviceName: 'MainPC',
    chatId: '12345',
    action: '/status',
    summary: 'Выполнена команда /status',
  };
  const outgoingPc = {
    id: 'pc-out-1',
    timestamp: '2026-12-23T10:00:02.000Z',
    category: 'outgoing' as const,
    status: 'sent' as const,
    direction: 'out' as const,
    deviceName: 'MainPC',
    chatId: '12345',
    summary: 'Отправлен ответ статуса',
  };
  const oldBeforeClear = {
    id: 'old-1',
    timestamp: '2026-12-23T09:00:00.000Z',
    category: 'message' as const,
    status: 'handled' as const,
    direction: 'in' as const,
    deviceName: 'MainPC',
    summary: 'Старое событие до очистки',
  };

  const merged = mergeTelegramHookLogs(
    [skippedOnPhone, oldBeforeClear],
    [handledOnPc, outgoingPc, handledOnPc],
    { clearedAt: '2026-12-23T09:30:00.000Z' },
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'pc-out-1');
  assert.equal(merged[1].id, 'pc-1');
  assert.equal(merged[1].status, 'handled');
  assert.equal(merged[1].targetDevice, 'MainPC');

  const raw = serializeTelegramHookLogsSidecar(merged, {
    deviceName: 'MainPC',
    updatedAt: '2026-12-23T10:05:00.000Z',
    clearedAt: '2026-12-23T09:30:00.000Z',
  });
  const parsed = parseTelegramHookLogsSidecar(raw);
  assert.ok(parsed);
  assert.equal(parsed.format, 'mwai-telegram-events-v1');
  assert.equal(parsed.updatedByDevice, 'MainPC');
  assert.equal(parsed.clearedAt, '2026-12-23T09:30:00.000Z');
  assert.equal(parsed.entries.length, 2);
  assert.equal(parseTelegramHookLogsSidecar('{bad json'), null);
});

test('buildTriggerDigestAttachments returns separate raw and AI markdown files when both exist', () => {
  const two = buildTriggerDigestAttachments({
    kind: 'ci_failed',
    projectName: 'mwai',
    title: 'Watch обнаружил падение CI',
    summary: 'Build failed',
    detailsMarkdown: '# Watch AI-отчёт — mwai\n\nИсправить ошибку в lib.rs.',
    attachmentFilename: 'mwai-ci_failed-ai.md',
    rawDetailsMarkdown: '# Raw CI log\n\nerror[E0425]: foo',
    rawAttachmentFilename: 'mwai-ci_failed-raw.md',
    aiAnalyzed: true,
  });
  assert.equal(two.length, 2);
  assert.equal(two[0].kind, 'raw');
  assert.equal(two[0].filename, 'mwai-ci_failed-raw.md');
  assert.match(two[0].content, /error\[E0425\]/);
  assert.equal(two[1].kind, 'ai');
  assert.equal(two[1].filename, 'mwai-ci_failed-ai.md');
  assert.match(two[1].content, /Watch AI-отчёт/);

  const one = buildTriggerDigestAttachments({
    kind: 'ci_failed',
    projectName: 'mwai',
    title: 'Watch обнаружил падение CI',
    summary: 'Build failed',
    detailsMarkdown: '# Raw CI log only',
  });
  assert.equal(one.length, 1);
  assert.equal(one[0].kind, 'digest');
  assert.equal(one[0].filename, 'mwai-ci_failed.md');
});

test('multi-device Telegram /to, /devices, #tag routing and device cards work without collisions', () => {
  const pcName = 'MWAR-T1 (Windows)';
  const pcTag = buildTelegramDeviceTag(pcName);
  const phoneName = 'Pixel 9 (Android)';

  const prefixQuoted = parseExplicitTelegramDevicePrefix('/to "MWAR-T1 (Windows)" /status');
  assert.deepEqual(prefixQuoted, {
    targetQuery: 'MWAR-T1 (Windows)',
    restText: '/status',
  });

  const prefixHash = parseExplicitTelegramDevicePrefix(`#${pcTag} перезапусти сборку`);
  assert.deepEqual(prefixHash, {
    targetQuery: `#${pcTag}`,
    restText: 'перезапусти сборку',
  });

  assert.equal(matchesTelegramDeviceQuery('MWAR-T1', pcName), true);
  assert.equal(matchesTelegramDeviceQuery(pcTag, pcName), true);
  assert.equal(matchesTelegramDeviceQuery('Pixel', pcName), false);

  const pcTarget = evaluateTelegramUpdateTarget({
    ownDeviceName: pcName,
    isCallback: false,
    messageText: '/to MWAR-T1 /plan',
  });
  assert.equal(pcTarget.targetedToThisDevice, true);
  assert.equal(pcTarget.reason, 'explicit_target_match');
  assert.equal(pcTarget.effectiveText, '/plan');

  const phoneTarget = evaluateTelegramUpdateTarget({
    ownDeviceName: phoneName,
    isCallback: false,
    messageText: '/to MWAR-T1 /plan',
  });
  assert.equal(phoneTarget.targetedToThisDevice, false);
  assert.equal(phoneTarget.reason, 'explicit_target_other');

  assert.deepEqual(parseIncomingTelegramReply('/devices'), { type: 'list_devices' });
  assert.deepEqual(parseIncomingTelegramReply('/устройства'), { type: 'list_devices' });

  const card = buildTelegramDeviceCard({
    deviceName: pcName,
    appMode: 'agent',
    activeProjectName: 'mwai',
    activePolicy: 'watch',
    watchRunning: true,
    activeWatchCount: 1,
    activeRequestsCount: 0,
    selectedModel: 'gemini-2.5-pro',
  });
  assert.match(card.text, /MWAR-T1 \(Windows\)/);
  assert.match(card.text, new RegExp(`#${pcTag}`));
  assert.equal(card.replyMarkup.inline_keyboard[0][0].callback_data, `mw@${pcTag}:menu`);
});

test('formatTelegramTriggerMessageHtml links project name to repoUrl, adds clickable CI & repo links, and escapes HTML', () => {
  const html = formatTelegramTriggerMessageHtml({
    kind: 'ci_failed',
    projectName: 'mwai <prod>',
    deviceName: 'MWAR-T1 (Windows)',
    title: 'Watch обнаружил падение <CI>',
    summary: 'Job "build & test" failed > 0',
    url: 'https://github.com/mwar-ru/mwai/actions/runs/51554213821',
    repoUrl: 'https://github.com/mwar-ru/mwai',
  });

  assert.match(
    html,
    /<a href="https:\/\/github\.com\/mwar-ru\/mwai">mwai &lt;prod&gt;<\/a>/,
  );
  assert.match(
    html,
    /🔗 <a href="https:\/\/github\.com\/mwar-ru\/mwai\/actions\/runs\/51554213821">Открыть запуск на GitHub<\/a>/,
  );
  assert.match(
    html,
    /📦 Репозиторий: <a href="https:\/\/github\.com\/mwar-ru\/mwai">mwar-ru\/mwai<\/a>/,
  );
  assert.match(html, /Watch обнаружил падение &lt;CI&gt;/);
  assert.match(html, /Job &quot;build &amp; test&quot; failed &gt; 0/);

  const plain = formatTelegramTriggerMessage({
    kind: 'watch_alert',
    projectName: 'mwai',
    title: 'Watch: запущен новый CI',
    summary: 'queued',
    url: 'https://github.com/mwar-ru/mwai/actions/runs/51554213821',
    repoUrl: 'https://github.com/mwar-ru/mwai',
  });
  assert.match(plain, /📦 Репозиторий: https:\/\/github\.com\/mwar-ru\/mwai/);
});

test('Telegram voice helpers combine caption with transcript and preserve relay voice fields', () => {
  assert.equal(buildTelegramVoicePromptText('', 'Проверь логи сборки'), 'Проверь логи сборки');
  assert.equal(
    buildTelegramVoicePromptText('Контекст: прод', 'Проверь логи сборки'),
    'Контекст: прод\n\nПроверь логи сборки',
  );
  assert.equal(buildTelegramVoicePromptText('  Только подпись ', '   '), 'Только подпись');

  const relay = parseRelayPollResponse(
    JSON.stringify({
      next_offset: 42,
      events: [
        {
          update_id: 41,
          message_id: 900,
          chat_id: '12345',
          from_name: '@alex',
          text: '',
          update_kind: 'voice',
          voice_file_id: 'AwACAgIAAxkBAAI',
          voice_mime_type: 'audio/ogg',
          voice_duration_secs: 6,
          voice_file_name: 'telegram-voice.ogg',
        },
      ],
    }),
  );
  assert.equal(relay.next_offset, 42);
  assert.equal(relay.messages.length, 1);
  assert.equal(relay.messages[0].voice_file_id, 'AwACAgIAAxkBAAI');
  assert.equal(relay.messages[0].voice_mime_type, 'audio/ogg');
  assert.equal(relay.messages[0].voice_duration_secs, 6);
  assert.equal(relay.messages[0].voice_file_name, 'telegram-voice.ogg');
});

