export type SyntaxTokenKind =
  | 'plain'
  | 'keyword'
  | 'control'
  | 'type'
  | 'function'
  | 'string'
  | 'number'
  | 'comment'
  | 'operator'
  | 'property'
  | 'decorator'
  | 'variable'
  | 'punctuation'
  | 'tag'
  | 'attribute';

export interface SyntaxToken {
  kind: SyntaxTokenKind;
  value: string;
}

export type SyntaxLanguage =
  | 'typescript'
  | 'javascript'
  | 'rust'
  | 'python'
  | 'gdscript'
  | 'c'
  | 'cpp'
  | 'csharp'
  | 'java'
  | 'kotlin'
  | 'swift'
  | 'go'
  | 'php'
  | 'ruby'
  | 'lua'
  | 'dart'
  | 'html'
  | 'css'
  | 'json'
  | 'yaml'
  | 'toml'
  | 'sql'
  | 'bash'
  | 'powershell'
  | 'markdown'
  | 'dockerfile'
  | 'plaintext';

const LANGUAGE_ALIASES: Record<string, SyntaxLanguage> = {
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  javascript: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  rs: 'rust',
  rust: 'rust',
  py: 'python',
  python: 'python',
  python3: 'python',
  pyw: 'python',
  gd: 'gdscript',
  gdscript: 'gdscript',
  godot: 'gdscript',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  csharp: 'csharp',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  kotlin: 'kotlin',
  swift: 'swift',
  go: 'go',
  golang: 'go',
  php: 'php',
  rb: 'ruby',
  ruby: 'ruby',
  lua: 'lua',
  dart: 'dart',
  html: 'html',
  htm: 'html',
  xml: 'html',
  svg: 'html',
  vue: 'html',
  svelte: 'html',
  xhtml: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'toml',
  cfg: 'toml',
  conf: 'toml',
  env: 'toml',
  dotenv: 'toml',
  sql: 'sql',
  sqlite: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  shell: 'bash',
  console: 'bash',
  ps1: 'powershell',
  pwsh: 'powershell',
  powershell: 'powershell',
  md: 'markdown',
  markdown: 'markdown',
  dockerfile: 'dockerfile',
  docker: 'dockerfile',
  text: 'plaintext',
  txt: 'plaintext',
  plaintext: 'plaintext',
  plain: 'plaintext',
};

const EXTENSION_TO_LANGUAGE: Record<string, SyntaxLanguage> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  rs: 'rust',
  py: 'python',
  pyw: 'python',
  gd: 'gdscript',
  tscn: 'toml',
  tres: 'toml',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  go: 'go',
  php: 'php',
  rb: 'ruby',
  lua: 'lua',
  dart: 'dart',
  html: 'html',
  htm: 'html',
  xml: 'html',
  svg: 'html',
  vue: 'html',
  svelte: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'toml',
  cfg: 'toml',
  conf: 'toml',
  env: 'toml',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  psm1: 'powershell',
  md: 'markdown',
  markdown: 'markdown',
};

export function inferLanguageFromFilename(filename?: string): SyntaxLanguage {
  if (!filename) return 'plaintext';
  const base = filename.trim().split(/[/\\]/).pop() || '';
  const lower = base.toLowerCase();
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.')) return 'dockerfile';
  if (lower === '.gitignore' || lower === '.env' || lower.startsWith('.env.')) return 'toml';
  if (lower === 'cargo.lock' || lower === 'cargo.toml' || lower === 'pyproject.toml') return 'toml';
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return 'plaintext';
  const ext = lower.slice(dot + 1);
  return EXTENSION_TO_LANGUAGE[ext] || 'plaintext';
}

