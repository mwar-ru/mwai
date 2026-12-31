import type {
  MessageItem,
  SystemEventEntry,
  SystemEventKind,
  SystemEventTone,
} from '../types/mwai';

export interface HighlightedStatusSegment {
  text: string;
  tone?: SystemEventTone;
  strong?: boolean;
}

export interface NormalizedFeedSystemEvent {
  id: string;
  sourceMessageId: string;
  timestamp: string;
  summary: string;
  compactSummary: string;
  content: string;
  tone: SystemEventTone;
  kind: SystemEventKind;
  runId?: string;
  versionTag?: string;
  checkedCount?: number;
  lastCheckedAt?: string;
}

export type FeedDisplayItem =
  | {
      kind: 'message';
      id: string;
      message: MessageItem;
      messageIndex: number;
    }
  | {
      kind: 'system_group';
      id: string;
      primaryMessage: MessageItem;
      messages: MessageItem[];
      messageIds: string[];
      firstMessageIndex: number;
      lastMessageIndex: number;
      events: NormalizedFeedSystemEvent[];
      startedAt: string;
      latestAt: string;
      groupTitle: string;
      projectName?: string;
      versionTag?: string;
      headline: string;
      headlineTone: SystemEventTone;
      isWatchGroup: boolean;
      updatedPulseAt?: string;
      inContext: boolean;
      temporaryContext: boolean;
    };

const VERSION_TAG_RE = /\bv\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.-]+)?\b/i;
const CI_RUN_ID_RE = /#(\d{5,})\b/;
const WATCH_PROJECT_BRACKET_RE = /Watch\s*\[([^\]]+)\]/i;
const CI_REPO_PARENS_RE = /CI\s*\((?:[^/)]+\/)?([^/)]+)\)/i;

const ERROR_KEYWORDS_RE =
  /\b(failure|failed|error|timed[_ ]?out|broken|crash(?:ed)?)\b|(?:сбой|ошибк|упал|падени|отклон|оборван|не\s+выполнен|не\s+удалось|критическ)/i;

const SUCCESS_KEYWORDS_RE =
  /\b(success|passed|released|published|recovered|fixed|ok|approved)\b|(?:новый\s+релиз|опубликован\s+релиз|релиз\s+v\d|сборка\s+восстановлена|сборка\s+успешн|всё\s+ещё\s+успешн|успешно|одобрено|исправлен|собрано|выпущен|готово)/i;

const RUNNING_KEYWORDS_RE =
  /\b(in[_ ]?progress|queued|pending|running|waiting)\b|(?:выполняется|в\s+очереди|запущен\s+нов|фоновое\s+ожидание|ожидание\s+ci|продолжение\s+выполнения|проверка\s+ci)/i;

const WARNING_KEYWORDS_RE =
  /\b(cancelled|canceled|skipped|stale|paused|warning|interrupted)\b|(?:отменён|отменен|прерван|супервизор|приостановлен|предупрежд|пропущен|занят|не\s+появился)/i;

export function extractVersionTag(text?: string | null): string | undefined {
  if (!text) return undefined;
  const match = text.match(VERSION_TAG_RE);
  return match ? match[0] : undefined;
}

export function extractCiRunId(text?: string | null): string | undefined {
  if (!text) return undefined;
  const match = text.match(CI_RUN_ID_RE);
  return match ? match[1] : undefined;
}

export function extractProjectLabel(summary?: string | null, content?: string | null): string | undefined {
  const s = `${summary ?? ''}\n${content ?? ''}`;
  const bracket = s.match(WATCH_PROJECT_BRACKET_RE);
  if (bracket?.[1]) {
    // Strip markdown link `[name](url)` if present
    const inner = bracket[1].replace(/^\[([^\]]+)\]\([^)]+\)$/, '$1').trim();
    if (inner) return inner;
  }
  const repoMatch = s.match(CI_REPO_PARENS_RE);
  if (repoMatch?.[1]) {
    return repoMatch[1].trim();
  }
  return undefined;
}

