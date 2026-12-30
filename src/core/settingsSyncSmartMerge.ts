import type {
  CrossProjectAccessConfig,
  GitServiceConnection,
  McpServerConfig,
  NotificationChannelConfig,
  PlatformKind,
  PlatformPathsConfig,
  PortableProjectSyncEntry,
  ProjectAccessPermissions,
  ProjectPlatformPathsConfig,
  ProjectRemoteTarget,
  ProjectSandboxConfig,
  ProjectWatchConfig,
  ProviderConfig,
  RemoteWatchDeviceInfo,
  SelfLearningRule,
  SettingsState,
  SlashCommandConfig,
  TelegramTriggerConfig,
  TriggerEventKind,
  WatchAiAnalysisConfig,
} from '../types/mwai';
import { normalizeCrossAccessConfig } from './crossAccess';
import {
  formatGitConnectionDisplayName,
  normalizeGitServiceBaseUrl,
  normalizeGitServiceKind,
  sanitizeGitOwner,
  stripGitConnectionTokens,
} from './gitConnections';
import { mergeMcpRulesThreeWay, normalizeMcpRules } from './mcpRules';
import { resolveSlashCommandAgentAccess } from './mcpSlash';
import { normalizeProjectPermissions } from './projectPermissions';
import { normalizeProjectSandboxConfig } from './sandbox';
import { createDefaultWatchConfig, normalizeWatchAiAnalysisConfig } from './watchKnowledge';
import type {
  PortableSettingsPayload,
  SyncAutoMergedEntry,
  SyncConflictChoiceSide,
  SyncConflictDiffEntry,
  SyncConflictItem,
  SyncConflictSectionId,
} from './settingsSync';

const KNOWN_PORTABLE_PROJECT_KEYS = new Set<string>([
  'id',
  'name',
  'description',
  'remoteRepo',
  'gitConnectionId',
  'extraRemoteTargets',
  'policy',
  'trustedAutoRelease',
  'permissions',
  'crossAccess',
  'sandboxConfig',
  'watchConfig',
  'platformPaths',
  'referenceFolders',
  'watchDevices',
]);

const LOCAL_ONLY_PROJECT_KEYS_SET = new Set<string>([
  'rootPath',
  'gitDirOverride',
  'watchState',
  'remoteWatchDevices',
  'messages',
  'files',
  'approvals',
  'ptyLines',
  'plan',
  'planHistory',
  'ciWatch',
]);

const TRIGGER_EVENT_KEYS: TriggerEventKind[] = [
  'ci_failed',
  'ci_passed',
  'release_published',
  'watch_alert',
  'agent_finished',
  'agent_approval_needed',
  'agent_error',
];

const TRIGGER_EVENT_LABELS: Record<TriggerEventKind, string> = {
  ci_failed: 'Падение CI',
  ci_passed: 'Успех CI',
  release_published: 'Новый релиз',
  watch_alert: 'Событие Watch',
  agent_finished: 'Завершение агента',
  agent_approval_needed: 'Запрос подтверждения',
  agent_error: 'Ошибка агента',
};

const PERMISSION_LABELS: Record<keyof ProjectAccessPermissions, string> = {
  githubRead: 'Чтение GitHub',
  githubWrite: 'Запись GitHub',
  gitLocalWrite: 'Локальный Git',
  localBuildAndTest: 'Сборка и тесты',
  shellCommands: 'Shell-команды',
  installDependencies: 'Установка пакетов',
};

const PERMISSION_LEVEL_RU: Record<string, string> = {
  allow: 'разрешить',
  ask: 'спрашивать',
  deny: 'запретить',
};

const PROMPT_TEMPLATE_FIELDS: Array<[string, string]> = [
  ['agentBaseTemplate', 'Инструкция Агента'],
  ['chatBaseTemplate', 'Инструкция Чата'],
  ['toolFormatHeader', 'Формат инструментов'],
  ['truncatedToolRetryPrompt', 'Обрыв tool-вызова'],
  ['streamContinuationPrompt', 'Продолжение потока'],
  ['intentNudgePrompt', 'Переход к действию'],
  ['planGuardPrompt', 'Контроль плана'],
  ['selfCheckGuardPrompt', 'Самопроверка'],
  ['hallucinationGuardPrompt', 'Защита от выдумок'],
  ['reasoningLoopPrompt', 'Контроль зацикливания'],
];

const APPEARANCE_FIELDS: Array<[keyof SettingsState, string]> = [
  ['theme', 'Тема'],
  ['wallpaper', 'Обои'],
  ['wallpaperSeed', 'Вариант узора'],
  ['accentColor', 'Акцентный цвет'],
  ['accentIntensity', 'Насыщенность акцента'],
  ['wallpaperIntensity', 'Интенсивность обоев'],
  ['bubbleSurfaceMode', 'Стиль сообщений'],
  ['bubbleOpacity', 'Прозрачность сообщений'],
  ['gradientEnabled', 'Градиент'],
  ['uiScaleLandscape', 'Масштаб (гориз.)'],
  ['uiScalePortrait', 'Масштаб (верт.)'],
];

export const CONFLICT_SECTION_TITLES_MAP: Record<SyncConflictSectionId, string> = {
  appearance: 'Оформление, тема и обои',
  agent: 'Параметры агента и генерации',
  git: 'Профиль Git и хостинг',
  prompts: 'Системные инструкции (Агент / Чат)',
  telegram: 'Настройки и триггеры Telegram',
  providers: 'Список и настройки провайдеров',
  overrides: 'Лимиты контекста и уровни размышления',
  mcp: 'MCP-серверы',
  commands: 'Пользовательские /-команды',
  rules: 'Правила самообучения',
  projects: 'Список проектов и политики',
};

export function canonicalizeForStableJson(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) return val.map(canonicalizeForStableJson);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const v = obj[key];
      if (v === undefined) continue;
      sorted[key] = canonicalizeForStableJson(v);
    }
    return sorted;
  }
  return val;
}

/**
 * Deterministic canonical JSON serialization: recursively sorts plain object keys
 * and omits `undefined` properties so key insertion order or omitted defaults never
 * produce phantom sync diffs.
 */
export function stableJson(val: unknown): string {
  try {
    return JSON.stringify(canonicalizeForStableJson(val));
  } catch {
    return '';
  }
}

export function normalizeRepoMatchKey(repo?: string): string {
  return (repo ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+\//, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');
}

export function normalizeProviderBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '').toLowerCase();
}

export function normalizeRuleTextForSync(raw: string | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizeTriggerEventsForCompare(
  events?: Partial<Record<TriggerEventKind, boolean>> | null,
): Record<TriggerEventKind, boolean> {
  return {
    ci_failed: events?.ci_failed ?? true,
    ci_passed: events?.ci_passed ?? false,
    release_published: events?.release_published ?? true,
    watch_alert: events?.watch_alert ?? true,
    agent_finished: events?.agent_finished ?? true,
    agent_approval_needed: events?.agent_approval_needed ?? true,
    agent_error: events?.agent_error ?? true,
  };
}

export function normalizePortableWatchConfigForCompare(
  cfg?: (Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean }) | null,
): Omit<ProjectWatchConfig, 'enabled'> {
  const def = createDefaultWatchConfig();
  return {
    intervalSec:
      typeof cfg?.intervalSec === 'number' && Number.isFinite(cfg.intervalSec) && cfg.intervalSec > 0
        ? Math.round(cfg.intervalSec)
        : def.intervalSec,
    watchCi: typeof cfg?.watchCi === 'boolean' ? cfg.watchCi : def.watchCi,
    watchGit: typeof cfg?.watchGit === 'boolean' ? cfg.watchGit : def.watchGit,
    watchFiles: typeof cfg?.watchFiles === 'boolean' ? cfg.watchFiles : def.watchFiles,
    watchReleases:
      typeof cfg?.watchReleases === 'boolean' ? cfg.watchReleases : Boolean(def.watchReleases),
    showReleaseNotesInFeed:
      typeof cfg?.showReleaseNotesInFeed === 'boolean'
        ? cfg.showReleaseNotesInFeed
        : Boolean(def.showReleaseNotesInFeed),
    mergeReleaseWithCi:
      typeof cfg?.mergeReleaseWithCi === 'boolean'
        ? cfg.mergeReleaseWithCi
        : Boolean(def.mergeReleaseWithCi),
    autoRerunTransientCiFailures: Boolean(cfg?.autoRerunTransientCiFailures),
    autoUpdateDigest:
      typeof cfg?.autoUpdateDigest === 'boolean' ? cfg.autoUpdateDigest : def.autoUpdateDigest,
    customFocus: (cfg?.customFocus ?? '').trim(),
  };
}

export function normalizePortableSandboxConfigForCompare(
  cfg?: ProjectSandboxConfig | null,
): Record<string, unknown> {
  const norm = normalizeProjectSandboxConfig(cfg);
  return {
    enabled: Boolean(cfg?.enabled),
    runtime: norm.runtime,
    image: norm.image,
    mountMode: norm.mountMode,
    ephemeralDirs: [...(norm.ephemeralDirs ?? [])].sort(),
    setupCommand: (norm.setupCommand ?? '').trim(),
    networkDisabled: Boolean(norm.networkDisabled),
    autoStartOnRun: Boolean(cfg?.autoStartOnRun),
  };
}

export function normalizeExtraRemoteTargetsForCompare(
  targets?: ProjectRemoteTarget[] | null,
): Array<{ connectionId: string; remoteRepo: string; remoteName: string }> {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  return targets
    .map((t) => ({
      connectionId: (t.connectionId ?? '').trim(),
      remoteRepo: normalizeRepoMatchKey(t.remoteRepo),
      remoteName: (t.remoteName ?? '').trim(),
    }))
    .filter((t) => Boolean(t.remoteRepo || t.connectionId))
    .sort((a, b) =>
      `${a.connectionId}|${a.remoteRepo}|${a.remoteName}`.localeCompare(
        `${b.connectionId}|${b.remoteRepo}|${b.remoteName}`,
      ),
    );
}

export function normalizeReferenceFoldersForCompare(folders?: string[] | null): string[] {
  if (!Array.isArray(folders) || folders.length === 0) return [];
  return Array.from(new Set(folders.map((f) => String(f ?? '').trim()).filter(Boolean))).sort();
}

export function normalizeCrossAccessForCompare(
  raw?: Partial<CrossProjectAccessConfig> | null,
): CrossProjectAccessConfig {
  const norm = normalizeCrossAccessConfig(raw);
  return {
    ...norm,
    allowedProjectIds: [...(norm.allowedProjectIds ?? [])].sort(),
    allowedRemoteRepos: [...(norm.allowedRemoteRepos ?? [])]
      .map((r) => r.toLowerCase())
      .sort(),
  };
}

export function getCanonicalProjectIdentityKey(p: PortableProjectSyncEntry): string {
  const repo = normalizeRepoMatchKey(p.remoteRepo);
  if (repo) return `repo:${repo}`;
  const name = (p.name ?? '').trim().toLowerCase();
  if (name) return `name:${name}`;
  return `id:${p.id}`;
}

export function normalizePortableProjectForCompare(
  p: PortableProjectSyncEntry,
): Record<string, unknown> {
  const trustedAutoRelease = Boolean(p.trustedAutoRelease);
  const policy = p.policy === 'watch' ? 'auto' : (p.policy ?? 'auto');
  const out: Record<string, unknown> = {
    name: (p.name ?? '').trim(),
    description: (p.description ?? '').trim(),
    remoteRepo: normalizeRepoMatchKey(p.remoteRepo),
    gitConnectionId: (p.gitConnectionId ?? '').trim(),
    extraRemoteTargets: normalizeExtraRemoteTargetsForCompare(p.extraRemoteTargets),
    policy,
    trustedAutoRelease,
    permissions: normalizeProjectPermissions(p.permissions, trustedAutoRelease),
    crossAccess: normalizeCrossAccessForCompare(p.crossAccess),
    watchConfig: normalizePortableWatchConfigForCompare(p.watchConfig),
    sandboxConfig: normalizePortableSandboxConfigForCompare(p.sandboxConfig),
    referenceFolders: normalizeReferenceFoldersForCompare(p.referenceFolders),
  };
  // Preserve unknown future fields for forward-compatible equality checks
  const rawObj = p as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(rawObj)) {
    if (v === undefined) continue;
    if (KNOWN_PORTABLE_PROJECT_KEYS.has(k) || LOCAL_ONLY_PROJECT_KEYS_SET.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function normalizeGitConnectionMatchKey(
  c: Pick<GitServiceConnection, 'service' | 'url' | 'owner'>,
): string {
  const svc = normalizeGitServiceKind(c.service);
  const url = normalizeGitServiceBaseUrl(svc, c.url).toLowerCase();
  const owner = sanitizeGitOwner(c.owner).toLowerCase();
  return `${svc}|${url}|${owner}`;
}

export function normalizeGitConnectionForCompare(c: GitServiceConnection): Record<string, unknown> {
  const stripped = stripGitConnectionTokens([c])[0];
  return {
    service: stripped.service,
    url: stripped.url.toLowerCase(),
    owner: (stripped.owner ?? '').toLowerCase(),
    label: (stripped.label ?? '').trim(),
    isDefault: Boolean(stripped.isDefault),
  };
}

export function normalizeTelegramConfigForCompare(
  tg?: TelegramTriggerConfig | null,
): Record<string, unknown> | null {
  if (!tg) return null;
  return {
    enabled: Boolean(tg.enabled),
    botUsername: (tg.botUsername ?? '').trim(),
    targetChatId: (tg.targetChatId ?? '').trim(),
    attachMarkdownDigest: Boolean(tg.attachMarkdownDigest),
    includeReleaseNotes: tg.includeReleaseNotes !== false,
    interactivePollingEnabled: Boolean(tg.interactivePollingEnabled),
    pollIntervalSec:
      typeof tg.pollIntervalSec === 'number' && Number.isFinite(tg.pollIntervalSec)
        ? tg.pollIntervalSec
        : 10,
    updateTransport: tg.updateTransport ?? 'direct',
    relayUrl: (tg.relayUrl ?? '').trim(),
    relayShowAllDevices: Boolean(tg.relayShowAllDevices),
    notificationTemplate: (tg.notificationTemplate ?? '').trim(),
    events: normalizeTriggerEventsForCompare(tg.events),
    profile: tg.profile
      ? {
          name: (tg.profile.name ?? '').trim(),
          shortDescription: (tg.profile.shortDescription ?? '').trim(),
          description: (tg.profile.description ?? '').trim(),
        }
      : null,
  };
}

export function normalizeNotificationChannelForCompare(
  ch: NotificationChannelConfig,
): Record<string, unknown> {
  return {
    name: (ch.name ?? '').trim(),
    type: ch.type,
    enabled: Boolean(ch.enabled),
    projectScope: Array.isArray(ch.projectScope)
      ? [...ch.projectScope].sort()
      : ch.projectScope,
    events: normalizeTriggerEventsForCompare(ch.events),
    includeDeviceSignature: Boolean(ch.includeDeviceSignature),
    attachMarkdownDigest: Boolean(ch.attachMarkdownDigest),
    includeReleaseNotes: ch.includeReleaseNotes !== false,
    telegramChatId: (ch.telegramChatId ?? '').trim(),
    telegramLabel: (ch.telegramLabel ?? '').trim(),
    webhookUrl: (ch.webhookUrl ?? '').trim(),
    webhookMethod: ch.webhookMethod ?? 'POST',
    webhookAuthHeaderName: (ch.webhookAuthHeaderName ?? '').trim(),
    webhookTimeoutSec: ch.webhookTimeoutSec ?? 15,
    webhookWaitForReply: Boolean(ch.webhookWaitForReply),
    webhookReplyPollUrl: (ch.webhookReplyPollUrl ?? '').trim(),
    webhookReplyPollIntervalSec: ch.webhookReplyPollIntervalSec ?? 10,
  };
}

export function normalizeMcpServerForCompare(s: McpServerConfig): Record<string, unknown> {
  const rules = Array.isArray(s.rules)
    ? normalizeMcpRules(s.rules)
        .map((r) => ({
          kind: r.kind,
          title: (r.title ?? '').replace(/\s+/g, ' ').trim(),
          content: (r.content ?? '').replace(/\s+/g, ' ').trim(),
          toolName: (r.toolName ?? '').trim(),
          enabled: r.enabled !== false,
          pinned: Boolean(r.pinned),
          source: r.source ?? 'manual',
        }))
        .sort((a, b) =>
          `${a.kind}:${a.title}:${a.content}`.localeCompare(`${b.kind}:${b.title}:${b.content}`),
        )
    : [];
  return {
    name: (s.name ?? '').trim(),
    transport: s.transport,
    target: (s.target ?? '').trim(),
    enabled: Boolean(s.enabled),
    autoLearn: s.autoLearn ?? false,
    rules,
  };
}

export function normalizeSlashCommandForCompare(c: SlashCommandConfig): Record<string, unknown> {
  return {
    command: c.command.trim().toLowerCase(),
    description: (c.description ?? '').trim(),
    category: c.category ?? 'custom',
    script: (c.script ?? '').trim(),
    executionMode: c.executionMode ?? 'background',
    agentAccess: resolveSlashCommandAgentAccess(c),
  };
}

export function normalizeProviderForCompare(p: ProviderConfig): Record<string, unknown> {
  return {
    name: (p.name ?? '').trim(),
    baseUrl: normalizeProviderBaseUrl(p.baseUrl || ''),
    isOnline: Boolean(p.isOnline),
    allowParallel: Boolean(p.allowParallel),
    maxConcurrent: p.maxConcurrent,
    timeoutSec: p.timeoutSec,
    ...(p.isOnline
      ? {
          contextLength: p.contextLength,
          reasoningEfforts: Array.isArray(p.reasoningEfforts) ? [...p.reasoningEfforts] : [],
        }
      : {}),
  };
}

export function normalizeRuleForCompareWithoutId(
  rule: SelfLearningRule,
): Record<string, unknown> {
  return {
    scope: rule.scope,
    ...(rule.scope === 'project' && rule.projectId ? { projectId: rule.projectId } : {}),
    category: rule.category,
    ruleText: normalizeRuleTextForSync(rule.ruleText),
    source: rule.source,
    enabled: Boolean(rule.enabled),
    pinned: Boolean(rule.pinned),
  };
}

export function getCanonicalRuleKey(rule: SelfLearningRule): string {
  return `${rule.scope}::${rule.scope === 'project' ? (rule.projectId ?? '') : ''}::${normalizeRuleTextForSync(rule.ruleText).toLowerCase()}`;
}

export function getCanonicalMcpKey(s: McpServerConfig): string {
  const tgt = (s.target ?? '').trim().toLowerCase();
  if (tgt) return `${s.transport}:${tgt}`;
  if (s.id) return `id:${s.id}`;
  return `name:${(s.name ?? '').trim().toLowerCase()}`;
}

export function getCanonicalProviderKey(p: ProviderConfig): string {
  return normalizeProviderBaseUrl(p.baseUrl || '') || p.id || (p.name ?? '').trim().toLowerCase();
}

export function getCanonicalChannelKey(ch: NotificationChannelConfig): string {
  const dest =
    ch.type === 'telegram'
      ? (ch.telegramChatId ?? '').trim().toLowerCase()
      : (ch.webhookUrl ?? '').trim().toLowerCase();
  if (dest) return `${ch.type}:${dest}`;
  if (ch.id) return `id:${ch.id}`;
  return `${ch.type}:${(ch.name ?? '').trim().toLowerCase()}`;
}

/**
 * Multi-pass canonical entity alignment across `(base, local, incoming)`:
 * pairs entities by priority matchers (e.g. exact `id`, then `remoteRepo`, then `name`)
 * so the same entity created independently on two devices with different IDs never
 * creates duplicate "only here" + "new in file" entries.
 */
export interface AlignedThreeWayEntity<T> {
  key: string;
  base?: T;
  local?: T;
  incoming?: T;
}

export function alignThreeWayEntities<T>(input: {
  baseItems: readonly T[] | null | undefined;
  localItems: readonly T[];
  incomingItems: readonly T[];
  /** Ordered matchers from strongest (exact id) to weakest (canonical repo/name). Return empty string to skip. */
  matchKeys: Array<(item: T) => string>;
  /** Stable canonical key used to identify the aligned tuple in conflict diffs & choices. */
  canonicalKey: (item: T) => string;
}): AlignedThreeWayEntity<T>[] {
  const locals = [...input.localItems];
  const incomings = [...input.incomingItems];
  const bases = Array.isArray(input.baseItems) ? [...input.baseItems] : [];

  const pairedLocalIdx = new Set<number>();
  const pairedIncomingIdx = new Set<number>();
  const pairedBaseIdx = new Set<number>();

  const pairs: Array<{ local?: T; incoming?: T; base?: T }> = [];

  // 1. Pair local <-> incoming across priority matchers
  for (const keyFn of input.matchKeys) {
    const incByKey = new Map<string, number[]>();
    incomings.forEach((item, idx) => {
      if (pairedIncomingIdx.has(idx)) return;
      const k = keyFn(item);
      if (!k) return;
      const arr = incByKey.get(k) ?? [];
      arr.push(idx);
      incByKey.set(k, arr);
    });

    locals.forEach((lItem, lIdx) => {
      if (pairedLocalIdx.has(lIdx)) return;
      const k = keyFn(lItem);
      if (!k) return;
      const candidates = incByKey.get(k);
      if (!candidates || candidates.length === 0) return;
      const iIdx = candidates.shift()!;
      pairedLocalIdx.add(lIdx);
      pairedIncomingIdx.add(iIdx);
      pairs.push({ local: lItem, incoming: incomings[iIdx] });
    });
  }

  // Remaining unpaired incoming & local items
  incomings.forEach((iItem, iIdx) => {
    if (!pairedIncomingIdx.has(iIdx)) {
      pairs.push({ incoming: iItem });
    }
  });
  locals.forEach((lItem, lIdx) => {
    if (!pairedLocalIdx.has(lIdx)) {
      pairs.push({ local: lItem });
    }
  });

  // 2. Attach base item to each pair using the same priority matchers
  if (bases.length > 0) {
    for (const keyFn of input.matchKeys) {
      const baseByKey = new Map<string, number[]>();
      bases.forEach((bItem, bIdx) => {
        if (pairedBaseIdx.has(bIdx)) return;
        const k = keyFn(bItem);
        if (!k) return;
        const arr = baseByKey.get(k) ?? [];
        arr.push(bIdx);
        baseByKey.set(k, arr);
      });

      for (const pair of pairs) {
        if (pair.base !== undefined) continue;
        const keysToTry = new Set<string>();
        if (pair.local !== undefined) {
          const k = keyFn(pair.local);
          if (k) keysToTry.add(k);
        }
        if (pair.incoming !== undefined) {
          const k = keyFn(pair.incoming);
          if (k) keysToTry.add(k);
        }
        for (const k of keysToTry) {
          const candidates = baseByKey.get(k);
          if (candidates && candidates.length > 0) {
            const bIdx = candidates.shift()!;
            pairedBaseIdx.add(bIdx);
            pair.base = bases[bIdx];
            break;
          }
        }
      }
    }
  }

  // 3. Assign deterministic unique keys
  const usedKeys = new Set<string>();
  const out: AlignedThreeWayEntity<T>[] = [];
  for (const pair of pairs) {
    const sample = pair.incoming ?? pair.local ?? pair.base;
    if (!sample) continue;
    let baseKey = input.canonicalKey(sample) || 'item';
    let key = baseKey;
    let suffix = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey}#${suffix}`;
      suffix += 1;
    }
    usedKeys.add(key);
    out.push({ key, base: pair.base, local: pair.local, incoming: pair.incoming });
  }

  return out;
}

