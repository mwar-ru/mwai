import type { McpRuleItem, McpRuleKind, McpServerConfig } from '../types/mwai';

export interface McpRuleKindMeta {
  kind: McpRuleKind;
  label: string;
  shortLabel: string;
  description: string;
  promptTag: string;
}

export const MCP_RULE_KIND_META: Record<McpRuleKind, McpRuleKindMeta> = {
  truth: {
    kind: 'truth',
    label: 'Источник правды',
    shortLabel: 'Правда',
    description: 'Проверенные схемы, таблицы, поля, права доступа и факты о системе.',
    promptTag: 'ИСТОЧНИК ПРАВДЫ',
  },
  practice: {
    kind: 'practice',
    label: 'Верный метод',
    shortLabel: 'Метод',
    description: 'Рабочие приёмы, параметры вызовов и проверенные шаблоны запросов.',
    promptTag: 'ВЕРНЫЙ МЕТОД',
  },
  avoid: {
    kind: 'avoid',
    label: 'Не делать / ошибка',
    shortLabel: 'Избегать',
    description: 'Грабли, неподдерживаемые аргументы и подходы, которые приводят к ошибкам.',
    promptTag: 'ИЗБЕГАТЬ',
  },
  workflow: {
    kind: 'workflow',
    label: 'Порядок работы',
    shortLabel: 'Порядок',
    description: 'Обязательная последовательность шагов и проверок при работе с MCP.',
    promptTag: 'ПОРЯДОК',
  },
};

export const MCP_RULE_KINDS: McpRuleKind[] = ['truth', 'practice', 'workflow', 'avoid'];

const VALID_KINDS = new Set<McpRuleKind>(MCP_RULE_KINDS);
const MAX_AUTO_UNPINNED_RULES_PER_MCP = 40;

export function normalizeMcpRuleKind(raw: unknown): McpRuleKind {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_KINDS.has(clean as McpRuleKind)) {
    return clean as McpRuleKind;
  }
  if (clean === 'fact' || clean === 'schema' || clean === 'source_of_truth') return 'truth';
  if (clean === 'bad' || clean === 'error' || clean === 'anti_pattern' || clean === 'pitfall') {
    return 'avoid';
  }
  if (clean === 'step' || clean === 'sequence' || clean === 'order') return 'workflow';
  return 'practice';
}