export function inferSystemEventKind(
  id?: string,
  summary?: string,
  content?: string,
): SystemEventKind {
  const safeId = (id ?? '').toLowerCase();
  const s = `${summary ?? ''}\n${content ?? ''}`;
  if (safeId.startsWith('watch-release-') || /Watch:\s*новый\s+релиз/i.test(s)) {
    return 'watch_release';
  }
  if (safeId.includes('-ai-') || /отложенн\S*\s+ии-|ии-выжимка|замечания\s+наблюдателя|ии-разбор/i.test(s)) {
    return 'watch_ai';
  }
  if (safeId.startsWith('watch-') || /^\s*watch:/i.test(summary ?? '')) {
    return 'watch_ci';
  }
  if (
    safeId.startsWith('ci-') ||
    safeId.startsWith('build-release-') ||
    /фоновое\s+ожидание\s+ci|CI\s*\+\s*Релиз|Build:\s*опубликован\s+релиз|запуск\s+CI/i.test(s)
  ) {
    return 'ci_build';
  }
  if (safeId.startsWith('sys-plan-inj-') || /панели\s+«План»/i.test(s)) {
    return 'plan_inject';
  }
  if (safeId.startsWith('sys-mfo-') || /дереве\s+файлов/i.test(s)) {
    return 'file_ops';
  }
  if (/решение\s+пользователя|одобренного\s+действия/i.test(s)) {
    return 'approval';
  }
  if (
    safeId.startsWith('sys-') ||
    /супервизор|обрыв\s+вывода|оборванный\s+вызов|продолжение\s+выполнения/i.test(s)
  ) {
    return 'agent_system';
  }
  return 'info';
}

export function classifySystemEventTone(
  summary?: string | null,
  content?: string | null,
  kind?: SystemEventKind,
): SystemEventTone {
  const s = (summary ?? '').trim();
  const combined = `${s}\n${(content ?? '').slice(0, 400)}`;

  if (kind === 'watch_release') return 'success';
  if (kind === 'watch_ai') {
    if (ERROR_KEYWORDS_RE.test(s)) return 'error';
    if (SUCCESS_KEYWORDS_RE.test(s)) return 'success';
    return 'info';
  }

  // Evaluate summary first so historical details in body don't confuse current event's status
  if (s) {
    if (ERROR_KEYWORDS_RE.test(s)) return 'error';
    if (SUCCESS_KEYWORDS_RE.test(s)) return 'success';
    if (RUNNING_KEYWORDS_RE.test(s)) return 'running';
    if (WARNING_KEYWORDS_RE.test(s)) return 'warning';
  }

  if (ERROR_KEYWORDS_RE.test(combined)) return 'error';
  if (SUCCESS_KEYWORDS_RE.test(combined)) return 'success';
  if (RUNNING_KEYWORDS_RE.test(combined)) return 'running';
  if (WARNING_KEYWORDS_RE.test(combined)) return 'warning';
  return 'info';
}

/**
 * Strips redundant prefixes and duplicated status phrases from Watch / CI / System summaries
 * so a single timeline row conveys the essence cleanly without clipping the key info.
 */
