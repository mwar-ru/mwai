import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  Eye,
  EyeOff,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PromptTemplatesConfig,
  SelfLearningCategory,
  SelfLearningRule,
  SelfLearningScope,
} from '../../types/mwai';
import {
  DEFAULT_AGENT_BASE_TEMPLATE,
  DEFAULT_CHAT_BASE_TEMPLATE,
  PROMPT_TEMPLATE_VARIABLES,
  renderPromptTemplate,
} from '../../core/promptMemory';
import { AnimatedSelect } from '../ui/AnimatedSelect';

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
}: PromptMemoryPanelProps) {
  const [subTab, setSubTab] = useState<'templates' | 'memory'>('templates');
  const [templateKind, setTemplateKind] = useState<'agent' | 'chat'>('agent');
  const [showPreview, setShowPreview] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Self-learning filters & form state
  const [scopeFilter, setScopeFilter] = useState<'all' | 'global' | 'project'>('all');
  const [newScope, setNewScope] = useState<SelfLearningScope>('global');
  const [newCategory, setNewCategory] = useState<SelfLearningCategory>('workflow');
  const [newRuleText, setNewRuleText] = useState('');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleDraft, setEditingRuleDraft] = useState('');

  const agentTemplate = promptTemplates?.agentBaseTemplate ?? DEFAULT_AGENT_BASE_TEMPLATE;
  const chatTemplate = promptTemplates?.chatBaseTemplate ?? DEFAULT_CHAT_BASE_TEMPLATE;

  const activeTemplateValue = templateKind === 'agent' ? agentTemplate : chatTemplate;
  const defaultTemplateValue =
    templateKind === 'agent' ? DEFAULT_AGENT_BASE_TEMPLATE : DEFAULT_CHAT_BASE_TEMPLATE;
  const isModified = activeTemplateValue.trim() !== defaultTemplateValue.trim();

  const handleChangeTemplate = (value: string) => {
    if (templateKind === 'agent') {
      onUpdatePromptTemplates({
        agentBaseTemplate: value,
        chatBaseTemplate: chatTemplate,
      });
    } else {
      onUpdatePromptTemplates({
        agentBaseTemplate: agentTemplate,
        chatBaseTemplate: value,
      });
    }
  };

  const handleResetTemplate = () => {
    if (templateKind === 'agent') {
      onUpdatePromptTemplates({
        agentBaseTemplate: DEFAULT_AGENT_BASE_TEMPLATE,
        chatBaseTemplate: chatTemplate,
      });
    } else {
      onUpdatePromptTemplates({
        agentBaseTemplate: agentTemplate,
        chatBaseTemplate: DEFAULT_CHAT_BASE_TEMPLATE,
      });
    }
  };

  const handleInsertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      handleChangeTemplate(`${activeTemplateValue}\n${token}`);
      return;
    }
    const start = el.selectionStart ?? activeTemplateValue.length;
    const end = el.selectionEnd ?? start;
    const next = activeTemplateValue.slice(0, start) + token + activeTemplateValue.slice(end);
    handleChangeTemplate(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const previewText = useMemo(() => {
    if (!showPreview) return '';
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
      tools_spec:
        'project_read_file, project_edit_file, project_multi_edit, project_glob, project_grep, plan_create, plan_update_step, git_commit, git_tag, git_push…',
      current_date: new Date().toISOString().slice(0, 10),
      chat_system_prompt: 'Дополнительный контекст этого чата: Отвечай точно и структурированно.',
    });
  }, [showPreview, activeTemplateValue, activeProjectName, activeProjectId, selfLearningRules]);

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
    <div className="space-y-4 text-xs" data-testid="prompt-memory-panel">
      {/* Top segmented switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300/80 bg-white/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/70">
              <button
                type="button"
                data-testid="template-select-agent"
                onClick={() => setTemplateKind('agent')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  templateKind === 'agent'
                    ? 'mwai-accent-soft'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Базовая инструкция Агента
              </button>
              <button
                type="button"
                data-testid="template-select-chat"
                onClick={() => setTemplateKind('chat')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  templateKind === 'chat'
                    ? 'mwai-accent-soft'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Базовая инструкция Чата
              </button>
            </div>

            <div className="flex items-center gap-2">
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
                onClick={handleResetTemplate}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Сбросить к стандарту
              </button>
            </div>
          </div>

          <p className="text-[0.71875rem] leading-relaxed text-slate-600 dark:text-slate-400">
            Вы редактируете непосредственно основной системный промпт без скрытых обёрток. Используйте
            переменные ниже — приложение подставит актуальные данные проекта, плана, AGENTS.md и
            правил самообучения.
          </p>

          {/* Variable chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.65625rem] font-medium text-slate-500 dark:text-slate-400">
              Переменные:
            </span>
            {availableVars.map((v) => (
              <button
                key={v.token}
                type="button"
                title={v.label}
                onClick={() => handleInsertVariable(v.token)}
                className="rounded border border-slate-300/90 bg-white/80 px-1.5 py-0.5 font-mono text-[0.65625rem] text-sky-700 hover:border-sky-400 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300 dark:hover:border-sky-500/60"
              >
                {v.token}
              </button>
            ))}
          </div>

          <textarea
            ref={textareaRef}
            rows={14}
            value={activeTemplateValue}
            onChange={(e) => handleChangeTemplate(e.target.value)}
            aria-label={
              templateKind === 'agent'
                ? 'Базовая системная инструкция Агента'
                : 'Базовая системная инструкция Чата'
            }
            data-testid="base-template-textarea"
            className="w-full rounded-xl border border-slate-300 bg-white/90 p-3 font-mono text-[0.71875rem] leading-relaxed text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-100"
          />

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
    </div>
  );
}
