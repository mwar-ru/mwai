import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  CornerDownLeft,
  FileCheck2,
  FileText,
  GitBranchPlus,
  HelpCircle,
  History,
  Layers,
  ListChecks,
  Loader2,
  LocateFixed,
  MessageSquare,
  MessageSquarePlus,
  MinusCircle,
  RotateCcw,
  Send,
  Sparkles,
  Timer,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import type {
  PlanQuestionAnswer,
  PlanStep,
  PlanStepStatus,
  ProjectTaskPlan,
} from '../../types/mwai';
import {
  formatCountdownDuration,
  getUnreadUserPlanComments,
  hasNestedPlanTree,
  resolveActivePlanStepSummary,
  summarizePlanProgress,
  summarizePlanProgressByDepth,
  type PlanProgressLevelTier,
} from '../../core/agentPlan';
import { useContextMenuBinder } from '../ui/ContextMenu';

export interface PlanHeaderState {
  hasPlan: boolean;
  hasActiveNode: boolean;
  followActiveStep: boolean;
  expandableCount: number;
  allExpanded: boolean;
  historyCount: number;
  isTreePlan: boolean;
  progressLevels: PlanProgressLevelTier[];
  overallPercent: number;
}

interface AgentPlanPanelProps {
  plan?: ProjectTaskPlan;
  planHistory?: ProjectTaskPlan[];
  isAgentRunning?: boolean;
  autonomousEnabled?: boolean;
  autonomousDelaySec?: number;
  onToggleAutonomousEnabled?: (enabled: boolean) => void;
  hideModeBar?: boolean;
  viewMode?: 'current' | 'history';
  onViewModeChange?: (mode: 'current' | 'history') => void;
  scrollToActiveNonce?: number;
  toggleExpandAllNonce?: number;
  onHeaderStateChange?: (state: PlanHeaderState) => void;
  onAddUserComment: (text: string, stepId?: string) => void;
  onUpdateStepStatus: (stepId: string, status: PlanStepStatus) => void;
  onUpdateSubStepStatus?: (stepId: string, subStepId: string, status: PlanStepStatus) => void;
  onSplitStep?: (stepId: string, substeps: string[]) => void;
  onRemoveStep?: (stepId: string, subStepId?: string) => void;
  onSubmitQuestionnaire?: (answers: PlanQuestionAnswer[]) => void;
  focusQuestionnaireNonce?: number;
  onCreateManualPlan: (goal: string, steps: string[]) => void;
  onClearPlan: (options?: { archive?: boolean }) => void;
  onRestoreHistoryPlan?: (planId: string) => void;
  onDeleteHistoryPlan?: (planId: string) => void;
  onClearPlanHistory?: () => void;
}

const NEXT_STATUS_CYCLE: Record<PlanStepStatus, PlanStepStatus> = {
  pending: 'in_progress',
  in_progress: 'done',
  done: 'pending',
  blocked: 'in_progress',
  manual_review: 'done',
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
    case 'manual_review':
      return <UserCheck className={`${sizeClass} shrink-0 text-violet-600 dark:text-violet-400`} />;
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
  manual_review: 'Ручной контроль',
  skipped: 'Пропущен',
};

const ARCHIVE_REASON_LABEL: Record<'completed' | 'replaced' | 'manual', string> = {
  completed: 'Завершён',
  replaced: 'Заменён',
  manual: 'В архиве',
};

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function collectExpandableIds(plan: ProjectTaskPlan): string[] {
  const ids: string[] = [];
  const walk = (nodes: PlanStep[]) => {
    for (const step of nodes) {
      const hasNote = Boolean(step.aiNote?.trim());
      const hasGoal = Boolean(step.goal?.trim() && step.goal.trim() !== step.title.trim());
      const hasReport = Boolean(step.report);
      const hasChildren = Boolean(step.children && step.children.length > 0);
      const hasSubsteps = Boolean(step.substeps && step.substeps.length > 0);
      const hasComments = plan.comments.some((c) => c.stepId === step.id);
      if (hasNote || hasGoal || hasReport || hasChildren || hasSubsteps || hasComments) {
        ids.push(step.id);
      }
      if (step.children && step.children.length > 0) {
        walk(step.children);
      }
    }
  };
  walk(plan.steps);
  return ids;
}

