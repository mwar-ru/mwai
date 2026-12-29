import JSZip from 'jszip';
import {
  base64ToBytes,
  buildDocxRPrXmlFromStyle,
  bytesToBase64,
  detectOfficeDocumentFormat,
  getOfficeFormatLabel,
  getOfficeMimeType,
  normalizeOfficeColorHex,
  orderDocxRPrInnerXml,
  parseInlineRichRuns,
  parseMarkdownToDocumentSections,
  renderDocxRunsXml,
  resolveDocxHighlightName,
  sanitizeOfficeFontFamily,
  type InlineRichTextStyle,
  type ReadableOfficeFormat,
} from './officeDocuments';

export type EditableOfficeFormat = 'docx' | 'xlsx' | 'pptx' | 'odt' | 'ods' | 'odp' | 'csv' | 'tsv';

export type OfficeCellScalar = string | number | boolean | null | undefined;

export interface OfficeDocumentEditOperation {
  op:
    | 'replace_text'
    | 'append_paragraph'
    | 'append_paragraphs'
    | 'append_heading'
    | 'append_bullets'
    | 'append_markdown'
    | 'insert_after'
    | 'insert_before'
    | 'delete_paragraph'
    | 'set_table_cell'
    | 'style_table_cell'
    | 'append_table_row'
    | 'update_table_row'
    | 'delete_table_row'
    | 'style_text'
    | 'format_paragraph'
    | 'set_cell'
    | 'set_cells'
    | 'append_row'
    | 'append_rows'
    | 'update_row'
    | 'delete_row'
    | 'rename_sheet'
    | 'add_sheet'
    | 'add_column'
    | 'set_slide_title'
    | 'set_slide_bullets'
    | 'append_slide_bullets'
    | 'set_slide_notes'
    | 'duplicate_slide'
    | 'delete_slide'
    | 'insert_image';
  // Image insertion params (DOCX)
  image_name?: string;
  image_path?: string;
  image_base64?: string;
  mime_type?: string;
  width_px?: number;
  height_px?: number;
  caption?: string;
  after?: string;
  // Text replace params
  find?: string;
  replace?: string;
  replace_all?: boolean;
  /** 1-based match occurrence to target (-1 for last occurrence). Overrides replace_all when set. */
  occurrence?: number;
  /** Match only at Unicode word boundaries so e.g. "текст" does not match inside another word. */
  word_boundary?: boolean;
  case_insensitive?: boolean;
  match_regex?: boolean;
  include_headers_footers?: boolean;
  include_notes?: boolean;
  // Rich styling params (DOCX / XLSX / PPTX)
  color?: string;
  background?: string;
  highlight?: string;
  clear_background?: boolean;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font_size?: number;
  font_family?: string;
  font_name?: string;
  font?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  scope?: 'match' | 'paragraph';
  // Document paragraph / section params
  text?: string;
  paragraphs?: string[];
  bullets?: string[];
  markdown?: string;
  level?: 1 | 2 | 3;
  anchor?: string;
  match?: string;
  paragraph_index?: number;
  // DOCX table params
  table_index?: number;
  row?: number;
  col?: number;
  value?: OfficeCellScalar;
  values?: OfficeCellScalar[];
  // Spreadsheet params
  sheet?: string;
  new_name?: string;
  cell?: string;
  formula?: string;
  cells?: Array<{
    sheet?: string;
    cell?: string;
    row?: number;
    col?: number;
    value?: OfficeCellScalar;
    formula?: string;
    color?: string;
    background?: string;
    bold?: boolean;
    italic?: boolean;
    font_size?: number;
    font_family?: string;
  }>;
  headers?: string[];
  rows?: OfficeCellScalar[][];
  column_name?: string;
  default_value?: OfficeCellScalar;
  // Slides params
  slide?: number;
  title?: string;
  notes?: string;
  insert_after_slide?: number;
  replacements?: Array<{ find: string; replace: string; case_insensitive?: boolean }>;
}

export interface EditOfficeDocumentResult {
  format: EditableOfficeFormat;
  formatLabel: string;
  mimeType: string;
  fileName: string;
  bytes: Uint8Array;
  base64: string;
  sizeBytes: number;
  appliedCount: number;
  operationSummaries: string[];
  warnings: string[];
}

export function isEditableOfficeFormat(
  fmt: ReadableOfficeFormat | null | undefined,
): fmt is EditableOfficeFormat {
  return (
    fmt === 'docx' ||
    fmt === 'xlsx' ||
    fmt === 'pptx' ||
    fmt === 'odt' ||
    fmt === 'ods' ||
    fmt === 'odp' ||
    fmt === 'csv' ||
    fmt === 'tsv'
  );
}

// ============================================================================
// XML & Coordinate Utilities
// ============================================================================

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colNumberToLetters(col: number): string {
  let n = Math.max(1, Math.floor(col));
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function lettersToColNumber(letters: string): number {
  const clean = letters.trim().toUpperCase();
  let n = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code < 65 || code > 90) return 0;
    n = n * 26 + (code - 64);
  }
  return n;
}

export function parseSpreadsheetCellRef(ref: string): { col: number; row: number } | null {
  const m = String(ref || '')
    .trim()
    .toUpperCase()
    .match(/^\$?([A-Z]{1,4})\$?([1-9][0-9]*)$/);
  if (!m) return null;
  const col = lettersToColNumber(m[1]);
  const row = Number(m[2]);
  if (!col || !Number.isFinite(row) || row < 1) return null;
  return { col, row };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex(
  find: string,
  opts?: { match_regex?: boolean; case_insensitive?: boolean; global?: boolean },
): RegExp {
  const flags = `${opts?.global !== false ? 'g' : ''}${opts?.case_insensitive ? 'i' : ''}`;
  if (opts?.match_regex) {
    return new RegExp(find, flags);
  }
  return new RegExp(escapeRegExp(find), flags);
}

/**
 * Run-coalescing in-place XML text replacer for paragraph-based OOXML formats:
 * - DOCX: paragraphTag = 'w:p', textTag = 'w:t'
 * - PPTX: paragraphTag = 'a:p', textTag = 'a:t'
 * Handles words split across multiple XML runs while preserving all run styles (<w:rPr> / <a:rPr>).
 */
function replaceTextInXmlParagraphs(
  xml: string,
  paragraphTag: string,
  textTag: string,
  find: string,
  replace: string,
  opts?: { replace_all?: boolean; case_insensitive?: boolean; match_regex?: boolean },
): { xml: string; replacements: number } {
  if (!find) return { xml, replacements: 0 };
  const replaceAll = opts?.replace_all !== false;
  const pRegex = new RegExp(`<${paragraphTag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${paragraphTag}>`, 'g');
  const tRegex = new RegExp(`(<${textTag}(?:\\s[^>]*)?>)([\\s\\S]*?)(<\\/${textTag}>)`, 'g');

  let totalReplacements = 0;

  const nextXml = xml.replace(pRegex, (paraXml) => {
    if (!replaceAll && totalReplacements > 0) return paraXml;

    interface TSegment {
      fullStart: number;
      fullEnd: number;
      openTag: string;
      closeTag: string;
      decoded: string;
      joinedStart: number;
      joinedEnd: number;
    }

    const segments: TSegment[] = [];
    let joined = '';
    tRegex.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = tRegex.exec(paraXml)) !== null) {
      const decoded = decodeXmlEntities(tm[2]);
      const joinedStart = joined.length;
      joined += decoded;
      segments.push({
        fullStart: tm.index,
        fullEnd: tm.index + tm[0].length,
        openTag: tm[1],
        closeTag: tm[3],
        decoded,
        joinedStart,
        joinedEnd: joined.length,
      });
    }
    if (segments.length === 0) return paraXml;

    const searchRe = buildSearchRegex(find, {
      match_regex: opts?.match_regex,
      case_insensitive: opts?.case_insensitive,
      global: replaceAll,
    });

    const matches: Array<{ start: number; end: number; replacementText: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = searchRe.exec(joined)) !== null) {
      const matchedStr = m[0];
      if (matchedStr.length === 0) {
        if (!searchRe.global) break;
        searchRe.lastIndex += 1;
        continue;
      }
      const repText = opts?.match_regex ? matchedStr.replace(buildSearchRegex(find, { match_regex: true, case_insensitive: opts?.case_insensitive, global: false }), replace) : replace;
      matches.push({
        start: m.index,
        end: m.index + matchedStr.length,
        replacementText: repText,
      });
      if (!replaceAll) break;
    }

    if (matches.length === 0) return paraXml;
    totalReplacements += matches.length;

    const segTexts = segments.map((s) => s.decoded);
    // Apply matches from right to left so joined offsets remain valid
    for (let mi = matches.length - 1; mi >= 0; mi -= 1) {
      const { start, end, replacementText } = matches[mi];
      let firstAffected = -1;
      for (let si = 0; si < segments.length; si += 1) {
        const seg = segments[si];
        if (seg.joinedEnd <= start || seg.joinedStart >= end) continue;
        const localStart = Math.max(0, start - seg.joinedStart);
        const localEnd = Math.min(seg.decoded.length, end - seg.joinedStart);
        const cur = segTexts[si];
        // Note: right-to-left order means offsets inside segTexts[si] up to localEnd match original seg.decoded
        if (firstAffected === -1) {
          firstAffected = si;
          segTexts[si] = cur.slice(0, localStart) + replacementText + cur.slice(localEnd);
        } else {
          segTexts[si] = cur.slice(0, localStart) + cur.slice(localEnd);
        }
      }
    }

    // Rebuild paragraph XML preserving every tag outside <t> inner text
    let rebuilt = '';
    let cursor = 0;
    for (let si = 0; si < segments.length; si += 1) {
      const seg = segments[si];
      rebuilt += paraXml.slice(cursor, seg.fullStart);
      let openTag = seg.openTag;
      const newText = segTexts[si];
      if ((/^\s|\s$/.test(newText) || /\s{2,}/.test(newText)) && !/xml:space=/.test(openTag)) {
        openTag = openTag.replace(/>$/, ' xml:space="preserve">');
      }
      rebuilt += `${openTag}${escapeXml(newText)}${seg.closeTag}`;
      cursor = seg.fullEnd;
    }
    rebuilt += paraXml.slice(cursor);
    return rebuilt;
  });

  return { xml: nextXml, replacements: totalReplacements };
}

function extractPlainTextFromXml(xmlFragment: string, textTag: string): string {
  const tRegex = new RegExp(`<${textTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${textTag}>`, 'g');
  const parts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = tRegex.exec(xmlFragment)) !== null) {
    parts.push(decodeXmlEntities(m[1]));
  }
  return parts.join('');
}

// ============================================================================
// DOCX In-Place Editor
// ============================================================================

function isUnicodeWordChar(ch: string): boolean {
  if (!ch) return false;
  return /[\p{L}\p{N}_]/u.test(ch);
}

function findTextMatchesInString(
  haystack: string,
  find: string,
  opts?: {
    match_regex?: boolean;
    case_insensitive?: boolean;
    word_boundary?: boolean;
    global?: boolean;
  },
): Array<{ start: number; end: number; text: string }> {
  if (!find) return [];
  const searchRe = buildSearchRegex(find, {
    match_regex: opts?.match_regex,
    case_insensitive: opts?.case_insensitive,
    global: true,
  });
  const matches: Array<{ start: number; end: number; text: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = searchRe.exec(haystack)) !== null) {
    if (m[0].length === 0) {
      searchRe.lastIndex += 1;
      continue;
    }
    const start = m.index;
    const end = start + m[0].length;
    if (opts?.word_boundary) {
      const before = start > 0 ? haystack[start - 1] : '';
      const after = end < haystack.length ? haystack[end] : '';
      if (isUnicodeWordChar(before) || isUnicodeWordChar(after)) {
        continue;
      }
    }
    matches.push({ start, end, text: m[0] });
    if (opts?.global === false) break;
  }
  return matches;
}

function extractOpRichStyle(op: {
  color?: string;
  background?: string;
  highlight?: string;
  clear_background?: boolean;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font_size?: number;
  font_family?: string;
  font_name?: string;
  font?: string;
}): InlineRichTextStyle {
  const style: InlineRichTextStyle = {};
  const colorHex = normalizeOfficeColorHex(op.color);
  if (colorHex) style.color = colorHex;
  const rawBg = op.background ?? op.highlight;
  if (
    op.clear_background === true ||
    (typeof rawBg === 'string' && /^(none|transparent|clear)$/i.test(rawBg.trim()))
  ) {
    style.clearBackground = true;
  } else {
    const bgHex = normalizeOfficeColorHex(rawBg);
    if (bgHex) style.background = bgHex;
  }
  if (typeof op.bold === 'boolean') style.bold = op.bold;
  if (typeof op.italic === 'boolean') style.italic = op.italic;
  if (typeof op.underline === 'boolean') style.underline = op.underline;
  if (typeof op.strike === 'boolean') style.strike = op.strike;
  if (typeof op.font_size === 'number' && Number.isFinite(op.font_size) && op.font_size > 0) {
    style.fontSizePt = op.font_size;
  }
  const ff = sanitizeOfficeFontFamily(op.font_family ?? op.font_name ?? op.font);
  if (ff) style.fontFamily = ff;
  return style;
}

function hasAnyRichStyle(style: InlineRichTextStyle): boolean {
  return Boolean(
    style.color !== undefined ||
      style.background !== undefined ||
      style.clearBackground === true ||
      style.bold !== undefined ||
      style.italic !== undefined ||
      style.underline !== undefined ||
      style.strike !== undefined ||
      style.fontSizePt !== undefined ||
      style.fontFamily !== undefined ||
      style.code !== undefined,
  );
}

function textHasInlineMarkup(text: string): boolean {
  return /<(?:span|font|mark|b|strong|i|em|u|s|del|code|br)\b/i.test(text) || /\*\*[^*]+\*\*|~~[^~]+~~/.test(text);
}

function mergeDocxRPrXml(existingRPrXml: string, style: InlineRichTextStyle): string {
  if (!hasAnyRichStyle(style)) return existingRPrXml;
  let inner = existingRPrXml.replace(/^<w:rPr(?:\s[^>]*)?>/, '').replace(/<\/w:rPr>$/, '');
  if (style.fontFamily) {
    const escapedFont = escapeXml(style.fontFamily);
    inner = inner.replace(/<w:rFonts\b[^>]*\/>|<w:rFonts\b[^>]*>[\s\S]*?<\/w:rFonts>/g, '');
    inner += `<w:rFonts w:ascii="${escapedFont}" w:hAnsi="${escapedFont}" w:cs="${escapedFont}" w:eastAsia="${escapedFont}"/>`;
  }
  if (style.bold === true) {
    inner = inner.replace(/<w:b(?:Cs)?\b[^>]*\/>|<w:b(?:Cs)?\b[^>]*>[\s\S]*?<\/w:b(?:Cs)?>/g, '');
    inner += '<w:b/><w:bCs/>';
  } else if (style.bold === false) {
    inner = inner.replace(/<w:b(?:Cs)?\b[^>]*\/>|<w:b(?:Cs)?\b[^>]*>[\s\S]*?<\/w:b(?:Cs)?>/g, '');
    inner += '<w:b w:val="0"/><w:bCs w:val="0"/>';
  }
  if (style.italic === true) {
    inner = inner.replace(/<w:i(?:Cs)?\b[^>]*\/>|<w:i(?:Cs)?\b[^>]*>[\s\S]*?<\/w:i(?:Cs)?>/g, '');
    inner += '<w:i/><w:iCs/>';
  } else if (style.italic === false) {
    inner = inner.replace(/<w:i(?:Cs)?\b[^>]*\/>|<w:i(?:Cs)?\b[^>]*>[\s\S]*?<\/w:i(?:Cs)?>/g, '');
    inner += '<w:i w:val="0"/><w:iCs w:val="0"/>';
  }
  if (style.strike === true) {
    inner = inner.replace(/<w:strike\b[^>]*\/>|<w:strike\b[^>]*>[\s\S]*?<\/w:strike>/g, '');
    inner += '<w:strike/>';
  } else if (style.strike === false) {
    inner = inner.replace(/<w:strike\b[^>]*\/>|<w:strike\b[^>]*>[\s\S]*?<\/w:strike>/g, '');
    inner += '<w:strike w:val="0"/>';
  }
  if (style.underline === true) {
    inner = inner.replace(/<w:u\b[^>]*\/>|<w:u\b[^>]*>[\s\S]*?<\/w:u>/g, '');
    inner += '<w:u w:val="single"/>';
  } else if (style.underline === false) {
    inner = inner.replace(/<w:u\b[^>]*\/>|<w:u\b[^>]*>[\s\S]*?<\/w:u>/g, '');
    inner += '<w:u w:val="none"/>';
  }
  if (style.color) {
    inner = inner.replace(/<w:color\b[^>]*\/>|<w:color\b[^>]*>[\s\S]*?<\/w:color>/g, '');
    inner += `<w:color w:val="${style.color}"/>`;
  }
  if (style.fontSizePt && Number.isFinite(style.fontSizePt) && style.fontSizePt > 0) {
    const halfPts = Math.round(style.fontSizePt * 2);
    inner = inner.replace(/<w:sz(?:Cs)?\b[^>]*\/>|<w:sz(?:Cs)?\b[^>]*>[\s\S]*?<\/w:sz(?:Cs)?>/g, '');
    inner += `<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`;
  }
  if (style.clearBackground) {
    inner = inner.replace(/<w:shd\b[^>]*\/>|<w:shd\b[^>]*>[\s\S]*?<\/w:shd>/g, '');
    inner = inner.replace(/<w:highlight\b[^>]*\/>|<w:highlight\b[^>]*>[\s\S]*?<\/w:highlight>/g, '');
  } else if (style.background) {
    inner = inner.replace(/<w:shd\b[^>]*\/>|<w:shd\b[^>]*>[\s\S]*?<\/w:shd>/g, '');
    inner = inner.replace(/<w:highlight\b[^>]*\/>|<w:highlight\b[^>]*>[\s\S]*?<\/w:highlight>/g, '');
    const hlName = resolveDocxHighlightName(style.background);
    if (hlName) {
      inner += `<w:highlight w:val="${hlName}"/>`;
    }
    inner += `<w:shd w:val="clear" w:color="auto" w:fill="${style.background}"/>`;
  }
  const ordered = orderDocxRPrInnerXml(inner);
  return ordered ? `<w:rPr>${ordered}</w:rPr>` : '';
}

