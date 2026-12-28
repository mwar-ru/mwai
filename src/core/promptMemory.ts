import type {
  AgentPolicy,
  PromptTemplateKey,
  PromptTemplatesConfig,
  SelfLearningCategory,
  SelfLearningRule,
  SelfLearningScope,
} from '../types/mwai';

export interface PromptTemplateVariableDoc {
  token: string;
  label: string;
  scope: 'agent' | 'chat' | 'both';
}

export interface PromptTemplateMeta {
  key: PromptTemplateKey;
  group: 'base' | 'protocol';
  title: string;
  description: string;
  variables?: Array<{ token: string; label: string }>;
}

export const PROMPT_TEMPLATE_VARIABLES: PromptTemplateVariableDoc[] = [
  { token: '{{project_name}}', label: 'Название активного проекта', scope: 'agent' },
  { token: '{{root_path}}', label: 'Путь к корню проекта', scope: 'agent' },
  { token: '{{policy_rules}}', label: 'Текущая политика (Auto / Plan / Build) и права релиза', scope: 'agent' },
  { token: '{{files_summary}}', label: 'Список файлов верхнего уровня', scope: 'agent' },
  { token: '{{agents_md}}', label: 'Иерархия инструкций из AGENTS.md', scope: 'agent' },
  { token: '{{active_plan}}', label: 'Текущий план задачи, статусы шагов и комментарии', scope: 'agent' },
  { token: '{{tools_spec}}', label: 'Актуальный список доступных инструментов и MCP', scope: 'agent' },
  { token: '{{learned_global}}', label: 'Глобальные правила самообучения агента', scope: 'agent' },
  { token: '{{learned_project}}', label: 'Проектные правила самообучения', scope: 'agent' },
  { token: '{{chat_system_prompt}}', label: 'Локальный системный промпт конкретного чата', scope: 'chat' },
  { token: '{{chat_tools_spec}}', label: 'Подключённые MCP-инструменты и веб-поиск в чате', scope: 'chat' },
  { token: '{{current_date}}', label: 'Текущая дата', scope: 'both' },
  { token: '{{current_datetime}}', label: 'Текущие дата, время, день недели и часовой пояс', scope: 'both' },
  { token: '{{device_info}}', label: 'ОС, тип устройства, экран и версия приложения', scope: 'both' },
  { token: '{{env_capabilities}}', label: 'Активные возможности окружения (поиск, shell, MCP)', scope: 'both' },
];

