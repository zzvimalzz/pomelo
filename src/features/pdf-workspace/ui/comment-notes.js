// SPDX-License-Identifier: AGPL-3.0-or-later
// What a comment or mark of a PDF says and where it is on its page, from what pdf.js reports. A classic script that adds window.workspaceNotes.
(() => {
  const MARKUP = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly']);
  const COMMENTED = new Set([...MARKUP, 'Text', 'Ink', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Caret', 'Stamp']);
  const OWN_EDITOR = new Set(['Highlight', 'Ink', 'Stamp']);

  // A box on the page as fractions of its width and height, so it follows every zoom without being worked out again.
  function fractions(viewport, points) {
    const at = points.map(([x, y]) => viewport.convertToViewportPoint(x, y));
    const xs = at.map((p) => p[0]);
    const ys = at.map((p) => p[1]);
    return [Math.min(...xs) / viewport.width, Math.min(...ys) / viewport.height, Math.max(...xs) / viewport.width, Math.max(...ys) / viewport.height];
  }

  const stamp = (date, withTime) => date.toLocaleString('en-GB', withTime ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' });

  // A PDF date is D:YYYYMMDDHHmmSS with a zone that may be missing, and every part after the year may be missing too.
  function written(text) {
    const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:([Zz+-])(\d\d)?'?(\d\d)?)?/.exec(text || '');
    if (!m) return '';
    const [year, month = 1, day = 1, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map(Number);
    const offset = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8] || 0) * 60 + Number(m[9] || 0)) : null;
    const date = offset === null ? new Date(year, month - 1, day, hour, minute, second) : new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offset * 60000);
    return Number.isNaN(date.getTime()) ? '' : stamp(date, m[4] !== undefined);
  }

  function describe(a, viewport) {
    if (!COMMENTED.has(a.subtype)) return null;
    const boxes = [];
    const quads = MARKUP.has(a.subtype) && a.quadPoints ? Array.from(a.quadPoints) : [];
    for (let i = 0; i + 8 <= quads.length; i += 8) boxes.push(fractions(viewport, [[quads[i], quads[i + 1]], [quads[i + 2], quads[i + 3]], [quads[i + 4], quads[i + 5]], [quads[i + 6], quads[i + 7]]]));
    if (!boxes.length) boxes.push(fractions(viewport, [[a.rect[0], a.rect[1]], [a.rect[2], a.rect[3]]]));
    const when = written(a.creationDate) || written(a.modificationDate);
    const rect = boxes[0];
    const text = a.contentsObj?.str.trim() ?? '';
    return {
      id: a.id, xref: Number.parseInt(a.id, 10), subtype: a.subtype, text, own: OWN_EDITOR.has(a.subtype) && !(a.subtype === 'Highlight' && text), boxes, kind: a.subtype === 'Text' ? 'spot' : MARKUP.has(a.subtype) ? 'text' : 'box',
      when, byline: [a.titleObj?.str, when].filter(Boolean).join(' · '), colour: a.color ? `rgb(${Array.from(a.color).join(',')})` : '', words: a.overlaidText?.replace(/\s+/g, ' ').trim() ?? '',
      centre: (rect[1] + rect[3]) / 2,
    };
  }

  window.workspaceNotes = { describe, stamp };
})();
