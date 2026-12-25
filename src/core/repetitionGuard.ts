export interface RepetitionDetectionResult {
  detected: boolean;
  reason?: string;
  repeatedPhrase?: string;
  repeatCount?: number;
}

export interface RepetitionGuardOptions {
  /** Minimum total characters before running checks (default: 220). */
  minLength?: number;
  /** Minimum identical clause occurrences in trailing prose window (default: 5). */
  minClauseRepeats?: number;
  /** Minimum consecutive exact block repeats for short blocks (default: 4). */
  minShortBlockRepeats?: number;
  /** Minimum consecutive exact block repeats for longer blocks >= 60 chars (default: 3). */
  minLongBlockRepeats?: number;
}

function normalizeFragment(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[`*_~#>"'«»()[\]{}]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,!?;:—–-]+$/g, '')
    .trim();
}

function stripFencedCodeBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, '\n');
}

function detectConsecutiveSuffixBlockRepeat(
  tail: string,
  minShortRepeats: number,
  minLongRepeats: number,
): RepetitionDetectionResult {
  const cleaned = tail.replace(/[ \t]+/g, ' ').trimEnd();
  const len = cleaned.length;
  if (len < 120) return { detected: false };

  const maxPeriod = Math.min(420, Math.floor(len / 3));
  for (let p = 18; p <= maxPeriod; p++) {
    const unit = cleaned.slice(len - p);
    const trimmedUnit = unit.trim();
    if (trimmedUnit.length < 16) continue;
    // Skip structural lines like markdown table borders or pure punctuation/code braces
    if (/^[\s|\-=+_*#~`{}[\]().,:;<>\\/]+$/.test(trimmedUnit)) continue;

    const needed = p >= 60 ? minLongRepeats : minShortRepeats;
    if (len < p * needed) continue;

    let count = 1;
    let cursor = len - p;
    while (cursor >= p) {
      const prev = cleaned.slice(cursor - p, cursor);
      if (prev === unit) {
        count += 1;
        cursor -= p;
      } else {
        break;
      }
    }
    if (count >= needed) {
      const sample = trimmedUnit.length > 96 ? `${trimmedUnit.slice(0, 95)}…` : trimmedUnit;
      return {
        detected: true,
        reason: `Повторение одного и того же фрагмента (${count}× подряд)`,
        repeatedPhrase: sample,
        repeatCount: count,
      };
    }
  }
  return { detected: false };
}

/**
 * Detects intra-response LLM degeneration/repetition loops during live streaming
 * (e.g. a sentence like "Проверяю, что правки применились корректно." repeated
 * many times in a row, with or without minor alternating prefix variations).
 */
export function detectStreamingRepetitionLoop(
  rawText: string,
  options: RepetitionGuardOptions = {},
): RepetitionDetectionResult {
  const minLength = options.minLength ?? 220;
  const minClauseRepeats = options.minClauseRepeats ?? 5;
  const minShortBlockRepeats = options.minShortBlockRepeats ?? 4;
  const minLongBlockRepeats = options.minLongBlockRepeats ?? 3;

  if (!rawText || rawText.length < minLength) {
    return { detected: false };
  }

  // Strip fenced code blocks so legitimate code/tables don't trigger prose loop detection
  const prose = stripFencedCodeBlocks(rawText);
  const tailWindow = prose.length > 2800 ? prose.slice(-2800) : prose;

  // 1. Direct consecutive repeating suffix block (catches glued repeats with no spaces too)
  const blockHit = detectConsecutiveSuffixBlockRepeat(
    tailWindow,
    minShortBlockRepeats,
    minLongBlockRepeats,
  );
  if (blockHit.detected) {
    return blockHit;
  }

  // 2. Recurring sentence/clause frequency in trailing prose (catches alternating/slight-drift loops)
  const rawClauses = tailWindow
    .split(/(?:[.!?]+(?:\s+|$|(?=[А-ЯЁA-Z]))|\r?\n+)/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (rawClauses.length < minClauseRepeats) {
    return { detected: false };
  }

  const counts = new Map<string, { count: number; original: string; lastIdx: number }>();
  for (let i = 0; i < rawClauses.length; i++) {
    const raw = rawClauses[i];
    const norm = normalizeFragment(raw);
    if (norm.length < 18) continue;
    // Require at least 3 words to avoid matching short labels/headers
    if (norm.split(' ').length < 3) continue;
    // Skip markdown table rows
    if (raw.includes('|') && raw.split('|').length >= 3) continue;

    const existing = counts.get(norm);
    if (existing) {
      existing.count += 1;
      existing.lastIdx = i;
    } else {
      counts.set(norm, { count: 1, original: raw, lastIdx: i });
    }
  }

  let worst: { count: number; original: string; lastIdx: number } | null = null;
  for (const entry of counts.values()) {
    if (entry.count >= minClauseRepeats) {
      if (!worst || entry.count > worst.count) {
        worst = entry;
      }
    }
  }

  if (worst && worst.lastIdx >= rawClauses.length - 4) {
    const sample =
      worst.original.length > 96 ? `${worst.original.slice(0, 95)}…` : worst.original;
    return {
      detected: true,
      reason: `Зацикливание ответа на повторяющейся фразе (${worst.count}×)`,
      repeatedPhrase: sample,
      repeatCount: worst.count,
    };
  }

  return { detected: false };
}

/**
 * Trims a degenerating repeated tail from a stream response while preserving
 * the clean prefix and first occurrence of the repeated phrase.
 */
export function trimRepeatedTail(rawText: string, repeatedPhrase?: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  if (repeatedPhrase && repeatedPhrase.trim().length >= 14) {
    const needle = repeatedPhrase.replace(/…$/, '').trim();
    const firstIdx = trimmed.indexOf(needle);
    if (firstIdx !== -1) {
      const endOfFirst = firstIdx + needle.length;
      const nextPunct = trimmed.slice(endOfFirst).match(/^[.!?]+/);
      const cutAt = endOfFirst + (nextPunct ? nextPunct[0].length : 0);
      const secondIdx = trimmed.indexOf(needle, cutAt);
      if (secondIdx !== -1) {
        return trimmed.slice(0, cutAt).trim();
      }
    }
  }

  // Fallback: collapse repeated exact suffix blocks
  const maxPeriod = Math.min(420, Math.floor(trimmed.length / 3));
  for (let p = 18; p <= maxPeriod; p++) {
    const unit = trimmed.slice(trimmed.length - p);
    let cursor = trimmed.length - p;
    let count = 1;
    while (cursor >= p && trimmed.slice(cursor - p, cursor) === unit) {
      cursor -= p;
      count += 1;
    }
    if (count >= 3) {
      return trimmed.slice(0, cursor + p).trim();
    }
  }

  return trimmed;
}

export function buildRepetitionRecoveryPrompt(repeatedPhrase?: string): string {
  const phraseNote = repeatedPhrase
    ? ` (повторяющаяся фраза: «${repeatedPhrase.slice(0, 80)}»)`
    : '';
  return `[СИСТЕМНЫЙ СУПЕРВИЗОР — СТОП ЗАЦИКЛИВАНИЯ ТЕКСТА]: Генерация предыдущего шага автоматически остановлена из-за зацикливания текста${phraseNote}. НЕ повторяй эту фразу. Сразу вызови конкретный инструмент для проверки/действия (например, чтение файла, сборку, тест) или дай краткий итоговый ответ пользователю.`;
}
