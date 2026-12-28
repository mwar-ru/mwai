import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  Check,
  Eye,
  EyeOff,
  FileCode2,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  McpRuleItem,
  McpRuleKind,
  McpServerConfig,
  PromptTemplateKey,
  PromptTemplatesConfig,
  SelfLearningCategory,
  SelfLearningRule,
  SelfLearningScope,
} from '../../types/mwai';
import type { McpProbeResult } from '../../core/mcpSlash';
import { normalizeMcpRules } from '../../core/mcpRules';
import { McpRulesEditor } from './McpRulesEditor';
import {
  acknowledgePromptDefaultUpdate,
  isPromptDefaultUpdatedSinceEdit,
  isPromptTemplateModified,
  PROMPT_PROTOCOL_ITEMS,
  PROMPT_TEMPLATE_DEFAULTS,
  PROMPT_TEMPLATE_VARIABLES,
  PROTOCOL_PROMPT_KEYS,
  renderPromptTemplate,
  resetPromptTemplate,
  resetProtocolPromptTemplates,
  resolvePromptTemplate,
  updatePromptTemplate,
} from '../../core/promptMemory';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { TemplateVariablesPicker } from '../ui/TemplateVariablesPicker';

interface PromptMemoryPanelProps {
  promptTemplates?: PromptTemplatesConfig;
  autoSelfLearn: boolean;
  selfLearningRules: SelfLearningRule[];
  activeProjectId?: string;
  activeProjectName?: string;
  onUpdatePromptTemplates: (next: PromptTemplatesConfig) => void;
  onToggleAutoSelfLearn: (enabled: boolean) => void;
  onAddRule: (rule: {
    scope: SelfLearningScope;
    projectId?: string;
    category: SelfLearningCategory;
    ruleText: string;
  }) => void;
  onUpdateRule: (ruleId: string, patch: Partial<SelfLearningRule>) => void;
  onDeleteRule: (ruleId: string) => void;
  mcpServers?: McpServerConfig[];
  mcpProbes?: Record<string, McpProbeResult>;
  onToggleMcpAutoLearn?: (mcpId: string, enabled: boolean) => void;
  onAddMcpRule?: (
    mcpId: string,
    input: {
      title: string;
      content: string;
      kind: McpRuleKind;
      toolName?: string;
      pinned?: boolean;
      source?: 'auto' | 'manual';
    },
  ) => void;
  onUpdateMcpRule?: (
    mcpId: string,
    ruleId: string,
    patch: Partial<Pick<McpRuleItem, 'title' | 'content' | 'kind' | 'enabled' | 'pinned' | 'toolName'>>,
  ) => void;
  onDeleteMcpRule?: (mcpId: string, ruleId: string) => void;
  resetKey?: string;
}

const CATEGORY_LABELS: Record<SelfLearningCategory, string> = {
  workflow: 'Процесс',
  build: 'Сборка и тесты',
  git: 'Git и релиз',
  tools: 'Инструменты',
  style: 'Стиль кода',
};

