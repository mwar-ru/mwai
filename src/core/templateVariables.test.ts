import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE,
  TEMPLATE_VARIABLE_SETS,
  renderTemplateString,
} from './templateVariables';
import { formatTelegramTriggerMessage } from './triggersTelegram';

test('renderTemplateString replaces tokens case-insensitively and drops empty token-only lines', () => {
  const tpl = [
    '{{EMOJI}} {{project_name}}',
    '{{device_line}}',
    'Итог: {{summary}}',
    '{{url_line}}',
    '',
    '',
    '',
    'Конец',
  ].join('\n');

  const out = renderTemplateString(
    tpl,
    {
      emoji: '🚨',
      project_name: 'mwai',
      device_line: '   ',
      summary: 'Build failed',
      url_line: '',
    },
    { dropEmptyTokenLines: true },
  );

  assert.equal(out, '🚨 mwai\nИтог: Build failed\n\nКонец');
});

test('renderTemplateString keeps unknown empty tokens as blank without crashing when dropEmptyTokenLines is false', () => {
  const out = renderTemplateString('Hello {{name}} [{{missing}}]', { name: 'World' });
  assert.equal(out, 'Hello World []');
});

test('TEMPLATE_VARIABLE_SETS expose telegram_notification and watch_digest definitions with tokens', () => {
  assert.ok(TEMPLATE_VARIABLE_SETS.telegram_notification.variables.length >= 10);
  assert.ok(TEMPLATE_VARIABLE_SETS.watch_digest.variables.length >= 8);
  assert.ok(
    TEMPLATE_VARIABLE_SETS.telegram_notification.variables.every(
      (v) => v.token === `{{${v.key}}}`,
    ),
  );
  assert.match(DEFAULT_TELEGRAM_NOTIFICATION_TEMPLATE, /\{\{project_name\}\}/);
});

test('formatTelegramTriggerMessage supports custom template and preserves default formatting', () => {
  const payload = {
    kind: 'ci_failed' as const,
    projectName: 'mwTasky',
    deviceName: 'HOME-PC',
    title: 'Сборка CI упала',
    summary: 'ui_navigation.py failed',
    url: 'https://github.com/mwar-ru/mwTasky/actions/runs/123',
  };

  const custom = formatTelegramTriggerMessage(
    payload,
    '{{emoji}} [{{event_kind}}] {{project_name}} @ {{device_name}}\n{{title}} — {{summary}}\n{{url_line}}',
  );
  assert.equal(
    custom,
    '❌ [ci_failed] mwTasky @ HOME-PC\nСборка CI упала — ui_navigation.py failed\n🔗 https://github.com/mwar-ru/mwTasky/actions/runs/123',
  );

  const customNoUrl = formatTelegramTriggerMessage(
    { ...payload, url: undefined, deviceName: undefined },
    '{{project_name}}\n{{device_line}}\n{{url_line}}\n{{summary}}',
  );
  assert.equal(customNoUrl, 'mwTasky\nui_navigation.py failed');

  const defaultFormatted = formatTelegramTriggerMessage(payload);
  assert.match(defaultFormatted, /❌ mwai · mwTasky/);
  assert.match(defaultFormatted, /💻 Устройство: HOME-PC/);
  assert.match(defaultFormatted, /Итог: ui_navigation\.py failed/);
  assert.match(defaultFormatted, /🔗 https:\/\/github\.com\/mwar-ru\/mwTasky\/actions\/runs\/123/);
});
