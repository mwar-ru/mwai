import JSZip from 'jszip';

export type ReadableOfficeFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'rtf'
  | 'epub'
  | 'csv'
  | 'tsv';

export type GeneratableDocumentFormat = 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'csv';

export interface ExtractDocumentOptions {
  /** Page range filter for PDF/PPTX/ODP, e.g. "1-5" or "1,3,5-8". */
  pages?: string;
  /** Sheet name filter for XLSX/ODS (case-insensitive substring or exact match). */
  sheet?: string;
  /** Max output characters before clean truncation (default 32000). */
  maxChars?: number;
  /** Max rows per spreadsheet sheet (default 250). */
  maxRowsPerSheet?: number;
  /** Include 1-based paragraph/table indices ([P1], [T1]) for precise in-place editing. */
  includeStructure?: boolean;
}

export interface ExtractedDocumentResult {
  format: ReadableOfficeFormat;
  formatLabel: string;
  text: string;
  summary: string;
  metadata: {
    pageCount?: number;
    slideCount?: number;
    sheetNames?: string[];
    likelyScannedPdf?: boolean;
    truncated?: boolean;
  };
}

export interface DocumentTableSpec {
  headers?: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

export interface DocumentSectionSpec {
  heading?: string;
  level?: 1 | 2 | 3;
  paragraphs?: string[];
  bullets?: string[];
  table?: DocumentTableSpec;
}

export interface DocumentSheetSpec {
  name: string;
  headers?: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

export interface DocumentSlideSpec {
  title: string;
  subtitle?: string;
  bullets?: string[];
  table?: DocumentTableSpec;
  notes?: string;
}

export interface DocumentGenerationSpec {
  format: GeneratableDocumentFormat;
  fileName?: string;
  title?: string;
  subtitle?: string;
  author?: string;
  /** Optional Markdown source automatically parsed into sections or slides. */
  markdown?: string;
  sections?: DocumentSectionSpec[];
  sheets?: DocumentSheetSpec[];
  slides?: DocumentSlideSpec[];
}

export interface GeneratedDocumentResult {
  format: GeneratableDocumentFormat;
  formatLabel: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  base64: string;
  sizeBytes: number;
  summary: string;
}

export const DEFAULT_DOCUMENT_MAX_CHARS = 32_000;
export const DEFAULT_MAX_ROWS_PER_SHEET = 250;
export const MAX_OFFICE_DOCUMENT_BYTES = 24 * 1024 * 1024;

const FORMAT_LABELS: Record<ReadableOfficeFormat, string> = {
  pdf: 'PDF',
  docx: 'Word (DOCX)',
  xlsx: 'Excel (XLSX)',
  pptx: 'PowerPoint (PPTX)',
  odt: 'OpenDocument Text (ODT)',
  ods: 'OpenDocument Table (ODS)',
  odp: 'OpenDocument Slides (ODP)',
  rtf: 'Rich Text (RTF)',
  epub: 'EPUB',
  csv: 'CSV',
  tsv: 'TSV',
};

const FORMAT_MIME_TYPES: Record<ReadableOfficeFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  epub: 'application/epub+zip',
  csv: 'text/csv;charset=utf-8',
  tsv: 'text/tab-separated-values;charset=utf-8',
};

export function getOfficeFormatLabel(format: ReadableOfficeFormat): string {
  return FORMAT_LABELS[format];
}

export function getOfficeMimeType(format: ReadableOfficeFormat): string {
  return FORMAT_MIME_TYPES[format];
}

export function detectOfficeDocumentFormat(
  fileName: string,
  mimeType = '',
): ReadableOfficeFormat | null {
  const lower = (fileName || '').trim().toLowerCase();
  const mime = (mimeType || '').trim().toLowerCase();
  if (/\.pdf$/i.test(lower) || mime === 'application/pdf') return 'pdf';
  if (
    /\.docx$/i.test(lower) ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    /\.(xlsx|xlsm)$/i.test(lower) ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx';
  }
  if (
    /\.pptx$/i.test(lower) ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx';
  }
  if (/\.odt$/i.test(lower) || mime === 'application/vnd.oasis.opendocument.text') return 'odt';
  if (/\.ods$/i.test(lower) || mime === 'application/vnd.oasis.opendocument.spreadsheet') return 'ods';
  if (/\.odp$/i.test(lower) || mime === 'application/vnd.oasis.opendocument.presentation') return 'odp';
  if (/\.rtf$/i.test(lower) || mime === 'application/rtf' || mime === 'text/rtf') return 'rtf';
  if (/\.epub$/i.test(lower) || mime === 'application/epub+zip') return 'epub';
  if (/\.csv$/i.test(lower) || mime === 'text/csv') return 'csv';
  if (/\.tsv$/i.test(lower) || mime === 'text/tab-separated-values') return 'tsv';
  return null;
}

/** True for binary/rich document formats that should not be read as raw UTF-8 text. */
export function isRichOfficeDocumentPath(fileName: string, mimeType = ''): boolean {
  const fmt = detectOfficeDocumentFormat(fileName, mimeType);
  return fmt !== null && fmt !== 'csv' && fmt !== 'tsv';
}

export function detectGeneratableDocumentFormat(
  formatOrPath: string,
): GeneratableDocumentFormat | null {
  const clean = (formatOrPath || '').trim().toLowerCase();
  if (clean === 'docx' || clean === 'word' || clean === 'doc' || /\.docx$/i.test(clean)) return 'docx';
  if (clean === 'xlsx' || clean === 'excel' || clean === 'xls' || /\.xlsx$/i.test(clean)) return 'xlsx';
  if (clean === 'pptx' || clean === 'ppt' || clean === 'powerpoint' || clean === 'slides' || /\.pptx$/i.test(clean)) {
    return 'pptx';
  }
  if (clean === 'pdf' || /\.pdf$/i.test(clean)) return 'pdf';
  if (clean === 'csv' || /\.csv$/i.test(clean)) return 'csv';
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const commaIdx = base64.indexOf(',');
  const clean = (commaIdx >= 0 ? base64.slice(commaIdx + 1) : base64).replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function parsePageRangeSet(spec: string | undefined, total: number): Set<number> | null {
  if (!spec || !spec.trim()) return null;
  const set = new Set<number>();
  for (const part of spec.split(/[,\s;]+/)) {
    const token = part.trim();
    if (!token) continue;
    const rangeMatch = token.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const start = Math.max(1, Number(rangeMatch[1]));
      const end = Math.min(total, Number(rangeMatch[2]));
      for (let i = start; i <= end; i += 1) set.add(i);
      continue;
    }
    const single = Number(token);
    if (Number.isInteger(single) && single >= 1 && single <= total) {
      set.add(single);
    }
  }
  return set.size > 0 ? set : null;
}

function clipText(raw: string, maxChars: number): { text: string; truncated: boolean } {
  const limit = Math.max(1000, Math.min(200_000, Math.round(maxChars || DEFAULT_DOCUMENT_MAX_CHARS)));
  const trimmed = raw.trim();
  if (trimmed.length <= limit) {
    return { text: trimmed, truncated: false };
  }
  return {
    text: `${trimmed.slice(0, limit)}\n\n… [обрезано до ${limit} символов; используйте фильтр pages/sheet или увеличьте max_chars]`,
    truncated: true,
  };
}

function escapeMarkdownCell(cell: string): string {
  return cell
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderMarkdownTable(rows: string[][]): string {
  const cleaned = rows
    .map((r) => r.map((c) => escapeMarkdownCell(c)))
    .filter((r) => r.some((c) => c.length > 0));
  if (cleaned.length === 0) return '';
  const colCount = Math.max(1, ...cleaned.map((r) => r.length));
  const padRow = (r: string[]) => {
    const out = r.slice(0, colCount);
    while (out.length < colCount) out.push('');
    return out;
  };
  const header = padRow(cleaned[0]);
  const sep = header.map(() => '---');
  const body = cleaned.slice(1).map(padRow);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function columnLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    }
  }
  return Math.max(0, idx - 1);
}

function indexToColumnLetters(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

function findBalancedXmlTagMatches(
  xml: string,
  tagName: string,
): Array<{ start: number; end: number; content: string }> {
  const openRe = new RegExp(`<${tagName}(?:\\s[^>]*)?>|<\\/${tagName}>`, 'g');
  const results: Array<{ start: number; end: number; content: string }> = [];
  let depth = 0;
  let rootStart = -1;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(xml)) !== null) {
    const tok = m[0];
    if (tok.startsWith('</')) {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && rootStart >= 0) {
          const end = m.index + tok.length;
          results.push({ start: rootStart, end, content: xml.slice(rootStart, end) });
          rootStart = -1;
        }
      }
    } else if (!tok.endsWith('/>')) {
      if (depth === 0) rootStart = m.index;
      depth += 1;
    }
  }
  return results;
}

function extractWordParagraphText(xmlParagraph: string): string {
  const parts: string[] = [];
  const tokenRe =
    /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s+[^>]*)?\/>|<w:cr\s*\/>|<w:noBreakHyphen\s*\/>/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xmlParagraph)) !== null) {
    if (match[1] !== undefined) {
      parts.push(decodeXmlEntities(match[1]));
    } else if (match[0].startsWith('<w:tab')) {
      parts.push('\t');
    } else if (match[0].startsWith('<w:noBreakHyphen')) {
      parts.push('-');
    } else {
      parts.push('\n');
    }
  }
  return parts.join('').replace(/[ \t]+\n/g, '\n').trim();
}