function applyDocxAlignToPPr(pPrXml: string, align?: 'left' | 'center' | 'right' | 'justify'): string {
  if (!align) return pPrXml;
  const val = align === 'justify' ? 'both' : align;
  if (!pPrXml) return `<w:pPr><w:jc w:val="${val}"/></w:pPr>`;
  let inner = pPrXml.replace(/^<w:pPr(?:\s[^>]*)?>/, '').replace(/<\/w:pPr>$/, '');
  inner = inner.replace(/<w:jc\b[^>]*\/>/g, '') + `<w:jc w:val="${val}"/>`;
  return `<w:pPr>${inner}</w:pPr>`;
}

function buildDocxParagraphXml(
  text: string,
  opts?: {
    headingLevel?: 1 | 2 | 3;
    bullet?: boolean;
    pPrXml?: string;
    rPrXml?: string;
    style?: InlineRichTextStyle;
    align?: 'left' | 'center' | 'right' | 'justify';
  },
): string {
  const raw = String(text ?? '');
  let pPr = opts?.pPrXml ?? '';
  const extraStyle: InlineRichTextStyle = { ...(opts?.style ?? {}) };
  let display = raw;

  if (opts?.headingLevel) {
    extraStyle.bold = true;
    extraStyle.fontSizePt = extraStyle.fontSizePt ?? (opts.headingLevel === 1 ? 16 : opts.headingLevel === 2 ? 13 : 11);
    extraStyle.color = extraStyle.color ?? (opts.headingLevel === 1 ? '1E3A8A' : '1E293B');
    pPr = `<w:pPr><w:pStyle w:val="Heading${opts.headingLevel}"/><w:spacing w:before="200" w:after="80"/></w:pPr>`;
  } else if (opts?.bullet) {
    if (!pPr) {
      pPr = '<w:pPr><w:ind w:left="420" w:hanging="210"/><w:spacing w:after="60"/></w:pPr>';
    }
    display = raw.startsWith('• ') ? raw : `• ${raw}`;
  } else if (!pPr) {
    pPr = '<w:pPr><w:spacing w:after="100"/></w:pPr>';
  }
  pPr = applyDocxAlignToPPr(pPr, opts?.align);

  if (textHasInlineMarkup(display) || hasAnyRichStyle(extraStyle)) {
    const runs = parseInlineRichRuns(display, extraStyle);
    const runsXml = runs
      .map((run) => {
        const mergedRPr = opts?.rPrXml
          ? mergeDocxRPrXml(opts.rPrXml, run.style)
          : buildDocxRPrXmlFromStyle(run.style);
        const lines = run.text.split('\n');
        return lines
          .map((line, idx) => {
            const br = idx > 0 ? '<w:br/>' : '';
            return `<w:r>${mergedRPr}${br}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
          })
          .join('');
      })
      .join('');
    return `<w:p>${pPr}${runsXml}</w:p>`;
  }

  const rPr = opts?.rPrXml ?? '';
  const lines = display.split('\n');
  const runs = lines
    .map((line, idx) => {
      const br = idx > 0 ? '<w:br/>' : '';
      return `<w:r>${rPr}${br}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
    })
    .join('');
  return `<w:p>${pPr}${runs}</w:p>`;
}

interface DocxRunTextPiece {
  /** Absolute char offset in the paragraph's reconstructed plain text. */
  start: number;
  end: number;
  kind: 'text' | 'special';
  text: string;
  /** Original raw XML for special tokens (<w:tab/>, <w:br/>, <w:cr/>, <w:noBreakHyphen/>). */
  rawXml: string;
  /** Original opening tag for <w:t ...> (preserving attributes when needed). */
  openTag?: string;
}

interface DocxParagraphRunSpan {
  /** Range of this <w:r> inside paraXml. */
  start: number;
  end: number;
  openRunTag: string;
  rPrXml: string;
  pieces: DocxRunTextPiece[];
  /** Preserved non-text/non-break inner tags inside <w:r> (e.g. <w:drawing>, <w:sym>). */
  hasUnsupportedContent: boolean;
}

function parseDocxParagraphRunMap(paraXml: string): {
  plain: string;
  runs: DocxParagraphRunSpan[];
} {
  const runs: DocxParagraphRunSpan[] = [];
  let plain = '';

  // Skip deleted revisions (<w:del>...</w:del>) so edits target live text only
  const delRanges: Array<{ start: number; end: number }> = findBalancedTagMatches(paraXml, 'w:del').map(
    (d) => ({ start: d.start, end: d.end }),
  );
  const isInsideDel = (pos: number) => delRanges.some((d) => pos >= d.start && pos < d.end);

  const runMatches = findBalancedTagMatches(paraXml, 'w:r');
  const pieceRe =
    /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\s*\/>|<w:noBreakHyphen\s*\/>/g;

  for (const rm of runMatches) {
    if (isInsideDel(rm.start)) continue;
    const rawRun = rm.content;
    const openEnd = rawRun.indexOf('>') + 1;
    const openRunTag = rawRun.slice(0, openEnd);
    const innerRun = rawRun.slice(openEnd, rawRun.length - '</w:r>'.length);
    const rPrMatch = innerRun.match(/<w:rPr(?:\s[^>]*)?>[\s\S]*?<\/w:rPr>|<w:rPr(?:\s[^>]*)?\/>/);
    const rPrXml = rPrMatch?.[0] ?? '';

    const pieces: DocxRunTextPiece[] = [];
    let bodyWithoutRPr = rPrMatch
      ? innerRun.slice(0, rPrMatch.index ?? 0) + innerRun.slice((rPrMatch.index ?? 0) + rPrMatch[0].length)
      : innerRun;
    let pm: RegExpExecArray | null;
    pieceRe.lastIndex = 0;
    let matchedChars = 0;
    while ((pm = pieceRe.exec(bodyWithoutRPr)) !== null) {
      matchedChars += pm[0].length;
      if (pm[1] !== undefined) {
        const decoded = decodeXmlEntities(pm[2]);
        const start = plain.length;
        plain += decoded;
        pieces.push({
          start,
          end: plain.length,
          kind: 'text',
          text: decoded,
          rawXml: pm[0],
          openTag: pm[1],
        });
      } else if (pm[0].startsWith('<w:tab')) {
        const start = plain.length;
        plain += '\t';
        pieces.push({ start, end: plain.length, kind: 'special', text: '\t', rawXml: pm[0] });
      } else if (pm[0].startsWith('<w:noBreakHyphen')) {
        const start = plain.length;
        plain += '-';
        pieces.push({ start, end: plain.length, kind: 'special', text: '-', rawXml: pm[0] });
      } else {
        const start = plain.length;
        plain += '\n';
        pieces.push({ start, end: plain.length, kind: 'special', text: '\n', rawXml: pm[0] });
      }
    }
    const leftover = bodyWithoutRPr.replace(pieceRe, '').replace(/\s+/g, '');
    if (pieces.length === 0 && matchedChars === 0 && leftover.length > 0) {
      continue;
    }
    if (pieces.length > 0) {
      runs.push({
        start: rm.start,
        end: rm.end,
        openRunTag,
        rPrXml,
        pieces,
        hasUnsupportedContent: leftover.length > 0,
      });
    }
  }

  return { plain, runs };
}

function buildDocxTElement(text: string): string {
  // Always use xml:space="preserve" when leading/trailing/multiple spaces or empty exist
  const needsPreserve = text.length === 0 || /^\s|\s$|\s{2,}|\t/.test(text);
  const attr = needsPreserve ? ' xml:space="preserve"' : '';
  return `<w:t${attr}>${escapeXml(text)}</w:t>`;
}

/**
 * Splits a single DOCX run (<w:r>) cleanly at match spans so:
 * - Untouched text keeps the EXACT original <w:rPr>
 * - Matched spans get merged <w:rPr> (or replacement rich runs)
 * - Breaks (<w:br/>), tabs (<w:tab/>), hyperlinks, bookmarks, and spaces are 100% preserved.
 */
function rewriteDocxParagraphAtSpans(
  paraXml: string,
  runs: DocxParagraphRunSpan[],
  spans: Array<{
    start: number;
    end: number;
    style?: InlineRichTextStyle;
    replacementRuns?: Array<{ text: string; style: InlineRichTextStyle }>;
  }>,
): string {
  if (spans.length === 0) return paraXml;
  const sortedSpans = [...spans].sort((a, b) => a.start - b.start);

  const emitStyledRun = (openRunTag: string, rPrXml: string, text: string, extraStyle?: InlineRichTextStyle) => {
    if (!text) return '';
    const nextRPr = extraStyle && hasAnyRichStyle(extraStyle)
      ? mergeDocxRPrXml(rPrXml, extraStyle)
      : rPrXml;
    return `${openRunTag}${nextRPr}${buildDocxTElement(text)}</w:r>`;
  };

  // Replace affected runs from right to left so paraXml offsets stay valid
  let nextParaXml = paraXml;
  const insertedReplacementForSpan = new Set<number>();

  for (let ri = runs.length - 1; ri >= 0; ri -= 1) {
    const run = runs[ri];
    const runStart = run.pieces[0].start;
    const runEnd = run.pieces[run.pieces.length - 1].end;
    const overlapping = sortedSpans
      .map((sp, sIdx) => ({ sp, sIdx }))
      .filter(({ sp }) => sp.end > runStart && sp.start < runEnd);
    if (overlapping.length === 0 || run.hasUnsupportedContent) continue;

    // Emit replacement in forward order inside this run
    const outRuns: string[] = [];
    for (const piece of run.pieces) {
      if (piece.kind === 'special') {
        const coveredByReplace = overlapping.some(
          ({ sp }) => sp.replacementRuns && piece.start >= sp.start && piece.end <= sp.end,
        );
        if (coveredByReplace) {
          // If this is the exact start of the replacement span, emit replacement runs once
          for (const { sp, sIdx } of overlapping) {
            if (sp.replacementRuns && sp.start === piece.start && !insertedReplacementForSpan.has(sIdx)) {
              insertedReplacementForSpan.add(sIdx);
              for (const rr of sp.replacementRuns) {
                const lines = rr.text.split('\n');
                lines.forEach((line, lIdx) => {
                  const br = lIdx > 0 ? '<w:br/>' : '';
                  const nextRPr = run.rPrXml
                    ? mergeDocxRPrXml(run.rPrXml, rr.style)
                    : buildDocxRPrXmlFromStyle(rr.style);
                  outRuns.push(`${run.openRunTag}${nextRPr}${br}${buildDocxTElement(line)}</w:r>`);
                });
              }
            }
          }
          continue;
        }
        const styleSpan = overlapping.find(
          ({ sp }) => !sp.replacementRuns && sp.style && piece.start >= sp.start && piece.end <= sp.end,
        );
        const rPr = styleSpan?.sp.style
          ? mergeDocxRPrXml(run.rPrXml, styleSpan.sp.style)
          : run.rPrXml;
        outRuns.push(`${run.openRunTag}${rPr}${piece.rawXml}</w:r>`);
        continue;
      }

      // Text piece: slice by span boundaries
      let cursor = piece.start;
      for (const { sp, sIdx } of overlapping) {
        if (sp.end <= piece.start || sp.start >= piece.end) continue;
        const localStart = Math.max(piece.start, sp.start);
        const localEnd = Math.min(piece.end, sp.end);
        if (localStart > cursor) {
          const pre = piece.text.slice(cursor - piece.start, localStart - piece.start);
          outRuns.push(emitStyledRun(run.openRunTag, run.rPrXml, pre));
        }
        if (sp.replacementRuns) {
          if (!insertedReplacementForSpan.has(sIdx)) {
            insertedReplacementForSpan.add(sIdx);
            for (const rr of sp.replacementRuns) {
              const lines = rr.text.split('\n');
              lines.forEach((line, lIdx) => {
                const br = lIdx > 0 ? '<w:br/>' : '';
                const nextRPr = run.rPrXml
                  ? mergeDocxRPrXml(run.rPrXml, rr.style)
                  : buildDocxRPrXmlFromStyle(rr.style);
                outRuns.push(`${run.openRunTag}${nextRPr}${br}${buildDocxTElement(line)}</w:r>`);
              });
            }
          }
        } else {
          const mid = piece.text.slice(localStart - piece.start, localEnd - piece.start);
          outRuns.push(emitStyledRun(run.openRunTag, run.rPrXml, mid, sp.style));
        }
        cursor = localEnd;
      }
      if (cursor < piece.end) {
        const post = piece.text.slice(cursor - piece.start);
        outRuns.push(emitStyledRun(run.openRunTag, run.rPrXml, post));
      }
    }

    nextParaXml = nextParaXml.slice(0, run.start) + outRuns.join('') + nextParaXml.slice(run.end);
  }

  return nextParaXml;
}

/**
 * Applies rich formatting (color, background/highlight, bold, italic, underline, strike,
 * font_family, font_size, alignment) directly inside existing DOCX paragraphs while
 * preserving every untouched sibling run, break, tab, hyperlink, and bookmark.
 */
function styleDocxParagraphsInXml(
  docXml: string,
  opts: {
    find?: string;
    match?: string;
    paragraphIndex?: number;
    scope?: 'match' | 'paragraph';
    style: InlineRichTextStyle;
    align?: 'left' | 'center' | 'right' | 'justify';
    replaceAll?: boolean;
    occurrence?: number;
    wordBoundary?: boolean;
    caseInsensitive?: boolean;
    matchRegex?: boolean;
  },
): { xml: string; styledCount: number; totalMatchesFound: number; details: string[] } {
  const paras = findBalancedTagMatches(docXml, 'w:p');
  if (paras.length === 0) return { xml: docXml, styledCount: 0, totalMatchesFound: 0, details: [] };

  const paraFilter = opts.match ? String(opts.match) : '';
  const findText = opts.find ? String(opts.find) : '';
  const targetNeedle = findText || paraFilter;
  const scope: 'match' | 'paragraph' =
    opts.scope ??
    (opts.paragraphIndex && !findText
      ? 'paragraph'
      : !findText && (opts.match || opts.align)
        ? 'paragraph'
        : 'match');
  const hasExplicitOccurrence =
    typeof opts.occurrence === 'number' && Number.isFinite(opts.occurrence) && opts.occurrence !== 0;
  const targetOccurrence = hasExplicitOccurrence ? Math.floor(opts.occurrence!) : undefined;
  const replaceAll = hasExplicitOccurrence ? true : opts.replaceAll !== false;

  // Determine candidate paragraphs
  const candidateIndices: number[] = [];
  if (typeof opts.paragraphIndex === 'number' && opts.paragraphIndex >= 1) {
    const idx = Math.floor(opts.paragraphIndex) - 1;
    if (paras[idx]) candidateIndices.push(idx);
  } else {
    for (let i = 0; i < paras.length; i += 1) {
      const { plain } = parseDocxParagraphRunMap(paras[i].content);
      if (paraFilter && findText) {
        const filterHits = findTextMatchesInString(plain, paraFilter, {
          case_insensitive: opts.caseInsensitive,
          match_regex: false,
          global: false,
        });
        if (filterHits.length === 0) continue;
      }
      if (targetNeedle) {
        const hits = findTextMatchesInString(plain, targetNeedle, {
          match_regex: opts.matchRegex,
          case_insensitive: opts.caseInsensitive,
          word_boundary: opts.wordBoundary,
          global: false,
        });
        if (hits.length === 0) continue;
      }
      candidateIndices.push(i);
    }
  }

  let styledCount = 0;
  let totalMatchesFound = 0;
  const details: string[] = [];

  if (scope === 'paragraph' || !targetNeedle) {
    const pickedIndices = hasExplicitOccurrence
      ? (() => {
          const idx = targetOccurrence! < 0 ? candidateIndices.length + targetOccurrence! : targetOccurrence! - 1;
          return candidateIndices[idx] !== undefined ? [candidateIndices[idx]] : [];
        })()
      : replaceAll
        ? candidateIndices
        : candidateIndices.slice(0, 1);
    totalMatchesFound = candidateIndices.length;

    let nextXml = docXml;
    for (let ti = pickedIndices.length - 1; ti >= 0; ti -= 1) {
      const pIdx = pickedIndices[ti];
      const para = paras[pIdx];
      let updatedPara = para.content;
      const pPrMatch = updatedPara.match(/<w:pPr[\s\S]*?<\/w:pPr>/);
      if (opts.align) {
        const basePPr = applyDocxAlignToPPr(pPrMatch?.[0] ?? '', opts.align);
        if (pPrMatch) {
          updatedPara = updatedPara.replace(pPrMatch[0], basePPr);
        } else {
          updatedPara = updatedPara.replace(/^<w:p(?:\s[^>]*)?>/, (m) => `${m}${basePPr}`);
        }
      }
      if (hasAnyRichStyle(opts.style)) {
        const { plain, runs } = parseDocxParagraphRunMap(updatedPara);
        if (runs.length > 0 && plain.length > 0) {
          updatedPara = rewriteDocxParagraphAtSpans(updatedPara, runs, [
            { start: 0, end: plain.length, style: opts.style },
          ]);
        }
      }
      nextXml = nextXml.slice(0, para.start) + updatedPara + nextXml.slice(para.end);
      styledCount += 1;
      details.push(`абз. ${pIdx + 1}`);
    }
    return { xml: nextXml, styledCount, totalMatchesFound, details: details.reverse() };
  }

  // Match-level styling: collect ALL matches across candidate paragraphs first (for global occurrence)
  interface GlobalMatchItem {
    pIdx: number;
    start: number;
    end: number;
    text: string;
    localOrder: number;
  }
  const allMatches: GlobalMatchItem[] = [];
  const parsedByPara = new Map<number, { plain: string; runs: DocxParagraphRunSpan[] }>();

  for (const pIdx of candidateIndices) {
    const parsed = parseDocxParagraphRunMap(paras[pIdx].content);
    parsedByPara.set(pIdx, parsed);
    const hits = findTextMatchesInString(parsed.plain, targetNeedle, {
      match_regex: opts.matchRegex,
      case_insensitive: opts.caseInsensitive,
      word_boundary: opts.wordBoundary,
      global: true,
    });
    hits.forEach((h, idx) => {
      allMatches.push({
        pIdx,
        start: h.start,
        end: h.end,
        text: h.text,
        localOrder: idx + 1,
      });
    });
  }

  totalMatchesFound = allMatches.length;
  let selectedMatches: GlobalMatchItem[];
  if (hasExplicitOccurrence) {
    const occIdx = targetOccurrence! < 0 ? allMatches.length + targetOccurrence! : targetOccurrence! - 1;
    selectedMatches = allMatches[occIdx] ? [allMatches[occIdx]] : [];
  } else if (!replaceAll) {
    selectedMatches = allMatches.slice(0, 1);
  } else {
    selectedMatches = allMatches;
  }

  if (selectedMatches.length === 0) {
    return { xml: docXml, styledCount: 0, totalMatchesFound, details: [] };
  }

  const byPara = new Map<number, GlobalMatchItem[]>();
  for (const sm of selectedMatches) {
    const arr = byPara.get(sm.pIdx) ?? [];
    arr.push(sm);
    byPara.set(sm.pIdx, arr);
  }

  let nextXml = docXml;
  const affectedParas = Array.from(byPara.keys()).sort((a, b) => b - a);
  for (const pIdx of affectedParas) {
    const para = paras[pIdx];
    const items = byPara.get(pIdx)!;
    const parsed = parsedByPara.get(pIdx)!;
    let updatedPara = rewriteDocxParagraphAtSpans(
      para.content,
      parsed.runs,
      items.map((it) => ({ start: it.start, end: it.end, style: opts.style })),
    );
    if (opts.align) {
      const pPrMatch = updatedPara.match(/<w:pPr[\s\S]*?<\/w:pPr>/);
      const basePPr = applyDocxAlignToPPr(pPrMatch?.[0] ?? '', opts.align);
      if (pPrMatch) {
        updatedPara = updatedPara.replace(pPrMatch[0], basePPr);
      } else {
        updatedPara = updatedPara.replace(/^<w:p(?:\s[^>]*)?>/, (m) => `${m}${basePPr}`);
      }
    }
    nextXml = nextXml.slice(0, para.start) + updatedPara + nextXml.slice(para.end);
    styledCount += items.length;
    details.push(`абз. ${pIdx + 1} (×${items.length})`);
  }

  return { xml: nextXml, styledCount, totalMatchesFound, details: details.reverse() };
}

function buildDocxSimpleTableXml(headers: string[] | undefined, rows: OfficeCellScalar[][]): string {
  const allRows: string[][] = [];
  if (headers && headers.length > 0) {
    allRows.push(headers.map((h) => String(h ?? '')));
  }
  for (const r of rows) {
    allRows.push(r.map((c) => (c === null || c === undefined ? '' : String(c))));
  }
  if (allRows.length === 0) return '';
  const colCount = Math.max(...allRows.map((r) => r.length), 1);
  const trs = allRows
    .map((row, rIdx) => {
      const isHeader = Boolean(headers && headers.length > 0 && rIdx === 0);
      const tcs = Array.from({ length: colCount }, (_, cIdx) => {
        const val = row[cIdx] ?? '';
        const shade = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/>' : '';
        const runXml = isHeader
          ? renderDocxRunsXml(val, { bold: true })
          : renderDocxRunsXml(val);
        return `<w:tc><w:tcPr>${shade}</w:tcPr><w:p>${runXml}</w:p></w:tc>`;
      }).join('');
      return `<w:tr>${tcs}</w:tr>`;
    })
    .join('');

  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${trs}</w:tbl>`;
}

function buildDocxMarkdownNodesXml(markdown: string): string {
  const sections = parseMarkdownToDocumentSections(markdown);
  const chunks: string[] = [];
  for (const sec of sections) {
    if (sec.heading) {
      chunks.push(buildDocxParagraphXml(sec.heading, { headingLevel: sec.level ?? 2 }));
    }
    for (const p of sec.paragraphs ?? []) {
      chunks.push(buildDocxParagraphXml(p));
    }
    for (const b of sec.bullets ?? []) {
      chunks.push(buildDocxParagraphXml(b, { bullet: true }));
    }
    if (sec.table) {
      chunks.push(buildDocxSimpleTableXml(sec.table.headers, sec.table.rows));
    }
  }
  return chunks.join('');
}

function insertIntoDocxBodyEnd(docXml: string, fragmentXml: string): string {
  // Insert right before the final <w:sectPr> if present inside <w:body>, else before </w:body>
  const bodyEndIdx = docXml.lastIndexOf('</w:body>');
  if (bodyEndIdx < 0) return docXml;
  const beforeBodyEnd = docXml.slice(0, bodyEndIdx);
  const sectIdx = beforeBodyEnd.lastIndexOf('<w:sectPr');
  if (sectIdx >= 0) {
    // Ensure <w:sectPr is a direct child of <w:body> (no </w:pPr> after it)
    const afterSect = beforeBodyEnd.slice(sectIdx);
    if (!afterSect.includes('</w:pPr>')) {
      return `${docXml.slice(0, sectIdx)}${fragmentXml}${docXml.slice(sectIdx)}`;
    }
  }
  return `${beforeBodyEnd}${fragmentXml}${docXml.slice(bodyEndIdx)}`;
}

function setDocxCellTextPreservingStyle(
  cellXml: string,
  newText: string,
  style?: InlineRichTextStyle,
  align?: 'left' | 'center' | 'right' | 'justify',
): string {
  const pMatch = cellXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/);
  const pPr = pMatch?.[0].match(/<w:pPr[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
  const rPr = pMatch?.[0].match(/<w:rPr[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
  let tcPr = cellXml.match(/<w:tcPr[\s\S]*?<\/w:tcPr>/)?.[0] ?? '';
  if (style?.background) {
    const shd = `<w:shd w:val="clear" w:color="auto" w:fill="${style.background}"/>`;
    if (tcPr) {
      let inner = tcPr.replace(/^<w:tcPr(?:\s[^>]*)?>/, '').replace(/<\/w:tcPr>$/, '');
      inner = inner.replace(/<w:shd\b[^>]*\/>/g, '') + shd;
      tcPr = `<w:tcPr>${inner}</w:tcPr>`;
    } else {
      tcPr = `<w:tcPr>${shd}</w:tcPr>`;
    }
  }
  const textStyle: InlineRichTextStyle = { ...(style ?? {}), background: undefined };
  const newPara = buildDocxParagraphXml(newText, { pPrXml: pPr, rPrXml: rPr, style: textStyle, align });
  return `<w:tc>${tcPr}${newPara}</w:tc>`;
}

function findBalancedTagMatches(xml: string, tagName: string): Array<{ start: number; end: number; content: string }> {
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

export type OfficeImageResolver = (
  imageHint: string,
) => Promise<{ base64: string; mimeType?: string; name?: string } | null>;

function detectImageDimensionsFromBytes(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 16) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width at 16..20, height at 20..24
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const w = bytes[6] | (bytes[7] << 8);
    const h = bytes[8] | (bytes[9] << 8);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  // JPEG: FF D8 ... SOF0..SOF3
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const h = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const w = (bytes[offset + 7] << 8) | bytes[offset + 8];
        if (w > 0 && h > 0) return { width: w, height: h };
        break;
      }
      offset += 2 + segLen;
    }
  }
  return null;
}

function inferDocxImageFormat(
  bytes: Uint8Array,
  mimeType = '',
  name = '',
): { ext: string; contentType: string } {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return { ext: 'jpeg', contentType: 'image/jpeg' };
  }
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { ext: 'gif', contentType: 'image/gif' };
  }
  const mime = mimeType.toLowerCase();
  const lower = name.toLowerCase();
  if (mime.includes('jpeg') || mime.includes('jpg') || /\.jpe?g$/i.test(lower)) {
    return { ext: 'jpeg', contentType: 'image/jpeg' };
  }
  if (mime.includes('gif') || lower.endsWith('.gif')) {
    return { ext: 'gif', contentType: 'image/gif' };
  }
  return { ext: 'png', contentType: 'image/png' };
}

function ensureDocxDrawingNamespaces(docXml: string): string {
  return docXml.replace(/<w:document\b([^>]*)>/, (full, attrs: string) => {
    let nextAttrs = attrs;
    const needed: Array<[string, string]> = [
      ['xmlns:r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'],
      ['xmlns:wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'],
      ['xmlns:a', 'http://schemas.openxmlformats.org/drawingml/2006/main'],
      ['xmlns:pic', 'http://schemas.openxmlformats.org/drawingml/2006/picture'],
    ];
    for (const [k, v] of needed) {
      if (!new RegExp(`\\b${k}=`).test(nextAttrs)) {
        nextAttrs += ` ${k}="${v}"`;
      }
    }
    return `<w:document${nextAttrs}>`;
  });
}

function buildDocxImageParagraphXml(params: {
  relId: string;
  docPrId: number;
  imageName: string;
  cxEmu: number;
  cyEmu: number;
  align?: 'left' | 'center' | 'right' | 'justify';
}): string {
  const jc = params.align ? `<w:pPr><w:jc w:val="${params.align}"/></w:pPr>` : '';
  const safeName = escapeXml(params.imageName || `image-${params.docPrId}`);
  return (
    `<w:p>${jc}<w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${params.cxEmu}" cy="${params.cyEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="${params.docPrId}" name="${safeName}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="${params.docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${params.relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${params.cxEmu}" cy="${params.cyEmu}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic>` +
    `</wp:inline></w:drawing></w:r></w:p>`
  );
}

async function editDocxArchive(
  zip: JSZip,
  operations: OfficeDocumentEditOperation[],
  resolveImage?: OfficeImageResolver,
): Promise<{ appliedCount: number; summaries: string[]; warnings: string[] }> {
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('В DOCX отсутствует word/document.xml');
  }
  let docXml = await docEntry.async('string');
  const summaries: string[] = [];
  const warnings: string[] = [];
  let appliedCount = 0;

  const headerFooterNames = Object.keys(zip.files).filter((name) =>
    /^word\/(?:header|footer)\d*\.xml$/i.test(name),
  );
  const headerFooterCache = new Map<string, string>();
  const getHfXml = async (name: string): Promise<string> => {
    if (!headerFooterCache.has(name)) {
      headerFooterCache.set(name, await zip.file(name)!.async('string'));
    }
    return headerFooterCache.get(name)!;
  };

  for (const op of operations) {
    const opStyle = extractOpRichStyle(op);
    if (op.op === 'replace_text') {
      const find = String(op.find ?? '');
      const replace = String(op.replace ?? '');
      if (!find) {
        warnings.push('replace_text пропущен: пустой параметр find.');
        continue;
      }
      const needsRichReplace = hasAnyRichStyle(opStyle) || textHasInlineMarkup(replace);
      if (needsRichReplace) {
        const plainRuns = parseInlineRichRuns(replace, opStyle);
        const plainReplacement = plainRuns.map((r) => r.text).join('');
        const hasExplicitOccurrence =
          typeof op.occurrence === 'number' && Number.isFinite(op.occurrence) && op.occurrence !== 0;
        const targetOccurrence = hasExplicitOccurrence ? Math.floor(op.occurrence!) : undefined;
        const replaceDocxRich = (xmlStr: string): { xml: string; replacements: number } => {
          const paras = findBalancedTagMatches(xmlStr, 'w:p');
          const replaceAll = hasExplicitOccurrence ? true : op.replace_all !== false;
          const allHits: Array<{ pIdx: number; start: number; end: number }> = [];
          const parsedByPara = new Map<number, { plain: string; runs: DocxParagraphRunSpan[] }>();

          for (let i = 0; i < paras.length; i += 1) {
            if (typeof op.paragraph_index === 'number' && op.paragraph_index >= 1 && i !== Math.floor(op.paragraph_index) - 1) {
              continue;
            }
            const parsed = parseDocxParagraphRunMap(paras[i].content);
            if (op.match) {
              const fm = findTextMatchesInString(parsed.plain, String(op.match), {
                case_insensitive: op.case_insensitive,
                global: false,
              });
              if (fm.length === 0) continue;
            }
            const hits = findTextMatchesInString(parsed.plain, find, {
              match_regex: op.match_regex,
              case_insensitive: op.case_insensitive,
              word_boundary: op.word_boundary,
              global: true,
            });
            if (hits.length > 0) {
              parsedByPara.set(i, parsed);
              for (const h of hits) {
                allHits.push({ pIdx: i, start: h.start, end: h.end });
              }
            }
          }

          let selected = allHits;
          if (hasExplicitOccurrence) {
            const occIdx = targetOccurrence! < 0 ? allHits.length + targetOccurrence! : targetOccurrence! - 1;
            selected = allHits[occIdx] ? [allHits[occIdx]] : [];
          } else if (!replaceAll) {
            selected = allHits.slice(0, 1);
          }
          if (selected.length === 0) return { xml: xmlStr, replacements: 0 };

          const byPara = new Map<number, Array<{ start: number; end: number }>>();
          for (const s of selected) {
            const arr = byPara.get(s.pIdx) ?? [];
            arr.push({ start: s.start, end: s.end });
            byPara.set(s.pIdx, arr);
          }
          let nextXml = xmlStr;
          const pIndices = Array.from(byPara.keys()).sort((a, b) => b - a);
          for (const pIdx of pIndices) {
            const para = paras[pIdx];
            const parsed = parsedByPara.get(pIdx)!;
            const spans = byPara.get(pIdx)!.map((sp) => ({
              start: sp.start,
              end: sp.end,
              replacementRuns: plainRuns,
            }));
            const updatedPara = rewriteDocxParagraphAtSpans(para.content, parsed.runs, spans);
            nextXml = nextXml.slice(0, para.start) + updatedPara + nextXml.slice(para.end);
          }
          return { xml: nextXml, replacements: selected.length };
        };
        const res = replaceDocxRich(docXml);
        docXml = res.xml;
        let count = res.replacements;
        if (op.include_headers_footers !== false && !op.paragraph_index && (op.replace_all !== false || count === 0)) {
          for (const hfName of headerFooterNames) {
            const hfXml = await getHfXml(hfName);
            const hfRes = replaceDocxRich(hfXml);
            if (hfRes.replacements > 0) {
              headerFooterCache.set(hfName, hfRes.xml);
              count += hfRes.replacements;
              if (op.replace_all === false) break;
            }
          }
        }
        if (count > 0) {
          appliedCount += count;
          summaries.push(
            `replace_text (styled) «${find.slice(0, 40)}» → «${plainReplacement.slice(0, 40)}»: ${count} зам.`,
          );
        } else {
          warnings.push(`replace_text: фрагмент «${find.slice(0, 60)}» не найден в DOCX.`);
        }
      } else {
        const res = replaceTextInXmlParagraphs(docXml, 'w:p', 'w:t', find, replace, {
          replace_all: op.replace_all,
          case_insensitive: op.case_insensitive,
          match_regex: op.match_regex,
        });
        docXml = res.xml;
        let count = res.replacements;
        if (op.include_headers_footers !== false && (op.replace_all !== false || count === 0)) {
          for (const hfName of headerFooterNames) {
            const hfXml = await getHfXml(hfName);
            const hfRes = replaceTextInXmlParagraphs(hfXml, 'w:p', 'w:t', find, replace, {
              replace_all: op.replace_all,
              case_insensitive: op.case_insensitive,
              match_regex: op.match_regex,
            });
            if (hfRes.replacements > 0) {
              headerFooterCache.set(hfName, hfRes.xml);
              count += hfRes.replacements;
              if (op.replace_all === false) break;
            }
          }
        }
        if (count > 0) {
          appliedCount += count;
          summaries.push(`replace_text «${find.slice(0, 40)}» → «${replace.slice(0, 40)}»: ${count} зам.`);
        } else {
          warnings.push(`replace_text: фрагмент «${find.slice(0, 60)}» не найден в DOCX.`);
        }
      }
    } else if (op.op === 'style_text' || op.op === 'format_paragraph') {
      if (!hasAnyRichStyle(opStyle) && !op.align) {
        warnings.push(`${op.op} пропущен: не указан ни один стиль (color, background, clear_background, bold, italic, underline, strike, font_family, font_size, align).`);
        continue;
      }
      const res = styleDocxParagraphsInXml(docXml, {
        find: op.find,
        match: op.match,
        paragraphIndex: op.paragraph_index,
        scope: op.op === 'format_paragraph' ? 'paragraph' : op.scope,
        style: opStyle,
        align: op.align,
        replaceAll: op.replace_all,
        occurrence: op.occurrence,
        wordBoundary: op.word_boundary,
        caseInsensitive: op.case_insensitive,
        matchRegex: op.match_regex,
      });
      docXml = res.xml;
      let count = res.styledCount;
      let totalFound = res.totalMatchesFound;
      const details = [...res.details];
      if (op.include_headers_footers !== false && !op.paragraph_index && (op.replace_all !== false || count === 0)) {
        for (const hfName of headerFooterNames) {
          const hfXml = await getHfXml(hfName);
          const hfRes = styleDocxParagraphsInXml(hfXml, {
            find: op.find,
            match: op.match,
            scope: op.op === 'format_paragraph' ? 'paragraph' : op.scope,
            style: opStyle,
            align: op.align,
            replaceAll: op.replace_all,
            occurrence: op.occurrence,
            wordBoundary: op.word_boundary,
            caseInsensitive: op.case_insensitive,
            matchRegex: op.match_regex,
          });
          if (hfRes.styledCount > 0) {
            headerFooterCache.set(hfName, hfRes.xml);
            count += hfRes.styledCount;
            totalFound += hfRes.totalMatchesFound;
            details.push(`колонтитул ${hfName.split('/').pop()}`);
          }
        }
      }
      if (count > 0) {
        appliedCount += count;
        const targetLabel = op.find ?? op.match ?? (op.paragraph_index ? `P${op.paragraph_index}` : '');
        const multiNote =
          totalFound > 1 && op.occurrence === undefined && op.replace_all !== false
            ? ` [всего вхождений: ${totalFound}; для одного укажи "occurrence": 1..${totalFound}]`
            : totalFound > 1
              ? ` [вхожд. ${op.occurrence ?? 1} из ${totalFound}]`
              : '';
        const whereNote = details.length > 0 ? ` (${details.join(', ')})` : '';
        summaries.push(`${op.op} «${String(targetLabel).slice(0, 32)}»: оформлено ${count}${whereNote}${multiNote}`);
      } else {
        warnings.push(
          `${op.op}: целевой текст/абзац «${String(op.find ?? op.match ?? op.paragraph_index ?? '').slice(0, 50)}» не найден в DOCX${totalFound > 0 ? ` (найдено вхождений: ${totalFound}, проверь occurrence)` : ''}.`,
        );
      }
    } else if (op.op === 'append_paragraph') {
      const txt = String(op.text ?? '').trim();
      if (!txt) continue;
      docXml = insertIntoDocxBodyEnd(
        docXml,
        buildDocxParagraphXml(txt, { style: opStyle, align: op.align }),
      );
      appliedCount += 1;
      summaries.push(`append_paragraph: добавлен абзац (${txt.length} симв.)`);
    } else if (op.op === 'append_paragraphs') {
      const items = (op.paragraphs ?? []).map((p) => String(p ?? '')).filter(Boolean);
      if (items.length === 0) continue;
      docXml = insertIntoDocxBodyEnd(
        docXml,
        items.map((p) => buildDocxParagraphXml(p, { style: opStyle, align: op.align })).join(''),
      );
      appliedCount += items.length;
      summaries.push(`append_paragraphs: добавлено ${items.length} абз.`);
    } else if (op.op === 'append_heading') {
      const txt = String(op.text ?? op.title ?? '').trim();
      if (!txt) continue;
      docXml = insertIntoDocxBodyEnd(
        docXml,
        buildDocxParagraphXml(txt, { headingLevel: op.level ?? 2, style: opStyle, align: op.align }),
      );
      appliedCount += 1;
      summaries.push(`append_heading (H${op.level ?? 2}): «${txt.slice(0, 40)}»`);
    } else if (op.op === 'append_bullets') {
      const items = (op.bullets ?? op.paragraphs ?? []).map((b) => String(b ?? '').trim()).filter(Boolean);
      if (items.length === 0) continue;
      docXml = insertIntoDocxBodyEnd(
        docXml,
        items.map((b) => buildDocxParagraphXml(b, { bullet: true, style: opStyle, align: op.align })).join(''),
      );
      appliedCount += items.length;
      summaries.push(`append_bullets: добавлено ${items.length} п.`);
    } else if (op.op === 'append_markdown') {
      const md = String(op.markdown ?? op.text ?? '').trim();
      if (!md) continue;
      const frag = buildDocxMarkdownNodesXml(md);
      if (frag) {
        docXml = insertIntoDocxBodyEnd(docXml, frag);
        appliedCount += 1;
        summaries.push(`append_markdown: добавлен блок (${md.length} симв.)`);
      }
    } else if (op.op === 'insert_after' || op.op === 'insert_before') {
      const anchor = String(op.anchor ?? op.find ?? '').trim();
      if (!anchor) {
        warnings.push(`${op.op} пропущен: не указан anchor.`);
        continue;
      }
      const paras = findBalancedTagMatches(docXml, 'w:p');
      const target = paras.find((p) => {
        const plain = extractPlainTextFromXml(p.content, 'w:t');
        return op.case_insensitive
          ? plain.toLowerCase().includes(anchor.toLowerCase())
          : plain.includes(anchor);
      });
      if (!target) {
        warnings.push(`${op.op}: якорный абзац «${anchor.slice(0, 50)}» не найден.`);
        continue;
      }
      const pPr = target.content.match(/<w:pPr[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
      const rPr = target.content.match(/<w:rPr[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
      let frag = '';
      if (op.markdown) {
        frag = buildDocxMarkdownNodesXml(op.markdown);
      } else if (op.bullets && op.bullets.length > 0) {
        frag = op.bullets
          .map((b) => buildDocxParagraphXml(b, { bullet: true, rPrXml: rPr, style: opStyle, align: op.align }))
          .join('');
      } else if (op.paragraphs && op.paragraphs.length > 0) {
        frag = op.paragraphs
          .map((p) => buildDocxParagraphXml(p, { pPrXml: pPr, rPrXml: rPr, style: opStyle, align: op.align }))
          .join('');
      } else if (op.text) {
        frag = buildDocxParagraphXml(op.text, { pPrXml: pPr, rPrXml: rPr, style: opStyle, align: op.align });
      }
      if (!frag) continue;
      const insertPos = op.op === 'insert_after' ? target.end : target.start;
      docXml = `${docXml.slice(0, insertPos)}${frag}${docXml.slice(insertPos)}`;
      appliedCount += 1;
      summaries.push(`${op.op} «${anchor.slice(0, 35)}»: вставлен контент`);
    } else if (op.op === 'delete_paragraph') {
      const paras = findBalancedTagMatches(docXml, 'w:p');
      let toDelete: Array<{ start: number; end: number }> = [];
      if (typeof op.paragraph_index === 'number' && op.paragraph_index >= 1) {
        const hit = paras[Math.floor(op.paragraph_index) - 1];
        if (hit) toDelete.push({ start: hit.start, end: hit.end });
      } else if (op.match || op.find) {
        const needle = String(op.match ?? op.find ?? '');
        const re = buildSearchRegex(needle, {
          match_regex: op.match_regex,
          case_insensitive: op.case_insensitive,
          global: false,
        });
        for (const p of paras) {
          if (re.test(extractPlainTextFromXml(p.content, 'w:t'))) {
            toDelete.push({ start: p.start, end: p.end });
            if (op.replace_all === false) break;
          }
        }
      }
      if (toDelete.length === 0) {
        warnings.push('delete_paragraph: подходящих абзацев не найдено.');
        continue;
      }
      for (let i = toDelete.length - 1; i >= 0; i -= 1) {
        docXml = docXml.slice(0, toDelete[i].start) + docXml.slice(toDelete[i].end);
      }
      appliedCount += toDelete.length;
      summaries.push(`delete_paragraph: удалено ${toDelete.length} абз.`);
    } else if (
      op.op === 'set_table_cell' ||
      op.op === 'style_table_cell' ||
      op.op === 'append_table_row' ||
      op.op === 'update_table_row' ||
      op.op === 'delete_table_row'
    ) {
      const tables = findBalancedTagMatches(docXml, 'w:tbl');
      const tblIdx = Math.max(1, Math.floor(op.table_index ?? 1)) - 1;
      const tbl = tables[tblIdx];
      if (!tbl) {
        warnings.push(`${op.op}: таблица #${tblIdx + 1} не найдена (всего таблиц: ${tables.length}).`);
        continue;
      }
      let tblXml = tbl.content;
      const rows = findBalancedTagMatches(tblXml, 'w:tr');
      if (op.op === 'set_table_cell' || op.op === 'style_table_cell') {
        const rIdx = Math.max(1, Math.floor(op.row ?? 1)) - 1;
        const cIdx = Math.max(1, Math.floor(op.col ?? 1)) - 1;
        const targetRow = rows[rIdx];
        if (!targetRow) {
          warnings.push(`${op.op}: строка #${rIdx + 1} не найдена в таблице #${tblIdx + 1}.`);
          continue;
        }
        const cells = findBalancedTagMatches(targetRow.content, 'w:tc');
        const targetCell = cells[cIdx];
        if (!targetCell) {
          warnings.push(`${op.op}: столбец #${cIdx + 1} не найден в строке #${rIdx + 1}.`);
          continue;
        }
        const cellText =
          op.op === 'style_table_cell' && op.value === undefined
            ? extractPlainTextFromXml(targetCell.content, 'w:t')
            : op.value === null || op.value === undefined
              ? ''
              : String(op.value);
        const nextCellXml = setDocxCellTextPreservingStyle(
          targetCell.content,
          cellText,
          opStyle,
          op.align,
        );
        const nextRowXml =
          targetRow.content.slice(0, targetCell.start) +
          nextCellXml +
          targetRow.content.slice(targetCell.end);
        tblXml = tblXml.slice(0, targetRow.start) + nextRowXml + tblXml.slice(targetRow.end);
        docXml = docXml.slice(0, tbl.start) + tblXml + docXml.slice(tbl.end);
        appliedCount += 1;
        summaries.push(`${op.op} (табл.${tblIdx + 1}, R${rIdx + 1}C${cIdx + 1})`);
      } else if (op.op === 'append_table_row') {
        const values = op.values ?? [];
        const templateRow = rows[rows.length - 1];
        if (!templateRow) {
          warnings.push(`append_table_row: таблица #${tblIdx + 1} пуста.`);
          continue;
        }
        const templateCells = findBalancedTagMatches(templateRow.content, 'w:tc');
        let newRowXml = templateRow.content;
        for (let ci = templateCells.length - 1; ci >= 0; ci -= 1) {
          const val = ci < values.length && values[ci] !== null && values[ci] !== undefined
            ? String(values[ci])
            : '';
          const updatedCell = setDocxCellTextPreservingStyle(templateCells[ci].content, val);
          newRowXml =
            newRowXml.slice(0, templateCells[ci].start) +
            updatedCell +
            newRowXml.slice(templateCells[ci].end);
        }
        // Remove <w:tblHeader/> if cloned from a 1-row header table
        newRowXml = newRowXml.replace(/<w:tblHeader\s*\/>/g, '');
        const tblCloseIdx = tblXml.lastIndexOf('</w:tbl>');
        tblXml = `${tblXml.slice(0, tblCloseIdx)}${newRowXml}${tblXml.slice(tblCloseIdx)}`;
        docXml = docXml.slice(0, tbl.start) + tblXml + docXml.slice(tbl.end);
        appliedCount += 1;
        summaries.push(`append_table_row (табл.${tblIdx + 1}, ${values.length} яч.)`);
      } else if (op.op === 'update_table_row') {
        const rIdx = Math.max(1, Math.floor(op.row ?? 1)) - 1;
        const targetRow = rows[rIdx];
        if (!targetRow) {
          warnings.push(`update_table_row: строка #${rIdx + 1} не найдена.`);
          continue;
        }
        const values = op.values ?? [];
        const cells = findBalancedTagMatches(targetRow.content, 'w:tc');
        let nextRowXml = targetRow.content;
        for (let ci = Math.min(cells.length, values.length) - 1; ci >= 0; ci -= 1) {
          if (values[ci] === undefined) continue;
          const updatedCell = setDocxCellTextPreservingStyle(
            cells[ci].content,
            values[ci] === null ? '' : String(values[ci]),
          );
          nextRowXml =
            nextRowXml.slice(0, cells[ci].start) +
            updatedCell +
            nextRowXml.slice(cells[ci].end);
        }
        tblXml = tblXml.slice(0, targetRow.start) + nextRowXml + tblXml.slice(targetRow.end);
        docXml = docXml.slice(0, tbl.start) + tblXml + docXml.slice(tbl.end);
        appliedCount += 1;
        summaries.push(`update_table_row (табл.${tblIdx + 1}, строка ${rIdx + 1})`);
      } else if (op.op === 'delete_table_row') {
        const rIdx = Math.max(1, Math.floor(op.row ?? 1)) - 1;
        const targetRow = rows[rIdx];
        if (!targetRow) {
          warnings.push(`delete_table_row: строка #${rIdx + 1} не найдена.`);
          continue;
        }
        tblXml = tblXml.slice(0, targetRow.start) + tblXml.slice(targetRow.end);
        docXml = docXml.slice(0, tbl.start) + tblXml + docXml.slice(tbl.end);
        appliedCount += 1;
        summaries.push(`delete_table_row (табл.${tblIdx + 1}, строка ${rIdx + 1})`);
      }
    } else if (op.op === 'insert_image') {
      let imageBase64 = typeof op.image_base64 === 'string' ? op.image_base64.trim() : '';
      let imageMime = typeof op.mime_type === 'string' ? op.mime_type.trim() : '';
      let imageLabel = String(op.image_name ?? op.image_path ?? '').trim();
      if (!imageBase64 && imageLabel && resolveImage) {
        const resolved = await resolveImage(imageLabel);
        if (resolved?.base64) {
          imageBase64 = resolved.base64;
          imageMime = resolved.mimeType || imageMime;
          imageLabel = resolved.name || imageLabel;
        }
      }
      if (!imageBase64) {
        warnings.push(
          `insert_image: изображение ${imageLabel ? `«${imageLabel}» ` : ''}не найдено. Прикрепите картинку в чат или передайте image_name / image_base64.`,
        );
        continue;
      }
      const imgBytes = base64ToBytes(imageBase64);
      if (imgBytes.byteLength === 0) {
        warnings.push('insert_image: пустые байты изображения.');
        continue;
      }
      const { ext, contentType } = inferDocxImageFormat(imgBytes, imageMime, imageLabel);
      // Allocate unique word/media/imageN.<ext>
      let mediaNum = 1;
      while (zip.file(`word/media/image${mediaNum}.${ext}`)) {
        mediaNum += 1;
      }
      const mediaRelTarget = `media/image${mediaNum}.${ext}`;
      zip.file(`word/${mediaRelTarget}`, imgBytes);

      // Ensure [Content_Types].xml declares this image extension
      const ctFile = zip.file('[Content_Types].xml');
      if (ctFile) {
        let ctXml = await ctFile.async('string');
        if (!new RegExp(`Extension="${ext}"`, 'i').test(ctXml)) {
          ctXml = ctXml.replace(
            /<\/Types>/,
            `<Default Extension="${ext}" ContentType="${contentType}"/></Types>`,
          );
          zip.file('[Content_Types].xml', ctXml);
        }
      }

      // Add relationship to word/_rels/document.xml.rels
      const relsPath = 'word/_rels/document.xml.rels';
      let relsXml =
        (await zip.file(relsPath)?.async('string')) ??
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
      let maxRid = 0;
      const ridRe = /\bId="rId(\d+)"/gi;
      let rm: RegExpExecArray | null;
      while ((rm = ridRe.exec(relsXml)) !== null) {
        maxRid = Math.max(maxRid, Number(rm[1]) || 0);
      }
      const newRelId = `rId${maxRid + 1}`;
      relsXml = relsXml.replace(
        /<\/Relationships>/,
        `<Relationship Id="${newRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaRelTarget}"/></Relationships>`,
      );
      zip.file(relsPath, relsXml);

      // Compute EMU size (max width 540px ~ 5.6 in so it fits page margins nicely)
      const detectedDims = detectImageDimensionsFromBytes(imgBytes);
      const naturalW = detectedDims?.width ?? 480;
      const naturalH = detectedDims?.height ?? 320;
      let targetW =
        typeof op.width_px === 'number' && op.width_px > 10
          ? Math.min(700, Math.round(op.width_px))
          : Math.min(540, naturalW);
      let targetH =
        typeof op.height_px === 'number' && op.height_px > 10
          ? Math.min(900, Math.round(op.height_px))
          : Math.max(24, Math.round((targetW * naturalH) / Math.max(1, naturalW)));
      const EMU_PER_PX = 9525;
      const cxEmu = targetW * EMU_PER_PX;
      const cyEmu = targetH * EMU_PER_PX;

      docXml = ensureDocxDrawingNamespaces(docXml);
      let maxDocPrId = 100;
      const docPrRe = /<wp:docPr\b[^>]*\bid="(\d+)"/gi;
      while ((rm = docPrRe.exec(docXml)) !== null) {
        maxDocPrId = Math.max(maxDocPrId, Number(rm[1]) || 100);
      }
      const imgParaXml = buildDocxImageParagraphXml({
        relId: newRelId,
        docPrId: maxDocPrId + 1,
        imageName: imageLabel || `image${mediaNum}.${ext}`,
        cxEmu,
        cyEmu,
        align: op.align ?? 'center',
      });
      const captionXml = op.caption
        ? buildDocxParagraphXml(op.caption, {
            style: { italic: true, color: '#64748B', fontSizePt: 9.5 },
            align: op.align ?? 'center',
          })
        : '';
      const frag = `${imgParaXml}${captionXml}`;

      const anchorText = String(op.after ?? op.anchor ?? op.match ?? '').trim();
      if (typeof op.paragraph_index === 'number' && op.paragraph_index >= 1) {
        const paras = findBalancedTagMatches(docXml, 'w:p');
        const target = paras[Math.floor(op.paragraph_index) - 1];
        if (target) {
          docXml = `${docXml.slice(0, target.end)}${frag}${docXml.slice(target.end)}`;
        } else {
          docXml = insertIntoDocxBodyEnd(docXml, frag);
        }
      } else if (anchorText) {
        const paras = findBalancedTagMatches(docXml, 'w:p');
        const target = paras.find((p) =>
          extractPlainTextFromXml(p.content, 'w:t')
            .toLowerCase()
            .includes(anchorText.toLowerCase()),
        );
        if (target) {
          docXml = `${docXml.slice(0, target.end)}${frag}${docXml.slice(target.end)}`;
        } else {
          docXml = insertIntoDocxBodyEnd(docXml, frag);
        }
      } else {
        docXml = insertIntoDocxBodyEnd(docXml, frag);
      }
      appliedCount += 1;
      summaries.push(
        `insert_image «${imageLabel || mediaRelTarget}» (${targetW}×${targetH}px${op.caption ? ', с подписью' : ''})`,
      );
    } else {
      warnings.push(`Операция «${op.op}» не применима к формату DOCX.`);
    }
  }

  zip.file('word/document.xml', docXml);
  for (const [name, xml] of headerFooterCache.entries()) {
    zip.file(name, xml);
  }
  return { appliedCount, summaries, warnings };
}

// ============================================================================
// XLSX In-Place Editor
// ============================================================================

interface XlsxSheetInfo {
  name: string;
  sheetId: string;
  rId: string;
  zipPath: string;
}

async function resolveXlsxSheets(zip: JSZip): Promise<XlsxSheetInfo[]> {
  const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  const relsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';

  const relMap = new Map<string, string>();
  const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/?>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = relRe.exec(relsXml)) !== null) {
    relMap.set(rm[1], rm[2]);
  }
  // Also match Target before Id
  const relReAlt = /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"[^>]*\/?>/gi;
  while ((rm = relReAlt.exec(relsXml)) !== null) {
    if (!relMap.has(rm[2])) relMap.set(rm[2], rm[1]);
  }

  const sheets: XlsxSheetInfo[] = [];
  const sheetRe = /<sheet\b([^>]+)\/?>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    const attrs = sm[1];
    const name = decodeXmlEntities(attrs.match(/\bname="([^"]*)"/i)?.[1] ?? '');
    const sheetId = attrs.match(/\bsheetId="([^"]*)"/i)?.[1] ?? String(sheets.length + 1);
    const rId = attrs.match(/\br:id="([^"]*)"/i)?.[1] ?? '';
    const target = relMap.get(rId) ?? `worksheets/sheet${sheets.length + 1}.xml`;
    const cleanTarget = target.replace(/^\/+/, '');
    const zipPath = cleanTarget.startsWith('xl/') ? cleanTarget : `xl/${cleanTarget}`;
    sheets.push({ name, sheetId, rId, zipPath });
  }
  return sheets;
}