export function resolveSyntaxLanguage(languageHint?: string, filename?: string): SyntaxLanguage {
  const cleaned = (languageHint || '')
    .trim()
    .toLowerCase()
    .replace(/[:{[,].*$/, '');
  if (cleaned && LANGUAGE_ALIASES[cleaned] && LANGUAGE_ALIASES[cleaned] !== 'plaintext') {
    return LANGUAGE_ALIASES[cleaned];
  }
  const byFile = inferLanguageFromFilename(filename);
  if (byFile !== 'plaintext') return byFile;
  return LANGUAGE_ALIASES[cleaned] || 'plaintext';
}

const CONTROL_WORDS = new Set([
  'if',
  'else',
  'elif',
  'elsif',
  'for',
  'while',
  'loop',
  'do',
  'switch',
  'case',
  'default',
  'match',
  'break',
  'continue',
  'return',
  'yield',
  'try',
  'catch',
  'except',
  'finally',
  'throw',
  'raise',
  'await',
  'async',
  'when',
  'until',
  'unless',
  'then',
  'fi',
  'done',
  'esac',
]);

const SHARED_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'val',
  'mut',
  'fn',
  'func',
  'function',
  'def',
  'class',
  'struct',
  'enum',
  'trait',
  'impl',
  'interface',
  'type',
  'mod',
  'module',
  'namespace',
  'package',
  'import',
  'export',
  'from',
  'as',
  'use',
  'using',
  'pub',
  'public',
  'private',
  'protected',
  'internal',
  'static',
  'final',
  'override',
  'virtual',
  'abstract',
  'readonly',
  'extern',
  'unsafe',
  'where',
  'move',
  'ref',
  'in',
  'is',
  'not',
  'and',
  'or',
  'new',
  'delete',
  'typeof',
  'keyof',
  'instanceof',
  'sizeof',
  'extends',
  'implements',
  'super',
  'self',
  'this',
  'true',
  'false',
  'null',
  'nil',
  'none',
  'undefined',
  'True',
  'False',
  'None',
  'pass',
  'with',
  'lambda',
  'global',
  'nonlocal',
  'del',
  'assert',
  'signal',
  'class_name',
  'tool',
  'onready',
  'preload',
  'load',
  'crate',
  'dyn',
  'defer',
  'go',
  'chan',
  'select',
  'range',
  'fallthrough',
  'fun',
  'object',
  'companion',
  'data',
  'sealed',
  'lateinit',
  'guard',
  'protocol',
  'extension',
  'actor',
  'local',
  'end',
  'function',
  'echo',
  'require',
  'include',
  'param',
]);

const BUILTIN_TYPES = new Set([
  'string',
  'number',
  'boolean',
  'void',
  'any',
  'unknown',
  'never',
  'object',
  'symbol',
  'bigint',
  'int',
  'float',
  'double',
  'char',
  'byte',
  'bool',
  'str',
  'bytes',
  'list',
  'dict',
  'tuple',
  'set',
  'u8',
  'u16',
  'u32',
  'u64',
  'u128',
  'usize',
  'i8',
  'i16',
  'i32',
  'i64',
  'i128',
  'isize',
  'f32',
  'f64',
  'Self',
  'String',
  'Vec',
  'Option',
  'Result',
  'Box',
  'Arc',
  'Rc',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'Some',
  'None',
  'Ok',
  'Err',
  'Promise',
  'Record',
  'Array',
  'Map',
  'Set',
  'Partial',
  'Required',
  'Omit',
  'Pick',
  'Error',
  // GDScript / Godot common types
  'Vector2',
  'Vector2i',
  'Vector3',
  'Vector3i',
  'Vector4',
  'Color',
  'Rect2',
  'Transform2D',
  'Transform3D',
  'Basis',
  'Quaternion',
  'Node',
  'Node2D',
  'Node3D',
  'Control',
  'CanvasItem',
  'Resource',
  'PackedScene',
  'Dictionary',
  'Callable',
  'Signal',
  'Variant',
  'RID',
]);

const SQL_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'CREATE',
  'ALTER',
  'DROP',
  'TABLE',
  'INDEX',
  'VIEW',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'OUTER',
  'FULL',
  'CROSS',
  'ON',
  'AS',
  'AND',
  'OR',
  'NOT',
  'IN',
  'IS',
  'NULL',
  'LIKE',
  'ILIKE',
  'BETWEEN',
  'EXISTS',
  'GROUP',
  'BY',
  'HAVING',
  'ORDER',
  'ASC',
  'DESC',
  'LIMIT',
  'OFFSET',
  'DISTINCT',
  'UNION',
  'ALL',
  'PRIMARY',
  'KEY',
  'FOREIGN',
  'REFERENCES',
  'DEFAULT',
  'UNIQUE',
  'CHECK',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'PRAGMA',
  'RETURNING',
  'IF',
]);

const SQL_TYPES = new Set([
  'INT',
  'INTEGER',
  'BIGINT',
  'SMALLINT',
  'TEXT',
  'VARCHAR',
  'CHAR',
  'BOOLEAN',
  'BOOL',
  'REAL',
  'FLOAT',
  'DOUBLE',
  'NUMERIC',
  'DECIMAL',
  'DATE',
  'TIME',
  'TIMESTAMP',
  'TIMESTAMPTZ',
  'UUID',
  'JSON',
  'JSONB',
  'BLOB',
  'BYTEA',
  'SERIAL',
  'BIGSERIAL',
]);

const BASH_KEYWORDS = new Set([
  'if',
  'then',
  'elif',
  'else',
  'fi',
  'for',
  'in',
  'do',
  'done',
  'while',
  'until',
  'case',
  'esac',
  'function',
  'return',
  'exit',
  'export',
  'local',
  'readonly',
  'declare',
  'unset',
  'source',
  'set',
  'shift',
  'trap',
  'echo',
  'printf',
  'cd',
  'ls',
  'mkdir',
  'rm',
  'cp',
  'mv',
  'cat',
  'grep',
  'git',
  'npm',
  'npx',
  'cargo',
  'pwsh',
  'docker',
  'true',
  'false',
]);