export function formatDiffValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return 'не задано';
  if (typeof val === 'boolean') return val ? 'вкл' : 'выкл';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    const clean = val.replace(/\s+/g, ' ').trim();
    return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
  }
  const serialized = stableJson(val);
  return serialized.length > 140 ? `${serialized.slice(0, 137)}…` : serialized;
}

export function formatStringExcerptDiff(
  localRaw: string | undefined,
  incomingRaw: string | undefined,
): { localValue: string; incomingValue: string } {
  const a = localRaw ?? '';
  const b = incomingRaw ?? '';
  if (!a && !b) return { localValue: 'пусто', incomingValue: 'пусто' };
  if (!a) return { localValue: 'не задано (по умолчанию)', incomingValue: formatDiffValue(b) };
  if (!b) return { localValue: formatDiffValue(a), incomingValue: 'не задано (по умолчанию)' };

  let prefix = 0;
  const maxCommon = Math.min(a.length, b.length);
  while (prefix < maxCommon && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  const snippetStart = Math.max(0, prefix - 24);
  const clip = (str: string): string => {
    const slice = str.slice(snippetStart, snippetStart + 120).replace(/\s+/g, ' ').trim();
    const head = snippetStart > 0 ? '…' : '';
    const tail = snippetStart + 120 < str.length ? '…' : '';
    return `${head}${slice}${tail} (${str.length} симв.)`;
  };
  return {
    localValue: clip(a),
    incomingValue: clip(b),
  };
}

type ThreeWayFieldOutcome<T> =
  | { state: 'unchanged'; value: T }
  | { state: 'auto_local'; value: T }
  | { state: 'auto_incoming'; value: T }
  | { state: 'conflict'; value: T };

function pickFieldThreeWay<T>(input: {
  hasBase: boolean;
  baseVal: T;
  localVal: T;
  incomingVal: T;
  normalize?: (v: T) => unknown;
  defaultSide: SyncConflictChoiceSide;
}): ThreeWayFieldOutcome<T> {
  const norm = input.normalize ?? ((v: T) => v);
  const lStr = stableJson(norm(input.localVal));
  const iStr = stableJson(norm(input.incomingVal));
  if (lStr === iStr) {
    return {
      state: 'unchanged',
      value: input.defaultSide === 'incoming' ? input.incomingVal : input.localVal,
    };
  }
  if (input.hasBase) {
    const bStr = stableJson(norm(input.baseVal));
    if (lStr === bStr && iStr !== bStr) {
      return { state: 'auto_incoming', value: input.incomingVal };
    }
    if (iStr === bStr && lStr !== bStr) {
      return { state: 'auto_local', value: input.localVal };
    }
  }
  return {
    state: 'conflict',
    value: input.defaultSide === 'incoming' ? input.incomingVal : input.localVal,
  };
}

export function describePermissionsDiff(
  lp: ProjectAccessPermissions,
  ip: ProjectAccessPermissions,
  onlyKeys?: Array<keyof ProjectAccessPermissions>,
): { localValue: string; incomingValue: string } {
  const keys =
    onlyKeys ??
    (Object.keys(PERMISSION_LABELS) as Array<keyof ProjectAccessPermissions>).filter(
      (k) => lp[k] !== ip[k],
    );
  const fmt = (p: ProjectAccessPermissions) =>
    keys.map((k) => `${PERMISSION_LABELS[k]}: ${PERMISSION_LEVEL_RU[p[k]] ?? p[k]}`).join(' · ') ||
    'по умолчанию';
  return { localValue: fmt(lp), incomingValue: fmt(ip) };
}

export function describeWatchConfigDiff(
  lw: Omit<ProjectWatchConfig, 'enabled'>,
  iw: Omit<ProjectWatchConfig, 'enabled'>,
  onlyKeys?: string[],
): { localValue: string; incomingValue: string } {
  const watchLabels: Array<[keyof Omit<ProjectWatchConfig, 'enabled'>, string]> = [
    ['intervalSec', 'интервал (с)'],
    ['watchCi', 'CI'],
    ['watchGit', 'Git'],
    ['watchFiles', 'файлы'],
    ['watchReleases', 'релизы'],
    ['showReleaseNotesInFeed', 'описание релиза в ленте'],
    ['mergeReleaseWithCi', 'объединять релиз с CI'],
    ['autoRerunTransientCiFailures', 'авто-перезапуск CI'],
    ['autoUpdateDigest', 'авто-сводка'],
    ['customFocus', 'фокус'],
  ];
  const diffKeys = watchLabels.filter(([k]) => {
    if (onlyKeys && !onlyKeys.includes(String(k))) return false;
    return stableJson(lw[k]) !== stableJson(iw[k]);
  });
  const fmt = (w: Omit<ProjectWatchConfig, 'enabled'>) =>
    diffKeys
      .map(([k, lbl]) => `${lbl}: ${formatDiffValue(w[k])}`)
      .join(' · ') || 'по умолчанию';
  return { localValue: fmt(lw), incomingValue: fmt(iw) };
}

export function describeCrossAccessDiff(
  lc: CrossProjectAccessConfig,
  ic: CrossProjectAccessConfig,
  onlyKeys?: string[],
): { localValue: string; incomingValue: string } {
  const labels: Array<[keyof CrossProjectAccessConfig, string]> = [
    ['isManagerMode', 'режим менеджера'],
    ['projectsScope', 'область проектов'],
    ['projectsMode', 'доступ к проектам'],
    ['allowedProjectIds', 'разрешённые проекты'],
    ['remoteReposEnabled', 'удалённые репо'],
    ['remoteReposScope', 'область репо'],
    ['remoteReposMode', 'доступ к репо'],
    ['allowedRemoteRepos', 'разрешённые репо'],
  ];
  const diffKeys = labels.filter(([k]) => {
    if (onlyKeys && !onlyKeys.includes(String(k))) return false;
    return stableJson(lc[k]) !== stableJson(ic[k]);
  });
  const fmt = (c: CrossProjectAccessConfig) =>
    diffKeys
      .map(([k, lbl]) => {
        const val = c[k];
        if (Array.isArray(val)) return `${lbl}: ${val.length > 0 ? val.join(', ') : 'пусто'}`;
        return `${lbl}: ${formatDiffValue(val)}`;
      })
      .join(' · ') || 'по умолчанию';
  return { localValue: fmt(lc), incomingValue: fmt(ic) };
}

export function describeSandboxDiff(
  ls: Record<string, unknown>,
  is: Record<string, unknown>,
): { localValue: string; incomingValue: string } {
  const labels: Array<[string, string]> = [
    ['enabled', 'вкл'],
    ['runtime', 'рантайм'],
    ['image', 'образ'],
    ['mountMode', 'монтирование'],
    ['ephemeralDirs', 'кэш-папки'],
    ['setupCommand', 'команда настройки'],
    ['networkDisabled', 'без сети'],
    ['autoStartOnRun', 'авто-запуск'],
  ];
  const diffKeys = labels.filter(([k]) => stableJson(ls[k]) !== stableJson(is[k]));
  const fmt = (s: Record<string, unknown>) =>
    diffKeys
      .map(([k, lbl]) => {
        const v = s[k];
        if (Array.isArray(v)) return `${lbl}: ${v.join(', ') || 'нет'}`;
        return `${lbl}: ${formatDiffValue(v)}`;
      })
      .join(' · ') || 'по умолчанию';
  return { localValue: fmt(ls), incomingValue: fmt(is) };
}

export function describePortableProjectDiff(
  lp: PortableProjectSyncEntry,
  ip: PortableProjectSyncEntry,
): { localValue: string; incomingValue: string } {
  const ln = normalizePortableProjectForCompare(lp);
  const in_ = normalizePortableProjectForCompare(ip);
  const localParts: string[] = [];
  const incParts: string[] = [];
  const push = (lbl: string, a: string, b: string) => {
    localParts.push(`${lbl}: ${a}`);
    incParts.push(`${lbl}: ${b}`);
  };
  if (ln.name !== in_.name) push('имя', String(ln.name || '—'), String(in_.name || '—'));
  if (ln.policy !== in_.policy) push('политика', String(ln.policy), String(in_.policy));
  if (ln.trustedAutoRelease !== in_.trustedAutoRelease) {
    push('авто-релиз', ln.trustedAutoRelease ? 'вкл' : 'выкл', in_.trustedAutoRelease ? 'вкл' : 'выкл');
  }
  if (ln.remoteRepo !== in_.remoteRepo) {
    push('репозиторий', lp.remoteRepo || 'нет', ip.remoteRepo || 'нет');
  }
  if (ln.description !== in_.description) {
    push('описание', formatDiffValue(ln.description), formatDiffValue(in_.description));
  }
  if (ln.gitConnectionId !== in_.gitConnectionId) {
    push('Git-подключение', formatDiffValue(ln.gitConnectionId), formatDiffValue(in_.gitConnectionId));
  }
  if (stableJson(ln.extraRemoteTargets) !== stableJson(in_.extraRemoteTargets)) {
    const fmtT = (list?: ProjectRemoteTarget[]) =>
      list && list.length > 0 ? list.map((t) => t.remoteRepo).join(', ') : 'нет';
    push('доп. зеркала', fmtT(lp.extraRemoteTargets), fmtT(ip.extraRemoteTargets));
  }
  if (stableJson(ln.permissions) !== stableJson(in_.permissions)) {
    const d = describePermissionsDiff(
      ln.permissions as ProjectAccessPermissions,
      in_.permissions as ProjectAccessPermissions,
    );
    push('права', d.localValue, d.incomingValue);
  }
  if (stableJson(ln.crossAccess) !== stableJson(in_.crossAccess)) {
    const d = describeCrossAccessDiff(
      ln.crossAccess as CrossProjectAccessConfig,
      in_.crossAccess as CrossProjectAccessConfig,
    );
    push('доступ', d.localValue, d.incomingValue);
  }
  if (stableJson(ln.watchConfig) !== stableJson(in_.watchConfig)) {
    const d = describeWatchConfigDiff(
      ln.watchConfig as Omit<ProjectWatchConfig, 'enabled'>,
      in_.watchConfig as Omit<ProjectWatchConfig, 'enabled'>,
    );
    push('Watch', d.localValue, d.incomingValue);
  }
  if (stableJson(ln.sandboxConfig) !== stableJson(in_.sandboxConfig)) {
    const d = describeSandboxDiff(
      ln.sandboxConfig as Record<string, unknown>,
      in_.sandboxConfig as Record<string, unknown>,
    );
    push('песочница', d.localValue, d.incomingValue);
  }
  if (stableJson(ln.referenceFolders) !== stableJson(in_.referenceFolders)) {
    const fmtF = (list?: string[]) => (list && list.length > 0 ? list.join(', ') : 'нет');
    push('справочные папки', fmtF(lp.referenceFolders), fmtF(ip.referenceFolders));
  }
  if (localParts.length === 0) {
    return {
      localValue: `политика: ${lp.policy}${lp.remoteRepo ? `, ${lp.remoteRepo}` : ''}`,
      incomingValue: `политика: ${ip.policy}${ip.remoteRepo ? `, ${ip.remoteRepo}` : ''}`,
    };
  }
  return {
    localValue: localParts.join(' · '),
    incomingValue: incParts.join(' · '),
  };
}

export function describeProviderDiff(
  lp: ProviderConfig,
  ip: ProviderConfig,
): { localValue: string; incomingValue: string } {
  const fields: Array<[string, unknown, unknown]> = [
    ['имя', lp.name, ip.name],
    ['URL', lp.baseUrl, ip.baseUrl],
    ['тип', lp.isOnline ? 'облако' : 'локальный', ip.isOnline ? 'облако' : 'локальный'],
    ['параллельность', lp.allowParallel ? `да (${lp.maxConcurrent})` : 'нет', ip.allowParallel ? `да (${ip.maxConcurrent})` : 'нет'],
    ['таймаут', `${lp.timeoutSec}с`, `${ip.timeoutSec}с`],
  ];
  if (lp.isOnline || ip.isOnline) {
    fields.push(['n_ctx', lp.contextLength, ip.contextLength]);
    fields.push([
      'уровни рассуждений',
      (lp.reasoningEfforts ?? []).join(', ') || 'нет',
      (ip.reasoningEfforts ?? []).join(', ') || 'нет',
    ]);
  }
  const changed = fields.filter(([, a, b]) => stableJson(a) !== stableJson(b));
  if (changed.length === 0) {
    return {
      localValue: `${lp.name} · ${lp.baseUrl}`,
      incomingValue: `${ip.name} · ${ip.baseUrl}`,
    };
  }
  return {
    localValue: changed.map(([lbl, a]) => `${lbl}: ${formatDiffValue(a)}`).join(' · '),
    incomingValue: changed.map(([lbl, , b]) => `${lbl}: ${formatDiffValue(b)}`).join(' · '),
  };
}

export function describeMcpDiff(
  lsrv: McpServerConfig,
  isrv: McpServerConfig,
): { localValue: string; incomingValue: string } {
  const lRules = Array.isArray(lsrv.rules) ? normalizeMcpRules(lsrv.rules) : [];
  const iRules = Array.isArray(isrv.rules) ? normalizeMcpRules(isrv.rules) : [];
  const fields: Array<[string, unknown, unknown]> = [
    ['имя', lsrv.name, isrv.name],
    ['состояние', lsrv.enabled ? 'вкл' : 'выкл', isrv.enabled ? 'вкл' : 'выкл'],
    ['транспорт', lsrv.transport, isrv.transport],
    ['цель', lsrv.target, isrv.target],
    ['авто-правила', Boolean(lsrv.autoLearn), Boolean(isrv.autoLearn)],
  ];
  const lRuleSummary = lRules.map((r) => `[${r.kind}] ${r.title || r.content}`).join('; ');
  const iRuleSummary = iRules.map((r) => `[${r.kind}] ${r.title || r.content}`).join('; ');
  if (stableJson(normalizeMcpServerForCompare(lsrv).rules) !== stableJson(normalizeMcpServerForCompare(isrv).rules)) {
    fields.push([
      'правила',
      lRules.length > 0 ? `${lRules.length} шт. (${lRuleSummary.slice(0, 70)})` : 'нет',
      iRules.length > 0 ? `${iRules.length} шт. (${iRuleSummary.slice(0, 70)})` : 'нет',
    ]);
  }
  const changed = fields.filter(([, a, b]) => stableJson(a) !== stableJson(b));
  if (changed.length === 0) {
    return {
      localValue: `${lsrv.enabled ? 'вкл' : 'выкл'} · ${lsrv.target}`,
      incomingValue: `${isrv.enabled ? 'вкл' : 'выкл'} · ${isrv.target}`,
    };
  }
  return {
    localValue: changed.map(([lbl, a]) => `${lbl}: ${formatDiffValue(a)}`).join(' · '),
    incomingValue: changed.map(([lbl, , b]) => `${lbl}: ${formatDiffValue(b)}`).join(' · '),
  };
}

export function describeCommandDiff(
  lc: SlashCommandConfig,
  ic: SlashCommandConfig,
): { localValue: string; incomingValue: string } {
  const accessLabel = (c: SlashCommandConfig) => {
    const a = resolveSlashCommandAgentAccess(c);
    return a === 'always' ? 'инструмент всегда' : a === 'ask' ? 'с разрешения' : 'вручную';
  };
  const fields: Array<[string, unknown, unknown]> = [
    ['описание', lc.description || '—', ic.description || '—'],
    ['скрипт', lc.script || '—', ic.script || '—'],
    ['режим', lc.executionMode || 'background', ic.executionMode || 'background'],
    ['агент', accessLabel(lc), accessLabel(ic)],
  ];
  const changed = fields.filter(([, a, b]) => stableJson(a) !== stableJson(b));
  if (changed.length === 0) {
    return {
      localValue: `${lc.description || '—'}${lc.script ? ` · ${lc.script}` : ''}`,
      incomingValue: `${ic.description || '—'}${ic.script ? ` · ${ic.script}` : ''}`,
    };
  }
  return {
    localValue: changed.map(([lbl, a]) => `${lbl}: ${formatDiffValue(a)}`).join(' · '),
    incomingValue: changed.map(([lbl, , b]) => `${lbl}: ${formatDiffValue(b)}`).join(' · '),
  };
}

export function describeChannelDiff(
  lc: NotificationChannelConfig,
  ic: NotificationChannelConfig,
): { localValue: string; incomingValue: string } {
  const ln = normalizeNotificationChannelForCompare(lc);
  const in_ = normalizeNotificationChannelForCompare(ic);
  const labels: Array<[string, string]> = [
    ['name', 'имя'],
    ['enabled', 'состояние'],
    ['type', 'тип'],
    ['projectScope', 'проекты'],
    ['telegramChatId', 'chat_id'],
    ['webhookUrl', 'webhook URL'],
    ['webhookMethod', 'метод'],
    ['attachMarkdownDigest', 'сводка .md'],
    ['includeReleaseNotes', 'описание релиза'],
    ['includeDeviceSignature', 'подпись устройства'],
  ];
  const changed = labels.filter(([k]) => stableJson(ln[k]) !== stableJson(in_[k]));
  const lEv = ln.events as Record<TriggerEventKind, boolean>;
  const iEv = in_.events as Record<TriggerEventKind, boolean>;
  const changedEvents = TRIGGER_EVENT_KEYS.filter((ev) => lEv[ev] !== iEv[ev]);

  const fmt = (n: Record<string, unknown>, ev: Record<TriggerEventKind, boolean>) => {
    const parts = changed.map(([k, lbl]) => `${lbl}: ${formatDiffValue(n[k])}`);
    for (const ek of changedEvents) {
      parts.push(`${TRIGGER_EVENT_LABELS[ek]}: ${ev[ek] ? 'вкл' : 'выкл'}`);
    }
    return parts.join(' · ') || `${String(n.type)}, ${n.enabled ? 'вкл' : 'выкл'}`;
  };
  return { localValue: fmt(ln, lEv), incomingValue: fmt(in_, iEv) };
}

function formatRuleDiffSummaryLocal(rule: SelfLearningRule): string {
  const flags = [
    rule.enabled ? 'вкл' : 'выкл',
    rule.pinned ? 'закреплено' : null,
    rule.source === 'manual' ? 'вручную' : 'авто',
  ]
    .filter(Boolean)
    .join(', ');
  return `[${flags}] ${normalizeRuleTextForSync(rule.ruleText)}`;
}

export interface SmartMergeDeps {
  filterPortableModelOverrides: <T>(
    overrides: Record<string, T> | undefined,
    ...providerLists: Array<readonly ProviderConfig[] | undefined | null>
  ) => Record<string, T>;
  stripSecretsFromMcp: (servers: McpServerConfig[]) => McpServerConfig[];
  stripPortableWatchConfig: (
    cfg?: (Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean }) | null,
  ) => (Omit<ProjectWatchConfig, 'enabled'> & { enabled?: boolean }) | undefined;
  mergeWatchDevicesLists: (
    a?: readonly RemoteWatchDeviceInfo[] | null,
    b?: readonly RemoteWatchDeviceInfo[] | null,
  ) => RemoteWatchDeviceInfo[];
  isIgnoredSeedProject: (p: PortableProjectSyncEntry) => boolean;
  deduplicateRules: (rules: SelfLearningRule[]) => SelfLearningRule[];
  summarizeSection: (
    payload: Partial<PortableSettingsPayload> | null | undefined,
    id: SyncConflictSectionId,
  ) => string;
  mergePlatformPathsUnion: (
    incomingPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> | undefined,
    localPaths: Partial<Record<PlatformKind, PlatformPathsConfig>> | undefined,
    targetPlatform: PlatformKind,
  ) => Partial<Record<PlatformKind, PlatformPathsConfig>>;
  mergeHistories: (
    a: PortableSettingsPayload['changeHistory'],
    b: PortableSettingsPayload['changeHistory'],
  ) => NonNullable<PortableSettingsPayload['changeHistory']>;
  defaultLocalContextLength: number;
  defaultLocalReasoningEfforts: readonly ProviderConfig['reasoningEfforts'][number][];
}

