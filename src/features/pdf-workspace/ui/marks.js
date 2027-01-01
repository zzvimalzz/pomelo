// SPDX-License-Identifier: AGPL-3.0-or-later
// What pdf.js's editor holds, as operations for the PDF engine: annot.add, annot.update and annot.delete. A classic script that adds window.workspaceMarks.
(() => {
  const FONTS = ['Helvetica', 'Times', 'Courier'];
  const fonts = new Map();

  // The entries of the editor that are markup: a form field's value is in the same storage and is not ours to write. A text box carries
  // the font chosen for it, which pdf.js does not keep. A mark that was in the file and is deleted is left with no type, only its id.
  function entries(pdf) {
    const { map } = pdf.annotationStorage.serializable;
    return map ? [...map].filter(([, entry]) => typeof entry.annotationType === 'number' || entry.deleted === true).map(([id, entry]) => ({ ...entry, font: fonts.get(id) ?? FONTS[0] })) : [];
  }

  // Each entry for a picture carries a copy of it, which is let go as soon as it has been counted.
  function held(pdf) {
    const list = entries(pdf);
    for (const entry of list) entry.bitmap?.close();
    return list.length;
  }

  // Turns the entries of the editor into operations. pdf.js gives points in the page's own space, counted from the bottom left; the viewport
  // turns them into points of the page as it is shown, from the top left, which is what the engine takes.
  async function operations(pdf, list, kinds) {
    const pages = new Map();
    const ops = [];
    for (const entry of list) {
      if (!pages.has(entry.pageIndex)) pages.set(entry.pageIndex, await pdf.getPage(entry.pageIndex + 1));
      const page = pages.get(entry.pageIndex);
      const viewport = page.getViewport({ scale: 1 });
      const shown = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push(...viewport.convertToViewportPoint(flat[i], flat[i + 1])); return out; };
      const xref = Number(/^(\d+)R/.exec(entry.id ?? '')?.[1]);
      const type = entry.annotationType;
      if (xref && entry.deleted) {
        ops.push({ op: 'annot.delete', page: entry.pageIndex + 1, xref });
        continue;
      }
      if (xref) {
        const moved = { op: 'annot.update', page: entry.pageIndex + 1, xref };
        if (type === kinds.HIGHLIGHT || type === kinds.INK) moved.color = entry.color;
        if (type === kinds.INK) moved.paths = entry.paths.points.map((line) => shown(Array.from(line)));
        else if (type !== kinds.HIGHLIGHT) moved.rect = shown(entry.rect);
        if (type === kinds.FREETEXT) moved.contents = entry.value;
        ops.push(moved);
        continue;
      }
      const base = { op: 'annot.add', page: entry.pageIndex + 1, color: entry.color };
      const stroke = (points) => points.map((line) => shown(Array.from(line)));
      if (entry.annotationType === kinds.HIGHLIGHT && entry.quadPoints) {
        const flat = Array.from(entry.quadPoints);
        ops.push({ ...base, type: 'highlight', opacity: entry.opacity, quads: Array.from({ length: flat.length / 8 }, (_, i) => shown(flat.slice(i * 8, i * 8 + 8))) });
      } else if (entry.annotationType === kinds.HIGHLIGHT && entry.outlines) {
        ops.push({ ...base, type: 'ink', opacity: entry.opacity, thickness: entry.thickness, paths: stroke(entry.outlines.points) });
      } else if (entry.annotationType === kinds.INK) {
        ops.push({ ...base, type: 'ink', opacity: entry.opacity, thickness: entry.thickness, paths: stroke(entry.paths.points) });
      } else if (entry.annotationType === kinds.STAMP && entry.bitmap && !entry.isSvg) {
        // The picture is turned back by the page's turn, so it reads upright on the page as it is shown.
        ops.push({ op: 'annot.add', type: 'stamp', page: entry.pageIndex + 1, rect: shown(entry.rect), picture: await window.workspaceSignature.encode(entry.bitmap, (360 - viewport.rotation) % 360) });
        entry.bitmap.close();
      } else if (entry.annotationType === kinds.FREETEXT) {
        if (page.userUnit !== 1) throw new Error('A text box cannot be saved on a page that has its own scale.');
        ops.push({ ...base, type: 'freetext', rect: shown(entry.rect), text: entry.value, size: entry.fontSize, font: entry.font });
      } else {
        throw new Error('This kind of markup cannot be saved.');
      }
    }
    return ops;
  }

  window.workspaceMarks = { FONTS, fonts, entries, held, operations };
})();