function extractWordXmlBlock(
  xml: string,
  options?: { includeStructure?: boolean },
): { text: string; paragraphCount: number; tableCount: number } {
  const bodyMatch = xml.match(/<w:body[^>]*>([\s\S]*?)<\/w:body>/);
  const scope = bodyMatch ? bodyMatch[1] : xml;
  const blocks: string[] = [];
  const includeStructure = Boolean(options?.includeStructure);

  // Use balanced matching for tables and paragraphs so nested tables never truncate
  const topTables = findBalancedXmlTagMatches(scope, 'w:tbl');
  const allParas = findBalancedXmlTagMatches(scope, 'w:p');
  const paraIndexByStart = new Map<number, number>();
  allParas.forEach((p, idx) => paraIndexByStart.set(p.start, idx + 1));

  const tableByStart = new Map<number, { end: number; content: string; tableIndex: number }>();
  topTables.forEach((t, idx) =>
    tableByStart.set(t.start, { end: t.end, content: t.content, tableIndex: idx + 1 }),
  );

  // Merge top-level blocks in document order
  const items: Array<{ start: number; kind: 'table' | 'para' }> = [];
  let tCursor = 0;
  for (const t of topTables) {
    items.push({ start: t.start, kind: 'table' });
  }
  for (const p of allParas) {
    while (tCursor < topTables.length && topTables[tCursor].end <= p.start) {
      tCursor += 1;
    }
    const insideTable =
      tCursor < topTables.length &&
      p.start >= topTables[tCursor].start &&
      p.end <= topTables[tCursor].end;
    if (!insideTable) {
      items.push({ start: p.start, kind: 'para' });
    }
  }
  items.sort((a, b) => a.start - b.start);

  const paraMap = new Map<number, { content: string }>();
  for (const p of allParas) paraMap.set(p.start, p);

  for (const item of items) {
    if (item.kind === 'table') {
      const tbl = tableByStart.get(item.start);
      if (!tbl) continue;
      const rows: string[][] = [];
      const rowMatches = findBalancedXmlTagMatches(tbl.content, 'w:tr');
      for (const rowM of rowMatches) {
        const rowCells: string[] = [];
        const cellMatches = findBalancedXmlTagMatches(rowM.content, 'w:tc');
        for (const cellM of cellMatches) {
          const paras: string[] = [];
          const cellParas = findBalancedXmlTagMatches(cellM.content, 'w:p');
          for (const cp of cellParas) {
            const t = extractWordParagraphText(cp.content);
            if (t) paras.push(t);
          }
          rowCells.push(paras.join(' '));
        }
        if (rowCells.length > 0) rows.push(rowCells);
      }
      const mdTbl = renderMarkdownTable(rows);
      if (mdTbl) {
        if (includeStructure) {
          const colCount = Math.max(0, ...rows.map((r) => r.length));
          blocks.push(`[Таблица T${tbl.tableIndex}: ${rows.length}×${colCount}]\n${mdTbl}`);
        } else {
          blocks.push(mdTbl);
        }
      }
      continue;
    }

    const para = paraMap.get(item.start);
    if (!para) continue;
    const text = extractWordParagraphText(para.content);
    if (!text) continue;
    const pIdx = paraIndexByStart.get(item.start) ?? 0;
    const prefix = includeStructure && pIdx > 0 ? `[P${pIdx}] ` : '';
    const styleMatch = para.content.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/);
    const styleVal = (styleMatch?.[1] ?? '').toLowerCase();
    const isList = /<w:numPr\b/.test(para.content);
    if (/heading1|title|заголовок1/.test(styleVal)) {
      blocks.push(`${prefix}# ${text}`);
    } else if (/heading2|subtitle|заголовок2/.test(styleVal)) {
      blocks.push(`${prefix}## ${text}`);
    } else if (/heading[3-6]|заголовок[3-6]/.test(styleVal)) {
      blocks.push(`${prefix}### ${text}`);
    } else if (isList) {
      blocks.push(`${prefix}- ${text}`);
    } else {
      blocks.push(`${prefix}${text}`);
    }
  }
  return {
    text: blocks.join('\n\n'),
    paragraphCount: allParas.length,
    tableCount: topTables.length,
  };
}

async function extractDocx(bytes: Uint8Array, options: ExtractDocumentOptions): Promise<ExtractedDocumentResult> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('В архиве DOCX не найден word/document.xml');
  }
  const xml = await docFile.async('string');
  const mainParsed = extractWordXmlBlock(xml, { includeStructure: options.includeStructure });

  const extraHeaders: string[] = [];
  const headerFiles = Object.keys(zip.files)
    .filter((k) => /^word\/header\d*\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const hf of headerFiles) {
    const hXml = await zip.file(hf)?.async('string');
    if (hXml) {
      const hTxt = extractWordXmlBlock(hXml).text;
      if (hTxt) extraHeaders.push(`> Верхний колонтитул: ${hTxt.replace(/\n+/g, ' ')}`);
    }
  }

  const extraFooters: string[] = [];
  const footerFiles = Object.keys(zip.files)
    .filter((k) => /^word\/footer\d*\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const ff of footerFiles) {
    const fXml = await zip.file(ff)?.async('string');
    if (fXml) {
      const fTxt = extractWordXmlBlock(fXml).text;
      if (fTxt) extraFooters.push(`> Нижний колонтитул: ${fTxt.replace(/\n+/g, ' ')}`);
    }
  }

  const structureHint =
    !options.includeStructure && (mainParsed.paragraphCount > 0 || mainParsed.tableCount > 0)
      ? `\n\n_(Структура DOCX: ${mainParsed.paragraphCount} абз., ${mainParsed.tableCount} табл.; нумерация в edit_document с 1. Для индексов [P#]/[T#] вызовите read_document с include_structure: true.)_`
      : '';

  const combined = [...extraHeaders, mainParsed.text, ...extraFooters]
    .filter(Boolean)
    .join('\n\n')
    .concat(structureHint);
  const clipped = clipText(combined || '(Документ Word пуст)', options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format: 'docx',
    formatLabel: FORMAT_LABELS.docx,
    text: clipped.text,
    summary: `Word (DOCX) · ${mainParsed.paragraphCount} абз., ${mainParsed.tableCount} табл.`,
    metadata: { truncated: clipped.truncated },
  };
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml)) !== null) {
    const tParts: string[] = [];
    const tRe = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(m[1])) !== null) {
      tParts.push(decodeXmlEntities(tm[1]));
    }
    out.push(tParts.join(''));
  }
  return out;
}

function parseXlsxSheetRows(xml: string, sharedStrings: string[], maxRows: number): { rows: string[][]; totalRows: number } {
  const rows: string[][] = [];
  let totalRows = 0;
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowM: RegExpExecArray | null;
  while ((rowM = rowRe.exec(xml)) !== null) {
    totalRows += 1;
    if (rows.length >= maxRows) continue;
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellM: RegExpExecArray | null;
    let autoCol = 0;
    while ((cellM = cellRe.exec(rowM[1])) !== null) {
      const attrs = cellM[1];
      const inner = cellM[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : autoCol;
      autoCol = colIdx + 1;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch?.[1] ?? '';

      let val = '';
      if (cellType === 'inlineStr') {
        const tParts: string[] = [];
        const tRe = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(inner)) !== null) {
          tParts.push(decodeXmlEntities(tm[1]));
        }
        val = tParts.join('');
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const fMatch = inner.match(/<f(?:\s+[^>]*)?>([\s\S]*?)<\/f>/);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number.parseInt(rawVal, 10);
          val = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : rawVal;
        } else if (cellType === 'b') {
          val = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else if (rawVal) {
          val = rawVal;
        } else if (fMatch) {
          val = `=${decodeXmlEntities(fMatch[1])}`;
        }
      }
      while (cells.length <= colIdx) cells.push('');
      cells[colIdx] = val;
    }
    if (cells.some((c) => c.trim().length > 0)) {
      rows.push(cells);
    }
  }
  return { rows, totalRows };
}

async function extractXlsx(bytes: Uint8Array, options: ExtractDocumentOptions): Promise<ExtractedDocumentResult> {
  const zip = await JSZip.loadAsync(bytes);
  const sharedStringsXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];

  const relMap = new Map<string, string>();
  const relsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  if (relsXml) {
    const relRe = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"|<Relationship\b[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRe.exec(relsXml)) !== null) {
      const id = rm[1] || rm[4];
      const target = rm[2] || rm[3];
      if (id && target) {
        const cleanTarget = target.replace(/^\/+/, '');
        relMap.set(id, cleanTarget.startsWith('xl/') ? cleanTarget : `xl/${cleanTarget}`);
      }
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const wbXml = await zip.file('xl/workbook.xml')?.async('string');
  if (wbXml) {
    const sheetRe = /<sheet\b([^>]*?)(?:\/>|>[\s\S]*?<\/sheet>)/g;
    let sm: RegExpExecArray | null;
    let idx = 1;
    while ((sm = sheetRe.exec(wbXml)) !== null) {
      const attrs = sm[1];
      const nameM = attrs.match(/\bname="([^"]+)"/);
      const ridM = attrs.match(/\br:id="([^"]+)"/);
      const name = decodeXmlEntities(nameM?.[1] || `Лист ${idx}`);
      const path = (ridM && relMap.get(ridM[1])) || `xl/worksheets/sheet${idx}.xml`;
      sheets.push({ name, path });
      idx += 1;
    }
  }
  if (sheets.length === 0) {
    const fallbackPaths = Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    fallbackPaths.forEach((p, idx) => sheets.push({ name: `Лист ${idx + 1}`, path: p }));
  }
  if (sheets.length === 0) {
    throw new Error('В книге Excel (XLSX) не найдены листы');
  }

  const filterSheet = options.sheet?.trim().toLowerCase();
  const selectedSheets = filterSheet
    ? sheets.filter((s) => s.name.toLowerCase().includes(filterSheet))
    : sheets;
  const targets = selectedSheets.length > 0 ? selectedSheets : sheets;
  const maxRows = Math.max(10, Math.min(2000, options.maxRowsPerSheet ?? DEFAULT_MAX_ROWS_PER_SHEET));

  const sections: string[] = [];
  for (const sh of targets) {
    const shXml = await zip.file(sh.path)?.async('string');
    if (!shXml) continue;
    const parsed = parseXlsxSheetRows(shXml, sharedStrings, maxRows);
    const md = renderMarkdownTable(parsed.rows);
    const suffix =
      parsed.totalRows > maxRows
        ? `\n\n_(показано ${parsed.rows.length} из ${parsed.totalRows} строк)_`
        : '';
    sections.push(`## Лист: ${sh.name}\n\n${md || '_(пустой лист)_'}${suffix}`);
  }

  const clipped = clipText(sections.join('\n\n'), options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format: 'xlsx',
    formatLabel: FORMAT_LABELS.xlsx,
    text: clipped.text,
    summary: `Excel (XLSX) · ${sheets.length} лист(ов): ${sheets.map((s) => s.name).join(', ')}`,
    metadata: {
      sheetNames: sheets.map((s) => s.name),
      truncated: clipped.truncated,
    },
  };
}