export function normalizeMcpRuleWhitespace(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function deriveMcpRuleTitle(content: string, explicitTitle?: string): string {
  const cleanExplicit = (explicitTitle ?? '').replace(/\s+/g, ' ').trim();
  if (cleanExplicit) return cleanExplicit.slice(0, 120);
  const firstLine = normalizeMcpRuleWhitespace(content).split('\n')[0] || '';
  if (firstLine.length <= 72) return firstLine;
  const cut = firstLine.slice(0, 72);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function normalizeMcpRules(raw: unknown, fallbackNowIso?: string): McpRuleItem[] {
  if (!Array.isArray(raw)) return [];
  const fallbackNow = fallbackNowIso ?? new Date().toISOString();
  const seenIds = new Set<string>();
  const out: McpRuleItem[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const content = normalizeMcpRuleWhitespace(
      typeof obj.content === 'string'
        ? obj.content
        : typeof obj.ruleText === 'string'
          ? obj.ruleText
          : typeof obj.text === 'string'
            ? obj.text
            : '',
    );
    if (!content) continue;
    const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `mcpr-mig-${i + 1}`;
    const id = seenIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
    seenIds.add(id);

    const updatedAt =
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : typeof obj.updated_at === 'string' && obj.updated_at.trim()
          ? obj.updated_at.trim()
          : fallbackNow;
    const createdAt =
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim()
        : typeof obj.created_at === 'string' && obj.created_at.trim()
          ? obj.created_at.trim()
          : updatedAt;

    const toolName =
      typeof obj.toolName === 'string' && obj.toolName.trim()
        ? obj.toolName.trim().slice(0, 80)
        : typeof obj.tool_name === 'string' && obj.tool_name.trim()
          ? obj.tool_name.trim().slice(0, 80)
          : undefined;

    out.push({
      id,
      title: deriveMcpRuleTitle(content, typeof obj.title === 'string' ? obj.title : undefined),
      content: content.slice(0, 1200),
      kind: normalizeMcpRuleKind(obj.kind),
      source: obj.source === 'auto' ? 'auto' : 'manual',
      enabled: obj.enabled !== false,
      pinned: Boolean(obj.pinned),
      ...(toolName ? { toolName } : {}),
      hitCount:
        typeof obj.hitCount === 'number' && Number.isFinite(obj.hitCount) && obj.hitCount >= 1
          ? Math.round(obj.hitCount)
          : 1,
      createdAt,
      updatedAt,
    });
  }
  return out;
}

export function isMcpAutoLearnEnabled(server: Pick<McpServerConfig, 'autoLearn'>): boolean {
  return server.autoLearn !== false;
}

export function upsertMcpRule(
  rules: McpRuleItem[] | undefined,
  input: {
    id?: string;
    title?: string;
    content: string;
    kind?: McpRuleKind;
    source?: 'auto' | 'manual';
    toolName?: string;
    enabled?: boolean;
    pinned?: boolean;
    nowIso?: string;
  },
): { rules: McpRuleItem[]; rule: McpRuleItem | null; action: 'created' | 'updated' | 'noop' } {
  const list = Array.isArray(rules) ? [...rules] : [];
  const cleanContent = normalizeMcpRuleWhitespace(input.content).slice(0, 1200);
  if (!cleanContent) {
    return { rules: list, rule: null, action: 'noop' };
  }
  const now = input.nowIso ?? new Date().toISOString();
  const cleanTitle = deriveMcpRuleTitle(cleanContent, input.title);
  const cleanTool = input.toolName?.trim() ? input.toolName.trim().slice(0, 80) : undefined;
  const kind = input.kind ? normalizeMcpRuleKind(input.kind) : undefined;

  // 1. Match by explicit id first
  let existingIdx = input.id?.trim()
    ? list.findIndex((r) => r.id === input.id!.trim())
    : -1;

  // 2. Fallback deduplication by exact normalized content (or same title + toolName)
  if (existingIdx === -1) {
    const contentKey = cleanContent.toLowerCase();
    const titleKey = cleanTitle.toLowerCase();
    const toolKey = (cleanTool ?? '').toLowerCase();
    existingIdx = list.findIndex((r) => {
      if (normalizeMcpRuleWhitespace(r.content).toLowerCase() === contentKey) return true;
      if (
        input.title?.trim() &&
        r.title.trim().toLowerCase() === titleKey &&
        (r.toolName ?? '').trim().toLowerCase() === toolKey
      ) {
        return true;
      }
      return false;
    });
  }

  if (existingIdx !== -1) {
    const prev = list[existingIdx];
    const updated: McpRuleItem = {
      ...prev,
      title: input.title?.trim() ? cleanTitle : prev.title || cleanTitle,
      content: cleanContent,
      kind: kind ?? prev.kind,
      toolName: input.toolName !== undefined ? cleanTool : prev.toolName,
      enabled: input.enabled !== undefined ? input.enabled : true,
      pinned: input.pinned !== undefined ? input.pinned : prev.pinned,
      source: input.source === 'manual' ? 'manual' : prev.source,
      hitCount: (prev.hitCount ?? 1) + 1,
      createdAt: prev.createdAt || prev.updatedAt || now,
      updatedAt: now,
    };
    list[existingIdx] = updated;
    return { rules: list, rule: updated, action: 'updated' };
  }

  const created: McpRuleItem = {
    id: `mcpr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    content: cleanContent,
    kind: kind ?? 'practice',
    source: input.source ?? 'manual',
    enabled: input.enabled !== false,
    pinned: Boolean(input.pinned),
    ...(cleanTool ? { toolName: cleanTool } : {}),
    hitCount: 1,
    createdAt: now,
    updatedAt: now,
  };

  const nextAll = [created, ...list];
  // Never evict manual or pinned rules; cap only unpinned auto rules
  const protectedRules = nextAll.filter((r) => r.source === 'manual' || r.pinned);
  const autoUnpinned = nextAll
    .filter((r) => r.source === 'auto' && !r.pinned)
    .slice(0, MAX_AUTO_UNPINNED_RULES_PER_MCP);

  const keptIds = new Set([...protectedRules, ...autoUnpinned].map((r) => r.id));
  const finalRules = nextAll.filter((r) => keptIds.has(r.id));
  return { rules: finalRules, rule: created, action: 'created' };
}

export function updateMcpRule(
  rules: McpRuleItem[] | undefined,
  ruleId: string,
  patch: Partial<Pick<McpRuleItem, 'title' | 'content' | 'kind' | 'toolName' | 'enabled' | 'pinned' | 'source'>>,
  nowIso?: string,
): { rules: McpRuleItem[]; rule: McpRuleItem | null } {
  const list = Array.isArray(rules) ? [...rules] : [];
  const idx = list.findIndex((r) => r.id === ruleId);
  if (idx === -1) return { rules: list, rule: null };

  const prev = list[idx];
  const now = nowIso ?? new Date().toISOString();
  const nextContent =
    patch.content !== undefined
      ? normalizeMcpRuleWhitespace(patch.content).slice(0, 1200) || prev.content
      : prev.content;
  const nextTitle =
    patch.title !== undefined
      ? deriveMcpRuleTitle(nextContent, patch.title)
      : prev.title;
  const nextTool =
    patch.toolName !== undefined
      ? patch.toolName?.trim()
        ? patch.toolName.trim().slice(0, 80)
        : undefined
      : prev.toolName;

  const updated: McpRuleItem = {
    ...prev,
    title: nextTitle,
    content: nextContent,
    kind: patch.kind !== undefined ? normalizeMcpRuleKind(patch.kind) : prev.kind,
    enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
    pinned: patch.pinned !== undefined ? patch.pinned : prev.pinned,
    source: patch.source !== undefined ? patch.source : prev.source,
    createdAt: prev.createdAt || prev.updatedAt || now,
    updatedAt: now,
  };
  if (nextTool) {
    updated.toolName = nextTool;
  } else {
    delete updated.toolName;
  }

  list[idx] = updated;
  return { rules: list, rule: updated };
}

export function deleteMcpRule(
  rules: McpRuleItem[] | undefined,
  ruleId: string,
): { rules: McpRuleItem[]; deleted: McpRuleItem | null } {
  const list = Array.isArray(rules) ? rules : [];
  const target = list.find((r) => r.id === ruleId) ?? null;
  if (!target) return { rules: list, deleted: null };
  return { rules: list.filter((r) => r.id !== ruleId), deleted: target };
}

export function resolveMcpServerByRef(
  servers: McpServerConfig[],
  rawRef: string,
): McpServerConfig | null {
  const ref = rawRef.trim();
  if (!ref) return null;
  const lower = ref.toLowerCase();

  // 1. Exact ID match
  const byId = servers.find((s) => s.id === ref || s.id.toLowerCase() === lower);
  if (byId) return byId;

  // 2. Exact name match
  const byExactName = servers.find((s) => s.name.trim().toLowerCase() === lower);
  if (byExactName) return byExactName;

  // 3. Unique substring match on name or id
  const partial = servers.filter(
    (s) => s.name.toLowerCase().includes(lower) || s.id.toLowerCase().includes(lower),
  );
  if (partial.length === 1) return partial[0];
  return null;
}

export function sortMcpRulesForDisplay(rules: McpRuleItem[] | undefined): McpRuleItem[] {
  if (!Array.isArray(rules)) return [];
  return [...rules].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    const enabledDiff = Number(b.enabled !== false) - Number(a.enabled !== false);
    if (enabledDiff !== 0) return enabledDiff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export function formatMcpRulesForPrompt(
  server: Pick<McpServerConfig, 'id' | 'name' | 'rules'>,
  maxChars = 3200,
): string {
  const active = sortMcpRulesForDisplay(server.rules).filter((r) => r.enabled);
  if (active.length === 0) return '';

  const lines: string[] = [];
  let totalChars = 0;
  for (const r of active) {
    const meta = MCP_RULE_KIND_META[r.kind] ?? MCP_RULE_KIND_META.practice;
    const toolPart = r.toolName ? ` (инструмент: ${r.toolName})` : '';
    const pinPart = r.pinned ? ' ★' : '';
    const titlePart = r.title.trim() && r.title.trim() !== r.content.trim() ? `${r.title.trim()}: ` : '';
    const line = `    • [${meta.promptTag}${pinPart}]${toolPart} ${titlePart}${r.content.replace(/\n+/g, ' ')} [rule_id=${r.id}]`;
    if (totalChars + line.length > maxChars && lines.length > 0) {
      lines.push(`    … (ещё ${active.length - lines.length} правил скрыто по лимиту контекста)`);
      break;
    }
    lines.push(line);
    totalChars += line.length + 1;
  }
  return lines.join('\n');
}

export function formatMcpRuleDate(iso?: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export interface ParsedMcpReflectionAction {
  action: 'upsert' | 'delete';
  serverId: string;
  ruleId?: string;
  kind?: McpRuleKind;
  title?: string;
  content?: string;
  toolName?: string;
}

export function buildMcpReflectionPrompt(params: {
  servers: McpServerConfig[];
  userRequest: string;
  mcpCallOutcomes: string[];
  finalAnswer?: string;
}): string {
  const serversDesc = params.servers
    .map((s) => {
      const existing = formatMcpRulesForPrompt(s, 1400) || '    (правил пока нет)';
      return `MCP "${s.name}" (server_id="${s.id}"):\n${existing}`;
    })
    .join('\n\n');

  const callsBlock = params.mcpCallOutcomes.slice(-14).join('\n') || '(нет вызовов)';
  const answerSnippet = (params.finalAnswer ?? '').trim().slice(0, 500);

  return [
    'Проанализируй работу с MCP-серверами в завершённом запросе и фидбек пользователя.',
    'Выдели не более 2 действительно ценных, конкретных и переиспользуемых правил работы именно для затронутых MCP-серверов:',
    '- "truth": проверенные источники правды (схемы, таблицы, названия полей, права, id, особенности данных);',
    '- "practice": удачный рабочий метод, правильные аргументы или SQL/фильтр;',
    '- "avoid": что вызвало ошибку, какие поля/методы не работают или вводят в заблуждение;',
    '- "workflow": правильный порядок вызовов инструментов этого MCP.',
    'Если в существующем правиле нашлась неточность — обнови его по "rule_id". Если новых неочевидных выводов нет — верни строго [].',
    'НЕ дублируй уже существующие правила и НЕ удаляй закреплённые (★) правила без явного указания пользователя.',
    'Формат ответа — ТОЛЬКО JSON-массив без пояснений:',
    '[{"action":"upsert","server_id":"...","rule_id":"опц.","kind":"truth|practice|avoid|workflow","title":"короткий заголовок","content":"конкретное правило","tool":"опц. имя инструмента"}]',
    '',
    'Затронутые MCP-серверы и их текущие правила:',
    serversDesc,
    '',
    `Запрос / фидбек пользователя: ${params.userRequest.slice(0, 500)}`,
    `Вызовы MCP и их результаты:\n${callsBlock}`,
    answerSnippet ? `Финальный ответ модели:\n${answerSnippet}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseMcpReflectionActions(
  rawText: string,
  allowedServerIds: readonly string[],
): ParsedMcpReflectionAction[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch?.[1] ?? trimmed).trim();
  const arrayMatch = candidate.match(/\[[\s\S]*\]/);
  if (!arrayMatch) return [];

  const allowedSet = new Set(allowedServerIds);
  try {
    const parsed = JSON.parse(arrayMatch[0]) as unknown;
    if (!Array.isArray(parsed)) return [];
    const results: ParsedMcpReflectionAction[] = [];

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawServerId = String(obj.server_id ?? obj.serverId ?? obj.server ?? '').trim();
      const serverId = allowedSet.has(rawServerId)
        ? rawServerId
        : allowedServerIds.length === 1 && !rawServerId
          ? allowedServerIds[0]
          : '';
      if (!serverId) continue;

      const rawAction = String(obj.action ?? 'upsert').trim().toLowerCase();
      const ruleId =
        typeof obj.rule_id === 'string' && obj.rule_id.trim()
          ? obj.rule_id.trim()
          : typeof obj.ruleId === 'string' && obj.ruleId.trim()
            ? obj.ruleId.trim()
            : undefined;

      if (rawAction === 'delete' || rawAction === 'remove') {
        if (!ruleId) continue;
        results.push({ action: 'delete', serverId, ruleId });
      } else {
        const content = normalizeMcpRuleWhitespace(
          typeof obj.content === 'string'
            ? obj.content
            : typeof obj.rule === 'string'
              ? obj.rule
              : typeof obj.ruleText === 'string'
                ? obj.ruleText
                : '',
        ).slice(0, 600);
        if (content.length < 10) continue;
        const title =
          typeof obj.title === 'string' && obj.title.trim()
            ? obj.title.trim().slice(0, 120)
            : deriveMcpRuleTitle(content);
        const toolName =
          typeof obj.tool === 'string' && obj.tool.trim()
            ? obj.tool.trim().slice(0, 80)
            : typeof obj.toolName === 'string' && obj.toolName.trim()
              ? obj.toolName.trim().slice(0, 80)
              : undefined;
        results.push({
          action: 'upsert',
          serverId,
          ...(ruleId ? { ruleId } : {}),
          kind: normalizeMcpRuleKind(obj.kind),
          title,
          content,
          ...(toolName ? { toolName } : {}),
        });
      }
      if (results.length >= 2) break;
    }
    return results;
  } catch {
    return [];
  }
}

function normalizeMcpRuleForCompare(rule: McpRuleItem): string {
  return JSON.stringify({
    id: rule.id,
    title: rule.title.trim(),
    content: normalizeMcpRuleWhitespace(rule.content),
    kind: rule.kind,
    source: rule.source,
    enabled: rule.enabled !== false,
    pinned: Boolean(rule.pinned),
    toolName: rule.toolName?.trim() || '',
  });
}

function mergeRuleTimestamps(preferred: McpRuleItem, secondary: McpRuleItem): McpRuleItem {
  const prefUpd = Date.parse(preferred.updatedAt || '') || 0;
  const secUpd = Date.parse(secondary.updatedAt || '') || 0;
  const prefCre = Date.parse(preferred.createdAt || '') || Number.MAX_SAFE_INTEGER;
  const secCre = Date.parse(secondary.createdAt || '') || Number.MAX_SAFE_INTEGER;
  return {
    ...preferred,
    hitCount: Math.max(preferred.hitCount ?? 1, secondary.hitCount ?? 1),
    createdAt: prefCre <= secCre ? preferred.createdAt : secondary.createdAt,
    updatedAt: prefUpd >= secUpd ? preferred.updatedAt : secondary.updatedAt,
  };
}

/**
 * Rule-level 3-way merge for McpRuleItem[] inside a single MCP server.
 * Concurrent additions of distinct rules on two devices merge cleanly with zero conflict.
 * Concurrent auto-rule edits resolve silently by fresher timestamp.
 * Only concurrent differing manual edits to the exact same rule raise hasConflict.
 */
export function mergeMcpRulesThreeWay(params: {
  baseRules: McpRuleItem[] | null;
  localRules: McpRuleItem[];
  incomingRules: McpRuleItem[];
  defaultNewerChoice?: 'local' | 'incoming';
}): { rules: McpRuleItem[]; hasConflict: boolean } {
  const { baseRules, localRules, incomingRules, defaultNewerChoice = 'incoming' } = params;
  const baseMap = new Map((baseRules ?? []).map((r) => [r.id, r]));
  const localMap = new Map(localRules.map((r) => [r.id, r]));
  const incomingMap = new Map(incomingRules.map((r) => [r.id, r]));
  const hasBase = baseRules !== null;

  const orderedIds: string[] = [];
  const pushId = (id: string) => {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  };
  for (const r of localRules) pushId(r.id);
  for (const r of incomingRules) pushId(r.id);

  let hasConflict = false;
  const merged: McpRuleItem[] = [];

  for (const id of orderedIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const i = incomingMap.get(id);

    if (l && i) {
      const lCmp = normalizeMcpRuleForCompare(l);
      const iCmp = normalizeMcpRuleForCompare(i);
      if (lCmp === iCmp) {
        merged.push(mergeRuleTimestamps(defaultNewerChoice === 'incoming' ? i : l, defaultNewerChoice === 'incoming' ? l : i));
        continue;
      }
      if (hasBase && b) {
        const bCmp = normalizeMcpRuleForCompare(b);
        if (lCmp === bCmp) {
          merged.push(i);
          continue;
        }
        if (iCmp === bCmp) {
          merged.push(l);
          continue;
        }
      }
      // Both sides changed this exact rule differently
      const bothAutoUnpinned = l.source === 'auto' && !l.pinned && i.source === 'auto' && !i.pinned;
      const lTs = Date.parse(l.updatedAt || '') || 0;
      const iTs = Date.parse(i.updatedAt || '') || 0;
      const preferIncoming = iTs !== lTs ? iTs > lTs : defaultNewerChoice === 'incoming';
      const chosen = preferIncoming ? mergeRuleTimestamps(i, l) : mergeRuleTimestamps(l, i);
      merged.push(chosen);
      if (!bothAutoUnpinned) {
        hasConflict = true;
      }
      continue;
    }

    if (l && !i) {
      if (hasBase && b) {
        // Existed in base, deleted on incoming
        const bCmp = normalizeMcpRuleForCompare(b);
        const lCmp = normalizeMcpRuleForCompare(l);
        if (lCmp === bCmp) {
          // Unchanged locally, deleted remotely -> honor deletion
          continue;
        }
        // Modified locally AND deleted remotely
        const autoUnpinned = l.source === 'auto' && !l.pinned;
        if (!autoUnpinned) {
          hasConflict = true;
          merged.push(l);
        } else if (defaultNewerChoice === 'local') {
          merged.push(l);
        }
      } else {
        // Added only on local device
        merged.push(l);
      }
      continue;
    }

    if (!l && i) {
      if (hasBase && b) {
        // Existed in base, deleted locally
        const bCmp = normalizeMcpRuleForCompare(b);
        const iCmp = normalizeMcpRuleForCompare(i);
        if (iCmp === bCmp) {
          // Unchanged remotely, deleted locally -> honor deletion
          continue;
        }
        const autoUnpinned = i.source === 'auto' && !i.pinned;
        if (!autoUnpinned) {
          hasConflict = true;
          merged.push(i);
        } else if (defaultNewerChoice === 'incoming') {
          merged.push(i);
        }
      } else {
        // Added only on incoming device
        merged.push(i);
      }
    }
  }

  // Deduplicate identical normalized content that received different IDs on two devices
  const deduped: McpRuleItem[] = [];
  const byContent = new Map<string, number>();
  for (const r of merged) {
    const key = `${(r.toolName ?? '').trim().toLowerCase()}::${normalizeMcpRuleWhitespace(r.content).toLowerCase()}`;
    const existingPos = byContent.get(key);
    if (existingPos === undefined) {
      byContent.set(key, deduped.length);
      deduped.push(r);
    } else {
      const prev = deduped[existingPos];
      const keepNew = (Date.parse(r.updatedAt || '') || 0) > (Date.parse(prev.updatedAt || '') || 0);
      deduped[existingPos] = keepNew ? mergeRuleTimestamps(r, prev) : mergeRuleTimestamps(prev, r);
    }
  }

  return { rules: deduped, hasConflict };
}
