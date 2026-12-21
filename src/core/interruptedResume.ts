import type { MessageItem } from '../types/mwai';

export function findLastResumableInterrupt(messages: MessageItem[]): MessageItem | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.isSystemTrigger) continue;
    if (m.role === 'assistant' && m.interrupted) {
      return m;
    }
    return null;
  }
  return null;
}

export function hasUnresolvedInterrupt(messages: MessageItem[]): boolean {
  return findLastResumableInterrupt(messages) !== null;
}

export function buildInterruptedContinuationInstruction(params: {
  interruptedMessage: MessageItem;
  newUserMessage?: string;
}): string {
  const { interruptedMessage, newUserMessage } = params;
  const rawBody = (interruptedMessage.content ?? '').trim();
  const tailSnippet = rawBody.length > 750 ? `…${rawBody.slice(-750)}` : rawBody;
  const cleanUser = newUserMessage?.trim() ?? '';

  if (cleanUser) {
    return [
      'Твой предыдущий ответ был внезапно прерван на следующем фрагменте:',
      tailSnippet ? `«${tailSnippet}»` : '(ответ оборвался в самом начале)',
      '',
      `Новое сообщение пользователя: ${cleanUser}`,
      'Сначала логично и кратко продолжи/доделай прерванную часть с места обрыва (без повторения уже сказанного), а затем сразу выполни или ответь на новое сообщение пользователя.',
    ].join('\n');
  }

  return [
    'Твой предыдущий ответ был прерван и не завершился. Продолжи строго с места обрыва без повторения уже выведенного текста и доведи мысль или вызов инструментов до конца.',
    tailSnippet ? `Фрагмент непосредственно перед обрывом:\n«${tailSnippet}»` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function clearInterruptedFlags(messages: MessageItem[]): MessageItem[] {
  let changed = false;
  const next = messages.map((m) => {
    if (!m.interrupted) return m;
    changed = true;
    return { ...m, interrupted: false };
  });
  return changed ? next : messages;
}
