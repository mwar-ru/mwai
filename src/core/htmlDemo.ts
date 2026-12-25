import type { AgentPolicy, ProjectFileNode } from '../types/mwai';

export interface ExternalHtmlDemoFileTransfer {
  from: string;
  to: string;
  isBinary: boolean;
}

export interface ExternalHtmlDemoCandidate {
  entryPath: string;
  sourceDir: string | null;
  filesToTransfer: ExternalHtmlDemoFileTransfer[];
}

export type PreviewDemoActionMode = 'migrate' | 'update' | 'create';

const BINARY_ASSET_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'ico',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'wav',
  'mp3',
  'ogg',
  'm4a',
  'flac',
  'mp4',
  'webm',
  'zip',
  'wasm',
]);

const SKIPPED_SCAN_DIRS = new Set([
  '.git',
  '.mwai_preview',
  'node_modules',
  'dist',
  'build',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'out',
  'coverage',
  '.github',
]);

const DEMO_DIR_PRIORITY = [
  'demo',
  'html-demo',
  'html_demo',
  'live-preview',
  'docs/demo',
  'preview',
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isBinaryDemoAssetPath(path: string): boolean {
  const clean = path.trim().toLowerCase().split('?')[0];
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = clean.slice(dotIdx + 1);
  return BINARY_ASSET_EXTENSIONS.has(ext);
}

export function buildExternalDemoMigrationTargetPath(
  fromPath: string,
  sourceDir: string | null,
  entryPath: string,
): string {
  const normalizedFrom = fromPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const normalizedEntry = entryPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalizedFrom === normalizedEntry) {
    return '.mwai_preview/index.html';
  }
  if (sourceDir) {
    const cleanDir = sourceDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const prefix = `${cleanDir}/`;
    if (normalizedFrom.startsWith(prefix)) {
      const relInsideDir = normalizedFrom.slice(prefix.length).replace(/^\/+/, '');
      if (relInsideDir) {
        return `.mwai_preview/${relInsideDir}`;
      }
    }
  }
  const fileName = normalizedFrom.split('/').pop() || 'index.html';
  return `.mwai_preview/${fileName}`;
}

export function findExternalHtmlDemoCandidate(
  files: ProjectFileNode[],
): ExternalHtmlDemoCandidate | null {
  const allFilePaths: string[] = [];
  const visit = (nodes: ProjectFileNode[]) => {
    for (const node of nodes) {
      const normalizedPath = node.path.replace(/\\/g, '/').replace(/^\/+/, '');
      if (node.kind === 'dir') {
        const baseName = node.name.toLowerCase();
        if (
          SKIPPED_SCAN_DIRS.has(baseName) ||
          normalizedPath === '.mwai_preview' ||
          normalizedPath.startsWith('.mwai_preview/')
        ) {
          continue;
        }
        if (node.children?.length) {
          visit(node.children);
        }
      } else if (normalizedPath && !normalizedPath.startsWith('.mwai_preview/')) {
        allFilePaths.push(normalizedPath);
      }
    }
  };
  visit(files);

  if (allFilePaths.length === 0) return null;

  for (const dirName of DEMO_DIR_PRIORITY) {
    const prefix = `${dirName}/`;
    const inDir = allFilePaths.filter((p) => p.toLowerCase().startsWith(prefix));
    if (inDir.length === 0) continue;

    const indexMatch = inDir.find((p) => p.toLowerCase() === `${prefix}index.html`);
    const anyHtml = indexMatch || inDir.find((p) => /\.html?$/i.test(p));
    if (!anyHtml) continue;

    const actualDir = anyHtml.slice(0, dirName.length);
    const dirFiles = allFilePaths.filter((p) =>
      p.toLowerCase().startsWith(`${actualDir.toLowerCase()}/`),
    );
    const filesToTransfer: ExternalHtmlDemoFileTransfer[] = dirFiles
      .slice()
      .sort((a, b) => (a === anyHtml ? -1 : b === anyHtml ? 1 : a.localeCompare(b)))
      .map((from) => ({
        from,
        to: buildExternalDemoMigrationTargetPath(from, actualDir, anyHtml),
        isBinary: isBinaryDemoAssetPath(from),
      }));

    return {
      entryPath: anyHtml,
      sourceDir: actualDir,
      filesToTransfer,
    };
  }

  const rootDemoHtml = allFilePaths.find((p) => /^demo\.html?$/i.test(p));
  if (rootDemoHtml) {
    return {
      entryPath: rootDemoHtml,
      sourceDir: null,
      filesToTransfer: [
        {
          from: rootDemoHtml,
          to: '.mwai_preview/index.html',
          isBinary: false,
        },
      ],
    };
  }

  return null;
}