export interface SmartMergeSectionsResult {
  mergedPayload: PortableSettingsPayload;
  conflictItems: SyncConflictItem[];
  autoMerged: SyncAutoMergedEntry[];
}

function mergeTwoProjectsPreservingMeta(
  preferred: PortableProjectSyncEntry,
  secondary: PortableProjectSyncEntry,
  deps: SmartMergeDeps,
  preferredId?: string,
): PortableProjectSyncEntry {
  const combinedPaths: Partial<Record<PlatformKind, ProjectPlatformPathsConfig>> = {
    ...(secondary.platformPaths ?? {}),
    ...(preferred.platformPaths ?? {}),
  };
  const mergedDevices = deps.mergeWatchDevicesLists(secondary.watchDevices, preferred.watchDevices);
  return {
    ...preferred,
    id: preferredId ?? preferred.id,
    watchConfig: deps.stripPortableWatchConfig(preferred.watchConfig),
    platformPaths: Object.keys(combinedPaths).length > 0 ? combinedPaths : undefined,
    ...(mergedDevices.length > 0 ? { watchDevices: mergedDevices } : {}),
  };
}

function mergeProviderPreservingLocalFields(
  preferred: ProviderConfig,
  localMatch: ProviderConfig | undefined,
  deps: SmartMergeDeps,
): ProviderConfig {
  const isLocalProv = !(localMatch?.isOnline ?? preferred.isOnline);
  return {
    ...preferred,
    id: localMatch?.id || preferred.id,
    apiKeyMasked: localMatch?.apiKeyMasked,
    models: localMatch
      ? localMatch.models
      : preferred.isOnline
        ? preferred.models
        : [],
    favoriteModels: localMatch?.favoriteModels ?? [],
    status: localMatch?.status ?? preferred.status,
    ...(isLocalProv
      ? {
          contextLength: localMatch?.contextLength ?? deps.defaultLocalContextLength,
          reasoningEfforts:
            localMatch?.reasoningEfforts ?? [...deps.defaultLocalReasoningEfforts],
        }
      : {}),
  };
}

/**
 * Full field-level and entity-level 3-way smart merge across all 11 sync sections.
 * Auto-merges every non-conflicting change (including disjoint fields within the same
 * section or the same project!) and surfaces ONLY genuine unresolved conflicts with
 * granular per-item / per-field diff keys.
 */