export function cleanCompactEventSummary(
  rawSummary: string,
  opts?: { stripWatchPrefix?: boolean; projectName?: string },
): string {
  let text = (rawSummary ?? '').trim();
  if (!text) return 'Системное событие';

  // Remove decorative leading emoji / mechanical prefixes
  text = text
    .replace(/^⚙️\s*(?:Система:\s*)?/i, '')
    .replace(/^(?:⏳|🔄|ℹ️|▶|💬|📁)\s*/u, '')
    .trim();

  if (opts?.stripWatchPrefix) {
    text = text.replace(/^Watch:\s*/i, '').trim();
  }

  // Collapse duplicated Russian + English CI status phrases:
  // e.g. "CI всё ещё выполняется (20:31) — В очереди / выполняется — CI (mwar-ru/mwTasky): #5234 · main — in_progress (ожидание)"
  text = text
    .replace(
      /^(?:обнаружен\s+)?сбой\s+CI(?:\s+всё\s+ещё\s+актуален)?(?:\s*\(\d{1,2}:\d{2}\))?\s*[—–-]\s*Ошибка\s+сборки\s*[—–-]\s*/i,
      'Ошибка сборки CI — ',
    )
    .replace(
      /^(?:CI\s+всё\s+ещё\s+выполняется|выполняется\s+CI)(?:\s*\(\d{1,2}:\d{2}\))?\s*[—–-]\s*В\s+очереди\s*\/\s*выполняется\s*[—–-]\s*/i,
      'Выполняется CI — ',
    )
    .replace(
      /^(?:сборка\s+всё\s+ещё\s+успешна|сборка\s+успешно\s+завершена)(?:\s*\(\d{1,2}:\d{2}\))?\s*[—–-]\s*(?:Успешно|Сборка\s+успешна)\s*[—–-]\s*/i,
      'Сборка успешна — ',
    )
    .replace(
      /^сборка\s+восстановлена\s*[—–-]\s*(?:Успешно|Сборка\s+успешна)\s*[—–-]\s*/i,
      'Сборка восстановлена — ',
    );

  // If project name is already in group title, drop redundant "CI (owner/project): " wrapper
  if (opts?.projectName) {
    const escapedProj = opts.projectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(
      new RegExp(`\\bCI\\s*\\((?:[^/)]+\\/)?${escapedProj}\\):\\s*`, 'i'),
      '',
    );
  } else {
    text = text.replace(/\bCI\s*\([^/)]+\/([^/)]+)\):\s*/i, '$1 · ');
  }

  // Tidy trailing redundant status suffixes like " — in_progress (ожидание)" when already starting with "Выполняется"
  if (/^Выполняется\s+CI/i.test(text)) {
    text = text.replace(/\s*[—–-]\s*(?:in_progress|queued)(?:\s*\(ожидание\))?\s*$/i, '');
  }
  if (/^Ошибка\s+сборки\s+CI/i.test(text)) {
    text = text.replace(/\s*[—–-]\s*failure\s*$/i, ' · failure');
  }

  // Capitalize first letter gracefully
  if (text.length > 0 && /^[a-zа-яё]/u.test(text)) {
    text = text[0].toUpperCase() + text.slice(1);
  }

  return text.replace(/\s{2,}/g, ' ').trim();
}

interface StatusHighlightPattern {
  re: RegExp;
  tone: SystemEventTone;
}

const KEY_STATUS_PATTERNS: StatusHighlightPattern[] = [
  // Error phrases (highest priority)
  {
    re: /(?:Ошибка\s+сборки(?:\s+CI)?|Обнаружен\s+сбой\s+CI|Сбой\s+CI(?:\s+всё\s+ещё\s+актуален)?|сбою\s+CI|Падение\s+CI|Отклонено|Не\s+завершено(?::\s*шаг\s+прерван)?|Не\s+удалось|Оборванный\s+вызов|Обрыв\s+вывода|\bfailure\b|\bfailed\b|\btimed_out\b|\berror\b)/giu,
    tone: 'error',
  },
  // Success phrases
  {
    re: /(?:Новый\s+релиз(?:\s+v\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.-]+)?)?|Опубликован\s+релиз(?:\s+v\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.-]+)?)?|Релиз\s+v\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.-]+)?|Сборка\s+восстановлена|Сборка\s+успешно\s+завершена|Сборка\s+успешна|Сборка\s+всё\s+ещё\s+успешна|Одобрено|Успешно|\bsuccess\b|\bpassed\b)/giu,
    tone: 'success',
  },
  // Running / active phrases
  {
    re: /(?:Выполняется\s+CI|Запущен\s+новый\s+CI|CI\s+всё\s+ещё\s+выполняется|Фоновое\s+ожидание\s+CI|Авто-перезапуск(?:\s+упавших\s+джоб)?|В\s+очереди\s*\/\s*выполняется|Продолжение\s+выполнения|\bin_progress\b|\bqueued\b)/giu,
    tone: 'running',
  },
  // Warning phrases
  {
    re: /(?:Отменён|Отменен|Прерван|Приостановлен|Супервизор|Не\s+появился|\bcancelled\b|\bcanceled\b|\bskipped\b)/giu,
    tone: 'warning',
  },
];