function findXlsxSheet(sheets: XlsxSheetInfo[], selector?: string): XlsxSheetInfo | undefined {
  if (!selector || !selector.trim()) return sheets[0];
  const q = selector.trim().toLowerCase();
  return (
    sheets.find((s) => s.name.toLowerCase() === q) ??
    sheets.find((s) => s.name.toLowerCase().includes(q))
  );
}

function buildXlsxCellXml(
  ref: string,
  value: OfficeCellScalar,
  opts?: { styleAttr?: string; formula?: string },
): string {
  const sAttr = opts?.styleAttr ? ` s="${opts.styleAttr}"` : '';
  const explicitFormula =
    typeof opts?.formula === 'string' && opts.formula.trim()
      ? opts.formula.trim().replace(/^=/, '')
      : typeof value === 'string' && value.startsWith('=') && value.length > 1
        ? value.slice(1).trim()
        : null;

  if (explicitFormula) {
    return `<c r="${ref}"${sAttr}><f>${escapeXml(explicitFormula)}</f></c>`;
  }
  if (value === null || value === undefined || value === '') {
    return `<c r="${ref}"${sAttr}/>`;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}"${sAttr} t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
}

function setXlsxCellInSheetXml(
  sheetXml: string,
  col: number,
  row: number,
  value: OfficeCellScalar,
  formula?: string,
  fallbackStyle?: string,
): string {
  const ref = `${colNumberToLetters(col)}${row}`;
  const sheetDataMatch = sheetXml.match(/<sheetData(?:\s[^>]*)?>([\s\S]*?)<\/sheetData>/);
  let innerData: string;
  let dataStart: number;
  let dataEnd: number;
  let dataOpenTag = '<sheetData>';

  if (sheetDataMatch && typeof sheetDataMatch.index === 'number') {
    innerData = sheetDataMatch[1];
    dataStart = sheetDataMatch.index;
    dataEnd = sheetDataMatch.index + sheetDataMatch[0].length;
    dataOpenTag = sheetDataMatch[0].slice(0, sheetDataMatch[0].indexOf('>') + 1);
  } else {
    const emptyData = sheetXml.match(/<sheetData(?:\s[^>]*)?\/>/);
    if (!emptyData || typeof emptyData.index !== 'number') {
      throw new Error('В листе XLSX отсутствует блок <sheetData>');
    }
    innerData = '';
    dataStart = emptyData.index;
    dataEnd = emptyData.index + emptyData[0].length;
  }

  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g;
  const parsedRows: Array<{ rowNum: number; openAttrs: string; content: string }> = [];
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(innerData)) !== null) {
    const attrs = rm[1] ?? rm[3] ?? '';
    const rNum = Number(attrs.match(/\br="(\d+)"/)?.[1] ?? 0);
    if (rNum > 0) {
      parsedRows.push({
        rowNum: rNum,
        openAttrs: attrs.trim(),
        content: rm[2] ?? '',
      });
    }
  }

  let targetRow = parsedRows.find((r) => r.rowNum === row);
  if (!targetRow) {
    targetRow = { rowNum: row, openAttrs: `r="${row}"`, content: '' };
    parsedRows.push(targetRow);
    parsedRows.sort((a, b) => a.rowNum - b.rowNum);
  }

  const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g;
  const cells: Array<{ colNum: number; raw: string; styleAttr?: string }> = [];
  let cm: RegExpExecArray | null;
  while ((cm = cellRe.exec(targetRow.content)) !== null) {
    const attrs = cm[1] ?? cm[3] ?? '';
    const cRef = attrs.match(/\br="([A-Z]+\d+)"/i)?.[1] ?? '';
    const parsedRef = parseSpreadsheetCellRef(cRef);
    if (!parsedRef) continue;
    const styleAttr = attrs.match(/\bs="(\d+)"/)?.[1];
    cells.push({ colNum: parsedRef.col, raw: cm[0], styleAttr });
  }

  const existingIdx = cells.findIndex((c) => c.colNum === col);
  const styleAttr =
    existingIdx >= 0 ? cells[existingIdx].styleAttr : fallbackStyle;
  const newCellXml = buildXlsxCellXml(ref, value, { styleAttr, formula });

  if (existingIdx >= 0) {
    cells[existingIdx] = { colNum: col, raw: newCellXml, styleAttr };
  } else {
    cells.push({ colNum: col, raw: newCellXml, styleAttr });
    cells.sort((a, b) => a.colNum - b.colNum);
  }

  targetRow.content = cells.map((c) => c.raw).join('');

  const rebuiltRows = parsedRows
    .map((r) => `<row ${r.openAttrs}>${r.content}</row>`)
    .join('');

  let updated = `${sheetXml.slice(0, dataStart)}${dataOpenTag}${rebuiltRows}</sheetData>${sheetXml.slice(dataEnd)}`;

  // Refresh <dimension ref="..."/> if present so Excel renders new extents immediately
  const maxRow = parsedRows.reduce((m, r) => Math.max(m, r.rowNum), row);
  let maxCol = col;
  const anyCellRefRe = /\br="([A-Z]+)\d+"/g;
  let acm: RegExpExecArray | null;
  while ((acm = anyCellRefRe.exec(rebuiltRows)) !== null) {
    const cn = lettersToColNumber(acm[1]);
    if (cn > maxCol) maxCol = cn;
  }
  const newDim = `A1:${colNumberToLetters(maxCol)}${maxRow}`;
  if (/<dimension\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<dimension\b[^>]*\/>/, `<dimension ref="${newDim}"/>`);
  }
  return updated;
}

