export interface ParsedPtyLine {
  timestamp?: string;
  body: string;
}

const PTY_STAMP_RE = /^\[(\d{2}:\d{2}:\d{2})\]\s?(.*)$/;

export function formatPtyTimestamp(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function stampPtyLine(line: string, timestamp?: string): string {
  if (!line || !line.trim()) return line;
  if (PTY_STAMP_RE.test(line)) return line;
  const ts = timestamp ?? formatPtyTimestamp();
  return `[${ts}] ${line}`;
}

export function stampPtyLines(lines: string[], timestamp?: string): string[] {
  const ts = timestamp ?? formatPtyTimestamp();
  return lines.map((l) => stampPtyLine(l, ts));
}

export function parsePtyDisplayLine(raw: string): ParsedPtyLine {
  const match = raw.match(PTY_STAMP_RE);
  if (!match) {
    return { body: raw };
  }
  return {
    timestamp: match[1],
    body: match[2],
  };
}