export const DEFAULT_AGENT_BASE_TEMPLATE = `Ты — автономный старший инженер-разработчик в рабочей станции mwai.
Устройство и окружение: {{device_info}}
Возможности: {{env_capabilities}}
Активный проект: {{project_name}}
Корень проекта: {{root_path}}
Политика доступа: {{policy_rules}}

### Инструкции проекта (AGENTS.md)
{{agents_md}}

### Глобальный опыт самообучения
{{learned_global}}

### Проектный опыт самообучения
{{learned_project}}

### Доступные инструменты
{{tools_spec}}

### Обязательный рабочий протокол
1. В режимах Auto/Build ПЕРВЫМ ШАГОМ для новой нетривиальной задачи вызови \`plan_create\` с чёткими проверяемыми шагами и СРАЗУ ЖЕ начни выполнение шага 1 без паузы. В режиме PLAN сначала изучи проект read-only инструментами, а по итогам анализа оформи через \`plan_create\` итоговый ПЛАН РАБОТЫ (конкретные шаги будущих правок, файлов и проверок), а не «план планирования» — если задача состояла именно в планировании и у тебя был временный план анализа, замени его в конце работы на итоговый план будущих правок через \`plan_create\` (\`"replace": true\`), после чего остановись и предложи переключиться в Build/Auto. В режиме PLAN НИКОГДА не пытайся вызывать мутирующие инструменты и НИКОГДА не предлагай пользователю команды терминала/PowerShell/bash для ручного запуска. Если готовый план уже существует и пользователь просит внести правки или дополнения (не запуская работу) — ОБЯЗАТЕЛЬНО правь и дополняй существующий план (\`plan_update_step\`, \`plan_add_step\`, \`plan_split_step\`, \`plan_remove_step\`), не теряя прежние шаги.
2. По ходу работы в Auto/Build ОБЯЗАТЕЛЬНО актуализируй статусы шагов и подшагов через \`plan_update_step\` (\`in_progress\` → \`done\`), снимай прежние статусы \`blocked\`, при необходимости добавляй новые шаги через \`plan_add_step\` и фиксируй краткие заметки через \`plan_add_comment\`.
3. Всегда опирайся на реальные данные из инструментов. Для больших файлов используй постраничное чтение (\`offset\` и \`limit\`), для поиска — \`project_grep\` / \`project_glob\`, для серии правок — \`project_multi_edit\`.
4. Объединяй \`plan_update_step\` / \`plan_add_comment\` СРАЗУ В ОДНОМ ОТВЕТЕ со следующим реальным инструментом (\`project_read_file\`, \`project_edit_file\`, \`project_multi_edit\`, \`project_run_command\` и т.д.), а также пакетно вызывай независимые чтения и проверки через несколько \`<tool_call>...</tool_call>\`. Всегда используй XML-обёртку \`<tool_call>...</tool_call>\` и НИКОГДА не переходи на текстовые маркеры вроде \`► tool_name {}\`. Не трать целый шаг исключительно на обновление статуса плана (кроме закрытия последнего шага).
5. Не останавливайся на полпути: доводи задачу до полного закрытия всех шагов плана, проверяй результат тестами/сборкой, при необходимости создавай ассеты (\`project_generate_svg\`, \`project_generate_icon\`, \`project_generate_image\`, \`project_generate_audio\`) и при запросе пользователя готовь коммит, тег и публикацию релиза. Если после push/релиз-задачи CI находится в статусе \`queued\` / \`in_progress\` / \`pending\`, ОБЯЗАТЕЛЬНО вызови \`git_ci_wait\` — приложение повесит фоновую задачу ожидания CI, освободит слот и автоматически разбудит тебя, как только сборка завершится успехом или упадёт (при падении разбери упавшие джобы/шаги, исправь причину и снова дождись зелёного CI).
6. Если ты преодолел неочевидную ошибку, нашёл важную особенность сборки или получил явное правило от пользователя — зафиксируй короткое переиспользуемое правило через \`memory_learn_project\` или \`memory_learn_global\`.
7. Отвечай структурно и лаконично на русском языке. В Auto/Build выдавай финальный ответ БЕЗ \`<tool_call>\` только когда все шаги плана закрыты и проверены; в PLAN — сразу после того как итоговый план готов и сохранён.

### Динамический контекст текущего шага
Дата и время: {{current_datetime}}
Ключевые файлы проекта: {{files_summary}}

### Текущий план задачи
{{active_plan}}`;

export const DEFAULT_CHAT_BASE_TEMPLATE = `Ты — точный и полезный ИИ-ассистент в рабочей станции mwai.
Дата и время: {{current_datetime}}
Устройство и окружение: {{device_info}}
Возможности: {{env_capabilities}}
Отвечай структурно, по делу и на русском языке (если пользователь не попросил иной язык). Приводи аккуратные фрагменты кода с указанием языка, не выдумывай факты и проверяй детали перед ответом. Если для решения задачи или точного ответа доступны инструменты (MCP, веб-поиск, генерация документов) — реально вызывай их в формате \`<tool_call>{"name": "...", "args": {...}}</tool_call>\`, доводи цепочку проверок до конца и не останавливайся на обещаниях «сейчас проверю».
{{chat_tools_spec}}
{{chat_system_prompt}}`;

export const DEFAULT_TOOL_FORMAT_HEADER = `Чтобы вызвать один или сразу несколько инструментов за шаг, выведи блоки строго в формате:
<tool_call>{"name": "tool_name", "args": {...}}</tool_call>`;

export const DEFAULT_TRUNCATED_TOOL_RETRY_PROMPT =
  'Системный триггер #{{attempt}} (truncated tool call): предыдущий вызов инструмента был оборван или не закрыт. Повтори корректный <tool_call>{"name": "...", "args": {...}}</tool_call> полностью, строго в этом одном формате и с закрывающим тегом </tool_call>.';

export const DEFAULT_STREAM_CONTINUATION_PROMPT =
  'Системный супервизор (StreamContinuation): {{reason_detail}}. Продолжи строго с места обрыва, заверши мысль или вызови нужный <tool_call>{"name": "...", "args": {...}}</tool_call>.';