function getXlsxMaxRowAndLastRowStyles(sheetXml: string): {
  maxRow: number;
  lastRowStyles: Map<number, string>;
} {
  let maxRow = 0;
  let lastRowContent = '';
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(sheetXml)) !== null) {
    const rNum = Number(rm[1].match(/\br="(\d+)"/)?.[1] ?? 0);
    if (rNum > maxRow) {
      maxRow = rNum;
      lastRowContent = rm[2];
    }
  }
  const lastRowStyles = new Map<number, string>();
  const cellRe = /<c\b([^>]*)/g;
  let cm: RegExpExecArray | null;
  while ((cm = cellRe.exec(lastRowContent)) !== null) {
    const cRef = cm[1].match(/\br="([A-Z]+\d+)"/i)?.[1] ?? '';
    const sAttr = cm[1].match(/\bs="(\d+)"/)?.[1];
    const parsed = parseSpreadsheetCellRef(cRef);
    if (parsed && sAttr) {
      lastRowStyles.set(parsed.col, sAttr);
    }
  }
  return { maxRow, lastRowStyles };
}

function deleteXlsxRowInSheetXml(sheetXml: string, rowToDelete: number): { xml: string; deleted: boolean } {
  const sheetDataMatch = sheetXml.match(/<sheetData(?:\s[^>]*)?>([\s\S]*?)<\/sheetData>/);
  if (!sheetDataMatch || typeof sheetDataMatch.index !== 'number') {
    return { xml: sheetXml, deleted: false };
  }
  const dataStart = sheetDataMatch.index;
  const dataEnd = sheetDataMatch.index + sheetDataMatch[0].length;
  const dataOpenTag = sheetDataMatch[0].slice(0, sheetDataMatch[0].indexOf('>') + 1);
  const innerData = sheetDataMatch[1];

  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g;
  let deleted = false;
  const nextRows: string[] = [];
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(innerData)) !== null) {
    const attrs = rm[1] ?? rm[3] ?? '';
    const rNum = Number(attrs.match(/\br="(\d+)"/)?.[1] ?? 0);
    if (rNum === rowToDelete) {
      deleted = true;
      continue;
    }
    if (rNum > rowToDelete) {
      const shiftedNum = rNum - 1;
      const shiftedAttrs = attrs.replace(/\br="\d+"/, `r="${shiftedNum}"`);
      const body = (rm[2] ?? '').replace(/\br="([A-Z]+)(\d+)"/g, (_, colLetters, rowDigits) => {
        const oldR = Number(rowDigits);
        return `r="${colLetters}${oldR > rowToDelete ? oldR - 1 : oldR}"`;
      });
      nextRows.push(rm[2] !== undefined ? `<row${shiftedAttrs}>${body}</row>` : `<row${shiftedAttrs}/>`);
    } else {
      nextRows.push(rm[0]);
    }
  }
  if (!deleted) return { xml: sheetXml, deleted: false };
  const updated = `${sheetXml.slice(0, dataStart)}${dataOpenTag}${nextRows.join('')}</sheetData>${sheetXml.slice(dataEnd)}`;
  return { xml: updated, deleted: true };
}