function extractDrawingTextBlocks(xml: string): string[] {
  const blocks: string[] = [];
  const tblRe = /<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/g;
  const tables: string[] = [];
  const xmlWithoutTables = xml.replace(tblRe, (tblXml) => {
    const rows: string[][] = [];
    const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
    let trM: RegExpExecArray | null;
    while ((trM = trRe.exec(tblXml)) !== null) {
      const cells: string[] = [];
      const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
      let tcM: RegExpExecArray | null;
      while ((tcM = tcRe.exec(trM[1])) !== null) {
        const parts: string[] = [];
        const tRe = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g;
        let tM: RegExpExecArray | null;
        while ((tM = tRe.exec(tcM[1])) !== null) parts.push(decodeXmlEntities(tM[1]));
        cells.push(parts.join('').trim());
      }
      if (cells.length > 0) rows.push(cells);
    }
    const md = renderMarkdownTable(rows);
    if (md) tables.push(md);
    return '';
  });

  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pM: RegExpExecArray | null;
  while ((pM = pRe.exec(xmlWithoutTables)) !== null) {
    const parts: string[] = [];
    const tRe = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g;
    let tM: RegExpExecArray | null;
    while ((tM = tRe.exec(pM[1])) !== null) {
      parts.push(decodeXmlEntities(tM[1]));
    }
    const line = parts.join('').replace(/\s+/g, ' ').trim();
    if (line) blocks.push(line);
  }
  return [...blocks, ...tables];
}

async function extractPptx(bytes: Uint8Array, options: ExtractDocumentOptions): Promise<ExtractedDocumentResult> {
  const zip = await JSZip.loadAsync(bytes);
  let slidePaths: string[] = [];
  const presXml = await zip.file('ppt/presentation.xml')?.async('string');
  const presRelsXml = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
  if (presXml && presRelsXml) {
    const relMap = new Map<string, string>();
    const relRe =
      /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"|<Relationship\b[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRe.exec(presRelsXml)) !== null) {
      const id = rm[1] || rm[4];
      const target = rm[2] || rm[3];
      if (id && target) {
        const clean = target.replace(/^\/+/, '');
        relMap.set(id, clean.startsWith('ppt/') ? clean : `ppt/${clean}`);
      }
    }
    const sldRe = /<p:sldId\b[^>]*\br:id="([^"]+)"[^>]*\/?>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = sldRe.exec(presXml)) !== null) {
      const target = relMap.get(sm[1]);
      if (target && zip.file(target)) slidePaths.push(target);
    }
  }
  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }
  if (slidePaths.length === 0) {
    throw new Error('В презентации PPTX не найдены слайды');
  }
  const pageFilter = parsePageRangeSet(options.pages, slidePaths.length);
  const sections: string[] = [];

  for (let i = 0; i < slidePaths.length; i += 1) {
    const slideNum = i + 1;
    if (pageFilter && !pageFilter.has(slideNum)) continue;
    const xml = await zip.file(slidePaths[i])?.async('string');
    if (!xml) continue;
    const blocks = extractDrawingTextBlocks(xml);
    const notesXml = await zip.file(`ppt/notesSlides/notesSlide${slideNum}.xml`)?.async('string');
    const notesBlocks = notesXml
      ? extractDrawingTextBlocks(notesXml).filter((line) => line !== String(slideNum))
      : [];

    const header = blocks.length > 0 ? `## Слайд ${slideNum}: ${blocks[0]}` : `## Слайд ${slideNum}`;
    const body = blocks
      .slice(1)
      .map((b) => (b.startsWith('|') ? b : `- ${b}`))
      .join('\n');
    const notesStr = notesBlocks.length > 0 ? `\n\n> Заметки докладчика: ${notesBlocks.join(' ')}` : '';
    sections.push([header, body].filter(Boolean).join('\n\n') + notesStr);
  }

  const clipped = clipText(sections.join('\n\n'), options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format: 'pptx',
    formatLabel: FORMAT_LABELS.pptx,
    text: clipped.text,
    summary: `PowerPoint (PPTX) · ${slidePaths.length} слайд(ов)`,
    metadata: {
      slideCount: slidePaths.length,
      truncated: clipped.truncated,
    },
  };
}

function stripXmlTagsToText(xmlFragment: string): string {
  return decodeXmlEntities(
    xmlFragment
      .replace(/<text:tab\s*\/>/g, '\t')
      .replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_, c) => ' '.repeat(Math.min(20, Number(c || 1))))
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+/g, ' ')
    .trim();
}

async function extractOpenDocument(
  bytes: Uint8Array,
  format: 'odt' | 'ods' | 'odp',
  options: ExtractDocumentOptions,
): Promise<ExtractedDocumentResult> {
  const zip = await JSZip.loadAsync(bytes);
  const contentXml = await zip.file('content.xml')?.async('string');
  if (!contentXml) {
    throw new Error(`В файле ${format.toUpperCase()} не найден content.xml`);
  }

  if (format === 'ods') {
    const tables: Array<{ name: string; rows: string[][] }> = [];
    const maxRows = Math.max(10, Math.min(2000, options.maxRowsPerSheet ?? DEFAULT_MAX_ROWS_PER_SHEET));
    const tblRe = /<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g;
    let tm: RegExpExecArray | null;
    let idx = 1;
    while ((tm = tblRe.exec(contentXml)) !== null) {
      const nameM = tm[1].match(/table:name="([^"]+)"/);
      const name = decodeXmlEntities(nameM?.[1] || `Лист ${idx}`);
      idx += 1;
      const rows: string[][] = [];
      const rowRe = /<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/g;
      let rm: RegExpExecArray | null;
      while ((rm = rowRe.exec(tm[2])) !== null && rows.length < maxRows) {
        const cells: string[] = [];
        const cellRe = /<table:table-cell\b([^>]*)(?:\/>|>([\s\S]*?)<\/table:table-cell>)/g;
        let cm: RegExpExecArray | null;
        while ((cm = cellRe.exec(rm[1])) !== null) {
          const repeatM = cm[1].match(/table:number-columns-repeated="(\d+)"/);
          const repeat = Math.min(50, Math.max(1, Number(repeatM?.[1] || 1)));
          const val = cm[2] ? stripXmlTagsToText(cm[2]) : '';
          if (val === '' && repeat > 10) continue;
          for (let r = 0; r < repeat; r += 1) cells.push(val);
        }
        if (cells.some((c) => c.length > 0)) rows.push(cells);
      }
      tables.push({ name, rows });
    }
    const filterSheet = options.sheet?.trim().toLowerCase();
    const chosen = filterSheet ? tables.filter((t) => t.name.toLowerCase().includes(filterSheet)) : tables;
    const targets = chosen.length > 0 ? chosen : tables;
    const md = targets
      .map((t) => `## Лист: ${t.name}\n\n${renderMarkdownTable(t.rows) || '_(пустой лист)_'}`)
      .join('\n\n');
    const clipped = clipText(md, options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
    return {
      format,
      formatLabel: FORMAT_LABELS[format],
      text: clipped.text,
      summary: `ODS · ${tables.length} лист(ов)`,
      metadata: { sheetNames: tables.map((t) => t.name), truncated: clipped.truncated },
    };
  }

  if (format === 'odp') {
    const slides: string[] = [];
    const pageRe = /<draw:page\b([^>]*)>([\s\S]*?)<\/draw:page>/g;
    let pm: RegExpExecArray | null;
    let slideNum = 0;
    while ((pm = pageRe.exec(contentXml)) !== null) {
      slideNum += 1;
      const lines: string[] = [];
      const pRe = /<text:[ph]\b[^>]*>([\s\S]*?)<\/text:[ph]>/g;
      let lm: RegExpExecArray | null;
      while ((lm = pRe.exec(pm[2])) !== null) {
        const t = stripXmlTagsToText(lm[1]);
        if (t) lines.push(t);
      }
      slides.push(`## Слайд ${slideNum}\n\n${lines.map((l, idx) => (idx === 0 ? `**${l}**` : `- ${l}`)).join('\n')}`);
    }
    const pageFilter = parsePageRangeSet(options.pages, slides.length);
    const filtered = pageFilter ? slides.filter((_, idx) => pageFilter.has(idx + 1)) : slides;
    const clipped = clipText(filtered.join('\n\n'), options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
    return {
      format,
      formatLabel: FORMAT_LABELS[format],
      text: clipped.text,
      summary: `ODP · ${slides.length} слайд(ов)`,
      metadata: { slideCount: slides.length, truncated: clipped.truncated },
    };
  }

  // ODT
  const blocks: string[] = [];
  const blockRe = /<table:table\b[^>]*>[\s\S]*?<\/table:table>|<text:h\b([^>]*)>([\s\S]*?)<\/text:h>|<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(contentXml)) !== null) {
    if (bm[0].startsWith('<table:table')) {
      const rows: string[][] = [];
      const rowRe = /<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/g;
      let rm: RegExpExecArray | null;
      while ((rm = rowRe.exec(bm[0])) !== null) {
        const cells: string[] = [];
        const cellRe = /<table:table-cell\b[^>]*>([\s\S]*?)<\/table:table-cell>/g;
        let cm: RegExpExecArray | null;
        while ((cm = cellRe.exec(rm[1])) !== null) cells.push(stripXmlTagsToText(cm[1]));
        if (cells.length > 0) rows.push(cells);
      }
      const md = renderMarkdownTable(rows);
      if (md) blocks.push(md);
    } else if (bm[2] !== undefined) {
      const lvl = Math.min(3, Math.max(1, Number(bm[1]?.match(/text:outline-level="(\d+)"/)?.[1] || 1)));
      const t = stripXmlTagsToText(bm[2]);
      if (t) blocks.push(`${'#'.repeat(lvl)} ${t}`);
    } else if (bm[3] !== undefined) {
      const t = stripXmlTagsToText(bm[3]);
      if (t) blocks.push(t);
    }
  }
  const clipped = clipText(blocks.join('\n\n'), options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format,
    formatLabel: FORMAT_LABELS[format],
    text: clipped.text,
    summary: `ODT · ${blocks.length} блоков`,
    metadata: { truncated: clipped.truncated },
  };
}