/**
 * Splits an event summary into normal and semantically highlighted key status spans
 * so success / error / running / warning phrases stand out immediately in color.
 */
export function splitHighlightedStatusText(
  text: string,
  fallbackTone?: SystemEventTone,
): HighlightedStatusSegment[] {
  if (!text) return [];

  interface MatchSpan {
    start: number;
    end: number;
    tone: SystemEventTone;
  }

  const spans: MatchSpan[] = [];
  for (const pat of KEY_STATUS_PATTERNS) {
    pat.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pat.re.exec(text)) !== null) {
      if (m[0].length === 0) break;
      spans.push({ start: m.index, end: m.index + m[0].length, tone: pat.tone });
    }
  }

  if (spans.length === 0) {
    if (fallbackTone && fallbackTone !== 'info') {
      return [{ text, tone: fallbackTone, strong: true }];
    }
    return [{ text }];
  }

  // Sort by start asc, then longer spans first; drop overlaps
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: MatchSpan[] = [];
  for (const span of spans) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start >= prev.end) {
      merged.push(span);
    }
  }

  const out: HighlightedStatusSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      out.push({ text: text.slice(cursor, span.start) });
    }
    out.push({
      text: text.slice(span.start, span.end),
      tone: span.tone,
      strong: true,
    });
    cursor = span.end;
  }
  if (cursor < text.length) {
    out.push({ text: text.slice(cursor) });
  }
  return out;
}

export function isWatchOrCiKind(kind: SystemEventKind): boolean {
  return (
    kind === 'watch_ci' ||
    kind === 'watch_release' ||
    kind === 'watch_ai' ||
    kind === 'ci_build'
  );
}

function getCoalesceCategory(kind: SystemEventKind): 'watch_ci' | 'agent_system' | 'other' {
  if (isWatchOrCiKind(kind)) return 'watch_ci';
  if (kind === 'agent_system' || kind === 'plan_inject' || kind === 'file_ops' || kind === 'approval') {
    return 'agent_system';
  }
  return 'other';
}

function messageToNormalizedEvents(msg: MessageItem): NormalizedFeedSystemEvent[] {
  if (Array.isArray(msg.systemEvents) && msg.systemEvents.length > 0) {
    return msg.systemEvents.map((ev) => {
      const kind = ev.kind ?? inferSystemEventKind(ev.id, ev.summary, ev.content);
      const tone = ev.tone ?? classifySystemEventTone(ev.summary, ev.content, kind);
      const projectName = extractProjectLabel(ev.summary, ev.content);
      return {
        id: ev.id,
        sourceMessageId: msg.id,
        timestamp: ev.timestamp || msg.createdAt,
        summary: ev.summary,
        compactSummary: cleanCompactEventSummary(ev.summary, {
          stripWatchPrefix: isWatchOrCiKind(kind),
          projectName,
        }),
        content: ev.content,
        tone,
        kind,
        runId: ev.runId ?? extractCiRunId(`${ev.summary} ${ev.content}`),
        versionTag: ev.versionTag ?? extractVersionTag(`${ev.summary} ${ev.content}`),
        checkedCount: ev.checkedCount,
        lastCheckedAt: ev.lastCheckedAt,
      };
    });
  }

  const rawSummary = msg.systemTriggerSummary || 'Системное событие';
  const kind = inferSystemEventKind(msg.id, rawSummary, msg.content);
  const tone = msg.systemEventTone ?? classifySystemEventTone(rawSummary, msg.content, kind);
  const projectName = extractProjectLabel(rawSummary, msg.content);
  // Extract optional manual-recheck note cleanly from legacy single-message content
  const recheckMatch = msg.content.match(
    /_🔄\s*Проверено вручную в\s*([^\s—]+)\s*—\s*статус без изменений\._/,
  );
  const cleanedContent = recheckMatch
    ? msg.content
        .replace(/\n\n_🔄\s*Проверено вручную в [^\n]+ — статус без изменений\._$/, '')
        .trim()
    : msg.content;

  return [
    {
      id: `${msg.id}::ev-0`,
      sourceMessageId: msg.id,
      timestamp: msg.createdAt,
      summary: rawSummary,
      compactSummary: cleanCompactEventSummary(rawSummary, {
        stripWatchPrefix: isWatchOrCiKind(kind),
        projectName,
      }),
      content: cleanedContent,
      tone,
      kind,
      runId: extractCiRunId(`${rawSummary} ${msg.content}`),
      versionTag: extractVersionTag(`${rawSummary} ${msg.content}`),
      ...(recheckMatch ? { checkedCount: 1, lastCheckedAt: recheckMatch[1] } : {}),
    },
  ];
}