function parseSharedStrings(sharedXml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(sharedXml)) !== null) {
    strings.push(extractPlainTextFromXml(m[1], 't'));
  }
  return strings;
}

async function editXlsxArchive(
  zip: JSZip,
  operations: OfficeDocumentEditOperation[],
): Promise<{ appliedCount: number; summaries: string[]; warnings: string[] }> {
  let sheets = await resolveXlsxSheets(zip);
  if (sheets.length === 0) {
    throw new Error('В XLSX не найдено ни одного листа.');
  }

  const sheetXmlCache = new Map<string, string>();
  const getSheetXml = async (zipPath: string): Promise<string> => {
    if (!sheetXmlCache.has(zipPath)) {
      const entry = zip.file(zipPath);
      if (!entry) throw new Error(`Файл листа ${zipPath} не найден в архиве XLSX.`);
      sheetXmlCache.set(zipPath, await entry.async('string'));
    }
    return sheetXmlCache.get(zipPath)!;
  };

  let wbXml = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  let wbRelsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
  let contentTypesXml = (await zip.file('[Content_Types].xml')?.async('string')) ?? '';
  let sharedStringsXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  let stylesXml = await zip.file('xl/styles.xml')?.async('string');
  let wbModified = false;
  let sharedModified = false;
  let stylesModified = false;
  const createdStyleMap = new Map<string, string>();

  const ensureXlsxStyleIndex = (spec: {
    color?: string;
    background?: string;
    bold?: boolean;
    italic?: boolean;
    fontSizePt?: number;
    fontFamily?: string;
  }): string | undefined => {
    const colorHex = normalizeOfficeColorHex(spec.color);
    const bgHex = normalizeOfficeColorHex(spec.background);
    const safeFont = sanitizeOfficeFontFamily(spec.fontFamily);
    const fontSz =
      typeof spec.fontSizePt === 'number' && Number.isFinite(spec.fontSizePt) && spec.fontSizePt > 0
        ? spec.fontSizePt
        : undefined;
    if (!colorHex && !bgHex && !spec.bold && !spec.italic && !safeFont && !fontSz) return undefined;
    if (!stylesXml) return undefined;
    const key = `${colorHex ?? ''}|${bgHex ?? ''}|${spec.bold ? 1 : 0}|${spec.italic ? 1 : 0}|${safeFont ?? ''}|${fontSz ?? ''}`;
    if (createdStyleMap.has(key)) return createdStyleMap.get(key);

    let fontId = 0;
    if (colorHex || spec.bold || spec.italic || safeFont || fontSz) {
      const fontsMatch = stylesXml.match(/<fonts\b[^>]*>([\s\S]*?)<\/fonts>/);
      if (fontsMatch) {
        const existingFonts = (fontsMatch[1].match(/<font\b[\s\S]*?<\/font>|<font\b[^>]*\/>/g) ?? []).length;
        fontId = existingFonts;
        const newFont = `<font>${spec.bold ? '<b/>' : ''}${spec.italic ? '<i/>' : ''}<sz val="${fontSz ?? 11}"/>${colorHex ? `<color rgb="FF${colorHex}"/>` : ''}<name val="${escapeXml(safeFont ?? 'Calibri')}"/></font>`;
        const nextCount = existingFonts + 1;
        const updatedFonts = fontsMatch[0]
          .replace(/count="\d+"/, `count="${nextCount}"`)
          .replace('</fonts>', `${newFont}</fonts>`);
        stylesXml = stylesXml.replace(fontsMatch[0], updatedFonts);
      }
    }

    let fillId = 0;
    if (bgHex) {
      const fillsMatch = stylesXml.match(/<fills\b[^>]*>([\s\S]*?)<\/fills>/);
      if (fillsMatch) {
        const existingFills = (fillsMatch[1].match(/<fill\b[\s\S]*?<\/fill>|<fill\b[^>]*\/>/g) ?? []).length;
        fillId = existingFills;
        const newFill = `<fill><patternFill patternType="solid"><fgColor rgb="FF${bgHex}"/><bgColor indexed="64"/></patternFill></fill>`;
        const nextCount = existingFills + 1;
        const updatedFills = fillsMatch[0]
          .replace(/count="\d+"/, `count="${nextCount}"`)
          .replace('</fills>', `${newFill}</fills>`);
        stylesXml = stylesXml.replace(fillsMatch[0], updatedFills);
      }
    }

    const xfsMatch = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (!xfsMatch) return undefined;
    const existingXfs = (xfsMatch[1].match(/<xf\b[\s\S]*?<\/xf>|<xf\b[^>]*\/>/g) ?? []).length;
    const xfIdx = String(existingXfs);
    const newXf = `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"${fontId > 0 ? ' applyFont="1"' : ''}${fillId > 0 ? ' applyFill="1"' : ''}/>`;
    const nextXfCount = existingXfs + 1;
    const updatedXfs = xfsMatch[0]
      .replace(/count="\d+"/, `count="${nextXfCount}"`)
      .replace('</cellXfs>', `${newXf}</cellXfs>`);
    stylesXml = stylesXml.replace(xfsMatch[0], updatedXfs);
    stylesModified = true;
    createdStyleMap.set(key, xfIdx);
    return xfIdx;
  };

  const summaries: string[] = [];
  const warnings: string[] = [];
  let appliedCount = 0;

  for (const op of operations) {
    if (op.op === 'set_cell' || op.op === 'set_cells') {
      const list =
        op.op === 'set_cells' && Array.isArray(op.cells)
          ? op.cells
          : [
              {
                sheet: op.sheet,
                cell: op.cell,
                row: op.row,
                col: op.col,
                value: op.value,
                formula: op.formula,
                color: op.color,
                background: op.background ?? op.highlight,
                bold: op.bold,
                italic: op.italic,
                font_size: op.font_size,
                font_family: op.font_family ?? op.font_name ?? op.font,
              },
            ];
      let written = 0;
      for (const item of list) {
        const targetSheet = findXlsxSheet(sheets, item.sheet ?? op.sheet);
        if (!targetSheet) {
          warnings.push(`Лист «${item.sheet ?? op.sheet}» не найден.`);
          continue;
        }
        const coord = item.cell
          ? parseSpreadsheetCellRef(item.cell)
          : item.row && item.col
            ? { row: Math.floor(item.row), col: Math.floor(item.col) }
            : null;
        if (!coord) {
          warnings.push(`Некорректный адрес ячейки: ${item.cell ?? `R${item.row}C${item.col}`}`);
          continue;
        }
        const explicitStyleIdx = ensureXlsxStyleIndex({
          color: item.color ?? op.color,
          background: item.background ?? op.background ?? op.highlight,
          bold: item.bold ?? op.bold,
          italic: item.italic ?? op.italic,
          fontSizePt: item.font_size ?? op.font_size,
          fontFamily: item.font_family ?? op.font_family ?? op.font_name ?? op.font,
        });
        const curXml = await getSheetXml(targetSheet.zipPath);
        let nextXml = setXlsxCellInSheetXml(
          curXml,
          coord.col,
          coord.row,
          item.value,
          item.formula,
          explicitStyleIdx,
        );
        if (explicitStyleIdx) {
          const ref = `${colNumberToLetters(coord.col)}${coord.row}`;
          nextXml = nextXml.replace(
            new RegExp(`<c r="${ref}"(?: s="\\d+")?`),
            `<c r="${ref}" s="${explicitStyleIdx}"`,
          );
        }
        sheetXmlCache.set(targetSheet.zipPath, nextXml);
        written += 1;
      }
      if (written > 0) {
        appliedCount += written;
        summaries.push(`${op.op}: обновлено ${written} яч.`);
      }
    } else if (op.op === 'append_row' || op.op === 'append_rows') {
      const targetSheet = findXlsxSheet(sheets, op.sheet);
      if (!targetSheet) {
        warnings.push(`Лист «${op.sheet}» не найден.`);
        continue;
      }
      const rowsToAppend: OfficeCellScalar[][] =
        op.op === 'append_rows' && Array.isArray(op.rows)
          ? op.rows
          : Array.isArray(op.values)
            ? [op.values]
            : [];
      if (rowsToAppend.length === 0) continue;
      let xml = await getSheetXml(targetSheet.zipPath);
      const { maxRow, lastRowStyles } = getXlsxMaxRowAndLastRowStyles(xml);
      let curRow = maxRow;
      for (const rowValues of rowsToAppend) {
        curRow += 1;
        for (let ci = 0; ci < rowValues.length; ci += 1) {
          xml = setXlsxCellInSheetXml(
            xml,
            ci + 1,
            curRow,
            rowValues[ci],
            undefined,
            lastRowStyles.get(ci + 1),
          );
        }
      }
      sheetXmlCache.set(targetSheet.zipPath, xml);
      appliedCount += rowsToAppend.length;
      summaries.push(`${op.op} («${targetSheet.name}»): добавлено ${rowsToAppend.length} стр.`);
    } else if (op.op === 'delete_row') {
      const targetSheet = findXlsxSheet(sheets, op.sheet);
      const rowNum = Math.floor(op.row ?? 0);
      if (!targetSheet || rowNum < 1) {
        warnings.push(`delete_row: некорректный лист или строка ${op.row}.`);
        continue;
      }
      const xml = await getSheetXml(targetSheet.zipPath);
      const res = deleteXlsxRowInSheetXml(xml, rowNum);
      if (res.deleted) {
        sheetXmlCache.set(targetSheet.zipPath, res.xml);
        appliedCount += 1;
        summaries.push(`delete_row («${targetSheet.name}», строка ${rowNum})`);
      } else {
        warnings.push(`delete_row: строка ${rowNum} не найдена на листе «${targetSheet.name}».`);
      }
    } else if (op.op === 'replace_text') {
      const find = String(op.find ?? '');
      const replace = String(op.replace ?? '');
      if (!find) continue;
      const re = buildSearchRegex(find, {
        match_regex: op.match_regex,
        case_insensitive: op.case_insensitive,
        global: op.replace_all !== false,
      });
      let count = 0;

      if (!op.sheet && sharedStringsXml) {
        // Global replace across workbook: patch sharedStrings.xml directly
        const siRe = /(<si\b[^>]*>)([\s\S]*?)(<\/si>)/g;
        sharedStringsXml = sharedStringsXml.replace(siRe, (full, open, inner, close) => {
          const text = extractPlainTextFromXml(inner, 't');
          re.lastIndex = 0;
          if (!re.test(text)) return full;
          re.lastIndex = 0;
          const replaced = text.replace(re, () => {
            count += 1;
            return replace;
          });
          sharedModified = true;
          return `${open}<t xml:space="preserve">${escapeXml(replaced)}</t>${close}`;
        });
      }

      const targetSheets = op.sheet
        ? [findXlsxSheet(sheets, op.sheet)].filter((s): s is XlsxSheetInfo => Boolean(s))
        : sheets;
      const sharedList = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];

      for (const sh of targetSheets) {
        let xml = await getSheetXml(sh.zipPath);
        let changedSheet = false;
        // 1. Replace inline strings (<is><t>...</t></is>)
        xml = xml.replace(/(<is>)([\s\S]*?)(<\/is>)/g, (full, open, inner, close) => {
          const text = extractPlainTextFromXml(inner, 't');
          re.lastIndex = 0;
          if (!re.test(text)) return full;
          re.lastIndex = 0;
          const replaced = text.replace(re, () => {
            count += 1;
            return replace;
          });
          changedSheet = true;
          return `${open}<t xml:space="preserve">${escapeXml(replaced)}</t>${close}`;
        });
        // 2. If targeting a specific sheet, convert matching shared-string cells on this sheet to inlineStr
        if (op.sheet && sharedList.length > 0) {
          xml = xml.replace(
            /<c\b([^>]*\bt="s"[^>]*)><v>(\d+)<\/v><\/c>/g,
            (full, attrs, idxStr) => {
              const idx = Number(idxStr);
              const original = sharedList[idx];
              if (typeof original !== 'string') return full;
              re.lastIndex = 0;
              if (!re.test(original)) return full;
              re.lastIndex = 0;
              const replaced = original.replace(re, () => {
                count += 1;
                return replace;
              });
              changedSheet = true;
              const nextAttrs = String(attrs).replace(/\bt="s"/, 't="inlineStr"');
              return `<c${nextAttrs}><is><t xml:space="preserve">${escapeXml(replaced)}</t></is></c>`;
            },
          );
        }
        if (changedSheet) {
          sheetXmlCache.set(sh.zipPath, xml);
        }
      }
      if (count > 0) {
        appliedCount += count;
        summaries.push(`replace_text «${find.slice(0, 35)}» → «${replace.slice(0, 35)}»: ${count} зам.`);
      } else {
        warnings.push(`replace_text: «${find.slice(0, 50)}» не найдено в XLSX.`);
      }
    } else if (op.op === 'rename_sheet') {
      const targetSheet = findXlsxSheet(sheets, op.sheet);
      const newName = String(op.new_name ?? op.title ?? '').trim().slice(0, 31);
      if (!targetSheet || !newName) {
        warnings.push('rename_sheet: укажите sheet и new_name.');
        continue;
      }
      const oldAttr = `name="${escapeXml(targetSheet.name)}"`;
      if (wbXml.includes(oldAttr)) {
        wbXml = wbXml.replace(oldAttr, `name="${escapeXml(newName)}"`);
        targetSheet.name = newName;
        wbModified = true;
        appliedCount += 1;
        summaries.push(`rename_sheet → «${newName}»`);
      }
    } else if (op.op === 'add_sheet') {
      const newName = String(op.new_name ?? op.sheet ?? op.title ?? `Лист ${sheets.length + 1}`)
        .trim()
        .slice(0, 31);
      const existingNums = Object.keys(zip.files)
        .map((k) => k.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i)?.[1])
        .filter(Boolean)
        .map(Number);
      const nextSheetFileNum = Math.max(sheets.length, ...existingNums, 0) + 1;
      const nextSheetId =
        Math.max(...sheets.map((s) => Number(s.sheetId) || 0), 0) + 1;
      const existingRIds = Array.from(wbRelsXml.matchAll(/\bId="rId(\d+)"/g)).map((m) =>
        Number(m[1]),
      );
      const nextRId = `rId${Math.max(0, ...existingRIds) + 1}`;
      const newRelTarget = `worksheets/sheet${nextSheetFileNum}.xml`;
      const newZipPath = `xl/${newRelTarget}`;

      let newSheetXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>';

      const allRows: OfficeCellScalar[][] = [];
      if (Array.isArray(op.headers) && op.headers.length > 0) allRows.push(op.headers);
      if (Array.isArray(op.rows)) allRows.push(...op.rows);
      for (let ri = 0; ri < allRows.length; ri += 1) {
        const rowVals = allRows[ri];
        for (let ci = 0; ci < rowVals.length; ci += 1) {
          newSheetXml = setXlsxCellInSheetXml(newSheetXml, ci + 1, ri + 1, rowVals[ci]);
        }
      }
      sheetXmlCache.set(newZipPath, newSheetXml);

      wbXml = wbXml.replace(
        '</sheets>',
        `<sheet name="${escapeXml(newName)}" sheetId="${nextSheetId}" r:id="${nextRId}"/></sheets>`,
      );
      wbRelsXml = wbRelsXml.replace(
        '</Relationships>',
        `<Relationship Id="${nextRId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${newRelTarget}"/></Relationships>`,
      );
      if (contentTypesXml && !contentTypesXml.includes(`/xl/${newRelTarget}`)) {
        contentTypesXml = contentTypesXml.replace(
          '</Types>',
          `<Override PartName="/xl/${newRelTarget}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
        );
      }
      sheets = [
        ...sheets,
        { name: newName, sheetId: String(nextSheetId), rId: nextRId, zipPath: newZipPath },
      ];
      wbModified = true;
      appliedCount += 1;
      summaries.push(`add_sheet «${newName}» (${allRows.length} стр.)`);
    } else {
      warnings.push(`Операция «${op.op}» не применима к формату XLSX.`);
    }
  }

  for (const [path, xml] of sheetXmlCache.entries()) {
    zip.file(path, xml);
  }
  if (sharedModified && sharedStringsXml) {
    zip.file('xl/sharedStrings.xml', sharedStringsXml);
  }
  if (stylesModified && stylesXml) {
    zip.file('xl/styles.xml', stylesXml);
  }
  if (wbModified) {
    zip.file('xl/workbook.xml', wbXml);
    zip.file('xl/_rels/workbook.xml.rels', wbRelsXml);
    if (contentTypesXml) zip.file('[Content_Types].xml', contentTypesXml);
  }

  return { appliedCount, summaries, warnings };
}

// ============================================================================
// PPTX In-Place Editor
// ============================================================================

interface PptxSlideInfo {
  index: number; // 1-based visual order
  sldId: string;
  rId: string;
  zipPath: string;
  notesZipPath?: string;
}

async function resolvePptxSlides(zip: JSZip): Promise<PptxSlideInfo[]> {
  const presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const relsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';

  const relMap = new Map<string, string>();
  const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/?>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = relRe.exec(relsXml)) !== null) {
    relMap.set(rm[1], rm[2]);
  }
  const relReAlt = /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"[^>]*\/?>/gi;
  while ((rm = relReAlt.exec(relsXml)) !== null) {
    if (!relMap.has(rm[2])) relMap.set(rm[2], rm[1]);
  }

  const slides: PptxSlideInfo[] = [];
  const sldIdRe = /<p:sldId\b([^>]+)\/?>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sldIdRe.exec(presXml)) !== null) {
    const attrs = sm[1];
    const sldId = attrs.match(/\bid="(\d+)"/)?.[1] ?? '';
    const rId = attrs.match(/\br:id="([^"]+)"/)?.[1] ?? '';
    const target = relMap.get(rId);
    if (!target) continue;
    const cleanTarget = target.replace(/^\/+/, '');
    const zipPath = cleanTarget.startsWith('ppt/') ? cleanTarget : `ppt/${cleanTarget}`;
    const fileBase = zipPath.split('/').pop() ?? '';
    const slideRelsPath = `ppt/slides/_rels/${fileBase}.rels`;
    let notesZipPath: string | undefined;
    const slideRelsXml = await zip.file(slideRelsPath)?.async('string');
    if (slideRelsXml) {
      const notesTarget = slideRelsXml.match(
        /notesSlide[^"]+\.xml/i,
      )?.[0];
      if (notesTarget) {
        const cleanNotes = notesTarget.replace(/^\.\.\//, '');
        notesZipPath = cleanNotes.startsWith('ppt/') ? cleanNotes : `ppt/notesSlides/${cleanNotes.split('/').pop()}`;
      }
    }
    slides.push({
      index: slides.length + 1,
      sldId,
      rId,
      zipPath,
      notesZipPath,
    });
  }
  return slides;
}

function buildPptxParagraphXml(text: string, pPrXml = '', rPrXml = ''): string {
  return `<a:p>${pPrXml}<a:r>${rPrXml}<a:t>${escapeXml(text)}</a:t></a:r></a:p>`;
}

function updatePptxShapeParagraphs(
  slideXml: string,
  shapeIndex: number,
  lines: string[],
  mode: 'replace' | 'append',
): { xml: string; updated: boolean } {
  const shapes = findBalancedTagMatches(slideXml, 'p:sp');
  const textShapes = shapes.filter((s) => s.content.includes('<p:txBody'));
  const target = textShapes[shapeIndex];
  if (!target) return { xml: slideXml, updated: false };

  const txMatch = target.content.match(/<p:txBody(?:\s[^>]*)?>([\s\S]*?)<\/p:txBody>/);
  if (!txMatch || typeof txMatch.index !== 'number') return { xml: slideXml, updated: false };

  const txInner = txMatch[1];
  const existingParas = findBalancedTagMatches(txInner, 'a:p');
  const samplePara = existingParas[existingParas.length - 1]?.content ?? existingParas[0]?.content ?? '';
  const pPr = samplePara.match(/<a:pPr[\s\S]*?<\/a:pPr>/)?.[0] ?? '';
  const rPr = samplePara.match(/<a:rPr[\s\S]*?<\/a:rPr>/)?.[0] ?? '';
  const newParasXml = lines.map((line) => buildPptxParagraphXml(line, pPr, rPr)).join('');

  let nextTxInner: string;
  if (mode === 'append' && existingParas.length > 0) {
    const lastEnd = existingParas[existingParas.length - 1].end;
    nextTxInner = `${txInner.slice(0, lastEnd)}${newParasXml}${txInner.slice(lastEnd)}`;
  } else {
    const bodyPr = txInner.match(/<a:bodyPr[\s\S]*?(?:\/>|<\/a:bodyPr>)/)?.[0] ?? '<a:bodyPr/>';
    const lstStyle = txInner.match(/<a:lstStyle[\s\S]*?(?:\/>|<\/a:lstStyle>)/)?.[0] ?? '<a:lstStyle/>';
    nextTxInner = `${bodyPr}${lstStyle}${newParasXml}`;
  }

  const nextShape =
    target.content.slice(0, txMatch.index) +
    `<p:txBody>${nextTxInner}</p:txBody>` +
    target.content.slice(txMatch.index + txMatch[0].length);

  return {
    xml: slideXml.slice(0, target.start) + nextShape + slideXml.slice(target.end),
    updated: true,
  };
}

async function editPptxArchive(
  zip: JSZip,
  operations: OfficeDocumentEditOperation[],
): Promise<{ appliedCount: number; summaries: string[]; warnings: string[] }> {
  let slides = await resolvePptxSlides(zip);
  if (slides.length === 0) {
    throw new Error('В PPTX не найдено ни одного слайда.');
  }
  const xmlCache = new Map<string, string>();
  const getXml = async (path: string): Promise<string> => {
    if (!xmlCache.has(path)) {
      const entry = zip.file(path);
      if (!entry) throw new Error(`Файл ${path} не найден в архиве PPTX.`);
      xmlCache.set(path, await entry.async('string'));
    }
    return xmlCache.get(path)!;
  };

  let presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  let presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';
  let contentTypesXml = (await zip.file('[Content_Types].xml')?.async('string')) ?? '';
  let presModified = false;

  const summaries: string[] = [];
  const warnings: string[] = [];
  let appliedCount = 0;

  for (const op of operations) {
    if (op.op === 'replace_text') {
      const find = String(op.find ?? '');
      const replace = String(op.replace ?? '');
      if (!find) continue;
      const targets = op.slide
        ? slides.filter((s) => s.index === Math.floor(op.slide!))
        : slides;
      let count = 0;
      for (const s of targets) {
        const sXml = await getXml(s.zipPath);
        const res = replaceTextInXmlParagraphs(sXml, 'a:p', 'a:t', find, replace, {
          replace_all: op.replace_all,
          case_insensitive: op.case_insensitive,
          match_regex: op.match_regex,
        });
        if (res.replacements > 0) {
          xmlCache.set(s.zipPath, res.xml);
          count += res.replacements;
        }
        if (op.include_notes && s.notesZipPath && zip.file(s.notesZipPath)) {
          const nXml = await getXml(s.notesZipPath);
          const nRes = replaceTextInXmlParagraphs(nXml, 'a:p', 'a:t', find, replace, {
            replace_all: op.replace_all,
            case_insensitive: op.case_insensitive,
            match_regex: op.match_regex,
          });
          if (nRes.replacements > 0) {
            xmlCache.set(s.notesZipPath, nRes.xml);
            count += nRes.replacements;
          }
        }
      }
      if (count > 0) {
        appliedCount += count;
        summaries.push(`replace_text «${find.slice(0, 35)}» → «${replace.slice(0, 35)}»: ${count} зам.`);
      } else {
        warnings.push(`replace_text: «${find.slice(0, 50)}» не найдено в PPTX.`);
      }
    } else if (op.op === 'style_text' || op.op === 'format_paragraph') {
      const style = extractOpRichStyle(op);
      const needle = String(op.find ?? op.match ?? '');
      if (!hasAnyRichStyle(style) || !needle) {
        warnings.push(`${op.op}: укажите find/match и параметры стиля (color, bold, italic, underline, font_size).`);
        continue;
      }
      const targets = op.slide
        ? slides.filter((s) => s.index === Math.floor(op.slide!))
        : slides;
      const testRe = buildSearchRegex(needle, {
        match_regex: op.match_regex,
        case_insensitive: op.case_insensitive,
        global: false,
      });
      let styledCount = 0;
      for (const s of targets) {
        const sXml = await getXml(s.zipPath);
        const paras = findBalancedTagMatches(sXml, 'a:p');
        let nextSlideXml = sXml;
        for (let i = paras.length - 1; i >= 0; i -= 1) {
          const p = paras[i];
          if (!testRe.test(extractPlainTextFromXml(p.content, 'a:t'))) continue;
          const updatedP = p.content.replace(/<a:r(?:\s[^>]*)?>([\s\S]*?)<\/a:r>/g, (fullRun, inner) => {
            if (!/<a:t(?:\s|>)/.test(inner)) return fullRun;
            const extraAttrs = [
              style.bold === true ? ' b="1"' : style.bold === false ? ' b="0"' : '',
              style.italic === true ? ' i="1"' : style.italic === false ? ' i="0"' : '',
              style.underline === true ? ' u="sng"' : style.underline === false ? ' u="none"' : '',
              style.fontSizePt ? ` sz="${Math.round(style.fontSizePt * 100)}"` : '',
            ].join('');
            const colorTag = style.color
              ? `<a:solidFill><a:srgbClr val="${style.color}"/></a:solidFill>`
              : '';
            const fontTag = style.fontFamily
              ? `<a:latin typeface="${escapeXml(style.fontFamily)}"/><a:cs typeface="${escapeXml(style.fontFamily)}"/>`
              : '';
            const rPrMatch = inner.match(/<a:rPr\b([^>]*)(?:\/>|>([\s\S]*?)<\/a:rPr>)/);
            if (rPrMatch) {
              const oldAttrs = rPrMatch[1] ?? '';
              let oldInner = rPrMatch[2] ?? '';
              if (colorTag) {
                oldInner = oldInner.replace(/<a:solidFill[\s\S]*?<\/a:solidFill>/g, '') + colorTag;
              }
              if (fontTag) {
                oldInner =
                  oldInner.replace(/<a:(?:latin|cs)\b[^>]*\/>/g, '') + fontTag;
              }
              let nextAttrs = oldAttrs;
              if (style.bold === true) nextAttrs = nextAttrs.replace(/\bb="[^"]*"/g, '') + ' b="1"';
              else if (style.bold === false) nextAttrs = nextAttrs.replace(/\bb="[^"]*"/g, '') + ' b="0"';
              if (style.italic === true) nextAttrs = nextAttrs.replace(/\bi="[^"]*"/g, '') + ' i="1"';
              else if (style.italic === false) nextAttrs = nextAttrs.replace(/\bi="[^"]*"/g, '') + ' i="0"';
              if (style.underline === true) nextAttrs = nextAttrs.replace(/\bu="[^"]*"/g, '') + ' u="sng"';
              else if (style.underline === false) nextAttrs = nextAttrs.replace(/\bu="[^"]*"/g, '') + ' u="none"';
              if (style.fontSizePt) {
                nextAttrs =
                  nextAttrs.replace(/\bsz="[^"]*"/g, '') +
                  ` sz="${Math.round(style.fontSizePt * 100)}"`;
              }
              const nextRPr = oldInner ? `<a:rPr${nextAttrs}>${oldInner}</a:rPr>` : `<a:rPr${nextAttrs}/>`;
              return fullRun.replace(rPrMatch[0], nextRPr);
            }
            const nextInner = `${colorTag}${fontTag}`;
            const nextRPr = nextInner
              ? `<a:rPr lang="ru-RU"${extraAttrs}>${nextInner}</a:rPr>`
              : `<a:rPr lang="ru-RU"${extraAttrs}/>`;
            return fullRun.replace(/^<a:r(?:\s[^>]*)?>/, (open) => `${open}${nextRPr}`);
          });
          nextSlideXml = nextSlideXml.slice(0, p.start) + updatedP + nextSlideXml.slice(p.end);
          styledCount += 1;
        }
        if (nextSlideXml !== sXml) {
          xmlCache.set(s.zipPath, nextSlideXml);
        }
      }
      if (styledCount > 0) {
        appliedCount += styledCount;
        summaries.push(`${op.op} (PPTX): оформлено ${styledCount} абз.`);
      } else {
        warnings.push(`${op.op}: «${needle.slice(0, 50)}» не найдено в PPTX.`);
      }
    } else if (op.op === 'set_slide_title') {
      const sNum = Math.floor(op.slide ?? 1);
      const slide = slides[sNum - 1];
      const title = String(op.title ?? op.text ?? '');
      if (!slide || !title) {
        warnings.push(`set_slide_title: слайд #${sNum} не найден или пустой title.`);
        continue;
      }
      const sXml = await getXml(slide.zipPath);
      const res = updatePptxShapeParagraphs(sXml, 0, [title], 'replace');
      if (res.updated) {
        xmlCache.set(slide.zipPath, res.xml);
        appliedCount += 1;
        summaries.push(`set_slide_title (слайд ${sNum}): «${title.slice(0, 40)}»`);
      }
    } else if (op.op === 'set_slide_bullets' || op.op === 'append_slide_bullets') {
      const sNum = Math.floor(op.slide ?? 1);
      const slide = slides[sNum - 1];
      const bullets = (op.bullets ?? op.paragraphs ?? []).map((b) => String(b ?? '').trim()).filter(Boolean);
      if (!slide || bullets.length === 0) {
        warnings.push(`${op.op}: слайд #${sNum} не найден или пустой список bullets.`);
        continue;
      }
      const sXml = await getXml(slide.zipPath);
      // Prefer body text shape (index 1); fall back to 0 if slide has only 1 text shape
      let res = updatePptxShapeParagraphs(
        sXml,
        1,
        bullets,
        op.op === 'append_slide_bullets' ? 'append' : 'replace',
      );
      if (!res.updated) {
        res = updatePptxShapeParagraphs(
          sXml,
          0,
          bullets,
          op.op === 'append_slide_bullets' ? 'append' : 'replace',
        );
      }
      if (res.updated) {
        xmlCache.set(slide.zipPath, res.xml);
        appliedCount += bullets.length;
        summaries.push(`${op.op} (слайд ${sNum}): ${bullets.length} п.`);
      }
    } else if (op.op === 'set_slide_notes') {
      const sNum = Math.floor(op.slide ?? 1);
      const slide = slides[sNum - 1];
      const notesText = String(op.notes ?? op.text ?? '');
      if (!slide || !slide.notesZipPath || !zip.file(slide.notesZipPath)) {
        warnings.push(`set_slide_notes: у слайда #${sNum} нет notesSlide.xml.`);
        continue;
      }
      const nXml = await getXml(slide.notesZipPath);
      const res = updatePptxShapeParagraphs(nXml, 1, notesText.split('\n'), 'replace');
      const finalRes = res.updated
        ? res
        : updatePptxShapeParagraphs(nXml, 0, notesText.split('\n'), 'replace');
      if (finalRes.updated) {
        xmlCache.set(slide.notesZipPath, finalRes.xml);
        appliedCount += 1;
        summaries.push(`set_slide_notes (слайд ${sNum})`);
      }
    } else if (op.op === 'duplicate_slide') {
      const srcNum = Math.floor(op.slide ?? slides.length);
      const srcSlide = slides[srcNum - 1];
      if (!srcSlide) {
        warnings.push(`duplicate_slide: слайд #${srcNum} не найден.`);
        continue;
      }
      const existingSlideNums = Object.keys(zip.files)
        .map((k) => k.match(/^ppt\/slides\/slide(\d+)\.xml$/i)?.[1])
        .filter(Boolean)
        .map(Number);
      const nextFileNum = Math.max(slides.length, ...existingSlideNums, 0) + 1;
      const newRelTarget = `slides/slide${nextFileNum}.xml`;
      const newZipPath = `ppt/${newRelTarget}`;

      let clonedXml = await getXml(srcSlide.zipPath);
      if (op.title) {
        clonedXml = updatePptxShapeParagraphs(clonedXml, 0, [op.title], 'replace').xml;
      }
      if (op.bullets && op.bullets.length > 0) {
        const bRes = updatePptxShapeParagraphs(clonedXml, 1, op.bullets, 'replace');
        if (bRes.updated) clonedXml = bRes.xml;
      }
      for (const rep of op.replacements ?? []) {
        if (!rep.find) continue;
        clonedXml = replaceTextInXmlParagraphs(clonedXml, 'a:p', 'a:t', rep.find, rep.replace, {
          case_insensitive: rep.case_insensitive,
          replace_all: true,
        }).xml;
      }
      xmlCache.set(newZipPath, clonedXml);

      // Clone slide .rels (stripping notesSlide rel so PowerPoint doesn't complain about duplicate notes ref)
      const srcBase = srcSlide.zipPath.split('/').pop() ?? '';
      const srcRelsPath = `ppt/slides/_rels/${srcBase}.rels`;
      const srcRelsXml = await zip.file(srcRelsPath)?.async('string');
      if (srcRelsXml) {
        const cleanedRels = srcRelsXml.replace(
          /<Relationship\b[^>]*notesSlide[^>]*\/?>/gi,
          '',
        );
        zip.file(`ppt/slides/_rels/slide${nextFileNum}.xml.rels`, cleanedRels);
      }

      const existingRIds = Array.from(presRelsXml.matchAll(/\bId="rId(\d+)"/g)).map((m) =>
        Number(m[1]),
      );
      const nextRId = `rId${Math.max(0, ...existingRIds) + 1}`;
      const existingSldIds = Array.from(presXml.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)).map(
        (m) => Number(m[1]),
      );
      const nextSldId = String(Math.max(255, ...existingSldIds) + 1);

      presRelsXml = presRelsXml.replace(
        '</Relationships>',
        `<Relationship Id="${nextRId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="${newRelTarget}"/></Relationships>`,
      );
      const newSldTag = `<p:sldId id="${nextSldId}" r:id="${nextRId}"/>`;
      const insertAfterIdx = op.insert_after_slide
        ? Math.max(1, Math.min(slides.length, Math.floor(op.insert_after_slide)))
        : srcNum;
      const anchorSlide = slides[insertAfterIdx - 1];
      if (anchorSlide) {
        const anchorRe = new RegExp(`<p:sldId\\b[^>]*\\br:id="${escapeRegExp(anchorSlide.rId)}"[^>]*\\/?>`);
        presXml = presXml.replace(anchorRe, (m) => `${m}${newSldTag}`);
      } else {
        presXml = presXml.replace('</p:sldIdLst>', `${newSldTag}</p:sldIdLst>`);
      }
      if (contentTypesXml && !contentTypesXml.includes(`/ppt/${newRelTarget}`)) {
        contentTypesXml = contentTypesXml.replace(
          '</Types>',
          `<Override PartName="/ppt/${newRelTarget}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
        );
      }
      presModified = true;
      slides = [
        ...slides.slice(0, insertAfterIdx),
        { index: insertAfterIdx + 1, sldId: nextSldId, rId: nextRId, zipPath: newZipPath },
        ...slides.slice(insertAfterIdx),
      ].map((s, idx) => ({ ...s, index: idx + 1 }));
      appliedCount += 1;
      summaries.push(`duplicate_slide (слайд ${srcNum} → позиция ${insertAfterIdx + 1})`);
    } else if (op.op === 'delete_slide') {
      const sNum = Math.floor(op.slide ?? 0);
      const slide = slides[sNum - 1];
      if (!slide || slides.length <= 1) {
        warnings.push(`delete_slide: невозможно удалить слайд #${sNum}.`);
        continue;
      }
      const rmRe = new RegExp(`<p:sldId\\b[^>]*\\br:id="${escapeRegExp(slide.rId)}"[^>]*\\/?>`);
      presXml = presXml.replace(rmRe, '');
      presModified = true;
      slides = slides.filter((s) => s.rId !== slide.rId).map((s, i) => ({ ...s, index: i + 1 }));
      appliedCount += 1;
      summaries.push(`delete_slide (удалён слайд #${sNum})`);
    } else {
      warnings.push(`Операция «${op.op}» не применима к формату PPTX.`);
    }
  }

  for (const [path, xml] of xmlCache.entries()) {
    zip.file(path, xml);
  }
  if (presModified) {
    zip.file('ppt/presentation.xml', presXml);
    zip.file('ppt/_rels/presentation.xml.rels', presRelsXml);
    if (contentTypesXml) zip.file('[Content_Types].xml', contentTypesXml);
  }
  return { appliedCount, summaries, warnings };
}