export function PromptMemoryPanel({
  promptTemplates,
  autoSelfLearn,
  selfLearningRules,
  activeProjectId,
  activeProjectName,
  onUpdatePromptTemplates,
  onToggleAutoSelfLearn,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
  mcpServers = [],
  mcpProbes = {},
  onToggleMcpAutoLearn,
  onAddMcpRule,
  onUpdateMcpRule,
  onDeleteMcpRule,
  resetKey,
}: PromptMemoryPanelProps) {
  const [subTab, setSubTab] = useState<'templates' | 'memory' | 'mcp_rules'>('templates');
  const [selectedMcpId, setSelectedMcpId] = useState<string>(() => mcpServers[0]?.id ?? '');
  const [templateKind, setTemplateKind] = useState<'agent' | 'chat' | 'protocol'>('agent');
  const [selectedProtocolKey, setSelectedProtocolKey] =
    useState<PromptTemplateKey>('toolFormatHeader');
  const [showPreview, setShowPreview] = useState(false);
  const [showDefaultSource, setShowDefaultSource] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const protocolTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Self-learning filters & form state
  const [scopeFilter, setScopeFilter] = useState<'all' | 'global' | 'project'>('all');
  const [newScope, setNewScope] = useState<SelfLearningScope>('global');
  const [newCategory, setNewCategory] = useState<SelfLearningCategory>('workflow');
  const [newRuleText, setNewRuleText] = useState('');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleDraft, setEditingRuleDraft] = useState('');

  const totalMcpRulesCount = useMemo(
    () => mcpServers.reduce((acc, s) => acc + normalizeMcpRules(s.rules).length, 0),
    [mcpServers],
  );
  const selectedMcpServer = useMemo(
    () => mcpServers.find((s) => s.id === selectedMcpId) ?? mcpServers[0] ?? null,
    [mcpServers, selectedMcpId],
  );

  const activeBaseKey: PromptTemplateKey =
    templateKind === 'chat' ? 'chatBaseTemplate' : 'agentBaseTemplate';
  const activeKey: PromptTemplateKey =
    templateKind === 'protocol' ? selectedProtocolKey : activeBaseKey;

  const activeTemplateValue = resolvePromptTemplate(promptTemplates, activeKey);
  const defaultTemplateValue = PROMPT_TEMPLATE_DEFAULTS[activeKey];
  const isModified = isPromptTemplateModified(promptTemplates, activeKey);
  const isDefaultOutdated = isPromptDefaultUpdatedSinceEdit(promptTemplates, activeKey);

  const modifiedProtocolCount = PROTOCOL_PROMPT_KEYS.filter((k) =>
    isPromptTemplateModified(promptTemplates, k),
  ).length;
  const outdatedProtocolCount = PROTOCOL_PROMPT_KEYS.filter((k) =>
    isPromptDefaultUpdatedSinceEdit(promptTemplates, k),
  ).length;
  const agentOutdated = isPromptDefaultUpdatedSinceEdit(promptTemplates, 'agentBaseTemplate');
  const chatOutdated = isPromptDefaultUpdatedSinceEdit(promptTemplates, 'chatBaseTemplate');
  const activeProtocolMeta =
    PROMPT_PROTOCOL_ITEMS.find((item) => item.key === selectedProtocolKey) ??
    PROMPT_PROTOCOL_ITEMS[0];

  const handleChangeTemplate = (value: string, key: PromptTemplateKey = activeKey) => {
    onUpdatePromptTemplates(updatePromptTemplate(promptTemplates, key, value));
  };

  const handleResetTemplate = (key: PromptTemplateKey = activeKey) => {
    onUpdatePromptTemplates(resetPromptTemplate(promptTemplates, key));
  };

  const handleAcknowledgeOutdated = (key: PromptTemplateKey = activeKey) => {
    onUpdatePromptTemplates(acknowledgePromptDefaultUpdate(promptTemplates, key));
  };

  const handleResetAllProtocol = () => {
    onUpdatePromptTemplates(resetProtocolPromptTemplates(promptTemplates));
  };

  const handleInsertVariable = (token: string, useProtocol = false) => {
    const el = useProtocol ? protocolTextareaRef.current : textareaRef.current;
    const current = resolvePromptTemplate(promptTemplates, activeKey);
    if (!el) {
      handleChangeTemplate(`${current}\n${token}`, activeKey);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? start;
    const next = current.slice(0, start) + token + current.slice(end);
    handleChangeTemplate(next, activeKey);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const previewText = useMemo(() => {
    if (!showPreview || templateKind === 'protocol') return '';
    return renderPromptTemplate(activeTemplateValue, {
      project_name: activeProjectName || 'mwai',
      root_path: '/workspace/project',
      policy_rules: 'AUTO: можно редактировать файлы, коммитить и пушить (с учётом доверия).',
      files_summary: 'src/App.tsx, src-tauri/src/lib.rs, package.json',
      agents_md: 'Подключены правила из AGENTS.md (иерархия корня и подпапок).',
      active_plan: 'Активный план: 2/4 шагов выполнено.',
      learned_global:
        selfLearningRules
          .filter((r) => r.enabled && r.scope === 'global')
          .slice(0, 4)
          .map((r) => `- ${r.ruleText}`)
          .join('\n') || '(пока нет записей)',
      learned_project:
        selfLearningRules
          .filter(
            (r) =>
              r.enabled &&
              r.scope === 'project' &&
              (!activeProjectId || r.projectId === activeProjectId),
          )
          .slice(0, 4)
          .map((r) => `- ${r.ruleText}`)
          .join('\n') || '(пока нет записей)',
      tools_spec: `${PROMPT_TEMPLATE_DEFAULTS.toolFormatHeader}\nproject_read_file, project_edit_file, project_multi_edit, project_glob, project_grep, plan_create, plan_update_step, git_commit, git_tag, git_push…`,
      current_date: new Date().toISOString().slice(0, 10),
      chat_system_prompt: 'Дополнительный контекст этого чата: Отвечай точно и структурированно.',
    });
  }, [
    showPreview,
    templateKind,
    activeTemplateValue,
    activeProjectName,
    activeProjectId,
    selfLearningRules,
  ]);

  const filteredRules = useMemo(() => {
    return selfLearningRules
      .filter((r) => {
        if (scopeFilter === 'global') return r.scope === 'global';
        if (scopeFilter === 'project') {
          return r.scope === 'project' && (!activeProjectId || r.projectId === activeProjectId);
        }
        return r.scope === 'global' || !activeProjectId || r.projectId === activeProjectId;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  }, [selfLearningRules, scopeFilter, activeProjectId]);

  const availableVars = PROMPT_TEMPLATE_VARIABLES.filter(
    (v) => v.scope === 'both' || v.scope === templateKind,
  );

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3 text-xs" data-testid="prompt-memory-panel">
      {/* Top segmented switcher */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Подразделы инструкций и памяти"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 p-1 dark:bg-slate-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'templates'}
            data-testid="prompt-tab-templates"
            onClick={() => setSubTab('templates')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'templates'
                ? 'mwai-accent-soft shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Базовые инструкции
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'memory'}
            data-testid="prompt-tab-memory"
            onClick={() => setSubTab('memory')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'memory'
                ? 'mwai-accent-soft shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            Самообучение ({selfLearningRules.filter((r) => r.enabled).length})
          </button>
          {onAddMcpRule && onUpdateMcpRule && onDeleteMcpRule && onToggleMcpAutoLearn && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'mcp_rules'}
              data-testid="prompt-tab-mcp-rules"
              onClick={() => setSubTab('mcp_rules')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                subTab === 'mcp_rules'
                  ? 'mwai-accent-soft shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Правила MCP ({totalMcpRulesCount})
            </button>
          )}
        </div>

        <label className="inline-flex items-center gap-2 text-[0.71875rem] text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={autoSelfLearn}
            onChange={(e) => onToggleAutoSelfLearn(e.target.checked)}
            className="h-4 w-4 mwai-accent-checkbox"
          />
          Авто-самообучение агента (инструменты memory_learn_*)
        </label>
      </div>

      {subTab === 'templates' && (
        <div className="flex flex-1 min-h-0 flex-col gap-3">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-300/80 bg-white/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/70">
              <button
                type="button"
                data-testid="template-select-agent"
                onClick={() => setTemplateKind('agent')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  templateKind === 'agent'
                    ? 'mwai-accent-soft'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <span>Агент</span>
                {agentOutdated && (
                  <AlertTriangle
                    className="h-3 w-3 text-amber-600 dark:text-amber-400"
                    aria-label="Стандартный промпт обновился"
                  />
                )}
              </button>
              <button
                type="button"
                data-testid="template-select-chat"
                onClick={() => setTemplateKind('chat')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  templateKind === 'chat'
                    ? 'mwai-accent-soft'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <span>Чат</span>
                {chatOutdated && (
                  <AlertTriangle
                    className="h-3 w-3 text-amber-600 dark:text-amber-400"
                    aria-label="Стандартный промпт обновился"
                  />
                )}
              </button>
              <button
                type="button"
                data-testid="template-select-protocol"
                onClick={() => {
                  setTemplateKind('protocol');
                  setShowPreview(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  templateKind === 'protocol'
                    ? 'bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Протокол и защиты
                  {modifiedProtocolCount > 0 ? ` (${modifiedProtocolCount})` : ''}
                </span>
                {outdatedProtocolCount > 0 && (
                  <AlertTriangle
                    className="h-3 w-3 text-amber-600 dark:text-amber-400"
                    aria-label="Есть обновлённые стандартные промпты"
                  />
                )}
              </button>
            </div>

            {templateKind !== 'protocol' && (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="template-status-label"
                  className={`text-[0.6875rem] font-medium ${
                    isModified
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {isModified ? 'Изменено пользователем' : 'Стандартный шаблон'}
                </span>
                <button
                  type="button"
                  data-testid="template-toggle-default"
                  onClick={() => setShowDefaultSource((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  {showDefaultSource ? 'Скрыть стандарт' : 'Посмотреть стандарт'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showPreview ? 'Скрыть итог' : 'Предпросмотр'}
                </button>
                <button
                  type="button"
                  disabled={!isModified}
                  data-testid="template-reset-default"
                  onClick={() => handleResetTemplate(activeKey)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Сбросить к стандарту
                </button>
              </div>
            )}
          </div>

          {isDefaultOutdated && (
            <div
              role="status"
              data-testid="template-outdated-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/70 bg-amber-50/90 px-3 py-2 text-[0.71875rem] text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  С момента сохранения этого промпта вручную стандартный промпт в приложении
                  обновился. Ваша версия сохранена и не перезаписывалась.
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowDefaultSource(true)}
                  className="rounded-md border border-amber-400/80 bg-white/80 px-2 py-1 text-[0.6875rem] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-500/50 dark:bg-amber-950/80 dark:text-amber-100 dark:hover:bg-amber-900/60"
                >
                  Посмотреть стандарт
                </button>
                <button
                  type="button"
                  data-testid="template-ack-outdated"
                  onClick={() => handleAcknowledgeOutdated(activeKey)}
                  className="rounded-md border border-amber-400/80 bg-white/80 px-2 py-1 text-[0.6875rem] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-500/50 dark:bg-amber-950/80 dark:text-amber-100 dark:hover:bg-amber-900/60"
                >
                  Оставить мой
                </button>
                <button
                  type="button"
                  onClick={() => handleResetTemplate(activeKey)}
                  className="rounded-md bg-amber-600 px-2 py-1 text-[0.6875rem] font-semibold text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
                >
                  Сбросить к стандарту
                </button>
              </div>
            </div>
          )}

          {templateKind !== 'protocol' ? (
            <>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <p className="text-[0.71875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                  Вы редактируете непосредственно основной системный промпт без скрытых обёрток.
                  При обновлении приложения ваши ручные правки сохраняются.
                </p>
                <TemplateVariablesPicker
                  title={templateKind === 'agent' ? 'Переменные промпта Агента' : 'Переменные промпта Чата'}
                  description="Кликните по переменной, чтобы вставить её в позицию курсора."
                  variables={availableVars.map((v) => ({
                    token: v.token,
                    key: v.token.replace(/[{}]/g, ''),
                    label: v.label,
                    example: '',
                  }))}
                  onInsert={(token) => handleInsertVariable(token, false)}
                  resetKey={`${resetKey ?? ''}:${subTab}:${templateKind}`}
                  testId="prompt-base-vars"
                />
              </div>

              <textarea
                ref={textareaRef}
                rows={13}
                value={activeTemplateValue}
                onChange={(e) => handleChangeTemplate(e.target.value, activeKey)}
                aria-label={
                  templateKind === 'agent'
                    ? 'Базовая системная инструкция Агента'
                    : 'Базовая системная инструкция Чата'
                }
                data-testid="base-template-textarea"
                className="w-full flex-1 min-h-[300px] resize-y rounded-xl border border-slate-300 bg-white/90 p-3 font-mono text-[0.71875rem] leading-relaxed text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-100"
              />

              {showDefaultSource && (
                <div
                  data-testid="template-default-viewer"
                  className="rounded-xl border border-slate-300/90 bg-slate-100/90 p-3 dark:border-slate-700 dark:bg-slate-950/90"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[0.6875rem] font-semibold text-slate-700 dark:text-slate-300">
                      Встроенный стандартный промпт (только чтение)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDefaultSource(false)}
                      className="text-[0.65625rem] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      Скрыть
                    </button>
                  </div>
                  <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.6875rem] leading-relaxed text-slate-700 dark:text-slate-300">
                    {defaultTemplateValue}
                  </pre>
                </div>
              )}

              {showPreview && (
                <div className="rounded-xl border border-slate-300/80 bg-slate-100/80 p-3 dark:border-slate-800 dark:bg-slate-950/80">
                  <div className="mb-1.5 text-[0.6875rem] font-semibold text-slate-700 dark:text-slate-300">
                    Итоговый системный промпт (пример подстановки)
                  </div>
                  <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.6875rem] leading-relaxed text-slate-700 dark:text-slate-300">
                    {previewText}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 min-h-0 flex-col gap-3" data-testid="protocol-prompts-section">
              <div className="flex shrink-0 flex-wrap items-start justify-between gap-2 rounded-xl border border-amber-400/70 bg-amber-50/85 px-3.5 py-2.5 dark:border-amber-500/45 dark:bg-amber-950/40">
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-0.5">
                    <div className="text-[0.75rem] font-semibold text-amber-900 dark:text-amber-200">
                      Не рекомендуется редактировать без понимания того, как работает программа
                    </div>
                    <p className="text-[0.6875rem] leading-relaxed text-amber-800/90 dark:text-amber-200/80">
                      Эти служебные промпты задают формат вызова инструментов и реакции супервизора
                      при сбоях. При обновлениях приложения ваши ручные правки никогда не затираются.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={modifiedProtocolCount === 0}
                  data-testid="protocol-reset-all"
                  onClick={handleResetAllProtocol}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-400/80 bg-white/80 px-2.5 py-1 text-[0.6875rem] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed dark:border-amber-500/50 dark:bg-amber-950/70 dark:text-amber-100 dark:hover:bg-amber-900/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Сбросить все ({modifiedProtocolCount})
                </button>
              </div>

              <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)] items-stretch">
                <div className="divide-y divide-slate-200/80 overflow-y-auto rounded-xl border border-slate-200 bg-white/75 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/55">
                  {PROMPT_PROTOCOL_ITEMS.map((item) => {
                    const itemModified = isPromptTemplateModified(promptTemplates, item.key);
                    const itemOutdated = isPromptDefaultUpdatedSinceEdit(promptTemplates, item.key);
                    const active = item.key === selectedProtocolKey;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        data-testid={`protocol-item-${item.key}`}
                        onClick={() => setSelectedProtocolKey(item.key)}
                        className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition-colors ${
                          active
                            ? 'bg-sky-500/10 text-slate-900 dark:bg-sky-500/15 dark:text-slate-100'
                            : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[0.71875rem] font-medium leading-snug">
                            {item.title}
                          </div>
                          <div
                            className={`mt-0.5 text-[0.625rem] ${
                              itemOutdated
                                ? 'font-semibold text-amber-700 dark:text-amber-400'
                                : itemModified
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {itemOutdated
                              ? 'Стандарт обновлён после правки'
                              : itemModified
                                ? 'Изменено вручную'
                                : 'Стандарт'}
                          </div>
                        </div>
                        {itemOutdated && (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-2.5 rounded-xl border border-slate-200 bg-white/75 p-3 dark:border-slate-800 dark:bg-slate-900/55">
                  <div className="flex shrink-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[0.75rem] font-semibold text-slate-900 dark:text-slate-100">
                        {activeProtocolMeta.title}
                      </div>
                      <p className="mt-0.5 text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                        {activeProtocolMeta.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {activeProtocolMeta.variables && activeProtocolMeta.variables.length > 0 && (
                        <TemplateVariablesPicker
                          title="Переменные служебного промпта"
                          variables={activeProtocolMeta.variables.map((v) => ({
                            token: v.token,
                            key: v.token.replace(/[{}]/g, ''),
                            label: v.label,
                            example: '',
                          }))}
                          onInsert={(token) => handleInsertVariable(token, true)}
                          resetKey={`${resetKey ?? ''}:${subTab}:${templateKind}:${selectedProtocolKey}`}
                          testId="prompt-protocol-vars"
                        />
                      )}
                      <button
                        type="button"
                        data-testid="protocol-toggle-default"
                        onClick={() => setShowDefaultSource((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        {showDefaultSource ? 'Скрыть стандарт' : 'Посмотреть стандарт'}
                      </button>
                      <button
                        type="button"
                        disabled={!isModified}
                        data-testid="protocol-reset-item"
                        onClick={() => handleResetTemplate(selectedProtocolKey)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Сбросить
                      </button>
                    </div>
                  </div>

                  <textarea
                    ref={protocolTextareaRef}
                    rows={8}
                    value={activeTemplateValue}
                    onChange={(e) => handleChangeTemplate(e.target.value, selectedProtocolKey)}
                    aria-label={activeProtocolMeta.title}
                    data-testid="protocol-template-textarea"
                    className="w-full flex-1 min-h-[240px] resize-y rounded-lg border border-slate-300 bg-white/95 p-2.5 font-mono text-[0.71875rem] leading-relaxed text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950/95 dark:text-slate-100"
                  />

                  {showDefaultSource && (
                    <div
                      data-testid="protocol-default-viewer"
                      className="rounded-lg border border-slate-300/90 bg-slate-100/90 p-2.5 dark:border-slate-700 dark:bg-slate-950/90"
                    >
                      <div className="mb-1 text-[0.65625rem] font-semibold text-slate-700 dark:text-slate-300">
                        Стандартный текст (только чтение)
                      </div>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.6875rem] leading-relaxed text-slate-700 dark:text-slate-300">
                        {defaultTemplateValue}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'memory' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
          {/* Rules list */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 p-0.5 dark:bg-slate-900">
                {(
                  [
                    { id: 'all', label: 'Все' },
                    { id: 'global', label: 'Глобальные' },
                    {
                      id: 'project',
                      label: activeProjectName ? `Проект: ${activeProjectName}` : 'Проект',
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setScopeFilter(item.id)}
                    className={`rounded-md px-2.5 py-1 text-[0.6875rem] font-medium transition-colors ${
                      scopeFilter === item.id
                        ? 'mwai-accent-soft'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums">
                Показано правил: {filteredRules.length}
              </span>
            </div>

            {filteredRules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Правил самообучения в этой области пока нет. Добавьте правило справа или позвольте
                агенту сохранять удачные паттерны автоматически.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white/75 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/55">
                {filteredRules.map((rule) => {
                  const isEditing = editingRuleId === rule.id;
                  return (
                    <div
                      key={rule.id}
                      data-testid={`memory-rule-${rule.id}`}
                      className={`p-3 transition-opacity ${rule.enabled ? '' : 'opacity-55'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
                            <span
                              className={`font-semibold ${
                                rule.scope === 'global'
                                  ? 'text-sky-700 dark:text-sky-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {rule.scope === 'global' ? 'Глобально' : 'Проект'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{CATEGORY_LABELS[rule.category]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{rule.source === 'auto' ? 'Агент' : 'Пользователь'}</span>
                          </div>

                          {isEditing ? (
                            <div className="mt-1.5 space-y-1.5">
                              <textarea
                                rows={2}
                                value={editingRuleDraft}
                                onChange={(e) => setEditingRuleDraft(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = editingRuleDraft.trim();
                                    if (next) {
                                      onUpdateRule(rule.id, {
                                        ruleText: next,
                                        updatedAt: new Date().toISOString(),
                                      });
                                    }
                                    setEditingRuleId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md mwai-accent-btn px-2 py-1 text-[0.6875rem] font-semibold"
                                >
                                  <Check className="h-3 w-3" />
                                  Сохранить
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingRuleId(null)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[0.6875rem] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                                >
                                  <X className="h-3 w-3" />
                                  Отмена
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-[0.75rem] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                              {rule.ruleText}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) => onUpdateRule(rule.id, { enabled: e.target.checked })}
                            aria-label="Включить правило самообучения"
                            className="h-4 w-4 mwai-accent-checkbox"
                          />
                          <button
                            type="button"
                            onClick={() => onUpdateRule(rule.id, { pinned: !rule.pinned })}
                            title={rule.pinned ? 'Открепить правило' : 'Закрепить правило'}
                            aria-label={rule.pinned ? 'Открепить правило' : 'Закрепить правило'}
                            className={`rounded p-1 ${
                              rule.pinned
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRuleId(rule.id);
                              setEditingRuleDraft(rule.ruleText);
                            }}
                            title="Редактировать правило"
                            aria-label="Редактировать правило"
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRule(rule.id)}
                            title="Удалить правило"
                            aria-label="Удалить правило"
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add rule form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const text = newRuleText.trim();
              if (!text) return;
              onAddRule({
                scope: newScope,
                projectId: newScope === 'project' ? activeProjectId : undefined,
                category: newCategory,
                ruleText: text,
              });
              setNewRuleText('');
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white/75 p-3.5 dark:border-slate-800 dark:bg-slate-900/55"
          >
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Новое правило памяти
            </div>
            <p className="text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
              Глобальные правила действуют во всех проектах агента. Проектные правила привязаны
              только к активному проекту.
            </p>
            <div className="space-y-2">
              <label className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                Область действия
              </label>
              <AnimatedSelect<SelfLearningScope>
                value={newScope}
                onChange={(v) => setNewScope(v)}
                ariaLabel="Область действия правила самообучения"
                size="sm"
                options={[
                  { value: 'global', label: 'Глобально (все проекты)' },
                  {
                    value: 'project',
                    label: activeProjectName
                      ? `Текущий проект (${activeProjectName})`
                      : 'Текущий проект',
                  },
                ]}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                Категория
              </label>
              <AnimatedSelect<SelfLearningCategory>
                value={newCategory}
                onChange={(v) => setNewCategory(v)}
                ariaLabel="Категория правила самообучения"
                size="sm"
                options={[
                  { value: 'workflow', label: 'Процесс (workflow)' },
                  { value: 'build', label: 'Сборка и тесты' },
                  { value: 'git', label: 'Git и релиз' },
                  { value: 'tools', label: 'Инструменты' },
                  { value: 'style', label: 'Стиль кода' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                Формулировка правила
              </label>
              <textarea
                rows={3}
                value={newRuleText}
                onChange={(e) => setNewRuleText(e.target.value)}
                placeholder="Например: Перед git_push всегда проверять сборку и не пушить внутренние заметки разработки."
                aria-label="Текст правила самообучения"
                data-testid="memory-rule-input"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={!newRuleText.trim()}
              data-testid="memory-rule-submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg mwai-accent-btn px-3 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить правило
            </button>
          </form>
        </div>
      )}

      {subTab === 'mcp_rules' &&
        onAddMcpRule &&
        onUpdateMcpRule &&
        onDeleteMcpRule &&
        onToggleMcpAutoLearn && (
          <div
            data-testid="prompt-mcp-rules-view"
            className="grid grid-cols-1 gap-3 lg:grid-cols-[240px_minmax(0,1fr)] items-start"
          >
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white/75 p-2.5 dark:border-slate-800 dark:bg-slate-900/55">
              <div className="px-1 text-[0.6875rem] font-semibold text-slate-700 dark:text-slate-200">
                MCP-серверы ({mcpServers.length})
              </div>
              {mcpServers.length === 0 ? (
                <div className="px-1 py-2 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  MCP-серверы пока не добавлены. Настройте их в разделе «Инструменты».
                </div>
              ) : (
                <div className="space-y-1">
                  {mcpServers.map((srv) => {
                    const rulesCount = normalizeMcpRules(srv.rules).length;
                    const active = selectedMcpServer?.id === srv.id;
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        data-testid={`prompt-mcp-select-${srv.id}`}
                        onClick={() => setSelectedMcpId(srv.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'mwai-accent-soft'
                            : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {srv.name}
                          </div>
                          <div className="truncate font-mono text-[0.625rem] text-slate-500 dark:text-slate-400">
                            {srv.enabled ? 'Включён' : 'Выключен'}
                          </div>
                        </div>
                        <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                          {rulesCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="min-w-0">
              {selectedMcpServer ? (
                <McpRulesEditor
                  server={selectedMcpServer}
                  tools={mcpProbes[selectedMcpServer.id]?.tools ?? []}
                  onToggleAutoLearn={onToggleMcpAutoLearn}
                  onAddRule={onAddMcpRule}
                  onUpdateRule={onUpdateMcpRule}
                  onDeleteRule={onDeleteMcpRule}
                />
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Выберите MCP-сервер слева, чтобы просматривать и редактировать его правила.
                </div>
              )}
            </div>
          </div>
        )}
    </div>
  );
}