function shouldStartNewCycleAfterEvents(
  existingEvents: NormalizedFeedSystemEvent[],
  incomingEvent: { kind: SystemEventKind; versionTag?: string; summary: string; tone: SystemEventTone },
): boolean {
  if (existingEvents.length === 0) return false;
  const lastEv = existingEvents[existingEvents.length - 1];
  const existingCat = getCoalesceCategory(lastEv.kind);
  const incomingCat = getCoalesceCategory(incomingEvent.kind);
  if (existingCat !== incomingCat) return true;

  if (existingCat === 'watch_ci') {
    const existingRelease = [...existingEvents]
      .reverse()
      .find((e) => e.kind === 'watch_release' || (e.versionTag && /релиз/i.test(e.summary)));

    if (existingRelease) {
      // Allow a deferred AI summary right after a release to stay in the same cycle
      if (incomingEvent.kind === 'watch_ai') return false;
      // If the previous cycle ALREADY published a release and now a new CI run or a DIFFERENT release starts,
      // begin a clean new cycle card!
      if (
        incomingEvent.versionTag &&
        existingRelease.versionTag &&
        incomingEvent.versionTag.toLowerCase() !== existingRelease.versionTag.toLowerCase()
      ) {
        return true;
      }
      if (incomingEvent.kind === 'watch_ci' && incomingEvent.tone === 'running') {
        return true;
      }
      if (incomingEvent.kind === 'watch_release' && incomingEvent.versionTag !== existingRelease.versionTag) {
        return true;
      }
    }

    // If two events carry explicitly DIFFERENT release version tags, keep them in separate cycle blocks
    const existingTag = [...existingEvents].reverse().find((e) => e.versionTag)?.versionTag;
    if (
      existingTag &&
      incomingEvent.versionTag &&
      existingTag.toLowerCase() !== incomingEvent.versionTag.toLowerCase()
    ) {
      return true;
    }
  }

  return false;
}

function resolveAuthoritativeGroupHeadline(
  events: NormalizedFeedSystemEvent[],
  projectName?: string,
): { headline: string; headlineTone: SystemEventTone; versionTag?: string } {
  const latest = events[events.length - 1];
  const versionTag = [...events].reverse().find((e) => e.versionTag)?.versionTag;
  const latestRelease = [...events].reverse().find((e) => e.kind === 'watch_release');

  // If the cycle ended with a release (or release + AI note), highlight the release outcome!
  if (latestRelease && (latest.kind === 'watch_release' || latest.kind === 'watch_ai')) {
    return {
      headline: cleanCompactEventSummary(latestRelease.summary, {
        stripWatchPrefix: true,
        projectName,
      }),
      headlineTone: 'success',
      versionTag: latestRelease.versionTag ?? versionTag,
    };
  }

  // If the latest event is a deferred AI note, keep the preceding CI event's tone if it was error/success
  if (latest.kind === 'watch_ai' && events.length >= 2) {
    const prevCi = [...events]
      .slice(0, -1)
      .reverse()
      .find((e) => e.kind !== 'watch_ai');
    if (prevCi) {
      return {
        headline: prevCi.compactSummary,
        headlineTone: prevCi.tone,
        versionTag,
      };
    }
  }

  return {
    headline: latest.compactSummary,
    headlineTone: latest.tone,
    versionTag,
  };
}

