import test from 'node:test';
import assert from 'node:assert/strict';
import type { MessageItem } from '../types/mwai';
import {
  buildInterruptedContinuationInstruction,
  clearInterruptedFlags,
  findLastResumableInterrupt,
  hasUnresolvedInterrupt,
} from './interruptedResume';

function msg(partial: Partial<MessageItem> & Pick<MessageItem, 'id' | 'role' | 'content'>): MessageItem {
  return {
    createdAt: '10:00',
    inContext: true,
    temporaryContext: false,
    ...partial,
  };
}

test('findLastResumableInterrupt detects trailing interrupted assistant message even after system triggers', () => {
  const list: MessageItem[] = [
    msg({ id: 'u1', role: 'user', content: 'Напиши парсер' }),
    msg({ id: 'a1', role: 'assistant', content: 'Вношу исправления — сначала чистая функция выб', interrupted: true }),
    msg({ id: 's1', role: 'assistant', content: 'System notice', isSystemTrigger: true, inContext: false }),
  ];

  assert.equal(hasUnresolvedInterrupt(list), true);
  assert.equal(findLastResumableInterrupt(list)?.id, 'a1');

  const prompt = buildInterruptedContinuationInstruction({
    interruptedMessage: list[1],
    newUserMessage: 'и добавь туда тесты сразу',
  });
  assert.match(prompt, /функция выб/);
  assert.match(prompt, /и добавь туда тесты сразу/);

  const cleared = clearInterruptedFlags(list);
  assert.equal(hasUnresolvedInterrupt(cleared), false);
});
