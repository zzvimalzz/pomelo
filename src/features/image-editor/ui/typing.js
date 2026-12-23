// SPDX-License-Identifier: AGPL-3.0-or-later
// Typing on the picture: a field laid over the letters of a mark, in the same font at the same place. Only its caret and its selection are
// seen; the letters are the mark's own, so what is typed looks as it will be saved. A classic script that adds window.editorTyping.
(() => {
  const { el } = window.pomeloUi;
  const { PAD, fontOf, inkOn, measure } = window.editorMarks;

  // changed(text): the text is another. ended(): typing is over.
  function create({ changed, ended }) {
    const field = el('textarea', 'typing');
    field.hidden = true;
    field.spellcheck = false;
    field.maxLength = 2000;
    field.setAttribute('aria-label', 'Text');
    document.getElementById('stage').append(field);

    const isOpen = () => !field.hidden;
    function begin(text) {
      field.value = text;
      field.hidden = false;
      field.focus({ preventScroll: true });
    }
    function end() {
      if (!isOpen()) return;
      field.hidden = true;
      ended();
    }

    // mark: the letters. box: where they are in the shown picture, as { cx, cy, w, h, angle }. layout: where that picture is (view.js).
    function place(mark, box, layout) {
      const k = layout.zoom, [across, down] = PAD.map((share) => share * mark.size * k), align = mark.align ?? 'left';
      Object.assign(field.style, {
        left: `${layout.x + (box.cx - box.w / 2) * k}px`, top: `${layout.y + (box.cy - box.h / 2) * k}px`, width: `${box.w * k}px`, height: `${box.h * k}px`,
        transform: `rotate(${box.angle}deg)`, font: fontOf({ ...mark, size: mark.size * k }), lineHeight: `${measure(mark).line * k}px`, textAlign: align,
        // The side away from the text has no room of its own, so the caret after the last letter does not scroll the field.
        padding: `${down}px ${align === 'right' ? across : 0}px ${down}px ${align === 'left' ? across : 0}px`,
        caretColor: mark.style === 'label' ? inkOn(mark.colour) : mark.colour,
      });
    }

    field.addEventListener('input', () => changed(field.value));
    // The keys are the field's own: Ctrl+Z is for the text, not for the picture.
    field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Escape' && !(e.key === 'Enter' && e.ctrlKey)) return;
      e.preventDefault();
      end();
    });

    return { begin, end, isOpen, place, focus: () => { if (isOpen()) field.focus({ preventScroll: true }); } };
  }

  window.editorTyping = { create };
})();
