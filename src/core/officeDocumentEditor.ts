import JSZip from 'jszip';
import {
  buildDocxRPrXmlFromStyle,
  bytesToBase64,
  detectOfficeDocumentFormat,
  getOfficeFormatLabel,
  getOfficeMimeType,
  normalizeOfficeColorHex,
  parseInlineRichRuns,
  parseMarkdownToDocumentSections,
  renderDocxRunsXml,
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
    | 'delete_slide';
  // Text replace params
  find?: string;
  replace?: string;
  replace_all?: boolean;
  case_insensitive?: boolean;
  match_regex?: boolean;
  include_headers_footers?: boolean;
  include_notes?: boolean;
  // Rich styling params (DOCX / XLSX / PPTX)
  color?: string;
  background?: string;
  highlight?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font_size?: number;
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

function extractOpRichStyle(op: {
  color?: string;
  background?: string;
  highlight?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font_size?: number;
}): InlineRichTextStyle {
  const style: InlineRichTextStyle = {};
  const colorHex = normalizeOfficeColorHex(op.color);
  if (colorHex) style.color = colorHex;
  const bgHex = normalizeOfficeColorHex(op.background ?? op.highlight);
  if (bgHex) style.background = bgHex;
  if (op.bold) style.bold = true;
  if (op.italic) style.italic = true;
  if (op.underline) style.underline = true;
  if (op.strike) style.strike = true;
  if (typeof op.font_size === 'number' && Number.isFinite(op.font_size) && op.font_size > 0) {
    style.fontSizePt = op.font_size;
  }
  return style;
}

function hasAnyRichStyle(style: InlineRichTextStyle): boolean {
  return Boolean(
    style.color ||
      style.background ||
      style.bold ||
      style.italic ||
      style.underline ||
      style.strike ||
      style.fontSizePt ||
      style.code,
  );
}

function textHasInlineMarkup(text: string): boolean {
  return /<(?:span|font|mark|b|strong|i|em|u|s|del|code|br)\b/i.test(text) || /\*\*[^*]+\*\*|~~[^~]+~~/.test(text);
}

function mergeDocxRPrXml(existingRPrXml: string, style: InlineRichTextStyle): string {
  if (!hasAnyRichStyle(style)) return existingRPrXml;
  let inner = existingRPrXml.replace(/^<w:rPr(?:\s[^>]*)?>/, '').replace(/<\/w:rPr>$/, '');
  if (style.bold && !/<w:b(?:\s|\/|>)/.test(inner)) inner += '<w:b/>';
  if (style.italic && !/<w:i(?:\s|\/|>)/.test(inner)) inner += '<w:i/>';
  if (style.underline) {
    inner = inner.replace(/<w:u\b[^>]*\/>/g, '') + '<w:u w:val="single"/>';
  }
  if (style.strike && !/<w:strike(?:\s|\/|>)/.test(inner)) inner += '<w:strike/>';
  if (style.color) {
    inner = inner.replace(/<w:color\b[^>]*\/>/g, '') + `<w:color w:val="${style.color}"/>`;
  }
  if (style.fontSizePt && Number.isFinite(style.fontSizePt) && style.fontSizePt > 0) {
    const halfPts = Math.round(style.fontSizePt * 2);
    inner =
      inner.replace(/<w:sz(?:Cs)?\b[^>]*\/>/g, '') +
      `<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`;
  }
  if (style.background) {
    inner =
      inner.replace(/<w:shd\b[^>]*\/>/g, '') +
      `<w:shd w:val="clear" w:color="auto" w:fill="${style.background}"/>`;
  }
  return inner ? `<w:rPr>${inner}</w:rPr>` : '';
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

/**
 * Applies rich formatting (color, background, bold, italic, underline, strike, font size, alignment)
 * directly inside existing DOCX paragraphs without losing any surrounding styling.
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
    caseInsensitive?: boolean;
    matchRegex?: boolean;
  },
): { xml: string; styledCount: number } {
  const paras = findBalancedTagMatches(docXml, 'w:p');
  if (paras.length === 0) return { xml: docXml, styledCount: 0 };

  const needle = String(opts.find ?? opts.match ?? '');
  const scope: 'match' | 'paragraph' =
    opts.scope ??
    (opts.paragraphIndex || (!opts.find && opts.match) || opts.align ? 'paragraph' : 'match');
  const replaceAll = opts.replaceAll !== false;
  let styledCount = 0;

  // Process from right to left so offsets in docXml stay valid
  let nextXml = docXml;
  const targetIndices: number[] = [];

  if (typeof opts.paragraphIndex === 'number' && opts.paragraphIndex >= 1) {
    const idx = Math.floor(opts.paragraphIndex) - 1;
    if (paras[idx]) targetIndices.push(idx);
  } else if (needle) {
    const testRe = buildSearchRegex(needle, {
      match_regex: opts.matchRegex,
      case_insensitive: opts.caseInsensitive,
      global: false,
    });
    for (let i = 0; i < paras.length; i += 1) {
      const plain = extractPlainTextFromXml(paras[i].content, 'w:t');
      if (testRe.test(plain)) {
        targetIndices.push(i);
        if (!replaceAll) break;
      }
    }
  }

  for (let ti = targetIndices.length - 1; ti >= 0; ti -= 1) {
    const para = paras[targetIndices[ti]];
    const paraXml = para.content;
    const pPrMatch = paraXml.match(/<w:pPr[\s\S]*?<\/w:pPr>/);
    const basePPr = applyDocxAlignToPPr(pPrMatch?.[0] ?? '', opts.align);

    if (scope === 'paragraph' || !needle) {
      // Restyle all runs in the paragraph while preserving existing run properties
      let updatedPara = paraXml;
      if (opts.align) {
        if (pPrMatch) {
          updatedPara = updatedPara.replace(pPrMatch[0], basePPr);
        } else {
          updatedPara = updatedPara.replace(/^<w:p(?:\s[^>]*)?>/, (m) => `${m}${basePPr}`);
        }
      }
      if (hasAnyRichStyle(opts.style)) {
        updatedPara = updatedPara.replace(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g, (fullRun, inner) => {
          if (!/<w:t(?:\s|>)/.test(inner)) return fullRun;
          const openRun = fullRun.slice(0, fullRun.indexOf('>') + 1);
          const rPrMatch = inner.match(/<w:rPr[\s\S]*?<\/w:rPr>/);
          if (rPrMatch) {
            const merged = mergeDocxRPrXml(rPrMatch[0], opts.style);
            return `${openRun}${inner.replace(rPrMatch[0], merged)}</w:r>`;
          }
          const added = buildDocxRPrXmlFromStyle(opts.style);
          return `${openRun}${added}${inner}</w:r>`;
        });
      }
      nextXml = nextXml.slice(0, para.start) + updatedPara + nextXml.slice(para.end);
      styledCount += 1;
    } else {
      // Match-level styling: rebuild paragraph runs so ONLY the matched span gets the new style
      const plain = extractPlainTextFromXml(paraXml, 'w:t');
      const baseRPr = paraXml.match(/<w:rPr[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
      const searchRe = buildSearchRegex(needle, {
        match_regex: opts.matchRegex,
        case_insensitive: opts.caseInsensitive,
        global: replaceAll,
      });
      const parts: string[] = [];
      let lastIdx = 0;
      let matchedHere = 0;
      let m: RegExpExecArray | null;
      while ((m = searchRe.exec(plain)) !== null) {
        if (m[0].length === 0) {
          if (!searchRe.global) break;
          searchRe.lastIndex += 1;
          continue;
        }
        if (m.index > lastIdx) {
          parts.push(
            `<w:r>${baseRPr}<w:t xml:space="preserve">${escapeXml(plain.slice(lastIdx, m.index))}</w:t></w:r>`,
          );
        }
        const styledRPr = mergeDocxRPrXml(baseRPr, opts.style);
        parts.push(
          `<w:r>${styledRPr}<w:t xml:space="preserve">${escapeXml(m[0])}</w:t></w:r>`,
        );
        lastIdx = m.index + m[0].length;
        matchedHere += 1;
        if (!replaceAll) break;
      }
      if (matchedHere > 0) {
        if (lastIdx < plain.length) {
          parts.push(
            `<w:r>${baseRPr}<w:t xml:space="preserve">${escapeXml(plain.slice(lastIdx))}</w:t></w:r>`,
          );
        }
        const rebuilt = `<w:p>${basePPr}${parts.join('')}</w:p>`;
        nextXml = nextXml.slice(0, para.start) + rebuilt + nextXml.slice(para.end);
        styledCount += matchedHere;
      }
    }
  }

  return { xml: nextXml, styledCount };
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

async function editDocxArchive(
  zip: JSZip,
  operations: OfficeDocumentEditOperation[],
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
        const replaceDocxRich = (xmlStr: string): { xml: string; replacements: number } => {
          const paras = findBalancedTagMatches(xmlStr, 'w:p');
          let nextXml = xmlStr;
          let reps = 0;
          const replaceAll = op.replace_all !== false;
          const testRe = buildSearchRegex(find, {
            match_regex: op.match_regex,
            case_insensitive: op.case_insensitive,
            global: false,
          });
          const hitIndices: number[] = [];
          for (let i = 0; i < paras.length; i += 1) {
            if (testRe.test(extractPlainTextFromXml(paras[i].content, 'w:t'))) {
              hitIndices.push(i);
              if (!replaceAll) break;
            }
          }
          for (let hi = hitIndices.length - 1; hi >= 0; hi -= 1) {
            const para = paras[hitIndices[hi]];
            const plain = extractPlainTextFromXml(para.content, 'w:t');
            const pPr = para.content.match(/<w:pPr[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
            const baseRPr = para.content.match(/<w:rPr[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
            const searchRe = buildSearchRegex(find, {
              match_regex: op.match_regex,
              case_insensitive: op.case_insensitive,
              global: replaceAll,
            });
            const pieces: string[] = [];
            let lastIdx = 0;
            let matchedHere = 0;
            let m: RegExpExecArray | null;
            while ((m = searchRe.exec(plain)) !== null) {
              if (m[0].length === 0) {
                if (!searchRe.global) break;
                searchRe.lastIndex += 1;
                continue;
              }
              if (m.index > lastIdx) {
                pieces.push(
                  `<w:r>${baseRPr}<w:t xml:space="preserve">${escapeXml(plain.slice(lastIdx, m.index))}</w:t></w:r>`,
                );
              }
              for (const run of plainRuns) {
                const mergedRPr = baseRPr
                  ? mergeDocxRPrXml(baseRPr, run.style)
                  : buildDocxRPrXmlFromStyle(run.style);
                pieces.push(
                  `<w:r>${mergedRPr}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`,
                );
              }
              lastIdx = m.index + m[0].length;
              matchedHere += 1;
              if (!replaceAll) break;
            }
            if (matchedHere > 0) {
              if (lastIdx < plain.length) {
                pieces.push(
                  `<w:r>${baseRPr}<w:t xml:space="preserve">${escapeXml(plain.slice(lastIdx))}</w:t></w:r>`,
                );
              }
              const rebuilt = `<w:p>${pPr}${pieces.join('')}</w:p>`;
              nextXml = nextXml.slice(0, para.start) + rebuilt + nextXml.slice(para.end);
              reps += matchedHere;
            }
          }
          return { xml: nextXml, replacements: reps };
        };
        const res = replaceDocxRich(docXml);
        docXml = res.xml;
        let count = res.replacements;
        if (op.include_headers_footers !== false && (op.replace_all !== false || count === 0)) {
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
        warnings.push(`${op.op} пропущен: не указан ни один стиль (color, background, bold, italic, underline, font_size, align).`);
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
        caseInsensitive: op.case_insensitive,
        matchRegex: op.match_regex,
      });
      docXml = res.xml;
      let count = res.styledCount;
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
            caseInsensitive: op.case_insensitive,
            matchRegex: op.match_regex,
          });
          if (hfRes.styledCount > 0) {
            headerFooterCache.set(hfName, hfRes.xml);
            count += hfRes.styledCount;
          }
        }
      }
      if (count > 0) {
        appliedCount += count;
        summaries.push(`${op.op}: оформлено ${count} фрагм./абз.`);
      } else {
        warnings.push(`${op.op}: целевой текст/абзац не найден в DOCX.`);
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
  }): string | undefined => {
    const colorHex = normalizeOfficeColorHex(spec.color);
    const bgHex = normalizeOfficeColorHex(spec.background);
    if (!colorHex && !bgHex && !spec.bold && !spec.italic) return undefined;
    if (!stylesXml) return undefined;
    const key = `${colorHex ?? ''}|${bgHex ?? ''}|${spec.bold ? 1 : 0}|${spec.italic ? 1 : 0}`;
    if (createdStyleMap.has(key)) return createdStyleMap.get(key);

    let fontId = 0;
    if (colorHex || spec.bold || spec.italic) {
      const fontsMatch = stylesXml.match(/<fonts\b[^>]*>([\s\S]*?)<\/fonts>/);
      if (fontsMatch) {
        const existingFonts = (fontsMatch[1].match(/<font\b[\s\S]*?<\/font>|<font\b[^>]*\/>/g) ?? []).length;
        fontId = existingFonts;
        const newFont = `<font>${spec.bold ? '<b/>' : ''}${spec.italic ? '<i/>' : ''}<sz val="11"/>${colorHex ? `<color rgb="FF${colorHex}"/>` : ''}<name val="Calibri"/></font>`;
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
              style.bold ? ' b="1"' : '',
              style.italic ? ' i="1"' : '',
              style.underline ? ' u="sng"' : '',
              style.fontSizePt ? ` sz="${Math.round(style.fontSizePt * 100)}"` : '',
            ].join('');
            const colorTag = style.color
              ? `<a:solidFill><a:srgbClr val="${style.color}"/></a:solidFill>`
              : '';
            const rPrMatch = inner.match(/<a:rPr\b([^>]*)(?:\/>|>([\s\S]*?)<\/a:rPr>)/);
            if (rPrMatch) {
              const oldAttrs = rPrMatch[1] ?? '';
              let oldInner = rPrMatch[2] ?? '';
              if (colorTag) {
                oldInner = oldInner.replace(/<a:solidFill[\s\S]*?<\/a:solidFill>/g, '') + colorTag;
              }
              let nextAttrs = oldAttrs;
              if (style.bold) nextAttrs = nextAttrs.replace(/\bb="[^"]*"/g, '') + ' b="1"';
              if (style.italic) nextAttrs = nextAttrs.replace(/\bi="[^"]*"/g, '') + ' i="1"';
              if (style.underline) nextAttrs = nextAttrs.replace(/\bu="[^"]*"/g, '') + ' u="sng"';
              if (style.fontSizePt) {
                nextAttrs =
                  nextAttrs.replace(/\bsz="[^"]*"/g, '') +
                  ` sz="${Math.round(style.fontSizePt * 100)}"`;
              }
              const nextRPr = oldInner ? `<a:rPr${nextAttrs}>${oldInner}</a:rPr>` : `<a:rPr${nextAttrs}/>`;
              return fullRun.replace(rPrMatch[0], nextRPr);
            }
            const nextRPr = colorTag
              ? `<a:rPr lang="ru-RU"${extraAttrs}>${colorTag}</a:rPr>`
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
    outcome = await editDocxArchive(zip, params.operations);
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
