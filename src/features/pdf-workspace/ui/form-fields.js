// SPDX-License-Identifier: AGPL-3.0-or-later
// The form fields the person fills in: which were touched, and their values as operations for the PDF engine. A classic script that adds window.workspaceFields.
(() => {
  const CALCULATES = 'Some fields in this form calculate values. Pomelo does not run scripts in documents, so those fields are not updated.';
  // For each open pdf.js document, the form widgets the person has set and the page of each.
  const filled = new WeakMap();
  const filling = (pdf) => !!pdf && filled.has(pdf);

  // The values of form fields that differ from the file's, as operations. pdf.js keeps them in the same storage as the editor's entries,
  // along with values it fills in itself for fields nobody touched, so only the widgets the person set are read, and with them the other
  // widgets of a text or choice field, which pdf.js keeps in step.
  async function values(pdf) {
    if (!filling(pdf)) return [];
    const wanted = new Map(filled.get(pdf));
    for (const widgets of (await pdf.getFieldObjects())?.values() ?? []) {
      if (widgets.some((w) => wanted.has(w.id) && ['text', 'combobox', 'listbox'].includes(w.type))) for (const w of widgets) if (w.type) wanted.set(w.id, w.page + 1);
    }
    const { map } = pdf.annotationStorage.serializable;
    const ops = [];
    const read = new Map();
    for (const [id, page] of wanted) {
      if (!read.has(page)) read.set(page, await (await pdf.getPage(page)).getAnnotations());
      const field = read.get(page).find((a) => a.id === id);
      const given = map?.get(id)?.value;
      if (!field || given === undefined || field.pushButton) continue;
      let value;
      let was;
      if (field.fieldType === 'Btn') {
        value = !!given;
        was = field.fieldValue === (field.radioButton ? field.buttonValue : field.exportValue);
        if (field.radioButton && !value) continue;
      } else if (field.fieldType === 'Ch') {
        const chosen = [given].flat().filter((v) => v !== ' ');
        value = field.multiSelect ? chosen : chosen[0] ?? '';
        was = field.multiSelect ? [field.fieldValue].flat() : [field.fieldValue].flat()[0] ?? '';
      } else {
        value = String(given ?? '');
        was = field.fieldValue ?? '';
      }
      if (JSON.stringify(value) === JSON.stringify(was)) continue;
      // pdf.js names a widget by its object number; one written inside another object has none the engine could find.
      const object = /^(\d+)R/.exec(id);
      if (!object) throw new Error('This field cannot be filled in.');
      ops.push({ op: 'form.fill', page, xref: Number(object[1]), value });
    }
    return ops;
  }

  // `current()` gives the tab on show, and `changed()` is called when a field of it was set.
  function watch(container, eventBus, { current, changed }) {
    const fill = (e) => {
      const box = e.target.closest?.('.annotationLayer [data-element-id]');
      if (!box || !current()?.pdf) return;
      const owner = current();
      const { pdf } = owner;
      if (!filled.has(pdf)) {
        filled.set(pdf, new Map());
        pdf.getCalculationOrderIds().then((ids) => { if (ids?.length) window.workspaceChanges.note(owner, CALCULATES); });
      }
      filled.get(pdf).set(box.dataset.elementId, Number(box.closest('.page').dataset.pageNumber));
      changed();
    };
    for (const type of ['input', 'change', 'resetform']) container.addEventListener(type, fill, true);
    // pdf.js writes every list box in 9 points, whatever the file asks. Where the file leaves the size open the engine draws 12.
    eventBus.on('annotationlayerrendered', async ({ source }) => {
      const lists = source.div.querySelectorAll('.choiceWidgetAnnotation select[size]');
      if (!lists.length) return;
      const annotations = await source.pdfPage.getAnnotations();
      for (const list of lists) {
        const size = annotations.find((a) => a.id === list.dataset.elementId)?.defaultAppearanceData?.fontSize || 12;
        list.style.fontSize = `calc(${size}px * var(--total-scale-factor))`;
      }
    });
  }

  window.workspaceFields = { filling, values, forget: (pdf) => filled.delete(pdf), watch };
})();
