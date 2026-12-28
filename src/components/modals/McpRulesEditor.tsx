import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  Clock,
  Code2,
  Pencil,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { McpRuleItem, McpRuleKind, McpServerConfig } from '../../types/mwai';
import type { McpToolInfo } from '../../core/mcpSlash';
import {
  formatMcpRuleDate,
  formatMcpRulesForPrompt,
  isMcpAutoLearnEnabled,
  MCP_RULE_KIND_META,
  MCP_RULE_KINDS,
  normalizeMcpRules,
  sortMcpRulesForDisplay,
} from '../../core/mcpRules';
import { AnimatedSelect } from '../ui/AnimatedSelect';
import { AutoGrowTextarea } from '../ui/AutoGrowTextarea';

interface McpRulesEditorProps {
  server: McpServerConfig;
  tools?: McpToolInfo[];
  onToggleAutoLearn: (mcpId: string, enabled: boolean) => void;
  onAddRule: (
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
  onUpdateRule: (
    mcpId: string,
    ruleId: string,
    patch: Partial<Pick<McpRuleItem, 'title' | 'content' | 'kind' | 'enabled' | 'pinned' | 'toolName'>>,
  ) => void;
  onDeleteRule: (mcpId: string, ruleId: string) => void;
  compact?: boolean;
}

const KIND_BADGE_CLASSES: Record<McpRuleKind, string> = {
  truth:
    'border-sky-500/35 bg-sky-500/12 text-sky-800 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200',
  practice:
    'border-emerald-500/35 bg-emerald-500/12 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200',
  workflow:
    'border-indigo-500/35 bg-indigo-500/12 text-indigo-800 dark:border-indigo-400/30 dark:bg-indigo-500/15 dark:text-indigo-200',
  avoid:
    'border-rose-500/35 bg-rose-500/12 text-rose-800 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200',
};

export function McpRulesEditor({
  server,
  tools = [],
  onToggleAutoLearn,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
  compact = false,
}: McpRulesEditorProps) {
  const [kindFilter, setKindFilter] = useState<'all' | McpRuleKind>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  // Add form state
  const [newTitle, setNewTitle] = useState('');
  const [newKind, setNewKind] = useState<McpRuleKind>('truth');
  const [newToolName, setNewToolName] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newPinned, setNewPinned] = useState(false);

  // Inline edit state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editKind, setEditKind] = useState<McpRuleKind>('practice');
  const [editToolName, setEditToolName] = useState('');
  const [editContent, setEditContent] = useState('');

  const allRules = useMemo(
    () => sortMcpRulesForDisplay(normalizeMcpRules(server.rules)),
    [server.rules],
  );
  const enabledCount = useMemo(() => allRules.filter((r) => r.enabled).length, [allRules]);
  const autoLearnEnabled = isMcpAutoLearnEnabled(server);

  const visibleRules = useMemo(
    () => (kindFilter === 'all' ? allRules : allRules.filter((r) => r.kind === kindFilter)),
    [allRules, kindFilter],
  );

  const promptPreview = useMemo(() => formatMcpRulesForPrompt(server), [server]);

  const startEditing = (rule: McpRuleItem) => {
    setEditingRuleId(rule.id);
    setEditTitle(rule.title);
    setEditKind(rule.kind);
    setEditToolName(rule.toolName ?? '');
    setEditContent(rule.content);
  };

  const handleSaveEdit = (ruleId: string) => {
    const cleanTitle = editTitle.trim();
    const cleanContent = editContent.trim();
    if (!cleanContent) return;
    onUpdateRule(server.id, ruleId, {
      title: cleanTitle || cleanContent.slice(0, 64),
      content: cleanContent,
      kind: editKind,
      toolName: editToolName.trim() || undefined,
    });
    setEditingRuleId(null);
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanContent = newContent.trim();
    if (!cleanContent) return;
    onAddRule(server.id, {
      title: newTitle.trim() || cleanContent.slice(0, 64),
      content: cleanContent,
      kind: newKind,
      toolName: newToolName.trim() || undefined,
      pinned: newPinned,
      source: 'manual',
    });
    setNewTitle('');
    setNewContent('');
    setNewToolName('');
    setNewPinned(false);
    setShowAddForm(false);
  };

  const toolDatalistId = `mcp-rule-tools-${server.id}`;