const POWERSHELL_KEYWORDS = new Set([
  'param',
  'function',
  'filter',
  'workflow',
  'if',
  'elseif',
  'else',
  'switch',
  'for',
  'foreach',
  'while',
  'do',
  'until',
  'break',
  'continue',
  'return',
  'throw',
  'try',
  'catch',
  'finally',
  'trap',
  'begin',
  'process',
  'end',
  'in',
  'class',
  'enum',
  'using',
  '$true',
  '$false',
  '$null',
]);

const DOCKERFILE_KEYWORDS = new Set([
  'FROM',
  'AS',
  'RUN',
  'CMD',
  'LABEL',
  'EXPOSE',
  'ENV',
  'ADD',
  'COPY',
  'ENTRYPOINT',
  'VOLUME',
  'USER',
  'WORKDIR',
  'ARG',
  'ONBUILD',
  'STOPSIGNAL',
  'HEALTHCHECK',
  'SHELL',
]);

const LINE_HASH_COMMENT_LANGS = new Set<SyntaxLanguage>([
  'python',
  'gdscript',
  'yaml',
  'toml',
  'bash',
  'powershell',
  'ruby',
  'dockerfile',
  'php',
]);

const LINE_SLASH_COMMENT_LANGS = new Set<SyntaxLanguage>([
  'typescript',
  'javascript',
  'rust',
  'c',
  'cpp',
  'csharp',
  'java',
  'kotlin',
  'swift',
  'go',
  'php',
  'dart',
  'json',
  'css',
]);

const BLOCK_SLASH_COMMENT_LANGS = new Set<SyntaxLanguage>([
  'typescript',
  'javascript',
  'rust',
  'c',
  'cpp',
  'csharp',
  'java',
  'kotlin',
  'swift',
  'go',
  'php',
  'dart',
  'json',
  'css',
  'sql',
]);

interface ScanState {
  blockCommentDepth: number;
  htmlComment: boolean;
  multilineString: '`' | '"""' | "'''" | null;
  psBlockComment: boolean;
  luaBlockComment: boolean;
}

function pushToken(out: SyntaxToken[], kind: SyntaxTokenKind, value: string): void {
  if (!value) return;
  const prev = out[out.length - 1];
  if (prev && prev.kind === kind) {
    prev.value += value;
  } else {
    out.push({ kind, value });
  }
}

function isIdentStart(ch: string): boolean {
  return /[a-zA-Z_$]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[a-zA-Z0-9_$]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isUpperCamelCase(word: string): boolean {
  return /^[A-Z][a-zA-Z0-9_]*$/.test(word) && /[a-z]/.test(word);
}

function isAllCapsConst(word: string): boolean {
  return /^[A-Z][A-Z0-9_]{1,}$/.test(word);
}

function tokenizeHtmlLine(line: string, state: ScanState): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  let i = 0;
  const n = line.length;

  while (i < n) {
    if (state.htmlComment) {
      const end = line.indexOf('-->', i);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        i = n;
      } else {
        pushToken(out, 'comment', line.slice(i, end + 3));
        state.htmlComment = false;
        i = end + 3;
      }
      continue;
    }

    if (line.startsWith('<!--', i)) {
      const end = line.indexOf('-->', i + 4);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        state.htmlComment = true;
        i = n;
      } else {
        pushToken(out, 'comment', line.slice(i, end + 3));
        i = end + 3;
      }
      continue;
    }

    if (line[i] === '<') {
      const closeBracket = line.indexOf('>', i + 1);
      const tagSlice = closeBracket === -1 ? line.slice(i) : line.slice(i, closeBracket + 1);
      // Tokenize inside <...>
      let j = 0;
      const m = tagSlice.length;
      while (j < m) {
        const ch = tagSlice[j];
        if (ch === '<' || ch === '>' || ch === '/' || ch === '!' || ch === '=') {
          if (j === 0 && (tagSlice.startsWith('</') || tagSlice.startsWith('<!'))) {
            pushToken(out, 'punctuation', tagSlice.slice(0, 2));
            j = 2;
            const nameMatch = tagSlice.slice(j).match(/^[a-zA-Z0-9:_-]+/);
            if (nameMatch) {
              pushToken(out, 'tag', nameMatch[0]);
              j += nameMatch[0].length;
            }
          } else if (j === 0) {
            pushToken(out, 'punctuation', '<');
            j = 1;
            const nameMatch = tagSlice.slice(j).match(/^[a-zA-Z0-9:_-]+/);
            if (nameMatch) {
              pushToken(out, 'tag', nameMatch[0]);
              j += nameMatch[0].length;
            }
          } else {
            pushToken(out, 'punctuation', ch);
            j++;
          }
          continue;
        }
        if (ch === '"' || ch === "'") {
          const q = ch;
          let k = j + 1;
          while (k < m && tagSlice[k] !== q) {
            if (tagSlice[k] === '\\' && k + 1 < m) k += 2;
            else k++;
          }
          if (k < m) k++;
          pushToken(out, 'string', tagSlice.slice(j, k));
          j = k;
          continue;
        }
        if (/\s/.test(ch)) {
          let k = j + 1;
          while (k < m && /\s/.test(tagSlice[k])) k++;
          pushToken(out, 'plain', tagSlice.slice(j, k));
          j = k;
          continue;
        }
        const attrMatch = tagSlice.slice(j).match(/^[a-zA-Z0-9:@._-]+/);
        if (attrMatch) {
          pushToken(out, 'attribute', attrMatch[0]);
          j += attrMatch[0].length;
        } else {
          pushToken(out, 'plain', ch);
          j++;
        }
      }
      i += tagSlice.length;
      continue;
    }

    const nextTag = line.indexOf('<', i);
    const plainSlice = nextTag === -1 ? line.slice(i) : line.slice(i, nextTag);
    pushToken(out, 'plain', plainSlice);
    i += plainSlice.length;
  }

  return out;
}