/**
 * Write-time coalescing helper: appends a new Watch / CI / system event into the tail
 * system message when there are no intervening user/assistant messages and it belongs
 * to the same cycle. Preserves the block's original `createdAt` (cycle start timestamp)
 * while recording each sub-event's exact `timestamp`.
 */
export function appendOrCoalesceSystemEvent(
  messages: MessageItem[],
  incoming: {
    id: string;
    role?: 'user' | 'assistant';
    summary: string;
    content: string;
    timestamp: string;
    kind?: SystemEventKind;
    tone?: SystemEventTone;
    runId?: string;
    versionTag?: string;
    inContext?: boolean;
    temporaryContext?: boolean;
    groupKey?: string;
  },
): MessageItem[] {
  const kind = incoming.kind ?? inferSystemEventKind(incoming.id, incoming.summary, incoming.content);
  const tone = incoming.tone ?? classifySystemEventTone(incoming.summary, incoming.content, kind);
  const runId = incoming.runId ?? extractCiRunId(`${incoming.summary} ${incoming.content}`);
  const versionTag =
    incoming.versionTag ?? extractVersionTag(`${incoming.summary} ${incoming.content}`);
  const newEntry: SystemEventEntry = {
    id: incoming.id,
    timestamp: incoming.timestamp,
    summary: incoming.summary,
    content: incoming.content,
    tone,
    kind,
    ...(runId ? { runId } : {}),
    ...(versionTag ? { versionTag } : {}),
  };

  const last = messages[messages.length - 1];
  if (last && last.isSystemTrigger) {
    const existingNormalized = messageToNormalizedEvents(last);
    const sameRole = (incoming.role ?? 'assistant') === last.role;
    const compatibleInContext = Boolean(incoming.inContext) === Boolean(last.inContext);
    const startsNew = shouldStartNewCycleAfterEvents(existingNormalized, {
      kind,
      versionTag,
      summary: incoming.summary,
      tone,
    });

    if (sameRole && compatibleInContext && !startsNew) {
      const baseEntries: SystemEventEntry[] =
        Array.isArray(last.systemEvents) && last.systemEvents.length > 0
          ? last.systemEvents.slice()
          : [
              {
                id: `${last.id}::ev-0`,
                timestamp: last.createdAt,
                summary: last.systemTriggerSummary || 'Системное событие',
                content: last.content,
                tone:
                  last.systemEventTone ??
                  classifySystemEventTone(last.systemTriggerSummary, last.content),
                kind: inferSystemEventKind(last.id, last.systemTriggerSummary, last.content),
                ...(extractCiRunId(`${last.systemTriggerSummary ?? ''} ${last.content}`)
                  ? { runId: extractCiRunId(`${last.systemTriggerSummary ?? ''} ${last.content}`) }
                  : {}),
                ...(extractVersionTag(`${last.systemTriggerSummary ?? ''} ${last.content}`)
                  ? {
                      versionTag: extractVersionTag(
                        `${last.systemTriggerSummary ?? ''} ${last.content}`,
                      ),
                    }
                  : {}),
              },
            ];

      baseEntries.push(newEntry);

      const projectName =
        extractProjectLabel(incoming.summary, incoming.content) ??
        extractProjectLabel(last.systemTriggerSummary, last.content);
      const nextNormalized = messageToNormalizedEvents({
        ...last,
        systemEvents: baseEntries,
      });
      const resolved = resolveAuthoritativeGroupHeadline(nextNormalized, projectName);

      // Keep combined markdown content updated for Copy/Export/Search fallback
      const combinedContent = baseEntries
        .map((ev) => `#### ${ev.summary}\n${ev.content}`)
        .join('\n\n---\n\n');

      const mergedMsg: MessageItem = {
        ...last,
        // CRITICAL: keep `createdAt` as the original start timestamp of the cycle!
        createdAt: last.createdAt,
        updatedPulseAt: incoming.timestamp,
        systemTriggerSummary: incoming.summary,
        systemEventTone: resolved.headlineTone,
        systemEventGroupKey:
          incoming.groupKey ?? last.systemEventGroupKey ?? getCoalesceCategory(kind),
        systemEvents: baseEntries,
        content: combinedContent,
      };

      const next = messages.slice();
      next[next.length - 1] = mergedMsg;
      return next;
    }
  }

  const standalone: MessageItem = {
    id: incoming.id,
    role: incoming.role ?? 'assistant',
    isSystemTrigger: true,
    systemTriggerSummary: incoming.summary,
    systemEventTone: tone,
    systemEventGroupKey: incoming.groupKey ?? getCoalesceCategory(kind),
    systemEvents: [newEntry],
    content: incoming.content,
    createdAt: incoming.timestamp,
    inContext: Boolean(incoming.inContext),
    temporaryContext: Boolean(incoming.temporaryContext),
  };

  return [...messages, standalone];
}