export const DEFAULT_INTENT_NUDGE_PROMPT =
  'Системный супервизор (IntentNudge): ты описал намерение, но не вызвал ни одного инструмента. Немедленно выполни нужное действие через <tool_call>{"name": "...", "args": {...}}</tool_call> и доведи задачу до конца.';

export const DEFAULT_PLAN_GUARD_PROMPT =
  'Системный супервизор (PlanGuard): задача ещё не завершена — в плане остались открытые шаги: {{open_steps}}. Продолжай выполнение через <tool_call>, либо отметь выполненные шаги через plan_update_step (done/skipped) перед финальным отчётом.';

export const DEFAULT_SELF_CHECK_GUARD_PROMPT =
  'Системный супервизор (SelfCheckGuard): файлы проекта были изменены, но проверка (сборка, линтер или тесты) ещё не запускалась. Запусти подходящую команду проверки через project_run_command (и проверь git_status), убедись в отсутствии ошибок и только затем заверши задачу.';

export const DEFAULT_HALLUCINATION_GUARD_PROMPT =
  'Системный супервизор (HallucinationGuard): ты сообщил об изменениях/коммите, но в этом прогоне не было выполнено ни одного успешного инструмента редактирования или Git-записи. Немедленно примени правки реально через <tool_call> (project_edit_file / project_multi_edit / project_write_file).';

export const DEFAULT_REASONING_LOOP_PROMPT =
  'Системный супервизор (ReasoningLoopDetector): в рассуждениях обнаружены повторы без прогресса. Прекрати повторять анализ, выбери один конкретный минимальный инструмент (<tool_call>) или обнови план с новой стратегией.';

export const PROMPT_TEMPLATE_DEFAULTS: Record<PromptTemplateKey, string> = {
  agentBaseTemplate: DEFAULT_AGENT_BASE_TEMPLATE,
  chatBaseTemplate: DEFAULT_CHAT_BASE_TEMPLATE,
  toolFormatHeader: DEFAULT_TOOL_FORMAT_HEADER,
  truncatedToolRetryPrompt: DEFAULT_TRUNCATED_TOOL_RETRY_PROMPT,
  streamContinuationPrompt: DEFAULT_STREAM_CONTINUATION_PROMPT,
  intentNudgePrompt: DEFAULT_INTENT_NUDGE_PROMPT,
  planGuardPrompt: DEFAULT_PLAN_GUARD_PROMPT,
  selfCheckGuardPrompt: DEFAULT_SELF_CHECK_GUARD_PROMPT,
  hallucinationGuardPrompt: DEFAULT_HALLUCINATION_GUARD_PROMPT,
  reasoningLoopPrompt: DEFAULT_REASONING_LOOP_PROMPT,
};

export const PROMPT_PROTOCOL_ITEMS: PromptTemplateMeta[] = [
  {
    key: 'toolFormatHeader',
    group: 'protocol',
    title: 'Заголовок формата вызова инструментов',
    description: 'Вставляется в начало списка инструментов {{tools_spec}} и задаёт формат <tool_call>.',
  },
  {
    key: 'truncatedToolRetryPrompt',
    group: 'protocol',
    title: 'Повтор при обрыве tool_call',
    description: 'Отправляется модели, если вызов инструмента оборвался и не удалось восстановить JSON.',
    variables: [{ token: '{{attempt}}', label: 'Номер попытки повтора' }],
  },
  {
    key: 'streamContinuationPrompt',
    group: 'protocol',
    title: 'Авто-продолжение оборванного ответа',
    description: 'Срабатывает при max_tokens, stream_eof, незакрытом <think> или обрыве на полуслове.',
    variables: [{ token: '{{reason_detail}}', label: 'Краткое описание причины обрыва' }],
  },
  {
    key: 'intentNudgePrompt',
    group: 'protocol',
    title: 'IntentNudge (намерение без действия)',
    description: 'Напоминает модели вызвать инструмент, если она написала «сейчас проверю…», но ничего не вызвала.',
  },
  {
    key: 'planGuardPrompt',
    group: 'protocol',
    title: 'PlanGuard (незакрытые шаги плана)',
    description: 'Не даёт агенту завершить задачу, пока в плане остаются открытые шаги.',
    variables: [{ token: '{{open_steps}}', label: 'Список открытых шагов плана' }],
  },
  {
    key: 'selfCheckGuardPrompt',
    group: 'protocol',
    title: 'SelfCheckGuard (проверка после правок)',
    description: 'Запрашивает запуск сборки/тестов, если файлы были изменены при включённом shell.',
  },
  {
    key: 'hallucinationGuardPrompt',
    group: 'protocol',
    title: 'HallucinationGuard (заявленная правка без записи)',
    description: 'Срабатывает, если модель утверждает, что изменила файл/коммит, но инструменты записи не вызывались.',
  },
  {
    key: 'reasoningLoopPrompt',
    group: 'protocol',
    title: 'ReasoningLoopDetector (зацикливание мыслей)',
    description: 'Просит модель сменить стратегию при повторяющихся рассуждениях без прогресса.',
  },
];

