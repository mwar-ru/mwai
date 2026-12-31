import type { MessageItem } from '../types/mwai';
import { stripToolCallMarkup } from './parser';

export interface FeedSearchMatch {
  id: string;
  messageId: string;
  messageIndex: number;
  field: 'content' | 'thinking';
  occurrenceInField: number;
  startIndex: number;
  endIndex: number;
}

export interface TextHighlightSegment {
  text: string;
  isMatch: boolean;
  matchOrdinal?: number;
}

/**
 * Finds all case-insensitive occurrences of `rawQuery` across visible message content
 * and thinking blocks WITHOUT filtering out any messages from the feed.
 */
export function findFeedSearchMatches(
  messages: MessageItem[],
  rawQuery: string,
): FeedSearchMatch[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const needle = query.toLowerCase();
  const matches: FeedSearchMatch[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const searchableContent =
      msg.role === 'assistant' && !msg.isSystemTrigger
        ? stripToolCallMarkup(msg.content)
        : msg.isSystemTrigger && Array.isArray(msg.systemEvents) && msg.systemEvents.length > 0
          ? msg.systemEvents.map((ev) => `${ev.summary}\n${ev.content}`).join('\n')
          : msg.isSystemTrigger && msg.systemTriggerSummary
            ? `${msg.systemTriggerSummary}\n${msg.content}`
            : msg.content;

    if (searchableContent) {
      const lower = searchableContent.toLowerCase();
      let pos = 0;
      let occ = 0;
      while (pos <= lower.length - needle.length) {
        const idx = lower.indexOf(needle, pos);
        if (idx === -1) break;
        matches.push({
          id: `${msg.id}:content:${occ}`,
          messageId: msg.id,
          messageIndex: i,
          field: 'content',
          occurrenceInField: occ,
          startIndex: idx,
          endIndex: idx + needle.length,
        });
        occ += 1;
        pos = idx + needle.length;
      }
    }

    if (msg.thinking) {
      const lower = msg.thinking.toLowerCase();
      let pos = 0;
      let occ = 0;
      while (pos <= lower.length - needle.length) {
        const idx = lower.indexOf(needle, pos);
        if (idx === -1) break;
        matches.push({
          id: `${msg.id}:thinking:${occ}`,
          messageId: msg.id,
          messageIndex: i,
          field: 'thinking',
          occurrenceInField: occ,
          startIndex: idx,
          endIndex: idx + needle.length,
        });
        occ += 1;
        pos = idx + needle.length;
      }
    }
  }

  return matches;
}

/**
 * Steps active search match index forward (+1 on Enter) or backward (-1 on Shift+Enter)
 * with clean wrap-around across all matches.
 */
export function stepFeedSearchIndex(
  currentIndex: number,
  totalMatches: number,
  direction: 'next' | 'prev',
): number {
  if (totalMatches <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= totalMatches) {
    return direction === 'prev' ? totalMatches - 1 : 0;
  }
  if (direction === 'next') {
    return (currentIndex + 1) % totalMatches;
  }
  return (currentIndex - 1 + totalMatches) % totalMatches;
}

/**
 * Splits a text string into alternating plain and matched segments for inline highlighting.
 */
export function splitTextBySearchQuery(
  text: string,
  rawQuery: string,
  startingOrdinal = 0,
): { segments: TextHighlightSegment[]; matchCount: number } {
  const query = rawQuery.trim();
  if (!query || !text) {
    return {
      segments: text ? [{ text, isMatch: false }] : [],
      matchCount: 0,
    };
  }
  const needle = query.toLowerCase();
  const lower = text.toLowerCase();
  const segments: TextHighlightSegment[] = [];
  let pos = 0;
  let count = 0;

  while (pos < text.length) {
    const idx = lower.indexOf(needle, pos);
    if (idx === -1) {
      segments.push({ text: text.slice(pos), isMatch: false });
      break;
    }
    if (idx > pos) {
      segments.push({ text: text.slice(pos, idx), isMatch: false });
    }
    segments.push({
      text: text.slice(idx, idx + needle.length),
      isMatch: true,
      matchOrdinal: startingOrdinal + count,
    });
    count += 1;
    pos = idx + needle.length;
  }

  return { segments, matchCount: count };
}
