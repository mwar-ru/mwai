import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Circle,
  Copy,
  CornerDownLeft,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  MinusCircle,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import type { PlanStepStatus, ProjectTaskPlan } from '../../types/mwai';
import { getUnreadUserPlanComments, summarizePlanProgress } from '../../core/agentPlan';
import { useContextMenuBinder } from '../ui/ContextMenu';

interface AgentPlanPanelProps {
  plan?: ProjectTaskPlan;
  isAgentRunning?: boolean;
  onAddUserComment: (text: string, stepId?: string) => void;
  onUpdateStepStatus: (stepId: string, status: PlanStepStatus) => void;
  onCreateManualPlan: (goal: string, steps: string[]) => void;
  onClearPlan: () => void;
}

const NEXT_STATUS_CYCLE: Record<PlanStepStatus, PlanStepStatus> = {
  pending: 'in_progress',
  in_progress: 'done',
  done: 'pending',
  blocked: 'in_progress',
  skipped: 'pending',
};

function StepStatusIcon({ status }: { status: PlanStepStatus }) {
  switch (status) {
    case 'done':
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />;
    case 'in_progress':
      return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />;
    case 'blocked':
      return <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />;
    case 'skipped':
      return <MinusCircle className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />;
    default:
      return <Circle className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />;
  }
}

const STATUS_LABEL: Record<PlanStepStatus, string> = {
  pending: 'Ожидает',
  in_progress: 'В работе',
  done: 'Готово',
  blocked: 'Блокер',
  skipped: 'Пропущен',
};

