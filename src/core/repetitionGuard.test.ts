import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRepetitionRecoveryPrompt,
  detectStreamingRepetitionLoop,
  trimRepeatedTail,
} from './repetitionGuard';

test('detectStreamingRepetitionLoop catches exact user degeneration example with slight prefix variations', () => {
  const sample =
    'Исправил обе ошибки. Проверяю, что правки применились корректно.' +
    'Исправил обе ошибки анализа. Проверяю, что правки применились корректно.' +
    'Исправил обе ошибки. Проверяю, что правки применились корректно.' +
    'Исправил обе ошибки анализа. Проверяю, что правки применились корректно.' +
    'Исправил обе ошибки. Проверяю, что правки применились корректно.' +
    'Исправил обе ошибки. Проверяю, что правки применились корректно.';

  const res = detectStreamingRepetitionLoop(sample);
  assert.equal(res.detected, true);
  assert.ok((res.repeatCount ?? 0) >= 5);

  const cleaned = trimRepeatedTail(sample, res.repeatedPhrase);
  assert.equal(cleaned, 'Исправил обе ошибки. Проверяю, что правки применились корректно.');
  assert.match(buildRepetitionRecoveryPrompt(res.repeatedPhrase), /СТОП ЗАЦИКЛИВАНИЯ/);
});

test('detectStreamingRepetitionLoop catches glued exact suffix block repeats', () => {
  const glued =
    'Анализ завершён. ' +
    'Продолжаю проверку конфигурации проекта перед компиляцией.'.repeat(4);

  const res = detectStreamingRepetitionLoop(glued);
  assert.equal(res.detected, true);
  const trimmed = trimRepeatedTail(glued, res.repeatedPhrase);
  assert.equal(
    trimmed,
    'Анализ завершён. Продолжаю проверку конфигурации проекта перед компиляцией.',
  );
});

test('detectStreamingRepetitionLoop does NOT false-trigger on normal prose, lists, or code blocks', () => {
  const normalReport = [
    'Я проверил все модули приложения и исправил три проблемы:',
    '1. В TopBar.tsx добавил shrink-0 для переключателя режимов Чат/Агент, чтобы текст не обрезался.',
    '2. Перенёс виджет контекста и таймера из общей шапки прямо в заголовок активной вкладки Диалог.',
    '3. Обновил Composer.tsx, чтобы кнопки Веб-поиск и Без контекста схлопывались до иконок на узкой ширине.',
    '```ts',
    'const items = [',
    '  { id: 1, status: "ok", label: "check_alpha" },',
    '  { id: 2, status: "ok", label: "check_beta" },',
    '  { id: 3, status: "ok", label: "check_gamma" },',
    '  { id: 4, status: "ok", label: "check_delta" },',
    '  { id: 5, status: "ok", label: "check_epsilon" },',
    '  { id: 6, status: "ok", label: "check_zeta" },',
    '];',
    '```',
    'Все тесты и сборка прошли без ошибок.',
  ].join('\n');

  assert.equal(detectStreamingRepetitionLoop(normalReport).detected, false);

  const markdownTable = [
    '| Модуль | Статус | Комментарий |',
    '| --- | --- | --- |',
    '| TopBar | Проверено | Нет обрезания |',
    '| Composer | Проверено | Компактные кнопки |',
    '| MessageFeed | Проверено | Активность на шаге |',
    '| AgentPlanPanel | Проверено | Пошаговый опросник |',
    '| ProviderQueue | Проверено | Глобальная FIFO очередь |',
  ].join('\n');

  assert.equal(detectStreamingRepetitionLoop(markdownTable).detected, false);
});