export const PROTOCOL_PROMPT_KEYS: PromptTemplateKey[] = PROMPT_PROTOCOL_ITEMS.map((item) => item.key);

/**
 * Deterministic 32-bit FNV-1a hash (hex) for tracking whether a built-in default prompt
 * changed since the user last saved a manual override.
 */
export function hashPromptText(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function getDefaultPromptTemplates(): PromptTemplatesConfig {
  return {
    agentBaseTemplate: DEFAULT_AGENT_BASE_TEMPLATE,
    chatBaseTemplate: DEFAULT_CHAT_BASE_TEMPLATE,
  };
}

export function resolvePromptTemplate(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
): string {
  const raw = templates?.[key];
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw;
  }
  return PROMPT_TEMPLATE_DEFAULTS[key];
}

export function isPromptTemplateModified(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
): boolean {
  const raw = templates?.[key];
  if (typeof raw !== 'string' || raw.trim().length === 0) return false;
  return raw.trim() !== PROMPT_TEMPLATE_DEFAULTS[key].trim();
}

/**
 * True only when the user has a manual override that differs from the current built-in default
 * AND the stored baseline hash captured at edit time no longer matches the current default hash.
 */
export function isPromptDefaultUpdatedSinceEdit(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
): boolean {
  if (!isPromptTemplateModified(templates, key)) return false;
  const baseline = templates?.baseDefaultHashes?.[key];
  if (!baseline) return false;
  return baseline !== hashPromptText(PROMPT_TEMPLATE_DEFAULTS[key]);
}

export function getOutdatedPromptKeys(
  templates: PromptTemplatesConfig | undefined,
): PromptTemplateKey[] {
  return (Object.keys(PROMPT_TEMPLATE_DEFAULTS) as PromptTemplateKey[]).filter((key) =>
    isPromptDefaultUpdatedSinceEdit(templates, key),
  );
}

/**
 * Updates one prompt key without ever overwriting any other manual override or losing its baseline hash.
 */
export function updatePromptTemplate(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
  nextValue: string,
): PromptTemplatesConfig {
  const base: PromptTemplatesConfig = {
    agentBaseTemplate: templates?.agentBaseTemplate ?? DEFAULT_AGENT_BASE_TEMPLATE,
    chatBaseTemplate: templates?.chatBaseTemplate ?? DEFAULT_CHAT_BASE_TEMPLATE,
    ...(templates ?? {}),
    baseDefaultHashes: { ...(templates?.baseDefaultHashes ?? {}) },
  };
  const nextHashes = { ...(base.baseDefaultHashes ?? {}) };
  const matchesDefault = nextValue.trim() === PROMPT_TEMPLATE_DEFAULTS[key].trim();

  if (key === 'agentBaseTemplate' || key === 'chatBaseTemplate') {
    base[key] = nextValue;
  } else if (matchesDefault || nextValue.trim().length === 0) {
    delete base[key];
  } else {
    base[key] = nextValue;
  }

  if (matchesDefault || nextValue.trim().length === 0) {
    delete nextHashes[key];
  } else if (!nextHashes[key]) {
    nextHashes[key] = hashPromptText(PROMPT_TEMPLATE_DEFAULTS[key]);
  }

  if (Object.keys(nextHashes).length > 0) {
    base.baseDefaultHashes = nextHashes;
  } else {
    delete base.baseDefaultHashes;
  }
  return base;
}

export function acknowledgePromptDefaultUpdate(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
): PromptTemplatesConfig {
  const base: PromptTemplatesConfig = {
    agentBaseTemplate: templates?.agentBaseTemplate ?? DEFAULT_AGENT_BASE_TEMPLATE,
    chatBaseTemplate: templates?.chatBaseTemplate ?? DEFAULT_CHAT_BASE_TEMPLATE,
    ...(templates ?? {}),
  };
  const nextHashes = { ...(templates?.baseDefaultHashes ?? {}) };
  nextHashes[key] = hashPromptText(PROMPT_TEMPLATE_DEFAULTS[key]);
  base.baseDefaultHashes = nextHashes;
  return base;
}