export function smartThreeWayMergeSections(
  input: {
    basePayload: PortableSettingsPayload | null;
    localPayload: PortableSettingsPayload;
    incomingPayload: PortableSettingsPayload;
    localUpdatedAt?: string | null;
    incomingUpdatedAt: string;
    targetPlatform: PlatformKind;
  },
  deps: SmartMergeDeps,
): SmartMergeSectionsResult {
  const hasBase = Boolean(input.basePayload && input.basePayload.settings);
  const bs = (input.basePayload?.settings ?? {}) as Partial<SettingsState>;
  const ls = (input.localPayload.settings ?? {}) as Partial<SettingsState>;
  const is = (input.incomingPayload.settings ?? {}) as Partial<SettingsState>;

  const localMs = input.localUpdatedAt ? Date.parse(input.localUpdatedAt) : 0;
  const incomingMs = Date.parse(input.incomingUpdatedAt) || 0;
  const defaultNewerChoice: SyncConflictChoiceSide = incomingMs >= localMs ? 'incoming' : 'local';

  const allKnownProviders: ProviderConfig[] = [
    ...(input.basePayload?.providers ?? []),
    ...(input.localPayload.providers ?? []),
    ...(input.incomingPayload.providers ?? []),
  ];

  const mergedSettings: Partial<SettingsState> = { ...is };
  const conflictItems: SyncConflictItem[] = [];
  const autoMerged: SyncAutoMergedEntry[] = [];

  const recordAutoMerged = (
    sectionId: SyncConflictSectionId,
    key: string,
    label: string,
    source: 'local' | 'incoming' | 'merged',
    detail: string,
  ) => {
    autoMerged.push({
      sectionId,
      sectionTitle: CONFLICT_SECTION_TITLES_MAP[sectionId],
      key,
      label,
      source,
      detail,
    });
  };

  const pushSectionIfConflicted = (
    id: SyncConflictSectionId,
    diffs: SyncConflictDiffEntry[],
  ) => {
    if (diffs.length === 0) return;
    conflictItems.push({
      id,
      title: CONFLICT_SECTION_TITLES_MAP[id],
      localSummary: deps.summarizeSection(input.localPayload, id),
      incomingSummary: deps.summarizeSection(input.incomingPayload, id),
      diffs,
      defaultChoice: defaultNewerChoice,
    });
  };

  // =========================================================================
  // 1. APPEARANCE (field-level 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    for (const [field, label] of APPEARANCE_FIELDS) {
      const outcome = pickFieldThreeWay({
        hasBase,
        baseVal: bs[field],
        localVal: ls[field],
        incomingVal: is[field],
        defaultSide: defaultNewerChoice,
      });
      (mergedSettings as Record<string, unknown>)[String(field)] = outcome.value;
      if (outcome.state === 'auto_local') {
        recordAutoMerged('appearance', String(field), label, 'local', formatDiffValue(ls[field]));
      } else if (outcome.state === 'auto_incoming') {
        recordAutoMerged('appearance', String(field), label, 'incoming', formatDiffValue(is[field]));
      } else if (outcome.state === 'conflict') {
        diffs.push({
          key: String(field),
          label,
          kind: 'changed',
          localValue: formatDiffValue(ls[field]),
          incomingValue: formatDiffValue(is[field]),
          defaultChoice: defaultNewerChoice,
        });
      }
    }
    pushSectionIfConflicted('appearance', diffs);
  }

  // =========================================================================
  // 2. AGENT (field-level + Watch AI sub-field 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const agentScalarSpecs: Array<{
      key: keyof SettingsState;
      label: string;
      get: (s: Partial<SettingsState>) => unknown;
      set?: (target: Partial<SettingsState>, val: unknown) => void;
      isLongText?: boolean;
    }> = [
      { key: 'maxAgentSteps', label: 'Макс. шагов агента', get: (s) => s.maxAgentSteps },
      { key: 'unlimitedAgentSteps', label: 'Без лимита шагов', get: (s) => Boolean(s.unlimitedAgentSteps) },
      { key: 'autonomousPlanExecution', label: 'Автономное выполнение плана', get: (s) => Boolean(s.autonomousPlanExecution) },
      { key: 'autonomousPlanDelaySec', label: 'Пауза между этапами плана (сек)', get: (s) => s.autonomousPlanDelaySec ?? 60 },
      { key: 'allowLocalShellTool', label: 'Локальный shell', get: (s) => Boolean(s.allowLocalShellTool) },
      {
        key: 'localShellToolMode',
        label: 'Режим команд shell агента',
        get: (s) => s.localShellToolMode ?? (s.allowLocalShellTool ? 'ask' : 'off'),
      },
      { key: 'allowRecursiveDirDelete', label: 'Рекурсивное удаление папок', get: (s) => Boolean(s.allowRecursiveDirDelete) },
      { key: 'officeDocumentToolsEnabled', label: 'Инструменты PDF/Office', get: (s) => s.officeDocumentToolsEnabled !== false },
      { key: 'autoSelfLearn', label: 'Авто-самообучение', get: (s) => Boolean(s.autoSelfLearn) },
      { key: 'autoCompactThresholdPct', label: 'Порог сжатия (%)', get: (s) => s.autoCompactThresholdPct },
      { key: 'webSearchEnabled', label: 'Веб-поиск', get: (s) => Boolean(s.webSearchEnabled) },
      { key: 'syncPlansToKnowledgeFolder', label: 'Синк планов в Знания', get: (s) => Boolean(s.syncPlansToKnowledgeFolder) },
      { key: 'saveChatMediaToHistoryFolder', label: 'Кэш медиа в папку чатов', get: (s) => Boolean(s.saveChatMediaToHistoryFolder) },
      { key: 'saveProjectMediaToHistoryFolder', label: 'Кэш медиа в папку проектов', get: (s) => Boolean(s.saveProjectMediaToHistoryFolder) },
      { key: 'showReleaseNotesInFeed', label: 'Описание релиза в ленте проекта', get: (s) => s.showReleaseNotesInFeed !== false },
      { key: 'sendShortcut', label: 'Отправка сообщений', get: (s) => s.sendShortcut ?? 'enter' },
      { key: 'generationParams', label: 'Параметры генерации', get: (s) => s.generationParams },
      { key: 'watchDigestTemplate', label: 'Шаблон сводки Watch', get: (s) => s.watchDigestTemplate ?? '', isLongText: true },
    ];

    for (const spec of agentScalarSpecs) {
      const bVal = spec.get(bs);
      const lVal = spec.get(ls);
      const iVal = spec.get(is);
      const outcome = pickFieldThreeWay({
        hasBase,
        baseVal: bVal,
        localVal: lVal,
        incomingVal: iVal,
        defaultSide: defaultNewerChoice,
      });
      const chosenRaw =
        outcome.state === 'auto_local'
          ? ls[spec.key]
          : outcome.state === 'auto_incoming'
            ? is[spec.key]
            : outcome.value;
      (mergedSettings as Record<string, unknown>)[String(spec.key)] = chosenRaw;

      if (outcome.state === 'auto_local') {
        recordAutoMerged('agent', String(spec.key), spec.label, 'local', formatDiffValue(lVal));
      } else if (outcome.state === 'auto_incoming') {
        recordAutoMerged('agent', String(spec.key), spec.label, 'incoming', formatDiffValue(iVal));
      } else if (outcome.state === 'conflict') {
        if (spec.isLongText) {
          const ex = formatStringExcerptDiff(String(lVal ?? ''), String(iVal ?? ''));
          diffs.push({
            key: String(spec.key),
            label: spec.label,
            kind: 'changed',
            localValue: ex.localValue,
            incomingValue: ex.incomingValue,
            defaultChoice: defaultNewerChoice,
          });
        } else {
          diffs.push({
            key: String(spec.key),
            label: spec.label,
            kind: 'changed',
            localValue: formatDiffValue(lVal),
            incomingValue: formatDiffValue(iVal),
            defaultChoice: defaultNewerChoice,
          });
        }
      }
    }

    // Watch AI analysis per-field 3-way merge
    const bw = normalizeWatchAiAnalysisConfig(bs.watchAiAnalysis);
    const lw = normalizeWatchAiAnalysisConfig(ls.watchAiAnalysis);
    const iw = normalizeWatchAiAnalysisConfig(is.watchAiAnalysis);
    const mergedWatchAi: WatchAiAnalysisConfig = {
      ...iw,
      events: { ...iw.events },
    };

    const mergeWatchField = <K extends keyof WatchAiAnalysisConfig>(
      subKey: string,
      label: string,
      field: K,
      formatVal?: (v: WatchAiAnalysisConfig[K]) => string,
    ) => {
      const out = pickFieldThreeWay({
        hasBase,
        baseVal: bw[field],
        localVal: lw[field],
        incomingVal: iw[field],
        defaultSide: defaultNewerChoice,
      });
      mergedWatchAi[field] = out.value;
      const fmt = formatVal ?? ((v: unknown) => formatDiffValue(v));
      if (out.state === 'auto_local') {
        recordAutoMerged('agent', subKey, label, 'local', fmt(lw[field]));
      } else if (out.state === 'auto_incoming') {
        recordAutoMerged('agent', subKey, label, 'incoming', fmt(iw[field]));
      } else if (out.state === 'conflict') {
        diffs.push({
          key: subKey,
          label,
          kind: 'changed',
          localValue: fmt(lw[field]),
          incomingValue: fmt(iw[field]),
          defaultChoice: defaultNewerChoice,
        });
      }
    };

    mergeWatchField('watchAiAnalysis.enabled', 'ИИ-анализ Watch: включён', 'enabled');
    mergeWatchField('watchAiAnalysis.modelMode', 'ИИ-анализ Watch: режим модели', 'modelMode', (v) =>
      v === 'manual' ? 'Вручную' : 'По умолчанию (локальная)',
    );

    // Watch AI model pair (providerId + model)
    {
      const fmtModel = (p?: string, m?: string) =>
        [m, p].filter(Boolean).join(' · ') || 'по умолчанию устройства';
      const out = pickFieldThreeWay({
        hasBase,
        baseVal: { providerId: bw.providerId ?? '', model: bw.model ?? '' },
        localVal: { providerId: lw.providerId ?? '', model: lw.model ?? '' },
        incomingVal: { providerId: iw.providerId ?? '', model: iw.model ?? '' },
        defaultSide: defaultNewerChoice,
      });
      mergedWatchAi.providerId = out.value.providerId;
      mergedWatchAi.model = out.value.model;
      if (out.state === 'auto_local') {
        recordAutoMerged('agent', 'watchAiAnalysis.model', 'ИИ-анализ Watch: модель', 'local', fmtModel(lw.providerId, lw.model));
      } else if (out.state === 'auto_incoming') {
        recordAutoMerged('agent', 'watchAiAnalysis.model', 'ИИ-анализ Watch: модель', 'incoming', fmtModel(iw.providerId, iw.model));
      } else if (out.state === 'conflict') {
        diffs.push({
          key: 'watchAiAnalysis.model',
          label: 'ИИ-анализ Watch: модель',
          kind: 'changed',
          localValue: fmtModel(lw.providerId, lw.model),
          incomingValue: fmtModel(iw.providerId, iw.model),
          defaultChoice: defaultNewerChoice,
        });
      }
    }

    mergeWatchField(
      'watchAiAnalysis.reuseRecentLocalModel',
      'ИИ-анализ Watch: не выгружать недавнюю локальную модель',
      'reuseRecentLocalModel',
    );
    mergeWatchField(
      'watchAiAnalysis.recentLocalModelWindowSec',
      'ИИ-анализ Watch: окно локальной модели (с)',
      'recentLocalModelWindowSec',
    );
    mergeWatchField(
      'watchAiAnalysis.onProviderBusy',
      'ИИ-анализ Watch: если провайдер занят',
      'onProviderBusy',
      (v) => (v === 'skip' ? 'Пропустить' : 'Дождаться слота'),
    );
    mergeWatchField(
      'watchAiAnalysis.busyWaitTimeoutSec',
      'ИИ-анализ Watch: ожидание слота (с)',
      'busyWaitTimeoutSec',
    );

    for (const evKey of TRIGGER_EVENT_KEYS) {
      const out = pickFieldThreeWay({
        hasBase,
        baseVal: Boolean(bw.events[evKey]),
        localVal: Boolean(lw.events[evKey]),
        incomingVal: Boolean(iw.events[evKey]),
        defaultSide: defaultNewerChoice,
      });
      mergedWatchAi.events[evKey] = out.value;
      const label = `ИИ-анализ Watch: ${TRIGGER_EVENT_LABELS[evKey]}`;
      if (out.state === 'auto_local') {
        recordAutoMerged('agent', `watchAiAnalysis.events.${evKey}`, label, 'local', formatDiffValue(Boolean(lw.events[evKey])));
      } else if (out.state === 'auto_incoming') {
        recordAutoMerged('agent', `watchAiAnalysis.events.${evKey}`, label, 'incoming', formatDiffValue(Boolean(iw.events[evKey])));
      } else if (out.state === 'conflict') {
        diffs.push({
          key: `watchAiAnalysis.events.${evKey}`,
          label,
          kind: 'changed',
          localValue: formatDiffValue(Boolean(lw.events[evKey])),
          incomingValue: formatDiffValue(Boolean(iw.events[evKey])),
          defaultChoice: defaultNewerChoice,
        });
      }
    }

    {
      const out = pickFieldThreeWay({
        hasBase,
        baseVal: (bw.customInstructions ?? '').trim(),
        localVal: (lw.customInstructions ?? '').trim(),
        incomingVal: (iw.customInstructions ?? '').trim(),
        defaultSide: defaultNewerChoice,
      });
      mergedWatchAi.customInstructions = out.value;
      if (out.state === 'auto_local') {
        recordAutoMerged('agent', 'watchAiAnalysis.customInstructions', 'ИИ-анализ Watch: доп. инструкции', 'local', formatDiffValue(lw.customInstructions));
      } else if (out.state === 'auto_incoming') {
        recordAutoMerged('agent', 'watchAiAnalysis.customInstructions', 'ИИ-анализ Watch: доп. инструкции', 'incoming', formatDiffValue(iw.customInstructions));
      } else if (out.state === 'conflict') {
        const ex = formatStringExcerptDiff(lw.customInstructions, iw.customInstructions);
        diffs.push({
          key: 'watchAiAnalysis.customInstructions',
          label: 'ИИ-анализ Watch: доп. инструкции',
          kind: 'changed',
          localValue: ex.localValue,
          incomingValue: ex.incomingValue,
          defaultChoice: defaultNewerChoice,
        });
      }
    }

    if (ls.watchAiAnalysis || is.watchAiAnalysis) {
      mergedSettings.watchAiAnalysis = mergedWatchAi;
    }

    pushSectionIfConflicted('agent', diffs);
  }

  // =========================================================================
  // 3. GIT (field-level + per-connection 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const gitFields: Array<[keyof SettingsState, string, unknown]> = [
      ['gitAuthorName', 'Имя автора Git', ''],
      ['gitAuthorEmail', 'Email автора Git', ''],
      ['gitService', 'Git-хостинг', 'github'],
      ['gitServiceUrl', 'URL Git-сервиса', ''],
    ];
    for (const [field, label, fallback] of gitFields) {
      const outcome = pickFieldThreeWay({
        hasBase,
        baseVal: bs[field] ?? fallback,
        localVal: ls[field] ?? fallback,
        incomingVal: is[field] ?? fallback,
        defaultSide: defaultNewerChoice,
      });
      (mergedSettings as Record<string, unknown>)[String(field)] = outcome.value;
      if (outcome.state === 'auto_local') {
        recordAutoMerged('git', String(field), label, 'local', formatDiffValue(ls[field] ?? fallback));
      } else if (outcome.state === 'auto_incoming') {
        recordAutoMerged('git', String(field), label, 'incoming', formatDiffValue(is[field] ?? fallback));
      } else if (outcome.state === 'conflict') {
        diffs.push({
          key: String(field),
          label,
          kind: 'changed',
          localValue: formatDiffValue(ls[field] ?? fallback),
          incomingValue: formatDiffValue(is[field] ?? fallback),
          defaultChoice: defaultNewerChoice,
        });
      }
    }

    const baseConns = hasBase ? stripGitConnectionTokens(bs.gitConnections) : null;
    const localConns = stripGitConnectionTokens(ls.gitConnections);
    const incConns = stripGitConnectionTokens(is.gitConnections);
    const alignedConns = alignThreeWayEntities<GitServiceConnection>({
      baseItems: baseConns,
      localItems: localConns,
      incomingItems: incConns,
      matchKeys: [(c) => c.id || '', (c) => normalizeGitConnectionMatchKey(c)],
      canonicalKey: (c) => normalizeGitConnectionMatchKey(c) || c.id,
    });

    const mergedConns: GitServiceConnection[] = [];
    for (const { key, base, local, incoming } of alignedConns) {
      const fmtConn = (c: GitServiceConnection) =>
        `${formatGitConnectionDisplayName(c)}${c.isDefault ? ' ★' : ''}`;
      if (local && incoming) {
        const out = pickFieldThreeWay({
          hasBase: Boolean(hasBase && base),
          baseVal: base ?? local,
          localVal: local,
          incomingVal: incoming,
          normalize: normalizeGitConnectionForCompare,
          defaultSide: defaultNewerChoice,
        });
        mergedConns.push({ ...out.value, id: local.id || out.value.id });
        if (out.state === 'auto_local') {
          recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(local)}»`, 'local', fmtConn(local));
        } else if (out.state === 'auto_incoming') {
          recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(incoming)}»`, 'incoming', fmtConn(incoming));
        } else if (out.state === 'conflict') {
          diffs.push({
            key: `gitConn:${key}`,
            label: `Подключение Git «${formatGitConnectionDisplayName(incoming)}»`,
            kind: 'changed',
            localValue: fmtConn(local),
            incomingValue: fmtConn(incoming),
            defaultChoice: defaultNewerChoice,
          });
        }
      } else if (local && !incoming) {
        if (hasBase && base) {
          if (stableJson(normalizeGitConnectionForCompare(local)) === stableJson(normalizeGitConnectionForCompare(base))) {
            recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(local)}»`, 'incoming', 'удалено в файле');
          } else {
            mergedConns.push(local);
            diffs.push({
              key: `gitConn:${key}`,
              label: `Подключение Git «${formatGitConnectionDisplayName(local)}»`,
              kind: 'removed_incoming',
              localValue: `${fmtConn(local)} (изменено здесь)`,
              incomingValue: 'удалено в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedConns.push(local);
          recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(local)}»`, 'local', 'добавлено локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (stableJson(normalizeGitConnectionForCompare(incoming)) === stableJson(normalizeGitConnectionForCompare(base))) {
            recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(incoming)}»`, 'local', 'удалено локально');
          } else {
            mergedConns.push(incoming);
            diffs.push({
              key: `gitConn:${key}`,
              label: `Подключение Git «${formatGitConnectionDisplayName(incoming)}»`,
              kind: 'removed_local',
              localValue: 'удалено на устройстве',
              incomingValue: `${fmtConn(incoming)} (изменено в файле)`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedConns.push(incoming);
          recordAutoMerged('git', `gitConn:${key}`, `Подключение Git «${formatGitConnectionDisplayName(incoming)}»`, 'incoming', 'добавлено из файла');
        }
      }
    }
    if (mergedConns.length > 0 || ls.gitConnections || is.gitConnections) {
      mergedSettings.gitConnections = mergedConns;
    }

    pushSectionIfConflicted('git', diffs);
  }

  // =========================================================================
  // 4. PROMPTS (per-template 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const bpt = (bs.promptTemplates ?? {}) as Record<string, string | undefined>;
    const lpt = (ls.promptTemplates ?? {}) as Record<string, string | undefined>;
    const ipt = (is.promptTemplates ?? {}) as Record<string, string | undefined>;
    const mergedPt: Record<string, string | undefined> = { ...ipt };

    const allKeys = new Set<string>([
      ...PROMPT_TEMPLATE_FIELDS.map(([k]) => k),
      ...Object.keys(lpt),
      ...Object.keys(ipt),
    ]);
    const labelByKey = new Map(PROMPT_TEMPLATE_FIELDS);

    for (const key of allKeys) {
      const label = labelByKey.get(key) ?? `Шаблон ${key}`;
      const outcome = pickFieldThreeWay({
        hasBase,
        baseVal: bpt[key] ?? '',
        localVal: lpt[key] ?? '',
        incomingVal: ipt[key] ?? '',
        defaultSide: defaultNewerChoice,
      });
      if (outcome.value) {
        mergedPt[key] = outcome.value;
      } else {
        delete mergedPt[key];
      }
      if (outcome.state === 'auto_local') {
        recordAutoMerged('prompts', key, label, 'local', `${(lpt[key] ?? '').length} симв.`);
      } else if (outcome.state === 'auto_incoming') {
        recordAutoMerged('prompts', key, label, 'incoming', `${(ipt[key] ?? '').length} симв.`);
      } else if (outcome.state === 'conflict') {
        const ex = formatStringExcerptDiff(lpt[key], ipt[key]);
        diffs.push({
          key,
          label,
          kind: 'changed',
          localValue: ex.localValue,
          incomingValue: ex.incomingValue,
          defaultChoice: defaultNewerChoice,
        });
      }
    }
    if (ls.promptTemplates || is.promptTemplates) {
      mergedSettings.promptTemplates = mergedPt as unknown as SettingsState['promptTemplates'];
    }
    pushSectionIfConflicted('prompts', diffs);
  }

  // =========================================================================
  // 5. TELEGRAM & NOTIFICATION CHANNELS (field-level + per-channel 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const btg = normalizeTelegramConfigForCompare(bs.telegramConfig);
    const ltg = normalizeTelegramConfigForCompare(ls.telegramConfig);
    const itg = normalizeTelegramConfigForCompare(is.telegramConfig);

    if (ltg || itg) {
      const tgFieldLabels: Array<[string, string]> = [
        ['enabled', 'Telegram: включён'],
        ['botUsername', 'Telegram: бот'],
        ['targetChatId', 'Telegram: chat_id'],
        ['attachMarkdownDigest', 'Telegram: прикреплять сводку .md'],
        ['includeReleaseNotes', 'Telegram: описание релиза'],
        ['interactivePollingEnabled', 'Telegram: интерактивный опрос'],
        ['pollIntervalSec', 'Telegram: интервал опроса (с)'],
        ['updateTransport', 'Telegram: транспорт'],
        ['relayUrl', 'Telegram: URL релея'],
        ['relayShowAllDevices', 'Telegram: показывать все устройства'],
        ['notificationTemplate', 'Telegram: шаблон уведомления'],
        ['profile', 'Telegram: профиль бота'],
      ];
      const baseTgObj: Record<string, unknown> = btg ?? {};
      const localTgObj: Record<string, unknown> = ltg ?? {};
      const incTgObj: Record<string, unknown> = itg ?? {};
      const mergedTg: Record<string, unknown> = {
        ...(is.telegramConfig ?? ls.telegramConfig ?? {}),
        botToken: undefined,
        relayAuthToken: undefined,
      };
      for (const [k, label] of tgFieldLabels) {
        const out = pickFieldThreeWay({
          hasBase: Boolean(hasBase && btg),
          baseVal: baseTgObj[k],
          localVal: localTgObj[k],
          incomingVal: incTgObj[k],
          defaultSide: defaultNewerChoice,
        });
        mergedTg[k] = out.value;
        if (out.state === 'auto_local') {
          recordAutoMerged('telegram', `tg.${k}`, label, 'local', formatDiffValue(localTgObj[k]));
        } else if (out.state === 'auto_incoming') {
          recordAutoMerged('telegram', `tg.${k}`, label, 'incoming', formatDiffValue(incTgObj[k]));
        } else if (out.state === 'conflict') {
          diffs.push({
            key: `tg.${k}`,
            label,
            kind: 'changed',
            localValue: formatDiffValue(localTgObj[k]),
            incomingValue: formatDiffValue(incTgObj[k]),
            defaultChoice: defaultNewerChoice,
          });
        }
      }
      const bEv = normalizeTriggerEventsForCompare(bs.telegramConfig?.events);
      const lEv = normalizeTriggerEventsForCompare(ls.telegramConfig?.events);
      const iEv = normalizeTriggerEventsForCompare(is.telegramConfig?.events);
      const mergedEv: Record<TriggerEventKind, boolean> = { ...iEv };
      for (const evKey of TRIGGER_EVENT_KEYS) {
        const out = pickFieldThreeWay({
          hasBase: Boolean(hasBase && btg),
          baseVal: bEv[evKey],
          localVal: lEv[evKey],
          incomingVal: iEv[evKey],
          defaultSide: defaultNewerChoice,
        });
        mergedEv[evKey] = out.value;
        const label = `Telegram: ${TRIGGER_EVENT_LABELS[evKey]}`;
        if (out.state === 'auto_local') {
          recordAutoMerged('telegram', `tg.events.${evKey}`, label, 'local', formatDiffValue(lEv[evKey]));
        } else if (out.state === 'auto_incoming') {
          recordAutoMerged('telegram', `tg.events.${evKey}`, label, 'incoming', formatDiffValue(iEv[evKey]));
        } else if (out.state === 'conflict') {
          diffs.push({
            key: `tg.events.${evKey}`,
            label,
            kind: 'changed',
            localValue: formatDiffValue(lEv[evKey]),
            incomingValue: formatDiffValue(iEv[evKey]),
            defaultChoice: defaultNewerChoice,
          });
        }
      }
      mergedTg.events = mergedEv;
      mergedSettings.telegramConfig = mergedTg as unknown as TelegramTriggerConfig;
    }

    // Notification channels (per-channel 3-way merge)
    const cleanCh = (list?: NotificationChannelConfig[]) =>
      Array.isArray(list)
        ? list.map((c) => ({ ...c, webhookAuthHeaderValue: undefined }))
        : [];
    const alignedChannels = alignThreeWayEntities<NotificationChannelConfig>({
      baseItems: hasBase ? cleanCh(bs.notificationChannels) : null,
      localItems: cleanCh(ls.notificationChannels),
      incomingItems: cleanCh(is.notificationChannels),
      matchKeys: [(c) => c.id || '', (c) => getCanonicalChannelKey(c)],
      canonicalKey: (c) => getCanonicalChannelKey(c),
    });
    const mergedChannels: NotificationChannelConfig[] = [];
    for (const { key, base, local, incoming } of alignedChannels) {
      if (local && incoming) {
        const out = pickFieldThreeWay({
          hasBase: Boolean(hasBase && base),
          baseVal: base ?? local,
          localVal: local,
          incomingVal: incoming,
          normalize: normalizeNotificationChannelForCompare,
          defaultSide: defaultNewerChoice,
        });
        mergedChannels.push({ ...out.value, id: local.id || out.value.id });
        if (out.state === 'auto_local') {
          recordAutoMerged('telegram', `ch:${key}`, `Канал «${local.name || local.id}»`, 'local', `${local.type} (${local.enabled ? 'вкл' : 'выкл'})`);
        } else if (out.state === 'auto_incoming') {
          recordAutoMerged('telegram', `ch:${key}`, `Канал «${incoming.name || incoming.id}»`, 'incoming', `${incoming.type} (${incoming.enabled ? 'вкл' : 'выкл'})`);
        } else if (out.state === 'conflict') {
          const desc = describeChannelDiff(local, incoming);
          diffs.push({
            key: `ch:${key}`,
            label: `Канал «${incoming.name || local.name || key}»`,
            kind: 'changed',
            localValue: desc.localValue,
            incomingValue: desc.incomingValue,
            defaultChoice: defaultNewerChoice,
          });
        }
      } else if (local && !incoming) {
        if (hasBase && base) {
          if (stableJson(normalizeNotificationChannelForCompare(local)) === stableJson(normalizeNotificationChannelForCompare(base))) {
            recordAutoMerged('telegram', `ch:${key}`, `Канал «${local.name || local.id}»`, 'incoming', 'удалён в файле');
          } else {
            mergedChannels.push(local);
            diffs.push({
              key: `ch:${key}`,
              label: `Канал «${local.name || local.id}»`,
              kind: 'removed_incoming',
              localValue: `${local.type} (${local.enabled ? 'вкл' : 'выкл'})`,
              incomingValue: 'удалён в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedChannels.push(local);
          recordAutoMerged('telegram', `ch:${key}`, `Канал «${local.name || local.id}»`, 'local', 'добавлен локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (stableJson(normalizeNotificationChannelForCompare(incoming)) === stableJson(normalizeNotificationChannelForCompare(base))) {
            recordAutoMerged('telegram', `ch:${key}`, `Канал «${incoming.name || incoming.id}»`, 'local', 'удалён локально');
          } else {
            mergedChannels.push(incoming);
            diffs.push({
              key: `ch:${key}`,
              label: `Канал «${incoming.name || incoming.id}»`,
              kind: 'removed_local',
              localValue: 'удалён на устройстве',
              incomingValue: `${incoming.type} (${incoming.enabled ? 'вкл' : 'выкл'})`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedChannels.push(incoming);
          recordAutoMerged('telegram', `ch:${key}`, `Канал «${incoming.name || incoming.id}»`, 'incoming', 'добавлен из файла');
        }
      }
    }
    if (mergedChannels.length > 0 || ls.notificationChannels || is.notificationChannels) {
      mergedSettings.notificationChannels = mergedChannels;
    }

    pushSectionIfConflicted('telegram', diffs);
  }

  // =========================================================================
  // 6. OVERRIDES (per-model-key 3-way merge)
  // =========================================================================
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const mergeOverrideMap = <T>(
      prefix: 'ctx' | 'reas' | 'mod',
      suffixLabel: string,
      baseMap: Record<string, T> | undefined,
      localMap: Record<string, T> | undefined,
      incMap: Record<string, T> | undefined,
    ): Record<string, T> => {
      const bClean = deps.filterPortableModelOverrides(baseMap, allKnownProviders);
      const lClean = deps.filterPortableModelOverrides(localMap, allKnownProviders);
      const iClean = deps.filterPortableModelOverrides(incMap, allKnownProviders);
      const outMap: Record<string, T> = {};
      const keys = new Set<string>([...Object.keys(lClean), ...Object.keys(iClean)]);
      for (const k of keys) {
        const hasL = k in lClean;
        const hasI = k in iClean;
        const hasB = hasBase && k in bClean;
        const label = `${k} (${suffixLabel})`;
        const diffKey = `${prefix}:${k}`;

        if (hasL && hasI) {
          const out = pickFieldThreeWay({
            hasBase: hasB,
            baseVal: bClean[k],
            localVal: lClean[k],
            incomingVal: iClean[k],
            defaultSide: defaultNewerChoice,
          });
          outMap[k] = out.value;
          if (out.state === 'auto_local') {
            recordAutoMerged('overrides', diffKey, label, 'local', formatDiffValue(lClean[k]));
          } else if (out.state === 'auto_incoming') {
            recordAutoMerged('overrides', diffKey, label, 'incoming', formatDiffValue(iClean[k]));
          } else if (out.state === 'conflict') {
            diffs.push({
              key: diffKey,
              label,
              kind: 'changed',
              localValue: formatDiffValue(lClean[k]),
              incomingValue: formatDiffValue(iClean[k]),
              defaultChoice: defaultNewerChoice,
            });
          }
        } else if (hasL && !hasI) {
          if (hasB) {
            if (stableJson(lClean[k]) === stableJson(bClean[k])) {
              recordAutoMerged('overrides', diffKey, label, 'incoming', 'сброшено в файле');
            } else {
              if (defaultNewerChoice === 'local') outMap[k] = lClean[k];
              diffs.push({
                key: diffKey,
                label,
                kind: 'removed_incoming',
                localValue: formatDiffValue(lClean[k]),
                incomingValue: 'сброшено в файле',
                defaultChoice: defaultNewerChoice,
              });
            }
          } else {
            outMap[k] = lClean[k];
            recordAutoMerged('overrides', diffKey, label, 'local', formatDiffValue(lClean[k]));
          }
        } else if (hasI && !hasL) {
          if (hasB) {
            if (stableJson(iClean[k]) === stableJson(bClean[k])) {
              recordAutoMerged('overrides', diffKey, label, 'local', 'сброшено локально');
            } else {
              if (defaultNewerChoice === 'incoming') outMap[k] = iClean[k];
              diffs.push({
                key: diffKey,
                label,
                kind: 'removed_local',
                localValue: 'сброшено на устройстве',
                incomingValue: formatDiffValue(iClean[k]),
                defaultChoice: defaultNewerChoice,
              });
            }
          } else {
            outMap[k] = iClean[k];
            recordAutoMerged('overrides', diffKey, label, 'incoming', formatDiffValue(iClean[k]));
          }
        }
      }
      return outMap;
    };

    mergedSettings.modelContextOverrides = mergeOverrideMap(
      'ctx',
      'n_ctx',
      bs.modelContextOverrides,
      ls.modelContextOverrides,
      is.modelContextOverrides,
    );
    mergedSettings.modelReasoningOverrides = mergeOverrideMap(
      'reas',
      'рассуждения',
      bs.modelReasoningOverrides,
      ls.modelReasoningOverrides,
      is.modelReasoningOverrides,
    );
    mergedSettings.modelModalityOverrides = mergeOverrideMap(
      'mod',
      'модальности',
      bs.modelModalityOverrides,
      ls.modelModalityOverrides,
      is.modelModalityOverrides,
    );

    pushSectionIfConflicted('overrides', diffs);
  }

  // =========================================================================
  // 7. PROVIDERS (canonical matching + field-level 3-way merge)
  // =========================================================================
  const mergedProviders: ProviderConfig[] = [];
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const aligned = alignThreeWayEntities<ProviderConfig>({
      baseItems: hasBase ? (input.basePayload?.providers ?? []) : null,
      localItems: input.localPayload.providers ?? [],
      incomingItems: input.incomingPayload.providers ?? [],
      matchKeys: [
        (p) => p.id || '',
        (p) => normalizeProviderBaseUrl(p.baseUrl || ''),
        (p) => (p.name ?? '').trim().toLowerCase(),
      ],
      canonicalKey: (p) => getCanonicalProviderKey(p),
    });

    for (const { key, base, local, incoming } of aligned) {
      if (local && incoming) {
        const lNorm = normalizeProviderForCompare(local);
        const iNorm = normalizeProviderForCompare(incoming);
        if (stableJson(lNorm) === stableJson(iNorm)) {
          mergedProviders.push(mergeProviderPreservingLocalFields(incoming, local, deps));
          continue;
        }
        const bNorm = hasBase && base ? normalizeProviderForCompare(base) : null;
        if (bNorm && stableJson(lNorm) === stableJson(bNorm)) {
          mergedProviders.push(mergeProviderPreservingLocalFields(incoming, local, deps));
          recordAutoMerged('providers', key, `Провайдер «${incoming.name}»`, 'incoming', 'обновлён из файла');
          continue;
        }
        if (bNorm && stableJson(iNorm) === stableJson(bNorm)) {
          mergedProviders.push(mergeProviderPreservingLocalFields(local, local, deps));
          recordAutoMerged('providers', key, `Провайдер «${local.name}»`, 'local', 'сохранены локальные настройки');
          continue;
        }

        // Field-level 3-way merge within matched provider!
        const fieldsToMerge: Array<keyof ProviderConfig> = [
          'name',
          'baseUrl',
          'isOnline',
          'allowParallel',
          'maxConcurrent',
          'timeoutSec',
          ...(local.isOnline || incoming.isOnline
            ? (['contextLength', 'reasoningEfforts'] as Array<keyof ProviderConfig>)
            : []),
        ];
        const mergedProv: ProviderConfig = mergeProviderPreservingLocalFields(
          defaultNewerChoice === 'incoming' ? incoming : local,
          local,
          deps,
        );
        let fieldConflict = false;
        let autoFieldMerged = false;
        for (const f of fieldsToMerge) {
          const out = pickFieldThreeWay({
            hasBase: Boolean(hasBase && base),
            baseVal: base?.[f],
            localVal: local[f],
            incomingVal: incoming[f],
            normalize: f === 'baseUrl' ? (v) => normalizeProviderBaseUrl(String(v ?? '')) : undefined,
            defaultSide: defaultNewerChoice,
          });
          (mergedProv as unknown as Record<string, unknown>)[String(f)] = out.value;
          if (out.state === 'auto_local' || out.state === 'auto_incoming') {
            autoFieldMerged = true;
          } else if (out.state === 'conflict') {
            fieldConflict = true;
          }
        }
        mergedProviders.push(mergedProv);
        if (fieldConflict) {
          const desc = describeProviderDiff(local, incoming);
          diffs.push({
            key,
            label: `Провайдер «${incoming.name || local.name}»`,
            kind: 'changed',
            localValue: desc.localValue,
            incomingValue: desc.incomingValue,
            defaultChoice: defaultNewerChoice,
          });
        } else if (autoFieldMerged) {
          recordAutoMerged('providers', key, `Провайдер «${mergedProv.name}»`, 'merged', 'объединены непересекающиеся поля');
        }
      } else if (local && !incoming) {
        if (hasBase && base) {
          if (stableJson(normalizeProviderForCompare(local)) === stableJson(normalizeProviderForCompare(base))) {
            recordAutoMerged('providers', key, `Провайдер «${local.name}»`, 'incoming', 'удалён в файле');
          } else {
            if (defaultNewerChoice === 'local') mergedProviders.push(local);
            diffs.push({
              key,
              label: `Провайдер «${local.name}»`,
              kind: 'removed_incoming',
              localValue: `${local.baseUrl} (${local.isOnline ? 'облако' : 'локальный'})`,
              incomingValue: 'удалён в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedProviders.push(local);
          recordAutoMerged('providers', key, `Провайдер «${local.name}»`, 'local', 'добавлен локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (stableJson(normalizeProviderForCompare(incoming)) === stableJson(normalizeProviderForCompare(base))) {
            recordAutoMerged('providers', key, `Провайдер «${incoming.name}»`, 'local', 'удалён локально');
          } else {
            if (defaultNewerChoice === 'incoming') {
              mergedProviders.push(mergeProviderPreservingLocalFields(incoming, undefined, deps));
            }
            diffs.push({
              key,
              label: `Провайдер «${incoming.name}»`,
              kind: 'removed_local',
              localValue: 'удалён на устройстве',
              incomingValue: `${incoming.baseUrl} (${incoming.isOnline ? 'облако' : 'локальный'})`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedProviders.push(mergeProviderPreservingLocalFields(incoming, undefined, deps));
          recordAutoMerged('providers', key, `Провайдер «${incoming.name}»`, 'incoming', 'добавлен из файла');
        }
      }
    }
    pushSectionIfConflicted('providers', diffs);
  }

  // =========================================================================
  // 8. MCP SERVERS (canonical matching + field & rules 3-way merge)
  // =========================================================================
  const mergedMcp: McpServerConfig[] = [];
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const aligned = alignThreeWayEntities<McpServerConfig>({
      baseItems: hasBase ? deps.stripSecretsFromMcp(input.basePayload?.mcpServers ?? []) : null,
      localItems: deps.stripSecretsFromMcp(input.localPayload.mcpServers ?? []),
      incomingItems: deps.stripSecretsFromMcp(input.incomingPayload.mcpServers ?? []),
      matchKeys: [
        (s) => s.id || '',
        (s) => getCanonicalMcpKey(s),
        (s) => (s.name ?? '').trim().toLowerCase(),
      ],
      canonicalKey: (s) => getCanonicalMcpKey(s),
    });

    for (const { key, base, local, incoming } of aligned) {
      if (local && incoming) {
        const lNorm = normalizeMcpServerForCompare(local);
        const iNorm = normalizeMcpServerForCompare(incoming);
        if (stableJson(lNorm) === stableJson(iNorm)) {
          mergedMcp.push({ ...(defaultNewerChoice === 'incoming' ? incoming : local), id: local.id || incoming.id });
          continue;
        }
        const bNorm = hasBase && base ? normalizeMcpServerForCompare(base) : null;
        if (bNorm && stableJson(lNorm) === stableJson(bNorm)) {
          mergedMcp.push({ ...incoming, id: local.id || incoming.id });
          recordAutoMerged('mcp', key, `MCP «${incoming.name || incoming.target}»`, 'incoming', 'обновлён из файла');
          continue;
        }
        if (bNorm && stableJson(iNorm) === stableJson(bNorm)) {
          mergedMcp.push(local);
          recordAutoMerged('mcp', key, `MCP «${local.name || local.target}»`, 'local', 'сохранены локальные правки');
          continue;
        }

        // Field-level + MCP rules 3-way merge
        const baseMeta: McpServerConfig = {
          ...(defaultNewerChoice === 'incoming' ? incoming : local),
          id: local.id || incoming.id,
        };
        let metaConflict = false;
        const metaFields: Array<keyof McpServerConfig> = ['name', 'transport', 'target', 'enabled', 'autoLearn'];
        for (const f of metaFields) {
          const out = pickFieldThreeWay({
            hasBase: Boolean(hasBase && base),
            baseVal: base?.[f],
            localVal: local[f],
            incomingVal: incoming[f],
            defaultSide: defaultNewerChoice,
          });
          (baseMeta as unknown as Record<string, unknown>)[String(f)] = out.value;
          if (out.state === 'conflict') metaConflict = true;
        }
        const rulesMerge = mergeMcpRulesThreeWay({
          baseRules: hasBase && base ? normalizeMcpRules(base.rules) : null,
          localRules: normalizeMcpRules(local.rules),
          incomingRules: normalizeMcpRules(incoming.rules),
          defaultNewerChoice,
        });
        const mergedSrv: McpServerConfig = {
          ...baseMeta,
          ...(rulesMerge.rules.length > 0 ? { rules: rulesMerge.rules } : { rules: undefined }),
        };
        mergedMcp.push(mergedSrv);
        if (metaConflict || rulesMerge.hasConflict) {
          const desc = describeMcpDiff(local, incoming);
          diffs.push({
            key,
            label: `MCP «${incoming.name || local.name || incoming.target}»`,
            kind: 'changed',
            localValue: desc.localValue,
            incomingValue: desc.incomingValue,
            defaultChoice: defaultNewerChoice,
          });
        } else {
          recordAutoMerged('mcp', key, `MCP «${mergedSrv.name || mergedSrv.target}»`, 'merged', 'объединены настройки и правила');
        }
      } else if (local && !incoming) {
        if (hasBase && base) {
          if (stableJson(normalizeMcpServerForCompare(local)) === stableJson(normalizeMcpServerForCompare(base))) {
            recordAutoMerged('mcp', key, `MCP «${local.name || local.target}»`, 'incoming', 'удалён в файле');
          } else {
            if (defaultNewerChoice === 'local') mergedMcp.push(local);
            diffs.push({
              key,
              label: `MCP «${local.name || local.target}»`,
              kind: 'removed_incoming',
              localValue: `${local.transport}: ${local.target}`,
              incomingValue: 'удалён в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedMcp.push(local);
          recordAutoMerged('mcp', key, `MCP «${local.name || local.target}»`, 'local', 'добавлен локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (stableJson(normalizeMcpServerForCompare(incoming)) === stableJson(normalizeMcpServerForCompare(base))) {
            recordAutoMerged('mcp', key, `MCP «${incoming.name || incoming.target}»`, 'local', 'удалён локально');
          } else {
            if (defaultNewerChoice === 'incoming') mergedMcp.push(incoming);
            diffs.push({
              key,
              label: `MCP «${incoming.name || incoming.target}»`,
              kind: 'removed_local',
              localValue: 'удалён на устройстве',
              incomingValue: `${incoming.transport}: ${incoming.target}`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedMcp.push(incoming);
          recordAutoMerged('mcp', key, `MCP «${incoming.name || incoming.target}»`, 'incoming', 'добавлен из файла');
        }
      }
    }
    pushSectionIfConflicted('mcp', diffs);
  }

  // =========================================================================
  // 9. SLASH COMMANDS (canonical matching + field-level 3-way merge)
  // =========================================================================
  const mergedCommands: SlashCommandConfig[] = [];
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const aligned = alignThreeWayEntities<SlashCommandConfig>({
      baseItems: hasBase ? (input.basePayload?.slashCommands ?? []) : null,
      localItems: input.localPayload.slashCommands ?? [],
      incomingItems: input.incomingPayload.slashCommands ?? [],
      matchKeys: [(c) => c.command.trim().toLowerCase()],
      canonicalKey: (c) => c.command.trim().toLowerCase(),
    });

    for (const { key, base, local, incoming } of aligned) {
      if (local && incoming) {
        const lNorm = normalizeSlashCommandForCompare(local);
        const iNorm = normalizeSlashCommandForCompare(incoming);
        if (stableJson(lNorm) === stableJson(iNorm)) {
          mergedCommands.push(defaultNewerChoice === 'incoming' ? incoming : local);
          continue;
        }
        const bNorm = hasBase && base ? normalizeSlashCommandForCompare(base) : null;
        if (bNorm && stableJson(lNorm) === stableJson(bNorm)) {
          mergedCommands.push(incoming);
          recordAutoMerged('commands', key, `Команда ${incoming.command}`, 'incoming', 'обновлена из файла');
          continue;
        }
        if (bNorm && stableJson(iNorm) === stableJson(bNorm)) {
          mergedCommands.push(local);
          recordAutoMerged('commands', key, `Команда ${local.command}`, 'local', 'сохранены локальные правки');
          continue;
        }

        // Field-level 3-way merge within command
        const mergedCmd: SlashCommandConfig = {
          ...(defaultNewerChoice === 'incoming' ? incoming : local),
        };
        let hasFieldConflict = false;
        for (const f of ['description', 'script', 'category', 'executionMode', 'agentAccess'] as const) {
          const out = pickFieldThreeWay({
            hasBase: Boolean(hasBase && base),
            baseVal: base ? normalizeSlashCommandForCompare(base)[f] : undefined,
            localVal: lNorm[f],
            incomingVal: iNorm[f],
            defaultSide: defaultNewerChoice,
          });
          if (f === 'agentAccess') {
            const nextAccess = out.value as SlashCommandConfig['agentAccessMode'];
            mergedCmd.agentAccessMode = nextAccess;
            mergedCmd.agentAvailable = nextAccess !== 'off';
          } else {
            (mergedCmd as unknown as Record<string, unknown>)[f] = out.value;
          }
          if (out.state === 'conflict') hasFieldConflict = true;
        }
        mergedCommands.push(mergedCmd);
        if (hasFieldConflict) {
          const desc = describeCommandDiff(local, incoming);
          diffs.push({
            key,
            label: `Команда ${incoming.command || local.command}`,
            kind: 'changed',
            localValue: desc.localValue,
            incomingValue: desc.incomingValue,
            defaultChoice: defaultNewerChoice,
          });
        } else {
          recordAutoMerged('commands', key, `Команда ${mergedCmd.command}`, 'merged', 'объединены поля команды');
        }
      } else if (local && !incoming) {
        if (hasBase && base) {
          if (stableJson(normalizeSlashCommandForCompare(local)) === stableJson(normalizeSlashCommandForCompare(base))) {
            recordAutoMerged('commands', key, `Команда ${local.command}`, 'incoming', 'удалена в файле');
          } else {
            if (defaultNewerChoice === 'local') mergedCommands.push(local);
            diffs.push({
              key,
              label: `Команда ${local.command}`,
              kind: 'removed_incoming',
              localValue: `${local.description || 'без описания'}${local.script ? ` · ${local.script}` : ''}`,
              incomingValue: 'удалена в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedCommands.push(local);
          recordAutoMerged('commands', key, `Команда ${local.command}`, 'local', 'добавлена локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (stableJson(normalizeSlashCommandForCompare(incoming)) === stableJson(normalizeSlashCommandForCompare(base))) {
            recordAutoMerged('commands', key, `Команда ${incoming.command}`, 'local', 'удалена локально');
          } else {
            if (defaultNewerChoice === 'incoming') mergedCommands.push(incoming);
            diffs.push({
              key,
              label: `Команда ${incoming.command}`,
              kind: 'removed_local',
              localValue: 'удалена на устройстве',
              incomingValue: `${incoming.description || 'без описания'}${incoming.script ? ` · ${incoming.script}` : ''}`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedCommands.push(incoming);
          recordAutoMerged('commands', key, `Команда ${incoming.command}`, 'incoming', 'добавлена из файла');
        }
      }
    }
    pushSectionIfConflicted('commands', diffs);
  }

  // =========================================================================
  // 10. SELF-LEARNING RULES (canonical id + text matching, auto-rule resolution)
  // =========================================================================
  const mergedRulesRaw: SelfLearningRule[] = [];
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const aligned = alignThreeWayEntities<SelfLearningRule>({
      baseItems: hasBase ? (input.basePayload?.selfLearningRules ?? []) : null,
      localItems: input.localPayload.selfLearningRules ?? [],
      incomingItems: input.incomingPayload.selfLearningRules ?? [],
      matchKeys: [(r) => r.id || '', (r) => getCanonicalRuleKey(r)],
      canonicalKey: (r) => r.id || getCanonicalRuleKey(r),
    });

    const mergeRulePair = (preferred: SelfLearningRule, secondary: SelfLearningRule): SelfLearningRule => {
      const prefTs = Date.parse(preferred.updatedAt || '') || 0;
      const secTs = Date.parse(secondary.updatedAt || '') || 0;
      return {
        ...preferred,
        hitCount: Math.max(preferred.hitCount ?? 1, secondary.hitCount ?? 1),
        updatedAt: prefTs >= secTs ? preferred.updatedAt : secondary.updatedAt,
      };
    };

    for (const { key, base, local, incoming } of aligned) {
      const ruleLabel = (r: SelfLearningRule) =>
        `Правило · ${r.scope === 'project' ? `проект ${r.projectId || ''}` : 'глобально'} · ${r.category}`;

      if (local && incoming) {
        const lNorm = normalizeRuleForCompareWithoutId(local);
        const iNorm = normalizeRuleForCompareWithoutId(incoming);
        if (stableJson(lNorm) === stableJson(iNorm)) {
          mergedRulesRaw.push(mergeRulePair(defaultNewerChoice === 'incoming' ? incoming : local, defaultNewerChoice === 'incoming' ? local : incoming));
          continue;
        }
        const bNorm = hasBase && base ? normalizeRuleForCompareWithoutId(base) : null;
        if (bNorm && stableJson(lNorm) === stableJson(bNorm)) {
          mergedRulesRaw.push(mergeRulePair(incoming, local));
          recordAutoMerged('rules', key, ruleLabel(incoming), 'incoming', 'обновлено из файла');
          continue;
        }
        if (bNorm && stableJson(iNorm) === stableJson(bNorm)) {
          mergedRulesRaw.push(mergeRulePair(local, incoming));
          recordAutoMerged('rules', key, ruleLabel(local), 'local', 'сохранены локальные правки');
          continue;
        }
        // Unpinned auto-rules resolve silently by timestamp
        const bothUnpinnedAuto =
          local.source === 'auto' && !local.pinned && incoming.source === 'auto' && !incoming.pinned;
        if (bothUnpinnedAuto) {
          const lTs = Date.parse(local.updatedAt || '') || localMs;
          const rTs = Date.parse(incoming.updatedAt || '') || incomingMs;
          const preferInc = rTs !== lTs ? rTs > lTs : defaultNewerChoice === 'incoming';
          mergedRulesRaw.push(mergeRulePair(preferInc ? incoming : local, preferInc ? local : incoming));
          recordAutoMerged('rules', key, ruleLabel(preferInc ? incoming : local), preferInc ? 'incoming' : 'local', 'авто-правило (свежее)');
          continue;
        }
        const chosen = defaultNewerChoice === 'incoming' ? incoming : local;
        mergedRulesRaw.push(mergeRulePair(chosen, chosen === incoming ? local : incoming));
        diffs.push({
          key,
          label: ruleLabel(incoming),
          kind: 'changed',
          localValue: formatRuleDiffSummaryLocal(local),
          incomingValue: formatRuleDiffSummaryLocal(incoming),
          defaultChoice: defaultNewerChoice,
        });
      } else if (local && !incoming) {
        if (hasBase && base) {
          const sameAsBase =
            stableJson(normalizeRuleForCompareWithoutId(local)) ===
            stableJson(normalizeRuleForCompareWithoutId(base));
          if (sameAsBase) {
            recordAutoMerged('rules', key, ruleLabel(local), 'incoming', 'удалено в файле');
          } else if (local.source === 'auto' && !local.pinned) {
            if (defaultNewerChoice === 'local') mergedRulesRaw.push(local);
            recordAutoMerged('rules', key, ruleLabel(local), defaultNewerChoice, 'авто-правило');
          } else {
            if (defaultNewerChoice === 'local') mergedRulesRaw.push(local);
            diffs.push({
              key,
              label: ruleLabel(local),
              kind: 'removed_incoming',
              localValue: formatRuleDiffSummaryLocal(local),
              incomingValue: 'удалено в файле',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedRulesRaw.push(local);
          recordAutoMerged('rules', key, ruleLabel(local), 'local', 'добавлено локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          const sameAsBase =
            stableJson(normalizeRuleForCompareWithoutId(incoming)) ===
            stableJson(normalizeRuleForCompareWithoutId(base));
          if (sameAsBase) {
            recordAutoMerged('rules', key, ruleLabel(incoming), 'local', 'удалено локально');
          } else if (incoming.source === 'auto' && !incoming.pinned) {
            if (defaultNewerChoice === 'incoming') mergedRulesRaw.push(incoming);
            recordAutoMerged('rules', key, ruleLabel(incoming), defaultNewerChoice, 'авто-правило');
          } else {
            if (defaultNewerChoice === 'incoming') mergedRulesRaw.push(incoming);
            diffs.push({
              key,
              label: ruleLabel(incoming),
              kind: 'removed_local',
              localValue: 'удалено на устройстве',
              incomingValue: formatRuleDiffSummaryLocal(incoming),
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedRulesRaw.push(incoming);
          recordAutoMerged('rules', key, ruleLabel(incoming), 'incoming', 'добавлено из файла');
        }
      }
    }
    pushSectionIfConflicted('rules', diffs);
  }
  const mergedRules = deps.deduplicateRules(mergedRulesRaw);

  // =========================================================================
  // 11. PROJECTS (canonical id -> repo -> name matching + FIELD-LEVEL 3-way merge!)
  // =========================================================================
  const mergedProjects: PortableProjectSyncEntry[] = [];
  {
    const diffs: SyncConflictDiffEntry[] = [];
    const aligned = alignThreeWayEntities<PortableProjectSyncEntry>({
      baseItems: hasBase ? (input.basePayload?.projects ?? []) : null,
      localItems: input.localPayload.projects ?? [],
      incomingItems: input.incomingPayload.projects ?? [],
      matchKeys: [
        (p) => p.id || '',
        (p) => {
          const r = normalizeRepoMatchKey(p.remoteRepo);
          return r ? `repo:${r}` : '';
        },
        (p) => {
          const n = (p.name ?? '').trim().toLowerCase();
          return n ? `name:${n}` : '';
        },
      ],
      canonicalKey: (p) => getCanonicalProjectIdentityKey(p),
    });

    for (const { key, base, local, incoming } of aligned) {
      if (local && incoming) {
        const lNorm = normalizePortableProjectForCompare(local);
        const iNorm = normalizePortableProjectForCompare(incoming);
        const keepId = deps.isIgnoredSeedProject(local) ? incoming.id : local.id;
        const projTitle = incoming.name || local.name || key;

        if (stableJson(lNorm) === stableJson(iNorm)) {
          mergedProjects.push(
            mergeTwoProjectsPreservingMeta(
              defaultNewerChoice === 'incoming' ? incoming : local,
              defaultNewerChoice === 'incoming' ? local : incoming,
              deps,
              keepId,
            ),
          );
          continue;
        }

        const bNorm = hasBase && base ? normalizePortableProjectForCompare(base) : null;
        if (bNorm && stableJson(lNorm) === stableJson(bNorm)) {
          mergedProjects.push(mergeTwoProjectsPreservingMeta(incoming, local, deps, keepId));
          recordAutoMerged('projects', key, `Проект «${projTitle}»`, 'incoming', 'обновлён из файла');
          continue;
        }
        if (bNorm && stableJson(iNorm) === stableJson(bNorm)) {
          mergedProjects.push(mergeTwoProjectsPreservingMeta(local, incoming, deps, keepId));
          recordAutoMerged('projects', key, `Проект «${projTitle}»`, 'local', 'сохранены локальные правки');
          continue;
        }

        // Field-level 3-way smart merge inside the matched project!
        const baseProjMerged: PortableProjectSyncEntry = mergeTwoProjectsPreservingMeta(
          defaultNewerChoice === 'incoming' ? incoming : local,
          defaultNewerChoice === 'incoming' ? local : incoming,
          deps,
          keepId,
        );

        const hasProjBase = Boolean(hasBase && base);

        // Simple scalar fields on project
        const simpleFields: Array<{
          field: 'name' | 'description' | 'remoteRepo' | 'gitConnectionId' | 'policy' | 'trustedAutoRelease';
          label: string;
        }> = [
          { field: 'name', label: 'Название' },
          { field: 'description', label: 'Описание' },
          { field: 'remoteRepo', label: 'Репозиторий' },
          { field: 'gitConnectionId', label: 'Git-подключение' },
          { field: 'policy', label: 'Политика' },
          { field: 'trustedAutoRelease', label: 'Авто-релиз' },
        ];

        for (const { field, label } of simpleFields) {
          const out = pickFieldThreeWay({
            hasBase: hasProjBase,
            baseVal: bNorm ? bNorm[field] : undefined,
            localVal: lNorm[field],
            incomingVal: iNorm[field],
            defaultSide: defaultNewerChoice,
          });
          if (out.state === 'auto_local') {
            (baseProjMerged as unknown as Record<string, unknown>)[field] = local[field];
            recordAutoMerged('projects', `${key}::${field}`, `Проект «${projTitle}» · ${label}`, 'local', formatDiffValue(lNorm[field]));
          } else if (out.state === 'auto_incoming') {
            (baseProjMerged as unknown as Record<string, unknown>)[field] = incoming[field];
            recordAutoMerged('projects', `${key}::${field}`, `Проект «${projTitle}» · ${label}`, 'incoming', formatDiffValue(iNorm[field]));
          } else if (out.state === 'conflict') {
            (baseProjMerged as unknown as Record<string, unknown>)[field] =
              defaultNewerChoice === 'incoming' ? incoming[field] : local[field];
            diffs.push({
              key: `${key}::${field}`,
              label: `Проект «${projTitle}» · ${label}`,
              kind: 'changed',
              localValue: formatDiffValue(lNorm[field]),
              incomingValue: formatDiffValue(iNorm[field]),
              defaultChoice: defaultNewerChoice,
            });
          }
        }

        // extraRemoteTargets
        {
          const out = pickFieldThreeWay({
            hasBase: hasProjBase,
            baseVal: bNorm?.extraRemoteTargets,
            localVal: lNorm.extraRemoteTargets,
            incomingVal: iNorm.extraRemoteTargets,
            defaultSide: defaultNewerChoice,
          });
          const fmtTargets = (list?: ProjectRemoteTarget[]) =>
            list && list.length > 0 ? list.map((t) => t.remoteRepo).join(', ') : 'нет';
          if (out.state === 'auto_local') {
            baseProjMerged.extraRemoteTargets = local.extraRemoteTargets;
            recordAutoMerged('projects', `${key}::extraRemoteTargets`, `Проект «${projTitle}» · Доп. зеркала`, 'local', fmtTargets(local.extraRemoteTargets));
          } else if (out.state === 'auto_incoming') {
            baseProjMerged.extraRemoteTargets = incoming.extraRemoteTargets;
            recordAutoMerged('projects', `${key}::extraRemoteTargets`, `Проект «${projTitle}» · Доп. зеркала`, 'incoming', fmtTargets(incoming.extraRemoteTargets));
          } else if (out.state === 'conflict') {
            baseProjMerged.extraRemoteTargets =
              defaultNewerChoice === 'incoming' ? incoming.extraRemoteTargets : local.extraRemoteTargets;
            diffs.push({
              key: `${key}::extraRemoteTargets`,
              label: `Проект «${projTitle}» · Доп. зеркала Git`,
              kind: 'changed',
              localValue: fmtTargets(local.extraRemoteTargets),
              incomingValue: fmtTargets(incoming.extraRemoteTargets),
              defaultChoice: defaultNewerChoice,
            });
          }
        }

        // permissions (per-capability 3-way merge & granular conflict keys!)
        {
          const bp = bNorm ? (bNorm.permissions as ProjectAccessPermissions) : null;
          const lp = lNorm.permissions as ProjectAccessPermissions;
          const ip = iNorm.permissions as ProjectAccessPermissions;
          const mergedPerms: ProjectAccessPermissions = { ...ip };
          let anyPermChanged = false;

          for (const cap of Object.keys(PERMISSION_LABELS) as Array<keyof ProjectAccessPermissions>) {
            const out = pickFieldThreeWay({
              hasBase: Boolean(hasProjBase && bp),
              baseVal: bp?.[cap] ?? lp[cap],
              localVal: lp[cap],
              incomingVal: ip[cap],
              defaultSide: defaultNewerChoice,
            });
            mergedPerms[cap] = out.value;
            if (out.state === 'auto_local') {
              anyPermChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::permissions.${cap}`,
                `Проект «${projTitle}» · Права: ${PERMISSION_LABELS[cap]}`,
                'local',
                PERMISSION_LEVEL_RU[lp[cap]] ?? lp[cap],
              );
            } else if (out.state === 'auto_incoming') {
              anyPermChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::permissions.${cap}`,
                `Проект «${projTitle}» · Права: ${PERMISSION_LABELS[cap]}`,
                'incoming',
                PERMISSION_LEVEL_RU[ip[cap]] ?? ip[cap],
              );
            } else if (out.state === 'conflict') {
              anyPermChanged = true;
              diffs.push({
                key: `${key}::permissions.${cap}`,
                label: `Проект «${projTitle}» · Права: ${PERMISSION_LABELS[cap]}`,
                kind: 'changed',
                localValue: PERMISSION_LEVEL_RU[lp[cap]] ?? lp[cap],
                incomingValue: PERMISSION_LEVEL_RU[ip[cap]] ?? ip[cap],
                defaultChoice: defaultNewerChoice,
              });
            }
          }

          if (local.permissions || incoming.permissions || anyPermChanged) {
            baseProjMerged.permissions = mergedPerms;
          }
        }

        // crossAccess (per-sub-field 3-way merge & granular conflict keys!)
        {
          const bc = bNorm ? (bNorm.crossAccess as CrossProjectAccessConfig) : null;
          const lc = lNorm.crossAccess as CrossProjectAccessConfig;
          const ic = iNorm.crossAccess as CrossProjectAccessConfig;
          const mergedCross: CrossProjectAccessConfig = { ...ic };
          const crossSubLabels: Array<[keyof CrossProjectAccessConfig, string]> = [
            ['isManagerMode', 'режим менеджера'],
            ['projectsScope', 'область проектов'],
            ['allowedProjectIds', 'разрешённые проекты'],
            ['projectsMode', 'доступ к проектам'],
            ['remoteReposEnabled', 'удалённые репо'],
            ['remoteReposScope', 'область репо'],
            ['allowedRemoteRepos', 'разрешённые репо'],
            ['remoteReposMode', 'доступ к репо'],
          ];
          const fmtCrossVal = (val: unknown) =>
            Array.isArray(val) ? (val.length > 0 ? val.join(', ') : 'пусто') : formatDiffValue(val);
          let anyCrossChanged = false;

          for (const [sub, subLabel] of crossSubLabels) {
            const out = pickFieldThreeWay({
              hasBase: Boolean(hasProjBase && bc),
              baseVal: bc?.[sub],
              localVal: lc[sub],
              incomingVal: ic[sub],
              defaultSide: defaultNewerChoice,
            });
            (mergedCross as unknown as Record<string, unknown>)[sub] = out.value;
            if (out.state === 'auto_local') {
              anyCrossChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::crossAccess.${sub}`,
                `Проект «${projTitle}» · Доступ: ${subLabel}`,
                'local',
                fmtCrossVal(lc[sub]),
              );
            } else if (out.state === 'auto_incoming') {
              anyCrossChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::crossAccess.${sub}`,
                `Проект «${projTitle}» · Доступ: ${subLabel}`,
                'incoming',
                fmtCrossVal(ic[sub]),
              );
            } else if (out.state === 'conflict') {
              anyCrossChanged = true;
              diffs.push({
                key: `${key}::crossAccess.${sub}`,
                label: `Проект «${projTitle}» · Межпроектный доступ: ${subLabel}`,
                kind: 'changed',
                localValue: fmtCrossVal(lc[sub]),
                incomingValue: fmtCrossVal(ic[sub]),
                defaultChoice: defaultNewerChoice,
              });
            }
          }

          if (local.crossAccess || incoming.crossAccess || anyCrossChanged) {
            baseProjMerged.crossAccess = mergedCross;
          }
        }

        // watchConfig (per-sub-field 3-way merge & granular conflict keys!)
        {
          const bw = bNorm ? (bNorm.watchConfig as Omit<ProjectWatchConfig, 'enabled'>) : null;
          const lw = lNorm.watchConfig as Omit<ProjectWatchConfig, 'enabled'>;
          const iw = iNorm.watchConfig as Omit<ProjectWatchConfig, 'enabled'>;
          const mergedWatch: Omit<ProjectWatchConfig, 'enabled'> = { ...iw };
          const watchSubLabels: Array<[keyof Omit<ProjectWatchConfig, 'enabled'>, string]> = [
            ['intervalSec', 'интервал (с)'],
            ['watchCi', 'проверка CI'],
            ['watchGit', 'проверка Git'],
            ['watchFiles', 'отслеживание файлов'],
            ['watchReleases', 'отслеживание релизов'],
            ['showReleaseNotesInFeed', 'описание релиза в ленте'],
            ['mergeReleaseWithCi', 'объединять релиз с CI'],
            ['autoRerunTransientCiFailures', 'авто-перезапуск CI'],
            ['autoUpdateDigest', 'авто-обновление сводки'],
            ['customFocus', 'фокус наблюдения'],
          ];
          let anyWatchChanged = false;

          for (const [sub, subLabel] of watchSubLabels) {
            const out = pickFieldThreeWay({
              hasBase: Boolean(hasProjBase && bw),
              baseVal: bw?.[sub],
              localVal: lw[sub],
              incomingVal: iw[sub],
              defaultSide: defaultNewerChoice,
            });
            (mergedWatch as unknown as Record<string, unknown>)[sub] = out.value;
            if (out.state === 'auto_local') {
              anyWatchChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::watchConfig.${sub}`,
                `Проект «${projTitle}» · Watch: ${subLabel}`,
                'local',
                formatDiffValue(lw[sub]),
              );
            } else if (out.state === 'auto_incoming') {
              anyWatchChanged = true;
              recordAutoMerged(
                'projects',
                `${key}::watchConfig.${sub}`,
                `Проект «${projTitle}» · Watch: ${subLabel}`,
                'incoming',
                formatDiffValue(iw[sub]),
              );
            } else if (out.state === 'conflict') {
              anyWatchChanged = true;
              diffs.push({
                key: `${key}::watchConfig.${sub}`,
                label: `Проект «${projTitle}» · Watch: ${subLabel}`,
                kind: 'changed',
                localValue: formatDiffValue(lw[sub]),
                incomingValue: formatDiffValue(iw[sub]),
                defaultChoice: defaultNewerChoice,
              });
            }
          }

          if (local.watchConfig || incoming.watchConfig || anyWatchChanged) {
            baseProjMerged.watchConfig = deps.stripPortableWatchConfig(mergedWatch);
          }
        }

        // sandboxConfig
        {
          const bsx = bNorm ? (bNorm.sandboxConfig as Record<string, unknown>) : null;
          const lsx = lNorm.sandboxConfig as Record<string, unknown>;
          const isx = iNorm.sandboxConfig as Record<string, unknown>;
          const out = pickFieldThreeWay({
            hasBase: Boolean(hasProjBase && bsx),
            baseVal: bsx,
            localVal: lsx,
            incomingVal: isx,
            defaultSide: defaultNewerChoice,
          });
          if (out.state === 'auto_local') {
            baseProjMerged.sandboxConfig = local.sandboxConfig;
            recordAutoMerged('projects', `${key}::sandboxConfig`, `Проект «${projTitle}» · Песочница`, 'local', 'сохранены локальные настройки');
          } else if (out.state === 'auto_incoming') {
            baseProjMerged.sandboxConfig = incoming.sandboxConfig;
            recordAutoMerged('projects', `${key}::sandboxConfig`, `Проект «${projTitle}» · Песочница`, 'incoming', 'обновлено из файла');
          } else if (out.state === 'conflict') {
            baseProjMerged.sandboxConfig =
              defaultNewerChoice === 'incoming' ? incoming.sandboxConfig : local.sandboxConfig;
            const desc = describeSandboxDiff(lsx, isx);
            diffs.push({
              key: `${key}::sandboxConfig`,
              label: `Проект «${projTitle}» · Песочница`,
              kind: 'changed',
              localValue: desc.localValue,
              incomingValue: desc.incomingValue,
              defaultChoice: defaultNewerChoice,
            });
          }
        }

        // referenceFolders
        {
          const out = pickFieldThreeWay({
            hasBase: hasProjBase,
            baseVal: bNorm?.referenceFolders,
            localVal: lNorm.referenceFolders,
            incomingVal: iNorm.referenceFolders,
            defaultSide: defaultNewerChoice,
          });
          const fmtFolders = (list?: string[]) =>
            list && list.length > 0 ? list.join(', ') : 'нет';
          if (out.state === 'auto_local') {
            baseProjMerged.referenceFolders = local.referenceFolders;
            recordAutoMerged('projects', `${key}::referenceFolders`, `Проект «${projTitle}» · Справочные папки`, 'local', fmtFolders(local.referenceFolders));
          } else if (out.state === 'auto_incoming') {
            baseProjMerged.referenceFolders = incoming.referenceFolders;
            recordAutoMerged('projects', `${key}::referenceFolders`, `Проект «${projTitle}» · Справочные папки`, 'incoming', fmtFolders(incoming.referenceFolders));
          } else if (out.state === 'conflict') {
            baseProjMerged.referenceFolders =
              defaultNewerChoice === 'incoming' ? incoming.referenceFolders : local.referenceFolders;
            diffs.push({
              key: `${key}::referenceFolders`,
              label: `Проект «${projTitle}» · Справочные папки`,
              kind: 'changed',
              localValue: fmtFolders(local.referenceFolders),
              incomingValue: fmtFolders(incoming.referenceFolders),
              defaultChoice: defaultNewerChoice,
            });
          }
        }

        mergedProjects.push(baseProjMerged);
      } else if (local && !incoming) {
        if (deps.isIgnoredSeedProject(local) && (input.incomingPayload.projects?.length ?? 0) > 0) {
          continue;
        }
        if (hasBase && base) {
          if (
            stableJson(normalizePortableProjectForCompare(local)) ===
            stableJson(normalizePortableProjectForCompare(base))
          ) {
            recordAutoMerged('projects', key, `Проект «${local.name}»`, 'incoming', 'удалён в файле');
          } else {
            if (defaultNewerChoice === 'local') mergedProjects.push(local);
            diffs.push({
              key,
              label: `Проект «${local.name}»`,
              kind: 'removed_incoming',
              localValue: `Оставить (${local.policy}${local.remoteRepo ? ` · ${local.remoteRepo}` : ''})`,
              incomingValue: 'Удалить (удалён в файле)',
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedProjects.push(local);
          recordAutoMerged('projects', key, `Проект «${local.name}»`, 'local', 'добавлен локально');
        }
      } else if (incoming && !local) {
        if (hasBase && base) {
          if (
            stableJson(normalizePortableProjectForCompare(incoming)) ===
            stableJson(normalizePortableProjectForCompare(base))
          ) {
            recordAutoMerged('projects', key, `Проект «${incoming.name}»`, 'local', 'удалён локально');
          } else {
            if (defaultNewerChoice === 'incoming') mergedProjects.push(incoming);
            diffs.push({
              key,
              label: `Проект «${incoming.name}»`,
              kind: 'removed_local',
              localValue: 'Удалить (удалён на устройстве)',
              incomingValue: `Оставить (${incoming.policy}${incoming.remoteRepo ? ` · ${incoming.remoteRepo}` : ''})`,
              defaultChoice: defaultNewerChoice,
            });
          }
        } else {
          mergedProjects.push(incoming);
          recordAutoMerged('projects', key, `Проект «${incoming.name}»`, 'incoming', 'добавлен из файла');
        }
      }
    }
    pushSectionIfConflicted('projects', diffs);
  }

  const mergedPlatformPaths = deps.mergePlatformPathsUnion(
    input.incomingPayload.platformPaths,
    input.localPayload.platformPaths,
    input.targetPlatform,
  );
  mergedSettings.platformPaths = mergedPlatformPaths;

  const mergedHistory = deps.mergeHistories(
    input.localPayload.changeHistory,
    input.incomingPayload.changeHistory,
  );

  const mergedPayload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: input.incomingPayload.exportedAt || new Date().toISOString(),
    appVersion: input.incomingPayload.appVersion || input.localPayload.appVersion,
    sourcePlatform: input.incomingPayload.sourcePlatform,
    exportedByDevice: input.incomingPayload.exportedByDevice,
    platformPaths: mergedPlatformPaths,
    changeHistory: mergedHistory,
    settings: mergedSettings,
    providers: mergedProviders,
    mcpServers: mergedMcp,
    slashCommands: mergedCommands,
    selfLearningRules: mergedRules,
    ...(mergedProjects.length > 0 ||
    input.localPayload.projects ||
    input.incomingPayload.projects
      ? { projects: mergedProjects }
      : {}),
  };

  return {
    mergedPayload,
    conflictItems,
    autoMerged,
  };
}