// ============================================================================
// ODF (ODT / ODS / ODP) In-Place Editor
// ============================================================================

async function editOdfArchive(
  zip: JSZip,
  format: 'odt' | 'ods' | 'odp',
  operations: OfficeDocumentEditOperation[],
): Promise<{ appliedCount: number; summaries: string[]; warnings: string[] }> {
  const contentEntry = zip.file('content.xml');
  if (!contentEntry) {
    throw new Error(`В ${format.toUpperCase()} отсутствует content.xml`);
  }
  let xml = await contentEntry.async('string');
  const summaries: string[] = [];
  const warnings: string[] = [];
  let appliedCount = 0;

  for (const op of operations) {
    if (op.op === 'replace_text') {
      const find = String(op.find ?? '');
      const replace = String(op.replace ?? '');
      if (!find) continue;
      const re = buildSearchRegex(find, {
        match_regex: op.match_regex,
        case_insensitive: op.case_insensitive,
        global: op.replace_all !== false,
      });
      let count = 0;
      xml = xml.replace(/(<text:(?:p|h|span)\b[^>]*>)([^<]*)(<\/text:(?:p|h|span)>)/g, (full, open, inner, close) => {
        const decoded = decodeXmlEntities(inner);
        re.lastIndex = 0;
        if (!re.test(decoded)) return full;
        re.lastIndex = 0;
        const replaced = decoded.replace(re, () => {
          count += 1;
          return replace;
        });
        return `${open}${escapeXml(replaced)}${close}`;
      });
      if (count > 0) {
        appliedCount += count;
        summaries.push(`replace_text «${find.slice(0, 35)}» → «${replace.slice(0, 35)}»: ${count} зам.`);
      } else {
        warnings.push(`replace_text: «${find.slice(0, 50)}» не найдено в ${format.toUpperCase()}.`);
      }
    } else if (
      format === 'odt' &&
      (op.op === 'append_paragraph' ||
        op.op === 'append_paragraphs' ||
        op.op === 'append_heading' ||
        op.op === 'append_bullets' ||
        op.op === 'append_markdown')
    ) {
      let frag = '';
      if (op.op === 'append_paragraph' && op.text) {
        frag = `<text:p>${escapeXml(op.text)}</text:p>`;
      } else if (op.op === 'append_paragraphs' && op.paragraphs) {
        frag = op.paragraphs.map((p) => `<text:p>${escapeXml(p)}</text:p>`).join('');
      } else if (op.op === 'append_heading' && (op.text || op.title)) {
        frag = `<text:h text:outline-level="${op.level ?? 2}">${escapeXml(op.text ?? op.title ?? '')}</text:h>`;
      } else if (op.op === 'append_bullets' && (op.bullets || op.paragraphs)) {
        const items = op.bullets ?? op.paragraphs ?? [];
        frag = items.map((b) => `<text:p>• ${escapeXml(b)}</text:p>`).join('');
      } else if (op.op === 'append_markdown' && (op.markdown || op.text)) {
        const secs = parseMarkdownToDocumentSections(op.markdown ?? op.text ?? '');
        frag = secs
          .map((s) =>
            [
              s.heading ? `<text:h text:outline-level="${s.level ?? 2}">${escapeXml(s.heading)}</text:h>` : '',
              ...(s.paragraphs ?? []).map((p) => `<text:p>${escapeXml(p)}</text:p>`),
              ...(s.bullets ?? []).map((b) => `<text:p>• ${escapeXml(b)}</text:p>`),
            ].join(''),
          )
          .join('');
      }
      if (frag && xml.includes('</office:text>')) {
        xml = xml.replace('</office:text>', `${frag}</office:text>`);
        appliedCount += 1;
        summaries.push(`${op.op}: добавлено в ODT`);
      }
    } else if (format === 'ods' && (op.op === 'append_row' || op.op === 'append_rows')) {
      const rows =
        op.op === 'append_rows' && op.rows
          ? op.rows
          : op.values
            ? [op.values]
            : [];
      if (rows.length > 0 && xml.includes('</table:table>')) {
        const rowXml = rows
          .map((r) => {
            const cells = r
              .map((val) => {
                if (typeof val === 'number' && Number.isFinite(val)) {
                  return `<table:table-cell office:value-type="float" office:value="${val}"><text:p>${val}</text:p></table:table-cell>`;
                }
                const s = val === null || val === undefined ? '' : String(val);
                return `<table:table-cell office:value-type="string"><text:p>${escapeXml(s)}</text:p></table:table-cell>`;
              })
              .join('');
            return `<table:table-row>${cells}</table:table-row>`;
          })
          .join('');
        xml = xml.replace('</table:table>', `${rowXml}</table:table>`);
        appliedCount += rows.length;
        summaries.push(`${op.op}: добавлено ${rows.length} стр. в ODS`);
      }
    } else {
      warnings.push(`Операция «${op.op}» пока не поддерживается для ${format.toUpperCase()}.`);
    }
  }

  zip.file('content.xml', xml);
  return { appliedCount, summaries, warnings };
}

