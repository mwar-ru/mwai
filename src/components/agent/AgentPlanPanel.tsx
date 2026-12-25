import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  CornerDownLeft,
  FileText,
  GitBranchPlus,
  HelpCircle,
  ListChecks,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  MinusCircle,
  Send,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type {
  PlanQuestionAnswer,
  PlanStepStatus,
  ProjectTaskPlan,
} from '../../types/mwai';
import { getUnreadUserPlanComments, summarizePlanProgress } from '../../core/agentPlan';
import { useContextMenuBinder } from '../ui/ContextMenu';

interface AgentPlanPanelProps {
  plan?: ProjectTaskPlan;
  isAgentRunning?: boolean;
  onAddUserComment: (text: string, stepId?: string) => void;
  onUpdateStepStatus: (stepId: string, status: PlanStepStatus) => void;
  onUpdateSubStepStatus?: (stepId: string, subStepId: string, status: PlanStepStatus) => void;
  onSplitStep?: (stepId: string, substeps: string[]) => void;
  onSubmitQuestionnaire?: (answers: PlanQuestionAnswer[]) => void;
  focusQuestionnaireNonce?: number;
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

function StepStatusIcon({
  status,
  compact = false,
}: {
  status: PlanStepStatus;
  compact?: boolean;
}) {
  const sizeClass = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';
  switch (status) {
    case 'done':
      return <CheckCircle2 className={`${sizeClass} shrink-0 text-emerald-600 dark:text-emerald-400`} />;
    case 'in_progress':
      return (
        <Loader2 className={`${sizeClass} shrink-0 animate-spin text-sky-600 dark:text-sky-400`} />
      );
    case 'blocked':
      return <AlertCircle className={`${sizeClass} shrink-0 text-amber-600 dark:text-amber-400`} />;
    case 'skipped':
      return <MinusCircle className={`${sizeClass} shrink-0 text-slate-400 dark:text-slate-500`} />;
    default:
      return <Circle className={`${sizeClass} shrink-0 text-slate-400 dark:text-slate-500`} />;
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
  onUpdateSubStepStatus,
  onSplitStep,
  onSubmitQuestionnaire,
  focusQuestionnaireNonce = 0,
  onCreateManualPlan,
  onClearPlan,
}: AgentPlanPanelProps) {
  const [generalComment, setGeneralComment] = useState('');
  const [replyingStepId, setReplyingStepId] = useState<string | null>(null);
  const [stepCommentDraft, setStepCommentDraft] = useState('');
  const [splittingStepId, setSplittingStepId] = useState<string | null>(null);
  const [splitSubstepsDraft, setSplitSubstepsDraft] = useState('');
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const bindContextMenu = useContextMenuBinder();

  // Multi-step questionnaire state
  const [qStepIndex, setQStepIndex] = useState(0);
  const [qSelectedById, setQSelectedById] = useState<Record<string, string[]>>({});
  const [qCustomById, setQCustomById] = useState<Record<string, string>>({});
  const [qResultsOpen, setQResultsOpen] = useState(true);
  const questionnaireRef = useRef<HTMLDivElement>(null);

  const questionnaireId = plan?.questionnaire?.id ?? null;
  useEffect(() => {
    setQStepIndex(0);
    setQSelectedById({});
    setQCustomById({});
    setQResultsOpen(true);
  }, [questionnaireId]);

  useEffect(() => {
    if (focusQuestionnaireNonce > 0 && questionnaireRef.current) {
      questionnaireRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusQuestionnaireNonce]);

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

  const toggleStepExpanded = (stepId: string) => {
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const expandableStepIds = useMemo(() => {
    if (!plan) return [];
    return plan.steps
      .filter((step) => {
        const hasNote = Boolean(step.aiNote?.trim());
        const hasSubsteps = Boolean(step.substeps && step.substeps.length > 0);
        const hasComments = plan.comments.some((c) => c.stepId === step.id);
        return hasNote || hasSubsteps || hasComments;
      })
      .map((s) => s.id);
  }, [plan]);

  const allExpanded =
    expandableStepIds.length > 0 && expandableStepIds.every((id) => Boolean(expandedStepIds[id]));

  const toggleAllExpanded = () => {
    if (allExpanded) {
      setExpandedStepIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const id of expandableStepIds) {
        next[id] = true;
      }
      setExpandedStepIds(next);
    }
  };

  const openStepComment = (stepId: string) => {
    setSplittingStepId(null);
    setReplyingStepId((prev) => (prev === stepId ? null : stepId));
    setStepCommentDraft('');
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: true }));
  };

  const openStepSplit = (stepId: string, existingSubsteps?: string[]) => {
    setReplyingStepId(null);
    setSplittingStepId((prev) => (prev === stepId ? null : stepId));
    setSplitSubstepsDraft(existingSubsteps && existingSubsteps.length > 0 ? existingSubsteps.join('\n') : '');
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: true }));
  };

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
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: true }));
  };

  const handleSubmitStepSplit = (e: React.FormEvent, stepId: string) => {
    e.preventDefault();
    if (!onSplitStep) return;
    const lines = splitSubstepsDraft
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    onSplitStep(stepId, lines);
    setSplitSubstepsDraft('');
    setSplittingStepId(null);
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: true }));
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
                placeholder="Цель задачи (например: Исправить парсер и выпустить v0.7.5)"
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
            <div className="text-[0.78125rem] font-semibold leading-snug text-slate-900 dark:text-slate-100">
              {plan.goal}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.65625rem] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {summary.done}/{summary.total} шагов ({summary.percent}%)
              </span>
              {summary.substepsTotal > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    подшаги: {summary.substepsDone}/{summary.substepsTotal}
                  </span>
                </>
              )}
              {summary.inProgress > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-sky-700 dark:text-sky-400">
                    в работе: {summary.inProgress}
                  </span>
                </>
              )}
              {summary.blocked > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    блокеров: {summary.blocked}
                  </span>
                </>
              )}
              {unreadUserComments > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    правок в очереди: {unreadUserComments}
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {expandableStepIds.length > 0 && (
              <button
                type="button"
                onClick={toggleAllExpanded}
                data-testid="plan-toggle-expand-all"
                title={allExpanded ? 'Свернуть подробности всех шагов' : 'Развернуть подробности всех шагов'}
                aria-label={allExpanded ? 'Свернуть все шаги' : 'Развернуть все шаги'}
                className="rounded-md px-1.5 py-0.5 text-[0.625rem] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                {allExpanded ? 'Свернуть' : 'Подробнее'}
              </button>
            )}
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
        </div>

        <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${summary.percent}%` }}
          />
        </div>
      </div>

      {/* Scrollable compact steps + questionnaire + general comments */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1.5">
        {plan.questionnaire && (() => {
          const q = plan.questionnaire;
          if (q.status === 'submitted') {
            return (
              <div
                ref={questionnaireRef}
                data-testid="plan-questionnaire-results"
                className="mb-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/8 dark:bg-emerald-950/25"
              >
                <button
                  type="button"
                  aria-expanded={qResultsOpen}
                  onClick={() => setQResultsOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate text-[0.71875rem] font-semibold text-emerald-900 dark:text-emerald-200">
                      {q.title || 'Ответы на уточнения'} ({q.questions.length})
                    </span>
                  </div>
                  {qResultsOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-emerald-600/80 dark:text-emerald-400/80" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-emerald-600/80 dark:text-emerald-400/80" />
                  )}
                </button>
                {qResultsOpen && (
                  <div className="border-t border-emerald-500/20 px-2.5 py-2 space-y-1.5 text-[0.6875rem]">
                    {q.questions.map((item, qIdx) => {
                      const ans = q.answers.find((a) => a.questionId === item.id);
                      const chosenLabels = (ans?.selectedOptionIds ?? [])
                        .map((oid) => item.options.find((o) => o.id === oid)?.label ?? oid)
                        .filter(Boolean);
                      const parts = [...chosenLabels];
                      if (ans?.customText?.trim()) parts.push(ans.customText.trim());
                      return (
                        <div key={item.id} className="leading-snug">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {qIdx + 1}. {item.question}
                          </div>
                          <div className="mt-0.5 text-emerald-800 dark:text-emerald-300">
                            → {parts.length > 0 ? parts.join(' · ') : 'Без ответа'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          const totalQ = q.questions.length;
          const safeIdx = Math.max(0, Math.min(qStepIndex, Math.max(0, totalQ - 1)));
          const currentQ = q.questions[safeIdx];
          if (!currentQ) return null;

          const selectedIds = qSelectedById[currentQ.id] ?? [];
          const customValue = qCustomById[currentQ.id] ?? '';

          const toggleOption = (optId: string) => {
            setQSelectedById((prev) => {
              const cur = prev[currentQ.id] ?? [];
              if (currentQ.multiSelect) {
                const next = cur.includes(optId)
                  ? cur.filter((id) => id !== optId)
                  : [...cur, optId];
                return { ...prev, [currentQ.id]: next };
              }
              return { ...prev, [currentQ.id]: cur[0] === optId ? [] : [optId] };
            });
          };

          const hasAnyAnswerForQ = (qid: string) =>
            (qSelectedById[qid]?.length ?? 0) > 0 || Boolean((qCustomById[qid] ?? '').trim());

          const answeredCount = q.questions.filter((item) => hasAnyAnswerForQ(item.id)).length;

          const handleSubmitAll = () => {
            if (!onSubmitQuestionnaire) return;
            const payload: PlanQuestionAnswer[] = q.questions.map((item) => ({
              questionId: item.id,
              selectedOptionIds: qSelectedById[item.id] ?? [],
              customText: (qCustomById[item.id] ?? '').trim() || undefined,
            }));
            onSubmitQuestionnaire(payload);
          };

          return (
            <div
              ref={questionnaireRef}
              data-testid="plan-questionnaire-wizard"
              className="mb-2 rounded-xl border mwai-accent-soft p-2.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[0.75rem] font-semibold">
                    <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{q.title || 'Уточняющие вопросы'}</span>
                  </div>
                  {q.intro && (
                    <p className="mt-0.5 text-[0.6875rem] opacity-85 leading-snug">{q.intro}</p>
                  )}
                </div>
                <span className="shrink-0 rounded-md border border-current/25 px-1.5 py-0.5 font-mono text-[0.625rem] tabular-nums">
                  {safeIdx + 1}/{totalQ}
                </span>
              </div>

              {/* Step pills for quick jumping */}
              {totalQ > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  {q.questions.map((item, i) => {
                    const isActive = i === safeIdx;
                    const isDone = hasAnyAnswerForQ(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setQStepIndex(i)}
                        aria-label={`Вопрос ${i + 1}`}
                        className={`inline-flex h-5 min-w-[22px] items-center justify-center rounded px-1.5 font-mono text-[0.625rem] font-semibold transition-colors ${
                          isActive
                            ? 'mwai-accent-btn'
                            : isDone
                              ? 'border border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border border-slate-400/35 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                        }`}
                      >
                        {isDone && !isActive ? <Check className="h-2.5 w-2.5" /> : i + 1}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active question */}
              <div className="space-y-1.5">
                <div className="text-[0.75rem] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                  {safeIdx + 1}. {currentQ.question}
                  {currentQ.multiSelect && (
                    <span className="ml-1.5 text-[0.625rem] font-normal opacity-75">
                      (можно выбрать несколько)
                    </span>
                  )}
                </div>

                {currentQ.options.length > 0 && (
                  <div className="space-y-1">
                    {currentQ.options.map((opt) => {
                      const active = selectedIds.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`plan-question-option-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => toggleOption(opt.id)}
                          className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[0.71875rem] transition-colors ${
                            active
                              ? 'border-sky-500 bg-sky-500/15 text-slate-900 dark:border-sky-400 dark:bg-sky-500/20 dark:text-white'
                              : 'border-slate-300/80 bg-white/80 text-slate-800 hover:bg-white dark:border-slate-700/80 dark:bg-slate-900/75 dark:text-slate-200 dark:hover:bg-slate-900'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded${
                              currentQ.multiSelect ? '' : '-full'
                            } border ${
                              active
                                ? 'border-sky-500 bg-sky-500 text-white'
                                : 'border-slate-400/70 dark:border-slate-600'
                            }`}
                          >
                            {active && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5 font-medium">
                              <span>{opt.label}</span>
                              {opt.recommended && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[0.59375rem] font-semibold text-emerald-700 dark:text-emerald-300">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  Рекомендуется
                                </span>
                              )}
                            </span>
                            {opt.description && (
                              <span className="mt-0.5 block text-[0.65625rem] text-slate-500 dark:text-slate-400">
                                {opt.description}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Always-available custom text answer */}
                <input
                  type="text"
                  data-testid="plan-question-custom-input"
                  value={customValue}
                  onChange={(e) =>
                    setQCustomById((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (safeIdx < totalQ - 1) {
                        setQStepIndex(safeIdx + 1);
                      } else if (answeredCount > 0) {
                        handleSubmitAll();
                      }
                    }
                  }}
                  placeholder="Свой вариант или пояснение…"
                  aria-label="Свой вариант ответа или пояснение"
                  className="w-full rounded-lg border border-slate-300/90 bg-white/95 px-2.5 py-1.5 text-[0.71875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-100"
                />
              </div>

              {/* Navigation & Submit */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={safeIdx === 0}
                  onClick={() => setQStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300/80 bg-white/75 px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-white disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200"
                >
                  <ChevronLeft className="h-3 w-3" />
                  Назад
                </button>
                {safeIdx < totalQ - 1 ? (
                  <button
                    type="button"
                    data-testid="plan-questionnaire-next"
                    onClick={() => setQStepIndex((i) => Math.min(totalQ - 1, i + 1))}
                    className="inline-flex items-center gap-1 rounded-lg mwai-accent-btn px-2.5 py-1 text-[0.6875rem] font-semibold"
                  >
                    Далее
                    <ChevronRight className="h-3 w-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="plan-questionnaire-submit"
                    disabled={!onSubmitQuestionnaire || answeredCount === 0}
                    onClick={handleSubmitAll}
                    className="inline-flex items-center gap-1 rounded-lg mwai-accent-btn px-3 py-1 text-[0.6875rem] font-semibold disabled:opacity-45"
                  >
                    <Send className="h-3 w-3" />
                    Отправить ответы ({answeredCount}/{totalQ})
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {plan.steps.map((step, index) => {
          const isReplying = replyingStepId === step.id;
          const isSplitting = splittingStepId === step.id;
          const stepComments = plan.comments.filter((c) => c.stepId === step.id);
          const substeps = step.substeps ?? [];
          const substepsDone = substeps.filter(
            (sub) => sub.status === 'done' || sub.status === 'skipped',
          ).length;
          const hasNote = Boolean(step.aiNote?.trim());
          const hasDetails = hasNote || stepComments.length > 0 || substeps.length > 0;
          const hasUnreadStepComments = stepComments.some(
            (c) => c.author === 'user' && !c.acknowledged,
          );
          const isExpanded = Boolean(expandedStepIds[step.id]) || isReplying || isSplitting;
          const activeSubStep =
            substeps.find((s) => s.status === 'in_progress') ??
            (step.status === 'in_progress'
              ? substeps.find((s) => s.status === 'pending')
              : undefined);

          return (
            <div
              key={step.id}
              data-testid={`plan-step-${step.id}`}
              data-expanded={isExpanded ? 'true' : 'false'}
              {...bindContextMenu(() => ({
                title: `Шаг ${index + 1}`,
                items: [
                  ...(hasDetails
                    ? [
                        {
                          id: 'step-toggle-details',
                          label: isExpanded ? 'Свернуть подробности' : 'Развернуть подробности',
                          icon: isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ),
                          onSelect: () => toggleStepExpanded(step.id),
                        },
                      ]
                    : []),
                  {
                    id: 'step-comment',
                    label: 'Комментировать шаг',
                    icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
                    onSelect: () => openStepComment(step.id),
                  },
                  ...(onSplitStep
                    ? [
                        {
                          id: 'step-split',
                          label:
                            substeps.length > 0 ? 'Изменить подшаги' : 'Разбить на подшаги',
                          icon: <GitBranchPlus className="h-3.5 w-3.5" />,
                          onSelect: () =>
                            openStepSplit(
                              step.id,
                              substeps.map((s) => s.title),
                            ),
                        },
                      ]
                    : []),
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
              className={`rounded-lg border px-2 py-1.5 transition-colors ${
                step.status === 'in_progress'
                  ? 'border-sky-400/70 bg-sky-50/55 dark:border-sky-500/50 dark:bg-sky-950/25'
                  : step.status === 'blocked'
                    ? 'border-amber-400/70 bg-amber-50/55 dark:border-amber-500/45 dark:bg-amber-950/25'
                    : 'border-slate-300/70 bg-white/55 dark:border-slate-800 dark:bg-slate-900/45'
              }`}
            >
              {/* Compact primary row */}
              <div className="flex items-start gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateStepStatus(step.id, NEXT_STATUS_CYCLE[step.status])}
                  title={`Статус: ${STATUS_LABEL[step.status]} (нажмите для переключения)`}
                  aria-label={`Переключить статус шага ${index + 1}`}
                  className="mt-0.5 shrink-0 rounded hover:opacity-80"
                >
                  <StepStatusIcon status={step.status} compact />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-1">
                    {hasDetails ? (
                      <button
                        type="button"
                        onClick={() => toggleStepExpanded(step.id)}
                        data-testid={`plan-step-toggle-${step.id}`}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Свернуть' : 'Развернуть'} подробности шага ${index + 1}`}
                        className="group min-w-0 flex-1 text-left"
                      >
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
                        {!isExpanded && activeSubStep && (
                          <div className="mt-0.5 truncate text-[0.65625rem] text-sky-700 dark:text-sky-300">
                            ↳ {activeSubStep.title}
                          </div>
                        )}
                      </button>
                    ) : (
                      <div className="min-w-0 flex-1">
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
                      </div>
                    )}

                    {/* Compact right-hand indicators & actions */}
                    <div className="flex shrink-0 items-center gap-0.5">
                      {substeps.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleStepExpanded(step.id)}
                          title={`Подшаги: ${substepsDone} из ${substeps.length}`}
                          className="rounded px-1 py-0.5 font-mono text-[0.59375rem] text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800 tabular-nums"
                        >
                          {substepsDone}/{substeps.length}
                        </button>
                      )}
                      {hasNote && !isExpanded && (
                        <button
                          type="button"
                          onClick={() => toggleStepExpanded(step.id)}
                          title="Есть отчёт по шагу — нажмите, чтобы развернуть"
                          aria-label={`Показать отчёт шага ${index + 1}`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <FileText className="h-3 w-3" />
                        </button>
                      )}
                      {stepComments.length > 0 && !isExpanded && (
                        <button
                          type="button"
                          onClick={() => toggleStepExpanded(step.id)}
                          title={`Комментарии: ${stepComments.length}`}
                          aria-label={`Показать комментарии шага ${index + 1}`}
                          className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[0.59375rem] tabular-nums ${
                            hasUnreadStepComments
                              ? 'bg-sky-500/15 font-semibold text-sky-700 dark:text-sky-300'
                              : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <MessageSquare className="h-2.5 w-2.5" />
                          {stepComments.length}
                        </button>
                      )}
                      {onSplitStep && (
                        <button
                          type="button"
                          onClick={() =>
                            openStepSplit(
                              step.id,
                              substeps.map((s) => s.title),
                            )
                          }
                          data-testid={`plan-step-split-${step.id}`}
                          title={substeps.length > 0 ? 'Изменить подшаги' : 'Разбить шаг на подшаги'}
                          aria-label={`Разбить шаг ${index + 1} на подшаги`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <GitBranchPlus className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openStepComment(step.id)}
                        title="Добавить комментарий или правку к этому шагу"
                        aria-label={`Комментировать шаг ${index + 1}`}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        <MessageSquarePlus className="h-3 w-3" />
                      </button>
                      {hasDetails && (
                        <button
                          type="button"
                          onClick={() => toggleStepExpanded(step.id)}
                          data-testid={`plan-step-expand-${step.id}`}
                          aria-expanded={isExpanded}
                          title={isExpanded ? 'Свернуть подробности' : 'Развернуть подробности'}
                          aria-label={`${isExpanded ? 'Свернуть' : 'Развернуть'} шаг ${index + 1}`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded details: sub-steps, AI report note, comments, inline forms */}
                  {isExpanded && (
                    <div
                      data-testid={`plan-step-details-${step.id}`}
                      className="mt-1.5 space-y-1.5 border-t border-slate-200/75 pt-1.5 dark:border-slate-800/80"
                    >
                      {substeps.length > 0 && (
                        <div className="space-y-1" data-testid={`plan-step-substeps-${step.id}`}>
                          {substeps.map((sub, subIdx) => (
                            <div
                              key={sub.id}
                              data-testid={`plan-substep-${sub.id}`}
                              className="flex items-start gap-1.5 rounded-md bg-slate-100/75 px-1.5 py-1 dark:bg-slate-950/45"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSubStepStatus?.(
                                    step.id,
                                    sub.id,
                                    NEXT_STATUS_CYCLE[sub.status],
                                  )
                                }
                                title={`Подшаг ${index + 1}.${subIdx + 1}: ${STATUS_LABEL[sub.status]} (нажмите для переключения)`}
                                aria-label={`Переключить статус подшага ${index + 1}.${subIdx + 1}`}
                                className="mt-0.5 shrink-0 rounded hover:opacity-80"
                              >
                                <StepStatusIcon status={sub.status} compact />
                              </button>
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-[0.6875rem] leading-snug ${
                                    sub.status === 'done'
                                      ? 'text-slate-500 line-through dark:text-slate-400'
                                      : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="mr-1 font-mono text-[0.625rem] text-slate-400 tabular-nums">
                                    {index + 1}.{subIdx + 1}
                                  </span>
                                  {sub.title}
                                </div>
                                {sub.aiNote && (
                                  <div className="mt-0.5 text-[0.65625rem] leading-snug text-slate-500 dark:text-slate-400">
                                    {sub.aiNote}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {hasNote && (
                        <div
                          data-testid={`plan-step-note-${step.id}`}
                          className="rounded-md bg-slate-100/70 px-2 py-1 text-[0.6875rem] leading-relaxed text-slate-600 dark:bg-slate-950/50 dark:text-slate-300"
                        >
                          {step.aiNote}
                        </div>
                      )}

                      {stepComments.length > 0 && (
                        <div className="space-y-1" data-testid={`plan-step-comments-${step.id}`}>
                          {stepComments.map((c) => (
                            <div
                              key={c.id}
                              className={`flex items-start gap-1.5 rounded-md px-2 py-1 text-[0.6875rem] leading-snug ${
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

                      {isSplitting && onSplitStep && (
                        <form
                          onSubmit={(e) => handleSubmitStepSplit(e, step.id)}
                          data-testid={`plan-step-split-form-${step.id}`}
                          className="space-y-1.5 rounded-md border border-slate-300/80 bg-white/80 p-1.5 dark:border-slate-700 dark:bg-slate-950/70"
                        >
                          <textarea
                            rows={3}
                            autoFocus
                            value={splitSubstepsDraft}
                            onChange={(e) => setSplitSubstepsDraft(e.target.value)}
                            placeholder={'Подшаги (каждый с новой строки):\n1. Проверить конфиг\n2. Прогнать тесты'}
                            aria-label={`Подшаги для шага ${index + 1}`}
                            className="w-full resize-none rounded border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSplittingStepId(null)}
                              className="rounded px-2 py-0.5 text-[0.65625rem] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                            >
                              Отмена
                            </button>
                            <button
                              type="submit"
                              disabled={!splitSubstepsDraft.trim()}
                              className="rounded mwai-accent-btn px-2 py-0.5 text-[0.65625rem] font-semibold disabled:opacity-40"
                            >
                              Сохранить подшаги
                            </button>
                          </div>
                        </form>
                      )}

                      {isReplying && (
                        <form
                          onSubmit={(e) => handleSubmitStepComment(e, step.id)}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={stepCommentDraft}
                            onChange={(e) => setStepCommentDraft(e.target.value)}
                            placeholder="Правка к шагу (сразу применится)…"
                            aria-label={`Комментарий к шагу ${index + 1}`}
                            className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            disabled={!stepCommentDraft.trim()}
                            aria-label="Отправить комментарий к шагу"
                            className="rounded-md mwai-accent-btn p-1.5 disabled:opacity-40"
                          >
                            <CornerDownLeft className="h-3 w-3" />
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* General plan-level comments */}
        {generalComments.length > 0 && (
          <div className="pt-2 space-y-1">
            <div className="text-[0.625rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Общие комментарии ({generalComments.length})
            </div>
            {generalComments.map((c) => (
              <div
                key={c.id}
                data-testid="plan-general-comment"
                className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[0.6875rem] leading-snug ${
                  c.author === 'user'
                    ? 'border-sky-400/50 bg-sky-500/10 text-slate-900 dark:border-sky-500/40 dark:bg-sky-950/35 dark:text-slate-100'
                    : 'border-slate-300/70 bg-white/60 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
                }`}
              >
                {c.author === 'user' ? (
                  <User className="mt-0.5 h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400" />
                ) : (
                  <Bot className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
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
        className="shrink-0 border-t border-slate-300/70 bg-white/55 p-2 dark:border-slate-800 dark:bg-slate-950/55"
      >
        <div className="mb-1 flex items-center justify-between text-[0.625rem] text-slate-500 dark:text-slate-400">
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
            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!generalComment.trim()}
            data-testid="plan-comment-submit"
            aria-label="Отправить комментарий к плану"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg mwai-accent-btn px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
}