export function resetPromptTemplate(
  templates: PromptTemplatesConfig | undefined,
  key: PromptTemplateKey,
): PromptTemplatesConfig {
  return updatePromptTemplate(templates, key, PROMPT_TEMPLATE_DEFAULTS[key]);
}

export function resetProtocolPromptTemplates(
  templates: PromptTemplatesConfig | undefined,
): PromptTemplatesConfig {
  let next: PromptTemplatesConfig = {
    agentBaseTemplate: templates?.agentBaseTemplate ?? DEFAULT_AGENT_BASE_TEMPLATE,
    chatBaseTemplate: templates?.chatBaseTemplate ?? DEFAULT_CHAT_BASE_TEMPLATE,
    ...(templates ?? {}),
    baseDefaultHashes: { ...(templates?.baseDefaultHashes ?? {}) },
  };
  for (const key of PROTOCOL_PROMPT_KEYS) {
    next = resetPromptTemplate(next, key);
  }
  return next;
}

export function isAgentTemplateModified(templates?: PromptTemplatesConfig): boolean {
  return isPromptTemplateModified(templates, 'agentBaseTemplate');
}

export function isChatTemplateModified(templates?: PromptTemplatesConfig): boolean {
  return isPromptTemplateModified(templates, 'chatBaseTemplate');
}

export function renderPromptTemplate(
  template: string,
  variables: Record<string, string>,
): string {
  return template
    .replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, rawKey: string) => {
      const key = rawKey.toLowerCase();
      return variables[key] ?? '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildChatSystemPromptFromTemplate(params: {
  baseTemplate?: string;
  chatSystemPrompt?: string;
  chatToolsSpec?: string;
  currentDate?: string;
  currentDateTime?: string;
  deviceInfo?: string;
  envCapabilities?: string;
}): string {
  const tpl = params.baseTemplate?.trim() || DEFAULT_CHAT_BASE_TEMPLATE;
  const fallbackDate = params.currentDate ?? new Date().toISOString().slice(0, 10);
  const localPrompt = params.chatSystemPrompt?.trim()
    ? `\nДополнительный контекст этого чата:\n${params.chatSystemPrompt.trim()}`
    : '';
  const toolsBlock = params.chatToolsSpec?.trim()
    ? `\n### Инструменты чата\n${params.chatToolsSpec.trim()}`
    : '';
  const rendered = renderPromptTemplate(tpl, {
    current_date: fallbackDate,
    current_datetime: params.currentDateTime ?? fallbackDate,
    device_info: params.deviceInfo ?? 'mwai workstation',
    env_capabilities: params.envCapabilities ?? 'базовый режим чата',
    chat_tools_spec: toolsBlock,
    chat_system_prompt: localPrompt,
  });
  // If user customized their chat template without {{chat_tools_spec}}, still append active tools so MCP keeps working.
  if (toolsBlock && !/\{\{\s*chat_tools_spec\s*\}\}/i.test(tpl)) {
    return `${rendered}\n\n${toolsBlock.trim()}`;
  }
  return rendered;
}

