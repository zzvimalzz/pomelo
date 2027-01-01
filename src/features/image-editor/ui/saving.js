// SPDX-License-Identifier: AGPL-3.0-or-later
// Saving from the page: Save, Save a copy, the question before a file is written over, and the one before changes are given up. A
// classic script that adds window.editorSaving.
(() => {
  const { NO_CLEAR, choose, saveCopy } = window.editorDialogs;
  const { seeThrough, pageOf } = window.editorBackdropModel;
  const sizeOf = (tab) => window.editorGeometry.outputSize(tab.edit.geometry, tab.width, tab.height);

  // Whether what a tab shows can only be saved as a copy: a collage has no file, and that of a picture would lose what is under the redactions, or cannot have clear
  // parts.
  const onlyCopy = (tab) => !!tab.edit.collage || tab.edit.redact.length > 0 || (NO_CLEAR.includes(tab.ext) && seeThrough(tab.edit, ...sizeOf(tab)));

  function hasClearPixel({ alpha, pixels }) {
    if (alpha) for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true;
    return false;
  }

  // piece: the most bytes in one message. qualities: the default quality of each format that has one. tabs: the open tabs. active(): the
  // one on show. settleEdits(): finish a drag or a slider before the picture is read. saved(tab, edit): the tab's file now holds this edit.
  // close(token): close a tab whose copy is open in its place.
  function create({ piece, qualities, tabs, active, settleEdits, saved, close }) {
    const savedNote = document.getElementById('imgsaved');
    let savedTimer = 0;

    // Draws the picture with this edit and sends it to be saved. all: its pixels, on their way.
    async function rendered(tab, edit, how, all) {
      const pixels = await all, started = performance.now();
      const { rgba, marked, width, height } = window.editorRender.exportPixels({ width: tab.width, height: tab.height, pixels, mask: tab.mask, alpha: tab.alpha }, edit);
      const drawn = Math.round(performance.now() - started) - marked;
      // slice, not subarray: a view would carry its whole buffer with every piece.
      for (let at = 0; at < rgba.length; at += piece) await window.editorApi.savePixels(tab.token, rgba.length, at, rgba.slice(at, at + piece));
      return window.editorApi.save(tab.token, { ...how, width, height, rendered: drawn, marked });
    }

    // Saves the tab's picture over its file, or as a copy, and always as a copy when onlyCopy says so or Pomelo cannot write the format. When
    // only the details changed no pixels are sent, and every format that holds details can be written.
    // The first save over a file asks once whether to replace it. Resolves true when what was asked is done, false when it was not (the user
    // said no, the main process said why in the corner notice, or the picture was changed while it was being saved).
    async function save(tab, copy = false) {
      if (tab.saving || !tab.texture || window.pomeloCard.isOpen()) return false;
      settleEdits();
      tab.motion?.end();
      const { edit } = tab;
      const redacted = edit.redact.length > 0;
      const only = !edit.collage && tab.history.onlyDetails(), changes = edit.details;
      copy ||= onlyCopy(tab) || !(tab.writable || (only && tab.holdsDetails));
      if (!copy && !tab.replaceAsked) {
        const answer = await choose('Replace the original?', `Save over ${tab.name}, or keep it as it is and save a copy.`, [{ label: 'Cancel', value: null }, { label: 'Save a copy', value: 'copy' }, { label: 'Replace', value: 'replace', primary: true }]);
        if (!answer) return false;
        if (answer === 'copy') return save(tab, true);
        tab.replaceAsked = true;
      }
      const size = sizeOf(tab), { width, height } = pageOf(edit.backdrop, ...size);
      // Those of a collage are painted while the dialog is open.
      const all = window.editorCollagePaint.allOf(tab, true);
      all.catch(() => {});
      const options = copy ? await saveCopy({ ext: tab.ext, writable: tab.writable, only, width, height, redacted, clear: seeThrough(edit, ...size) || (!edit.backdrop.fill && hasClearPixel(tab)) }, qualities) : { format: 'same', quality: null, longEdge: null, untouched: only };
      if (!options) return false;
      tab.saving = true;
      document.body.classList.add('busy');
      let result;
      try {
        const how = { mode: copy ? 'copy' : 'replace', ...options, redacted, changes };
        if (options.untouched) result = await window.editorApi.save(tab.token, { ...how, width, height });
        else result = await rendered(tab, edit, how, all);
      } catch {
        result = { stop: 'failed' };
      } finally {
        tab.saving = false;
        document.body.classList.remove('busy');
      }
      if (result.stop === 'changed') {
        const answer = await choose(`${tab.name} was changed by another program.`, '', [{ label: 'Cancel', value: null }, { label: 'Save a copy', value: 'copy', primary: true }]);
        return answer === 'copy' ? save(tab, true) : false;
      }
      if (!result.ok) return false;
      const changed = JSON.stringify(tab.edit) !== JSON.stringify(edit);
      // A copy that opened is already on show, in the edited picture's place, unless that was changed meanwhile.
      if (result.copy === 'opened') { if (!changed) close(tab.token); } else if (!result.copy) saved(tab, edit);
      if ((tab === active() || result.copy === 'opened') && tabs.length === 1) {
        savedNote.textContent = 'Saved';
        savedNote.classList.add('on');
        clearTimeout(savedTimer);
        savedTimer = setTimeout(() => savedNote.classList.remove('on'), 1400);
      }
      return !changed;
    }

    // Resolves true when the tab's changes are saved or given up, false when the user cancels or saving fails.
    async function settle(tab) {
      const answer = await choose(`Save changes to ${tab.name}?`, '', [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'discard' }, { label: onlyCopy(tab) ? 'Save a copy' : 'Save', value: 'save', primary: true }]);
      return answer === 'discard' || (answer === 'save' && save(tab));
    }

    return { save, settle };
  }

  window.editorSaving = { create, onlyCopy };
})();