/**
 * Applies granular per-item conflict choices (`itemChoices` keyed by `${sectionId}::${diffKey}`)
 * with clean fallback to section-level `choices` and `preMergedPayload` preservation so every
 * auto-merged non-conflicting field and entity remains intact!
 */
export function applyGranularConflictResolution(
  input: {
    localPayload: PortableSettingsPayload;
    incomingPayload: PortableSettingsPayload;
    choices: Partial<Record<SyncConflictSectionId, SyncConflictChoiceSide>>;
    itemChoices?: Record<string, SyncConflictChoiceSide>;
    preMergedPayload?: PortableSettingsPayload | null;
    targetPlatform: PlatformKind;
  },
  deps: SmartMergeDeps,
): PortableSettingsPayload {
  const itemChoices = input.itemChoices ?? {};
  const hasItemChoices = Object.keys(itemChoices).length > 0;

  const pickSection = (id: SyncConflictSectionId): SyncConflictChoiceSide =>
    input.choices[id] ?? 'incoming';

  const pickItem = (id: SyncConflictSectionId, key: string): SyncConflictChoiceSide =>
    itemChoices[`${id}::${key}`] ?? pickSection(id);

  const hasAnyItemChoiceInSection = (id: SyncConflictSectionId): boolean =>
    Object.keys(itemChoices).some((k) => k.startsWith(`${id}::`));

  // Start from preMergedPayload when available so all auto-merged fields & items are preserved!
  const baseSource = input.preMergedPayload ?? input.incomingPayload;
  const ls = (input.localPayload.settings ?? {}) as Partial<SettingsState>;
  const is = (input.incomingPayload.settings ?? {}) as Partial<SettingsState>;
  const mergedSettings: Partial<SettingsState> = {
    ...(baseSource.settings ?? {}),
  };

  const allKnownProviders: ProviderConfig[] = [
    ...(input.localPayload.providers ?? []),
    ...(input.incomingPayload.providers ?? []),
    ...(baseSource.providers ?? []),
  ];

  const shouldTouchSection = (id: SyncConflictSectionId): boolean =>
    id in input.choices || hasAnyItemChoiceInSection(id) || !input.preMergedPayload;

  // 1. APPEARANCE
  if (shouldTouchSection('appearance')) {
    for (const [field] of APPEARANCE_FIELDS) {
      const k = String(field);
      const explicit = itemChoices[`appearance::${k}`];
      if (!explicit && input.preMergedPayload && !('appearance' in input.choices)) continue;
      const side = explicit ?? pickSection('appearance');
      (mergedSettings as Record<string, unknown>)[k] = side === 'local' ? ls[field] : is[field];
    }
  }

  // 2. AGENT
  if (shouldTouchSection('agent')) {
    const agentKeys: Array<keyof SettingsState> = [
      'maxAgentSteps',
      'unlimitedAgentSteps',
      'autonomousPlanExecution',
      'autonomousPlanDelaySec',
      'allowLocalShellTool',
      'localShellToolMode',
      'allowRecursiveDirDelete',
      'officeDocumentToolsEnabled',
      'autoSelfLearn',
      'autoCompactThresholdPct',
      'generationParams',
      'webSearchEnabled',
      'syncPlansToKnowledgeFolder',
      'saveChatMediaToHistoryFolder',
      'saveProjectMediaToHistoryFolder',
      'showReleaseNotesInFeed',
      'sendShortcut',
      'watchDigestTemplate',
    ];
    for (const field of agentKeys) {
      const k = String(field);
      const explicit = itemChoices[`agent::${k}`];
      if (!explicit && input.preMergedPayload && !('agent' in input.choices)) continue;
      const side = explicit ?? pickSection('agent');
      (mergedSettings as Record<string, unknown>)[k] = side === 'local' ? ls[field] : is[field];
    }

    // Watch AI sub-fields
    const hasWatchAiChoice =
      'agent' in input.choices ||
      Object.keys(itemChoices).some((k) => k.startsWith('agent::watchAiAnalysis.')) ||
      !input.preMergedPayload;
    if (hasWatchAiChoice && (ls.watchAiAnalysis || is.watchAiAnalysis || mergedSettings.watchAiAnalysis)) {
      const lw = normalizeWatchAiAnalysisConfig(ls.watchAiAnalysis);
      const iw = normalizeWatchAiAnalysisConfig(is.watchAiAnalysis);
      const nextW: WatchAiAnalysisConfig = normalizeWatchAiAnalysisConfig(
        mergedSettings.watchAiAnalysis ?? (pickSection('agent') === 'local' ? lw : iw),
      );
      nextW.events = { ...nextW.events };

      const applyWatchField = <K extends keyof WatchAiAnalysisConfig>(subKey: string, field: K) => {
        const explicit = itemChoices[`agent::${subKey}`];
        if (!explicit && input.preMergedPayload && !('agent' in input.choices)) return;
        const side = explicit ?? pickSection('agent');
        nextW[field] = side === 'local' ? lw[field] : iw[field];
      };
      applyWatchField('watchAiAnalysis.enabled', 'enabled');
      applyWatchField('watchAiAnalysis.modelMode', 'modelMode');
      applyWatchField('watchAiAnalysis.reuseRecentLocalModel', 'reuseRecentLocalModel');
      applyWatchField('watchAiAnalysis.recentLocalModelWindowSec', 'recentLocalModelWindowSec');
      applyWatchField('watchAiAnalysis.onProviderBusy', 'onProviderBusy');
      applyWatchField('watchAiAnalysis.busyWaitTimeoutSec', 'busyWaitTimeoutSec');
      applyWatchField('watchAiAnalysis.customInstructions', 'customInstructions');
      {
        const explicit = itemChoices['agent::watchAiAnalysis.model'];
        if (explicit || !input.preMergedPayload || 'agent' in input.choices) {
          const side = explicit ?? pickSection('agent');
          nextW.providerId = side === 'local' ? lw.providerId : iw.providerId;
          nextW.model = side === 'local' ? lw.model : iw.model;
        }
      }
      for (const evKey of TRIGGER_EVENT_KEYS) {
        const explicit = itemChoices[`agent::watchAiAnalysis.events.${evKey}`];
        if (!explicit && input.preMergedPayload && !('agent' in input.choices)) continue;
        const side = explicit ?? pickSection('agent');
        nextW.events[evKey] = side === 'local' ? Boolean(lw.events[evKey]) : Boolean(iw.events[evKey]);
      }
      mergedSettings.watchAiAnalysis = nextW;
    }
  }

  // 3. GIT
  if (shouldTouchSection('git')) {
    for (const field of ['gitAuthorName', 'gitAuthorEmail', 'gitService', 'gitServiceUrl'] as const) {
      const explicit = itemChoices[`git::${field}`];
      if (!explicit && input.preMergedPayload && !('git' in input.choices)) continue;
      const side = explicit ?? pickSection('git');
      (mergedSettings as Record<string, unknown>)[field] = side === 'local' ? ls[field] : is[field];
    }
    const hasGitConnItem = Object.keys(itemChoices).some((k) => k.startsWith('git::gitConn:'));
    if (hasGitConnItem || 'git' in input.choices || !input.preMergedPayload) {
      if (!hasGitConnItem && !input.preMergedPayload) {
        mergedSettings.gitConnections =
          pickSection('git') === 'local' ? ls.gitConnections : is.gitConnections;
      } else {
        const aligned = alignThreeWayEntities<GitServiceConnection>({
          baseItems: null,
          localItems: stripGitConnectionTokens(ls.gitConnections),
          incomingItems: stripGitConnectionTokens(is.gitConnections),
          matchKeys: [(c) => c.id || '', (c) => normalizeGitConnectionMatchKey(c)],
          canonicalKey: (c) => normalizeGitConnectionMatchKey(c) || c.id,
        });
        const baseConnMap = new Map(
          stripGitConnectionTokens(mergedSettings.gitConnections).map((c) => [
            normalizeGitConnectionMatchKey(c) || c.id,
            c,
          ]),
        );
        const nextConns: GitServiceConnection[] = [];
        for (const { key, local, incoming } of aligned) {
          const explicit = itemChoices[`git::gitConn:${key}`];
          if (!explicit && input.preMergedPayload && !('git' in input.choices)) {
            const existing = baseConnMap.get(key);
            if (existing) nextConns.push(existing);
            continue;
          }
          const side = explicit ?? pickSection('git');
          const picked = side === 'local' ? local : incoming;
          if (picked) nextConns.push(picked);
        }
        if (nextConns.length > 0 || ls.gitConnections || is.gitConnections) {
          mergedSettings.gitConnections = nextConns;
        }
      }
    }
  }

  // 4. PROMPTS
  if (shouldTouchSection('prompts')) {
    const lpt = (ls.promptTemplates ?? {}) as Record<string, string | undefined>;
    const ipt = (is.promptTemplates ?? {}) as Record<string, string | undefined>;
    const nextPt: Record<string, string | undefined> = {
      ...((mergedSettings.promptTemplates ?? {}) as Record<string, string | undefined>),
    };
    const allKeys = new Set<string>([
      ...PROMPT_TEMPLATE_FIELDS.map(([k]) => k),
      ...Object.keys(lpt),
      ...Object.keys(ipt),
    ]);
    for (const k of allKeys) {
      const explicit = itemChoices[`prompts::${k}`];
      if (!explicit && input.preMergedPayload && !('prompts' in input.choices)) continue;
      const side = explicit ?? pickSection('prompts');
      const val = side === 'local' ? lpt[k] : ipt[k];
      if (val !== undefined) nextPt[k] = val;
      else delete nextPt[k];
    }
    if (ls.promptTemplates || is.promptTemplates || Object.keys(nextPt).length > 0) {
      mergedSettings.promptTemplates = nextPt as unknown as SettingsState['promptTemplates'];
    }
  }

  // 5. TELEGRAM
  if (shouldTouchSection('telegram')) {
    const hasTgFieldChoice =
      'telegram' in input.choices ||
      Object.keys(itemChoices).some((k) => k.startsWith('telegram::tg.')) ||
      !input.preMergedPayload;
    if (hasTgFieldChoice && (ls.telegramConfig || is.telegramConfig || mergedSettings.telegramConfig)) {
      if (!hasAnyItemChoiceInSection('telegram') && !input.preMergedPayload) {
        mergedSettings.telegramConfig =
          pickSection('telegram') === 'local' ? ls.telegramConfig : is.telegramConfig;
      } else {
        const lObj = (ls.telegramConfig ?? {}) as Record<string, unknown>;
        const iObj = (is.telegramConfig ?? {}) as Record<string, unknown>;
        const nextTg: Record<string, unknown> = {
          ...(mergedSettings.telegramConfig ?? (pickSection('telegram') === 'local' ? lObj : iObj)),
          botToken: undefined,
          relayAuthToken: undefined,
        };
        const tgKeys = [
          'enabled',
          'botUsername',
          'targetChatId',
          'attachMarkdownDigest',
          'includeReleaseNotes',
          'interactivePollingEnabled',
          'pollIntervalSec',
          'updateTransport',
          'relayUrl',
          'relayShowAllDevices',
          'notificationTemplate',
          'profile',
        ];
        for (const k of tgKeys) {
          const explicit = itemChoices[`telegram::tg.${k}`];
          if (!explicit && input.preMergedPayload && !('telegram' in input.choices)) continue;
          const side = explicit ?? pickSection('telegram');
          nextTg[k] = side === 'local' ? lObj[k] : iObj[k];
        }
        const lEv = normalizeTriggerEventsForCompare(ls.telegramConfig?.events);
        const iEv = normalizeTriggerEventsForCompare(is.telegramConfig?.events);
        const nextEv: Record<TriggerEventKind, boolean> = normalizeTriggerEventsForCompare(
          (nextTg.events as Partial<Record<TriggerEventKind, boolean>> | undefined) ?? iEv,
        );
        for (const evKey of TRIGGER_EVENT_KEYS) {
          const explicit = itemChoices[`telegram::tg.events.${evKey}`];
          if (!explicit && input.preMergedPayload && !('telegram' in input.choices)) continue;
          const side = explicit ?? pickSection('telegram');
          nextEv[evKey] = side === 'local' ? lEv[evKey] : iEv[evKey];
        }
        nextTg.events = nextEv;
        mergedSettings.telegramConfig = nextTg as unknown as TelegramTriggerConfig;
      }
    }

    const hasChChoice =
      'telegram' in input.choices ||
      Object.keys(itemChoices).some((k) => k.startsWith('telegram::ch:')) ||
      !input.preMergedPayload;
    if (hasChChoice) {
      if (!hasAnyItemChoiceInSection('telegram') && !input.preMergedPayload) {
        mergedSettings.notificationChannels =
          pickSection('telegram') === 'local' ? ls.notificationChannels : is.notificationChannels;
      } else {
        const aligned = alignThreeWayEntities<NotificationChannelConfig>({
          baseItems: null,
          localItems: ls.notificationChannels ?? [],
          incomingItems: is.notificationChannels ?? [],
          matchKeys: [(c) => c.id || '', (c) => getCanonicalChannelKey(c)],
          canonicalKey: (c) => getCanonicalChannelKey(c),
        });
        const baseChMap = new Map(
          (mergedSettings.notificationChannels ?? []).map((c) => [getCanonicalChannelKey(c), c]),
        );
        const nextCh: NotificationChannelConfig[] = [];
        for (const { key, local, incoming } of aligned) {
          const explicit = itemChoices[`telegram::ch:${key}`];
          if (!explicit && input.preMergedPayload && !('telegram' in input.choices)) {
            const existing = baseChMap.get(key);
            if (existing) nextCh.push(existing);
            continue;
          }
          const side = explicit ?? pickSection('telegram');
          const picked = side === 'local' ? local : incoming;
          if (picked) nextCh.push({ ...picked, id: local?.id || picked.id });
        }
        if (nextCh.length > 0 || ls.notificationChannels || is.notificationChannels) {
          mergedSettings.notificationChannels = nextCh;
        }
      }
    }
  }

  // 6. OVERRIDES
  {
    const resolveOverrideMap = <T>(
      prefix: 'ctx' | 'reas' | 'mod',
      baseMap: Record<string, T> | undefined,
      localMap: Record<string, T> | undefined,
      incMap: Record<string, T> | undefined,
    ): Record<string, T> => {
      const lClean = deps.filterPortableModelOverrides(localMap, allKnownProviders);
      const iClean = deps.filterPortableModelOverrides(incMap, allKnownProviders);
      if (!hasAnyItemChoiceInSection('overrides') && !input.preMergedPayload) {
        return pickSection('overrides') === 'local' ? lClean : iClean;
      }
      const next: Record<string, T> = {
        ...deps.filterPortableModelOverrides(baseMap, allKnownProviders),
      };
      for (const k of new Set([...Object.keys(lClean), ...Object.keys(iClean)])) {
        const explicit = itemChoices[`overrides::${prefix}:${k}`];
        if (!explicit && input.preMergedPayload && !('overrides' in input.choices)) continue;
        const side = explicit ?? pickSection('overrides');
        const src = side === 'local' ? lClean : iClean;
        if (k in src) next[k] = src[k];
        else delete next[k];
      }
      return next;
    };
    mergedSettings.modelContextOverrides = resolveOverrideMap(
      'ctx',
      mergedSettings.modelContextOverrides,
      ls.modelContextOverrides,
      is.modelContextOverrides,
    );
    mergedSettings.modelReasoningOverrides = resolveOverrideMap(
      'reas',
      mergedSettings.modelReasoningOverrides,
      ls.modelReasoningOverrides,
      is.modelReasoningOverrides,
    );
    mergedSettings.modelModalityOverrides = resolveOverrideMap(
      'mod',
      mergedSettings.modelModalityOverrides,
      ls.modelModalityOverrides,
      is.modelModalityOverrides,
    );
  }

  // 7. PROVIDERS
  let nextProviders: ProviderConfig[] = baseSource.providers ?? input.incomingPayload.providers;
  if (shouldTouchSection('providers')) {
    if (!hasAnyItemChoiceInSection('providers') && !input.preMergedPayload) {
      nextProviders =
        pickSection('providers') === 'local'
          ? input.localPayload.providers
          : input.incomingPayload.providers.map((inc) => {
              const loc = (input.localPayload.providers ?? []).find(
                (lp) =>
                  lp.id === inc.id ||
                  normalizeProviderBaseUrl(lp.baseUrl || '') ===
                    normalizeProviderBaseUrl(inc.baseUrl || ''),
              );
              return mergeProviderPreservingLocalFields(inc, loc, deps);
            });
      if (pickSection('providers') !== 'local') {
        const seenIds = new Set(nextProviders.map((p) => p.id));
        for (const lp of input.localPayload.providers ?? []) {
          if (!seenIds.has(lp.id)) nextProviders.push(lp);
        }
      }
    } else {
      const aligned = alignThreeWayEntities<ProviderConfig>({
        baseItems: null,
        localItems: input.localPayload.providers ?? [],
        incomingItems: input.incomingPayload.providers ?? [],
        matchKeys: [
          (p) => p.id || '',
          (p) => normalizeProviderBaseUrl(p.baseUrl || ''),
          (p) => (p.name ?? '').trim().toLowerCase(),
        ],
        canonicalKey: (p) => getCanonicalProviderKey(p),
      });
      const baseMap = new Map(
        (baseSource.providers ?? []).map((p) => [getCanonicalProviderKey(p), p]),
      );
      const out: ProviderConfig[] = [];
      for (const { key, local, incoming } of aligned) {
        const explicit = itemChoices[`providers::${key}`];
        if (!explicit && input.preMergedPayload && !('providers' in input.choices)) {
          const existing = baseMap.get(key);
          if (existing) out.push(existing);
          continue;
        }
        const side = explicit ?? pickSection('providers');
        if (side === 'local') {
          if (local) out.push(local);
        } else {
          if (incoming) out.push(mergeProviderPreservingLocalFields(incoming, local, deps));
        }
      }
      nextProviders = out;
    }
  }

  // 8. MCP SERVERS
  let nextMcp: McpServerConfig[] = baseSource.mcpServers ?? input.incomingPayload.mcpServers;
  if (shouldTouchSection('mcp')) {
    if (!hasAnyItemChoiceInSection('mcp') && !input.preMergedPayload) {
      nextMcp =
        pickSection('mcp') === 'local'
          ? input.localPayload.mcpServers
          : input.incomingPayload.mcpServers;
    } else {
      const aligned = alignThreeWayEntities<McpServerConfig>({
        baseItems: null,
        localItems: deps.stripSecretsFromMcp(input.localPayload.mcpServers ?? []),
        incomingItems: deps.stripSecretsFromMcp(input.incomingPayload.mcpServers ?? []),
        matchKeys: [
          (s) => s.id || '',
          (s) => getCanonicalMcpKey(s),
          (s) => (s.name ?? '').trim().toLowerCase(),
        ],
        canonicalKey: (s) => getCanonicalMcpKey(s),
      });
      const baseMap = new Map(
        (baseSource.mcpServers ?? []).map((s) => [getCanonicalMcpKey(s), s]),
      );
      const out: McpServerConfig[] = [];
      for (const { key, local, incoming } of aligned) {
        const explicit = itemChoices[`mcp::${key}`];
        if (!explicit && input.preMergedPayload && !('mcp' in input.choices)) {
          const existing = baseMap.get(key);
          if (existing) out.push(existing);
          continue;
        }
        const side = explicit ?? pickSection('mcp');
        const picked = side === 'local' ? local : incoming;
        if (picked) out.push({ ...picked, id: local?.id || picked.id });
      }
      nextMcp = out;
    }
  }

  // 9. SLASH COMMANDS
  let nextCommands: SlashCommandConfig[] =
    baseSource.slashCommands ?? input.incomingPayload.slashCommands;
  if (shouldTouchSection('commands')) {
    if (!hasAnyItemChoiceInSection('commands') && !input.preMergedPayload) {
      nextCommands =
        pickSection('commands') === 'local'
          ? input.localPayload.slashCommands
          : input.incomingPayload.slashCommands;
    } else {
      const aligned = alignThreeWayEntities<SlashCommandConfig>({
        baseItems: null,
        localItems: input.localPayload.slashCommands ?? [],
        incomingItems: input.incomingPayload.slashCommands ?? [],
        matchKeys: [(c) => c.command.trim().toLowerCase()],
        canonicalKey: (c) => c.command.trim().toLowerCase(),
      });
      const baseMap = new Map(
        (baseSource.slashCommands ?? []).map((c) => [c.command.trim().toLowerCase(), c]),
      );
      const out: SlashCommandConfig[] = [];
      for (const { key, local, incoming } of aligned) {
        const explicit = itemChoices[`commands::${key}`];
        if (!explicit && input.preMergedPayload && !('commands' in input.choices)) {
          const existing = baseMap.get(key);
          if (existing) out.push(existing);
          continue;
        }
        const side = explicit ?? pickSection('commands');
        const picked = side === 'local' ? local : incoming;
        if (picked) out.push(picked);
      }
      nextCommands = out;
    }
  }

  // 10. SELF-LEARNING RULES
  let nextRules: SelfLearningRule[] =
    baseSource.selfLearningRules ?? input.incomingPayload.selfLearningRules;
  if (shouldTouchSection('rules')) {
    if (!hasAnyItemChoiceInSection('rules') && !input.preMergedPayload) {
      nextRules =
        pickSection('rules') === 'local'
          ? input.localPayload.selfLearningRules
          : input.incomingPayload.selfLearningRules;
    } else {
      const aligned = alignThreeWayEntities<SelfLearningRule>({
        baseItems: null,
        localItems: input.localPayload.selfLearningRules ?? [],
        incomingItems: input.incomingPayload.selfLearningRules ?? [],
        matchKeys: [(r) => r.id || '', (r) => getCanonicalRuleKey(r)],
        canonicalKey: (r) => r.id || getCanonicalRuleKey(r),
      });
      const baseByKey = new Map<string, SelfLearningRule>();
      for (const r of baseSource.selfLearningRules ?? []) {
        if (r.id) baseByKey.set(r.id, r);
        baseByKey.set(getCanonicalRuleKey(r), r);
      }
      const out: SelfLearningRule[] = [];
      for (const { key, local, incoming } of aligned) {
        const explicit = itemChoices[`rules::${key}`];
        if (!explicit && input.preMergedPayload && !('rules' in input.choices)) {
          const existing =
            baseByKey.get(key) ??
            (local ? baseByKey.get(getCanonicalRuleKey(local)) : undefined) ??
            (incoming ? baseByKey.get(getCanonicalRuleKey(incoming)) : undefined);
          if (existing) out.push(existing);
          continue;
        }
        const side = explicit ?? pickSection('rules');
        const picked = side === 'local' ? local : incoming;
        if (picked) out.push(picked);
      }
      nextRules = deps.deduplicateRules(out);
    }
  }

  // 11. PROJECTS (per-project AND per-project-field granular resolution!)
  let nextProjects: PortableProjectSyncEntry[] | undefined = baseSource.projects;
  if (
    shouldTouchSection('projects') &&
    (input.localPayload.projects || input.incomingPayload.projects || baseSource.projects)
  ) {
    if (!hasAnyItemChoiceInSection('projects') && !input.preMergedPayload) {
      const chooseLocal = pickSection('projects') === 'local';
      const primaryList = chooseLocal
        ? (input.localPayload.projects ?? input.incomingPayload.projects ?? [])
        : (input.incomingPayload.projects ?? input.localPayload.projects ?? []);
      const otherList = chooseLocal
        ? (input.incomingPayload.projects ?? [])
        : (input.localPayload.projects ?? []);
      const alignedOther = alignThreeWayEntities<PortableProjectSyncEntry>({
        baseItems: null,
        localItems: primaryList,
        incomingItems: otherList,
        matchKeys: [
          (p) => p.id || '',
          (p) => {
            const r = normalizeRepoMatchKey(p.remoteRepo);
            return r ? `repo:${r}` : '';
          },
          (p) => {
            const n = (p.name ?? '').trim().toLowerCase();
            return n ? `name:${n}` : '';
          },
        ],
        canonicalKey: (p) => getCanonicalProjectIdentityKey(p),
      });
      nextProjects = alignedOther
        .filter((e) => e.local !== undefined)
        .map((e) =>
          e.incoming
            ? mergeTwoProjectsPreservingMeta(e.local!, e.incoming, deps, e.local!.id)
            : e.local!,
        );
    } else {
      const aligned = alignThreeWayEntities<PortableProjectSyncEntry>({
        baseItems: null,
        localItems: input.localPayload.projects ?? [],
        incomingItems: input.incomingPayload.projects ?? [],
        matchKeys: [
          (p) => p.id || '',
          (p) => {
            const r = normalizeRepoMatchKey(p.remoteRepo);
            return r ? `repo:${r}` : '';
          },
          (p) => {
            const n = (p.name ?? '').trim().toLowerCase();
            return n ? `name:${n}` : '';
          },
        ],
        canonicalKey: (p) => getCanonicalProjectIdentityKey(p),
      });
      const baseProjByKey = new Map<string, PortableProjectSyncEntry>();
      for (const bp of baseSource.projects ?? []) {
        baseProjByKey.set(getCanonicalProjectIdentityKey(bp), bp);
        if (bp.id) baseProjByKey.set(`id:${bp.id}`, bp);
      }

      const out: PortableProjectSyncEntry[] = [];
      for (const { key, local, incoming } of aligned) {
        const preProj =
          baseProjByKey.get(key) ??
          (local?.id ? baseProjByKey.get(`id:${local.id}`) : undefined) ??
          (incoming?.id ? baseProjByKey.get(`id:${incoming.id}`) : undefined);

        const wholeChoice = itemChoices[`projects::${key}`];
        const fieldPrefix = `projects::${key}::`;
        const fieldChoiceEntries = Object.entries(itemChoices).filter(([k]) =>
          k.startsWith(fieldPrefix),
        );

        if (local && incoming) {
          const keepId = deps.isIgnoredSeedProject(local) ? incoming.id : local.id;
          if (!wholeChoice && fieldChoiceEntries.length === 0 && input.preMergedPayload && !('projects' in input.choices)) {
            if (preProj) out.push(preProj);
            continue;
          }
          if (wholeChoice) {
            out.push(
              mergeTwoProjectsPreservingMeta(
                wholeChoice === 'local' ? local : incoming,
                wholeChoice === 'local' ? incoming : local,
                deps,
                keepId,
              ),
            );
            continue;
          }
          // Start from preProj (preserving all auto-merged fields!) or section fallback
          const baseObj: PortableProjectSyncEntry = preProj
            ? { ...preProj, id: keepId }
            : mergeTwoProjectsPreservingMeta(
                pickSection('projects') === 'local' ? local : incoming,
                pickSection('projects') === 'local' ? incoming : local,
                deps,
                keepId,
              );

          const applyProjField = (field: string, side: SyncConflictChoiceSide) => {
            const src = side === 'local' ? local : incoming;
            if (field.startsWith('permissions.')) {
              const cap = field.slice('permissions.'.length) as keyof ProjectAccessPermissions;
              const curPerms = normalizeProjectPermissions(
                baseObj.permissions,
                Boolean(baseObj.trustedAutoRelease),
              );
              const srcPerms = normalizeProjectPermissions(
                src.permissions,
                Boolean(src.trustedAutoRelease),
              );
              curPerms[cap] = srcPerms[cap];
              baseObj.permissions = curPerms;
              return;
            }
            if (field.startsWith('crossAccess.')) {
              const sub = field.slice('crossAccess.'.length) as keyof CrossProjectAccessConfig;
              const curCross = normalizeCrossAccessConfig(baseObj.crossAccess);
              const srcCross = normalizeCrossAccessConfig(src.crossAccess);
              (curCross as unknown as Record<string, unknown>)[sub] = srcCross[sub];
              baseObj.crossAccess = curCross;
              return;
            }
            if (field.startsWith('watchConfig.')) {
              const sub = field.slice('watchConfig.'.length) as keyof Omit<ProjectWatchConfig, 'enabled'>;
              const curWatch = normalizePortableWatchConfigForCompare(baseObj.watchConfig);
              const srcWatch = normalizePortableWatchConfigForCompare(src.watchConfig);
              (curWatch as unknown as Record<string, unknown>)[sub] = srcWatch[sub];
              baseObj.watchConfig = deps.stripPortableWatchConfig(curWatch);
              return;
            }
            switch (field) {
              case 'name':
                baseObj.name = src.name;
                break;
              case 'description':
                baseObj.description = src.description;
                break;
              case 'remoteRepo':
                baseObj.remoteRepo = src.remoteRepo;
                break;
              case 'gitConnectionId':
                baseObj.gitConnectionId = src.gitConnectionId;
                break;
              case 'extraRemoteTargets':
                baseObj.extraRemoteTargets = src.extraRemoteTargets;
                break;
              case 'policy':
                baseObj.policy = src.policy;
                break;
              case 'trustedAutoRelease':
                baseObj.trustedAutoRelease = src.trustedAutoRelease;
                break;
              case 'permissions':
                baseObj.permissions = src.permissions
                  ? { ...src.permissions }
                  : normalizeProjectPermissions(undefined, Boolean(src.trustedAutoRelease));
                break;
              case 'crossAccess':
                baseObj.crossAccess = src.crossAccess
                  ? { ...src.crossAccess }
                  : normalizeCrossAccessConfig(undefined);
                break;
              case 'watchConfig':
                baseObj.watchConfig = deps.stripPortableWatchConfig(
                  src.watchConfig ?? createDefaultWatchConfig(),
                );
                break;
              case 'sandboxConfig':
                baseObj.sandboxConfig = src.sandboxConfig ? { ...src.sandboxConfig } : undefined;
                break;
              case 'referenceFolders':
                baseObj.referenceFolders = src.referenceFolders ? [...src.referenceFolders] : undefined;
                break;
            }
          };

          if (fieldChoiceEntries.length > 0) {
            for (const [fullKey, side] of fieldChoiceEntries) {
              const fieldName = fullKey.slice(fieldPrefix.length);
              applyProjField(fieldName, side);
            }
          } else if ('projects' in input.choices) {
            const side = pickSection('projects');
            out.push(
              mergeTwoProjectsPreservingMeta(
                side === 'local' ? local : incoming,
                side === 'local' ? incoming : local,
                deps,
                keepId,
              ),
            );
            continue;
          }

          // Preserve union of both sides' platformPaths and watchDevices
          const withIncomingMeta = mergeTwoProjectsPreservingMeta(baseObj, incoming, deps, keepId);
          out.push(mergeTwoProjectsPreservingMeta(withIncomingMeta, local, deps, keepId));
        } else if (local && !incoming) {
          if (wholeChoice) {
            if (wholeChoice === 'local') out.push(local);
          } else if (input.preMergedPayload && !('projects' in input.choices)) {
            if (preProj) out.push(preProj);
          } else if (pickSection('projects') === 'local') {
            out.push(local);
          }
        } else if (incoming && !local) {
          if (wholeChoice) {
            if (wholeChoice === 'incoming') out.push(incoming);
          } else if (input.preMergedPayload && !('projects' in input.choices)) {
            if (preProj) out.push(preProj);
          } else if (pickSection('projects') === 'incoming') {
            out.push(incoming);
          }
        }
      }
      nextProjects = out;
    }
  }

  // Always preserve union of platformPaths & chronological history
  const mergedPlatformPaths = deps.mergePlatformPathsUnion(
    input.incomingPayload.platformPaths,
    input.localPayload.platformPaths,
    input.targetPlatform,
  );
  mergedSettings.platformPaths = mergedPlatformPaths;

  const mergedHistory = deps.mergeHistories(
    input.localPayload.changeHistory,
    input.incomingPayload.changeHistory,
  );

  // Silence unused helper warning if no itemChoices were passed
  void hasItemChoices;
  void pickItem;

  return {
    format: 'mwai-settings-v2',
    exportedAt: input.incomingPayload.exportedAt || new Date().toISOString(),
    appVersion: input.incomingPayload.appVersion || input.localPayload.appVersion,
    sourcePlatform: input.incomingPayload.sourcePlatform,
    exportedByDevice: input.incomingPayload.exportedByDevice,
    platformPaths: mergedPlatformPaths,
    changeHistory: mergedHistory,
    settings: mergedSettings,
    providers: nextProviders,
    mcpServers: nextMcp,
    slashCommands: nextCommands,
    selfLearningRules: nextRules,
    ...(nextProjects ? { projects: nextProjects } : {}),
  };
}