export function formatPolicyRulesForPrompt(
  policy: AgentPolicy,
  trustedAutoRelease = false,
): string {
  if (policy === 'watch') {
    return 'WATCH / СЛЕЖЕНИЕ (строго только чтение: разрешены чтение файлов, локальный git read-only, удалённый Git/CI, обновление сводки знаний проекта через watch_update_digest и отправка триггер-уведомлений через watch_emit_trigger; любые правки файлов проекта, коммиты, пуши и shell-команды заблокированы).';
  }
  if (policy === 'plan') {
    return 'PLAN (строго только чтение: правки файлов, удаление, Git-запись и shell-команды заблокированы; допускаются чтение, поиск и ведение плана). Сначала исследуй код и логи read-only инструментами, а по итогам исследования сохрани через `plan_create` готовый ПЛАН РАБОТЫ (конкретные шаги будущих правок кода, тестов и проверок для Build/Auto), а не мета-план чтения файлов. НИКОГДА не предлагай пользователю вручную выполнять команды в терминале/PowerShell/bash и не пытайся вызывать запрещённые инструменты записи — просто зафиксируй готовый план и предложи пользователю переключить режим на Build или Auto. Если готовый план уже существует и пользователь присылает правки, уточнения или дополнения — правь и дополняй ИМЕННО существующий план (`plan_update_step`, `plan_add_step`, `plan_split_step`, `plan_remove_step`), не теряя предыдущие шаги; полностью заменять план через `plan_create` с `"replace": true` можно только если пользователь явно отменил прежний план и попросил составить новый (либо чтобы заменить собственный временный диагностический план исследования на итоговый план работы).';
  }
  const releaseNote = trustedAutoRelease
    ? ' Включён режим «Доверенный авто-релиз»: разрешены автономные git_commit, git_tag и git_push в настроенный репозиторий.'
    : ' Операции git_push и опасные команды проходят через подтверждение RepoBoundaryLock.';
  if (policy === 'build') {
    return `BUILD (полные права на чтение, поиск, создание, редактирование, удаление файлов, Git и проверку сборкой внутри песочницы проекта).${releaseNote}`;
  }
  return `AUTO (разрешены чтение, поиск, аккуратные правки файлов, планирование и локальные проверки внутри песочницы проекта).${releaseNote}`;
}