function tokenizeJsonLine(line: string, state: ScanState): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  let i = 0;
  const n = line.length;

  while (i < n) {
    if (state.blockCommentDepth > 0) {
      const end = line.indexOf('*/', i);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        i = n;
      } else {
        pushToken(out, 'comment', line.slice(i, end + 2));
        state.blockCommentDepth = 0;
        i = end + 2;
      }
      continue;
    }

    const ch = line[i];
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < n && /\s/.test(line[j])) j++;
      pushToken(out, 'plain', line.slice(i, j));
      i = j;
      continue;
    }

    if (line.startsWith('//', i)) {
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (line.startsWith('/*', i)) {
      const end = line.indexOf('*/', i + 2);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        state.blockCommentDepth = 1;
        break;
      }
      pushToken(out, 'comment', line.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) j += 2;
        else if (line[j] === '"') {
          j++;
          break;
        } else {
          j++;
        }
      }
      const rest = line.slice(j).trimStart();
      const isKey = rest.startsWith(':');
      pushToken(out, isKey ? 'property' : 'string', line.slice(i, j));
      i = j;
      continue;
    }

    if (ch === '-' || isDigit(ch)) {
      const numMatch = line.slice(i).match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
      if (numMatch) {
        pushToken(out, 'number', numMatch[0]);
        i += numMatch[0].length;
        continue;
      }
    }

    const kwMatch = line.slice(i).match(/^(?:true|false|null)\b/);
    if (kwMatch) {
      pushToken(out, 'keyword', kwMatch[0]);
      i += kwMatch[0].length;
      continue;
    }

    if ('{}[]:,'.includes(ch)) {
      pushToken(out, 'punctuation', ch);
      i++;
      continue;
    }

    pushToken(out, 'plain', ch);
    i++;
  }

  return out;
}