async function extractEpub(bytes: Uint8Array, options: ExtractDocumentOptions): Promise<ExtractedDocumentResult> {
  const zip = await JSZip.loadAsync(bytes);
  let chapterPaths: string[] = [];
  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  const rootPath = containerXml?.match(/full-path="([^"]+)"/)?.[1];
  if (rootPath) {
    const opfXml = await zip.file(rootPath)?.async('string');
    if (opfXml) {
      const baseDir = rootPath.includes('/') ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
      const manifest = new Map<string, string>();
      const itemRe = /<item\b([^>]+)\/>/g;
      let im: RegExpExecArray | null;
      while ((im = itemRe.exec(opfXml)) !== null) {
        const id = im[1].match(/\bid="([^"]+)"/)?.[1];
        const href = im[1].match(/\bhref="([^"]+)"/)?.[1];
        if (id && href) manifest.set(id, `${baseDir}${decodeURIComponent(href)}`);
      }
      const spineRe = /<itemref\b[^>]*idref="([^"]+)"/g;
      let sm: RegExpExecArray | null;
      while ((sm = spineRe.exec(opfXml)) !== null) {
        const p = manifest.get(sm[1]);
        if (p) chapterPaths.push(p);
      }
    }
  }
  if (chapterPaths.length === 0) {
    chapterPaths = Object.keys(zip.files)
      .filter((k) => /\.(x?html|htm)$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  const pageFilter = parsePageRangeSet(options.pages, chapterPaths.length);
  const chapters: string[] = [];
  for (let i = 0; i < chapterPaths.length; i += 1) {
    if (pageFilter && !pageFilter.has(i + 1)) continue;
    const html = await zip.file(chapterPaths[i])?.async('string');
    if (!html) continue;
    const text = decodeXmlEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n\n## $1\n\n')
        .replace(/<(?:p|div|li|br|tr)[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ''),
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (text) chapters.push(text);
  }
  const clipped = clipText(chapters.join('\n\n---\n\n'), options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format: 'epub',
    formatLabel: FORMAT_LABELS.epub,
    text: clipped.text,
    summary: `EPUB · ${chapterPaths.length} глав(ы)`,
    metadata: { pageCount: chapterPaths.length, truncated: clipped.truncated },
  };
}

function decodeWin1251Byte(byte: number): string {
  if (byte < 0x80) return String.fromCharCode(byte);
  try {
    return new TextDecoder('windows-1251').decode(new Uint8Array([byte]));
  } catch {
    return String.fromCharCode(byte);
  }
}

function extractRtf(bytes: Uint8Array, options: ExtractDocumentOptions): ExtractedDocumentResult {
  const raw = new TextDecoder('latin1').decode(bytes);
  const skipDestinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'header',
    'footer',
    'xmlnstbl',
    'listtable',
    'listoverridetable',
    'rsidtbl',
  ]);
  const stack: Array<{ uc: number; skip: boolean }> = [{ uc: 1, skip: false }];
  let out = '';
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const top = stack[stack.length - 1];
    if (ch === '{') {
      stack.push({ uc: top.uc, skip: top.skip });
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (stack.length > 1) stack.pop();
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '\\') {
      const next = raw[i + 1];
      if (!next) break;
      if (next === '*' && stack.length > 1) {
        top.skip = true;
        i += 2;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (!top.skip) out += next;
        i += 2;
        continue;
      }
      if (next === '~') {
        if (!top.skip) out += ' ';
        i += 2;
        continue;
      }
      if (next === "'") {
        const hex = raw.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (!top.skip) out += decodeWin1251Byte(Number.parseInt(hex, 16));
          i += 4;
          continue;
        }
      }
      const ctrlMatch = raw.slice(i + 1).match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (ctrlMatch) {
        const word = ctrlMatch[1];
        const param = ctrlMatch[2] !== undefined ? Number.parseInt(ctrlMatch[2], 10) : undefined;
        i += 1 + ctrlMatch[0].length;
        if (skipDestinations.has(word)) {
          top.skip = true;
        } else if (word === 'uc' && param !== undefined) {
          top.uc = Math.max(0, param);
        } else if (word === 'u' && param !== undefined) {
          const code = param < 0 ? param + 65536 : param;
          if (!top.skip) out += String.fromCharCode(code);
          // Skip `uc` fallback characters
          let skipped = 0;
          while (skipped < top.uc && i < raw.length) {
            if (raw[i] === '\\' && raw[i + 1] === "'") {
              i += 4;
            } else {
              i += 1;
            }
            skipped += 1;
          }
        } else if (!top.skip) {
          if (word === 'par' || word === 'line' || word === 'row') out += '\n';
          else if (word === 'tab' || word === 'cell') out += '\t';
        }
        continue;
      }
      i += 2;
      continue;
    }
    if (!top.skip) out += ch;
    i += 1;
  }

  const cleaned = out.replace(/\n{3,}/g, '\n\n').trim();
  const clipped = clipText(cleaned || '(RTF-документ пуст)', options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format: 'rtf',
    formatLabel: FORMAT_LABELS.rtf,
    text: clipped.text,
    summary: `RTF · ${cleaned.length} симв.`,
    metadata: { truncated: clipped.truncated },
  };
}

function parseDelimitedRows(text: string, delimiter: ',' | '\t' | ';'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function extractCsvTsv(
  bytes: Uint8Array,
  format: 'csv' | 'tsv',
  options: ExtractDocumentOptions,
): ExtractedDocumentResult {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter: ',' | '\t' | ';' =
    format === 'tsv'
      ? '\t'
      : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
        ? ';'
        : ',';
  const allRows = parseDelimitedRows(text, delimiter);
  const maxRows = Math.max(10, Math.min(2000, options.maxRowsPerSheet ?? DEFAULT_MAX_ROWS_PER_SHEET));
  const shown = allRows.slice(0, maxRows);
  const md = renderMarkdownTable(shown);
  const suffix = allRows.length > maxRows ? `\n\n_(показано ${shown.length} из ${allRows.length} строк)_` : '';
  const clipped = clipText((md || text) + suffix, options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS);
  return {
    format,
    formatLabel: FORMAT_LABELS[format],
    text: clipped.text,
    summary: `${format.toUpperCase()} · ${allRows.length} строк`,
    metadata: { truncated: clipped.truncated },
  };
}

let pdfWorkerConfigured = false;

async function extractPdf(bytes: Uint8Array, options: ExtractDocumentOptions): Promise<ExtractedDocumentResult> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof window !== 'undefined' && !pdfWorkerConfigured && !pdfjs.GlobalWorkerOptions.workerSrc) {
    try {
      const workerUrlMod = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
      if (typeof workerUrlMod.default === 'string' && workerUrlMod.default) {
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
      }
      pdfWorkerConfigured = true;
    } catch {
      pdfWorkerConfigured = true;
    }
  }

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    disableFontFace: true,
  });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const pageFilter = parsePageRangeSet(options.pages, totalPages);
  const maxChars = Math.max(1000, Math.min(200_000, options.maxChars ?? DEFAULT_DOCUMENT_MAX_CHARS));

  const pagesOut: string[] = [];
  let collectedChars = 0;
  let nonEmptyChars = 0;

  try {
    for (let p = 1; p <= totalPages; p += 1) {
      if (pageFilter && !pageFilter.has(p)) continue;
      if (collectedChars > maxChars + 2000) break;
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;
      for (const item of textContent.items as Array<{ str?: string; hasEOL?: boolean; transform?: number[] }>) {
        const str = typeof item.str === 'string' ? item.str : '';
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5] ?? 0) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
        if (str) {
          currentLine += currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ` ${str}` : str;
        }
        if (item.hasEOL && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      const pageText = lines.join('\n').trim();
      nonEmptyChars += pageText.length;
      const block = `## Страница ${p}\n\n${pageText || '_(текстовый слой на странице отсутствует)_'}`;
      pagesOut.push(block);
      collectedChars += block.length;
    }
  } finally {
    const maybeDocDestroy = (pdfDoc as { destroy?: () => Promise<void> }).destroy;
    if (typeof maybeDocDestroy === 'function') {
      await maybeDocDestroy.call(pdfDoc).catch(() => {});
    }
    const maybeTaskDestroy = (loadingTask as { destroy?: () => Promise<void> }).destroy;
    if (typeof maybeTaskDestroy === 'function') {
      await maybeTaskDestroy.call(loadingTask).catch(() => {});
    }
  }

  const likelyScannedPdf = totalPages > 0 && nonEmptyChars < 24;
  let combined = pagesOut.join('\n\n');
  if (likelyScannedPdf) {
    combined +=
      '\n\n> Примечание: PDF почти не содержит текстового слоя — вероятно, это скан или набор изображений. Если нужна расшифровка скана, приложите скриншот страниц через OCR или используйте Vision/PDF-модель.';
  }
  const clipped = clipText(combined, maxChars);
  return {
    format: 'pdf',
    formatLabel: FORMAT_LABELS.pdf,
    text: clipped.text,
    summary: `PDF · ${totalPages} стр.${likelyScannedPdf ? ' (вероятно скан)' : ''}`,
    metadata: {
      pageCount: totalPages,
      likelyScannedPdf,
      truncated: clipped.truncated,
    },
  };
}

export async function extractDocumentContent(
  bytes: Uint8Array,
  fileName: string,
  options: ExtractDocumentOptions = {},
  mimeType = '',
): Promise<ExtractedDocumentResult> {
  if (bytes.byteLength > MAX_OFFICE_DOCUMENT_BYTES) {
    const mb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
    throw new Error(`Файл слишком большой для разбора (${mb} МБ > 24 МБ)`);
  }
  const format = detectOfficeDocumentFormat(fileName, mimeType);
  if (!format) {
    throw new Error(`Неподдерживаемый формат документа: ${fileName}`);
  }
  switch (format) {
    case 'pdf':
      return extractPdf(bytes, options);
    case 'docx':
      return extractDocx(bytes, options);
    case 'xlsx':
      return extractXlsx(bytes, options);
    case 'pptx':
      return extractPptx(bytes, options);
    case 'odt':
    case 'ods':
    case 'odp':
      return extractOpenDocument(bytes, format, options);
    case 'epub':
      return extractEpub(bytes, options);
    case 'rtf':
      return extractRtf(bytes, options);
    case 'csv':
    case 'tsv':
      return extractCsvTsv(bytes, format, options);
  }
}

// ---------------------------------------------------------------------------
// Markdown -> Structured sections / slides fallback (resilient for local LLMs)
// ---------------------------------------------------------------------------

export function parseMarkdownToDocumentSections(markdown: string): DocumentSectionSpec[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: DocumentSectionSpec[] = [];
  let current: DocumentSectionSpec = {};

  const pushCurrent = () => {
    if (
      current.heading ||
      (current.paragraphs && current.paragraphs.length > 0) ||
      (current.bullets && current.bullets.length > 0) ||
      current.table
    ) {
      sections.push(current);
      current = {};
    }
  };

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      pushCurrent();
      current = {
        heading: headingMatch[2].trim(),
        level: Math.min(3, headingMatch[1].length) as 1 | 2 | 3,
      };
      i += 1;
      continue;
    }

    // Markdown table
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      const parsePipeRow = (ln: string) =>
        ln
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parsePipeRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parsePipeRow(lines[i]));
        i += 1;
      }
      if (current.table) {
        pushCurrent();
      }
      current.table = { headers, rows };
      continue;
    }

    // Bullet / numbered list
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      if (!current.bullets) current.bullets = [];
      current.bullets.push(bulletMatch[1].trim());
      i += 1;
      continue;
    }

    // Paragraph
    if (!current.paragraphs) current.paragraphs = [];
    current.paragraphs.push(trimmed);
    i += 1;
  }
  pushCurrent();
  return sections;
}