export function AgentPlanPanel({
  plan,
  isAgentRunning = false,
  onAddUserComment,
  onUpdateStepStatus,
  onCreateManualPlan,
  onClearPlan,
}: AgentPlanPanelProps) {
  const [generalComment, setGeneralComment] = useState('');
  const [replyingStepId, setReplyingStepId] = useState<string | null>(null);
  const [stepCommentDraft, setStepCommentDraft] = useState('');
  const bindContextMenu = useContextMenuBinder();

  // Quick manual plan builder state when empty
  const [showManualBuilder, setShowManualBuilder] = useState(false);
  const [manualGoal, setManualGoal] = useState('');
  const [manualStepsText, setManualStepsText] = useState('');

  const summary = useMemo(() => summarizePlanProgress(plan), [plan]);
  const unreadUserComments = useMemo(() => getUnreadUserPlanComments(plan).length, [plan]);
  const generalComments = useMemo(
    () => (plan ? plan.comments.filter((c) => !c.stepId) : []),
    [plan],
  );

  const handleSubmitGeneral = (e: React.FormEvent) => {
    e.preventDefault();
    const text = generalComment.trim();
    if (!text) return;
    onAddUserComment(text);
    setGeneralComment('');
  };

  const handleSubmitStepComment = (e: React.FormEvent, stepId: string) => {
    e.preventDefault();
    const text = stepCommentDraft.trim();
    if (!text) return;
    onAddUserComment(text, stepId);
    setStepCommentDraft('');
    setReplyingStepId(null);
  };

  if (!plan) {
    return (
      <div className="flex flex-1 flex-col min-h-0 overflow-y-auto p-4 text-xs">
        <div className="my-auto space-y-3 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300/80 bg-white/60 text-slate-600 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-300">
            <ListChecks className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="text-[0.8125rem] font-semibold text-slate-900 dark:text-slate-100">
              План задачи ещё не создан
            </div>
            <p className="mx-auto max-w-[280px] text-[0.71875rem] leading-relaxed text-slate-500 dark:text-slate-400">
              При запуске новой задачи агент автоматически составит пошаговый план первым шагом и
              сразу начнёт выполнение без паузы.
            </p>
          </div>

          {!showManualBuilder ? (
            <button
              type="button"
              onClick={() => setShowManualBuilder(true)}
              data-testid="plan-manual-create-open"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              Задать план вручную
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const goal = manualGoal.trim();
                const steps = manualStepsText
                  .split(/\r?\n/)
                  .map((s) => s.replace(/^[-*\d.)\s]+/, '').trim())
                  .filter(Boolean);
                if (!goal || steps.length === 0) return;
                onCreateManualPlan(goal, steps);
                setManualGoal('');
                setManualStepsText('');
                setShowManualBuilder(false);
              }}
              className="mx-auto max-w-sm space-y-2 rounded-xl border border-slate-300/80 bg-white/75 p-3 text-left dark:border-slate-800 dark:bg-slate-900/65"
            >
              <input
                type="text"
                value={manualGoal}
                onChange={(e) => setManualGoal(e.target.value)}
                placeholder="Цель задачи (например: Исправить парсер и выпустить v0.1.20)"
                aria-label="Цель задачи"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <textarea
                rows={4}
                value={manualStepsText}
                onChange={(e) => setManualStepsText(e.target.value)}
                placeholder={'Шаги (каждый с новой строки):\n1. Изучить модуль\n2. Внести правки\n3. Запустить тесты'}
                aria-label="Список шагов плана"
                className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualBuilder(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="rounded-lg mwai-accent-btn px-3 py-1 text-xs font-semibold"
                >
                  Создать план
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 text-xs" data-testid="agent-plan-panel-body">
      {/* Plan header + progress bar */}
      <div className="shrink-0 space-y-1.5 border-b border-slate-300/70 px-2.5 py-1.5 dark:border-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[0.8125rem] font-semibold leading-snug text-slate-900 dark:text-slate-100">
              {plan.goal}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {summary.done}/{summary.total} шагов ({summary.percent}%)
              </span>
              {summary.inProgress > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-sky-700 dark:text-sky-400 font-medium">
                    в работе: {summary.inProgress}
                  </span>
                </>
              )}
              {summary.blocked > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    блокеров: {summary.blocked}
                  </span>
                </>
              )}
              {unreadUserComments > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    правок в очереди: {unreadUserComments}
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearPlan}
            title="Очистить текущий план"
            aria-label="Очистить текущий план"
            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${summary.percent}%` }}
          />
        </div>
      </div>

      {/* Scrollable steps + general comments */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2">
        {plan.steps.map((step, index) => {
          const isReplying = replyingStepId === step.id;
          const stepComments = plan.comments.filter((c) => c.stepId === step.id);
          return (
            <div
              key={step.id}
              data-testid={`plan-step-${step.id}`}
              {...bindContextMenu(() => ({
                title: `Шаг ${index + 1}`,
                items: [
                  {
                    id: 'step-comment',
                    label: 'Комментировать шаг',
                    icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
                    onSelect: () => {
                      setReplyingStepId(step.id);
                      setStepCommentDraft('');
                    },
                  },
                  {
                    id: 'step-done',
                    label: 'Отметить выполненным',
                    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                    disabled: step.status === 'done',
                    dividerBefore: true,
                    onSelect: () => onUpdateStepStatus(step.id, 'done'),
                  },
                  {
                    id: 'step-progress',
                    label: 'Поставить «В работе»',
                    icon: <Loader2 className="h-3.5 w-3.5" />,
                    disabled: step.status === 'in_progress',
                    onSelect: () => onUpdateStepStatus(step.id, 'in_progress'),
                  },
                  {
                    id: 'step-pending',
                    label: 'Вернуть в «Ожидает»',
                    icon: <Circle className="h-3.5 w-3.5" />,
                    disabled: step.status === 'pending',
                    onSelect: () => onUpdateStepStatus(step.id, 'pending'),
                  },
                  {
                    id: 'step-copy',
                    label: 'Скопировать текст шага',
                    icon: <Copy className="h-3.5 w-3.5" />,
                    dividerBefore: true,
                    onSelect: () => {
                      navigator.clipboard?.writeText(step.title).catch(() => {});
                    },
                  },
                ],
              }))}
              className={`rounded-xl border p-2.5 transition-colors ${
                step.status === 'in_progress'
                  ? 'border-sky-400/70 bg-sky-50/55 dark:border-sky-500/50 dark:bg-sky-950/25'
                  : step.status === 'blocked'
                    ? 'border-amber-400/70 bg-amber-50/55 dark:border-amber-500/45 dark:bg-amber-950/25'
                    : 'border-slate-300/70 bg-white/55 dark:border-slate-800 dark:bg-slate-900/45'
              }`}
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateStepStatus(step.id, NEXT_STATUS_CYCLE[step.status])}
                  title={`Статус: ${STATUS_LABEL[step.status]} (нажмите для переключения)`}
                  aria-label={`Переключить статус шага ${index + 1}`}
                  className="mt-0.5 shrink-0 rounded hover:opacity-80"
                >
                  <StepStatusIcon status={step.status} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-1.5">
                    <span
                      className={`text-[0.75rem] font-medium leading-snug ${
                        step.status === 'done'
                          ? 'text-slate-500 line-through dark:text-slate-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <span className="mr-1 font-mono text-[0.65625rem] text-slate-400 tabular-nums">
                        {index + 1}.
                      </span>
                      {step.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingStepId(isReplying ? null : step.id);
                        setStepCommentDraft('');
                      }}
                      title="Добавить комментарий или правку к этому шагу"
                      aria-label={`Комментировать шаг ${index + 1}`}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {step.aiNote && (
                    <div className="mt-1 text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.aiNote}
                    </div>
                  )}

                  {stepComments.length > 0 && (
                    <div className="mt-2 space-y-1.5 border-t border-slate-200/80 pt-1.5 dark:border-slate-800/80">
                      {stepComments.map((c) => (
                        <div
                          key={c.id}
                          className={`flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[0.6875rem] leading-snug ${
                            c.author === 'user'
                              ? 'bg-sky-500/10 text-slate-800 dark:bg-sky-500/15 dark:text-slate-100'
                              : 'bg-slate-200/60 text-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                          }`}
                        >
                          {c.author === 'user' ? (
                            <User className="mt-0.5 h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400" />
                          ) : (
                            <Bot className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="whitespace-pre-wrap break-words">{c.text}</span>
                            {c.author === 'user' && !c.acknowledged && (
                              <span className="ml-1.5 font-mono text-[0.59375rem] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                                · в работе
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {isReplying && (
                    <form
                      onSubmit={(e) => handleSubmitStepComment(e, step.id)}
                      className="mt-2 flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={stepCommentDraft}
                        onChange={(e) => setStepCommentDraft(e.target.value)}
                        placeholder="Правка к шагу (сразу применится)…"
                        aria-label={`Комментарий к шагу ${index + 1}`}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[0.71875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!stepCommentDraft.trim()}
                        aria-label="Отправить комментарий к шагу"
                        className="rounded-lg mwai-accent-btn p-1.5 disabled:opacity-40"
                      >
                        <CornerDownLeft className="h-3 w-3" />
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* General plan-level comments */}
        {generalComments.length > 0 && (
          <div className="pt-2 space-y-1.5">
            <div className="text-[0.65625rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Общие комментарии ({generalComments.length})
            </div>
            {generalComments.map((c) => (
              <div
                key={c.id}
                data-testid="plan-general-comment"
                className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 text-[0.71875rem] leading-snug ${
                  c.author === 'user'
                    ? 'border-sky-400/50 bg-sky-500/10 text-slate-900 dark:border-sky-500/40 dark:bg-sky-950/35 dark:text-slate-100'
                    : 'border-slate-300/70 bg-white/60 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                {c.author === 'user' ? (
                  <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                ) : (
                  <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="whitespace-pre-wrap break-words">{c.text}</div>
                  {c.author === 'user' && !c.acknowledged && (
                    <div className="mt-0.5 text-[0.625rem] font-medium text-sky-700 dark:text-sky-300">
                      Передано агенту в приоритет
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom composer: immediately injects user comment into running agent loop or triggers fix */}
      <form
        onSubmit={handleSubmitGeneral}
        className="shrink-0 border-t border-slate-300/70 bg-white/55 p-2.5 dark:border-slate-800 dark:bg-slate-950/55"
      >
        <div className="mb-1 flex items-center justify-between text-[0.65625rem] text-slate-500 dark:text-slate-400">
          <span>
            {isAgentRunning
              ? 'Комментарий сразу вклинится в следующий шаг агента'
              : 'Комментарий сразу запустит доработку по плану'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={generalComment}
            onChange={(e) => setGeneralComment(e.target.value)}
            placeholder="Добавить комментарий или правку к плану…"
            aria-label="Комментарий к плану задачи"
            data-testid="plan-comment-input"
            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!generalComment.trim()}
            data-testid="plan-comment-submit"
            aria-label="Отправить комментарий к плану"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg mwai-accent-btn px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
}
