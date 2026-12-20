import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname);

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  'target',
  '.git',
  '.mwai_preview',
  '.playwright-cli',
  '.aistudio',
  'drop_in',
]);

const EXCLUDED_FILES = new Set([
  'AGENTS.md',
  '.env',
  '.env.local',
  'mwai_last_run.log',
  'system_events.json',
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
]);

const EXCLUDED_EXTENSIONS = new Set([
  '.keystore',
  '.jks',
  '.p12',
  '.pem',
  '.zip',
  '.ps1',
  '.log',
]);

export interface ReleaseFileEntry {
  relativePath: string;
  size: number;
  category: 'frontend' | 'rust' | 'ci' | 'docs' | 'config';
}

function classifyPath(relPath: string): ReleaseFileEntry['category'] {
  if (relPath.startsWith('src-tauri/')) return 'rust';
  if (relPath.startsWith('.github/')) return 'ci';
  if (relPath.endsWith('.md')) return 'docs';
  if (relPath.startsWith('src/')) return 'frontend';
  return 'config';
}

function isExcludedPath(relPath: string, name: string): boolean {
  if (EXCLUDED_FILES.has(name)) return true;
  if (name.startsWith('.env.') && name !== '.env.example') return true;
  const ext = path.extname(name).toLowerCase();
  if (EXCLUDED_EXTENSIONS.has(ext)) return true;
  if (relPath.startsWith('src-tauri/target/') || relPath.startsWith('src-tauri/gen/android/app/build/')) {
    return true;
  }
  return false;
}

function collectWorkspaceFiles(rootDir: string): ReleaseFileEntry[] {
  const results: ReleaseFileEntry[] = [];

  function walk(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.resolve(currentDir, entry.name);
      if (!fullPath.startsWith(rootDir + path.sep)) continue;

      const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        if (isExcludedPath(relPath, entry.name)) continue;
        const stat = fs.statSync(fullPath);
        results.push({
          relativePath: relPath,
          size: stat.size,
          category: classifyPath(relPath),
        });
      }
    }
  }

  walk(rootDir);
  results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return results;
}

function sanitizeVersion(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  return /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/.test(str) ? str : '0.1.0';
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'mwai', version: '0.1.0' });
  });

  app.get('/api/release-files', (_req, res) => {
    try {
      const files = collectWorkspaceFiles(WORKSPACE_ROOT);
      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
      res.json({
        app: 'mwai',
        identifier: 'mwar.ru.mwai',
        version: '0.1.0',
        fileCount: files.length,
        totalBytes,
        files,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list release files' });
    }
  });

  app.get('/api/export-zip', async (req, res) => {
    try {
      const version = sanitizeVersion(req.query.version);
      const files = collectWorkspaceFiles(WORKSPACE_ROOT);
      const zip = new JSZip();

      for (const file of files) {
        const absPath = path.resolve(WORKSPACE_ROOT, file.relativePath);
        if (!absPath.startsWith(WORKSPACE_ROOT + path.sep)) continue;
        const content = fs.readFileSync(absPath);
        zip.file(file.relativePath, content);
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const filename = `mwai-v${version}.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Archive-Sha256', sha256);
      res.setHeader('X-Archive-File-Count', String(files.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build release ZIP' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: disableHmr ? false : undefined,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`mwai server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