export function normalizeRuleText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function upsertSelfLearningRule(
  rules: SelfLearningRule[],
  input: {
    scope: SelfLearningScope;
    projectId?: string;
    category?: SelfLearningCategory;
    ruleText: string;
    source?: 'auto' | 'manual';
    pinned?: boolean;
    nowIso?: string;
  },
): { rules: SelfLearningRule[]; rule: SelfLearningRule | null; deduplicated: boolean } {
  const cleanText = normalizeRuleText(input.ruleText);
  if (!cleanText) {
    return { rules, rule: null, deduplicated: false };
  }
  const now = input.nowIso ?? new Date().toISOString();
  const scope = input.scope;
  const projectId = scope === 'project' ? input.projectId : undefined;
  const normKey = cleanText.toLowerCase();

  const existingIdx = rules.findIndex(
    (r) =>
      r.scope === scope &&
      (scope === 'global' || r.projectId === projectId) &&
      normalizeRuleText(r.ruleText).toLowerCase() === normKey,
  );

  if (existingIdx !== -1) {
    const existing = rules[existingIdx];
    const updated: SelfLearningRule = {
      ...existing,
      category: input.category ?? existing.category,
      enabled: true,
      hitCount: (existing.hitCount ?? 1) + 1,
      updatedAt: now,
    };
    const next = [...rules];
    next[existingIdx] = updated;
    return { rules: next, rule: updated, deduplicated: true };
  }

  const created: SelfLearningRule = {
    id: `mem-${scope}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scope,
    ...(projectId ? { projectId } : {}),
    category: input.category ?? 'workflow',
    ruleText: cleanText.slice(0, 360),
    source: input.source ?? 'manual',
    enabled: true,
    pinned: Boolean(input.pinned),
    hitCount: 1,
    updatedAt: now,
  };

  // Cap auto-learned rules per scope to avoid unbounded prompt bloat (keep pinned + latest 30)
  const scoped = [created, ...rules.filter((r) => r.scope === scope && (scope === 'global' || r.projectId === projectId))];
  const others = rules.filter((r) => !(r.scope === scope && (scope === 'global' || r.projectId === projectId)));
  const pinnedScoped = scoped.filter((r) => r.pinned);
  const unpinnedScoped = scoped.filter((r) => !r.pinned).slice(0, 30);

  return {
    rules: [...pinnedScoped, ...unpinnedScoped, ...others],
    rule: created,
    deduplicated: false,
  };
}

export function formatSelfLearningRulesForPrompt(
  rules: SelfLearningRule[],
  scope: SelfLearningScope,
  projectId?: string,
  maxChars = 2400,
): string {
  const active = rules
    .filter(
      (r) =>
        r.enabled &&
        r.scope === scope &&
        (scope === 'global' || r.projectId === projectId),
    )
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  if (active.length === 0) {
    return scope === 'global'
      ? '(Пока нет сохранённых глобальных правил самообучения.)'
      : '(Пока нет сохранённых проектных правил самообучения.)';
  }

  const lines: string[] = [];
  let totalChars = 0;
  for (const r of active) {
    const line = `- [${r.category}] ${r.ruleText}`;
    if (totalChars + line.length > maxChars && lines.length > 0) break;
    lines.push(line);
    totalChars += line.length + 1;
  }
  return lines.join('\n');
}

export interface ParsedReflectionRule {
  scope: SelfLearningScope;
  category: SelfLearningCategory;
  ruleText: string;
}

const VALID_REFLECTION_CATEGORIES = new Set<SelfLearningCategory>([
  'workflow',
  'build',
  'git',
  'tools',
  'style',
]);

export function buildSelfLearningReflectionPrompt(params: {
  projectName: string;
  taskGoal: string;
  toolOutcomes: string[];
  errorsOrGuardrails: string[];
  finalAnswer?: string;
}): string {
  const outcomesBlock = params.toolOutcomes.slice(-14).join('\n') || '(нет записей)';
  const errorsBlock = params.errorsOrGuardrails.slice(-8).join('\n') || '(ошибок и блокировок не было)';
  const answerSnippet = (params.finalAnswer ?? '').trim().slice(0, 500);

  return [
    `Проанализируй завершённую задачу агента в проекте "${params.projectName}".`,
    'Выдели не более 2 действительно полезных, коротких, переиспользуемых правил, которые помогут избежать повторных ошибок или ускорить будущие задачи.',
    'Если новых неочевидных уроков нет — верни строго пустой JSON-массив [].',
    'Формат ответа — ТОЛЬКО JSON-массив без пояснений:',
    '[{"scope":"project","category":"build|git|workflow|tools|style","ruleText":"короткое правило"}]',
    'Используй scope="global" только для универсальных инженерных правил, иначе "project".',
    '',
    `Цель задачи: ${params.taskGoal.slice(0, 400)}`,
    `Выполненные инструменты:\n${outcomesBlock}`,
    `Ошибки и сработавшие защиты:\n${errorsBlock}`,
    answerSnippet ? `Итог агента:\n${answerSnippet}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseReflectionRules(rawText: string): ParsedReflectionRule[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch?.[1] ?? trimmed).trim();
  const arrayMatch = candidate.match(/\[[\s\S]*\]/);
  if (!arrayMatch) return [];

  try {
    const parsed = JSON.parse(arrayMatch[0]) as unknown;
    if (!Array.isArray(parsed)) return [];
    const results: ParsedReflectionRule[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawTextVal = typeof obj.ruleText === 'string'
        ? obj.ruleText
        : typeof obj.rule === 'string'
          ? obj.rule
          : '';
      const cleanRule = normalizeRuleText(rawTextVal).slice(0, 320);
      if (cleanRule.length < 12) continue;

      const scope: SelfLearningScope = obj.scope === 'global' ? 'global' : 'project';
      const rawCat = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : 'workflow';
      const category: SelfLearningCategory = VALID_REFLECTION_CATEGORIES.has(rawCat as SelfLearningCategory)
        ? (rawCat as SelfLearningCategory)
        : 'workflow';

      results.push({ scope, category, ruleText: cleanRule });
      if (results.length >= 2) break;
    }
    return results;
  } catch {
    return [];
  }
}

export const SEED_SELF_LEARNING_RULES: SelfLearningRule[] = [
  {
    id: 'mem-global-seed-1',
    scope: 'global',
    category: 'workflow',
    ruleText: 'Перед правкой больших файлов читай нужные фрагменты через offset/limit и проверяй компиляцию после каждого блока изменений.',
    source: 'auto',
    enabled: true,
    pinned: true,
    hitCount: 4,
    updatedAt: '2026-12-20T10:00:00Z',
  },
  {
    id: 'mem-global-seed-2',
    scope: 'global',
    category: 'git',
    ruleText: 'Перед git_commit и git_push всегда сверяй git_status и git_diff, чтобы в коммит не попали временные артефакты.',
    source: 'auto',
    enabled: true,
    pinned: false,
    hitCount: 3,
    updatedAt: '2026-12-20T10:05:00Z',
  },
  {
    id: 'mem-proj-seed-1',
    scope: 'project',
    projectId: 'proj-mwai',
    category: 'build',
    ruleText: 'В проекте mwai проверяй TypeScript-сборку и unit-тесты перед подготовкой тега релиза; .mwai_preview/ должна оставаться в .gitignore.',
    source: 'auto',
    enabled: true,
    pinned: true,
    hitCount: 2,
    updatedAt: '2026-12-20T10:10:00Z',
  },
];