export function parseMarkdownToSlides(markdown: string, fallbackTitle?: string): DocumentSlideSpec[] {
  const rawChunks = markdown
    .replace(/\r\n/g, '\n')
    .split(/\n---+\n|(?=^##\s+)/m)
    .map((c) => c.trim())
    .filter(Boolean);

  const slides: DocumentSlideSpec[] = [];
  for (const chunk of rawChunks) {
    const parsed = parseMarkdownToDocumentSections(chunk);
    if (parsed.length === 0) continue;
    const first = parsed[0];
    const title = first.heading || fallbackTitle || `Слайд ${slides.length + 1}`;
    const bullets: string[] = [];
    let table: DocumentTableSpec | undefined;
    for (const sec of parsed) {
      if (sec !== first && sec.heading) bullets.push(sec.heading);
      if (sec.paragraphs) bullets.push(...sec.paragraphs);
      if (sec.bullets) bullets.push(...sec.bullets);
      if (!table && sec.table) table = sec.table;
    }
    slides.push({ title, bullets: bullets.length > 0 ? bullets : undefined, table });
  }
  return slides;
}

// ---------------------------------------------------------------------------
// Generators (DOCX, XLSX, PPTX, PDF, CSV)
// ---------------------------------------------------------------------------

function normalizeFileName(rawName: string | undefined, title: string | undefined, format: GeneratableDocumentFormat): string {
  const ext = `.${format}`;
  const baseRaw = (rawName || title || `document-${Date.now()}`).trim();
  const leaf = baseRaw.split(/[\\/]/).pop() || 'document';
  const safe = leaf.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim() || 'document';
  if (safe.toLowerCase().endsWith(ext)) return safe;
  return `${safe.replace(/\.(docx|xlsx|pptx|pdf|csv|md|txt)$/i, '')}${ext}`;
}

export interface InlineRichTextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** 6-char uppercase RGB hex without '#', e.g. "DC2626". */
  color?: string;
  /** 6-char uppercase RGB hex without '#', e.g. "FEF08A". */
  background?: string;
  /** Explicitly clear run background (<w:shd> and <w:highlight>). */
  clearBackground?: boolean;
  /** Font size in points (e.g. 12). */
  fontSizePt?: number;
  /** Font family name (e.g. "Roboto", "Calibri", "Arial"). */
  fontFamily?: string;
}

export function sanitizeOfficeFontFamily(input?: string | null): string | undefined {
  if (!input) return undefined;
  const first = String(input)
    .split(',')[0]
    .replace(/['"`<>\\/\x00-\x1f]/g, '')
    .trim();
  if (!first || first.length > 80) return undefined;
  return first;
}

const DOCX_HIGHLIGHT_PALETTE: Array<{ name: string; r: number; g: number; b: number }> = [
  { name: 'red', r: 255, g: 0, b: 0 },
  { name: 'yellow', r: 255, g: 255, b: 0 },
  { name: 'green', r: 0, g: 255, b: 0 },
  { name: 'cyan', r: 0, g: 255, b: 255 },
  { name: 'magenta', r: 255, g: 0, b: 255 },
  { name: 'blue', r: 0, g: 0, b: 255 },
  { name: 'darkRed', r: 128, g: 0, b: 0 },
  { name: 'darkGreen', r: 0, g: 128, b: 0 },
  { name: 'darkBlue', r: 0, g: 0, b: 128 },
  { name: 'darkCyan', r: 0, g: 128, b: 128 },
  { name: 'darkMagenta', r: 128, g: 0, b: 128 },
  { name: 'darkYellow', r: 128, g: 128, b: 0 },
  { name: 'darkGray', r: 128, g: 128, b: 128 },
  { name: 'lightGray', r: 192, g: 192, b: 192 },
  { name: 'black', r: 0, g: 0, b: 0 },
  { name: 'white', r: 255, g: 255, b: 255 },
];

/**
 * Maps a 6-digit RGB hex color to the closest Word OOXML ST_HighlightColor value
 * (so highlights render consistently in Word, LibreOffice, Google Docs, and viewers).
 */
export function resolveDocxHighlightName(hex?: string | null): string | undefined {
  if (!hex) return undefined;
  const clean = hex.replace(/^#/, '').toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(clean)) return undefined;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Keep very soft pastel tints (like #FEE2E2 or #FEF08A) mapped cleanly only when close
  let best: { name: string; dist: number } | null = null;
  for (const p of DOCX_HIGHLIGHT_PALETTE) {
    const dr = r - p.r;
    const dg = g - p.g;
    const db = b - p.b;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (!best || dist < best.dist) {
      best = { name: p.name, dist };
    }
  }
  // Common Tailwind reds/yellows/greens fall well within distance 110
  if (best && best.dist <= 110) return best.name;
  // Soft yellow highlight fallback for #FEF08A / #FEF9C3
  if (r >= 240 && g >= 225 && b >= 120 && b <= 210) return 'yellow';
  return undefined;
}

const DOCX_RPR_ORDER: Record<string, number> = {
  'w:rStyle': 1,
  'w:rFonts': 2,
  'w:b': 3,
  'w:bCs': 4,
  'w:i': 5,
  'w:iCs': 6,
  'w:caps': 7,
  'w:smallCaps': 8,
  'w:strike': 9,
  'w:dstrike': 10,
  'w:outline': 11,
  'w:shadow': 12,
  'w:emboss': 13,
  'w:imprint': 14,
  'w:noProof': 15,
  'w:snapToGrid': 16,
  'w:vanish': 17,
  'w:webHidden': 18,
  'w:color': 19,
  'w:spacing': 20,
  'w:w': 21,
  'w:kern': 22,
  'w:position': 23,
  'w:sz': 24,
  'w:szCs': 25,
  'w:highlight': 26,
  'w:u': 27,
  'w:effect': 28,
  'w:bdr': 29,
  'w:shd': 30,
  'w:fitText': 31,
  'w:vertAlign': 32,
  'w:rtl': 33,
  'w:cs': 34,
  'w:em': 35,
  'w:lang': 36,
  'w:eastAsianLayout': 37,
  'w:specVanish': 38,
  'w:oMath': 39,
};

/**
 * Splits direct child XML elements of <w:rPr> and sorts them into valid
 * ECMA-376 CT_RPr schema order so Word and LibreOffice never ignore out-of-order properties.
 */
export function orderDocxRPrInnerXml(innerXml: string): string {
  const children: Array<{ tag: string; raw: string; idx: number }> = [];
  const childRe = /<(w:[a-zA-Z]+)(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/\1>)/g;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = childRe.exec(innerXml)) !== null) {
    children.push({ tag: m[1], raw: m[0], idx });
    idx += 1;
  }
  if (children.length === 0) return innerXml.trim();
  children.sort((a, b) => {
    const oa = DOCX_RPR_ORDER[a.tag] ?? 100;
    const ob = DOCX_RPR_ORDER[b.tag] ?? 100;
    return oa !== ob ? oa - ob : a.idx - b.idx;
  });
  return children.map((c) => c.raw).join('');
}

export interface InlineRichRun {
  text: string;
  style: InlineRichTextStyle;
}

const CSS_NAMED_OFFICE_COLORS: Record<string, string> = {
  red: 'DC2626',
  crimson: 'DC143C',
  darkred: '991B1B',
  firebrick: 'B22222',
  tomato: 'EF4444',
  coral: 'F97316',
  orange: 'EA580C',
  darkorange: 'C2410C',
  amber: 'D97706',
  gold: 'CA8A04',
  yellow: 'EAB308',
  lime: '65A30D',
  green: '16A34A',
  darkgreen: '166534',
  emerald: '059669',
  teal: '0D9488',
  cyan: '0891B2',
  sky: '0284C7',
  blue: '2563EB',
  darkblue: '1E3A8A',
  navy: '1E3A8A',
  indigo: '4F46E5',
  purple: '7C3AED',
  violet: '7C3AED',
  magenta: 'C026D3',
  pink: 'DB2777',
  brown: '78350F',
  gray: '64748B',
  grey: '64748B',
  darkgray: '334155',
  darkgrey: '334155',
  lightgray: 'CBD5E1',
  lightgrey: 'CBD5E1',
  silver: '94A3B8',
  black: '0F172A',
  white: 'FFFFFF',
};

export function normalizeOfficeColorHex(input?: string | null): string | undefined {
  if (!input) return undefined;
  const raw = String(input).trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'transparent' || raw === 'inherit' || raw === 'auto') {
    return undefined;
  }
  if (CSS_NAMED_OFFICE_COLORS[raw]) {
    return CSS_NAMED_OFFICE_COLORS[raw];
  }
  const hex6 = raw.match(/^#?([0-9a-f]{6})$/);
  if (hex6) return hex6[1].toUpperCase();
  const hex3 = raw.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (hex3) {
    return `${hex3[1]}${hex3[1]}${hex3[2]}${hex3[2]}${hex3[3]}${hex3[3]}`.toUpperCase();
  }
  const rgb = raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (rgb) {
    const toHex = (v: string) =>
      Math.max(0, Math.min(255, Number(v) || 0))
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
    return `${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  return undefined;
}

function parseCssStyleAttrToRichStyle(styleAttr: string): InlineRichTextStyle {
  const out: InlineRichTextStyle = {};
  const decls = styleAttr.split(';');
  for (const decl of decls) {
    const colon = decl.indexOf(':');
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!val) continue;
    if (prop === 'color') {
      const hex = normalizeOfficeColorHex(val);
      if (hex) out.color = hex;
    } else if (prop === 'background' || prop === 'background-color') {
      const hex = normalizeOfficeColorHex(val);
      if (hex) out.background = hex;
    } else if (prop === 'font-weight') {
      if (/bold|[6-9]00/i.test(val)) out.bold = true;
      else if (/normal|[1-5]00/i.test(val)) out.bold = false;
    } else if (prop === 'font-style') {
      if (/italic|oblique/i.test(val)) out.italic = true;
      else if (/normal/i.test(val)) out.italic = false;
    } else if (prop === 'text-decoration' || prop === 'text-decoration-line') {
      if (/none/i.test(val)) {
        out.underline = false;
        out.strike = false;
      }
      if (/underline/i.test(val)) out.underline = true;
      if (/line-through/i.test(val)) out.strike = true;
    } else if (prop === 'font-family') {
      const ff = sanitizeOfficeFontFamily(val);
      if (ff) out.fontFamily = ff;
    } else if (prop === 'font-size') {
      const pt = val.match(/^(\d+(?:\.\d+)?)\s*pt$/i);
      const px = val.match(/^(\d+(?:\.\d+)?)\s*px$/i);
      if (pt) out.fontSizePt = Number(pt[1]);
      else if (px) out.fontSizePt = Math.round(Number(px[1]) * 0.75 * 2) / 2;
    }
  }
  return out;
}

function parseMarkdownInlineLeaf(text: string, baseStyle: InlineRichTextStyle): InlineRichRun[] {
  if (!text) return [];
  const tokenRe = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*\n]+\*)/g;
  const out: InlineRichRun[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > lastIdx) {
      out.push({ text: text.slice(lastIdx, m.index), style: { ...baseStyle } });
    }
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      out.push(...parseMarkdownInlineLeaf(tok.slice(2, -2), { ...baseStyle, bold: true }));
    } else if (tok.startsWith('~~') && tok.endsWith('~~') && tok.length > 4) {
      out.push(...parseMarkdownInlineLeaf(tok.slice(2, -2), { ...baseStyle, strike: true }));
    } else if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      out.push({
        text: tok.slice(1, -1),
        style: { ...baseStyle, code: true, background: baseStyle.background ?? 'F1F5F9' },
      });
    } else if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      out.push(...parseMarkdownInlineLeaf(tok.slice(1, -1), { ...baseStyle, italic: true }));
    } else {
      out.push({ text: tok, style: { ...baseStyle } });
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < text.length) {
    out.push({ text: text.slice(lastIdx), style: { ...baseStyle } });
  }
  return out;
}

/**
 * Parses both Markdown inline syntax (**bold**, *italic*, ~~strike~~, `code`) and
 * common HTML styling tags (<span style="color:red">, <font color="...">, <mark>, <b>, <i>, <u>, <s>, <code>, <br/>)
 * into clean rich runs so DOCX/PDF/PPTX generators render true native styling instead of raw HTML tags.
 */
export function parseInlineRichRuns(
  input: string,
  baseStyle: InlineRichTextStyle = {},
): InlineRichRun[] {
  const source = String(input ?? '').replace(/<br\s*\/?>/gi, '\n');
  if (!source) return [];

  const htmlTagRe =
    /<(span|font|mark|b|strong|i|em|u|s|del|code)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const out: InlineRichRun[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = htmlTagRe.exec(source)) !== null) {
    if (m.index > lastIdx) {
      out.push(...parseMarkdownInlineLeaf(source.slice(lastIdx, m.index), baseStyle));
    }
    const tag = m[1].toLowerCase();
    const attrs = m[2] ?? '';
    const inner = m[3] ?? '';
    const nextStyle: InlineRichTextStyle = { ...baseStyle };

    if (tag === 'b' || tag === 'strong') nextStyle.bold = true;
    else if (tag === 'i' || tag === 'em') nextStyle.italic = true;
    else if (tag === 'u') nextStyle.underline = true;
    else if (tag === 's' || tag === 'del') nextStyle.strike = true;
    else if (tag === 'code') {
      nextStyle.code = true;
      nextStyle.background = nextStyle.background ?? 'F1F5F9';
    } else if (tag === 'mark') {
      nextStyle.background = 'FEF08A';
    } else if (tag === 'font') {
      const colAttr = attrs.match(/\bcolor\s*=\s*["']?([^"'\s>]+)["']?/i)?.[1];
      const hex = normalizeOfficeColorHex(colAttr);
      if (hex) nextStyle.color = hex;
      const faceAttr = attrs.match(/\bface\s*=\s*["']([^"']+)["']/i)?.[1];
      const ff = sanitizeOfficeFontFamily(faceAttr);
      if (ff) nextStyle.fontFamily = ff;
    }

    const styleAttr = attrs.match(/\bstyle\s*=\s*["']([^"']*)["']/i)?.[1];
    if (styleAttr) {
      Object.assign(nextStyle, parseCssStyleAttrToRichStyle(styleAttr));
    }
    if (tag === 'mark' && !nextStyle.background) {
      nextStyle.background = 'FEF08A';
    }

    out.push(...parseInlineRichRuns(inner, nextStyle));
    lastIdx = m.index + m[0].length;
  }

  if (lastIdx < source.length) {
    out.push(...parseMarkdownInlineLeaf(source.slice(lastIdx), baseStyle));
  }
  return out;
}

export function buildDocxRPrXmlFromStyle(style: InlineRichTextStyle): string {
  const parts: string[] = [];
  const safeFont = sanitizeOfficeFontFamily(style.fontFamily ?? (style.code ? 'Consolas' : undefined));
  if (safeFont) {
    const escapedFont = escapeXml(safeFont);
    parts.push(
      `<w:rFonts w:ascii="${escapedFont}" w:hAnsi="${escapedFont}" w:cs="${escapedFont}" w:eastAsia="${escapedFont}"/>`,
    );
  }
  if (style.bold === true) parts.push('<w:b/><w:bCs/>');
  else if (style.bold === false) parts.push('<w:b w:val="0"/><w:bCs w:val="0"/>');
  if (style.italic === true) parts.push('<w:i/><w:iCs/>');
  else if (style.italic === false) parts.push('<w:i w:val="0"/><w:iCs w:val="0"/>');
  if (style.strike === true) parts.push('<w:strike/>');
  else if (style.strike === false) parts.push('<w:strike w:val="0"/>');
  if (style.color) parts.push(`<w:color w:val="${style.color}"/>`);
  if (style.fontSizePt && Number.isFinite(style.fontSizePt) && style.fontSizePt > 0) {
    const halfPts = Math.round(style.fontSizePt * 2);
    parts.push(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
  }
  if (style.background && !style.clearBackground) {
    const hlName = resolveDocxHighlightName(style.background);
    if (hlName) {
      parts.push(`<w:highlight w:val="${hlName}"/>`);
    }
  }
  if (style.underline === true) parts.push('<w:u w:val="single"/>');
  else if (style.underline === false) parts.push('<w:u w:val="none"/>');
  if (style.background && !style.clearBackground) {
    parts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${style.background}"/>`);
  }
  return parts.length > 0 ? `<w:rPr>${orderDocxRPrInnerXml(parts.join(''))}</w:rPr>` : '';
}

export function renderDocxRunsXml(text: string, baseStyle: InlineRichTextStyle = {}): string {
  const runs = parseInlineRichRuns(text, baseStyle);
  if (runs.length === 0) {
    const rPr = buildDocxRPrXmlFromStyle(baseStyle);
    return `<w:r>${rPr}<w:t xml:space="preserve"></w:t></w:r>`;
  }
  return runs
    .map((run) => {
      const rPr = buildDocxRPrXmlFromStyle(run.style);
      const lines = run.text.split('\n');
      return lines
        .map((line, idx) => {
          const br = idx > 0 ? '<w:br/>' : '';
          return `<w:r>${rPr}${br}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
        })
        .join('');
    })
    .join('');
}

function renderPdfMakeRichText(text: string): unknown {
  const runs = parseInlineRichRuns(text);
  if (runs.length === 0) return '';
  const hasAnyStyle = runs.some(
    (r) =>
      r.style.bold ||
      r.style.italic ||
      r.style.underline ||
      r.style.strike ||
      r.style.color ||
      r.style.background ||
      r.style.fontSizePt,
  );
  if (!hasAnyStyle && runs.length === 1) {
    return runs[0].text;
  }
  return runs.map((r) => {
    const seg: Record<string, unknown> = { text: r.text };
    if (r.style.bold) seg.bold = true;
    if (r.style.italic) seg.italics = true;
    if (r.style.underline) seg.decoration = 'underline';
    else if (r.style.strike) seg.decoration = 'lineThrough';
    if (r.style.color) seg.color = `#${r.style.color}`;
    if (r.style.background) seg.background = `#${r.style.background}`;
    if (r.style.fontSizePt) seg.fontSize = r.style.fontSizePt;
    return seg;
  });
}

function buildDocxTableXml(table: DocumentTableSpec): string {
  const allRows: Array<{ cells: string[]; isHeader: boolean }> = [];
  if (table.headers && table.headers.length > 0) {
    allRows.push({ cells: table.headers.map((h) => String(h ?? '')), isHeader: true });
  }
  for (const r of table.rows ?? []) {
    allRows.push({ cells: r.map((c) => (c === null || c === undefined ? '' : String(c))), isHeader: false });
  }
  if (allRows.length === 0) return '';
  const colCount = Math.max(1, ...allRows.map((r) => r.cells.length));
  const cellWidth = Math.max(1200, Math.floor(9200 / colCount));

  const rowsXml = allRows
    .map((row) => {
      const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
        const val = row.cells[cIdx] ?? '';
        const shd = row.isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/>' : '';
        const runXml = row.isHeader
          ? `<w:r><w:rPr><w:b/><w:color w:val="0F172A"/></w:rPr><w:t xml:space="preserve">${escapeXml(val)}</w:t></w:r>`
          : renderDocxRunsXml(val);
        return `<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${runXml}</w:p></w:tc>`;
      }).join('');
      return `<w:tr>${cellsXml}</w:tr>`;
    })
    .join('');

  return `<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
}

async function generateDocxBytes(spec: DocumentGenerationSpec): Promise<{ bytes: Uint8Array; summary: string }> {
  const sections =
    spec.sections && spec.sections.length > 0
      ? spec.sections
      : spec.markdown
        ? parseMarkdownToDocumentSections(spec.markdown)
        : [{ heading: spec.title || 'Документ', level: 1 as const, paragraphs: [''] }];

  const bodyParts: string[] = [];
  if (spec.title && (!sections[0]?.heading || sections[0].heading !== spec.title)) {
    bodyParts.push(
      `<w:p><w:pPr><w:pStyle w:val="Title"/><w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="0F172A"/></w:rPr><w:t xml:space="preserve">${escapeXml(spec.title)}</w:t></w:r></w:p>`,
    );
  }
  if (spec.subtitle) {
    bodyParts.push(
      `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:color w:val="475569"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${escapeXml(spec.subtitle)}</w:t></w:r></w:p>`,
    );
  }

  for (const sec of sections) {
    if (sec.heading) {
      const level = sec.level ?? 2;
      const styleId = level === 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3';
      const fontSizePt = level === 1 ? 16 : level === 2 ? 13 : 11.5;
      bodyParts.push(
        `<w:p><w:pPr><w:pStyle w:val="${styleId}"/><w:spacing w:before="220" w:after="100"/></w:pPr>${renderDocxRunsXml(sec.heading, { bold: true, fontSizePt, color: '0F172A' })}</w:p>`,
      );
    }
    for (const para of sec.paragraphs ?? []) {
      if (!para.trim()) continue;
      bodyParts.push(
        `<w:p><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>${renderDocxRunsXml(para)}</w:p>`,
      );
    }
    for (const bullet of sec.bullets ?? []) {
      if (!bullet.trim()) continue;
      bodyParts.push(
        `<w:p><w:pPr><w:ind w:left="360" w:hanging="180"/><w:spacing w:after="80"/></w:pPr><w:r><w:t xml:space="preserve">• </w:t></w:r>${renderDocxRunsXml(bullet)}</w:p>`,
      );
    }
    if (sec.table) {
      const tblXml = buildDocxTableXml(sec.table);
      if (tblXml) {
        bodyParts.push(tblXml);
        bodyParts.push('<w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>');
      }
    }
  }

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:color w:val="1E293B"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`,
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`,
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, summary: `Word (DOCX) · ${sections.length} разд.` };
}

function sanitizeExcelSheetName(name: string, index: number, used: Set<string>): string {
  const clean = (name || `Лист ${index + 1}`)
    .replace(/[\[\]:*?/\\]/g, ' ')
    .trim()
    .slice(0, 31) || `Лист ${index + 1}`;
  let candidate = clean;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${n}`;
    candidate = `${clean.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

async function generateXlsxBytes(spec: DocumentGenerationSpec): Promise<{ bytes: Uint8Array; summary: string }> {
  let sheets = spec.sheets && spec.sheets.length > 0 ? spec.sheets : [];
  if (sheets.length === 0 && spec.sections && spec.sections.some((s) => s.table)) {
    sheets = spec.sections
      .filter((s) => s.table)
      .map((s, idx) => ({
        name: s.heading || `Таблица ${idx + 1}`,
        headers: s.table?.headers,
        rows: s.table?.rows ?? [],
      }));
  }
  if (sheets.length === 0 && spec.markdown) {
    const parsed = parseMarkdownToDocumentSections(spec.markdown);
    sheets = parsed
      .filter((s) => s.table)
      .map((s, idx) => ({
        name: s.heading || `Таблица ${idx + 1}`,
        headers: s.table?.headers,
        rows: s.table?.rows ?? [],
      }));
  }
  if (sheets.length === 0) {
    sheets = [{ name: spec.title || 'Лист 1', headers: ['Значение'], rows: [['']] }];
  }

  const sharedStrings: string[] = [];
  const sharedMap = new Map<string, number>();
  const internString = (str: string): number => {
    const existing = sharedMap.get(str);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    sharedMap.set(str, idx);
    return idx;
  };

  const zip = new JSZip();
  const usedNames = new Set<string>();
  const sheetEntries: Array<{ name: string; relId: string; sheetId: number; path: string }> = [];
  let totalRows = 0;

  sheets.forEach((sheet, idx) => {
    const safeName = sanitizeExcelSheetName(sheet.name, idx, usedNames);
    const sheetId = idx + 1;
    const relId = `rId${sheetId}`;
    const path = `xl/worksheets/sheet${sheetId}.xml`;
    sheetEntries.push({ name: safeName, relId, sheetId, path });

    const allRows: Array<{ values: Array<string | number | boolean | null | undefined>; isHeader: boolean }> = [];
    if (sheet.headers && sheet.headers.length > 0) {
      allRows.push({ values: sheet.headers, isHeader: true });
    }
    for (const r of sheet.rows ?? []) {
      allRows.push({ values: r, isHeader: false });
    }
    totalRows += allRows.length;

    const colWidths: number[] = [];
    const rowsXml = allRows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row.values
          .map((val, cIdx) => {
            const ref = `${indexToColumnLetters(cIdx)}${rowNum}`;
            const styleAttr = row.isHeader ? ' s="1"' : '';
            const strLen = val === null || val === undefined ? 0 : String(val).length;
            colWidths[cIdx] = Math.min(48, Math.max(colWidths[cIdx] ?? 10, strLen + 3));

            if (val === null || val === undefined || val === '') {
              return `<c r="${ref}"${styleAttr}/>`;
            }
            if (typeof val === 'number' && Number.isFinite(val)) {
              return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
            }
            if (typeof val === 'boolean') {
              return `<c r="${ref}" t="b"${styleAttr}><v>${val ? 1 : 0}</v></c>`;
            }
            const text = String(val);
            if (!row.isHeader && text.startsWith('=') && text.length > 1) {
              return `<c r="${ref}"${styleAttr}><f>${escapeXml(text.slice(1))}</f></c>`;
            }
            const sIdx = internString(text);
            return `<c r="${ref}" t="s"${styleAttr}><v>${sIdx}</v></c>`;
          })
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    const colsXml =
      colWidths.length > 0
        ? `<cols>${colWidths
            .map((w, cIdx) => `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${w}" customWidth="1"/>`)
            .join('')}</cols>`
        : '';

    zip.file(
      path,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`,
    );
  });

  const sheetOverrides = sheetEntries
    .map(
      (s) =>
        `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  ${sheetOverrides}
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetEntries.map((s) => `<sheet name="${escapeXml(s.name)}" sheetId="${s.sheetId}" r:id="${s.relId}"/>`).join('\n    ')}
  </sheets>
</workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetEntries.map((s) => `<Relationship Id="${s.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.sheetId}.xml"/>`).join('\n  ')}
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdShared" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`,
  );
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`,
  );
  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')}
</sst>`,
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, summary: `Excel (XLSX) · ${sheetEntries.length} лист(ов), ${totalRows} строк` };
}

