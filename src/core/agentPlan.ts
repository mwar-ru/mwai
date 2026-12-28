import type {
  AgentPolicy,
  MessageItem,
  PlanComment,
  PlanQuestionAnswer,
  PlanQuestionItem,
  PlanQuestionOption,
  PlanQuestionnaire,
  PlanReportSummary,
  PlanStep,
  PlanStepStatus,
  PlanSubStep,
  ProjectTaskPlan,
} from '../types/mwai';

export interface PlanProgressSummary {
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  manualReview: number;
  pending: number;
  skipped: number;
  openCount: number;
  percent: number;
  substepsTotal: number;
  substepsDone: number;
  /** Total recursive nested child steps (from `children`) across all depths. */
  nestedTotal: number;
  nestedDone: number;
  /** Maximum nesting depth present in this plan (1 = flat steps, 2+ = multi-level tree). */
  maxDepth: number;
}

export interface ActivePlanStepSummary {
  stepId: string;
  stepIndex: number;
  totalSteps: number;
  title: string;
  status: PlanStepStatus;
  doneSteps: number;
  activeSubStep?: {
    id: string;
    index: number;
    total: number;
    title: string;
    status: PlanStepStatus;
  };
  /** Deepest currently active step/substep ID for auto-scroll targeting. */
  activeNodeId: string;
  /** Ancestor step IDs leading to `activeNodeId` (for automatic tree expansion). */
  activeAncestorIds: string[];
  bannerText: string;
}

export type PlanSubStepInput =
  | string
  | {
      id?: string;
      title?: string;
      status?: PlanStepStatus;
      aiNote?: string;
      note?: string;
    };

export type PlanStepInput =
  | string
  | {
      id?: string;
      title: string;
      goal?: string;
      status?: PlanStepStatus;
      aiNote?: string;
      note?: string;
      verificationHint?: string;
      substeps?: PlanSubStepInput[];
      children?: PlanStepInput[];
      report?: Partial<PlanReportSummary>;
    };

const VALID_STATUSES = new Set<PlanStepStatus>([
  'pending',
  'in_progress',
  'done',
  'blocked',
  'manual_review',
  'skipped',
]);

export function normalizePlanStatus(raw: unknown): PlanStepStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'completed' || s === 'complete' || s === 'ok') return 'done';
  if (s === 'active' || s === 'working' || s === 'running') return 'in_progress';
  if (s === 'error' || s === 'failed' || s === 'retry') return 'blocked';
  if (
    s === 'manual' ||
    s === 'manual_check' ||
    s === 'manual-review' ||
    s === 'human_review' ||
    s === 'user_review' ||
    s === 'awaiting_user' ||
    s === 'needs_review' ||
    s === 'review'
  ) {
    return 'manual_review';
  }
  if (s === 'cancelled' || s === 'canceled') return 'skipped';
  if (VALID_STATUSES.has(s as PlanStepStatus)) return s as PlanStepStatus;
  return 'pending';
}