function HistoryTreePreview({ steps, depth = 0 }: { steps: PlanStep[]; depth?: number }) {
  return (
    <div className={depth > 0 ? 'ml-3 mt-1 space-y-1 border-l border-slate-300/60 pl-2 dark:border-slate-700/70' : 'space-y-1'}>
      {steps.map((step, idx) => (
        <div key={step.id} className="space-y-0.5">
          <div className="flex items-start gap-1.5 text-[0.6875rem] leading-snug">
            <StepStatusIcon status={step.status} compact />
            <div className="min-w-0 flex-1">
              <span
                className={
                  step.status === 'done'
                    ? 'text-slate-500 line-through dark:text-slate-400'
                    : 'text-slate-800 dark:text-slate-200'
                }
              >
                <span className="mr-1 font-mono text-[0.625rem] text-slate-400 tabular-nums">
                  {idx + 1}.
                </span>
                {step.title}
              </span>
              {step.aiNote && (
                <div className="text-[0.625rem] text-slate-500 dark:text-slate-400">
                  {step.aiNote}
                </div>
              )}
              {step.report?.summary && (
                <div className="mt-0.5 rounded bg-emerald-500/8 px-1.5 py-0.5 text-[0.625rem] text-emerald-800 dark:text-emerald-300">
                  Итог этапа: {step.report.summary}
                </div>
              )}
            </div>
          </div>
          {step.children && step.children.length > 0 && (
            <HistoryTreePreview steps={step.children} depth={depth + 1} />
          )}
          {step.substeps && step.substeps.length > 0 && (
            <div className="ml-4 space-y-0.5 border-l border-slate-300/50 pl-2 dark:border-slate-700/60">
              {step.substeps.map((sub, subIdx) => (
                <div key={sub.id} className="flex items-start gap-1 text-[0.65625rem] text-slate-600 dark:text-slate-400">
                  <StepStatusIcon status={sub.status} compact />
                  <span>
                    {idx + 1}.{subIdx + 1} {sub.title}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function AgentPlanPanel({
  plan,
  planHistory = [],
  isAgentRunning = false,
  autonomousEnabled = false,
  autonomousDelaySec = 60,
  onToggleAutonomousEnabled,
  hideModeBar = false,
  viewMode: controlledViewMode,
  onViewModeChange,
  scrollToActiveNonce = 0,
  toggleExpandAllNonce = 0,
  onHeaderStateChange,
  onAddUserComment,
  onUpdateStepStatus,
  onUpdateSubStepStatus,
  onSplitStep,
  onRemoveStep,
  onSubmitQuestionnaire,
  focusQuestionnaireNonce = 0,
  onCreateManualPlan,
  onClearPlan,
  onRestoreHistoryPlan,
  onDeleteHistoryPlan,
  onClearPlanHistory,
}: AgentPlanPanelProps) {
  const [internalViewMode, setInternalViewMode] = useState<'current' | 'history'>('current');
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (mode: 'current' | 'history') => {
    if (onViewModeChange) onViewModeChange(mode);
    else setInternalViewMode(mode);
  };
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [globalReportOpen, setGlobalReportOpen] = useState(true);

  const [generalComment, setGeneralComment] = useState('');
  const [replyingStepId, setReplyingStepId] = useState<string | null>(null);
  const [stepCommentDraft, setStepCommentDraft] = useState('');
  const [splittingStepId, setSplittingStepId] = useState<string | null>(null);
  const [splitSubstepsDraft, setSplitSubstepsDraft] = useState('');
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [rootExpanded, setRootExpanded] = useState(false);
  const [followActiveStep, setFollowActiveStep] = useState(true);
  const bindContextMenu = useContextMenuBinder();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stepNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevActiveNodeIdRef = useRef<string | null>(null);
  const followActiveStepRef = useRef(true);
  const programmaticScrollUntilRef = useRef(0);

  followActiveStepRef.current = followActiveStep;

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
    if (focusQuestionnaireNonce > 0) {
      setViewMode('current');
      if (questionnaireRef.current) {
        questionnaireRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [focusQuestionnaireNonce]);

  // Quick manual plan builder state when empty
  const [showManualBuilder, setShowManualBuilder] = useState(false);
  const [manualGoal, setManualGoal] = useState('');
  const [manualStepsText, setManualStepsText] = useState('');

  const summary = useMemo(() => summarizePlanProgress(plan), [plan]);
  const progressLevels = useMemo(() => summarizePlanProgressByDepth(plan, 3), [plan]);
  const activeSummary = useMemo(() => resolveActivePlanStepSummary(plan), [plan]);
  const unreadUserComments = useMemo(() => getUnreadUserPlanComments(plan).length, [plan]);
  const generalComments = useMemo(
    () => (plan ? plan.comments.filter((c) => !c.stepId) : []),
    [plan],
  );
  const isTreePlan = useMemo(() => hasNestedPlanTree(plan), [plan]);

  // Reset root collapse & follow state when switching to a different plan
  const currentPlanId = plan?.id ?? null;
  useEffect(() => {
    setRootExpanded(false);
    setFollowActiveStep(true);
    followActiveStepRef.current = true;
    prevActiveNodeIdRef.current = null;
  }, [currentPlanId]);

  // Automatically expand active branch and smoothly scroll to newly active node while follow is enabled
  const activeNodeId = activeSummary?.activeNodeId ?? null;
  const activeAncestorKey = activeSummary?.activeAncestorIds.join('|') ?? '';

  const expandAncestorsForActive = () => {
    if (!activeAncestorKey) return;
    const ancestorIds = activeAncestorKey.split('|').filter(Boolean);
    setExpandedStepIds((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of ancestorIds) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const scrollToActiveNode = (targetId: string, behavior: ScrollBehavior = 'smooth') => {
    const performScroll = () => {
      const container = scrollContainerRef.current;
      const targetEl = stepNodeRefs.current.get(targetId);
      if (!container || !targetEl) return;

      const cRect = container.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      const deltaTop = tRect.top - cRect.top;
      const desiredTop = Math.max(
        0,
        container.scrollTop +
          deltaTop -
          Math.max(16, Math.round((container.clientHeight - tRect.height) * 0.25)),
      );
      programmaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 900 : 120);
      container.scrollTo({ top: desiredTop, behavior });
    };

    window.requestAnimationFrame(() => {
      if (stepNodeRefs.current.has(targetId)) {
        performScroll();
      } else {
        window.requestAnimationFrame(performScroll);
      }
    });
  };

  const handleManualScrollToActive = () => {
    if (!activeNodeId) return;
    setViewMode('current');
    setFollowActiveStep(true);
    followActiveStepRef.current = true;
    expandAncestorsForActive();
    scrollToActiveNode(activeNodeId, 'smooth');
  };

  const handleTreeScroll = () => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    if (!activeNodeId) return;
    const container = scrollContainerRef.current;
    const activeEl = stepNodeRefs.current.get(activeNodeId);
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    const exitMargin = 24;
    const isVisible = aRect.bottom >= cRect.top - exitMargin && aRect.top <= cRect.bottom + exitMargin;
    const isComfortablyInView = aRect.top >= cRect.top - 8 && aRect.bottom <= cRect.bottom + 8;

    if (!isVisible && followActiveStepRef.current) {
      followActiveStepRef.current = false;
      setFollowActiveStep(false);
    } else if (isComfortablyInView && !followActiveStepRef.current) {
      followActiveStepRef.current = true;
      setFollowActiveStep(true);
    }
  };

  useEffect(() => {
    if (!activeNodeId || viewMode !== 'current') {
      prevActiveNodeIdRef.current = activeNodeId;
      return;
    }

    const prevId = prevActiveNodeIdRef.current;
    prevActiveNodeIdRef.current = activeNodeId;

    // Ensure ancestor branches of the active step are expanded
    expandAncestorsForActive();

    if (!isAgentRunning || prevId === activeNodeId) return;
    if (!followActiveStepRef.current) return;

    scrollToActiveNode(activeNodeId, 'smooth');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNodeId, activeAncestorKey, isAgentRunning, viewMode]);

  const toggleStepExpanded = (stepId: string) => {
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const expandableStepIds = useMemo(() => {
    if (!plan) return [];
    return collectExpandableIds(plan);
  }, [plan]);

  const allExpanded =
    expandableStepIds.length > 0 && expandableStepIds.every((id) => Boolean(expandedStepIds[id]));

  const toggleAllExpanded = () => {
    if (allExpanded) {
      setExpandedStepIds({});
      setRootExpanded(false);
    } else {
      const next: Record<string, boolean> = {};
      for (const id of expandableStepIds) {
        next[id] = true;
      }
      setExpandedStepIds(next);
      setRootExpanded(true);
    }
  };

  // External triggers from the unified Plan tab header
  const lastScrollNonceRef = useRef(scrollToActiveNonce);
  useEffect(() => {
    if (scrollToActiveNonce > 0 && scrollToActiveNonce !== lastScrollNonceRef.current) {
      lastScrollNonceRef.current = scrollToActiveNonce;
      handleManualScrollToActive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToActiveNonce]);

  const lastExpandNonceRef = useRef(toggleExpandAllNonce);
  useEffect(() => {
    if (toggleExpandAllNonce > 0 && toggleExpandAllNonce !== lastExpandNonceRef.current) {
      lastExpandNonceRef.current = toggleExpandAllNonce;
      toggleAllExpanded();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggleExpandAllNonce]);

  // Report compact header state to the unified tab header
  const onHeaderStateChangeRef = useRef(onHeaderStateChange);
  onHeaderStateChangeRef.current = onHeaderStateChange;
  useEffect(() => {
    onHeaderStateChangeRef.current?.({
      hasPlan: Boolean(plan),
      hasActiveNode: Boolean(activeNodeId),
      followActiveStep,
      expandableCount: expandableStepIds.length,
      allExpanded,
      historyCount: planHistory.length,
      isTreePlan,
      progressLevels,
      overallPercent: summary.percent,
    });
  }, [
    plan,
    activeNodeId,
    followActiveStep,
    expandableStepIds.length,
    allExpanded,
    planHistory.length,
    isTreePlan,
    progressLevels,
    summary.percent,
  ]);

  const openStepComment = (stepId: string) => {
    setSplittingStepId(null);
    setReplyingStepId((prev) => (prev === stepId ? null : stepId));
    setStepCommentDraft('');
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: true }));
  };

  const openStepSplit = (stepId: string, existingTitles?: string[]) => {
    setReplyingStepId(null);
    setSplittingStepId((prev) => (prev === stepId ? null : stepId));
    setSplitSubstepsDraft(
      existingTitles && existingTitles.length > 0 ? existingTitles.join('\n') : '',
    );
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

  const registerStepRef = (id: string) => (el: HTMLDivElement | null) => {
    if (el) {
      stepNodeRefs.current.set(id, el);
    } else {
      stepNodeRefs.current.delete(id);
    }
  };

  const renderTopModeBar = () => (
    <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-slate-300/70 bg-white/40 px-2.5 py-1 dark:border-slate-800 dark:bg-slate-950/35">
      <div className="inline-flex items-center gap-1" role="tablist" aria-label="Режим панели плана">
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'current'}
          data-testid="plan-tab-current"
          onClick={() => setViewMode('current')}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
            viewMode === 'current'
              ? 'mwai-accent-soft font-semibold'
              : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
          }`}
        >
          {isTreePlan ? <Layers className="h-3 w-3" /> : <ListChecks className="h-3 w-3" />}
          План
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'history'}
          data-testid="plan-tab-history"
          onClick={() => setViewMode('history')}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors ${
            viewMode === 'history'
              ? 'mwai-accent-soft font-semibold'
              : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
          }`}
        >
          <History className="h-3 w-3" />
          История
          {planHistory.length > 0 && (
            <span className="font-mono text-[0.625rem] opacity-80 tabular-nums">
              ({planHistory.length})
            </span>
          )}
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {viewMode === 'current' && plan && activeNodeId && (
          <button
            type="button"
            data-testid="plan-scroll-to-active-btn"
            data-following={followActiveStep ? 'true' : 'false'}
            aria-pressed={followActiveStep}
            onClick={handleManualScrollToActive}
            title={
              followActiveStep
                ? 'Автоподскролл к текущему шагу включён — нажмите, чтобы перейти к нему'
                : 'Перейти к текущему шагу и включить автоподскролл'
            }
            aria-label="Перейти к текущему шагу и включить автоподскролл"
            className={`inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
              followActiveStep
                ? 'border-sky-500/45 bg-sky-500/12 text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/40 dark:text-sky-300'
                : 'border-slate-300/80 bg-white/60 text-slate-500 hover:text-slate-800 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <LocateFixed className="h-3 w-3" />
          </button>
        )}
        {onToggleAutonomousEnabled && (
          <button
            type="button"
            data-testid="plan-autonomous-quick-toggle"
            onClick={() => onToggleAutonomousEnabled(!autonomousEnabled)}
            title={
              autonomousEnabled
                ? `Автопереход между этапами включён (${autonomousDelaySec === 0 ? 'без отсрочки' : `пауза ${formatCountdownDuration(autonomousDelaySec)}`}). После локального плана агент перейдёт к следующему этапу.`
                : 'Автопереход между этапами выключен: агент завершит текущий локальный план и остановится. Нажмите, чтобы сам переходил к следующим этапам.'
            }
            aria-pressed={autonomousEnabled}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.625rem] font-medium whitespace-nowrap transition-colors tabular-nums ${
              autonomousEnabled
                ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                : 'border-slate-300/80 bg-white/60 text-slate-500 hover:bg-white hover:text-slate-800 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <Timer className="h-3 w-3" />
            {autonomousEnabled
              ? autonomousDelaySec === 0
                ? 'Автопереход: сразу'
                : `Автопереход: ${formatCountdownDuration(autonomousDelaySec)}`
              : 'Автопереход: выкл'}
          </button>
        )}
      </div>
    </div>
  );

  // History view
  if (viewMode === 'history') {
    return (
      <div className="flex flex-1 flex-col min-h-0 text-xs" data-testid="agent-plan-history-view">
        {!hideModeBar && renderTopModeBar()}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-300/70 px-2.5 py-1.5 dark:border-slate-800">
          <div className="text-[0.71875rem] font-semibold text-slate-800 dark:text-slate-200">
            История планов ({planHistory.length})
          </div>
          {planHistory.length > 0 && onClearPlanHistory && (
            <button
              type="button"
              onClick={onClearPlanHistory}
              data-testid="plan-history-clear-all"
              className="rounded-md px-1.5 py-0.5 text-[0.65625rem] font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
            >
              Очистить историю
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-2">
          {planHistory.length === 0 ? (
            <div className="py-10 text-center text-[0.71875rem] text-slate-500 dark:text-slate-400">
              Завершённые, заменённые и архивированные планы проекта будут сохраняться здесь.
            </div>
          ) : (
            planHistory.map((item) => {
              const prog = summarizePlanProgress(item);
              const isOpen = Boolean(expandedHistoryIds[item.id]);
              const reasonLabel =
                ARCHIVE_REASON_LABEL[item.archiveReason ?? 'replaced'] ?? 'В архиве';
              return (
                <div
                  key={item.id}
                  data-testid={`plan-history-item-${item.id}`}
                  className="rounded-xl border border-slate-300/75 bg-white/65 dark:border-slate-800 dark:bg-slate-900/55"
                >
                  <div className="flex items-start gap-1.5 px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      aria-expanded={isOpen}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[0.75rem] font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[0.59375rem] font-medium ${
                            item.archiveReason === 'completed'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {reasonLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>
                          {prog.done}/{prog.total} этапов ({prog.percent}%)
                        </span>
                        {prog.nestedTotal > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              подзадач: {prog.nestedDone}/{prog.nestedTotal}
                            </span>
                          </>
                        )}
                        {item.archivedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortDate(item.archivedAt)}</span>
                          </>
                        )}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {onRestoreHistoryPlan && (
                        <button
                          type="button"
                          onClick={() => {
                            onRestoreHistoryPlan(item.id);
                            setViewMode('current');
                          }}
                          data-testid={`plan-history-restore-${item.id}`}
                          title="Сделать этот план активным"
                          aria-label={`Восстановить план ${item.title}`}
                          className="rounded p-1 text-slate-400 hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onDeleteHistoryPlan && (
                        <button
                          type="button"
                          onClick={() => onDeleteHistoryPlan(item.id)}
                          data-testid={`plan-history-delete-${item.id}`}
                          title="Удалить план из истории"
                          aria-label={`Удалить план ${item.title} из истории`}
                          className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        aria-label={isOpen ? 'Свернуть план' : 'Развернуть план'}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-slate-200/75 px-2.5 py-2 space-y-2 dark:border-slate-800/80">
                      {item.goal && item.goal !== item.title && (
                        <div className="text-[0.6875rem] text-slate-600 dark:text-slate-300">
                          {item.goal}
                        </div>
                      )}
                      {item.report && (
                        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 p-2 space-y-1 text-[0.6875rem]">
                          <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                            Итоговый отчёт
                          </div>
                          <div className="text-slate-700 dark:text-slate-200">
                            {item.report.summary}
                          </div>
                          {item.report.completedItems.length > 0 && (
                            <ul className="list-disc pl-4 space-y-0.5 text-[0.65625rem] text-slate-600 dark:text-slate-300">
                              {item.report.completedItems.slice(0, 12).map((line, i) => (
                                <li key={i}>{line}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                      <HistoryTreePreview steps={item.steps} />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // Empty current plan view
  if (!plan) {
    return (
      <div className="flex flex-1 flex-col min-h-0 text-xs" data-testid="agent-plan-empty">
        {!hideModeBar && renderTopModeBar()}
        <div className="flex flex-1 flex-col min-h-0 overflow-y-auto p-4">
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
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualBuilder(true)}
                  data-testid="plan-manual-create-open"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
                >
                  Задать план вручную
                </button>
                {planHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setViewMode('history')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/60 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300"
                  >
                    <History className="h-3.5 w-3.5" />
                    История ({planHistory.length})
                  </button>
                )}
              </div>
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
                  placeholder="Цель задачи (например: Рефакторинг модулей и релиз)"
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
      </div>
    );
  }

  // Recursive multi-level step node renderer
  const renderStepNode = (step: PlanStep, index: number, pathPrefix: string, depth: number) => {
    const numberLabel = pathPrefix ? `${pathPrefix}.${index + 1}` : `${index + 1}`;
    const isReplying = replyingStepId === step.id;
    const isSplitting = splittingStepId === step.id;
    const stepComments = plan.comments.filter((c) => c.stepId === step.id);
    const children = step.children ?? [];
    const substeps = step.substeps ?? [];
    const childrenDone = children.filter(
      (c) => c.status === 'done' || c.status === 'skipped',
    ).length;
    const substepsDone = substeps.filter(
      (sub) => sub.status === 'done' || sub.status === 'skipped',
    ).length;
    const childCountTotal = children.length + substeps.length;
    const childCountDone = childrenDone + substepsDone;

    const hasNote = Boolean(step.aiNote?.trim());
    const hasGoal = Boolean(step.goal?.trim() && step.goal.trim() !== step.title.trim());
    const hasReport = Boolean(step.report);
    const hasDetails =
      hasNote ||
      hasGoal ||
      hasReport ||
      stepComments.length > 0 ||
      children.length > 0 ||
      substeps.length > 0;
    const hasUnreadStepComments = stepComments.some((c) => c.author === 'user' && !c.acknowledged);
    const isExpanded = Boolean(expandedStepIds[step.id]) || isReplying || isSplitting;
    const isActiveTarget = activeNodeId === step.id;

    const previewActiveChild =
      children.find((c) => c.status === 'in_progress') ??
      substeps.find((s) => s.status === 'in_progress') ??
      (step.status === 'in_progress'
        ? children.find((c) => c.status === 'pending') ??
          substeps.find((s) => s.status === 'pending')
        : undefined);

    return (
      <div
        key={step.id}
        ref={registerStepRef(step.id)}
        data-testid={`plan-step-${step.id}`}
        data-depth={depth}
        data-active-node={isActiveTarget ? 'true' : 'false'}
        data-expanded={isExpanded ? 'true' : 'false'}
        {...bindContextMenu(() => ({
          title: `Этап ${numberLabel}`,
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
                      childCountTotal > 0 ? 'Изменить подэтапы' : 'Разбить на подэтапы / подплан',
                    icon: <GitBranchPlus className="h-3.5 w-3.5" />,
                    onSelect: () =>
                      openStepSplit(
                        step.id,
                        children.length > 0
                          ? children.map((c) => c.title)
                          : substeps.map((s) => s.title),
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
              id: 'step-manual-review',
              label: 'Требуется ручной контроль',
              icon: <UserCheck className="h-3.5 w-3.5" />,
              disabled: step.status === 'manual_review',
              onSelect: () => onUpdateStepStatus(step.id, 'manual_review'),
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
            ...(onRemoveStep
              ? [
                  {
                    id: 'step-delete',
                    label: 'Удалить шаг из плана',
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    danger: true,
                    onSelect: () => onRemoveStep(step.id),
                  },
                ]
              : []),
          ],
        }))}
        className={`rounded-lg border transition-colors ${
          depth === 0 ? 'px-2 py-1.5' : 'px-1.5 py-1'
        } ${
          isActiveTarget && isAgentRunning
            ? 'border-sky-500/80 bg-sky-50/75 ring-1 ring-sky-500/25 dark:border-sky-400/70 dark:bg-sky-950/35'
            : step.status === 'manual_review'
              ? 'border-violet-400/75 bg-violet-50/60 dark:border-violet-500/55 dark:bg-violet-950/30'
              : step.status === 'in_progress'
                ? 'border-sky-400/70 bg-sky-50/55 dark:border-sky-500/50 dark:bg-sky-950/25'
                : step.status === 'blocked'
                  ? 'border-amber-400/70 bg-amber-50/55 dark:border-amber-500/45 dark:bg-amber-950/25'
                  : depth > 0
                    ? 'border-slate-300/60 bg-slate-50/60 dark:border-slate-800/80 dark:bg-slate-950/40'
                    : 'border-slate-300/70 bg-white/55 dark:border-slate-800 dark:bg-slate-900/45'
        }`}
      >
        {/* Compact primary row */}
        <div className="flex items-start gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateStepStatus(step.id, NEXT_STATUS_CYCLE[step.status])}
            title={`Статус: ${STATUS_LABEL[step.status]} (нажмите для переключения)`}
            aria-label={`Переключить статус шага ${numberLabel}`}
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
                  aria-label={`${isExpanded ? 'Свернуть' : 'Развернуть'} подробности шага ${numberLabel}`}
                  className="group min-w-0 flex-1 text-left"
                >
                  <span
                    className={`${depth === 0 ? 'text-[0.75rem]' : 'text-[0.71875rem]'} font-medium leading-snug ${
                      step.status === 'done'
                        ? 'text-slate-500 line-through dark:text-slate-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <span className="mr-1 font-mono text-[0.65625rem] text-slate-400 tabular-nums">
                      {numberLabel}.
                    </span>
                    {step.title}
                  </span>
                  {!isExpanded && previewActiveChild && (
                    <div className="mt-0.5 truncate text-[0.65625rem] text-sky-700 dark:text-sky-300">
                      ↳ {previewActiveChild.title}
                    </div>
                  )}
                  {!isExpanded && !previewActiveChild && hasReport && step.status === 'done' && (
                    <div className="mt-0.5 truncate text-[0.625rem] text-emerald-700 dark:text-emerald-400">
                      ✓ {step.report?.summary}
                    </div>
                  )}
                </button>
              ) : (
                <div className="min-w-0 flex-1">
                  <span
                    className={`${depth === 0 ? 'text-[0.75rem]' : 'text-[0.71875rem]'} font-medium leading-snug ${
                      step.status === 'done'
                        ? 'text-slate-500 line-through dark:text-slate-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <span className="mr-1 font-mono text-[0.65625rem] text-slate-400 tabular-nums">
                      {numberLabel}.
                    </span>
                    {step.title}
                  </span>
                </div>
              )}

              {/* Compact right-hand indicators & actions */}
              <div className="flex shrink-0 items-center gap-0.5">
                {childCountTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleStepExpanded(step.id)}
                    title={`Подэтапы: ${childCountDone} из ${childCountTotal}`}
                    className="rounded px-1 py-0.5 font-mono text-[0.59375rem] text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800 tabular-nums"
                  >
                    {childCountDone}/{childCountTotal}
                  </button>
                )}
                {hasReport && !isExpanded && (
                  <button
                    type="button"
                    onClick={() => toggleStepExpanded(step.id)}
                    title="Есть отчёт по этапу — нажмите, чтобы посмотреть"
                    aria-label={`Показать отчёт по этапу ${numberLabel}`}
                    className="rounded p-0.5 text-emerald-600/80 hover:bg-emerald-500/10 dark:text-emerald-400"
                  >
                    <FileCheck2 className="h-3 w-3" />
                  </button>
                )}
                {hasNote && !hasReport && !isExpanded && (
                  <button
                    type="button"
                    onClick={() => toggleStepExpanded(step.id)}
                    title="Есть мини-отчёт по шагу — нажмите, чтобы развернуть"
                    aria-label={`Показать отчёт шага ${numberLabel}`}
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
                    aria-label={`Показать комментарии шага ${numberLabel}`}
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
                        children.length > 0
                          ? children.map((c) => c.title)
                          : substeps.map((s) => s.title),
                      )
                    }
                    data-testid={`plan-step-split-${step.id}`}
                    title={childCountTotal > 0 ? 'Изменить подэтапы' : 'Разбить на подэтапы / подплан'}
                    aria-label={`Разбить шаг ${numberLabel} на подшаги`}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <GitBranchPlus className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openStepComment(step.id)}
                  title="Добавить комментарий или правку к этому шагу"
                  aria-label={`Комментировать шаг ${numberLabel}`}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                </button>
                {onRemoveStep && (
                  <button
                    type="button"
                    onClick={() => onRemoveStep(step.id)}
                    data-testid={`plan-step-delete-${step.id}`}
                    title={`Удалить шаг ${numberLabel}`}
                    aria-label={`Удалить шаг ${numberLabel}`}
                    className="rounded p-0.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
                {hasDetails && (
                  <button
                    type="button"
                    onClick={() => toggleStepExpanded(step.id)}
                    data-testid={`plan-step-expand-${step.id}`}
                    aria-expanded={isExpanded}
                    title={isExpanded ? 'Свернуть подробности' : 'Развернуть подробности'}
                    aria-label={`${isExpanded ? 'Свернуть' : 'Развернуть'} шаг ${numberLabel}`}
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

            {step.status === 'manual_review' && (
              <div
                data-testid={`plan-step-manual-badge-${step.id}`}
                className="mt-1 flex flex-wrap items-center gap-1.5"
              >
                <span className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/12 px-1.5 py-0.5 text-[0.59375rem] font-medium text-violet-700 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-300">
                  <UserCheck className="h-2.5 w-2.5 shrink-0" />
                  Требуется ручной контроль пользователя
                </span>
                {childCountTotal === 0 && (
                  <button
                    type="button"
                    data-testid={`plan-step-confirm-manual-${step.id}`}
                    onClick={() => onUpdateStepStatus(step.id, 'done')}
                    title="Подтвердить ручную проверку и отметить готовым"
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-500/12 px-1.5 py-0.5 text-[0.59375rem] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/22 dark:border-emerald-400/40 dark:text-emerald-300"
                  >
                    <Check className="h-2.5 w-2.5 shrink-0" />
                    Проверено
                  </button>
                )}
              </div>
            )}

            {/* Expanded details: goal, recursive children, legacy substeps, report, AI note, comments, inline forms */}
            {isExpanded && (
              <div
                data-testid={`plan-step-details-${step.id}`}
                className="mt-1.5 space-y-1.5 border-t border-slate-200/75 pt-1.5 dark:border-slate-800/80"
              >
                {hasGoal && (
                  <div className="text-[0.65625rem] leading-snug text-slate-500 dark:text-slate-400">
                    Цель этапа: {step.goal}
                  </div>
                )}

                {children.length > 0 && (
                  <div
                    data-testid={`plan-step-children-${step.id}`}
                    className="space-y-1 border-l-2 border-slate-300/65 pl-2 dark:border-slate-700/75"
                  >
                    {children.map((child, childIdx) =>
                      renderStepNode(child, childIdx, numberLabel, depth + 1),
                    )}
                  </div>
                )}

                {substeps.length > 0 && (
                  <div className="space-y-1" data-testid={`plan-step-substeps-${step.id}`}>
                    {substeps.map((sub, subIdx) => (
                      <div
                        key={sub.id}
                        ref={registerStepRef(sub.id)}
                        data-testid={`plan-substep-${sub.id}`}
                        data-active-node={activeNodeId === sub.id ? 'true' : 'false'}
                        className={`flex items-start gap-1.5 rounded-md px-1.5 py-1 ${
                          activeNodeId === sub.id && isAgentRunning
                            ? 'bg-sky-500/15 ring-1 ring-sky-500/30'
                            : sub.status === 'manual_review'
                              ? 'border border-violet-400/50 bg-violet-50/55 dark:border-violet-500/40 dark:bg-violet-950/25'
                              : 'bg-slate-100/75 dark:bg-slate-950/45'
                        }`}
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
                          title={`Подшаг ${numberLabel}.${subIdx + 1}: ${STATUS_LABEL[sub.status]} (нажмите для переключения)`}
                          aria-label={`Переключить статус подшага ${numberLabel}.${subIdx + 1}`}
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
                              {numberLabel}.{subIdx + 1}
                            </span>
                            {sub.title}
                          </div>
                          {sub.status === 'manual_review' && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/12 px-1 py-0.5 text-[0.5625rem] font-medium text-violet-700 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-300">
                                <UserCheck className="h-2.5 w-2.5 shrink-0" />
                                Ручной контроль
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateSubStepStatus?.(step.id, sub.id, 'done')}
                                className="inline-flex items-center gap-0.5 rounded border border-emerald-500/45 bg-emerald-500/12 px-1 py-0.5 text-[0.5625rem] font-semibold text-emerald-700 hover:bg-emerald-500/22 dark:border-emerald-400/40 dark:text-emerald-300"
                              >
                                <Check className="h-2.5 w-2.5 shrink-0" />
                                Проверено
                              </button>
                            </div>
                          )}
                          {sub.aiNote && (
                            <div className="mt-0.5 text-[0.65625rem] leading-snug text-slate-500 dark:text-slate-400">
                              {sub.aiNote}
                            </div>
                          )}
                        </div>
                        {onRemoveStep && (
                          <button
                            type="button"
                            onClick={() => onRemoveStep(step.id, sub.id)}
                            data-testid={`plan-substep-delete-${sub.id}`}
                            title={`Удалить подшаг ${numberLabel}.${subIdx + 1}`}
                            aria-label={`Удалить подшаг ${numberLabel}.${subIdx + 1}`}
                            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {hasReport && step.report && (
                  <div
                    data-testid={`plan-step-report-${step.id}`}
                    className="rounded-md border border-emerald-500/30 bg-emerald-500/8 px-2 py-1.5 text-[0.6875rem] leading-snug dark:bg-emerald-950/25"
                  >
                    <div className="flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-300">
                      <FileCheck2 className="h-3 w-3 shrink-0" />
                      Отчёт по этапу
                    </div>
                    <div className="mt-0.5 text-slate-700 dark:text-slate-200">
                      {step.report.summary}
                    </div>
                    {step.report.completedItems.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[0.65625rem] text-slate-600 dark:text-slate-300">
                        {step.report.completedItems.slice(0, 8).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    )}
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
                      placeholder={'Подэтапы (каждый с новой строки):\n1. Проверить конфиг\n2. Прогнать тесты'}
                      aria-label={`Подшаги для шага ${numberLabel}`}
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
                        Сохранить подэтапы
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
                      aria-label={`Комментарий к шагу ${numberLabel}`}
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
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 text-xs" data-testid="agent-plan-panel-body">
      {!hideModeBar && renderTopModeBar()}

      {/* Unified scrollable multi-level tree: collapsible root branch + report + questionnaire + steps + comments */}
      <div
        ref={scrollContainerRef}
        onScroll={handleTreeScroll}
        data-testid="plan-tree-scroll"
        className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1.5"
      >
        {/* Collapsible root plan branch */}
        <div
          data-testid="plan-root-node"
          data-expanded={rootExpanded ? 'true' : 'false'}
          className="rounded-xl border border-slate-300/75 bg-white/65 dark:border-slate-800 dark:bg-slate-900/55"
        >
          <div className="flex items-start gap-1 px-2 py-1.5">
            <button
              type="button"
              data-testid="plan-root-toggle"
              aria-expanded={rootExpanded}
              onClick={() => setRootExpanded((v) => !v)}
              aria-label={rootExpanded ? 'Свернуть описание плана' : 'Развернуть описание плана'}
              className="mt-0.5 shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {rootExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              aria-expanded={rootExpanded}
              onClick={() => setRootExpanded((v) => !v)}
              className="min-w-0 flex-1 text-left"
            >
              <div
                className={`text-[0.75rem] font-semibold leading-snug text-slate-900 dark:text-slate-100 break-words ${
                  rootExpanded ? '' : 'line-clamp-2'
                }`}
              >
                {plan.title || plan.goal}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {summary.done}/{summary.total} ({summary.percent}%)
                </span>
                {summary.inProgress > 0 && (
                  <span className="font-medium text-sky-700 dark:text-sky-400">
                    · в работе: {summary.inProgress}
                  </span>
                )}
                {summary.blocked > 0 && (
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    · блокеров: {summary.blocked}
                  </span>
                )}
                {unreadUserComments > 0 && (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    · правок: {unreadUserComments}
                  </span>
                )}
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => onClearPlan({ archive: true })}
                data-testid="plan-archive-current"
                title="Убрать текущий план в историю"
                aria-label="Убрать текущий план в историю"
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400"
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onClearPlan({ archive: false })}
                data-testid="plan-delete-current"
                title="Удалить текущий план без сохранения"
                aria-label="Удалить текущий план"
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="px-2 pb-1.5">
            <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${summary.percent}%` }}
              />
            </div>
          </div>

          {rootExpanded && (
            <div
              data-testid="plan-root-details"
              className="border-t border-slate-200/75 px-2.5 py-2 space-y-1.5 dark:border-slate-800/80"
            >
              {(isTreePlan || expandableStepIds.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isTreePlan && (
                      <span className="rounded bg-sky-500/12 px-1.5 py-0.5 text-[0.59375rem] font-semibold text-sky-700 dark:text-sky-300">
                        Дерево · {summary.maxDepth} ур.
                      </span>
                    )}
                    <span className="text-[0.625rem] text-slate-500 dark:text-slate-400 tabular-nums">
                      {summary.done}/{summary.total} этапов
                      {summary.nestedTotal > 0
                        ? ` · подзадач: ${summary.nestedDone}/${summary.nestedTotal}`
                        : ''}
                      {summary.substepsTotal > 0
                        ? ` · подшаги: ${summary.substepsDone}/${summary.substepsTotal}`
                        : ''}
                    </span>
                  </div>
                  {!hideModeBar && expandableStepIds.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllExpanded}
                      data-testid="plan-toggle-expand-all"
                      title={
                        allExpanded
                          ? 'Свернуть подробности всех шагов'
                          : 'Развернуть подробности всех шагов'
                      }
                      aria-label={allExpanded ? 'Свернуть все шаги' : 'Развернуть все шаги'}
                      className="rounded-md border border-slate-300/70 bg-white/70 px-1.5 py-0.5 text-[0.625rem] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {allExpanded ? 'Свернуть все' : 'Развернуть все'}
                    </button>
                  )}
                </div>
              )}

              {plan.goal && plan.goal !== plan.title && (
                <div className="text-[0.6875rem] leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                  {plan.goal}
                </div>
              )}
            </div>
          )}
        </div>
        {plan.report && (
          <div
            data-testid="plan-global-report"
            className="mb-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/8 dark:bg-emerald-950/25"
          >
            <button
              type="button"
              aria-expanded={globalReportOpen}
              onClick={() => setGlobalReportOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate text-[0.71875rem] font-semibold text-emerald-900 dark:text-emerald-200">
                  Итоговый отчёт по плану
                </span>
              </div>
              {globalReportOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-emerald-600/80 dark:text-emerald-400/80" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-emerald-600/80 dark:text-emerald-400/80" />
              )}
            </button>
            {globalReportOpen && (
              <div className="border-t border-emerald-500/20 px-2.5 py-2 space-y-1.5 text-[0.6875rem]">
                <div className="text-slate-800 dark:text-slate-200">
                  <span className="font-semibold">Суть: </span>
                  {plan.report.summary}
                </div>
                {plan.report.completedItems.length > 0 && (
                  <div className="space-y-0.5">
                    <div className="font-semibold text-emerald-900 dark:text-emerald-300">
                      Что сделано:
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[0.65625rem] text-slate-700 dark:text-slate-300">
                      {plan.report.completedItems.map((item, idx) => (
                        <li key={idx} className="whitespace-pre-wrap break-words">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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

        {plan.steps.map((step, index) => renderStepNode(step, index, '', 0))}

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

      {/* Bottom composer */}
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