function buildPptxTableXml(table: DocumentTableSpec): string {
  const allRows: Array<{ cells: string[]; isHeader: boolean }> = [];
  if (table.headers && table.headers.length > 0) {
    allRows.push({ cells: table.headers.map((h) => String(h ?? '')), isHeader: true });
  }
  for (const r of table.rows ?? []) {
    allRows.push({ cells: r.map((c) => (c === null || c === undefined ? '' : String(c))), isHeader: false });
  }
  if (allRows.length === 0) return '';
  const colCount = Math.max(1, ...allRows.map((r) => r.cells.length));
  const totalWidth = 10900000;
  const colWidth = Math.floor(totalWidth / colCount);
  const gridCols = Array.from({ length: colCount }, () => `<a:gridCol w="${colWidth}"/>`).join('');

  const rowsXml = allRows
    .map((row) => {
      const cellsXml = Array.from({ length: colCount }, (_, idx) => {
        const text = row.cells[idx] ?? '';
        const fill = row.isHeader ? '0F172A' : 'F8FAFC';
        const color = row.isHeader ? 'FFFFFF' : '1E293B';
        const bold = row.isHeader ? ' b="1"' : '';
        return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU" sz="1400"${bold}><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
      }).join('');
      return `<a:tr h="420000">${cellsXml}</a:tr>`;
    })
    .join('');

  return `<p:graphicFrame>
  <p:nvGraphicFramePr><p:cNvPr id="5" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
  <p:xfrm><a:off x="640000" y="1850000"/><a:ext cx="${totalWidth}" cy="4200000"/></p:xfrm>
  <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${gridCols}</a:tblGrid>${rowsXml}</a:tbl></a:graphicData></a:graphic>
</p:graphicFrame>`;
}