/**
 * Render-time display builder: keeps normal messages as-is and groups consecutive
 * compatible `isSystemTrigger` messages (including pre-v0.8.18 legacy history)
 * into single compact expandable event timeline blocks.
 */
export function buildFeedDisplayItems(messages: MessageItem[]): FeedDisplayItem[] {
  const result: FeedDisplayItem[] = [];
  let i = 0;

  while (i < messages.length) {
    const msg = messages[i];
    if (!msg.isSystemTrigger) {
      result.push({
        kind: 'message',
        id: msg.id,
        message: msg,
        messageIndex: i,
      });
      i += 1;
      continue;
    }

    // Collect contiguous compatible system trigger messages
    const groupMsgs: MessageItem[] = [msg];
    const groupEvents: NormalizedFeedSystemEvent[] = [...messageToNormalizedEvents(msg)];
    const startIdx = i;
    let endIdx = i;
    let j = i + 1;

    while (j < messages.length) {
      const candidate = messages[j];
      if (!candidate.isSystemTrigger) break;
      const candEvents = messageToNormalizedEvents(candidate);
      const firstCand = candEvents[0];
      if (!firstCand) break;
      if (
        shouldStartNewCycleAfterEvents(groupEvents, {
          kind: firstCand.kind,
          versionTag: firstCand.versionTag,
          summary: firstCand.summary,
          tone: firstCand.tone,
        })
      ) {
        break;
      }
      groupMsgs.push(candidate);
      groupEvents.push(...candEvents);
      endIdx = j;
      j += 1;
    }

    const isWatchGroup = groupEvents.some((ev) => isWatchOrCiKind(ev.kind));
    const projectName = groupEvents
      .map((ev) => extractProjectLabel(ev.summary, ev.content))
      .find(Boolean);
    const resolved = resolveAuthoritativeGroupHeadline(groupEvents, projectName);

    const groupTitle = isWatchGroup
      ? projectName
        ? `Watch · ${projectName}`
        : 'Watch / CI'
      : 'Система';

    const startedAt = groupEvents[0]?.timestamp || groupMsgs[0].createdAt;
    const latestAt =
      groupEvents[groupEvents.length - 1]?.timestamp ||
      groupMsgs[groupMsgs.length - 1].createdAt;
    const updatedPulseAt = [...groupMsgs]
      .reverse()
      .map((m) => m.updatedPulseAt)
      .find(Boolean);

    result.push({
      kind: 'system_group',
      id: groupMsgs[0].id,
      primaryMessage: groupMsgs[0],
      messages: groupMsgs,
      messageIds: groupMsgs.map((m) => m.id),
      firstMessageIndex: startIdx,
      lastMessageIndex: endIdx,
      events: groupEvents,
      startedAt,
      latestAt,
      groupTitle,
      projectName,
      versionTag: resolved.versionTag,
      headline: resolved.headline,
      headlineTone: resolved.headlineTone,
      isWatchGroup,
      updatedPulseAt,
      inContext: groupMsgs.some((m) => m.inContext),
      temporaryContext: groupMsgs.some((m) => m.temporaryContext),
    });

    i = endIdx + 1;
  }

  return result;
}
