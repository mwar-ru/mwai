import type {
  ProjectSandboxConfig,
  SandboxMountMode,
  SandboxRuntimeKind,
} from '../types/mwai';

export interface SandboxImagePreset {
  id: string;
  label: string;
  image: string;
  defaultSetupCommand: string;
  hint: string;
}

export const DEFAULT_SANDBOX_EPHEMERAL_DIRS: readonly string[] = [
  'node_modules',
  '.venv',
  'target',
  '__pycache__',
  '.pytest_cache',
  'dist',
  'build',
];

export const SANDBOX_IMAGE_PRESETS: readonly SandboxImagePreset[] = [
  {
    id: 'node',
    label: 'Node.js 22 (JS/TS/Vite)',
    image: 'node:22-bookworm-slim',
    defaultSetupCommand: 'npm ci || npm install',
    hint: 'Подходит для React, Vite, Node, TypeScript; node_modules изолируются во временном томе.',
  },
  {
    id: 'python',
    label: 'Python 3.12 (pip / pytest)',
    image: 'python:3.12-slim',
    defaultSetupCommand: 'test -f requirements.txt && pip install -r requirements.txt || true',
    hint: 'Подходит для Python-скриптов, FastAPI, pytest; .venv и кэш не засоряют хост.',
  },
  {
    id: 'rust',
    label: 'Rust 1.85 (Cargo)',
    image: 'rust:1.85-slim',
    defaultSetupCommand: 'cargo fetch',
    hint: 'Для сборки и тестов Rust-проектов; каталог target остаётся только внутри контейнера.',
  },
  {
    id: 'universal',
    label: 'Универсальный Linux (Debian)',
    image: 'debian:bookworm-slim',
    defaultSetupCommand: '',
    hint: 'Минимальный контейнер Linux с sh/bash для любых скриптов и инструментов.',
  },
];

export const DEFAULT_PROJECT_SANDBOX_CONFIG: ProjectSandboxConfig = {
  runtime: 'auto',
  image: 'node:22-bookworm-slim',
  mountMode: 'overlay_ephemeral',
  ephemeralDirs: [...DEFAULT_SANDBOX_EPHEMERAL_DIRS],
  setupCommand: '',
  networkDisabled: false,
};

const IMAGE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,127}$/;
const EPHEMERAL_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

export function validateSandboxImageName(raw: string): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const value = (raw ?? '').trim();
  if (!value) {
    return { valid: false, value: '', error: 'Укажите образ контейнера (например node:22-bookworm-slim).' };
  }
  if (value.startsWith('-') || value.includes('..') || !IMAGE_RE.test(value)) {
    return {
      valid: false,
      value,
      error: 'Недопустимое имя образа: разрешены только буквы, цифры и символы . _ / : @ - без пробелов.',
    };
  }
  return { valid: true, value };
}

export function validateEphemeralVolumeDir(raw: string): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const value = (raw ?? '').trim().replace(/^[/\\]+|[/\\]+$/g, '');
  if (!value || value.length > 64 || value.includes('..') || value.includes('\\') || value.includes(':')) {
    return { valid: false, value, error: `Недопустимая кэш-папка: ${raw}` };
  }
  const segments = value.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..' || !EPHEMERAL_SEGMENT_RE.test(seg))) {
    return { valid: false, value, error: `Недопустимая кэш-папка: ${raw}` };
  }
  return { valid: true, value };
}

export function detectSandboxPresetFromFiles(filePaths: readonly string[]): SandboxImagePreset {
  const normalized = filePaths.map((p) => p.replace(/\\/g, '/').toLowerCase());
  const hasFile = (name: string) =>
    normalized.some((p) => p === name || p.endsWith(`/${name}`));
  const hasExt = (ext: string) => normalized.some((p) => p.endsWith(ext));

  if (hasFile('package.json')) {
    return SANDBOX_IMAGE_PRESETS[0];
  }
  if (hasFile('pyproject.toml') || hasFile('requirements.txt') || hasExt('.py')) {
    return SANDBOX_IMAGE_PRESETS[1];
  }
  if (hasFile('cargo.toml')) {
    return SANDBOX_IMAGE_PRESETS[2];
  }
  return SANDBOX_IMAGE_PRESETS[3];
}

export function normalizeProjectSandboxConfig(
  raw?: Partial<ProjectSandboxConfig> | null,
  fallbackFiles?: readonly string[],
): ProjectSandboxConfig {
  const detected =
    fallbackFiles && fallbackFiles.length > 0
      ? detectSandboxPresetFromFiles(fallbackFiles)
      : SANDBOX_IMAGE_PRESETS[0];

  const runtime: SandboxRuntimeKind =
    raw?.runtime === 'docker' || raw?.runtime === 'podman' ? raw.runtime : 'auto';
  const mountMode: SandboxMountMode =
    raw?.mountMode === 'isolated_copy' ? 'isolated_copy' : 'overlay_ephemeral';

  const imgCheck = validateSandboxImageName(raw?.image ?? '');
  const image = imgCheck.valid ? imgCheck.value : detected.image;

  const dirsSource =
    Array.isArray(raw?.ephemeralDirs) && raw.ephemeralDirs.length > 0
      ? raw.ephemeralDirs
      : [...DEFAULT_SANDBOX_EPHEMERAL_DIRS];
  const ephemeralDirs: string[] = [];
  for (const dir of dirsSource) {
    const check = validateEphemeralVolumeDir(String(dir));
    if (check.valid && !ephemeralDirs.includes(check.value)) {
      ephemeralDirs.push(check.value);
    }
  }

  return {
    runtime,
    image,
    mountMode,
    ephemeralDirs: ephemeralDirs.length > 0 ? ephemeralDirs : [...DEFAULT_SANDBOX_EPHEMERAL_DIRS],
    setupCommand: typeof raw?.setupCommand === 'string' ? raw.setupCommand.trim() : '',
    networkDisabled: Boolean(raw?.networkDisabled),
  };
}

export function buildSandboxContainerName(projectId: string, suffix = 'preview'): string {
  const slug = projectId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || 'proj';
  const safeSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'sbx';
  return `mwai-sbx-${slug}-${safeSuffix}`;
}