  return (
    <div
      data-testid={`mcp-rules-editor-${server.id}`}
      className={`space-y-2.5 rounded-xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-950/60 ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <BookMarked className="h-3.5 w-3.5 mwai-accent-text shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Правила и дообучение MCP
          </span>
          <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.625rem] text-slate-700 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
            {enabledCount}/{allRules.length} активн.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label
            title="Разрешить агенту и чату самостоятельно добавлять, уточнять и удалять правила этого MCP по итогам вызовов и вашего фидбека"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[0.65625rem] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <input
              type="checkbox"
              data-testid={`mcp-autolearn-toggle-${server.id}`}
              checked={autoLearnEnabled}
              onChange={(e) => onToggleAutoLearn(server.id, e.target.checked)}
              className="h-3.5 w-3.5 mwai-accent-checkbox"
            />
            <Sparkles className="h-3 w-3 mwai-accent-text" />
            <span>Авто-дообучение</span>
          </label>

          <button
            type="button"
            data-testid={`mcp-rules-preview-btn-${server.id}`}
            onClick={() => setShowPromptPreview((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[0.65625rem] font-medium transition-colors ${
              showPromptPreview
                ? 'mwai-accent-soft'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Code2 className="h-3 w-3" />
            {showPromptPreview ? 'Скрыть промпт' : 'Промпт'}
          </button>

          <button
            type="button"
            data-testid={`mcp-rules-add-open-${server.id}`}
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md mwai-accent-btn px-2 py-1 text-[0.65625rem] font-semibold"
          >
            <Plus className="h-3 w-3" />
            Правило
          </button>
        </div>
      </div>

      {/* Kind filter */}
      {allRules.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setKindFilter('all')}
            className={`rounded-md px-2 py-0.5 text-[0.65625rem] font-medium transition-colors ${
              kindFilter === 'all'
                ? 'mwai-accent-soft'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Все ({allRules.length})
          </button>
          {MCP_RULE_KINDS.map((k) => {
            const count = allRules.filter((r) => r.kind === k).length;
            if (count === 0) return null;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`rounded-md px-2 py-0.5 text-[0.65625rem] font-medium transition-colors ${
                  kindFilter === k
                    ? 'mwai-accent-soft'
                    : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {MCP_RULE_KIND_META[k].label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Optional datalist of probed tools */}
      {tools.length > 0 && (
        <datalist id={toolDatalistId}>
          {tools.map((t) => (
            <option key={t.name} value={t.name} />
          ))}
        </datalist>
      )}

      {/* Add rule inline form */}
      {showAddForm && (
        <form
          data-testid={`mcp-rule-add-form-${server.id}`}
          onSubmit={handleCreateRule}
          className="space-y-2 rounded-lg border border-sky-500/35 bg-white p-2.5 dark:border-sky-500/30 dark:bg-slate-900"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              data-testid={`mcp-rule-new-title-${server.id}`}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Короткий заголовок правила"
              aria-label="Заголовок правила MCP"
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <AnimatedSelect<McpRuleKind>
              value={newKind}
              onChange={setNewKind}
              ariaLabel="Тип правила MCP"
              size="sm"
              options={MCP_RULE_KINDS.map((k) => ({
                value: k,
                label: MCP_RULE_KIND_META[k].label,
              }))}
            />
          </div>

          <input
            type="text"
            list={tools.length > 0 ? toolDatalistId : undefined}
            value={newToolName}
            onChange={(e) => setNewToolName(e.target.value)}
            placeholder="Связанный инструмент (опционально, напр. whoami или analytics_query)"
            aria-label="Инструмент MCP для правила"
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <AutoGrowTextarea
            minRows={2}
            maxHeightPx={160}
            data-testid={`mcp-rule-new-content-${server.id}`}
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Конкретная инструкция, источник правды или антипаттерн. Например: Всегда сначала вызывай whoami, чтобы узнать права; для списка новых сделок используй analytics_query с ORDER BY created_at DESC."
            aria-label="Текст правила MCP"
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[0.6875rem] text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={newPinned}
                onChange={(e) => setNewPinned(e.target.checked)}
                className="h-3.5 w-3.5 mwai-accent-checkbox"
              />
              Закрепить вверху промпта
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                data-testid={`mcp-rule-new-submit-${server.id}`}
                disabled={!newContent.trim()}
                className="inline-flex items-center gap-1 rounded-md mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold disabled:opacity-40"
              >
                <Check className="h-3 w-3" />
                Сохранить правило
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[0.6875rem] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X className="h-3 w-3" />
                Отмена
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Prompt Preview */}
      {showPromptPreview && (
        <div
          data-testid={`mcp-rules-prompt-preview-${server.id}`}
          className="rounded-lg border border-slate-300/80 bg-slate-900/[0.04] p-2.5 dark:border-slate-700 dark:bg-slate-950/90"
        >
          <div className="mb-1 flex items-center justify-between text-[0.65625rem] font-semibold text-slate-600 dark:text-slate-300">
            <span>Фрагмент системного промпта для «{server.name}»</span>
            <span className="font-mono text-[0.625rem] text-slate-400">синхронизируется</span>
          </div>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.65625rem] leading-relaxed text-slate-700 dark:text-slate-200">
            {promptPreview || '(активных правил пока нет — модель видит только описание и список инструментов)'}
          </pre>
        </div>
      )}

      {/* Structured Rules List */}
      {visibleRules.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300/90 px-3 py-3 text-[0.6875rem] leading-relaxed text-slate-500 dark:border-slate-700 dark:text-slate-400">
          Правил для <strong>{server.name}</strong> пока нет. Добавьте правила вручную или включите{' '}
          <strong>Авто-дообучение</strong> — модель сама зафиксирует источники правды, рабочие
          методы и ошибки после обращений к MCP.
        </div>
      ) : (
        <div className="space-y-1.5">
          {visibleRules.map((rule) => {
            const isEditing = editingRuleId === rule.id;
            const kindMeta = MCP_RULE_KIND_META[rule.kind];
            return (
              <div
                key={rule.id}
                data-testid={`mcp-rule-card-${rule.id}`}
                className={`rounded-lg border border-slate-200/90 bg-white px-2.5 py-2 transition-opacity dark:border-slate-800 dark:bg-slate-900/90 ${
                  rule.enabled ? '' : 'opacity-55'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        data-testid={`mcp-rule-edit-title-${rule.id}`}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Заголовок правила"
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-sky-500 sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <AnimatedSelect<McpRuleKind>
                        value={editKind}
                        onChange={setEditKind}
                        ariaLabel="Изменить тип правила MCP"
                        size="sm"
                        options={MCP_RULE_KINDS.map((k) => ({
                          value: k,
                          label: MCP_RULE_KIND_META[k].label,
                        }))}
                      />
                    </div>
                    <input
                      type="text"
                      list={tools.length > 0 ? toolDatalistId : undefined}
                      value={editToolName}
                      onChange={(e) => setEditToolName(e.target.value)}
                      placeholder="Инструмент (опционально)"
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <AutoGrowTextarea
                      minRows={2}
                      maxHeightPx={160}
                      data-testid={`mcp-rule-edit-content-${rule.id}`}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`mcp-rule-edit-save-${rule.id}`}
                        disabled={!editContent.trim()}
                        onClick={() => handleSaveEdit(rule.id)}
                        className="inline-flex items-center gap-1 rounded-md mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold disabled:opacity-40"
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
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[0.625rem] font-semibold ${KIND_BADGE_CLASSES[rule.kind]}`}
                          >
                            {kindMeta.shortLabel}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {rule.title}
                          </span>
                          {rule.toolName && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.625rem] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {rule.toolName}
                            </span>
                          )}
                          <span className="text-[0.625rem] text-slate-400">
                            · {rule.source === 'auto' ? 'ИИ' : 'Вручную'}
                          </span>
                        </div>
                        <p className="text-[0.71875rem] leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                          {rule.content}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            onUpdateRule(server.id, rule.id, { enabled: e.target.checked })
                          }
                          aria-label={`Включить правило ${rule.title}`}
                          title={rule.enabled ? 'Отключить правило' : 'Включить правило'}
                          className="mr-0.5 h-3.5 w-3.5 mwai-accent-checkbox"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateRule(server.id, rule.id, { pinned: !rule.pinned })
                          }
                          aria-label={rule.pinned ? 'Открепить правило' : 'Закрепить правило'}
                          title={rule.pinned ? 'Открепить' : 'Закрепить вверху'}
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
                          data-testid={`mcp-rule-edit-btn-${rule.id}`}
                          onClick={() => startEditing(rule)}
                          aria-label={`Редактировать правило ${rule.title}`}
                          title="Редактировать"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`mcp-rule-delete-btn-${rule.id}`}
                          onClick={() => onDeleteRule(server.id, rule.id)}
                          aria-label={`Удалить правило ${rule.title}`}
                          title="Удалить"
                          className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div
                      data-testid={`mcp-rule-dates-${rule.id}`}
                      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.625rem] text-slate-400 dark:text-slate-500 tabular-nums"
                    >
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-2.5 w-2.5" />
                        Создано: {formatMcpRuleDate(rule.createdAt)}
                      </span>
                      <span>Изменено: {formatMcpRuleDate(rule.updatedAt)}</span>
                      {typeof rule.hitCount === 'number' && rule.hitCount > 1 && (
                        <span>Уточнений: {rule.hitCount}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
