import type {
  AgentPolicy,
  PlanComment,
  PlanStep,
  PlanStepStatus,
  ProjectTaskPlan,
} from '../types/mwai';

export interface PlanProgressSummary {
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  pending: number;
  skipped: number;
  openCount: number;
  percent: number;
}

const VALID_STATUSES = new Set<PlanStepStatus>([
  'pending',
  'in_progress',
  'done',
  'blocked',
  'skipped',
]);

export function normalizePlanStatus(raw: unknown): PlanStepStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'completed' || s === 'complete' || s === 'ok') return 'done';
  if (s === 'active' || s === 'working' || s === 'running') return 'in_progress';
  if (s === 'error' || s === 'failed' || s === 'retry') return 'blocked';
  if (s === 'cancelled' || s === 'canceled') return 'skipped';
  if (VALID_STATUSES.has(s as PlanStepStatus)) return s as PlanStepStatus;
  return 'pending';
}

export function createProjectPlan(input: {
  title: string;
  goal?: string;
  steps: Array<string | { id?: string; title: string; status?: PlanStepStatus; aiNote?: string; verificationHint?: string }>;
  initialFirstStepStatus?: PlanStepStatus;
  nowIso?: string;
}): ProjectTaskPlan {
  const now = input.nowIso ?? new Date().toISOString();
  const title = input.title.trim() || 'План задачи';
  const goal = (input.goal ?? input.title).trim() || title;
  const firstStepStatus: PlanStepStatus = input.initialFirstStepStatus ?? 'in_progress';

  const steps: PlanStep[] = input.steps
    .map((item, idx) => {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (!clean) return null;
        return {
          id: `step-${idx + 1}`,
          title: clean,
          status: idx === 0 ? firstStepStatus : ('pending' as const),
        };
      }
      const clean = String(item.title ?? '').trim();
      if (!clean) return null;
      return {
        id: (item.id && String(item.id).trim()) || `step-${idx + 1}`,
        title: clean,
        status: item.status ? normalizePlanStatus(item.status) : idx === 0 ? firstStepStatus : 'pending',
        aiNote: item.aiNote ? String(item.aiNote).trim() : undefined,
        verificationHint: item.verificationHint ? String(item.verificationHint).trim() : undefined,
      };
    })
    .filter((s): s is PlanStep => Boolean(s));

  return {
    id: `plan-${Date.now()}`,
    title,
    goal,
    createdAt: now,
    updatedAt: now,
    steps,
    comments: [],
  };
}

export function updatePlanStep(
  plan: ProjectTaskPlan,
  stepIdOrIndex: string | number,
  patch: {
    status?: PlanStepStatus;
    title?: string;
    aiNote?: string;
    linkedStepNumber?: number;
  },
  nowIso = new Date().toISOString(),
): ProjectTaskPlan {
  const targetIdx = resolveStepIndex(plan.steps, stepIdOrIndex);
  if (targetIdx === -1) return plan;

  const nextSteps = plan.steps.map((step, idx) => {
    if (idx !== targetIdx) return step;
    const linked = new Set(step.linkedStepNumbers ?? []);
    if (typeof patch.linkedStepNumber === 'number' && Number.isFinite(patch.linkedStepNumber)) {
      linked.add(patch.linkedStepNumber);
    }
    return {
      ...step,
      ...(patch.title !== undefined && patch.title.trim() ? { title: patch.title.trim() } : {}),
      ...(patch.status !== undefined ? { status: normalizePlanStatus(patch.status) } : {}),
      ...(patch.aiNote !== undefined ? { aiNote: patch.aiNote.trim() || undefined } : {}),
      ...(linked.size > 0 ? { linkedStepNumbers: Array.from(linked).sort((a, b) => a - b) } : {}),
    };
  });

  return {
    ...plan,
    updatedAt: nowIso,
    steps: nextSteps,
  };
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
  const resolvedStepId =
    comment.stepId && resolveStepIndex(plan.steps, comment.stepId) !== -1
      ? plan.steps[resolveStepIndex(plan.steps, comment.stepId)].id
      : undefined;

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
      pending: 0,
      skipped: 0,
      openCount: 0,
      percent: 0,
    };
  }
  let done = 0;
  let inProgress = 0;
  let blocked = 0;
  let pending = 0;
  let skipped = 0;
  for (const s of plan.steps) {
    if (s.status === 'done') done += 1;
    else if (s.status === 'in_progress') inProgress += 1;
    else if (s.status === 'blocked') blocked += 1;
    else if (s.status === 'skipped') skipped += 1;
    else pending += 1;
  }
  const total = plan.steps.length;
  const openCount = pending + inProgress + blocked;
  const closed = done + skipped;
  const percent = total > 0 ? Math.round((closed / total) * 100) : 0;
  return { total, done, inProgress, blocked, pending, skipped, openCount, percent };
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
    skipped: '[-]',
  };
  const lines = [
    `Активный план: «${plan.title}» (${summary.done}/${summary.total} готово, открыто: ${summary.openCount})`,
    `Цель: ${plan.goal}`,
  ];
  for (const step of plan.steps) {
    const notePart = step.aiNote ? ` — заметка ИИ: ${step.aiNote}` : '';
    lines.push(`- ${statusIcon[step.status]} (${step.id}) ${step.title}${notePart}`);
    const stepComments = plan.comments.filter((c) => c.stepId === step.id).slice(-3);
    for (const c of stepComments) {
      const who = c.author === 'user' ? 'ПОЛЬЗОВАТЕЛЬ' : 'ИИ';
      const fresh = c.author === 'user' && !c.acknowledged ? ' [НОВОЕ УКАЗАНИЕ]' : '';
      lines.push(`    ↳ ${who}${fresh}: ${c.text}`);
    }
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
    return { plan, reconciledIds: [] };
  }
  const hasDoneLaterStep = plan.steps.slice(1).some((s) => s.status === 'done');
  if (!hasDoneLaterStep) {
    return { plan, reconciledIds: [] };
  }
  const openSteps = plan.steps.filter(
    (s) => s.status === 'pending' || s.status === 'in_progress' || s.status === 'blocked',
  );
  if (openSteps.length === 0) {
    return { plan, reconciledIds: [] };
  }
  // Only auto-reconcile when EVERY remaining open step is an untouched leading `in_progress`
  // step positioned before the last completed step (no pending/blocked steps left).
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
    return { plan, reconciledIds: [] };
  }

  const staleIdSet = new Set(openSteps.map((s) => s.id));
  const nextSteps = plan.steps.map((step) =>
    staleIdSet.has(step.id)
      ? {
          ...step,
          status: 'done' as const,
          aiNote: 'Завершено в рамках выполненного плана',
        }
      : step,
  );
  return {
    plan: {
      ...plan,
      updatedAt: nowIso,
      steps: nextSteps,
    },
    reconciledIds: openSteps.map((s) => s.id),
  };
}