export function resolvePreviewDemoActionMode(params: {
  isDemoPlaceholder: boolean;
  externalDemo?: ExternalHtmlDemoCandidate | null;
}): PreviewDemoActionMode {
  if (!params.isDemoPlaceholder) return 'update';
  if (params.externalDemo) return 'migrate';
  return 'create';
}

export function isPlaceholderPreviewHtml(html?: string | null): boolean {
  const raw = (html ?? '').trim();
  if (!raw) return true;

  const lower = raw.toLowerCase();
  if (lower.includes('data-mwai-generated-demo="true"')) {
    return false;
  }

  // Known starter stubs created by mwai Rust backend, persistence, migration, or seed projects
  if (
    lower.includes('html-демо (.mwai_preview/) готово к запуску') ||
    lower.includes('локализация превью') ||
    (lower.includes('html-демо проекта') && lower.includes('для генерации превью в .mwai_preview/')) ||
    (lower.includes('локальный сервер раздаёт реальные файлы из папки') &&
      lower.includes('live html preview')) ||
    (lower.includes('проект создан на основе чата') && raw.length < 600) ||
    (lower.includes('.mwai_preview/ — live html demo') &&
      lower.includes('встроенный локальный http-сервер') &&
      raw.length < 1200)
  ) {
    return true;
  }

  // Tiny bare stub like "<h3>project preview</h3>" with no interactive elements
  if (
    raw.length < 320 &&
    /<h[1-6][^>]*>[^<]*preview[^<]*<\/h[1-6]>/i.test(raw) &&
    !lower.includes('<script') &&
    !lower.includes('<button') &&
    !lower.includes('<canvas') &&
    !lower.includes('<svg')
  ) {
    return true;
  }

  return false;
}

export function resolvePolicyForHtmlDemoGeneration(currentPolicy: AgentPolicy): {
  nextPolicy: AgentPolicy;
  switched: boolean;
} {
  if (currentPolicy === 'plan' || currentPolicy === 'watch') {
    return { nextPolicy: 'build', switched: true };
  }
  return { nextPolicy: currentPolicy, switched: false };
}

export function collectSampleProjectPaths(
  files: ProjectFileNode[],
  limit = 18,
): string[] {
  const out: string[] = [];
  const visit = (nodes: ProjectFileNode[]) => {
    for (const node of nodes) {
      if (out.length >= limit) return;
      if (node.kind === 'dir') {
        if (node.name === '.git' || node.name === 'node_modules' || node.name === '.mwai_preview') {
          continue;
        }
        if (node.children?.length) {
          visit(node.children);
        }
      } else {
        out.push(node.path);
      }
    }
  };
  visit(files);
  return out;
}