async function generatePptxBytes(spec: DocumentGenerationSpec): Promise<{ bytes: Uint8Array; summary: string }> {
  let slides = spec.slides && spec.slides.length > 0 ? spec.slides : [];
  if (slides.length === 0 && spec.markdown) {
    slides = parseMarkdownToSlides(spec.markdown, spec.title);
  }
  if (slides.length === 0 && spec.sections && spec.sections.length > 0) {
    slides = spec.sections.map((s, idx) => ({
      title: s.heading || spec.title || `Слайд ${idx + 1}`,
      bullets: [...(s.paragraphs ?? []), ...(s.bullets ?? [])],
      table: s.table,
    }));
  }
  if (slides.length === 0) {
    slides = [{ title: spec.title || 'Презентация', subtitle: spec.subtitle || '' }];
  }

  const zip = new JSZip();
  const contentTypeOverrides: string[] = [];
  const presRels: string[] = [];
  const sldIdList: string[] = [];

  slides.forEach((slide, idx) => {
    const n = idx + 1;
    const relId = `rIdSlide${n}`;
    const sldId = 256 + idx;
    presRels.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`,
    );
    sldIdList.push(`<p:sldId id="${sldId}" r:id="${relId}"/>`);
    contentTypeOverrides.push(
      `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    );

    const hasBullets = Boolean(slide.bullets && slide.bullets.length > 0);
    const hasTable = Boolean(slide.table);
    const isCover = idx === 0 && !hasBullets && !hasTable;

    const bulletParas = (slide.bullets ?? [])
      .map(
        (b) =>
          `<a:p><a:pPr marL="285750" indent="-228600"><a:spcAft><a:spcPts val="1000"/></a:spcAft></a:pPr><a:r><a:rPr lang="ru-RU" sz="1900"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>• ${escapeXml(b)}</a:t></a:r></a:p>`,
      )
      .join('');

    const bodyShape = hasBullets
      ? `<p:sp>
      <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="640000" y="1700000"/><a:ext cx="10900000" cy="4600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${bulletParas}</p:txBody>
    </p:sp>`
      : slide.subtitle
        ? `<p:sp>
      <p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="640000" y="${isCover ? 3450000 : 1750000}"/><a:ext cx="10900000" cy="1400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU" sz="2200"><a:solidFill><a:srgbClr val="475569"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.subtitle)}</a:t></a:r></a:p></p:txBody>
    </p:sp>`
        : '';

    const tableFrame = hasTable && slide.table ? buildPptxTableXml(slide.table) : '';

    zip.file(
      `ppt/slides/slide${n}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="640000" y="${isCover ? 2100000 : 480000}"/><a:ext cx="10900000" cy="1050000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU" sz="${isCover ? 3800 : 2800}" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      ${bodyShape}
      ${tableFrame}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`,
    );

    const slideRelItems = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
    ];

    if (slide.notes?.trim()) {
      contentTypeOverrides.push(
        `<Override PartName="/ppt/notesSlides/notesSlide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`,
      );
      slideRelItems.push(
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`,
      );
      zip.file(
        `ppt/notesSlides/notesSlide${n}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr/>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU" sz="1200"/><a:t>${escapeXml(slide.notes.trim())}</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>`,
      );
    }

    zip.file(
      `ppt/slides/_rels/slide${n}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRelItems.join('\n  ')}
</Relationships>`,
    );
  });

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${contentTypeOverrides.join('\n  ')}
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIdList.join('')}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  ${presRels.join('\n  ')}
</Relationships>`,
  );
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`,
  );
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
  );
  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`,
  );
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
  );
  zip.file(
    'ppt/theme/theme1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="mwai">
  <a:themeElements>
    <a:clrScheme name="mwai"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2><a:accent1><a:srgbClr val="0EA5E9"/></a:accent1><a:accent2><a:srgbClr val="0D9488"/></a:accent2><a:accent3><a:srgbClr val="6366F1"/></a:accent3><a:accent4><a:srgbClr val="F59E0B"/></a:accent4><a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="10B981"/></a:accent6><a:hlink><a:srgbClr val="0284C7"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>
    <a:fontScheme name="mwai"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="mwai"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`,
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, summary: `PowerPoint (PPTX) · ${slides.length} слайд(ов)` };
}

