import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  findFeedSearchMatches,
  splitTextBySearchQuery,
  stepFeedSearchIndex,
} from './feedSearch';

const sampleMessages: MessageItem[] = [
  {
    id: 'm1',
    role: 'user',
    content: 'Проверь сборку CI и статус релизов',
    createdAt: '10:00',
    inContext: true,
    temporaryContext: false,
  },
  {
    id: 'm2',
    role: 'assistant',
    content: 'CI прошёл успешно. Второй раз CI также зелёный.',
    thinking: 'Проверяю лог CI на ошибки',
    createdAt: '10:01',
    inContext: true,
    temporaryContext: false,
  },
  {
    id: 'm3',
    role: 'user',
    content: 'Отлично, спасибо!',
    createdAt: '10:02',
    inContext: true,
    temporaryContext: false,
  },
];

test('findFeedSearchMatches finds all matches across content and thinking without dropping messages', () => {
  const matches = findFeedSearchMatches(sampleMessages, 'ci');
  assert.equal(matches.length, 4);
  assert.deepEqual(
    matches.map((m) => `${m.messageId}:${m.field}:${m.occurrenceInField}`),
    ['m1:content:0', 'm2:content:0', 'm2:content:1', 'm2:thinking:0'],
  );
});

test('stepFeedSearchIndex wraps cleanly on Enter (next) and Shift+Enter (prev)', () => {
  assert.equal(stepFeedSearchIndex(-1, 3, 'next'), 0);
  assert.equal(stepFeedSearchIndex(0, 3, 'next'), 1);
  assert.equal(stepFeedSearchIndex(2, 3, 'next'), 0);
  assert.equal(stepFeedSearchIndex(0, 3, 'prev'), 2);
  assert.equal(stepFeedSearchIndex(2, 3, 'prev'), 1);
  assert.equal(stepFeedSearchIndex(0, 0, 'next'), -1);
});

test('splitTextBySearchQuery segments matches case-insensitively with ordinals', () => {
  const { segments, matchCount } = splitTextBySearchQuery('Alpha beta ALPHA', 'alpha', 2);
  assert.equal(matchCount, 2);
  assert.deepEqual(segments, [
    { text: 'Alpha', isMatch: true, matchOrdinal: 2 },
    { text: ' beta ', isMatch: false },
    { text: 'ALPHA', isMatch: true, matchOrdinal: 3 },
  ]);
});