// ============================================================================
// CSV / TSV In-Place Editor
// ============================================================================

function parseDelimitedTable(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function serializeDelimitedTable(rows: string[][], delimiter: string): string {
  const needsQuote = (s: string) =>
    s.includes(delimiter) || s.includes('"') || s.includes('\n') || s.includes('\r');
  return rows
    .map((r) =>
      r
        .map((c) => (needsQuote(c) ? `"${c.replace(/"/g, '""')}"` : c))
        .join(delimiter),
    )
    .join('\r\n');
}

function editCsvTsvBytes(
  bytes: Uint8Array,
  format: 'csv' | 'tsv',
  operations: OfficeDocumentEditOperation[],
): { bytes: Uint8Array; appliedCount: number; summaries: string[]; warnings: string[] } {
  const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const rawText = new TextDecoder('utf-8').decode(hasBom ? bytes.subarray(3) : bytes);
  const firstLine = rawText.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    format === 'tsv'
      ? '\t'
      : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
        ? ';'
        : ',';

  const table = parseDelimitedTable(rawText, delimiter);
  const summaries: string[] = [];
  const warnings: string[] = [];
  let appliedCount = 0;

  const ensureRowCol = (rIdx: number, cIdx: number) => {
    while (table.length <= rIdx) table.push([]);
    while (table[rIdx].length <= cIdx) table[rIdx].push('');
  };

  for (const op of operations) {
    if (op.op === 'set_cell' || op.op === 'set_cells') {
      const list =
        op.op === 'set_cells' && Array.isArray(op.cells)
          ? op.cells
          : [{ cell: op.cell, row: op.row, col: op.col, value: op.value }];
      let n = 0;
      for (const item of list) {
        const coord = item.cell
          ? parseSpreadsheetCellRef(item.cell)
          : item.row && item.col
            ? { row: Math.floor(item.row), col: Math.floor(item.col) }
            : null;
        if (!coord) continue;
        ensureRowCol(coord.row - 1, coord.col - 1);
        table[coord.row - 1][coord.col - 1] =
          item.value === null || item.value === undefined ? '' : String(item.value);
        n += 1;
      }
      if (n > 0) {
        appliedCount += n;
        summaries.push(`${op.op}: обновлено ${n} яч.`);
      }
    } else if (op.op === 'append_row' || op.op === 'append_rows') {
      const rows = op.op === 'append_rows' && op.rows ? op.rows : op.values ? [op.values] : [];
      for (const r of rows) {
        table.push(r.map((v) => (v === null || v === undefined ? '' : String(v))));
      }
      if (rows.length > 0) {
        appliedCount += rows.length;
        summaries.push(`${op.op}: добавлено ${rows.length} стр.`);
      }
    } else if (op.op === 'update_row') {
      const rIdx = Math.floor(op.row ?? 0) - 1;
      if (rIdx >= 0 && rIdx < table.length && Array.isArray(op.values)) {
        for (let ci = 0; ci < op.values.length; ci += 1) {
          if (op.values[ci] === undefined) continue;
          ensureRowCol(rIdx, ci);
          table[rIdx][ci] = op.values[ci] === null ? '' : String(op.values[ci]);
        }
        appliedCount += 1;
        summaries.push(`update_row: строка ${rIdx + 1}`);
      } else {
        warnings.push(`update_row: строка ${op.row} вне диапазона.`);
      }
    } else if (op.op === 'delete_row') {
      const rIdx = Math.floor(op.row ?? 0) - 1;
      if (rIdx >= 0 && rIdx < table.length) {
        table.splice(rIdx, 1);
        appliedCount += 1;
        summaries.push(`delete_row: удалена строка ${rIdx + 1}`);
      } else {
        warnings.push(`delete_row: строка ${op.row} вне диапазона.`);
      }
    } else if (op.op === 'add_column') {
      const colName = String(op.column_name ?? op.title ?? 'Column');
      const defVal =
        op.default_value === null || op.default_value === undefined ? '' : String(op.default_value);
      for (let ri = 0; ri < table.length; ri += 1) {
        table[ri].push(ri === 0 ? colName : defVal);
      }
      appliedCount += 1;
      summaries.push(`add_column: «${colName}»`);
    } else if (op.op === 'replace_text') {
      const find = String(op.find ?? '');
      const replace = String(op.replace ?? '');
      if (!find) continue;
      const re = buildSearchRegex(find, {
        match_regex: op.match_regex,
        case_insensitive: op.case_insensitive,
        global: op.replace_all !== false,
      });
      let count = 0;
      for (let ri = 0; ri < table.length; ri += 1) {
        for (let ci = 0; ci < table[ri].length; ci += 1) {
          re.lastIndex = 0;
          if (!re.test(table[ri][ci])) continue;
          re.lastIndex = 0;
          table[ri][ci] = table[ri][ci].replace(re, () => {
            count += 1;
            return replace;
          });
        }
      }
      if (count > 0) {
        appliedCount += count;
        summaries.push(`replace_text: ${count} зам.`);
      } else {
        warnings.push(`replace_text: «${find.slice(0, 50)}» не найдено.`);
      }
    } else {
      warnings.push(`Операция «${op.op}» не применима к ${format.toUpperCase()}.`);
    }
  }

  const outText = serializeDelimitedTable(table, delimiter);
  const bodyBytes = new TextEncoder().encode(outText);
  const outBytes = hasBom ? new Uint8Array([0xef, 0xbb, 0xbf, ...bodyBytes]) : bodyBytes;
  return { bytes: outBytes, appliedCount, summaries, warnings };
}

// ============================================================================
// Public Entry Point
// ============================================================================

export async function editOfficeDocument(params: {
  bytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  operations: OfficeDocumentEditOperation[];
  resolveImage?: OfficeImageResolver;
}): Promise<EditOfficeDocumentResult> {
  const detected = detectOfficeDocumentFormat(params.fileName, params.mimeType ?? '');
  if (!isEditableOfficeFormat(detected)) {
    throw new Error(
      `Формат «${detected ?? params.fileName}» не поддерживает поблочное in-place редактирование. Поддерживаются: DOCX, XLSX, PPTX, ODT, ODS, ODP, CSV, TSV.`,
    );
  }
  if (!Array.isArray(params.operations) || params.operations.length === 0) {
    throw new Error('Передайте непустой массив "operations" с операциями редактирования.');
  }

  if (detected === 'csv' || detected === 'tsv') {
    const res = editCsvTsvBytes(params.bytes, detected, params.operations);
    const base64 = bytesToBase64(res.bytes);
    return {
      format: detected,
      formatLabel: getOfficeFormatLabel(detected),
      mimeType: getOfficeMimeType(detected),
      fileName: params.fileName,
      bytes: res.bytes,
      base64,
      sizeBytes: res.bytes.byteLength,
      appliedCount: res.appliedCount,
      operationSummaries: res.summaries,
      warnings: res.warnings,
    };
  }

  const zip = await JSZip.loadAsync(params.bytes);
  let outcome: { appliedCount: number; summaries: string[]; warnings: string[] };
  if (detected === 'docx') {
    outcome = await editDocxArchive(zip, params.operations, params.resolveImage);
  } else if (detected === 'xlsx') {
    outcome = await editXlsxArchive(zip, params.operations);
  } else if (detected === 'pptx') {
    outcome = await editPptxArchive(zip, params.operations);
  } else {
    outcome = await editOdfArchive(zip, detected, params.operations);
  }

  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const base64 = bytesToBase64(outBytes);
  return {
    format: detected,
    formatLabel: getOfficeFormatLabel(detected),
    mimeType: getOfficeMimeType(detected),
    fileName: params.fileName,
    bytes: outBytes,
    base64,
    sizeBytes: outBytes.byteLength,
    appliedCount: outcome.appliedCount,
    operationSummaries: outcome.summaries,
    warnings: outcome.warnings,
  };
}