async function generatePdfBytes(spec: DocumentGenerationSpec): Promise<{ bytes: Uint8Array; summary: string }> {
  const sections =
    spec.sections && spec.sections.length > 0
      ? spec.sections
      : spec.markdown
        ? parseMarkdownToDocumentSections(spec.markdown)
        : spec.slides && spec.slides.length > 0
          ? spec.slides.map((sl) => ({
              heading: sl.title,
              level: 2 as const,
              paragraphs: sl.subtitle ? [sl.subtitle] : undefined,
              bullets: sl.bullets,
              table: sl.table,
            }))
          : [{ heading: spec.title || 'Документ', level: 1 as const, paragraphs: [''] }];

  const pdfMakeMod = await import('pdfmake/build/pdfmake.js');
  const pdfFontsMod = await import('pdfmake/build/vfs_fonts.js');
  const pdfMake = (pdfMakeMod as unknown as { default?: Record<string, unknown> }).default ?? (pdfMakeMod as unknown as Record<string, unknown>);
  const vfsObj = (pdfFontsMod as unknown as { default?: Record<string, unknown> }).default ?? (pdfFontsMod as unknown as Record<string, unknown>);

  if (typeof pdfMake.addVirtualFileSystem === 'function') {
    (pdfMake.addVirtualFileSystem as (v: unknown) => void)(vfsObj);
  } else {
    const maybeNested = vfsObj as { pdfMake?: { vfs?: unknown }; vfs?: unknown };
    pdfMake.vfs = maybeNested.pdfMake?.vfs ?? maybeNested.vfs ?? vfsObj;
  }

  const content: unknown[] = [];
  if (spec.title && (!sections[0]?.heading || sections[0].heading !== spec.title)) {
    content.push({ text: spec.title, style: 'docTitle', margin: [0, 0, 0, 6] });
  }
  if (spec.subtitle) {
    content.push({ text: spec.subtitle, style: 'docSubtitle', margin: [0, 0, 0, 14] });
  }

  for (const sec of sections) {
    if (sec.heading) {
      const level = sec.level ?? 2;
      content.push({
        text: renderPdfMakeRichText(sec.heading),
        style: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3',
        margin: [0, 12, 0, 6],
      });
    }
    for (const para of sec.paragraphs ?? []) {
      if (!para.trim()) continue;
      content.push({ text: renderPdfMakeRichText(para), margin: [0, 0, 0, 6], lineHeight: 1.3 });
    }
    if (sec.bullets && sec.bullets.length > 0) {
      content.push({
        ul: sec.bullets
          .filter((b) => b.trim().length > 0)
          .map((b) => ({ text: renderPdfMakeRichText(b) })),
        margin: [0, 2, 0, 8],
        lineHeight: 1.25,
      });
    }
    if (sec.table) {
      const body: unknown[][] = [];
      const colCount = Math.max(
        1,
        sec.table.headers?.length ?? 0,
        ...(sec.table.rows ?? []).map((r) => r.length),
      );
      if (sec.table.headers && sec.table.headers.length > 0) {
        const hdr = Array.from({ length: colCount }, (_, i) => ({
          text: renderPdfMakeRichText(String(sec.table?.headers?.[i] ?? '')),
          bold: true,
          fillColor: '#E2E8F0',
          color: '#0F172A',
        }));
        body.push(hdr);
      }
      for (const r of sec.table.rows ?? []) {
        body.push(
          Array.from({ length: colCount }, (_, i) => {
            const v = r[i];
            return v === null || v === undefined ? '' : { text: renderPdfMakeRichText(String(v)) };
          }),
        );
      }
      if (body.length > 0) {
        content.push({
          table: {
            headerRows: sec.table.headers && sec.table.headers.length > 0 ? 1 : 0,
            widths: Array.from({ length: colCount }, () => '*'),
            body,
          },
          layout: 'lightHorizontalLines',
          margin: [0, 4, 0, 10],
        });
      }
    }
  }

  const docDefinition = {
    info: {
      title: spec.title || 'Document',
      author: spec.author || 'mwai',
    },
    pageSize: 'A4',
    pageMargins: [42, 42, 42, 48],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 10.5,
      color: '#1E293B',
    },
    styles: {
      docTitle: { fontSize: 20, bold: true, color: '#0F172A' },
      docSubtitle: { fontSize: 11.5, color: '#475569' },
      h1: { fontSize: 16, bold: true, color: '#0F172A' },
      h2: { fontSize: 13.5, bold: true, color: '#0F172A' },
      h3: { fontSize: 11.5, bold: true, color: '#334155' },
    },
    footer: (currentPage: number, pageCount: number) => ({
      text: `${currentPage} / ${pageCount}`,
      alignment: 'right',
      fontSize: 8.5,
      color: '#64748B',
      margin: [0, 10, 42, 0],
    }),
    content,
  };

  const pdfMakeTyped = pdfMake as {
    createPdf: (def: unknown) => {
      getBuffer?: (cb?: (buf: Uint8Array) => void) => Promise<Uint8Array> | void;
      getBlob?: () => Promise<Blob>;
    };
  };
  const pdfInstance = pdfMakeTyped.createPdf(docDefinition);

  let rawBytes: Uint8Array;
  if (typeof pdfInstance.getBuffer === 'function') {
    const maybePromise = pdfInstance.getBuffer();
    if (maybePromise && typeof (maybePromise as Promise<Uint8Array>).then === 'function') {
      const buf = await (maybePromise as Promise<Uint8Array>);
      rawBytes = new Uint8Array(buf);
    } else {
      rawBytes = await new Promise<Uint8Array>((resolve) => {
        pdfInstance.getBuffer?.((buf) => resolve(new Uint8Array(buf)));
      });
    }
  } else if (typeof pdfInstance.getBlob === 'function') {
    const blob = await pdfInstance.getBlob();
    rawBytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    throw new Error('pdfmake не вернул буфер PDF');
  }

  return { bytes: rawBytes, summary: `PDF · ${sections.length} разд.` };
}

function generateCsvBytes(spec: DocumentGenerationSpec): { bytes: Uint8Array; summary: string } {
  const firstSheet = spec.sheets?.[0];
  const rows: Array<Array<string | number | boolean | null | undefined>> = [];
  if (firstSheet?.headers && firstSheet.headers.length > 0) rows.push(firstSheet.headers);
  if (firstSheet?.rows) rows.push(...firstSheet.rows);
  if (rows.length === 0 && spec.sections?.[0]?.table) {
    const t = spec.sections[0].table;
    if (t.headers) rows.push(t.headers);
    rows.push(...t.rows);
  }
  const escapeCsvCell = (val: string | number | boolean | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n;]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const csvText = `\uFEFF${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
  const bytes = new TextEncoder().encode(csvText);
  return { bytes, summary: `CSV · ${rows.length} строк` };
}

export async function generateOfficeDocument(
  rawSpec: DocumentGenerationSpec & {
    content?: string;
    headers?: string[];
    rows?: Array<Array<string | number | boolean | null | undefined>>;
  },
): Promise<GeneratedDocumentResult> {
  const format = detectGeneratableDocumentFormat(rawSpec.format || rawSpec.fileName || '');
  if (!format) {
    throw new Error(`Неподдерживаемый формат генерации: ${rawSpec.format || rawSpec.fileName || 'не указан'}. Доступно: docx, xlsx, pptx, pdf, csv.`);
  }

  // Normalize flexible LLM argument shapes (e.g. `content` instead of `markdown`, top-level `headers`/`rows`)
  const normalizedSpec: DocumentGenerationSpec = {
    ...rawSpec,
    format,
    markdown: rawSpec.markdown ?? rawSpec.content,
    sheets:
      rawSpec.sheets && rawSpec.sheets.length > 0
        ? rawSpec.sheets
        : rawSpec.rows || rawSpec.headers
          ? [{ name: rawSpec.title || 'Лист 1', headers: rawSpec.headers, rows: rawSpec.rows ?? [] }]
          : undefined,
  };

  let generated: { bytes: Uint8Array; summary: string };
  switch (format) {
    case 'docx':
      generated = await generateDocxBytes(normalizedSpec);
      break;
    case 'xlsx':
      generated = await generateXlsxBytes(normalizedSpec);
      break;
    case 'pptx':
      generated = await generatePptxBytes(normalizedSpec);
      break;
    case 'pdf':
      generated = await generatePdfBytes(normalizedSpec);
      break;
    case 'csv':
      generated = generateCsvBytes(normalizedSpec);
      break;
  }

  const fileName = normalizeFileName(normalizedSpec.fileName, normalizedSpec.title, format);
  const mimeType = getOfficeMimeType(format);
  return {
    format,
    formatLabel: getOfficeFormatLabel(format),
    fileName,
    mimeType,
    bytes: generated.bytes,
    base64: bytesToBase64(generated.bytes),
    sizeBytes: generated.bytes.byteLength,
    summary: generated.summary,
  };
}
