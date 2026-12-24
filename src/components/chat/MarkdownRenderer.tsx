import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Save } from 'lucide-react';
import { parseMarkdownBlocks, tokenizeInline, type MarkdownBlock } from '../../core/parser';
import { splitTextBySearchQuery } from '../../core/feedSearch';
import {
  resolveSyntaxLanguage,
  tokenizeCodeLines,
  tokenizeSingleDiffBody,
  type SyntaxToken,
  type SyntaxTokenKind,
} from '../../core/syntaxHighlight';

const TOKEN_CLASS_MAP: Record<SyntaxTokenKind, string> = {
  plain: '',
  keyword: 'mwai-tok-keyword',
  control: 'mwai-tok-control',
  type: 'mwai-tok-type',
  function: 'mwai-tok-function',
  string: 'mwai-tok-string',
  number: 'mwai-tok-number',
  comment: 'mwai-tok-comment',
  operator: 'mwai-tok-operator',
  property: 'mwai-tok-property',
  decorator: 'mwai-tok-decorator',
  variable: 'mwai-tok-variable',
  punctuation: 'mwai-tok-punctuation',
  tag: 'mwai-tok-tag',
  attribute: 'mwai-tok-attribute',
};

export function HighlightedTokenList({ tokens }: { tokens: SyntaxToken[] }) {
  if (tokens.length === 0) return <> </>;
  return (
    <>
      {tokens.map((tok, i) => {
        const cls = TOKEN_CLASS_MAP[tok.kind];
        return cls ? (
          <span key={i} className={cls}>
            {tok.value}
          </span>
        ) : (
          <React.Fragment key={i}>{tok.value}</React.Fragment>
        );
      })}
    </>
  );
}

interface MarkdownRendererProps {
  content: string;
  showReplaceSourceAction?: boolean;
  onReplaceSource?: (filename: string, code: string) => void;
  onOpenExternalUrl?: (url: string) => void;
  highlightQuery?: string;
  activeHighlightOccurrence?: number | null;
}

interface HighlightCursor {
  query: string;
  activeOccurrence: number | null;
  nextOrdinal: number;
}

export function renderHighlightedPlainText(
  text: string,
  cursor?: HighlightCursor | null,
): React.ReactNode {
  if (!cursor || !cursor.query) return text;
  const { segments, matchCount } = splitTextBySearchQuery(text, cursor.query, cursor.nextOrdinal);
  if (matchCount === 0) return text;
  cursor.nextOrdinal += matchCount;
  return segments.map((seg, i) => {
    if (!seg.isMatch) return <React.Fragment key={i}>{seg.text}</React.Fragment>;
    const isActive =
      cursor.activeOccurrence !== null && seg.matchOrdinal === cursor.activeOccurrence;
    return (
      <mark
        key={i}
        data-search-match="true"
        data-search-match-active={isActive ? 'true' : 'false'}
        className={
          isActive
            ? 'rounded-xs bg-sky-500 px-0.5 text-white ring-2 ring-sky-400/70 dark:bg-sky-400 dark:text-slate-950'
            : 'rounded-xs bg-amber-300/70 px-0.5 text-slate-950 dark:bg-amber-400/35 dark:text-amber-100'
        }
      >
        {seg.text}
      </mark>
    );
  });
}

function InlineTokens({
  text,
  cursor,
  onOpenExternalUrl,
  allowBold = true,
}: {
  text: string;
  cursor?: HighlightCursor | null;
  onOpenExternalUrl?: (url: string) => void;
  allowBold?: boolean;
}) {
  const tokens = tokenizeInline(text);
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'code') {
          return (
            <code
              key={idx}
              className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.78125rem] text-slate-800 dark:bg-slate-800 dark:text-sky-200"
            >
              {renderHighlightedPlainText(tok.value, cursor)}
            </code>
          );
        }
        if (tok.type === 'bold') {
          if (!allowBold) {
            return (
              <React.Fragment key={idx}>
                {renderHighlightedPlainText(tok.value, cursor)}
              </React.Fragment>
            );
          }
          return (
            <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-50">
              <InlineTokens
                text={tok.value}
                cursor={cursor}
                onOpenExternalUrl={onOpenExternalUrl}
                allowBold={false}
              />
            </strong>
          );
        }
        if (tok.type === 'link') {
          return (
            <a
              key={idx}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (onOpenExternalUrl) {
                  e.preventDefault();
                  onOpenExternalUrl(tok.href);
                }
              }}
              className="text-sky-600 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-500 dark:text-sky-400 break-all"
            >
              {renderHighlightedPlainText(tok.label, cursor)}
            </a>
          );
        }
        return <React.Fragment key={idx}>{renderHighlightedPlainText(tok.value, cursor)}</React.Fragment>;
      })}
    </>
  );
}

