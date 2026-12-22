import type { ProjectFileNode } from '../types/mwai';

export interface GitignoreRule {
  pattern: string;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  regex: RegExp;
}

const DEFAULT_BUILTIN_IGNORED_SEGMENTS = new Set([
  '.git',
  'node_modules',
  'target',
  'dist',
  'dist-ssr',
  '.playwright-cli',
]);

function globSegmentToRegex(glob: string): string {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    const next = glob[i + 1];
    if (ch === '*' && next === '*') {
      const after = glob[i + 2];
      if (after === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
      continue;
    }
    if (ch === '*') {
      out += '[^/]*';
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      continue;
    }
    if (ch === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close > i + 1) {
        let content = glob.slice(i + 1, close);
        if (content.startsWith('!')) {
          content = `^${content.slice(1)}`;
        }
        out += `[${content}]`;
        i = close;
        continue;
      }
    }
    out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return out;
}

export function parseGitignoreRules(content: string): GitignoreRule[] {
  const rules: GitignoreRule[] = [];
  if (!content) return rules;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    if (line.startsWith('#')) continue;

    let pattern = line;
    let negated = false;
    if (pattern.startsWith('\\#') || pattern.startsWith('\\!')) {
      pattern = pattern.slice(1);
    } else if (pattern.startsWith('!')) {
      negated = true;
      pattern = pattern.slice(1);
    }

    pattern = pattern.replace(/\\/g, '/').trim();
    if (!pattern) continue;

    let dirOnly = false;
    if (pattern.endsWith('/')) {
      dirOnly = true;
      pattern = pattern.replace(/\/+$/, '');
    }
    if (!pattern) continue;

    let anchored = false;
    if (pattern.startsWith('/')) {
      anchored = true;
      pattern = pattern.slice(1);
    } else if (pattern.includes('/')) {
      anchored = true;
    }

    const body = globSegmentToRegex(pattern);
    const regexStr = anchored
      ? `^${body}(?:/.*)?$`
      : `(?:^|/)${body}(?:/.*)?$`;

    try {
      rules.push({
        pattern,
        negated,
        dirOnly,
        anchored,
        regex: new RegExp(regexStr),
      });
    } catch {
      // Skip malformed rule
    }
  }
  return rules;
}

export function normalizeRelativeProjectPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

export function isPathGitignored(
  relativePath: string,
  rules: GitignoreRule[],
  isDir = false,
): boolean {
  const clean = normalizeRelativeProjectPath(relativePath);
  if (!clean) return false;

  const segments = clean.split('/');
  if (segments.some((s) => DEFAULT_BUILTIN_IGNORED_SEGMENTS.has(s))) {
    return true;
  }

  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly) {
      if (isDir) {
        if (rule.regex.test(clean)) ignored = !rule.negated;
      } else {
        // A file inside an ignored directory is also ignored.
        const slashIdx = clean.lastIndexOf('/');
        if (slashIdx > 0) {
          const parent = clean.slice(0, slashIdx);
          if (rule.regex.test(parent)) ignored = !rule.negated;
        }
      }
    } else if (rule.regex.test(clean)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

export function extractGitignoreContentFromNodes(nodes: ProjectFileNode[]): string {
  for (const node of nodes) {
    const cleanPath = normalizeRelativeProjectPath(node.path || node.name);
    if (cleanPath === '.gitignore' && node.kind === 'file' && typeof node.content === 'string') {
      return node.content;
    }
    if (node.children?.length) {
      const nested = extractGitignoreContentFromNodes(node.children);
      if (nested) return nested;
    }
  }
  return '';
}

export function filterProjectTreeByGitignore(
  nodes: ProjectFileNode[],
  rules: GitignoreRule[],
  includeGitignored = false,
): ProjectFileNode[] {
  if (includeGitignored) return nodes;
  const out: ProjectFileNode[] = [];
  for (const node of nodes) {
    const rel = normalizeRelativeProjectPath(node.path || node.name);
    if (rel !== '.gitignore' && isPathGitignored(rel, rules, node.kind === 'dir')) {
      continue;
    }
    if (node.kind === 'dir' && node.children) {
      const filteredChildren = filterProjectTreeByGitignore(
        node.children,
        rules,
        includeGitignored,
      );
      out.push({ ...node, children: filteredChildren });
    } else {
      out.push(node);
    }
  }
  return out;
}

export function flattenProjectFilePaths(nodes: ProjectFileNode[]): string[] {
  const out: string[] = [];
  const walk = (list: ProjectFileNode[]) => {
    for (const node of list) {
      if (node.kind === 'file') {
        out.push(node.path);
      } else if (node.children?.length) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}

function fileImportanceScore(relPath: string): number {
  const lower = relPath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  const depth = relPath.split('/').length - 1;

  let score = depth * 10;
  if (
    base === 'agents.md' ||
    base === 'readme.md' ||
    base === 'package.json' ||
    base === 'cargo.toml' ||
    base === 'tauri.conf.json' ||
    base === 'tsconfig.json' ||
    base === 'pyproject.toml' ||
    base === 'go.mod'
  ) {
    score -= 25;
  }
  if (lower.startsWith('src/') || lower.startsWith('src-tauri/src/')) {
    score -= 12;
  }
  if (
    lower.endsWith('.log') ||
    lower.endsWith('.lock') ||
    lower.endsWith('.map') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.ico') ||
    lower.endsWith('.wav') ||
    lower.endsWith('.mp3')
  ) {
    score += 20;
  }
  return score;
}

export function prioritizeProjectFilesSummary(
  paths: string[],
  rules: GitignoreRule[] = [],
  maxItems = 60,
): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    const clean = normalizeRelativeProjectPath(raw);
    if (!clean || seen.has(clean)) continue;
    if (rules.length > 0 && clean !== '.gitignore' && isPathGitignored(clean, rules, false)) {
      continue;
    }
    seen.add(clean);
    unique.push(clean);
  }
  unique.sort((a, b) => {
    const diff = fileImportanceScore(a) - fileImportanceScore(b);
    if (diff !== 0) return diff;
    return a.localeCompare(b);
  });
  return unique.slice(0, Math.max(1, maxItems));
}
