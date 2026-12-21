import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Code2, Search, Wrench } from 'lucide-react';
import type { McpToolInfo } from '../../core/mcpSlash';

interface McpToolsInspectorProps {
  serverId: string;
  serverName: string;
  tools: McpToolInfo[];
}

interface SchemaPropMeta {
  name: string;
  type: string;
  description: string;
  required: boolean;
}

function extractSchemaProps(schema?: Record<string, unknown>): SchemaPropMeta[] {
  if (!schema || typeof schema !== 'object') return [];
  const rawProps = schema.properties;
  if (!rawProps || typeof rawProps !== 'object') return [];
  const requiredSet = new Set<string>(
    Array.isArray(schema.required) ? schema.required.map((x) => String(x)) : [],
  );
  return Object.entries(rawProps as Record<string, unknown>).map(([name, def]) => {
    const rec = def && typeof def === 'object' ? (def as Record<string, unknown>) : {};
    return {
      name,
      type: typeof rec.type === 'string' ? rec.type : 'any',
      description: typeof rec.description === 'string' ? rec.description : '',
      required: requiredSet.has(name),
    };
  });
}

export function McpToolsInspector({ serverId, serverName, tools }: McpToolsInspectorProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [rawOpenTool, setRawOpenTool] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q),
    );
  }, [tools, query]);

  if (tools.length === 0) return null;

  return (
    <div className="mt-1.5 space-y-1.5" data-testid={`mcp-tools-inspector-${serverId}`}>
      <div className="flex flex-wrap items-center gap-1">
        {tools.slice(0, expanded ? 0 : 6).map((t) => (
          <button
            key={t.name}
            type="button"
            onClick={() => setExpanded(true)}
            title={t.description || t.name}
            className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[0.625rem] text-slate-800 hover:bg-sky-500/15 hover:text-sky-700 dark:bg-slate-950/70 dark:text-slate-200 dark:hover:text-sky-300"
          >
            {t.name}
          </button>
        ))}
        {!expanded && tools.length > 6 && (
          <span className="text-[0.625rem] opacity-75">+{tools.length - 6}</span>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          data-testid={`mcp-tools-toggle-${serverId}`}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[0.65625rem] font-medium text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-200"
        >
          <Wrench className="h-3 w-3" />
          <span>{expanded ? 'Скрыть инструменты' : `Все инструменты (${tools.length})`}</span>
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>
      </div>

      {expanded && (
        <div className="rounded-lg border border-slate-300/70 bg-white/85 p-2.5 text-[0.6875rem] text-slate-800 dark:border-slate-700/80 dark:bg-slate-950/85 dark:text-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold">
              Инструменты «{serverName}» ({filtered.length} из {tools.length})
            </div>
            {tools.length > 2 && (
              <div className="relative min-w-[160px] flex-1 sm:max-w-[220px]">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск инструмента…"
                  aria-label="Поиск инструмента MCP"
                  className="w-full rounded-md border border-slate-300 bg-white py-1 pl-6 pr-2 text-[0.65625rem] dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            )}
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
            {filtered.map((tool) => {
              const props = extractSchemaProps(tool.input_schema);
              const showRaw = rawOpenTool === tool.name;
              return (
                <div
                  key={tool.name}
                  className="rounded-lg border border-slate-200 bg-slate-50/75 p-2 dark:border-slate-800 dark:bg-slate-900/65 space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[0.6875rem] font-semibold text-sky-700 dark:text-sky-300">
                        {tool.name}
                      </div>
                      <div className="text-[0.65625rem] text-slate-600 dark:text-slate-400">
                        {tool.description || 'Описание не указано сервером MCP'}
                      </div>
                    </div>
                    {tool.input_schema && (
                      <button
                        type="button"
                        onClick={() => setRawOpenTool(showRaw ? null : tool.name)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-[0.625rem] text-slate-600 hover:bg-slate-200/60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Code2 className="h-3 w-3" />
                        JSON
                      </button>
                    )}
                  </div>

                  {props.length > 0 && (
                    <div className="space-y-1 border-t border-slate-200/80 pt-1.5 dark:border-slate-800">
                      <div className="text-[0.625rem] font-medium text-slate-500 dark:text-slate-400">
                        Параметры ({props.length}):
                      </div>
                      <div className="space-y-0.5">
                        {props.map((p) => (
                          <div key={p.name} className="flex flex-wrap items-baseline gap-1.5 text-[0.65625rem]">
                            <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {p.name}
                            </code>
                            <span className="font-mono text-[0.59375rem] text-slate-500 dark:text-slate-400">
                              {p.type}
                            </span>
                            {p.required && (
                              <span className="rounded bg-amber-500/15 px-1 text-[0.5625rem] font-medium text-amber-800 dark:text-amber-300">
                                обяз.
                              </span>
                            )}
                            {p.description && (
                              <span className="text-slate-600 dark:text-slate-400">— {p.description}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {showRaw && tool.input_schema && (
                    <pre className="max-h-40 overflow-auto rounded bg-slate-900 p-2 font-mono text-[0.59375rem] leading-relaxed text-slate-100 dark:bg-black/60">
                      {JSON.stringify(tool.input_schema, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="py-2 text-center text-[0.6875rem] text-slate-500">
                По запросу «{query}» инструменты не найдены.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
