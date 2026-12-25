import type { ProjectWatchConfig, ProjectWatchState } from '../types/mwai';
import type { TriggerEventPayload, TriggerReleaseAttachment } from './triggersTelegram';

export interface ProjectReleaseInfo {
  service?: string;
  repoSlug?: string;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
  targetCommitish?: string;
  publishedAt?: string;
  prerelease?: boolean;
  draft?: boolean;
  assetsCount?: number;
}

export interface CiReleaseCorrelationInput {
  runId?: number;
  branch?: string;
  workflowName?: string;
  runTitle?: string;
  summary?: string;
  output?: string;
  expectedHeadSha?: string;
  runHeadSha?: string;
  ciStartedAtMs?: number;
  ciCompletedAtMs?: number;
}

export interface CiReleaseCorrelationResult {
  correlates: boolean;
  reason?:
    | 'sha_match'
    | 'branch_tag_match'
    | 'title_mentions_release'
    | 'release_workflow_window'
    | 'published_during_ci_window';
}

function normalizeTag(raw?: string | null): string {
  return (raw ?? '').trim().replace(/^refs\/tags\//i, '');
}

function stripLeadingV(tag: string): string {
  return normalizeTag(tag).replace(/^v/i, '');
}

export function cleanReleaseNotesMarkdown(rawBody?: string | null, maxChars = 4000): string {
  const normalized = (rawBody ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  const head = normalized.slice(0, maxChars);
  const lastNewline = head.lastIndexOf('\n');
  const cut = lastNewline > maxChars * 0.55 ? head.slice(0, lastNewline).trimEnd() : head.trimEnd();
  return `${cut}\n…`;
}

export function buildReleaseFingerprint(release: Pick<ProjectReleaseInfo, 'tagName' | 'publishedAt'>): string {
  const tag = normalizeTag(release.tagName).toLowerCase();
  if (!tag) return '';
  const published = (release.publishedAt ?? '').trim();
  return `${tag}::${published}`;
}

export function isNewUnseenRelease(
  release: ProjectReleaseInfo | null | undefined,
  state?: Pick<ProjectWatchState, 'lastReleaseTag' | 'lastReleaseFingerprint'> | null,
): boolean {
  if (!release || release.draft) return false;
  const tag = normalizeTag(release.tagName);
  if (!tag) return false;
  const fp = buildReleaseFingerprint(release);
  const prevFp = (state?.lastReleaseFingerprint ?? '').trim();
  const prevTag = normalizeTag(state?.lastReleaseTag).toLowerCase();
  if (prevFp && fp === prevFp) return false;
  if (prevTag && tag.toLowerCase() === prevTag) return false;
  return true;
}

export function shouldShowReleaseNotesInFeed(params: {
  projectWatchConfig?: Partial<ProjectWatchConfig> | null;
  globalShowReleaseNotesInFeed?: boolean;
}): boolean {
  if (typeof params.projectWatchConfig?.showReleaseNotesInFeed === 'boolean') {
    return params.projectWatchConfig.showReleaseNotesInFeed;
  }
  return params.globalShowReleaseNotesInFeed ?? true;
}

export function shouldMergeReleaseWithCi(
  projectWatchConfig?: Partial<ProjectWatchConfig> | null,
): boolean {
  return projectWatchConfig?.mergeReleaseWithCi ?? true;
}

export function shouldWatchReleases(
  projectWatchConfig?: Partial<ProjectWatchConfig> | null,
): boolean {
  return projectWatchConfig?.watchReleases ?? true;
}

/**
 * Determines whether a completed CI run actually produced or corresponds to `release`,
 * so we only merge CI-success + Release notifications when that CI run is tied to the release.
 */
export function doesCiRunCorrelateWithRelease(
  ci: CiReleaseCorrelationInput,
  release: ProjectReleaseInfo | null | undefined,
  nowMs = Date.now(),
): CiReleaseCorrelationResult {
  if (!release || release.draft) return { correlates: false };
  const tag = normalizeTag(release.tagName);
  if (!tag) return { correlates: false };

  const cleanVersion = stripLeadingV(tag);
  const ciSha = (ci.runHeadSha || ci.expectedHeadSha || '').trim().toLowerCase();
  const relCommit = (release.targetCommitish ?? '').trim().toLowerCase();
  if (
    ciSha.length >= 7 &&
    /^[0-9a-f]{7,40}$/.test(relCommit) &&
    (ciSha.startsWith(relCommit) || relCommit.startsWith(ciSha))
  ) {
    return { correlates: true, reason: 'sha_match' };
  }

  const branch = normalizeTag(ci.branch).toLowerCase();
  const tagLower = tag.toLowerCase();
  if (branch && (branch === tagLower || (cleanVersion && branch === cleanVersion.toLowerCase()))) {
    return { correlates: true, reason: 'branch_tag_match' };
  }

  const publishedMs = release.publishedAt ? Date.parse(release.publishedAt) : Number.NaN;
  const completedMs =
    typeof ci.ciCompletedAtMs === 'number' && Number.isFinite(ci.ciCompletedAtMs)
      ? ci.ciCompletedAtMs
      : nowMs;
  const startedMs =
    typeof ci.ciStartedAtMs === 'number' && Number.isFinite(ci.ciStartedAtMs)
      ? ci.ciStartedAtMs
      : completedMs - 20 * 60_000;

  const isRecentAroundRun =
    Number.isFinite(publishedMs) &&
    publishedMs >= startedMs - 120_000 &&
    publishedMs <= completedMs + 240_000;

  const releaseTextHint = [ci.workflowName, ci.runTitle, ci.summary]
    .filter(Boolean)
    .join(' ');
  const looksLikeReleaseWorkflow =
    /\b(release|publish|deploy|dist|tag|package)\b|релиз|публикац/i.test(releaseTextHint);

  if (
    releaseTextHint &&
    (releaseTextHint.toLowerCase().includes(tagLower) ||
      (cleanVersion.length >= 3 && releaseTextHint.toLowerCase().includes(cleanVersion.toLowerCase()))) &&
    (!Number.isFinite(publishedMs) || Math.abs(completedMs - publishedMs) <= 45 * 60_000)
  ) {
    return { correlates: true, reason: 'title_mentions_release' };
  }

  if (looksLikeReleaseWorkflow && isRecentAroundRun) {
    return { correlates: true, reason: 'release_workflow_window' };
  }

  // Strictly published while this CI run was actively running (after run started - 15s, before now + 2m)
  if (
    Number.isFinite(publishedMs) &&
    typeof ci.ciStartedAtMs === 'number' &&
    Number.isFinite(ci.ciStartedAtMs) &&
    publishedMs >= ci.ciStartedAtMs - 15_000 &&
    publishedMs <= completedMs + 120_000
  ) {
    return { correlates: true, reason: 'published_during_ci_window' };
  }

  return { correlates: false };
}

export function toTriggerReleaseAttachment(
  release: ProjectReleaseInfo,
  options?: { mergedWithCi?: boolean },
): TriggerReleaseAttachment {
  const cleanNotes = cleanReleaseNotesMarkdown(release.body, 3200);
  return {
    tagName: normalizeTag(release.tagName),
    name: release.name?.trim() || undefined,
    url: release.htmlUrl?.trim() || undefined,
    publishedAt: release.publishedAt?.trim() || undefined,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    ...(typeof release.assetsCount === 'number' ? { assetsCount: release.assetsCount } : {}),
    ...(options?.mergedWithCi ? { mergedWithCi: true } : {}),
  };
}

export function buildReleaseDigestMarkdown(params: {
  projectName: string;
  release: ProjectReleaseInfo;
  repoUrl?: string | null;
  ciRunUrl?: string | null;
  ciRunId?: number | null;
  ciBranch?: string | null;
  ciSummary?: string | null;
  mergedWithCi?: boolean;
}): string {
  const { release } = params;
  const tag = normalizeTag(release.tagName);
  const titleText =
    release.name?.trim() && release.name.trim() !== tag
      ? `${tag} — ${release.name.trim()}`
      : tag;
  const cleanNotes = cleanReleaseNotesMarkdown(release.body, 14000);
  const lines: string[] = [
    params.mergedWithCi
      ? `# CI + Релиз ${tag} — ${params.projectName}`
      : `# Новый релиз ${titleText} — ${params.projectName}`,
    '',
    `- **Версия / тег:** \`${tag}\`${release.prerelease ? ' _(pre-release)_' : ''}`,
    ...(release.publishedAt ? [`- **Опубликован:** ${release.publishedAt}`] : []),
    ...(typeof release.assetsCount === 'number' && release.assetsCount > 0
      ? [`- **Файлов (assets):** ${release.assetsCount}`]
      : []),
    ...(params.mergedWithCi && params.ciSummary
      ? [`- **CI:** ${params.ciSummary}`]
      : []),
    ...(params.ciBranch ? [`- **Ветка:** \`${params.ciBranch}\``] : []),
    ...(params.ciRunId ? [`- **CI Run ID:** \`${params.ciRunId}\``] : []),
    ...(release.htmlUrl ? [`- **Страница релиза:** ${release.htmlUrl}`] : []),
    ...(params.ciRunUrl ? [`- **Запуск CI:** ${params.ciRunUrl}`] : []),
    ...(params.repoUrl ? [`- **Репозиторий:** ${params.repoUrl}`] : []),
    '',
    '## Описание обновления',
    '',
    cleanNotes || '_Автор релиза не приложил текстовое описание._',
    '',
  ];
  return lines.join('\n');
}

export function buildReleaseFeedMarkdown(params: {
  projectName: string;
  release: ProjectReleaseInfo;
  repoUrl?: string | null;
  showReleaseNotes: boolean;
  sourceModeLabel?: string;
}): string {
  const { release } = params;
  const tag = normalizeTag(release.tagName);
  const cleanProject = params.projectName.trim() || 'Проект';
  const repoUrl = (params.repoUrl ?? '').trim();
  const relUrl = (release.htmlUrl ?? '').trim();
  const projectHead = repoUrl ? `[${cleanProject}](${repoUrl})` : cleanProject;
  const relTitle =
    release.name?.trim() && release.name.trim() !== tag
      ? `${tag} — ${release.name.trim()}`
      : tag;
  const relHead = relUrl ? `[${relTitle}](${relUrl})` : relTitle;
  const modeNote = params.sourceModeLabel?.trim() ? `${params.sourceModeLabel.trim()} · ` : '';

  const links: string[] = [];
  if (relUrl) links.push(`[Открыть релиз](${relUrl})`);
  if (repoUrl && repoUrl !== relUrl) links.push(`[Открыть репозиторий](${repoUrl})`);
  const assetsHint =
    typeof release.assetsCount === 'number' && release.assetsCount > 0
      ? ` · файлов: ${release.assetsCount}`
      : '';

  const lines = [
    `**${modeNote}Новый релиз [${projectHead}]**: **${relHead}**${assetsHint}`,
  ];
  if (links.length > 0) {
    lines.push('', links.join(' · '));
  }
  if (params.showReleaseNotes) {
    const excerpt = cleanReleaseNotesMarkdown(release.body, 3200);
    if (excerpt) {
      lines.push('', '**Описание обновления:**', '', excerpt);
    }
  }
  return lines.join('\n');
}

export function buildMergedCiReleaseFeedMarkdown(params: {
  prefixLabel: string;
  projectName: string;
  ciSummary: string;
  release: ProjectReleaseInfo;
  runUrl?: string | null;
  repoUrl?: string | null;
  showReleaseNotes: boolean;
  aiChatBlock?: string | null;
}): string {
  const { release } = params;
  const tag = normalizeTag(release.tagName);
  const cleanProject = params.projectName.trim() || 'Проект';
  const runUrl = (params.runUrl ?? '').trim();
  const repoUrl = (params.repoUrl ?? '').trim();
  const relUrl = (release.htmlUrl ?? '').trim();
  const headerProject = repoUrl ? `[${cleanProject}](${repoUrl})` : cleanProject;
  const relLink = relUrl ? `[${tag}](${relUrl})` : tag;

  const links: string[] = [];
  if (runUrl) {
    const isGitLab = /gitlab/i.test(runUrl) || /\/-\/pipelines/i.test(runUrl);
    links.push(`[${isGitLab ? 'Открыть пайплайн' : 'Открыть запуск CI'}](${runUrl})`);
  }
  if (relUrl && relUrl !== runUrl) {
    links.push(`[Открыть релиз ${tag}](${relUrl})`);
  }
  if (repoUrl && repoUrl !== runUrl && repoUrl !== relUrl) {
    links.push(`[Открыть репозиторий](${repoUrl})`);
  }

  const parts: string[] = [
    `**${params.prefixLabel} [${headerProject}] · Релиз ${relLink}**: ${params.ciSummary}`,
  ];
  if (links.length > 0) {
    parts.push('', links.join(' · '));
  }
  if (params.showReleaseNotes) {
    const excerpt = cleanReleaseNotesMarkdown(release.body, 3200);
    if (excerpt) {
      parts.push('', `**Описание обновления (${tag}):**`, '', excerpt);
    }
  }
  if (params.aiChatBlock?.trim()) {
    parts.push(params.aiChatBlock.trimEnd());
  }
  return parts.join('\n');
}

export function buildMergedCiReleaseTriggerPayload(params: {
  projectId: string;
  projectName: string;
  ciTitle: string;
  ciSummary: string;
  ciRunId?: number;
  ciBranch?: string;
  ciWebUrl?: string;
  repoUrl?: string;
  release: ProjectReleaseInfo;
}): TriggerEventPayload {
  const tag = normalizeTag(params.release.tagName);
  const relTitle =
    params.release.name?.trim() && params.release.name.trim() !== tag
      ? `${tag} (${params.release.name.trim()})`
      : tag;
  return {
    kind: 'ci_passed',
    projectId: params.projectId,
    projectName: params.projectName,
    title: `${params.ciTitle} + Релиз ${relTitle}`,
    summary: params.ciSummary,
    url: params.release.htmlUrl || params.ciWebUrl,
    ...(params.repoUrl ? { repoUrl: params.repoUrl } : {}),
    detailsMarkdown: buildReleaseDigestMarkdown({
      projectName: params.projectName,
      release: params.release,
      repoUrl: params.repoUrl,
      ciRunUrl: params.ciWebUrl,
      ciRunId: params.ciRunId,
      ciBranch: params.ciBranch,
      ciSummary: params.ciSummary,
      mergedWithCi: true,
    }),
    release: toTriggerReleaseAttachment(params.release, { mergedWithCi: true }),
  };
}

export function buildReleasePublishedTriggerPayload(params: {
  projectId: string;
  projectName: string;
  release: ProjectReleaseInfo;
  repoUrl?: string;
  sourceLabel?: string;
}): TriggerEventPayload {
  const tag = normalizeTag(params.release.tagName);
  const relTitle =
    params.release.name?.trim() && params.release.name.trim() !== tag
      ? `${tag} — ${params.release.name.trim()}`
      : tag;
  const assetsHint =
    typeof params.release.assetsCount === 'number' && params.release.assetsCount > 0
      ? ` (файлов: ${params.release.assetsCount})`
      : '';
  const prefix = params.sourceLabel?.trim() ? `${params.sourceLabel.trim()}: ` : '';
  return {
    kind: 'release_published',
    projectId: params.projectId,
    projectName: params.projectName,
    title: `${prefix}Новый релиз ${relTitle}`,
    summary: `Опубликован релиз ${tag}${assetsHint}.`,
    url: params.release.htmlUrl || params.repoUrl,
    ...(params.repoUrl ? { repoUrl: params.repoUrl } : {}),
    detailsMarkdown: buildReleaseDigestMarkdown({
      projectName: params.projectName,
      release: params.release,
      repoUrl: params.repoUrl,
      mergedWithCi: false,
    }),
    release: toTriggerReleaseAttachment(params.release, { mergedWithCi: false }),
  };
}