function CodeBlockView({
  block,
  showReplaceSourceAction,
  onReplaceSource,
  cursor,
}: {
  block: Extract<MarkdownBlock, { type: 'code' }>;
  showReplaceSourceAction?: boolean;
  onReplaceSource?: (filename: string, code: string) => void;
  cursor?: HighlightCursor | null;
}) {
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lines = useMemo(() => block.code.split('\n'), [block.code]);
  const resolvedLang = useMemo(
    () => resolveSyntaxLanguage(block.language, block.filename),
    [block.language, block.filename],
  );
  const highlightedLines = useMemo(() => {
    if (block.isDiff) return null;
    return tokenizeCodeLines(block.code, block.language, block.filename).lines;
  }, [block.code, block.language, block.filename, block.isDiff]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(block.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const displayLang =
    block.language && block.language !== 'text'
      ? block.language
      : resolvedLang !== 'plaintext'
        ? resolvedLang
        : 'text';

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-200/60 px-2.5 py-1 text-[0.6875rem] text-slate-600 dark:bg-slate-900/72 dark:text-slate-400">
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
          {displayLang}
        </span>
        {block.filename && (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono text-slate-500 dark:text-slate-400">
              {block.filename}
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{lines.length} стр.</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {showReplaceSourceAction && block.filename && onReplaceSource && (
          <button
            type="button"
            onClick={() => onReplaceSource(block.filename!, block.code)}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[0.6875rem] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <Save className="h-3 w-3" />
            Заменить исходный
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Развернуть блок кода' : 'Свернуть блок кода'}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[0.6875rem] hover:bg-slate-200/70 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          {collapsed ? 'Развернуть' : 'Свернуть'}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Скопировать код"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[0.6875rem] hover:bg-slate-200/70 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>
    </div>
  );

  return (
    <div
      data-testid="mwai-code-block"
      data-language={resolvedLang}
      className="my-2 overflow-hidden rounded-lg border border-slate-300/60 bg-slate-50/85 dark:border-slate-700/70 dark:bg-slate-950/80"
    >
      {toolbar}
      {!collapsed && (
        <div className="overflow-x-auto">
          <pre className="py-1.5 text-[0.75rem] leading-[1.5] font-mono">
            {lines.map((line, index) => {
              let rowClass = 'text-slate-800 dark:text-slate-200';
              let lineContent: React.ReactNode = null;

              if (block.isDiff) {
                const isAdd = line.startsWith('+') && !line.startsWith('+++');
                const isDel = line.startsWith('-') && !line.startsWith('---');
                const isHunk = line.startsWith('@@');
                const isFileHdr = line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git');

                if (isAdd) {
                  rowClass = 'bg-emerald-500/12 text-emerald-900 dark:text-emerald-200';
                } else if (isDel) {
                  rowClass = 'bg-rose-500/12 text-rose-900 dark:text-rose-200';
                } else if (isHunk || isFileHdr) {
                  rowClass = 'bg-sky-500/12 text-sky-700 dark:text-sky-300';
                }

                if ((isAdd || isDel || line.startsWith(' ')) && !isHunk && !isFileHdr && block.filename) {
                  const prefix = line[0];
                  const bodyTokens = tokenizeSingleDiffBody(line.slice(1), block.language, block.filename);
                  lineContent = (
                    <>
                      <span
                        className={
                          isAdd
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : isDel
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-slate-400'
                        }
                      >
                        {prefix}
                      </span>
                      <HighlightedTokenList tokens={bodyTokens} />
                    </>
                  );
                } else {
                  lineContent = line || ' ';
                }
              } else {
                if (cursor?.query && line.toLowerCase().includes(cursor.query.toLowerCase())) {
                  lineContent = renderHighlightedPlainText(line, cursor);
                } else {
                  const rowTokens = highlightedLines?.[index];
                  lineContent = rowTokens ? <HighlightedTokenList tokens={rowTokens} /> : line || ' ';
                }
              }

              return (
                <div key={index} className={`flex px-3 ${rowClass}`}>
                  <span className="mr-3 w-8 shrink-0 select-none text-right text-slate-400 dark:text-slate-600 tabular-nums">
                    {index + 1}
                  </span>
                  <span className="whitespace-pre-wrap break-words flex-1 min-w-0">
                    {lineContent}
                  </span>
                </div>
              );
            })}
          </pre>
        </div>
      )}
      {!collapsed && lines.length > 10 && (
        <div className="border-t border-slate-200 dark:border-slate-800">{toolbar}</div>
      )}
    </div>
  );
}

function TableBlockView({
  block,
  cursor,
  onOpenExternalUrl,
}: {
  block: Extract<MarkdownBlock, { type: 'table' }>;
  cursor?: HighlightCursor | null;
  onOpenExternalUrl?: (url: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyTable = () => {
    const tsv = [block.headers.join('\t'), ...block.rows.map((r) => r.join('\t'))].join('\n');
    navigator.clipboard?.writeText(tsv).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-slate-300/60 dark:border-slate-700/70">
      <div className="flex items-center justify-between bg-slate-200/55 px-2.5 py-1 text-[0.6875rem] text-slate-600 dark:bg-slate-900/70 dark:text-slate-400">
        <span className="tabular-nums">Таблица · {block.rows.length} строк</span>
        <button
          type="button"
          onClick={handleCopyTable}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] hover:bg-slate-300/50 dark:hover:bg-slate-800/70 whitespace-nowrap"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Скопировано' : 'Копировать таблицу'}
        </button>
      </div>
      <div className="overflow-x-auto max-w-full">
        <table className="w-full border-collapse text-left text-[0.78125rem]">
          <thead>
            <tr className="border-b border-slate-300/50 bg-slate-100/65 text-slate-700 dark:border-slate-800/80 dark:bg-slate-900/55 dark:text-slate-200">
              {block.headers.map((header, idx) => (
                <th key={idx} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                  <InlineTokens text={header} cursor={cursor} onOpenExternalUrl={onOpenExternalUrl} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="border-b border-slate-200/50 last:border-b-0 odd:bg-white/40 even:bg-slate-100/35 dark:border-slate-800/60 dark:odd:bg-slate-950/35 dark:even:bg-slate-900/30"
              >
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-2.5 py-1.5 align-top text-slate-700 dark:text-slate-300">
                    <InlineTokens text={cell} cursor={cursor} onOpenExternalUrl={onOpenExternalUrl} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  showReplaceSourceAction,
  onReplaceSource,
  onOpenExternalUrl,
  highlightQuery,
  activeHighlightOccurrence = null,
}: MarkdownRendererProps) {
  const blocks = parseMarkdownBlocks(content);
  const cleanQuery = highlightQuery?.trim() ?? '';
  const cursor: HighlightCursor | null = cleanQuery
    ? { query: cleanQuery, activeOccurrence: activeHighlightOccurrence, nextOrdinal: 0 }
    : null;

  return (
    <div className="space-y-2 text-[0.84375rem] leading-[1.55] text-slate-800 dark:text-slate-200 break-words">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const sizes = [
            'text-[1rem] font-semibold text-slate-900 dark:text-slate-50',
            'text-[0.9375rem] font-semibold text-slate-900 dark:text-slate-50',
            'text-[0.875rem] font-semibold text-slate-900 dark:text-slate-100',
            'text-[0.84375rem] font-semibold text-slate-800 dark:text-slate-200',
          ];
          return (
            <h3 key={idx} className={sizes[Math.min(block.level - 1, 3)]}>
              <InlineTokens text={block.text} cursor={cursor} onOpenExternalUrl={onOpenExternalUrl} />
            </h3>
          );
        }
        if (block.type === 'code') {
          return (
            <CodeBlockView
              key={idx}
              block={block}
              showReplaceSourceAction={showReplaceSourceAction}
              onReplaceSource={onReplaceSource}
              cursor={cursor}
            />
          );
        }
        if (block.type === 'table') {
          return (
            <TableBlockView
              key={idx}
              block={block}
              cursor={cursor}
              onOpenExternalUrl={onOpenExternalUrl}
            />
          );
        }
        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={idx}
              className={`space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {block.items.map((item, iIdx) => (
                <li key={iIdx}>
                  <InlineTokens text={item} cursor={cursor} onOpenExternalUrl={onOpenExternalUrl} />
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            <InlineTokens text={block.text} cursor={cursor} onOpenExternalUrl={onOpenExternalUrl} />
          </p>
        );
      })}
    </div>
  );
}