export function buildHtmlDemoGenerationPrompt(params: {
  projectName: string;
  rootPath?: string;
  hasExistingDemo: boolean;
  samplePaths?: string[];
  externalDemo?: ExternalHtmlDemoCandidate | null;
  forceFresh?: boolean;
}): string {
  const {
    projectName,
    rootPath,
    hasExistingDemo,
    samplePaths = [],
    externalDemo = null,
    forceFresh = false,
  } = params;

  if (externalDemo && !forceFresh && !hasExistingDemo) {
    const sourceLabel = externalDemo.sourceDir
      ? `папки \`${externalDemo.sourceDir}/\``
      : `файла \`${externalDemo.entryPath}\``;
    const siblingList = externalDemo.filesToTransfer
      .slice(0, 10)
      .map((f) => `\`${f.from}\` → \`${f.to}\``)
      .join(', ');
    return [
      `Перенеси уже готовое HTML-демо проекта «${projectName}» из ${sourceLabel} во встроенную папку превью mwai — \`.mwai_preview/index.html\`${rootPath ? ` (проект: \`${rootPath}\`)` : ''}, НЕ переписывая его с нуля.`,
      '',
      'Требования к переносу:',
      `1. Прочитай существующие файлы демо (${siblingList || `\`${externalDemo.entryPath}\``}) и перенеси их содержимое и локальные ассеты в \`.mwai_preview/\` (\`${externalDemo.entryPath}\` должен стать \`.mwai_preview/index.html\`).`,
      `2. Сохрани всю текущую логику, оформление и интерактивность без создания нового демо с нуля.`,
      `3. Удали ставшую лишней исходную папку/файл (${externalDemo.sourceDir ? `\`${externalDemo.sourceDir}/\`` : `\`${externalDemo.entryPath}\``}) и при необходимости аккуратно убери временную ссылку на неё из \`README.md\`, если она добавлялась только для этого демо.`,
      '4. Убедись, что `.mwai_preview/` остаётся в `.gitignore` (если нет — добавь одной строкой), и НЕ делай git commit или git push без отдельной просьбы.',
    ].join('\n');
  }

  const actionVerb = hasExistingDemo ? 'Обнови и улучши' : 'Создай';
  const filesHint =
    samplePaths.length > 0
      ? `Ключевые файлы в проекте: ${samplePaths.slice(0, 12).join(', ')}.`
      : 'Сначала просмотри структуру проекта через project_list_files / project_glob.';

  return [
    `${actionVerb} интерактивное HTML-демо проекта «${projectName}» строго во встроенной папке превью mwai — в файле \`.mwai_preview/index.html\`${rootPath ? ` (проект: \`${rootPath}\`)` : ''}.`,
    '',
    'Требования к задаче:',
    '1. Изучи реальные исходники, README/манифесты и текущие возможности проекта (и, если `.mwai_preview/index.html` уже существует, проверь его текущую версию).',
    `2. ${filesHint}`,
    '3. Создай/обнови самодостаточный `.mwai_preview/index.html` (HTML5 + CSS + Vanilla JS без внешних CDN и тяжёлой сборки): интерфейс, визуальный стиль, интерактивные элементы и данные демо должны достоверно отражать назначение и ключевые сценарии именно этого проекта.',
    '4. Пиши файлы ТОЛЬКО в `.mwai_preview/` (через `project_write_file` / `project_edit_file`). НЕ создавай отдельные папки вроде `demo/`, НЕ правь README/CHANGELOG и НЕ делай git commit или git push.',
    '5. Убедись, что `.mwai_preview/` остаётся в `.gitignore` (если нет — добавь одной строкой), после записи кратко отчитайся что добавлено в `.mwai_preview/index.html`.',
  ].join('\n');
}

export function buildSimulatedProjectPreviewHtml(params: {
  projectName: string;
  branch?: string;
  rootPath?: string;
  policy?: AgentPolicy;
  filePaths: string[];
  updatedAtLabel?: string;
  migratedFrom?: string;
}): string {
  const {
    projectName,
    branch = 'main',
    rootPath = '',
    policy = 'build',
    filePaths,
    updatedAtLabel = 'только что',
    migratedFrom,
  } = params;
  const safeName = escapeHtml(projectName || 'Project');
  const safeBranch = escapeHtml(branch);
  const safeRoot = escapeHtml(rootPath || 'workspace');
  const safePolicy = escapeHtml(policy);
  const safeUpdated = escapeHtml(updatedAtLabel);
  const safeMigrated = migratedFrom ? escapeHtml(migratedFrom) : '';
  const visiblePaths = filePaths.filter((p) => !p.startsWith('.mwai_preview/')).slice(0, 14);
  const fileItemsHtml =
    visiblePaths.length > 0
      ? visiblePaths
          .map(
            (p) =>
              `<li class="file-row" data-path="${escapeHtml(p.toLowerCase())}"><span>${escapeHtml(p)}</span><span class="tag">${escapeHtml(p.split('.').pop() || 'file')}</span></li>`,
          )
          .join('')
      : '<li class="file-row" data-path="readme.md"><span>README.md</span><span class="tag">md</span></li>';

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeName} · HTML-демо (.mwai_preview)</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; padding: 20px; }
  .shell { max-width: 720px; margin: 0 auto; border: 1px solid #1e293b; background: #0f172a; border-radius: 12px; overflow: hidden; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #1e293b; background: #111c34; }
  .title { font-size: 15px; font-weight: 600; color: #f8fafc; margin: 0; }
  .meta { font-size: 12px; color: #94a3b8; font-family: ui-monospace, monospace; }
  .tabs { display: flex; gap: 6px; padding: 10px 18px; border-bottom: 1px solid #1e293b; }
  .tab { border: 1px solid #334155; background: transparent; color: #cbd5e1; border-radius: 6px; padding: 5px 10px; font-size: 12px; cursor: pointer; }
  .tab.active { border-color: #38bdf8; background: rgba(56, 189, 248, 0.14); color: #7dd3fc; font-weight: 600; }
  .body { padding: 16px 18px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .stat { border: 1px solid #1e293b; background: #111827; border-radius: 8px; padding: 8px 10px; min-width: 0; }
  .stat-k { font-size: 11px; color: #94a3b8; margin-bottom: 4px; }
  .stat-v { font-size: clamp(11.5px, 2vw, 13px); font-weight: 600; color: #f8fafc; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .filter { width: 100%; border: 1px solid #334155; background: #0b1120; color: #e2e8f0; border-radius: 7px; padding: 7px 10px; font-size: 12px; margin-bottom: 10px; }
  .files { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .file-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid #1e293b; background: #111827; border-radius: 7px; padding: 7px 10px; font-size: 12px; font-family: ui-monospace, monospace; }
  .tag { font-size: 10px; text-transform: uppercase; color: #38bdf8; background: rgba(56, 189, 248, 0.12); border-radius: 4px; padding: 2px 6px; }
  .hidden { display: none; }
</style>
</head>
<body data-mwai-generated-demo="true">
  <div class="shell">
    <div class="top">
      <div>
        <h1 class="title">${safeName} — Интерактивное HTML-демо</h1>
        <div class="meta">${safeRoot} · git:${safeBranch}</div>
      </div>
      <div class="meta">Обновлено: ${safeUpdated}</div>
    </div>
    <div class="tabs">
      <button type="button" class="tab active" data-pane="overview">Обзор проекта</button>
      <button type="button" class="tab" data-pane="files">Структура (${visiblePaths.length})</button>
    </div>
    <div class="body">
      <div id="pane-overview">
        <div class="stats">
          <div class="stat"><div class="stat-k">Режим агента</div><div class="stat-v">${safePolicy}</div></div>
          <div class="stat"><div class="stat-k">Модулей в индексе</div><div class="stat-v">${visiblePaths.length}</div></div>
          <div class="stat"><div class="stat-k">Точка входа</div><div class="stat-v">.mwai_preview</div></div>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#cbd5e1;">${
          safeMigrated
            ? `Готовое демо перенесено из <code>${safeMigrated}</code> в <code>.mwai_preview/index.html</code>.`
            : `Интерактивный стенд проекта <strong>${safeName}</strong> сгенерирован в <code>.mwai_preview/index.html</code>.`
        }</p>
      </div>
      <div id="pane-files" class="hidden">
        <input id="file-filter" class="filter" type="search" placeholder="Фильтр файлов проекта…" />
        <ul id="file-list" class="files">${fileItemsHtml}</ul>
      </div>
    </div>
  </div>
  <script>
    (function(){
      var tabs = document.querySelectorAll('.tab');
      var overview = document.getElementById('pane-overview');
      var files = document.getElementById('pane-files');
      tabs.forEach(function(btn){
        btn.addEventListener('click', function(){
          tabs.forEach(function(b){ b.classList.remove('active'); });
          btn.classList.add('active');
          var pane = btn.getAttribute('data-pane');
          overview.classList.toggle('hidden', pane !== 'overview');
          files.classList.toggle('hidden', pane !== 'files');
        });
      });
      var input = document.getElementById('file-filter');
      if (input) {
        input.addEventListener('input', function(){
          var q = (input.value || '').trim().toLowerCase();
          document.querySelectorAll('#file-list .file-row').forEach(function(row){
            var path = row.getAttribute('data-path') || '';
            row.classList.toggle('hidden', Boolean(q) && path.indexOf(q) === -1);
          });
        });
      }
    })();
  </script>
</body>
</html>`;
}
