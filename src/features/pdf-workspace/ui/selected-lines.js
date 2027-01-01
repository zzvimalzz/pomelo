// SPDX-License-Identifier: AGPL-3.0-or-later
// The text selected on a page, as the boxes of its lines. A classic script that adds window.workspaceSelectedLines.
(() => {
  // The lines of the text that is selected, joined where they touch, as boxes of the page in the points it is shown in and as fractions
  // of the page. Only the text of the first page it reaches is taken. A tagged page wraps its lines in spans of their own, which are skipped:
  // as a box one of those would cover every line inside it.
  function selected(viewer, container) {
    const found = getSelection();
    if (!found || found.isCollapsed || !found.rangeCount || !container.contains(found.anchorNode)) return null;
    const range = found.getRangeAt(0);
    let first = 0;
    const lines = [];
    for (const span of container.querySelectorAll('.textLayer span:not([role="img"])')) {
      if (span.firstElementChild || !range.intersectsNode(span)) continue;
      const part = document.createRange();
      part.selectNodeContents(span);
      if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
      const r = part.getBoundingClientRect();
      const n = Number(span.closest('.page')?.dataset.pageNumber);
      if (!n || r.width < 1 || r.height < 1) continue;
      first ||= n;
      if (n === first) lines.push(r);
    }
    if (!first) return null;
    lines.sort((a, b) => a.top - b.top || a.left - b.left);
    const joined = [];
    for (const r of lines) {
      const last = joined.at(-1);
      if (last && Math.abs(last.top - r.top) < r.height * 0.3 && r.left - last.right < 3) { last.right = Math.max(last.right, r.right); last.bottom = Math.max(last.bottom, r.bottom); } else joined.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    const view = viewer.getPageView(first - 1);
    const box = view.div.getBoundingClientRect();
    const size = view.pdfPage.getViewport({ scale: 1 });
    const boxes = joined.map((r) => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, (r.right - box.left) / box.width, (r.bottom - box.top) / box.height]);
    const quads = boxes.map(([a, b, c, d]) => [a * size.width, b * size.height, c * size.width, b * size.height, a * size.width, d * size.height, c * size.width, d * size.height]);
    return { page: first, boxes, quads };
  }

  window.workspaceSelectedLines = selected;
})();
