export interface LineSearchMatch {
  /** Global 0-based index across all lines */
  globalIndex: number;
  lineIndex: number;
  occurrenceInLine: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Finds all case-insensitive substring occurrences across an array of lines
 * without filtering any lines out.
 */
export function findLineSearchMatches(lines: string[], rawQuery: string): LineSearchMatch[] {
  const query = rawQuery.trim();
  if (!query || lines.length === 0) return [];
  const needle = query.toLowerCase();
  const matches: LineSearchMatch[] = [];
  let globalIndex = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!line) continue;
    const lower = line.toLowerCase();
    let pos = 0;
    let occ = 0;
    while (pos <= lower.length - needle.length) {
      const idx = lower.indexOf(needle, pos);
      if (idx === -1) break;
      matches.push({
        globalIndex,
        lineIndex,
        occurrenceInLine: occ,
        startIndex: idx,
        endIndex: idx + needle.length,
      });
      globalIndex += 1;
      occ += 1;
      pos = idx + needle.length;
    }
  }

  return matches;
}

/**
 * Maps each lineIndex to its starting global match ordinal so inline highlight
 * segments know whether a match is the currently active match.
 */
export function buildLineMatchStartMap(matches: LineSearchMatch[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const m of matches) {
    if (!map.has(m.lineIndex)) {
      map.set(m.lineIndex, m.globalIndex);
    }
  }
  return map;
}

/**
 * Injects a tiny, isolated in-page search helper script into an HTML preview `srcDoc`
 * so the parent window can highlight exact text spans via `postMessage` and step
 * through matches with Enter / Shift+Enter without disabling iframe sandboxing.
 */
export function injectPreviewSearchScript(html: string): string {
  const marker = 'data-mwai-preview-search-script';
  if (html.includes(marker)) return html;

  const snippet = `<style data-mwai-preview-find-style="1">
mark[data-mwai-find="1"] {
  background: rgba(250, 204, 21, 0.45) !important;
  color: inherit !important;
  border-radius: 2px;
  padding: 0 1px;
}
mark[data-mwai-find="1"][data-mwai-find-active="1"] {
  background: rgba(249, 115, 22, 0.9) !important;
  color: #ffffff !important;
  outline: 1.5px solid rgba(251, 146, 60, 0.95);
  box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.25);
}
</style>
<script ${marker}="1">(function(){
  var marks = [];
  function clearMarks() {
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var p = m.parentNode;
      if (!p) continue;
      p.replaceChild(document.createTextNode(m.textContent || ''), m);
      p.normalize();
    }
    marks = [];
  }
  function applySearch(query, activeIdx) {
    clearMarks();
    var q = (query || '').trim();
    if (!q) {
      parent.postMessage({ type: 'mwai-preview-search-result', total: 0, active: -1 }, '*');
      return;
    }
    var needle = q.toLowerCase();
    var walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode: function(node) {
        if (!node.parentElement) return NodeFilter.FILTER_REJECT;
        var tag = node.parentElement.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return NodeFilter.FILTER_REJECT;
        return node.nodeValue && node.nodeValue.toLowerCase().indexOf(needle) !== -1
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      }
    });
    var textNodes = [];
    var n;
    while ((n = walker.nextNode())) textNodes.push(n);
    for (var ti = 0; ti < textNodes.length; ti++) {
      var tn = textNodes[ti];
      var val = tn.nodeValue || '';
      var lower = val.toLowerCase();
      var pos = 0;
      var frag = document.createDocumentFragment();
      var matched = false;
      while (pos <= lower.length - needle.length) {
        var idx = lower.indexOf(needle, pos);
        if (idx === -1) break;
        matched = true;
        if (idx > pos) frag.appendChild(document.createTextNode(val.slice(pos, idx)));
        var mark = document.createElement('mark');
        mark.setAttribute('data-mwai-find', '1');
        mark.textContent = val.slice(idx, idx + needle.length);
        frag.appendChild(mark);
        marks.push(mark);
        pos = idx + needle.length;
      }
      if (matched) {
        if (pos < val.length) frag.appendChild(document.createTextNode(val.slice(pos)));
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
      }
    }
    var total = marks.length;
    var active = total > 0 ? ((activeIdx >= 0 && activeIdx < total) ? activeIdx : 0) : -1;
    if (active >= 0 && marks[active]) {
      marks[active].setAttribute('data-mwai-find-active', '1');
      try { marks[active].scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
    parent.postMessage({ type: 'mwai-preview-search-result', total: total, active: active }, '*');
  }
  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || d.type !== 'mwai-preview-search') return;
    applySearch(d.query || '', typeof d.activeIndex === 'number' ? d.activeIndex : 0);
  });
})();<\/script>`;

  const lower = html.toLowerCase();
  const closeBodyIdx = lower.lastIndexOf('</body>');
  if (closeBodyIdx !== -1) {
    return html.slice(0, closeBodyIdx) + snippet + html.slice(closeBodyIdx);
  }
  const closeHtmlIdx = lower.lastIndexOf('</html>');
  if (closeHtmlIdx !== -1) {
    return html.slice(0, closeHtmlIdx) + snippet + html.slice(closeHtmlIdx);
  }
  return html + snippet;
}
