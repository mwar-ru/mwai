import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferLanguageFromFilename,
  resolveSyntaxLanguage,
  tokenizeCodeLines,
  tokenizeSingleDiffBody,
} from './syntaxHighlight';

test('resolveSyntaxLanguage maps aliases and infers language from filename', () => {
  assert.equal(resolveSyntaxLanguage('ts'), 'typescript');
  assert.equal(resolveSyntaxLanguage('tsx'), 'typescript');
  assert.equal(resolveSyntaxLanguage('rs'), 'rust');
  assert.equal(resolveSyntaxLanguage('gd'), 'gdscript');
  assert.equal(resolveSyntaxLanguage('pwsh'), 'powershell');
  assert.equal(resolveSyntaxLanguage('c#'), 'csharp');
  assert.equal(resolveSyntaxLanguage('text', 'src-tauri/Cargo.toml'), 'toml');
  assert.equal(resolveSyntaxLanguage('', 'scripts/player.gd'), 'gdscript');
  assert.equal(inferLanguageFromFilename('.github/workflows/release.yml'), 'yaml');
  assert.equal(inferLanguageFromFilename('Dockerfile'), 'dockerfile');
});

test('tokenizeCodeLines highlights Rust keywords, macros, types, lifetimes, and strings', () => {
  const code = `#[derive(Debug)]
pub fn handle<'a>(cfg: &'a ProviderConfig) -> Result<String, &'static str> {
    println!("slots = {}", 4);
    Ok("ready".into()) // done
}`;
  const { language, lines } = tokenizeCodeLines(code, 'rust');
  assert.equal(language, 'rust');
  assert.equal(lines.length, 5);
  assert.equal(lines[0][0].kind, 'decorator');
  assert.ok(lines[1].some((t) => t.kind === 'keyword' && t.value === 'pub'));
  assert.ok(lines[1].some((t) => t.kind === 'keyword' && t.value === 'fn'));
  assert.ok(lines[1].some((t) => t.kind === 'decorator' && t.value === "'a"));
  assert.ok(lines[1].some((t) => t.kind === 'type' && t.value === 'ProviderConfig'));
  assert.ok(lines[2].some((t) => t.kind === 'decorator' && t.value === 'println!'));
  assert.ok(lines[2].some((t) => t.kind === 'number' && t.value === '4'));
  assert.ok(lines[3].some((t) => t.kind === 'string' && t.value === '"ready"'));
  assert.ok(lines[3].some((t) => t.kind === 'comment' && t.value === '// done'));
  assert.equal(lines.map((l) => l.map((t) => t.value).join('')).join('\n'), code);
});

test('tokenizeCodeLines highlights TypeScript, Python, GDScript, JSON, SQL, and PowerShell', () => {
  const ts = tokenizeCodeLines(`export async function run(id: number): Promise<void> {\n  /* multi\n     comment */\n  const ok = \`item-\${id}\`;\n}`, 'tsx');
  assert.ok(ts.lines[0].some((t) => t.kind === 'keyword' && t.value === 'export'));
  assert.ok(ts.lines[0].some((t) => t.kind === 'control' && t.value === 'async'));
  assert.ok(ts.lines[1].some((t) => t.kind === 'comment' && t.value.includes('/* multi')));
  assert.ok(ts.lines[1].every((t) => t.kind === 'comment' || t.value.trim() === ''));
  assert.ok(ts.lines[2].every((t) => t.kind === 'comment'));
  assert.ok(ts.lines[3].some((t) => t.kind === 'string'));

  const gd = tokenizeCodeLines(`@onready var speed: float = 120.5\nfunc _ready() -> void:\n\tpass # init`, 'gdscript');
  assert.ok(gd.lines[0].some((t) => t.kind === 'decorator' && t.value === '@onready'));
  assert.ok(gd.lines[0].some((t) => t.kind === 'number' && t.value === '120.5'));
  assert.ok(gd.lines[1].some((t) => t.kind === 'function' && t.value === '_ready'));
  assert.ok(gd.lines[2].some((t) => t.kind === 'comment' && t.value === '# init'));

  const py = tokenizeCodeLines(`@dataclass\ndef greet(name: str) -> str:\n    """doc\n    line"""\n    return f"hi {name}"`, 'python');
  assert.ok(py.lines[0].some((t) => t.kind === 'decorator' && t.value === '@dataclass'));
  assert.ok(py.lines[2].some((t) => t.kind === 'string' && t.value.includes('"""doc')));
  assert.ok(py.lines[2].every((t) => t.kind === 'string' || t.value.trim() === ''));
  assert.ok(py.lines[3].every((t) => t.kind === 'string'));
  assert.ok(py.lines[4].some((t) => t.kind === 'string' && t.value.includes('hi')));

  const json = tokenizeCodeLines(`{\n  "version": "0.1.17",\n  "parallel": true,\n  "slots": 4\n}`, 'json');
  assert.ok(json.lines[1].some((t) => t.kind === 'property' && t.value === '"version"'));
  assert.ok(json.lines[1].some((t) => t.kind === 'string' && t.value === '"0.1.17"'));
  assert.ok(json.lines[2].some((t) => t.kind === 'keyword' && t.value === 'true'));
  assert.ok(json.lines[3].some((t) => t.kind === 'number' && t.value === '4'));

  const sql = tokenizeCodeLines(`SELECT id, title FROM chats WHERE active = 1 -- filter`, 'sql');
  assert.ok(sql.lines[0].some((t) => t.kind === 'keyword' && t.value === 'SELECT'));
  assert.ok(sql.lines[0].some((t) => t.kind === 'comment' && t.value === '-- filter'));

  const ps = tokenizeCodeLines(`Write-Host $Version -ForegroundColor Cyan`, 'pwsh');
  assert.ok(ps.lines[0].some((t) => t.kind === 'function' && t.value === 'Write-Host'));
  assert.ok(ps.lines[0].some((t) => t.kind === 'variable' && t.value === '$Version'));
  assert.ok(ps.lines[0].some((t) => t.kind === 'attribute' && t.value === '-ForegroundColor'));

  const toml = tokenizeCodeLines(`[package]\nname = "mwai"\nversion = "0.1.17"`, 'toml');
  assert.ok(toml.lines[0].some((t) => t.kind === 'decorator' && t.value === '[package]'));
  assert.ok(toml.lines[1].some((t) => t.kind === 'property' && t.value === 'name'));
  assert.ok(toml.lines[1].some((t) => t.kind === 'string' && t.value === '"mwai"'));

  const html = tokenizeCodeLines(`<button class="primary" disabled>Run</button>`, 'html');
  assert.ok(html.lines[0].some((t) => t.kind === 'tag' && t.value === 'button'));
  assert.ok(html.lines[0].some((t) => t.kind === 'attribute' && t.value === 'class'));
  assert.ok(html.lines[0].some((t) => t.kind === 'string' && t.value === '"primary"'));
});

test('tokenizeSingleDiffBody highlights code inside diff lines using filename extension', () => {
  const tokens = tokenizeSingleDiffBody('    let limit = provider.max_concurrent.max(1);', 'diff', 'src-tauri/src/llm/concurrency.rs');
  assert.ok(tokens.some((t) => t.kind === 'keyword' && t.value === 'let'));
  assert.ok(tokens.some((t) => t.kind === 'property' && t.value === 'max_concurrent'));
  assert.ok(tokens.some((t) => t.kind === 'function' && t.value === 'max'));
  assert.ok(tokens.some((t) => t.kind === 'number' && t.value === '1'));
});