export function formatUserCommentDirective(
  plan: ProjectTaskPlan,
  comments: PlanComment[],
): string {
  if (comments.length === 0) return '';
  const items = comments.map((c) => {
    const step = c.stepId ? plan.steps.find((s) => s.id === c.stepId) : undefined;
    const prefix = step ? `[К шагу ${step.id}: «${step.title}»] ` : '[К общему плану] ';
    return `- ${prefix}${c.text}`;
  });
  return [
    'ПРИОРИТЕТНОЕ УКАЗАНИЕ ПОЛЬЗОВАТЕЛЯ ИЗ ПАНЕЛИ «ПЛАН»:',
    ...items,
    'Учти эти замечания немедленно: при необходимости скорректируй план через plan_update_step / plan_create и продолжай выполнение задачи.',
  ].join('\n');
}

export function applyPlanAgentToolCall(
  currentPlan: ProjectTaskPlan | null | undefined,
  toolName: string,
  args: Record<string, unknown>,
  stepNumber?: number,
  policy?: AgentPolicy,
): { nextPlan: ProjectTaskPlan | null; status: 'ok' | 'error'; summary: string; output: string } {
  const normalized = toolName.trim();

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
    const created = createProjectPlan({
      title,
      goal,
      steps: rawSteps as Array<string | { id?: string; title: string; status?: PlanStepStatus; aiNote?: string }>,
      initialFirstStepStatus: policy === 'plan' ? 'pending' : 'in_progress',
    });
    return {
      nextPlan: created,
      status: 'ok',
      summary: `Создан план «${created.title}» (${created.steps.length} шагов)`,
      output: formatPlanForPrompt(created, policy),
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
    const idx = resolveStepIndex(currentPlan.steps, stepKey);
    if (idx === -1) {
      return {
        nextPlan: currentPlan,
        status: 'error',
        summary: `Шаг «${String(stepKey)}» не найден в плане`,
        output: `Доступные шаги: ${currentPlan.steps.map((s) => s.id).join(', ')}`,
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
    const updated = updatePlanStep(currentPlan, stepKey, {
      status,
      aiNote,
      title,
      linkedStepNumber: stepNumber,
    });
    const target = updated.steps[idx];
    const progress = summarizePlanProgress(updated);
    return {
      nextPlan: updated,
      status: 'ok',
      summary: `Шаг ${target.id} → ${target.status} (${progress.done}/${progress.total})`,
      output: formatPlanForPrompt(updated),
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
      output: formatPlanForPrompt(updated),
    };
  }

  return {
    nextPlan: currentPlan ?? null,
    status: 'error',
    summary: `Неизвестный инструмент плана: ${normalized}`,
    output: 'Доступны: plan_create, plan_update_step, plan_add_comment.',
  };
}