function tokenizeYamlOrTomlLine(line: string, lang: 'yaml' | 'toml'): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  const n = line.length;
  let i = 0;

  // Leading whitespace
  while (i < n && /\s/.test(line[i])) i++;
  if (i > 0) pushToken(out, 'plain', line.slice(0, i));

  if (i >= n) return out;

  // Full line comment
  if (line[i] === '#') {
    pushToken(out, 'comment', line.slice(i));
    return out;
  }

  // TOML/INI section header: [package] or [[array]]
  if (lang === 'toml' && line[i] === '[') {
    const close = line.lastIndexOf(']');
    if (close > i) {
      pushToken(out, 'decorator', line.slice(i, close + 1));
      i = close + 1;
      if (i < n) {
        const commentIdx = line.indexOf('#', i);
        if (commentIdx !== -1) {
          pushToken(out, 'plain', line.slice(i, commentIdx));
          pushToken(out, 'comment', line.slice(commentIdx));
        } else {
          pushToken(out, 'plain', line.slice(i));
        }
      }
      return out;
    }
  }

  // YAML list prefix `- `
  if (lang === 'yaml' && line.startsWith('- ', i)) {
    pushToken(out, 'punctuation', '- ');
    i += 2;
  }

  // Key match: `foo_bar:` or `foo-bar =` or `'quoted':`
  const keyRegex =
    lang === 'yaml'
      ? /^([a-zA-Z0-9_.-]+|"[^"]+"|'[^']+')(\s*:)(?=\s|$)/
      : /^([a-zA-Z0-9_.-]+|"[^"]+"|'[^']+')(\s*=)/;
  const keyMatch = line.slice(i).match(keyRegex);
  if (keyMatch) {
    pushToken(out, 'property', keyMatch[1]);
    pushToken(out, 'punctuation', keyMatch[2]);
    i += keyMatch[0].length;
  }

  // Scan remainder of line (values, strings, booleans, numbers, inline comments)
  while (i < n) {
    const ch = line[i];
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < n && /\s/.test(line[j])) j++;
      pushToken(out, 'plain', line.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (q === '"' && line[j] === '\\' && j + 1 < n) j += 2;
        else if (line[j] === q) {
          j++;
          break;
        } else {
          j++;
        }
      }
      pushToken(out, 'string', line.slice(i, j));
      i = j;
      continue;
    }
    const numMatch = line.slice(i).match(/^-?(?:0x[0-9a-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?)\b/);
    if (numMatch && (i === 0 || /[\s=:,[\]{}]/.test(line[i - 1]))) {
      pushToken(out, 'number', numMatch[0]);
      i += numMatch[0].length;
      continue;
    }
    const boolMatch = line.slice(i).match(/^(?:true|false|null|yes|no|~)\b/i);
    if (boolMatch && (i === 0 || /[\s=:,[\]{}]/.test(line[i - 1]))) {
      pushToken(out, 'keyword', boolMatch[0]);
      i += boolMatch[0].length;
      continue;
    }
    if ('[]{},:='.includes(ch)) {
      pushToken(out, 'punctuation', ch);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && !/[\s"'\[\]{},:=#]/.test(line[j])) j++;
    pushToken(out, 'plain', line.slice(i, j));
    i = j;
  }

  return out;
}

function tokenizeCodeLine(line: string, lang: SyntaxLanguage, state: ScanState): SyntaxToken[] {
  if (lang === 'html') return tokenizeHtmlLine(line, state);
  if (lang === 'json') return tokenizeJsonLine(line, state);
  if (lang === 'yaml' || lang === 'toml') return tokenizeYamlOrTomlLine(line, lang);

  const out: SyntaxToken[] = [];
  const n = line.length;
  let i = 0;

  while (i < n) {
    // 1. Continue active multiline constructs
    if (state.blockCommentDepth > 0) {
      let j = i;
      while (j < n && state.blockCommentDepth > 0) {
        if (lang === 'rust' && line.startsWith('/*', j)) {
          state.blockCommentDepth++;
          j += 2;
        } else if (line.startsWith('*/', j)) {
          state.blockCommentDepth--;
          j += 2;
        } else {
          j++;
        }
      }
      pushToken(out, 'comment', line.slice(i, j));
      i = j;
      continue;
    }

    if (state.psBlockComment) {
      const end = line.indexOf('#>', i);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        break;
      }
      pushToken(out, 'comment', line.slice(i, end + 2));
      state.psBlockComment = false;
      i = end + 2;
      continue;
    }

    if (state.luaBlockComment) {
      const end = line.indexOf(']]', i);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        break;
      }
      pushToken(out, 'comment', line.slice(i, end + 2));
      state.luaBlockComment = false;
      i = end + 2;
      continue;
    }

    if (state.multilineString) {
      const delim = state.multilineString;
      let j = i;
      let closed = false;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line.startsWith(delim, j)) {
          j += delim.length;
          closed = true;
          break;
        }
        j++;
      }
      pushToken(out, 'string', line.slice(i, j));
      if (closed) state.multilineString = null;
      i = j;
      continue;
    }

    const ch = line[i];

    // 2. Whitespace
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < n && /\s/.test(line[j])) j++;
      pushToken(out, 'plain', line.slice(i, j));
      i = j;
      continue;
    }

    // 3. Comments
    if (lang === 'powershell' && line.startsWith('<#', i)) {
      const end = line.indexOf('#>', i + 2);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        state.psBlockComment = true;
        break;
      }
      pushToken(out, 'comment', line.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    if (lang === 'lua' && line.startsWith('--[[', i)) {
      const end = line.indexOf(']]', i + 4);
      if (end === -1) {
        pushToken(out, 'comment', line.slice(i));
        state.luaBlockComment = true;
        break;
      }
      pushToken(out, 'comment', line.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    if ((lang === 'sql' || lang === 'lua') && line.startsWith('--', i)) {
      pushToken(out, 'comment', line.slice(i));
      break;
    }

    if (BLOCK_SLASH_COMMENT_LANGS.has(lang) && line.startsWith('/*', i)) {
      let j = i + 2;
      state.blockCommentDepth = 1;
      while (j < n && state.blockCommentDepth > 0) {
        if (lang === 'rust' && line.startsWith('/*', j)) {
          state.blockCommentDepth++;
          j += 2;
        } else if (line.startsWith('*/', j)) {
          state.blockCommentDepth--;
          j += 2;
        } else {
          j++;
        }
      }
      pushToken(out, 'comment', line.slice(i, j));
      i = j;
      continue;
    }

    if (LINE_SLASH_COMMENT_LANGS.has(lang) && line.startsWith('//', i)) {
      pushToken(out, 'comment', line.slice(i));
      break;
    }

    if (LINE_HASH_COMMENT_LANGS.has(lang) && ch === '#') {
      pushToken(out, 'comment', line.slice(i));
      break;
    }

    // 4. Rust attributes #[...] / #![...] and C/C++/C# preprocessor #...
    if (ch === '#') {
      if (lang === 'rust' && (line[i + 1] === '[' || line.startsWith('![', i + 1))) {
        const prefixLen = line[i + 1] === '!' ? 2 : 1;
        pushToken(out, 'decorator', line.slice(i, i + prefixLen));
        i += prefixLen;
        continue;
      }
      if (lang === 'c' || lang === 'cpp' || lang === 'csharp') {
        const dirMatch = line.slice(i).match(/^#[a-zA-Z_][a-zA-Z0-9_]*/);
        if (dirMatch) {
          pushToken(out, 'decorator', dirMatch[0]);
          i += dirMatch[0].length;
          continue;
        }
      }
      if (lang === 'css') {
        const hexMatch = line.slice(i).match(/^#[0-9a-fA-F]{3,8}\b/);
        if (hexMatch) {
          pushToken(out, 'number', hexMatch[0]);
          i += hexMatch[0].length;
          continue;
        }
        const idMatch = line.slice(i).match(/^#[a-zA-Z_-][a-zA-Z0-9_-]*/);
        if (idMatch) {
          pushToken(out, 'property', idMatch[0]);
          i += idMatch[0].length;
          continue;
        }
      }
    }

    // 5. Decorators / Annotations (@Component, @onready, @export, @media)
    if (ch === '@') {
      const decMatch = line.slice(i).match(/^@[a-zA-Z_][a-zA-Z0-9_.-]*/);
      if (decMatch) {
        pushToken(out, 'decorator', decMatch[0]);
        i += decMatch[0].length;
        continue;
      }
    }

    // 6. Rust raw strings: r#"..."#, r"...", br#"..."#
    if (lang === 'rust') {
      const rawMatch = line.slice(i).match(/^b?r(#*)"/);
      if (rawMatch) {
        const closing = '"' + rawMatch[1];
        const end = line.indexOf(closing, i + rawMatch[0].length);
        if (end !== -1) {
          pushToken(out, 'string', line.slice(i, end + closing.length));
          i = end + closing.length;
        } else {
          pushToken(out, 'string', line.slice(i));
          i = n;
        }
        continue;
      }
    }

    // 7. Python / GDScript triple quotes
    if ((lang === 'python' || lang === 'gdscript') && (line.startsWith('"""', i) || line.startsWith("'''", i))) {
      const delim = line.slice(i, i + 3) as '"""' | "'''";
      let j = i + 3;
      let closed = false;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line.startsWith(delim, j)) {
          j += 3;
          closed = true;
          break;
        }
        j++;
      }
      pushToken(out, 'string', line.slice(i, j));
      if (!closed) state.multilineString = delim;
      i = j;
      continue;
    }

    // 8. Prefixed strings (Python f"...", r"...", C# $"...", Rust b"...")
    const prefMatch = line.slice(i).match(/^(?:f|r|u|b|fr|rf|\$|@)(?=["'])/i);
    if (prefMatch && (lang === 'python' || lang === 'csharp' || lang === 'rust' || lang === 'gdscript')) {
      const quoteChar = line[i + prefMatch[0].length];
      let j = i + prefMatch[0].length + 1;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) j += 2;
        else if (line[j] === quoteChar) {
          j++;
          break;
        } else {
          j++;
        }
      }
      pushToken(out, 'string', line.slice(i, j));
      i = j;
      continue;
    }

    // 9. Rust lifetimes ('a, 'static) vs character literals ('x', '\n')
    if (lang === 'rust' && ch === "'") {
      const charLit = line.slice(i).match(/^'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|.)|[^'\\])'/);
      if (charLit) {
        pushToken(out, 'string', charLit[0]);
        i += charLit[0].length;
        continue;
      }
      const lifetime = line.slice(i).match(/^'[a-zA-Z_][a-zA-Z0-9_]*/);
      if (lifetime) {
        pushToken(out, 'decorator', lifetime[0]);
        i += lifetime[0].length;
        continue;
      }
    }

    // 10. Strings ("...", '...', `...`)
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n && !(lang === 'powershell' && q === "'")) {
          j += 2;
          continue;
        }
        if (lang === 'powershell' && line[j] === '`' && j + 1 < n && q === '"') {
          j += 2;
          continue;
        }
        if (line[j] === q) {
          j++;
          closed = true;
          break;
        }
        j++;
      }
      pushToken(out, 'string', line.slice(i, j));
      if (!closed && q === '`' && (lang === 'javascript' || lang === 'typescript' || lang === 'go' || lang === 'sql')) {
        state.multilineString = '`';
      }
      i = j;
      continue;
    }

    // 11. Shell / PowerShell / PHP variables ($var, ${var}, $env:PATH)
    if (ch === '$' && (lang === 'powershell' || lang === 'bash' || lang === 'php' || lang === 'gdscript')) {
      const varMatch = line.slice(i).match(/^\$(?:\{[a-zA-Z0-9_.:-]+\}|[a-zA-Z_][a-zA-Z0-9_:]*(?:\.[a-zA-Z0-9_]+)?|\?|\$)/);
      if (varMatch) {
        const val = varMatch[0];
        const kind: SyntaxTokenKind =
          lang === 'powershell' && POWERSHELL_KEYWORDS.has(val.toLowerCase()) ? 'keyword' : 'variable';
        pushToken(out, kind, val);
        i += val.length;
        continue;
      }
    }

    // 12. CLI flags (--flag / -Flag) in bash / powershell
    if ((lang === 'bash' || lang === 'powershell') && ch === '-' && (i === 0 || /\s/.test(line[i - 1]))) {
      const flagMatch = line.slice(i).match(/^--?[a-zA-Z][a-zA-Z0-9_-]*/);
      if (flagMatch) {
        pushToken(out, 'attribute', flagMatch[0]);
        i += flagMatch[0].length;
        continue;
      }
    }

    // 13. Numbers (hex, binary, octal, floats, underscores, CSS units)
    if (isDigit(ch) || (ch === '.' && i + 1 < n && isDigit(line[i + 1]))) {
      const numMatch = line
        .slice(i)
        .match(/^(?:0x[0-9a-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?(?:[uif](?:8|16|32|64|128|size)|px|rem|em|vh|vw|%|ms|s|deg)?)/);
      if (numMatch) {
        pushToken(out, 'number', numMatch[0]);
        i += numMatch[0].length;
        continue;
      }
    }

    // 14. CSS properties (`background-color:`)
    if (lang === 'css' && /[a-zA-Z-]/.test(ch)) {
      const propMatch = line.slice(i).match(/^([a-zA-Z-]+)(?=\s*:)/);
      if (propMatch) {
        pushToken(out, 'property', propMatch[1]);
        i += propMatch[1].length;
        continue;
      }
      const selMatch = line.slice(i).match(/^--[a-zA-Z0-9_-]+/);
      if (selMatch) {
        pushToken(out, 'variable', selMatch[0]);
        i += selMatch[0].length;
        continue;
      }
    }

    // 15. Identifiers / Keywords / Types / Functions / Macros
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && (isIdentPart(line[j]) || ((lang === 'powershell' || lang === 'css') && line[j] === '-'))) {
        j++;
      }
      const word = line.slice(i, j);
      const after = line.slice(j);
      const prevNonSpace = line.slice(0, i).trimEnd();
      const prevChar = prevNonSpace[prevNonSpace.length - 1] || '';
      const isMemberAccess =
        prevChar === '.' ||
        prevNonSpace.endsWith('::') ||
        prevNonSpace.endsWith('->') ||
        prevNonSpace.endsWith('?.');

      // Rust macro invocation `println!(...)` or `vec![...]`
      if (lang === 'rust' && after.startsWith('!') && !after.startsWith('!=')) {
        pushToken(out, 'decorator', word + '!');
        i = j + 1;
        continue;
      }

      // PowerShell Cmdlet (`Verb-Noun`)
      if (lang === 'powershell' && /^[A-Z][a-z]+-[A-Z][a-zA-Z0-9]+$/.test(word)) {
        pushToken(out, 'function', word);
        i = j;
        continue;
      }

      // SQL keywords & types (case-insensitive)
      if (lang === 'sql') {
        const upper = word.toUpperCase();
        if (SQL_KEYWORDS.has(upper)) {
          pushToken(out, 'keyword', word);
          i = j;
          continue;
        }
        if (SQL_TYPES.has(upper)) {
          pushToken(out, 'type', word);
          i = j;
          continue;
        }
      }

      if (lang === 'dockerfile' && i === line.search(/\S/) && DOCKERFILE_KEYWORDS.has(word.toUpperCase())) {
        pushToken(out, 'keyword', word);
        i = j;
        continue;
      }

      if (lang === 'bash' && !isMemberAccess && BASH_KEYWORDS.has(word)) {
        pushToken(out, 'keyword', word);
        i = j;
        continue;
      }

      if (lang === 'powershell' && !isMemberAccess && POWERSHELL_KEYWORDS.has(word.toLowerCase())) {
        pushToken(out, 'keyword', word);
        i = j;
        continue;
      }

      if (!isMemberAccess && CONTROL_WORDS.has(word)) {
        pushToken(out, 'control', word);
        i = j;
        continue;
      }

      if (!isMemberAccess && SHARED_KEYWORDS.has(word)) {
        pushToken(out, 'keyword', word);
        i = j;
        continue;
      }

      // Object key (`foo: ...`) in TS/JS/Rust/CSS
      const nextTrimmed = after.trimStart();
      if (
        nextTrimmed.startsWith(':') &&
        !nextTrimmed.startsWith('::') &&
        (prevChar === '{' || prevChar === ',' || prevChar === '' || prevChar === '(') &&
        lang !== 'python' &&
        lang !== 'gdscript'
      ) {
        pushToken(out, 'property', word);
        i = j;
        continue;
      }

      if (nextTrimmed.startsWith('(')) {
        pushToken(out, 'function', word);
        i = j;
        continue;
      }

      if (BUILTIN_TYPES.has(word) || isUpperCamelCase(word)) {
        pushToken(out, 'type', word);
        i = j;
        continue;
      }

      if (isAllCapsConst(word)) {
        pushToken(out, 'variable', word);
        i = j;
        continue;
      }

      if (isMemberAccess) {
        pushToken(out, 'property', word);
        i = j;
        continue;
      }

      pushToken(out, 'plain', word);
      i = j;
      continue;
    }

    // 16. Multi-character operators
    const twoOrThree = line.slice(i, i + 3);
    if (twoOrThree === '===' || twoOrThree === '!==' || twoOrThree === '..=' || twoOrThree === '<<=' || twoOrThree === '>>=') {
      pushToken(out, 'operator', twoOrThree);
      i += 3;
      continue;
    }
    const two = line.slice(i, i + 2);
    if (
      two === '=>' ||
      two === '->' ||
      two === '::' ||
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||' ||
      two === '??' ||
      two === '?.' ||
      two === '..' ||
      two === '+=' ||
      two === '-=' ||
      two === '*=' ||
      two === '/=' ||
      two === '<<' ||
      two === '>>'
    ) {
      pushToken(out, 'operator', two);
      i += 2;
      continue;
    }

    // 17. Single-char operators & punctuation
    if ('+-*/%=<>!&|^~?'.includes(ch)) {
      pushToken(out, 'operator', ch);
      i++;
      continue;
    }

    if ('{}()[].,;:'.includes(ch)) {
      pushToken(out, 'punctuation', ch);
      i++;
      continue;
    }

    pushToken(out, 'plain', ch);
    i++;
  }

  return out;
}

const MAX_HIGHLIGHT_LINES = 3500;
const MAX_LINE_LENGTH = 2400;

export function tokenizeCodeLines(
  code: string,
  languageHint?: string,
  filename?: string,
): { language: SyntaxLanguage; lines: SyntaxToken[][] } {
  const language = resolveSyntaxLanguage(languageHint, filename);
  const rawLines = code.split('\n');

  if (language === 'plaintext' || language === 'markdown' || rawLines.length > MAX_HIGHLIGHT_LINES) {
    return {
      language,
      lines: rawLines.map((line) => [{ kind: 'plain', value: line }]),
    };
  }

  const state: ScanState = {
    blockCommentDepth: 0,
    htmlComment: false,
    multilineString: null,
    psBlockComment: false,
    luaBlockComment: false,
  };

  const lines = rawLines.map((line) => {
    if (line.length > MAX_LINE_LENGTH) {
      return [{ kind: 'plain' as const, value: line }];
    }
    return tokenizeCodeLine(line, language, state);
  });

  return { language, lines };
}

export function tokenizeSingleDiffBody(body: string, languageHint?: string, filename?: string): SyntaxToken[] {
  const language = resolveSyntaxLanguage(languageHint === 'diff' ? undefined : languageHint, filename);
  if (language === 'plaintext' || body.length > MAX_LINE_LENGTH) {
    return [{ kind: 'plain', value: body }];
  }
  const state: ScanState = {
    blockCommentDepth: 0,
    htmlComment: false,
    multilineString: null,
    psBlockComment: false,
    luaBlockComment: false,
  };
  return tokenizeCodeLine(body, language, state);
}