function normalizeSubSteps(
  stepId: string,
  rawSubsteps: PlanSubStepInput[] | undefined,
  parentStatus: PlanStepStatus,
): PlanSubStep[] | undefined {
  if (!Array.isArray(rawSubsteps) || rawSubsteps.length === 0) return undefined;
  const parsed: PlanSubStep[] = [];
  for (let idx = 0; idx < rawSubsteps.length; idx++) {
    const item = rawSubsteps[idx];
    if (typeof item === 'string') {
      const clean = item.trim();
      if (!clean) continue;
      parsed.push({
        id: `${stepId}.${parsed.length + 1}`,
        title: clean,
        status: parentStatus === 'done' ? 'done' : 'pending',
      });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const clean = String(item.title ?? '').trim();
    if (!clean) continue;
    const rawNote = item.aiNote ?? item.note;
    parsed.push({
      id: (item.id && String(item.id).trim()) || `${stepId}.${parsed.length + 1}`,
      title: clean,
      status: item.status
        ? normalizePlanStatus(item.status)
        : parentStatus === 'done'
          ? 'done'
          : 'pending',
      aiNote: rawNote ? String(rawNote).trim() || undefined : undefined,
    });
  }
  if (parsed.length === 0) return undefined;
  if (
    parentStatus === 'in_progress' &&
    parsed.every((sub) => sub.status === 'pending')
  ) {
    parsed[0] = { ...parsed[0], status: 'in_progress' };
  }
  return parsed;
}

function deriveParentStatusFromSubsteps(
  currentStatus: PlanStepStatus,
  substeps: PlanSubStep[],
): PlanStepStatus {
  if (substeps.length === 0) return currentStatus;
  const allClosed = substeps.every((s) => s.status === 'done' || s.status === 'skipped');
  if (allClosed) {
    return substeps.some((s) => s.status === 'done') ? 'done' : 'skipped';
  }
  if (substeps.some((s) => s.status === 'blocked')) {
    return 'blocked';
  }
  if (substeps.some((s) => s.status === 'in_progress')) {
    return 'in_progress';
  }
  if (substeps.some((s) => s.status === 'manual_review')) {
    return 'manual_review';
  }
  if (substeps.some((s) => s.status === 'done')) {
    return 'in_progress';
  }
  return 'pending';
}

export function resolveSubStepIndex(
  substeps: PlanSubStep[],
  subStepIdOrIndex: string | number,
): number {
  if (typeof subStepIdOrIndex === 'number') {
    if (subStepIdOrIndex >= 1 && subStepIdOrIndex <= substeps.length) return subStepIdOrIndex - 1;
    if (subStepIdOrIndex >= 0 && subStepIdOrIndex < substeps.length) return subStepIdOrIndex;
    return -1;
  }
  const key = subStepIdOrIndex.trim();
  if (!key) return -1;
  const exact = substeps.findIndex((s) => s.id === key);
  if (exact !== -1) return exact;
  const tailMatch = key.match(/(?:^|[.-])(\d+)$/);
  if (tailMatch) {
    const numeric = Number(tailMatch[1]);
    if (Number.isInteger(numeric) && numeric >= 1 && numeric <= substeps.length) {
      return numeric - 1;
    }
  }
  return -1;
}

function deriveParentStatusFromChildren(
  currentStatus: PlanStepStatus,
  children: Array<{ status: PlanStepStatus }>,
): PlanStepStatus {
  if (children.length === 0) return currentStatus;
  const allClosed = children.every((s) => s.status === 'done' || s.status === 'skipped');
  if (allClosed) {
    return children.some((s) => s.status === 'done') ? 'done' : 'skipped';
  }
  if (children.some((s) => s.status === 'blocked')) {
    return 'blocked';
  }
  if (children.some((s) => s.status === 'in_progress')) {
    return 'in_progress';
  }
  if (children.some((s) => s.status === 'manual_review')) {
    return 'manual_review';
  }
  if (children.some((s) => s.status === 'done')) {
    return 'in_progress';
  }
  return 'pending';
}

function normalizeChildSteps(
  parentId: string,
  rawChildren: PlanStepInput[] | undefined,
  parentStatus: PlanStepStatus,
): PlanStep[] | undefined {
  if (!Array.isArray(rawChildren) || rawChildren.length === 0) return undefined;
  const parsed: PlanStep[] = [];
  for (let idx = 0; idx < rawChildren.length; idx++) {
    const item = rawChildren[idx];
    const childId =
      typeof item === 'object' && item && item.id && String(item.id).trim()
        ? String(item.id).trim()
        : `${parentId}.${parsed.length + 1}`;
    const defaultChildStatus: PlanStepStatus = parentStatus === 'done' ? 'done' : 'pending';
    const built = buildPlanStepFromInput(item, childId, defaultChildStatus);
    if (built) parsed.push(built);
  }
  if (parsed.length === 0) return undefined;
  if (parentStatus === 'in_progress' && parsed.every((c) => c.status === 'pending')) {
    parsed[0] = { ...parsed[0], status: 'in_progress' };
  }
  return parsed;
}

export function hasNestedPlanTree(plan?: ProjectTaskPlan | null): boolean {
  if (!plan) return false;
  if (plan.isGlobal) return true;
  const walk = (steps: PlanStep[]): boolean =>
    steps.some((s) => (s.children && s.children.length > 0) || (s.children ? walk(s.children) : false));
  return walk(plan.steps);
}

export function buildStepSubplanReport(
  step: PlanStep,
  options?: { summary?: string; completedItems?: string[]; nowIso?: string },
): PlanReportSummary {
  const now = options?.nowIso ?? new Date().toISOString();
  const collected: string[] = [];
  if (Array.isArray(options?.completedItems) && options.completedItems.length > 0) {
    for (const item of options.completedItems) {
      const clean = String(item ?? '').trim();
      if (clean && !collected.includes(clean)) collected.push(clean);
    }
  } else {
    const collectChildren = (nodes: PlanStep[], prefix = '') => {
      for (const n of nodes) {
        if (n.status === 'done') {
          const note = n.aiNote?.trim() ? ` — ${n.aiNote.trim()}` : '';
          collected.push(`${prefix}${n.title}${note}`);
        }
        if (n.children && n.children.length > 0) {
          collectChildren(n.children, `${prefix}${n.title} → `);
        }
        if (n.substeps && n.substeps.length > 0) {
          for (const sub of n.substeps) {
            if (sub.status === 'done') {
              const subNote = sub.aiNote?.trim() ? ` — ${sub.aiNote.trim()}` : '';
              collected.push(`${prefix}${n.title} → ${sub.title}${subNote}`);
            }
          }
        }
      }
    };
    if (step.children && step.children.length > 0) {
      collectChildren(step.children);
    } else if (step.substeps && step.substeps.length > 0) {
      for (const sub of step.substeps) {
        if (sub.status === 'done') {
          const subNote = sub.aiNote?.trim() ? ` — ${sub.aiNote.trim()}` : '';
          collected.push(`${sub.title}${subNote}`);
        }
      }
    } else if (step.aiNote?.trim()) {
      collected.push(`${step.title} — ${step.aiNote.trim()}`);
    }
  }

  const totalCount =
    step.children && step.children.length > 0
      ? step.children.length
      : step.substeps && step.substeps.length > 0
        ? step.substeps.length
        : 1;
  const defaultSummary =
    step.aiNote?.trim() ||
    (step.goal?.trim()
      ? `Этап «${step.title}» завершён (${totalCount} подзадач): ${step.goal.trim()}`
      : `Этап «${step.title}» выполнен (${totalCount} подзадач).`);

  return {
    summary: options?.summary?.trim() || defaultSummary,
    completedItems: collected.slice(0, 40),
    generatedAt: now,
  };
}

export function buildPlanCompletionReport(
  plan: ProjectTaskPlan,
  options?: { summary?: string; completedItems?: string[]; nowIso?: string },
): PlanReportSummary {
  const now = options?.nowIso ?? new Date().toISOString();
  const progress = summarizePlanProgress(plan);
  const completedItems: string[] = [];

  if (Array.isArray(options?.completedItems) && options.completedItems.length > 0) {
    for (const item of options.completedItems) {
      const clean = String(item ?? '').trim();
      if (clean && !completedItems.includes(clean)) completedItems.push(clean);
    }
  } else {
    const collect = (nodes: PlanStep[], depth = 0) => {
      for (const node of nodes) {
        if (node.status === 'done') {
          const indent = depth > 0 ? `${'  '.repeat(depth)}↳ ` : '';
          const note = node.report?.summary || node.aiNote?.trim();
          const suffix = note && note !== node.title ? ` — ${note}` : '';
          completedItems.push(`${indent}${node.title}${suffix}`);
        }
        if (node.children && node.children.length > 0) {
          collect(node.children, depth + 1);
        } else if (node.substeps && node.substeps.length > 0) {
          for (const sub of node.substeps) {
            if (sub.status === 'done') {
              const subNote = sub.aiNote?.trim() ? ` — ${sub.aiNote.trim()}` : '';
              completedItems.push(`${'  '.repeat(depth + 1)}↳ ${sub.title}${subNote}`);
            }
          }
        }
      }
    };
    collect(plan.steps);
  }

  const nestedNote =
    progress.nestedTotal > 0 ? `, вложенных задач: ${progress.nestedDone}/${progress.nestedTotal}` : '';
  const defaultSummary =
    progress.openCount === 0
      ? `План «${plan.title}» полностью выполнен (${progress.done}/${progress.total} этапов${nestedNote}). Цель: ${plan.goal}`
      : `Промежуточный итог по плану «${plan.title}»: выполнено ${progress.done}/${progress.total} этапов${nestedNote}. Цель: ${plan.goal}`;

  return {
    summary: options?.summary?.trim() || plan.report?.summary || defaultSummary,
    completedItems: completedItems.slice(0, 80),
    generatedAt: now,
  };
}

function maybeAttachCompletionReports(plan: ProjectTaskPlan, nowIso: string): ProjectTaskPlan {
  const refreshNodes = (nodes: PlanStep[]): PlanStep[] =>
    nodes.map((node) => {
      let nextNode = node;
      if (node.children && node.children.length > 0) {
        const nextChildren = refreshNodes(node.children);
        const derivedStatus = deriveParentStatusFromChildren(node.status, nextChildren);
        const allClosed = nextChildren.every((c) => c.status === 'done' || c.status === 'skipped');
        const nextReport = allClosed
          ? node.report ?? buildStepSubplanReport({ ...node, children: nextChildren, status: derivedStatus }, { nowIso })
          : node.report;
        nextNode = {
          ...node,
          status: derivedStatus,
          children: nextChildren,
          ...(nextReport ? { report: nextReport } : {}),
        };
      }
      return nextNode;
    });

  const nextSteps = refreshNodes(plan.steps);
  const candidate: ProjectTaskPlan = {
    ...plan,
    steps: nextSteps,
    isGlobal: plan.isGlobal || nextSteps.some((s) => Boolean(s.children && s.children.length > 0)) || undefined,
  };
  const prog = summarizePlanProgress(candidate);
  if (prog.total > 0 && prog.openCount === 0) {
    return {
      ...candidate,
      report: buildPlanCompletionReport(candidate, {
        summary: candidate.report?.summary,
        nowIso,
      }),
    };
  }
  return candidate;
}

export function createProjectPlan(input: {
  title: string;
  goal?: string;
  steps: PlanStepInput[];
  initialFirstStepStatus?: PlanStepStatus;
  createdAfterMessageId?: string;
  isGlobal?: boolean;
  nowIso?: string;
}): ProjectTaskPlan {
  const now = input.nowIso ?? new Date().toISOString();
  const title = input.title.trim() || 'План задачи';
  const goal = (input.goal ?? input.title).trim() || title;
  const firstStepStatus: PlanStepStatus = input.initialFirstStepStatus ?? 'in_progress';

  const steps: PlanStep[] = [];
  for (let idx = 0; idx < input.steps.length; idx++) {
    const item = input.steps[idx];
    const stepId =
      typeof item === 'object' && item && item.id && String(item.id).trim()
        ? String(item.id).trim()
        : `step-${steps.length + 1}`;
    const defaultStatus = steps.length === 0 ? firstStepStatus : 'pending';
    const built = buildPlanStepFromInput(item, stepId, defaultStatus);
    if (built) steps.push(built);
  }

  const hasChildren = steps.some((s) => Boolean(s.children && s.children.length > 0));
  const created: ProjectTaskPlan = {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title,
    goal,
    createdAt: now,
    updatedAt: now,
    steps,
    comments: [],
    ...(input.isGlobal || hasChildren ? { isGlobal: true } : {}),
    ...(input.createdAfterMessageId ? { createdAfterMessageId: input.createdAfterMessageId } : {}),
  };
  return maybeAttachCompletionReports(created, now);
}

function nextUniqueStepNumber(steps: PlanStep[]): number {
  let maxNum = steps.length;
  for (const s of steps) {
    const m = s.id.match(/^step-(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

function normalizeStepTitleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function computeStepTitleSimilarity(a: string, b: string): number {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 1;
  if (cleanA.length >= 10 && cleanB.length >= 10 && (cleanA.includes(cleanB) || cleanB.includes(cleanA))) {
    return 0.85;
  }
  const tokA = new Set(normalizeStepTitleTokens(cleanA));
  const tokB = new Set(normalizeStepTitleTokens(cleanB));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) {
    if (tokB.has(t)) inter += 1;
  }
  const union = tokA.size + tokB.size - inter;
  return union > 0 ? inter / union : 0;
}

function isQuestionnaireStubPlan(plan: ProjectTaskPlan): boolean {
  if (!plan.questionnaire || plan.steps.length !== 1) return false;
  const title = plan.steps[0].title.trim().toLowerCase();
  return title.includes('уточнить требования');
}

function buildPlanStepFromInput(
  item: PlanStepInput,
  stepId: string,
  defaultStatus: PlanStepStatus,
): PlanStep | null {
  if (typeof item === 'string') {
    const clean = item.trim();
    if (!clean) return null;
    return {
      id: stepId,
      title: clean,
      status: defaultStatus,
    };
  }
  if (!item || typeof item !== 'object') return null;
  const clean = String(item.title ?? '').trim();
  if (!clean) return null;
  const status = item.status ? normalizePlanStatus(item.status) : defaultStatus;
  const rawNote = item.aiNote ?? item.note;
  const substeps = normalizeSubSteps(stepId, item.substeps, status);
  const children = normalizeChildSteps(stepId, item.children, status);
  const effectiveStatus = children
    ? deriveParentStatusFromChildren(status, children)
    : status;
  const goal = item.goal ? String(item.goal).trim() || undefined : undefined;
  const report =
    item.report && typeof item.report === 'object' && item.report.summary
      ? {
          summary: String(item.report.summary).trim(),
          completedItems: Array.isArray(item.report.completedItems)
            ? item.report.completedItems.map((x) => String(x)).filter(Boolean)
            : [],
          generatedAt: item.report.generatedAt || new Date().toISOString(),
        }
      : undefined;
  return {
    id: stepId,
    title: clean,
    ...(goal ? { goal } : {}),
    status: effectiveStatus,
    aiNote: rawNote ? String(rawNote).trim() || undefined : undefined,
    verificationHint: item.verificationHint ? String(item.verificationHint).trim() : undefined,
    ...(substeps ? { substeps } : {}),
    ...(children ? { children } : {}),
    ...(report ? { report } : {}),
  };
}

/**
 * Inserts one or more steps into an existing plan without disturbing existing steps,
 * comments, or questionnaire history. Generates unique `step-N` identifiers.
 */
export interface FoundPlanStepNode {
  step: PlanStep;
  ancestorIds: string[];
  depth: number;
}

/**
 * Recursively locates any step in a multi-level plan tree by exact ID or top-level index.
 */
export function findPlanStepNode(
  steps: PlanStep[],
  stepIdOrIndex: string | number,
): FoundPlanStepNode | null {
  const topIdx = resolveStepIndex(steps, stepIdOrIndex);
  if (topIdx !== -1) {
    return { step: steps[topIdx], ancestorIds: [], depth: 0 };
  }
  const key = String(stepIdOrIndex ?? '').trim();
  if (!key) return null;
  const search = (
    nodes: PlanStep[],
    ancestors: string[],
    depth: number,
  ): FoundPlanStepNode | null => {
    for (const node of nodes) {
      if (node.id === key) {
        return { step: node, ancestorIds: ancestors, depth };
      }
      if (node.children && node.children.length > 0) {
        const hit = search(node.children, [...ancestors, node.id], depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  return search(steps, [], 0);
}

function collectAllStepIds(steps: PlanStep[], out = new Set<string>()): Set<string> {
  for (const s of steps) {
    out.add(s.id);
    if (s.children && s.children.length > 0) collectAllStepIds(s.children, out);
  }
  return out;
}

function mapStepTreeById(
  steps: PlanStep[],
  targetId: string,
  transform: (node: PlanStep) => PlanStep,
): { steps: PlanStep[]; matched: boolean } {
  let matched = false;
  const next = steps.map((node) => {
    if (node.id === targetId) {
      matched = true;
      return transform(node);
    }
    if (node.children && node.children.length > 0) {
      const sub = mapStepTreeById(node.children, targetId, transform);
      if (sub.matched) {
        matched = true;
        const derivedStatus = deriveParentStatusFromChildren(node.status, sub.steps);
        return {
          ...node,
          status: derivedStatus,
          children: sub.steps,
        };
      }
    }
    return node;
  });
  return { steps: matched ? next : steps, matched };
}

function removeStepFromTreeById(
  steps: PlanStep[],
  targetId: string,
): { steps: PlanStep[]; removedLabel: string | null } {
  for (let i = 0; i < steps.length; i++) {
    const node = steps[i];
    if (node.id === targetId) {
      return {
        steps: steps.filter((_, idx) => idx !== i),
        removedLabel: `${node.id} («${node.title}»)`,
      };
    }
    if (node.children && node.children.length > 0) {
      const sub = removeStepFromTreeById(node.children, targetId);
      if (sub.removedLabel) {
        const remainingChildren = sub.steps.length > 0 ? sub.steps : undefined;
        const nextStatus = remainingChildren
          ? deriveParentStatusFromChildren(node.status, remainingChildren)
          : node.status;
        const nextSteps = steps.map((s, idx) =>
          idx === i
            ? {
                ...s,
                status: nextStatus,
                children: remainingChildren,
              }
            : s,
        );
        return { steps: nextSteps, removedLabel: sub.removedLabel };
      }
    }
  }
  return { steps, removedLabel: null };
}

/**
 * Inserts one or more steps into an existing plan (top-level or nested under `parentStepId`)
 * without disturbing existing steps, comments, or questionnaire history.
 */
export function addPlanSteps(
  plan: ProjectTaskPlan,
  rawSteps: PlanStepInput[],
  options?: {
    parentStepId?: string | number;
    afterStepId?: string | number;
    beforeStepId?: string | number;
    index?: number;
    defaultStatus?: PlanStepStatus;
    createdAfterMessageId?: string;
    nowIso?: string;
  },
): { plan: ProjectTaskPlan; addedSteps: PlanStep[] } {
  const now = options?.nowIso ?? new Date().toISOString();
  const defaultStatus = options?.defaultStatus ?? 'pending';
  const usedIds = collectAllStepIds(plan.steps);

  if (options?.parentStepId !== undefined && options.parentStepId !== '') {
    const foundParent = findPlanStepNode(plan.steps, options.parentStepId);
    if (!foundParent) {
      return { plan, addedSteps: [] };
    }
    const parentNode = foundParent.step;
    const existingChildren = parentNode.children ?? [];
    let childOrdinal = existingChildren.length + 1;
    const addedSteps: PlanStep[] = [];
    for (const item of rawSteps) {
      let candidateId =
        typeof item === 'object' && item && item.id && String(item.id).trim()
          ? String(item.id).trim()
          : `${parentNode.id}.${childOrdinal++}`;
      while (usedIds.has(candidateId)) {
        candidateId = `${parentNode.id}.${childOrdinal++}`;
      }
      const built = buildPlanStepFromInput(item, candidateId, defaultStatus);
      if (!built) continue;
      usedIds.add(built.id);
      addedSteps.push(built);
    }
    if (addedSteps.length === 0) return { plan, addedSteps: [] };

    const mapped = mapStepTreeById(plan.steps, parentNode.id, (node) => {
      const nextChildren = [...(node.children ?? []), ...addedSteps];
      return {
        ...node,
        children: nextChildren,
        status: deriveParentStatusFromChildren(node.status, nextChildren),
      };
    });
    const nextPlan = maybeAttachCompletionReports(
      {
        ...plan,
        isGlobal: true,
        updatedAt: now,
        steps: mapped.steps,
        ...(options?.createdAfterMessageId
          ? { createdAfterMessageId: options.createdAfterMessageId }
          : {}),
      },
      now,
    );
    return { plan: nextPlan, addedSteps };
  }

  let nextNum = nextUniqueStepNumber(plan.steps);
  const addedSteps: PlanStep[] = [];

  for (const item of rawSteps) {
    let candidateId =
      typeof item === 'object' && item && item.id && String(item.id).trim()
        ? String(item.id).trim()
        : `step-${nextNum++}`;
    while (usedIds.has(candidateId)) {
      candidateId = `step-${nextNum++}`;
    }
    const built = buildPlanStepFromInput(item, candidateId, defaultStatus);
    if (!built) continue;
    usedIds.add(built.id);
    addedSteps.push(built);
  }

  if (addedSteps.length === 0) {
    return { plan, addedSteps: [] };
  }

  let insertAt = plan.steps.length;
  if (options?.afterStepId !== undefined && options.afterStepId !== '') {
    const idx = resolveStepIndex(plan.steps, options.afterStepId);
    if (idx !== -1) insertAt = idx + 1;
  } else if (options?.beforeStepId !== undefined && options.beforeStepId !== '') {
    const idx = resolveStepIndex(plan.steps, options.beforeStepId);
    if (idx !== -1) insertAt = idx;
  } else if (typeof options?.index === 'number' && Number.isFinite(options.index)) {
    const clamped = Math.max(0, Math.min(plan.steps.length, Math.round(options.index) - 1));
    insertAt = clamped;
  }

  const nextSteps = [
    ...plan.steps.slice(0, insertAt),
    ...addedSteps,
    ...plan.steps.slice(insertAt),
  ];

  return {
    plan: maybeAttachCompletionReports(
      {
        ...plan,
        updatedAt: now,
        steps: nextSteps,
        ...(options?.createdAfterMessageId
          ? { createdAfterMessageId: options.createdAfterMessageId }
          : {}),
      },
      now,
    ),
    addedSteps,
  };
}

/**
 * Removes a step at any nesting depth (or a specific substep inside a step) from an existing plan.
 */
export function removePlanStep(
  plan: ProjectTaskPlan,
  stepIdOrIndex: string | number,
  options?: {
    subStepIdOrIndex?: string | number;
    createdAfterMessageId?: string;
    nowIso?: string;
  },
): { plan: ProjectTaskPlan; removedLabel: string | null } {
  const now = options?.nowIso ?? new Date().toISOString();
  const found = findPlanStepNode(plan.steps, stepIdOrIndex);
  if (!found) {
    return { plan, removedLabel: null };
  }
  const targetStep = found.step;

  if (options?.subStepIdOrIndex !== undefined && options.subStepIdOrIndex !== '') {
    if (!targetStep.substeps || targetStep.substeps.length === 0) {
      return { plan, removedLabel: null };
    }
    const subIdx = resolveSubStepIndex(targetStep.substeps, options.subStepIdOrIndex);
    if (subIdx === -1) {
      return { plan, removedLabel: null };
    }
    const removedSub = targetStep.substeps[subIdx];
    const remainingSubs = targetStep.substeps.filter((_, i) => i !== subIdx);
    const mapped = mapStepTreeById(plan.steps, targetStep.id, (step) => ({
      ...step,
      substeps: remainingSubs.length > 0 ? remainingSubs : undefined,
      status:
        remainingSubs.length > 0
          ? deriveParentStatusFromSubsteps(step.status, remainingSubs)
          : step.status,
    }));
    return {
      plan: maybeAttachCompletionReports(
        {
          ...plan,
          updatedAt: now,
          steps: mapped.steps,
          ...(options?.createdAfterMessageId
            ? { createdAfterMessageId: options.createdAfterMessageId }
            : {}),
        },
        now,
      ),
      removedLabel: `${removedSub.id} («${removedSub.title}»)`,
    };
  }

  const removed = removeStepFromTreeById(plan.steps, targetStep.id);
  if (!removed.removedLabel) {
    return { plan, removedLabel: null };
  }
  return {
    plan: maybeAttachCompletionReports(
      {
        ...plan,
        updatedAt: now,
        steps: removed.steps,
        ...(options?.createdAfterMessageId
          ? { createdAfterMessageId: options.createdAfterMessageId }
          : {}),
      },
      now,
    ),
    removedLabel: removed.removedLabel,
  };
}

/**
 * Safely merges or refines an existing active plan when `plan_create` is called without
 * explicit `replace: true`. Prevents accidental loss of prior plan steps, comments, or
 * questionnaire answers when the user refines a finished plan instead of starting work.
 */
export function mergeOrCreateProjectPlan(
  currentPlan: ProjectTaskPlan | null | undefined,
  input: {
    title: string;
    goal?: string;
    steps: PlanStepInput[];
    mode?: 'merge' | 'append' | 'replace';
    replace?: boolean;
    isGlobal?: boolean;
    initialFirstStepStatus?: PlanStepStatus;
    createdAfterMessageId?: string;
    policy?: AgentPolicy;
    nowIso?: string;
  },
): {
  plan: ProjectTaskPlan;
  action: 'created' | 'replaced' | 'merged' | 'appended';
  addedCount: number;
  updatedCount: number;
} {
  const now = input.nowIso ?? new Date().toISOString();
  const explicitReplace = Boolean(input.replace) || input.mode === 'replace';

  // Brand new plan, completed old plan, questionnaire stub, or explicit user-requested replacement
  if (
    !currentPlan ||
    currentPlan.steps.length === 0 ||
    explicitReplace ||
    summarizePlanProgress(currentPlan).openCount === 0 ||
    isQuestionnaireStubPlan(currentPlan)
  ) {
    const fresh = createProjectPlan({
      title: input.title,
      goal: input.goal,
      steps: input.steps,
      isGlobal: input.isGlobal,
      initialFirstStepStatus: input.initialFirstStepStatus,
      createdAfterMessageId: input.createdAfterMessageId,
      nowIso: now,
    });
    // Preserve answered questionnaire history when turning a stub into a real plan
    const preservedQuestionnaire =
      !explicitReplace && currentPlan?.questionnaire && isQuestionnaireStubPlan(currentPlan)
        ? currentPlan.questionnaire
        : undefined;
    const preservedComments =
      !explicitReplace && currentPlan && isQuestionnaireStubPlan(currentPlan)
        ? currentPlan.comments
        : [];
    return {
      plan: {
        ...fresh,
        ...(preservedQuestionnaire ? { questionnaire: preservedQuestionnaire } : {}),
        ...(preservedComments.length > 0 ? { comments: preservedComments } : {}),
      },
      action: currentPlan && currentPlan.steps.length > 0 ? 'replaced' : 'created',
      addedCount: fresh.steps.length,
      updatedCount: 0,
    };
  }

  // Match incoming steps against existing steps by explicit id or title similarity
  const existing = currentPlan.steps;
  const incomingEntries = input.steps
    .map((raw) => {
      const title = typeof raw === 'string' ? raw.trim() : String(raw?.title ?? '').trim();
      const explicitId =
        typeof raw === 'object' && raw && raw.id ? String(raw.id).trim() : undefined;
      return { raw, title, explicitId };
    })
    .filter((entry) => entry.title.length > 0);

  const usedExistingIndices = new Set<number>();
  const matchedPairs: Array<{ incomingIdx: number; existingIdx: number }> = [];

  for (let i = 0; i < incomingEntries.length; i++) {
    const inc = incomingEntries[i];
    let bestIdx = -1;
    let bestScore = 0;

    if (inc.explicitId) {
      const byId = existing.findIndex(
        (s, idx) => !usedExistingIndices.has(idx) && s.id === inc.explicitId,
      );
      if (byId !== -1) {
        bestIdx = byId;
        bestScore = 1;
      }
    }
    if (bestIdx === -1) {
      for (let j = 0; j < existing.length; j++) {
        if (usedExistingIndices.has(j)) continue;
        const score = computeStepTitleSimilarity(inc.title, existing[j].title);
        if (score >= 0.55 && score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }
    }
    if (bestIdx !== -1) {
      usedExistingIndices.add(bestIdx);
      matchedPairs.push({ incomingIdx: i, existingIdx: bestIdx });
    }
  }

  const matchedByIncoming = new Map(matchedPairs.map((p) => [p.incomingIdx, p.existingIdx]));
  const matchedCount = matchedPairs.length;
  const isSameTurn =
    Boolean(currentPlan.createdAfterMessageId) &&
    Boolean(input.createdAfterMessageId) &&
    currentPlan.createdAfterMessageId === input.createdAfterMessageId;

  // Same-turn replacement of a temporary diagnostic plan in PLAN mode (0 overlap, same user turn)
  if (isSameTurn && input.policy === 'plan' && matchedCount === 0 && input.mode !== 'append') {
    const fresh = createProjectPlan({
      title: input.title,
      goal: input.goal,
      steps: input.steps,
      initialFirstStepStatus: input.initialFirstStepStatus,
      createdAfterMessageId: input.createdAfterMessageId,
      nowIso: now,
    });
    return {
      plan: {
        ...fresh,
        comments: currentPlan.comments,
        ...(currentPlan.questionnaire ? { questionnaire: currentPlan.questionnaire } : {}),
      },
      action: 'replaced',
      addedCount: fresh.steps.length,
      updatedCount: 0,
    };
  }

  const defaultNewStatus: PlanStepStatus = input.policy === 'plan' ? 'pending' : 'pending';

  // Partial addition / delta: model only sent new/modified steps instead of full plan -> NEVER drop existing steps!
  const isPartialDelta =
    input.mode === 'append' ||
    matchedCount === 0 ||
    (incomingEntries.length < existing.length &&
      matchedCount < Math.ceil(existing.length * 0.5));

  if (isPartialDelta) {
    const nextSteps = existing.map((s) => ({ ...s }));
    let nextNum = nextUniqueStepNumber(nextSteps);
    const usedIds = new Set(nextSteps.map((s) => s.id));
    let addedCount = 0;
    let updatedCount = 0;

    for (let i = 0; i < incomingEntries.length; i++) {
      const inc = incomingEntries[i];
      const existingIdx = matchedByIncoming.get(i);
      if (existingIdx !== undefined) {
        const prev = nextSteps[existingIdx];
        const obj = typeof inc.raw === 'object' && inc.raw ? inc.raw : undefined;
        const nextStatus = obj?.status ? normalizePlanStatus(obj.status) : prev.status;
        const rawNote = obj?.aiNote ?? obj?.note;
        const nextSubsteps =
          obj?.substeps !== undefined
            ? normalizeSubSteps(prev.id, obj.substeps, nextStatus)
            : prev.substeps;
        nextSteps[existingIdx] = {
          ...prev,
          title: inc.title,
          status: nextStatus,
          aiNote: rawNote !== undefined ? String(rawNote).trim() || undefined : prev.aiNote,
          verificationHint:
            obj?.verificationHint !== undefined
              ? String(obj.verificationHint).trim() || undefined
              : prev.verificationHint,
          ...(nextSubsteps ? { substeps: nextSubsteps } : {}),
        };
        updatedCount += 1;
      } else {
        let newId = `step-${nextNum++}`;
        while (usedIds.has(newId)) newId = `step-${nextNum++}`;
        usedIds.add(newId);
        const built = buildPlanStepFromInput(inc.raw, newId, defaultNewStatus);
        if (built) {
          nextSteps.push(built);
          addedCount += 1;
        }
      }
    }

    return {
      plan: {
        ...currentPlan,
        updatedAt: now,
        steps: nextSteps,
        ...(input.createdAfterMessageId
          ? { createdAfterMessageId: input.createdAfterMessageId }
          : {}),
      },
      action: 'appended',
      addedCount,
      updatedCount,
    };
  }

  // Full refined revision of the same plan: keep incoming order & refinements while preserving
  // existing plan identity, comments, questionnaire, matched step progress/substeps, AND any
  // already-completed (`done`/`in_progress`) steps that weren't explicitly repeated.
  const refinedSteps: PlanStep[] = [];
  let nextNum = nextUniqueStepNumber(existing);
  const usedIds = new Set<string>();
  let addedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < incomingEntries.length; i++) {
    const inc = incomingEntries[i];
    const existingIdx = matchedByIncoming.get(i);
    if (existingIdx !== undefined) {
      const prev = existing[existingIdx];
      usedIds.add(prev.id);
      const obj = typeof inc.raw === 'object' && inc.raw ? inc.raw : undefined;
      const nextStatus = obj?.status ? normalizePlanStatus(obj.status) : prev.status;
      const rawNote = obj?.aiNote ?? obj?.note;
      const nextSubsteps =
        obj?.substeps !== undefined
          ? normalizeSubSteps(prev.id, obj.substeps, nextStatus)
          : prev.substeps;
      refinedSteps.push({
        ...prev,
        title: inc.title,
        status: nextStatus,
        aiNote: rawNote !== undefined ? String(rawNote).trim() || undefined : prev.aiNote,
        verificationHint:
          obj?.verificationHint !== undefined
            ? String(obj.verificationHint).trim() || undefined
            : prev.verificationHint,
        ...(nextSubsteps ? { substeps: nextSubsteps } : {}),
      });
      updatedCount += 1;
    } else {
      let newId =
        inc.explicitId && !usedIds.has(inc.explicitId) ? inc.explicitId : `step-${nextNum++}`;
      while (usedIds.has(newId)) newId = `step-${nextNum++}`;
      usedIds.add(newId);
      const built = buildPlanStepFromInput(inc.raw, newId, defaultNewStatus);
      if (built) {
        refinedSteps.push(built);
        addedCount += 1;
      }
    }
  }

  // Keep any unmatched completed/in_progress steps so work progress is never lost
  const unmatchedCompleted = existing.filter(
    (s, idx) => !usedExistingIndices.has(idx) && (s.status === 'done' || s.status === 'in_progress'),
  );
  const finalSteps =
    unmatchedCompleted.length > 0 ? [...unmatchedCompleted, ...refinedSteps] : refinedSteps;

  const cleanTitle = input.title.trim();
  const cleanGoal = (input.goal ?? '').trim();

  return {
    plan: {
      ...currentPlan,
      title: cleanTitle && cleanTitle !== 'План задачи' ? cleanTitle : currentPlan.title,
      goal: cleanGoal || currentPlan.goal,
      updatedAt: now,
      steps: finalSteps,
      ...(input.createdAfterMessageId
        ? { createdAfterMessageId: input.createdAfterMessageId }
        : {}),
    },
    action: 'merged',
    addedCount,
    updatedCount,
  };
}

export function normalizePlanQuestionsInput(rawQuestions: unknown): PlanQuestionItem[] {
  if (!Array.isArray(rawQuestions)) return [];
  const items: PlanQuestionItem[] = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const raw = rawQuestions[i];
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const qText = String(rec.question ?? rec.title ?? rec.text ?? '').trim();
    if (!qText) continue;
    const qId = String(rec.id ?? '').trim() || `q-${items.length + 1}`;
    const rawOpts = Array.isArray(rec.options) ? rec.options : [];
    const options: PlanQuestionOption[] = [];
    for (let j = 0; j < rawOpts.length; j++) {
      const opt = rawOpts[j];
      if (typeof opt === 'string') {
        const clean = opt.trim();
        if (!clean) continue;
        options.push({
          id: `${qId}-opt-${options.length + 1}`,
          label: clean,
        });
      } else if (opt && typeof opt === 'object') {
        const o = opt as Record<string, unknown>;
        const label = String(o.label ?? o.title ?? o.text ?? '').trim();
        if (!label) continue;
        options.push({
          id: String(o.id ?? '').trim() || `${qId}-opt-${options.length + 1}`,
          label,
          description: o.description ? String(o.description).trim() || undefined : undefined,
          recommended: Boolean(o.recommended),
        });
      }
    }
    items.push({
      id: qId,
      question: qText,
      hint: rec.hint ? String(rec.hint).trim() || undefined : undefined,
      multiSelect: Boolean(rec.multi_select ?? rec.multiSelect ?? rec.multiple),
      options,
    });
  }
  return items;
}

export function formatQuestionnaireResultsMarkdown(questionnaire: PlanQuestionnaire): string {
  const answerMap = new Map<string, PlanQuestionAnswer>();
  for (const ans of questionnaire.answers) {
    answerMap.set(ans.questionId, ans);
  }
  const lines: string[] = [`### Ответы на уточнения: ${questionnaire.title}`];
  questionnaire.questions.forEach((q, idx) => {
    const ans = answerMap.get(q.id);
    const chosenLabels = (ans?.selectedOptionIds ?? [])
      .map((optId) => q.options.find((o) => o.id === optId)?.label)
      .filter((v): v is string => Boolean(v));
    const custom = ans?.customText?.trim();
    const parts: string[] = [];
    if (chosenLabels.length > 0) parts.push(chosenLabels.join(', '));
    if (custom) parts.push(custom);
    const value = parts.length > 0 ? parts.join(' · ') : '*(пропущено)*';
    lines.push(`${idx + 1}. **${q.question}** — ${value}`);
  });
  return lines.join('\n');
}

export function submitPlanQuestionnaireAnswers(
  plan: ProjectTaskPlan,
  answers: PlanQuestionAnswer[],
  nowIso = new Date().toISOString(),
): {
  plan: ProjectTaskPlan;
  summaryMarkdown: string;
  promptDirective: string;
} {
  const existing = plan.questionnaire;
  if (!existing) {
    return {
      plan,
      summaryMarkdown: '',
      promptDirective: '',
    };
  }
  const normalizedAnswers: PlanQuestionAnswer[] = existing.questions.map((q) => {
    const found = answers.find((a) => a.questionId === q.id);
    return {
      questionId: q.id,
      selectedOptionIds: Array.isArray(found?.selectedOptionIds)
        ? found.selectedOptionIds.filter((id) => q.options.some((o) => o.id === id))
        : [],
      customText: found?.customText?.trim() || undefined,
    };
  });
  const nextQuestionnaire: PlanQuestionnaire = {
    ...existing,
    status: 'submitted',
    submittedAt: nowIso,
    answers: normalizedAnswers,
  };
  const nextPlan: ProjectTaskPlan = {
    ...plan,
    updatedAt: nowIso,
    questionnaire: nextQuestionnaire,
  };
  const summaryMarkdown = formatQuestionnaireResultsMarkdown(nextQuestionnaire);
  const promptDirective = [
    summaryMarkdown,
    '',
    'Пользователь ответил на уточняющие вопросы по плану. Учти все выбранные варианты и комментарии и продолжи работу (обнови план при необходимости).',
  ].join('\n');
  return {
    plan: nextPlan,
    summaryMarkdown,
    promptDirective,
  };
}

export function shouldShowStartPlanExecutionButton(params: {
  plan?: ProjectTaskPlan | null;
  messages: MessageItem[];
  isStreaming: boolean;
  policy?: AgentPolicy;
}): boolean {
  const { plan, messages, isStreaming, policy } = params;
  if (isStreaming || !plan || plan.steps.length === 0) return false;
  if (plan.executionStartedAt) return false;
  if (plan.questionnaire?.status === 'pending') return false;

  const progress = summarizePlanProgress(plan);
  if (progress.openCount === 0) return false;

  // Show only right after plan creation before execution work completes, or in Plan policy
  const isFreshPlan = policy === 'plan' || progress.done === 0;
  if (!isFreshPlan) return false;

  // Hide immediately if the user has sent any new non-system message after the plan was created
  if (plan.createdAfterMessageId) {
    const markerIdx = messages.findIndex((m) => m.id === plan.createdAfterMessageId);
    if (markerIdx !== -1) {
      const hasLaterUserMessage = messages
        .slice(markerIdx + 1)
        .some((m) => m.role === 'user' && !m.isSystemTrigger);
      if (hasLaterUserMessage) return false;
    }
  } else {
    const lastUserMsg = [...messages]
      .reverse()
      .find((m) => m.role === 'user' && !m.isSystemTrigger);
    if (lastUserMsg && plan.createdAt) {
      const userMs = Date.parse(lastUserMsg.createdAt);
      const planMs = Date.parse(plan.createdAt);
      if (Number.isFinite(userMs) && Number.isFinite(planMs) && userMs > planMs + 1000) {
        return false;
      }
    }
  }

  return true;
}

export function updatePlanStep(
  plan: ProjectTaskPlan,
  stepIdOrIndex: string | number,
  patch: {
    status?: PlanStepStatus;
    title?: string;
    goal?: string;
    aiNote?: string;
    linkedStepNumber?: number;
    substeps?: PlanSubStepInput[];
    children?: PlanStepInput[];
    reportSummary?: string;
    completedItems?: string[];
  },
  nowIso = new Date().toISOString(),
): ProjectTaskPlan {
  const found = findPlanStepNode(plan.steps, stepIdOrIndex);
  if (!found) return plan;

  const cascadeChildrenStatus = (nodes: PlanStep[], status: PlanStepStatus): PlanStep[] =>
    nodes.map((child) => {
      if (status === 'done' && child.status === 'skipped') return child;
      return {
        ...child,
        status,
        ...(child.substeps
          ? {
              substeps: child.substeps.map((sub) =>
                status === 'done' && sub.status === 'skipped' ? sub : { ...sub, status },
              ),
            }
          : {}),
        ...(child.children ? { children: cascadeChildrenStatus(child.children, status) } : {}),
      };
    });

  const mapped = mapStepTreeById(plan.steps, found.step.id, (step) => {
    const linked = new Set(step.linkedStepNumbers ?? []);
    if (typeof patch.linkedStepNumber === 'number' && Number.isFinite(patch.linkedStepNumber)) {
      linked.add(patch.linkedStepNumber);
    }
    const nextStatus =
      patch.status !== undefined ? normalizePlanStatus(patch.status) : step.status;

    let nextSubsteps = step.substeps;
    if (patch.substeps !== undefined) {
      nextSubsteps = normalizeSubSteps(step.id, patch.substeps, nextStatus);
    } else if (patch.status !== undefined && nextSubsteps && nextSubsteps.length > 0) {
      if (nextStatus === 'done') {
        nextSubsteps = nextSubsteps.map((sub) =>
          sub.status === 'skipped' ? sub : { ...sub, status: 'done' as const },
        );
      } else if (nextStatus === 'pending' && nextSubsteps.every((sub) => sub.status === 'done')) {
        nextSubsteps = nextSubsteps.map((sub) => ({ ...sub, status: 'pending' as const }));
      }
    }

    let nextChildren = step.children;
    if (patch.children !== undefined) {
      nextChildren = normalizeChildSteps(step.id, patch.children, nextStatus);
    } else if (patch.status !== undefined && nextChildren && nextChildren.length > 0) {
      if (nextStatus === 'done') {
        nextChildren = cascadeChildrenStatus(nextChildren, 'done');
      } else if (nextStatus === 'pending' && nextChildren.every((c) => c.status === 'done')) {
        nextChildren = cascadeChildrenStatus(nextChildren, 'pending');
      }
    }

    const updatedStep: PlanStep = {
      ...step,
      ...(patch.title !== undefined && patch.title.trim() ? { title: patch.title.trim() } : {}),
      ...(patch.goal !== undefined ? { goal: patch.goal.trim() || undefined } : {}),
      ...(patch.status !== undefined ? { status: nextStatus } : {}),
      ...(patch.aiNote !== undefined ? { aiNote: patch.aiNote.trim() || undefined } : {}),
      ...(linked.size > 0 ? { linkedStepNumbers: Array.from(linked).sort((a, b) => a - b) } : {}),
      ...(patch.substeps !== undefined || nextSubsteps !== step.substeps
        ? { substeps: nextSubsteps }
        : {}),
      ...(patch.children !== undefined || nextChildren !== step.children
        ? { children: nextChildren }
        : {}),
    };

    if (
      patch.reportSummary?.trim() ||
      (Array.isArray(patch.completedItems) && patch.completedItems.length > 0) ||
      (updatedStep.status === 'done' &&
        ((updatedStep.children && updatedStep.children.length > 0) ||
          (updatedStep.substeps && updatedStep.substeps.length > 0)))
    ) {
      updatedStep.report = buildStepSubplanReport(updatedStep, {
        summary: patch.reportSummary,
        completedItems: patch.completedItems,
        nowIso,
      });
    }
    return updatedStep;
  });

  return maybeAttachCompletionReports(
    {
      ...plan,
      updatedAt: nowIso,
      steps: mapped.steps,
    },
    nowIso,
  );
}

export function splitPlanStep(
  plan: ProjectTaskPlan,
  stepIdOrIndex: string | number,
  rawSubsteps: PlanStepInput[],
  nowIso = new Date().toISOString(),
  options?: { asSubplan?: boolean; goal?: string },
): ProjectTaskPlan {
  const found = findPlanStepNode(plan.steps, stepIdOrIndex);
  if (!found) return plan;
  const target = found.step;
  const hasRichChildren = rawSubsteps.some(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      (Boolean(item.children?.length) || Boolean(item.substeps?.length) || Boolean(item.goal)),
  );
  const useRecursiveChildren =
    Boolean(options?.asSubplan) ||
    found.depth > 0 ||
    Boolean(target.children && target.children.length > 0) ||
    hasRichChildren;

  if (useRecursiveChildren) {
    const normalizedChildren = normalizeChildSteps(target.id, rawSubsteps, target.status);
    if (!normalizedChildren || normalizedChildren.length === 0) return plan;
    const mapped = mapStepTreeById(plan.steps, target.id, (step) => ({
      ...step,
      ...(options?.goal?.trim() ? { goal: options.goal.trim() } : {}),
      children: normalizedChildren,
      status: deriveParentStatusFromChildren(step.status, normalizedChildren),
    }));
    return maybeAttachCompletionReports(
      {
        ...plan,
        isGlobal: true,
        updatedAt: nowIso,
        steps: mapped.steps,
      },
      nowIso,
    );
  }

  const normalized = normalizeSubSteps(
    target.id,
    rawSubsteps as PlanSubStepInput[],
    target.status,
  );
  if (!normalized || normalized.length === 0) return plan;
  const mapped = mapStepTreeById(plan.steps, target.id, (step) => ({
    ...step,
    substeps: normalized,
  }));
  return maybeAttachCompletionReports(
    {
      ...plan,
      updatedAt: nowIso,
      steps: mapped.steps,
    },
    nowIso,
  );
}

export function updatePlanSubStep(
  plan: ProjectTaskPlan,
  stepIdOrIndex: string | number,
  subStepIdOrIndex: string | number,
  patch: {
    status?: PlanStepStatus;
    title?: string;
    aiNote?: string;
    linkedStepNumber?: number;
  },
  nowIso = new Date().toISOString(),
): ProjectTaskPlan {
  const found = findPlanStepNode(plan.steps, stepIdOrIndex);
  if (!found) return plan;
  const targetStep = found.step;
  if (!targetStep.substeps || targetStep.substeps.length === 0) return plan;

  const subIdx = resolveSubStepIndex(targetStep.substeps, subStepIdOrIndex);
  if (subIdx === -1) return plan;

  const nextSubsteps = targetStep.substeps.map((sub, idx) => {
    if (idx !== subIdx) return sub;
    return {
      ...sub,
      ...(patch.title !== undefined && patch.title.trim() ? { title: patch.title.trim() } : {}),
      ...(patch.status !== undefined ? { status: normalizePlanStatus(patch.status) } : {}),
      ...(patch.aiNote !== undefined ? { aiNote: patch.aiNote.trim() || undefined } : {}),
    };
  });

  const derivedStatus = deriveParentStatusFromSubsteps(targetStep.status, nextSubsteps);
  const linked = new Set(targetStep.linkedStepNumbers ?? []);
  if (typeof patch.linkedStepNumber === 'number' && Number.isFinite(patch.linkedStepNumber)) {
    linked.add(patch.linkedStepNumber);
  }

  const mapped = mapStepTreeById(plan.steps, targetStep.id, (step) => {
    const updatedStep: PlanStep = {
      ...step,
      status: derivedStatus,
      substeps: nextSubsteps,
      ...(linked.size > 0
        ? { linkedStepNumbers: Array.from(linked).sort((a, b) => a - b) }
        : {}),
    };
    if (derivedStatus === 'done') {
      updatedStep.report = buildStepSubplanReport(updatedStep, { nowIso });
    }
    return updatedStep;
  });

  return maybeAttachCompletionReports(
    {
      ...plan,
      updatedAt: nowIso,
      steps: mapped.steps,
    },
    nowIso,
  );
}

export function resolveStepIndex(steps: PlanStep[], stepIdOrIndex: string | number): number {
  if (typeof stepIdOrIndex === 'number') {
    if (stepIdOrIndex >= 1 && stepIdOrIndex <= steps.length) return stepIdOrIndex - 1;
    if (stepIdOrIndex >= 0 && stepIdOrIndex < steps.length) return stepIdOrIndex;
    return -1;
  }
  const key = stepIdOrIndex.trim();
  const byId = steps.findIndex((s) => s.id === key);
  if (byId !== -1) return byId;
  const numeric = Number(key.replace(/^step-/i, ''));
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= steps.length) {
    return numeric - 1;
  }
  return -1;
}

export function addPlanComment(
  plan: ProjectTaskPlan,
  comment: {
    author: 'ai' | 'user';
    text: string;
    stepId?: string;
    createdAt?: string;
  },
): ProjectTaskPlan {
  const cleanText = comment.text.trim();
  if (!cleanText) return plan;
  const now = comment.createdAt ?? new Date().toISOString();
  const foundStep = comment.stepId ? findPlanStepNode(plan.steps, comment.stepId) : null;
  const resolvedStepId = foundStep ? foundStep.step.id : undefined;

  const entry: PlanComment = {
    id: `pc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    author: comment.author,
    stepId: resolvedStepId,
    text: cleanText,
    createdAt: now,
    acknowledged: comment.author === 'ai',
  };

  return {
    ...plan,
    updatedAt: now,
    comments: [...plan.comments, entry],
  };
}

export function acknowledgeUserPlanComments(plan: ProjectTaskPlan): ProjectTaskPlan {
  const hasUnread = plan.comments.some((c) => c.author === 'user' && !c.acknowledged);
  if (!hasUnread) return plan;
  return {
    ...plan,
    comments: plan.comments.map((c) =>
      c.author === 'user' ? { ...c, acknowledged: true } : c,
    ),
  };
}

export function getUnreadUserPlanComments(plan?: ProjectTaskPlan | null): PlanComment[] {
  if (!plan) return [];
  return plan.comments.filter((c) => c.author === 'user' && !c.acknowledged);
}

export function summarizePlanProgress(plan?: ProjectTaskPlan | null): PlanProgressSummary {
  if (!plan || plan.steps.length === 0) {
    return {
      total: 0,
      done: 0,
      inProgress: 0,
      blocked: 0,
      manualReview: 0,
      pending: 0,
      skipped: 0,
      openCount: 0,
      percent: 0,
      substepsTotal: 0,
      substepsDone: 0,
      nestedTotal: 0,
      nestedDone: 0,
      maxDepth: 0,
    };
  }
  let done = 0;
  let inProgress = 0;
  let blocked = 0;
  let manualReview = 0;
  let pending = 0;
  let skipped = 0;
  let substepsTotal = 0;
  let substepsDone = 0;
  let nestedTotal = 0;
  let nestedDone = 0;
  let maxDepth = 1;

  const walkNested = (nodes: PlanStep[], depth: number) => {
    for (const node of nodes) {
      if (depth > maxDepth) maxDepth = depth;
      if (depth > 1) {
        nestedTotal += 1;
        if (node.status === 'done' || node.status === 'skipped') nestedDone += 1;
      }
      if (node.substeps && node.substeps.length > 0) {
        if (depth + 1 > maxDepth) maxDepth = depth + 1;
        substepsTotal += node.substeps.length;
        for (const sub of node.substeps) {
          if (sub.status === 'done' || sub.status === 'skipped') substepsDone += 1;
        }
      }
      if (node.children && node.children.length > 0) {
        walkNested(node.children, depth + 1);
      }
    }
  };

  for (const s of plan.steps) {
    if (s.status === 'done') done += 1;
    else if (s.status === 'in_progress') inProgress += 1;
    else if (s.status === 'blocked') blocked += 1;
    else if (s.status === 'manual_review') manualReview += 1;
    else if (s.status === 'skipped') skipped += 1;
    else pending += 1;
  }
  walkNested(plan.steps, 1);

  const total = plan.steps.length;
  const openCount = pending + inProgress + blocked + manualReview;
  const closed = done + skipped;
  const percent = total > 0 ? Math.round((closed / total) * 100) : 0;
  return {
    total,
    done,
    inProgress,
    blocked,
    manualReview,
    pending,
    skipped,
    openCount,
    percent,
    substepsTotal,
    substepsDone,
    nestedTotal,
    nestedDone,
    maxDepth,
  };
}

export interface PlanProgressLevelTier {
  level: 1 | 2 | 3;
  label: string;
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  manualReview: number;
  skipped: number;
  pending: number;
  percent: number;
  donePct: number;
  inProgressPct: number;
  blockedPct: number;
  manualReviewPct: number;
  skippedPct: number;
}

const LEVEL_TIER_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Уровень 1 (план)',
  2: 'Уровень 2 (подпланы)',
  3: 'Уровень 3 (подшаги)',
};

/**
 * Computes compact status breakdowns per nesting depth (1..maxLevels, capped at 3)
 * for rendering layered thin progress bars inside the unified Plan tab header.
 * Deeper nodes beyond maxLevels are rolled into level `maxLevels` so no task is lost.
 */
export function summarizePlanProgressByDepth(
  plan?: ProjectTaskPlan | null,
  maxLevels: 1 | 2 | 3 = 3,
): PlanProgressLevelTier[] {
  if (!plan || plan.steps.length === 0) return [];
  const buckets: Record<1 | 2 | 3, {
    total: number;
    done: number;
    inProgress: number;
    blocked: number;
    manualReview: number;
    skipped: number;
    pending: number;
  }> = {
    1: { total: 0, done: 0, inProgress: 0, blocked: 0, manualReview: 0, skipped: 0, pending: 0 },
    2: { total: 0, done: 0, inProgress: 0, blocked: 0, manualReview: 0, skipped: 0, pending: 0 },
    3: { total: 0, done: 0, inProgress: 0, blocked: 0, manualReview: 0, skipped: 0, pending: 0 },
  };

  const clampLevel = (depth: number): 1 | 2 | 3 => {
    const capped = Math.min(Math.max(depth, 1), maxLevels);
    return capped as 1 | 2 | 3;
  };

  const addStatus = (level: 1 | 2 | 3, status: PlanStepStatus) => {
    const b = buckets[level];
    b.total += 1;
    if (status === 'done') b.done += 1;
    else if (status === 'in_progress') b.inProgress += 1;
    else if (status === 'blocked') b.blocked += 1;
    else if (status === 'manual_review') b.manualReview += 1;
    else if (status === 'skipped') b.skipped += 1;
    else b.pending += 1;
  };

  const walk = (nodes: PlanStep[], depth: number) => {
    const level = clampLevel(depth);
    for (const node of nodes) {
      addStatus(level, node.status);
      if (node.substeps && node.substeps.length > 0) {
        const subLevel = clampLevel(depth + 1);
        for (const sub of node.substeps) {
          addStatus(subLevel, sub.status);
        }
      }
      if (node.children && node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(plan.steps, 1);

  const result: PlanProgressLevelTier[] = [];
  for (const lvl of [1, 2, 3] as const) {
    if (lvl > maxLevels) break;
    const b = buckets[lvl];
    if (b.total === 0) continue;
    const closed = b.done + b.skipped;
    result.push({
      level: lvl,
      label: LEVEL_TIER_LABELS[lvl],
      ...b,
      percent: Math.round((closed / b.total) * 100),
      donePct: (b.done / b.total) * 100,
      inProgressPct: (b.inProgress / b.total) * 100,
      blockedPct: (b.blocked / b.total) * 100,
      manualReviewPct: (b.manualReview / b.total) * 100,
      skippedPct: (b.skipped / b.total) * 100,
    });
  }
  return result;
}

function pickActiveIndex<T extends { status: PlanStepStatus }>(items: T[]): number {
  let idx = items.findIndex((s) => s.status === 'in_progress');
  if (idx === -1) idx = items.findIndex((s) => s.status === 'manual_review');
  if (idx === -1) idx = items.findIndex((s) => s.status === 'pending');
  if (idx === -1) idx = items.findIndex((s) => s.status === 'blocked');
  return idx;
}

export function resolveActivePlanStepSummary(
  plan?: ProjectTaskPlan | null,
): ActivePlanStepSummary | null {
  if (!plan || plan.steps.length === 0) return null;

  const activeIdx = pickActiveIndex(plan.steps);
  if (activeIdx === -1) return null;

  const step = plan.steps[activeIdx];
  const totalSteps = plan.steps.length;
  const stepIndex = activeIdx + 1;
  const doneSteps = plan.steps.filter((s) => s.status === 'done' || s.status === 'skipped').length;

  const activeAncestorIds: string[] = [];
  let activeNodeId = step.id;
  let activeSubStep: ActivePlanStepSummary['activeSubStep'];
  const trailSegments: string[] = [`Шаг ${stepIndex}/${totalSteps}: ${step.title}`];

  let cursor = step;
  while (cursor.children && cursor.children.length > 0) {
    const childIdx = pickActiveIndex(cursor.children);
    if (childIdx === -1) break;
    activeAncestorIds.push(cursor.id);
    const child = cursor.children[childIdx];
    activeNodeId = child.id;
    activeSubStep = {
      id: child.id,
      index: childIdx + 1,
      total: cursor.children.length,
      title: child.title,
      status: child.status,
    };
    trailSegments.push(`${childIdx + 1}/${cursor.children.length}: ${child.title}`);
    cursor = child;
  }

  if (cursor.substeps && cursor.substeps.length > 0) {
    const subIdx = pickActiveIndex(cursor.substeps);
    if (subIdx !== -1) {
      if (!activeAncestorIds.includes(cursor.id)) {
        activeAncestorIds.push(cursor.id);
      }
      const sub = cursor.substeps[subIdx];
      activeNodeId = sub.id;
      activeSubStep = {
        id: sub.id,
        index: subIdx + 1,
        total: cursor.substeps.length,
        title: sub.title,
        status: sub.status,
      };
      trailSegments.push(`${subIdx + 1}/${cursor.substeps.length}: ${sub.title}`);
    }
  }

  const bannerText = trailSegments.join(' → ');

  return {
    stepId: step.id,
    stepIndex,
    totalSteps,
    title: step.title,
    status: step.status,
    doneSteps,
    activeSubStep,
    activeNodeId,
    activeAncestorIds,
    bannerText,
  };
}

export function formatPlanForPrompt(plan?: ProjectTaskPlan | null, policy?: AgentPolicy): string {
  if (!plan || plan.steps.length === 0) {
    if (policy === 'plan') {
      return '(План ещё не создан — в режиме PLAN сначала изучи нужные файлы и логи read-only инструментами, а по итогам исследования вызови plan_create с итоговым планом работы: конкретными шагами правок, файлов и проверок для реализации.)';
    }
    return '(План текущей задачи ещё не создан — первым шагом вызови plan_create и сразу приступай к выполнению шага 1.)';
  }
  const summary = summarizePlanProgress(plan);
  const statusIcon: Record<PlanStepStatus, string> = {
    pending: '[ ]',
    in_progress: '[~]',
    done: '[x]',
    blocked: '[!]',
    manual_review: '[? ручной контроль]',
    skipped: '[-]',
  };
  const planKind = plan.isGlobal || hasNestedPlanTree(plan) ? 'Глобальный план (дерево)' : 'Активный план';
  const nestedNote =
    summary.nestedTotal > 0 ? `, подзадач: ${summary.nestedDone}/${summary.nestedTotal}` : '';
  const lines = [
    `${planKind}: «${plan.title}» (${summary.done}/${summary.total} готово${nestedNote}, открыто: ${summary.openCount})`,
    `Цель: ${plan.goal}`,
  ];

  const renderNodes = (nodes: PlanStep[], depth: number) => {
    const indent = '  '.repeat(depth);
    for (const step of nodes) {
      const notePart = step.aiNote ? ` — заметка ИИ: ${step.aiNote}` : '';
      lines.push(`${indent}- ${statusIcon[step.status]} (${step.id}) ${step.title}${notePart}`);
      if (step.goal && step.goal !== step.title) {
        lines.push(`${indent}  Цель этапа: ${step.goal}`);
      }
      if (step.report?.summary) {
        lines.push(`${indent}  Отчёт по этапу: ${step.report.summary}`);
      }
      if (step.children && step.children.length > 0) {
        renderNodes(step.children, depth + 1);
      }
      if (step.substeps && step.substeps.length > 0) {
        for (const sub of step.substeps) {
          const subNote = sub.aiNote ? ` — ${sub.aiNote}` : '';
          lines.push(`${indent}  - ${statusIcon[sub.status]} (${sub.id}) ${sub.title}${subNote}`);
        }
      }
      const stepComments = plan.comments.filter((c) => c.stepId === step.id).slice(-3);
      for (const c of stepComments) {
        const who = c.author === 'user' ? 'ПОЛЬЗОВАТЕЛЬ' : 'ИИ';
        const fresh = c.author === 'user' && !c.acknowledged ? ' [НОВОЕ УКАЗАНИЕ]' : '';
        lines.push(`${indent}    ↳ ${who}${fresh}: ${c.text}`);
      }
    }
  };

  renderNodes(plan.steps, 0);

  if (plan.report?.summary) {
    lines.push(`Итоговый отчёт по плану: ${plan.report.summary}`);
  }

  const generalComments = plan.comments.filter((c) => !c.stepId).slice(-5);
  if (generalComments.length > 0) {
    lines.push('Общие комментарии к плану:');
    for (const c of generalComments) {
      const who = c.author === 'user' ? 'ПОЛЬЗОВАТЕЛЬ' : 'ИИ';
      const fresh = c.author === 'user' && !c.acknowledged ? ' [НОВОЕ УКАЗАНИЕ]' : '';
      lines.push(`  - ${who}${fresh}: ${c.text}`);
    }
  }
  const lastDoneIdx = plan.steps.reduce(
    (acc, s, idx) => (s.status === 'done' || s.status === 'skipped' ? idx : acc),
    -1,
  );
  if (lastDoneIdx > 0) {
    const staleLeading = plan.steps
      .slice(0, lastDoneIdx)
      .filter((s) => s.status === 'in_progress');
    if (staleLeading.length > 0) {
      const ids = staleLeading.map((s) => `${s.id} («${s.title}»)`).join(', ');
      lines.push(
        `⚠️ Внимание: более поздние шаги уже закрыты, но ${ids} всё ещё в статусе in_progress — не забудь закрыть его через plan_update_step(step_id="${staleLeading[0].id}", status="done", note="...").`,
      );
    }
  }
  if (plan.questionnaire) {
    if (plan.questionnaire.status === 'pending') {
      lines.push(
        `⏳ В панели «План» открыт опросник уточнений «${plan.questionnaire.title}» (${plan.questionnaire.questions.length} вопр.) — ожидаются ответы пользователя.`,
      );
    } else {
      lines.push(formatQuestionnaireResultsMarkdown(plan.questionnaire));
    }
  }
  if (policy === 'plan' && summary.openCount > 0 && !isQuestionnaireStubPlan(plan)) {
    lines.push(
      'ℹ️ План уже сформирован. Если пользователь вносит правки, уточнения или дополнения — сохраняй и дополняй ЭТОТ план через plan_update_step / plan_add_step / plan_split_step / plan_remove_step (включая вложенные подпланы через parent_step_id), не теряя существующие шаги. Полная замена (plan_create с "replace": true) допустима только если пользователь явно отменил текущий план и попросил составить новый.',
    );
  }
  return lines.join('\n');
}

/**
 * Reconciles a stale auto-initialized leading `in_progress` step (most commonly `step-1`,
 * which `createProjectPlan` starts as `in_progress`) when the agent completed all remaining
 * steps of the plan (`done`/`skipped`) and delivered a clean final response without explicitly
 * closing the untouched initial step.
 */
export function reconcileStaleLeadingInProgressSteps(
  plan: ProjectTaskPlan,
  nowIso = new Date().toISOString(),
): { plan: ProjectTaskPlan; reconciledIds: string[] } {
  if (!plan || plan.steps.length < 2) {
    return { plan: maybeAttachCompletionReports(plan, nowIso), reconciledIds: [] };
  }
  const hasDoneLaterStep = plan.steps.slice(1).some((s) => s.status === 'done');
  if (!hasDoneLaterStep) {
    return { plan: maybeAttachCompletionReports(plan, nowIso), reconciledIds: [] };
  }
  const openSteps = plan.steps.filter(
    (s) =>
      s.status === 'pending' ||
      s.status === 'in_progress' ||
      s.status === 'blocked' ||
      s.status === 'manual_review',
  );
  if (openSteps.length === 0) {
    return { plan: maybeAttachCompletionReports(plan, nowIso), reconciledIds: [] };
  }
  const lastDoneIdx = plan.steps.reduce(
    (acc, s, idx) => (s.status === 'done' ? idx : acc),
    -1,
  );
  const allOpenAreStaleLeading = openSteps.every((s) => {
    const idx = plan.steps.indexOf(s);
    const untouched = !s.aiNote && (!s.linkedStepNumbers || s.linkedStepNumbers.length === 0);
    return idx >= 0 && idx < lastDoneIdx && s.status === 'in_progress' && untouched;
  });
  if (!allOpenAreStaleLeading) {
    return { plan: maybeAttachCompletionReports(plan, nowIso), reconciledIds: [] };
  }

  const staleIdSet = new Set(openSteps.map((s) => s.id));
  const nextSteps = plan.steps.map((step) =>
    staleIdSet.has(step.id)
      ? {
          ...step,
          status: 'done' as const,
          aiNote: 'Завершено в рамках выполненного плана',
          ...(step.substeps
            ? {
                substeps: step.substeps.map((sub) =>
                  sub.status === 'skipped' ? sub : { ...sub, status: 'done' as const },
                ),
              }
            : {}),
        }
      : step,
  );
  return {
    plan: maybeAttachCompletionReports(
      {
        ...plan,
        updatedAt: nowIso,
        steps: nextSteps,
      },
      nowIso,
    ),
    reconciledIds: openSteps.map((s) => s.id),
  };
}

export function formatUserCommentDirective(
  plan: ProjectTaskPlan,
  comments: PlanComment[],
): string {
  if (comments.length === 0) return '';
  const items = comments.map((c) => {
    const found = c.stepId ? findPlanStepNode(plan.steps, c.stepId) : null;
    const prefix = found ? `[К шагу ${found.step.id}: «${found.step.title}»] ` : '[К общему плану] ';
    return `- ${prefix}${c.text}`;
  });
  return [
    'ПРИОРИТЕТНОЕ УКАЗАНИЕ ПОЛЬЗОВАТЕЛЯ ИЗ ПАНЕЛИ «ПЛАН»:',
    ...items,
    'Учти эти замечания немедленно: скорректируй и дополни существующий план через plan_update_step / plan_add_step / plan_split_step / plan_remove_step (не удаляя остальные шаги без явной просьбы) и продолжай работу.',
  ].join('\n');
}

export function applyPlanAgentToolCall(
  currentPlan: ProjectTaskPlan | null | undefined,
  toolName: string,
  args: Record<string, unknown>,
  stepNumber?: number,
  policy?: AgentPolicy,
  lastUserMessageId?: string,
): {
  nextPlan: ProjectTaskPlan | null;
  status: 'ok' | 'error';
  summary: string;
  output: string;
  pauseForQuestionnaire?: boolean;
  /** Previous plan archived when replaced or completed and superseded by a new plan. */
  archivedPlan?: ProjectTaskPlan;
} {
  const normalized = toolName.trim();
  const refreshMessageAnchor =
    policy === 'plan' || !currentPlan?.executionStartedAt ? lastUserMessageId : undefined;

  if (normalized === 'plan_create') {
    const title = String(args.title ?? args.name ?? 'План задачи').trim();
    const goal = String(args.goal ?? args.description ?? title).trim();
    const rawSteps = Array.isArray(args.steps) ? args.steps : [];
    if (rawSteps.length === 0) {
      return {
        nextPlan: currentPlan ?? null,
        status: 'error',
        summary: 'План не создан: пустой список шагов',
        output: 'Передайте непустой массив steps: [{"title": "Шаг 1"}, ...].',
      };
    }

    const parentStepKey = (args.parent_step_id ?? args.parentStepId) as string | number | undefined;
    if (
      parentStepKey !== undefined &&
      parentStepKey !== null &&
      String(parentStepKey).trim() !== '' &&
      currentPlan
    ) {
      const foundParent = findPlanStepNode(currentPlan.steps, parentStepKey);
      if (!foundParent) {
        return {
          nextPlan: currentPlan,
          status: 'error',
          summary: `Родительский этап «${String(parentStepKey)}» не найден`,
          output: `Доступные этапы: ${Array.from(collectAllStepIds(currentPlan.steps)).join(', ')}`,
        };
      }
      const nestedPlan = splitPlanStep(
        currentPlan,
        foundParent.step.id,
        rawSteps as PlanStepInput[],
        new Date().toISOString(),
        { asSubplan: true, goal },
      );
      const updated = refreshMessageAnchor
        ? { ...nestedPlan, createdAfterMessageId: refreshMessageAnchor }
        : nestedPlan;
      const updatedParent = findPlanStepNode(updated.steps, foundParent.step.id)?.step;
      const childCount = updatedParent?.children?.length ?? 0;
      return {
        nextPlan: updated,
        status: 'ok',
        summary: `Вложенный подплан для ${foundParent.step.id} («${foundParent.step.title}»): ${childCount} шагов`,
        output: formatPlanForPrompt(updated, policy),
      };
    }

    const rawMode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : undefined;
    const mode =
      rawMode === 'replace' || rawMode === 'append' || rawMode === 'merge' ? rawMode : undefined;
    const explicitReplace =
      args.replace === true || args.reset === true || mode === 'replace';
    const isGlobal = args.is_global === true || args.isGlobal === true;

    const outcome = mergeOrCreateProjectPlan(currentPlan, {
      title,
      goal,
      steps: rawSteps as PlanStepInput[],
      mode,
      replace: explicitReplace,
      isGlobal,
      initialFirstStepStatus: policy === 'plan' ? 'pending' : 'in_progress',
      createdAfterMessageId: lastUserMessageId,
      policy,
    });
    const nextPlan = outcome.plan;

    let archivedPlan: ProjectTaskPlan | undefined;
    if (
      outcome.action === 'replaced' &&
      currentPlan &&
      currentPlan.steps.length > 0 &&
      !isQuestionnaireStubPlan(currentPlan)
    ) {
      const prevOpen = summarizePlanProgress(currentPlan).openCount;
      const reason = prevOpen === 0 ? 'completed' : 'replaced';
      const nowIso = new Date().toISOString();
      const finalizedPrev = maybeAttachCompletionReports(currentPlan, nowIso);
      archivedPlan = {
        ...finalizedPrev,
        archivedAt: nowIso,
        archiveReason: reason,
      };
    }

    const summary =
      outcome.action === 'appended'
        ? `План «${nextPlan.title}» дополнен (+${outcome.addedCount} шагов, всего ${nextPlan.steps.length})`
        : outcome.action === 'merged'
          ? `План «${nextPlan.title}» обновлён (${nextPlan.steps.length} шагов, сохранены история и комментарии)`
          : outcome.action === 'replaced'
            ? `Создан новый план «${nextPlan.title}» (${nextPlan.steps.length} шагов)`
            : `Создан план «${nextPlan.title}» (${nextPlan.steps.length} шагов)`;
    const preserveNotice =
      outcome.action === 'appended'
        ? '\n(Существующие шаги предыдущего плана автоматически сохранены и дополнены. Для полной отмены старого плана и создания нового с нуля передавайте "replace": true только по явному указанию пользователя.)'
        : archivedPlan
          ? `\n(Предыдущий план «${archivedPlan.title}» сохранён в историю планов.)`
          : '';
    return {
      nextPlan,
      status: 'ok',
      summary,
      output: `${formatPlanForPrompt(nextPlan, policy)}${preserveNotice}`,
      archivedPlan,
    };
  }

  if (normalized === 'plan_add_step') {
    if (!currentPlan) {
      return {
        nextPlan: null,
        status: 'error',
        summary: 'Нет активного плана для добавления шага',
        output: 'Сначала создайте план через plan_create.',
      };
    }
    const rawSteps: PlanStepInput[] = Array.isArray(args.steps)
      ? (args.steps as PlanStepInput[])
      : args.title
        ? [
            {
              title: String(args.title),
              goal: args.goal !== undefined ? String(args.goal) : undefined,
              status: args.status ? normalizePlanStatus(args.status) : undefined,
              aiNote:
                args.note !== undefined
                  ? String(args.note)
                  : args.ai_note !== undefined
                    ? String(args.ai_note)
                    : undefined,
              verificationHint:
                args.verification_hint !== undefined
                  ? String(args.verification_hint)
                  : undefined,
              substeps: Array.isArray(args.substeps)
                ? (args.substeps as PlanSubStepInput[])
                : undefined,
              children: Array.isArray(args.children)
                ? (args.children as PlanStepInput[])
                : undefined,
            },
          ]
        : [];
    if (rawSteps.length === 0) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: 'Не указан заголовок нового шага',
        output:
          'Передайте {"title": "Новый шаг", "after_step_id": "step-2", "parent_step_id": "step-1", "children": [...]} или массив "steps": [...].',
      };
    }
    const parentStepId = (args.parent_step_id ?? args.parentStepId) as string | number | undefined;
    const afterStepId = (args.after_step_id ?? args.afterStepId ?? args.after) as
      | string
      | number
      | undefined;
    const beforeStepId = (args.before_step_id ?? args.beforeStepId ?? args.before) as
      | string
      | number
      | undefined;
    const index =
      typeof args.index === 'number'
        ? args.index
        : typeof args.position === 'number'
          ? args.position
          : undefined;

    const { plan: updated, addedSteps } = addPlanSteps(currentPlan, rawSteps, {
      parentStepId,
      afterStepId,
      beforeStepId,
      index,
      defaultStatus: 'pending',
      createdAfterMessageId: refreshMessageAnchor,
    });
    if (addedSteps.length === 0) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: parentStepId
          ? `Не удалось добавить подшаг: родитель «${String(parentStepId)}» не найден или пустой заголовок`
          : 'Не удалось добавить шаг: пустой заголовок',
        output: 'Передайте непустое поле title или непустой массив steps.',
      };
    }
    return {
      nextPlan: updated,
      status: 'ok',
      summary:
        addedSteps.length === 1
          ? `В план добавлен шаг ${addedSteps[0].id}: «${addedSteps[0].title}»`
          : `В план добавлено шагов: ${addedSteps.length}`,
      output: formatPlanForPrompt(updated, policy),
    };
  }

  if (normalized === 'plan_remove_step') {
    if (!currentPlan) {
      return {
        nextPlan: null,
        status: 'error',
        summary: 'Нет активного плана для удаления шага',
        output: 'Сначала создайте план через plan_create.',
      };
    }
    const stepKey = (args.step_id ?? args.stepId ?? args.id ?? args.index ?? '') as
      | string
      | number;
    const subStepKey = (args.substep_id ?? args.substepId ?? args.substep) as
      | string
      | number
      | undefined;
    const { plan: updated, removedLabel } = removePlanStep(currentPlan, stepKey, {
      subStepIdOrIndex: subStepKey,
      createdAfterMessageId: refreshMessageAnchor,
    });
    if (!removedLabel) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: `Шаг «${String(stepKey)}» не найден в плане`,
        output: `Доступные шаги: ${Array.from(collectAllStepIds(currentPlan.steps)).join(', ')}`,
      };
    }
    return {
      nextPlan: updated,
      status: 'ok',
      summary: `Удалено из плана: ${removedLabel} (осталось верхних этапов: ${updated.steps.length})`,
      output: formatPlanForPrompt(updated, policy),
    };
  }

  if (normalized === 'plan_ask_questions') {
    const questions = normalizePlanQuestionsInput(args.questions ?? args.items);
    if (questions.length === 0) {
      return {
        nextPlan: currentPlan ?? null,
        status: 'error',
        summary: 'Опросник не создан: пустой список вопросов',
        output:
          'Передайте непустой массив questions: [{"question": "Вопрос?", "options": [{"label": "Вариант A", "recommended": true}, {"label": "Вариант B"}]}].',
      };
    }
    const nowIso = new Date().toISOString();
    const qTitle = String(args.title ?? 'Уточнения по задаче').trim() || 'Уточнения по задаче';
    const qIntro = args.intro ? String(args.intro).trim() || undefined : undefined;
    const questionnaire: PlanQuestionnaire = {
      id: `pq-${Date.now()}`,
      title: qTitle,
      intro: qIntro,
      status: 'pending',
      createdAt: nowIso,
      questions,
      answers: [],
    };
    const basePlan: ProjectTaskPlan =
      currentPlan ??
      createProjectPlan({
        title: qTitle,
        goal: qIntro || qTitle,
        steps: [{ title: 'Уточнить требования с пользователем', status: 'in_progress' }],
        initialFirstStepStatus: 'in_progress',
        createdAfterMessageId: lastUserMessageId,
        nowIso,
      });
    const nextPlan: ProjectTaskPlan = {
      ...basePlan,
      updatedAt: nowIso,
      questionnaire,
    };
    return {
      nextPlan,
      status: 'ok',
      summary: `Открыт опросник «${qTitle}» (${questions.length} вопр.) в панели «План»`,
      output: `Опросник с ${questions.length} вопросами передан пользователю в панель «План» и в ленту диалога. Останови шаг и дождись ответов пользователя.`,
      pauseForQuestionnaire: true,
    };
  }

  if (normalized === 'plan_split_step') {
    if (!currentPlan) {
      return {
        nextPlan: null,
        status: 'error',
        summary: 'Нет активного плана для разбиения шага',
        output: 'Сначала создайте план через plan_create.',
      };
    }
    const stepKey = (args.step_id ?? args.stepId ?? args.id ?? args.index ?? '') as string | number;
    const found = findPlanStepNode(currentPlan.steps, stepKey);
    if (!found) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: `Шаг «${String(stepKey)}» не найден в плане`,
        output: `Доступные шаги: ${Array.from(collectAllStepIds(currentPlan.steps)).join(', ')}`,
      };
    }
    const rawSubsteps = Array.isArray(args.children)
      ? (args.children as PlanStepInput[])
      : Array.isArray(args.substeps)
        ? (args.substeps as PlanStepInput[])
        : Array.isArray(args.steps)
          ? (args.steps as PlanStepInput[])
          : [];
    const asSubplan =
      args.as_subplan === true || args.asSubplan === true || Array.isArray(args.children);
    const goal = typeof args.goal === 'string' && args.goal.trim() ? args.goal.trim() : undefined;
    const updatedBase = splitPlanStep(
      currentPlan,
      found.step.id,
      rawSubsteps,
      new Date().toISOString(),
      { asSubplan, goal },
    );
    const updated = refreshMessageAnchor
      ? { ...updatedBase, createdAfterMessageId: refreshMessageAnchor }
      : updatedBase;
    const target = findPlanStepNode(updated.steps, found.step.id)?.step;
    const count = (target?.children?.length ?? 0) + (target?.substeps?.length ?? 0);
    if (count === 0) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: 'Не переданы подшаги для разбиения',
        output: 'Передайте непустой массив substeps или children: ["Подшаг 1", "Подшаг 2"].',
      };
    }
    return {
      nextPlan: updated,
      status: 'ok',
      summary: `Шаг ${target?.id ?? found.step.id} разбит на ${count} подшагов`,
      output: formatPlanForPrompt(updated, policy),
    };
  }

  if (normalized === 'plan_update_step') {
    if (!currentPlan) {
      return {
        nextPlan: null,
        status: 'error',
        summary: 'Нет активного плана для обновления',
        output: 'Сначала создайте план через plan_create.',
      };
    }
    const stepKey = (args.step_id ?? args.stepId ?? args.id ?? args.index ?? '') as string | number;
    const found = findPlanStepNode(currentPlan.steps, stepKey);
    if (!found) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: `Шаг «${String(stepKey)}» не найден в плане`,
        output: `Доступные шаги: ${Array.from(collectAllStepIds(currentPlan.steps)).join(', ')}`,
      };
    }
    const status = args.status !== undefined ? normalizePlanStatus(args.status) : undefined;
    const aiNote =
      args.note !== undefined
        ? String(args.note)
        : args.ai_note !== undefined
          ? String(args.ai_note)
          : undefined;
    const title = args.title !== undefined ? String(args.title) : undefined;
    const goal = args.goal !== undefined ? String(args.goal) : undefined;
    const subStepKey = args.substep_id ?? args.substepId ?? args.substep;

    if (subStepKey !== undefined && subStepKey !== null && String(subStepKey).trim() !== '') {
      const targetBefore = found.step;
      if (!targetBefore.substeps || targetBefore.substeps.length === 0) {
        return {
          nextPlan: currentPlan,
          status: 'error',
          summary: `У шага ${targetBefore.id} нет подшагов`,
          output: `Сначала разбейте шаг через plan_split_step(step_id="${targetBefore.id}", substeps=[...]).`,
        };
      }
      const subIdx = resolveSubStepIndex(targetBefore.substeps, subStepKey as string | number);
      if (subIdx === -1) {
        return {
          nextPlan: currentPlan,
          status: 'error',
          summary: `Подшаг «${String(subStepKey)}» не найден в ${targetBefore.id}`,
          output: `Доступные подшаги: ${targetBefore.substeps.map((s) => s.id).join(', ')}`,
        };
      }
      const updatedBase = updatePlanSubStep(currentPlan, targetBefore.id, subStepKey as string | number, {
        status,
        aiNote,
        title,
        linkedStepNumber: stepNumber,
      });
      const updated = refreshMessageAnchor
        ? { ...updatedBase, createdAfterMessageId: refreshMessageAnchor }
        : updatedBase;
      const updatedParent = findPlanStepNode(updated.steps, targetBefore.id)?.step;
      const updatedSub = updatedParent?.substeps?.[subIdx];
      const progress = summarizePlanProgress(updated);
      return {
        nextPlan: updated,
        status: 'ok',
        summary: `Подшаг ${updatedSub?.id ?? String(subStepKey)} → ${updatedSub?.status ?? status ?? 'ok'} (${progress.done}/${progress.total})`,
        output: formatPlanForPrompt(updated, policy),
      };
    }

    const rawSubsteps = Array.isArray(args.substeps)
      ? (args.substeps as PlanSubStepInput[])
      : undefined;
    const rawChildren = Array.isArray(args.children)
      ? (args.children as PlanStepInput[])
      : undefined;
    const reportSummary =
      typeof args.report_summary === 'string'
        ? args.report_summary
        : typeof args.reportSummary === 'string'
          ? args.reportSummary
          : undefined;
    const completedItems = Array.isArray(args.completed_items)
      ? args.completed_items.map((x) => String(x)).filter(Boolean)
      : Array.isArray(args.completedItems)
        ? args.completedItems.map((x) => String(x)).filter(Boolean)
        : undefined;

    const updatedBase = updatePlanStep(currentPlan, found.step.id, {
      status,
      aiNote,
      title,
      goal,
      linkedStepNumber: stepNumber,
      reportSummary,
      completedItems,
      ...(rawSubsteps ? { substeps: rawSubsteps } : {}),
      ...(rawChildren ? { children: rawChildren } : {}),
    });
    const planTitlePatch =
      typeof args.plan_title === 'string' && args.plan_title.trim()
        ? args.plan_title.trim()
        : undefined;
    const planGoalPatch =
      typeof args.plan_goal === 'string' && args.plan_goal.trim()
        ? args.plan_goal.trim()
        : undefined;
    const planReportSummary =
      typeof args.plan_report_summary === 'string'
        ? args.plan_report_summary
        : typeof args.planReportSummary === 'string'
          ? args.planReportSummary
          : undefined;
    const planCompletedItems = Array.isArray(args.plan_completed_items)
      ? args.plan_completed_items.map((x) => String(x)).filter(Boolean)
      : Array.isArray(args.planCompletedItems)
        ? args.planCompletedItems.map((x) => String(x)).filter(Boolean)
        : undefined;

    let updated: ProjectTaskPlan = {
      ...updatedBase,
      ...(planTitlePatch ? { title: planTitlePatch } : {}),
      ...(planGoalPatch ? { goal: planGoalPatch } : {}),
      ...(refreshMessageAnchor ? { createdAfterMessageId: refreshMessageAnchor } : {}),
    };
    if (planReportSummary?.trim() || (planCompletedItems && planCompletedItems.length > 0)) {
      updated = {
        ...updated,
        report: buildPlanCompletionReport(updated, {
          summary: planReportSummary,
          completedItems: planCompletedItems,
        }),
      };
    }

    const target = findPlanStepNode(updated.steps, found.step.id)?.step;
    const progress = summarizePlanProgress(updated);
    return {
      nextPlan: updated,
      status: 'ok',
      summary: `Шаг ${target?.id ?? found.step.id} → ${target?.status ?? status ?? 'ok'} (${progress.done}/${progress.total})`,
      output: formatPlanForPrompt(updated, policy),
    };
  }

  if (normalized === 'plan_add_comment') {
    if (!currentPlan) {
      return {
        nextPlan: null,
        status: 'error',
        summary: 'Нет активного плана для комментария',
        output: 'Сначала создайте план через plan_create.',
      };
    }
    const text = String(args.text ?? args.comment ?? args.note ?? '').trim();
    if (!text) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: 'Текст комментария пуст',
        output: 'Укажите непустой параметр text.',
      };
    }
    const stepId = args.step_id ? String(args.step_id) : args.stepId ? String(args.stepId) : undefined;
    const updated = addPlanComment(currentPlan, {
      author: 'ai',
      text,
      stepId,
    });
    return {
      nextPlan: updated,
      status: 'ok',
      summary: stepId ? `Добавлена заметка ИИ к шагу ${stepId}` : 'Добавлена заметка ИИ к плану',
      output: formatPlanForPrompt(updated, policy),
    };
  }

  return {
    nextPlan: currentPlan ?? null,
    status: 'error',
    summary: `Неизвестный инструмент плана: ${normalized}`,
    output:
      'Доступны: plan_create, plan_add_step, plan_update_step, plan_split_step, plan_remove_step, plan_add_comment, plan_ask_questions.',
  };
}

// ============================================================================
// Plan History, Persistence Serialization & Autonomous Execution Helpers (v0.8.3)
// ============================================================================

const MAX_PLAN_HISTORY_ITEMS = 40;

export function archivePlanIntoHistory(
  history: ProjectTaskPlan[] | undefined,
  plan: ProjectTaskPlan | null | undefined,
  reason: 'completed' | 'replaced' | 'manual' = 'replaced',
  nowIso = new Date().toISOString(),
): ProjectTaskPlan[] {
  const existing = Array.isArray(history) ? history : [];
  if (!plan || plan.steps.length === 0 || isQuestionnaireStubPlan(plan)) {
    return existing;
  }
  const finalized = maybeAttachCompletionReports(plan, nowIso);
  const archived: ProjectTaskPlan = {
    ...finalized,
    archivedAt: plan.archivedAt || nowIso,
    archiveReason: plan.archiveReason || reason,
  };
  const deduped = existing.filter((item) => item.id !== archived.id);
  return [archived, ...deduped].slice(0, MAX_PLAN_HISTORY_ITEMS);
}

export function removePlanFromHistory(
  history: ProjectTaskPlan[] | undefined,
  planId: string,
): ProjectTaskPlan[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  return history.filter((item) => item.id !== planId);
}

/**
 * Serializes active plan + planHistory into a single JSON-compatible object for
 * `project_plans.json` (which stores `HashMap<String, serde_json::Value>` per project)
 * without breaking existing Rust commands such as `append_plan_comment`.
 */
export function serializeProjectPlanStorage(
  plan: ProjectTaskPlan | null | undefined,
  planHistory: ProjectTaskPlan[] | undefined,
): Record<string, unknown> | null {
  const history = Array.isArray(planHistory) ? planHistory : [];
  if (plan) {
    return history.length > 0 ? { ...plan, __planHistory: history } : { ...plan };
  }
  if (history.length > 0) {
    return { __historyOnly: true, __planHistory: history };
  }
  return null;
}

export function deserializeProjectPlanStorage(raw: unknown): {
  plan?: ProjectTaskPlan;
  planHistory: ProjectTaskPlan[];
} {
  if (!raw || typeof raw !== 'object') {
    return { plan: undefined, planHistory: [] };
  }
  const record = raw as Record<string, unknown>;
  const planHistory = Array.isArray(record.__planHistory)
    ? (record.__planHistory as ProjectTaskPlan[]).filter(
        (item) => item && typeof item === 'object' && typeof item.id === 'string',
      )
    : [];
  if (record.__historyOnly === true || !Array.isArray(record.steps)) {
    return { plan: undefined, planHistory };
  }
  const cleaned: Record<string, unknown> = { ...record };
  delete cleaned.__planHistory;
  delete cleaned.__historyOnly;
  return {
    plan: cleaned as unknown as ProjectTaskPlan,
    planHistory,
  };
}

export const AUTONOMOUS_PLAN_DELAY_PRESETS: Array<{ label: string; seconds: number }> = [
  { label: 'Без отсрочки', seconds: 0 },
  { label: '15 с', seconds: 15 },
  { label: '30 с', seconds: 30 },
  { label: '1 мин', seconds: 60 },
  { label: '3 мин', seconds: 180 },
  { label: '5 мин', seconds: 300 },
  { label: '10 мин', seconds: 600 },
];

export function clampAutonomousPlanDelaySec(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(3600, Math.round(num));
}

export function formatCountdownDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe === 0) return '0 с';
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} с`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface NextAutonomousPlanStep {
  stepId: string;
  title: string;
  pathLabel: string;
  parentTitles: string[];
  depth: number;
}

/**
 * Finds the next actionable open step (depth-first) for autonomous continuation.
 * Returns `null` if the plan is completed, paused on a pending questionnaire, or
 * has a blocked top-level/nested node preventing autonomous progression.
 */
export function findNextAutonomousPlanStep(
  plan?: ProjectTaskPlan | null,
): NextAutonomousPlanStep | null {
  if (!plan || plan.steps.length === 0) return null;
  if (plan.questionnaire?.status === 'pending') return null;

  const search = (
    nodes: PlanStep[],
    ancestors: string[],
    pathParts: string[],
    depth: number,
  ): NextAutonomousPlanStep | null => {
    for (let idx = 0; idx < nodes.length; idx++) {
      const node = nodes[idx];
      if (node.status === 'done' || node.status === 'skipped') continue;
      if (node.status === 'blocked' || node.status === 'manual_review') return null;
      const nextPath = [...pathParts, String(idx + 1)];
      if (node.children && node.children.length > 0) {
        const nested = search(node.children, [...ancestors, node.title], nextPath, depth + 1);
        if (nested) return nested;
        // If a parent is still open despite all children closed, pick parent to finalize its report.
        return {
          stepId: node.id,
          title: node.title,
          pathLabel: nextPath.join('.'),
          parentTitles: ancestors,
          depth,
        };
      }
      return {
        stepId: node.id,
        title: node.title,
        pathLabel: nextPath.join('.'),
        parentTitles: ancestors,
        depth,
      };
    }
    return null;
  };

  return search(plan.steps, [], [], 0);
}

export function buildAutonomousPlanStepDirective(
  plan: ProjectTaskPlan,
  nextStep: NextAutonomousPlanStep,
): string {
  const trail =
    nextStep.parentTitles.length > 0
      ? ` (в рамках: ${nextStep.parentTitles.join(' → ')})`
      : '';
  return [
    `Автономное продолжение плана «${plan.title}».`,
    `Перейди к следующему этапу ${nextStep.pathLabel} (${nextStep.stepId}): «${nextStep.title}»${trail}.`,
    'Если этот этап крупный — при необходимости детализируй его через plan_split_step / plan_create(parent_step_id=...).',
    'По мере выполнения отмечай прогресс через plan_update_step (со статусом done, краткой заметкой note и, если закрыт подплан или весь план, полем report_summary и completed_items).',
  ].join('\n');
}

export function formatGlobalPlanReportMarkdown(plan: ProjectTaskPlan): string {
  const report = plan.report ?? buildPlanCompletionReport(plan);
  const lines = [
    `### Итоговый отчёт по плану «${plan.title}»`,
    '',
    `**Суть:** ${report.summary}`,
  ];
  if (report.completedItems.length > 0) {
    lines.push('', '**Что сделано:**');
    for (const item of report.completedItems) {
      lines.push(`- ${item}`);
    }
  }
  return lines.join('\n');
}

/**
 * Clears `blocked` statuses across the entire plan tree (steps, nested children, legacy substeps)
 * when transitioning out of read-only Plan mode into Build/Auto execution.
 * Optionally promotes the first open step/leaf to `in_progress` if nothing is currently in progress.
 */
export interface UnblockPlanResult {
  plan: ProjectTaskPlan;
  changed: boolean;
  unblockedCount: number;
  activatedStepId: string | null;
}

export function unblockPlanStepsForExecution(
  plan: ProjectTaskPlan,
  options?: { activateFirstPending?: boolean; nowIso?: string },
): UnblockPlanResult {
  const now = options?.nowIso ?? new Date().toISOString();
  let changed = false;
  let unblockedCount = 0;
  let activatedStepId: string | null = null;

  const clearBlockedNodes = (nodes: PlanStep[]): PlanStep[] =>
    nodes.map((node) => {
      let nextNode = node;
      let nodeChanged = false;

      if (node.children && node.children.length > 0) {
        const nextChildren = clearBlockedNodes(node.children);
        if (nextChildren !== node.children) {
          nextNode = { ...nextNode, children: nextChildren };
          nodeChanged = true;
        }
      }

      if (node.substeps && node.substeps.length > 0) {
        let subChanged = false;
        const nextSubsteps = node.substeps.map((sub) => {
          if (sub.status === 'blocked') {
            subChanged = true;
            unblockedCount += 1;
            return { ...sub, status: 'pending' as PlanStepStatus };
          }
          return sub;
        });
        if (subChanged) {
          nextNode = { ...nextNode, substeps: nextSubsteps };
          nodeChanged = true;
        }
      }

      if (nextNode.status === 'blocked') {
        nextNode = { ...nextNode, status: 'pending' };
        unblockedCount += 1;
        nodeChanged = true;
      }

      if (nextNode.children && nextNode.children.length > 0) {
        const derived = deriveParentStatusFromChildren(nextNode.status, nextNode.children);
        if (derived !== nextNode.status) {
          nextNode = { ...nextNode, status: derived };
          nodeChanged = true;
        }
      }

      if (nodeChanged) {
        changed = true;
        return nextNode;
      }
      return node;
    });

  let nextSteps = clearBlockedNodes(plan.steps);

  const hasAnyInProgress = (nodes: PlanStep[]): boolean =>
    nodes.some(
      (n) =>
        n.status === 'in_progress' ||
        Boolean(n.children && hasAnyInProgress(n.children)) ||
        Boolean(n.substeps?.some((s) => s.status === 'in_progress')),
    );

  if (options?.activateFirstPending && !hasAnyInProgress(nextSteps)) {
    let activated = false;
    const promoteFirstPending = (nodes: PlanStep[]): PlanStep[] =>
      nodes.map((node) => {
        if (activated) return node;
        if (node.status === 'done' || node.status === 'skipped') return node;
        if (node.children && node.children.length > 0) {
          const updatedChildren = promoteFirstPending(node.children);
          if (activated) {
            changed = true;
            return {
              ...node,
              children: updatedChildren,
              status: deriveParentStatusFromChildren('in_progress', updatedChildren),
            };
          }
          return node;
        }
        activated = true;
        activatedStepId = node.id;
        changed = true;
        let nextSubsteps = node.substeps;
        if (nextSubsteps && nextSubsteps.length > 0) {
          let subPromoted = false;
          nextSubsteps = nextSubsteps.map((sub) => {
            if (!subPromoted && sub.status === 'pending') {
              subPromoted = true;
              return { ...sub, status: 'in_progress' as PlanStepStatus };
            }
            return sub;
          });
        }
        return {
          ...node,
          status: 'in_progress',
          ...(nextSubsteps ? { substeps: nextSubsteps } : {}),
        };
      });
    nextSteps = promoteFirstPending(nextSteps);
  }

  if (!changed) {
    return {
      plan,
      changed: false,
      unblockedCount: 0,
      activatedStepId: null,
    };
  }
  return {
    plan: {
      ...plan,
      steps: nextSteps,
      updatedAt: now,
    },
    changed: true,
    unblockedCount,
    activatedStepId,
  };
}

/**
 * Called during active Build/Auto execution when the agent runs mutating tools
 * while the plan still shows stale `blocked` flags or has no step marked `in_progress`.
 */
export function autoAdvancePlanOnWorkActivity(
  plan: ProjectTaskPlan,
  nowIso?: string,
): UnblockPlanResult {
  return unblockPlanStepsForExecution(plan, { activateFirstPending: true, nowIso });
}

export const ROOT_LOCAL_PLAN_SCOPE_ID = '__root__';

export interface LocalPlanScopeProgress {
  scopeId: string;
  scopeTitle: string;
  scopePath: string;
  total: number;
  done: number;
  skipped: number;
  blocked: number;
  manualReview: number;
  inProgress: number;
  openCount: number;
  openSteps: PlanStep[];
  allOpenBlocked: boolean;
  allOpenManualReview: boolean;
  nextOpenIsManualReview: boolean;
}

function findStepNodeAndPath(
  nodes: PlanStep[],
  ref: string,
  pathParts: string[] = [],
): { node: PlanStep; pathLabel: string } | null {
  const needle = ref.trim();
  if (!needle) return null;
  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx];
    const nextPath = [...pathParts, String(idx + 1)];
    const pathLabel = nextPath.join('.');
    if (node.id === needle || pathLabel === needle) {
      return { node, pathLabel };
    }
    if (node.children && node.children.length > 0) {
      const found = findStepNodeAndPath(node.children, needle, nextPath);
      if (found) return found;
    }
  }
  return null;
}

function isOpenPlanStatus(status: PlanStepStatus): boolean {
  return (
    status === 'pending' ||
    status === 'in_progress' ||
    status === 'blocked' ||
    status === 'manual_review'
  );
}

function isNodeEffectivelyOpen(node: PlanStep): boolean {
  if (node.children && node.children.length > 0) {
    return node.children.some(isNodeEffectivelyOpen);
  }
  return isOpenPlanStatus(node.status);
}

/**
 * Resolves a raw step ID or dotted path (e.g. "step-2" or "1.1") to its canonical PlanStep.id
 * if that node exists in the plan and currently holds nested children (a local plan branch).
 */
export function resolvePlanBranchIdFromRef(
  plan: ProjectTaskPlan | null | undefined,
  rawRef: string | null | undefined,
): string | null {
  if (!plan || !rawRef) return null;
  const trimmed = rawRef.trim();
  if (!trimmed) return null;
  if (trimmed === ROOT_LOCAL_PLAN_SCOPE_ID) return ROOT_LOCAL_PLAN_SCOPE_ID;
  const found = findStepNodeAndPath(plan.steps, trimmed);
  if (found && found.node.children && found.node.children.length > 0) {
    return found.node.id;
  }
  return null;
}

/**
 * Finds the deepest enclosing local branch for the currently active (in_progress)
 * or next open (pending/blocked/manual_review) leaf step in the plan tree.
 * - For flat plans ([1, 2, 3]), returns ROOT_LOCAL_PLAN_SCOPE_ID.
 * - For nested plans (1 -> 1.1 -> [1.1.1, 1.1.2, 1.1.3]), returns 1.1's id.
 */
export function resolveLocalPlanScopeId(
  plan?: ProjectTaskPlan | null,
): string | null {
  if (!plan || plan.steps.length === 0) return null;

  const findLeafParent = (
    nodes: PlanStep[],
    parentScopeId: string,
    targetStatuses: PlanStepStatus[],
  ): string | null => {
    for (const node of nodes) {
      if (node.status === 'done' || node.status === 'skipped') continue;
      if (node.children && node.children.length > 0) {
        const nested = findLeafParent(node.children, node.id, targetStatuses);
        if (nested) return nested;
        if (targetStatuses.includes(node.status)) {
          return parentScopeId;
        }
        continue;
      }
      if (targetStatuses.includes(node.status)) {
        return parentScopeId;
      }
    }
    return null;
  };

  return (
    findLeafParent(plan.steps, ROOT_LOCAL_PLAN_SCOPE_ID, ['in_progress']) ??
    findLeafParent(plan.steps, ROOT_LOCAL_PLAN_SCOPE_ID, ['pending', 'blocked', 'manual_review'])
  );
}

/**
 * Summarizes progress strictly inside a single local plan branch (or root for flat plans).
 * Once all direct/nested children inside `scopeId` are done or skipped, `openCount` is 0
 * even if sibling branches elsewhere in the global plan remain open.
 * Also reports whether remaining work is gated on user `manual_review` so PlanGuard
 * pauses cleanly without nudging.
 */
export function getLocalPlanScopeProgress(
  plan: ProjectTaskPlan | null | undefined,
  scopeId?: string | null,
): LocalPlanScopeProgress | null {
  if (!plan || plan.steps.length === 0) return null;

  let resolvedScopeId = scopeId ?? null;
  let scopeTitle = plan.title;
  let scopePath = '';
  let items: PlanStep[] = plan.steps;

  if (resolvedScopeId && resolvedScopeId !== ROOT_LOCAL_PLAN_SCOPE_ID) {
    const found = findStepNodeAndPath(plan.steps, resolvedScopeId);
    if (found && found.node.children && found.node.children.length > 0) {
      resolvedScopeId = found.node.id;
      scopeTitle = found.node.title;
      scopePath = found.pathLabel;
      items = found.node.children;
    } else if (found) {
      resolvedScopeId = found.node.id;
      scopeTitle = found.node.title;
      scopePath = found.pathLabel;
      items = [found.node];
    } else {
      resolvedScopeId = resolveLocalPlanScopeId(plan);
      if (!resolvedScopeId) return null;
      if (resolvedScopeId !== ROOT_LOCAL_PLAN_SCOPE_ID) {
        const refound = findStepNodeAndPath(plan.steps, resolvedScopeId);
        if (refound && refound.node.children && refound.node.children.length > 0) {
          scopeTitle = refound.node.title;
          scopePath = refound.pathLabel;
          items = refound.node.children;
        }
      }
    }
  } else if (!resolvedScopeId) {
    resolvedScopeId = resolveLocalPlanScopeId(plan);
    if (!resolvedScopeId) return null;
    if (resolvedScopeId !== ROOT_LOCAL_PLAN_SCOPE_ID) {
      const refound = findStepNodeAndPath(plan.steps, resolvedScopeId);
      if (refound && refound.node.children && refound.node.children.length > 0) {
        scopeTitle = refound.node.title;
        scopePath = refound.pathLabel;
        items = refound.node.children;
      }
    }
  }

  let done = 0;
  let skipped = 0;
  let blocked = 0;
  let manualReview = 0;
  let inProgress = 0;
  const openSteps: PlanStep[] = [];

  for (const item of items) {
    if (item.children && item.children.length > 0) {
      if (isNodeEffectivelyOpen(item)) {
        openSteps.push(item);
        if (item.status === 'blocked') blocked += 1;
        else if (item.status === 'manual_review') manualReview += 1;
        else if (item.status === 'in_progress') inProgress += 1;
      } else if (item.children.every((c) => c.status === 'skipped')) {
        skipped += 1;
      } else {
        done += 1;
      }
    } else if (item.status === 'done') {
      done += 1;
    } else if (item.status === 'skipped') {
      skipped += 1;
    } else {
      openSteps.push(item);
      if (item.status === 'blocked') blocked += 1;
      else if (item.status === 'manual_review') manualReview += 1;
      else if (item.status === 'in_progress') inProgress += 1;
    }
  }

  const openCount = openSteps.length;
  const allOpenBlocked = openCount > 0 && openSteps.every((s) => s.status === 'blocked');
  const allOpenManualReview =
    openCount > 0 && openSteps.every((s) => s.status === 'manual_review');
  const nextOpenIsManualReview =
    openCount > 0 && inProgress === 0 && openSteps[0].status === 'manual_review';

  return {
    scopeId: resolvedScopeId ?? ROOT_LOCAL_PLAN_SCOPE_ID,
    scopeTitle,
    scopePath,
    total: items.length,
    done,
    skipped,
    blocked,
    manualReview,
    inProgress,
    openCount,
    openSteps,
    allOpenBlocked,
    allOpenManualReview,
    nextOpenIsManualReview,
  };
}
