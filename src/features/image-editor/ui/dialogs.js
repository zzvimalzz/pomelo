// SPDX-License-Identifier: AGPL-3.0-or-later
// The editor's questions: a card over a veil on the picture. A classic script that adds window.editorDialogs.
(() => {
  const { el } = window.pomeloUi;
  const { loop } = window.pomeloCard;
  const FORMATS = [['same', 'Same'], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP'], ['avif', 'AVIF'], ['heic', 'HEIC'], ['tiff', 'TIFF'], ['bmp', 'BMP'], ['gif', 'GIF'], ['pdf', 'PDF']];
  const WITH_QUALITY = ['jpg', 'webp', 'avif'];
  const HOLD_DETAILS = ['jpg', 'png', 'webp', 'avif', 'heic', 'tiff'];
  const NO_CLEAR = ['jpg', 'bmp'];
  const MIN_EDGE = 16;
  const formatName = (ext) => FORMATS.find(([value]) => value === ext)?.[1] ?? ext.toUpperCase();

  const frame = () => window.pomeloCard.frame(document.getElementById('well'));

  function heading(box, title) {
    const h = el('h3', '', title);
    h.id = 'dialog-title';
    const head = el('div', 'uhead');
    head.append(h);
    box.append(head);
  }

  // Asks a question with its answers as buttons, drawn left to right with the last one as the main one. Resolves with the value of the
  // button chosen, or null on Esc.
  function choose(title, detail, buttons) {
    const { box, close } = frame();
    heading(box, title);
    if (detail) box.append(el('p', 'note', detail));
    const row = el('div', 'row');
    const made = buttons.map(({ label, primary }) => el('button', primary ? 'btn primary' : 'btn', label));
    row.append(...made);
    box.append(row);
    return new Promise((resolve) => {
      const done = (answer) => { close(); resolve(answer); };
      made.forEach((button, i) => { button.onclick = () => done(buttons[i].value); });
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
        else if (e.key === 'Tab') loop(e, made);
      });
      made[made.length - 1].focus();
    });
  }

  function chips(label, options, current, pick) {
    const group = el('div', 'chips');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);
    const buttons = options.map(([value, text]) => {
      const chip = el('button', 'chip', text);
      chip.type = 'button';
      chip.setAttribute('role', 'radio');
      chip.dataset.value = value;
      chip.onclick = () => { pick(value); paint(); };
      return chip;
    });
    const paint = () => { for (const chip of buttons) { const on = chip.dataset.value === current(); chip.classList.toggle('on', on); chip.setAttribute('aria-checked', String(on)); } };
    group.append(...buttons);
    return { group, paint, buttons };
  }

  const field = (label, ...content) => {
    const row = el('div', 'field');
    row.append(el('span', 'flabel', label), ...content);
    return row;
  };

  // The picture is { ext, writable, only, width, height, redacted, clear }: its format, null for a collage, which has no details to keep, whether Save can
  // write that format, whether nothing but its details changed, the size it will have, whether the card says that a redacted picture keeps no details, and
  // whether parts of it are clear. `qualities` is the default quality of each format that has one. Resolves { format, quality, longEdge, details, untouched }
  // (null where it does not apply; untouched: the copy can have the very pixels of the file), or null when the user cancels.
  function saveCopy({ ext, writable, only, width, height, redacted, clear }, qualities) {
    const { box, close } = frame();
    heading(box, 'Save a copy');
    const long = Math.max(width, height);
    const chosen = { format: clear && (!writable || NO_CLEAR.includes(ext)) ? 'png' : writable || only ? 'same' : (ext === 'svg' ? 'png' : 'jpg'), quality: null, custom: false, edge: String(long), details: 'keep' };
    const effective = () => (chosen.format === 'same' ? ext : chosen.format);
    const hasQuality = () => WITH_QUALITY.includes(effective());
    const reset = () => { chosen.quality = qualities[effective()] ?? null; };
    reset();

    const format = chips('Format', FORMATS.filter(([value]) => writable || only || value !== 'same'), () => chosen.format, (value) => { chosen.format = value; reset(); sync(); });
    const white = el('p', 'white', 'Transparent parts become white');
    white.setAttribute('role', 'status');
    const slider = el('input', 'range');
    slider.type = 'range';
    slider.min = '1';
    slider.max = '100';
    slider.setAttribute('aria-label', 'Quality');
    const level = el('span', 'level');
    const quality = field('Quality', slider, level);
    slider.oninput = () => { chosen.quality = Number(slider.value); level.textContent = slider.value; };
    const size = chips('Size', [['original', 'Original'], ['custom', 'Custom']], () => (chosen.custom ? 'custom' : 'original'), (value) => { chosen.custom = value === 'custom'; sync(); });
    const edge = window.pomeloUi.numberField({ label: 'Long edge', min: MIN_EDGE, max: long, value: chosen.edge, onInput: (text) => { chosen.edge = text; sync(); } });
    const result = el('span', 'level');
    const custom = field('Long edge', edge.el, result), sizes = field('Size', size.group);
    // The pixels of a format Pomelo cannot write stay as they are, and so does their number.
    const fixed = () => !writable && chosen.format === 'same', resized = () => chosen.custom && !fixed();
    const kept = chips('Details', [['keep', 'Keep'], ['place', 'No location'], ['none', 'None']], () => chosen.details, (value) => { chosen.details = value; });
    const locked = el('span', 'locked');
    locked.innerHTML = window.pomeloUi.icon('lock');
    locked.append(redacted ? 'None, because it is redacted' : 'None in this format');
    const cancel = el('button', 'btn', 'Cancel');
    const save = el('button', 'btn primary', 'Save…');
    const row = el('div', 'row');
    row.append(cancel, save);
    box.append(field('Format', format.group), white, quality, sizes, custom, ...(ext ? [field('Details', kept.group, locked)] : []), row);

    const edgeValue = () => Number(chosen.edge);
    const edgeOk = () => Number.isInteger(edgeValue()) && edgeValue() >= MIN_EDGE && edgeValue() <= long;
    function sync() {
      format.paint();
      size.paint();
      kept.paint();
      locked.hidden = !redacted && HOLD_DETAILS.includes(effective());
      kept.group.hidden = !locked.hidden;
      sizes.hidden = fixed();
      white.hidden = !clear || !NO_CLEAR.includes(effective());
      quality.hidden = !hasQuality();
      slider.value = String(chosen.quality ?? 100);
      level.textContent = slider.value;
      custom.hidden = !resized();
      const ok = !resized() || edgeOk();
      edge.input.value = chosen.edge;
      edge.input.toggleAttribute('aria-invalid', !ok);
      result.textContent = resized() && ok ? `${Math.round(width * edgeValue() / long)} × ${Math.round(height * edgeValue() / long)}` : '';
      save.disabled = !ok;
    }
    sync();
    const answer = () => ({
      format: chosen.format, quality: hasQuality() ? chosen.quality : null, longEdge: resized() ? edgeValue() : null, details: chosen.details,
      untouched: only && chosen.format === 'same' && !resized() && chosen.quality === (qualities[ext] ?? null),
    });

    return new Promise((resolve) => {
      const done = (answer) => { close(); resolve(answer); };
      cancel.onclick = () => done(null);
      save.onclick = () => { if (!save.disabled) done(answer()); };
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
        else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); save.click(); }
        else if (e.key === 'Tab') loop(e, [...box.querySelectorAll('button:not(.num-step), input')].filter((n) => !n.closest('[hidden]')));
      });
      save.focus();
    });
  }

  // Asks for the name of a look, with `name` filled in; draw(canvas) draws the look on the picture. Resolves with the name, or null when the
  // user cancels.
  function nameLook(title, name, draw) {
    const { box, close } = frame();
    heading(box, title);
    const canvas = el('canvas', 'lookshot'), input = el('input', 'tfield'), row = el('div', 'row');
    const cancel = el('button', 'btn', 'Cancel'), save = el('button', 'btn primary', 'Save');
    input.maxLength = 40;
    input.value = name;
    input.setAttribute('aria-label', 'Name');
    row.append(cancel, save);
    box.append(canvas, input, row);
    draw(canvas);
    input.select();
    return new Promise((resolve) => {
      const done = (answer) => { close(); resolve(answer); };
      cancel.onclick = () => done(null);
      save.onclick = () => done(input.value.trim() || name);
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
        else if (e.key === 'Enter' && e.target === input) { e.preventDefault(); save.click(); }
        else if (e.key === 'Tab') loop(e, [input, cancel, save]);
      });
    });
  }

  window.editorDialogs = { NO_CLEAR, formatName, choose, saveCopy, nameLook };
})();
