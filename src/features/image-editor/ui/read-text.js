// SPDX-License-Identifier: AGPL-3.0-or-later
// The Text panel: reads the picture on show when it opens, lists its text and codes, and lays the lines over the picture, where they can be selected. What was read
// stays with the tab in pixels of the source, so it follows a crop or a turn. A classic script that adds window.editorReadText.
(() => {
  const { el, icon } = window.pomeloUi;
  const { places, outputSize, moved } = window.editorGeometry;
  const { meets } = window.editorBurn;
  const { textOpen } = window.editorPanel;
  const card = window.pomeloCard;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  const over = $('lines'), list = $('textview');
  // Reading a larger copy takes much longer and finds no more: the engine works on 2000 pixels at a time.
  const MAX_SIDE = 4000;
  const KINDS = { qr: 'QR code', barcode: 'Barcode' };
  const COPIED_MS = 1400;

  // The picture as a JPG for the reader, on white where it is clear, and mirrored when it is shown mirrored: letters can only be read the right way round. Also
  // toSource, from a point of the copy to one of the source, and the scale between them.
  async function copyOf({ pixels, width, height }, mirrored) {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const picture = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    const canvas = new OffscreenCanvas(w, h), context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, w, h);
    if (mirrored) context.setTransform(-1, 0, 0, 1, w, 0);
    context.drawImage(picture, 0, 0);
    picture.close();
    const jpg = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer());
    return { jpg, scale, toSource: ([x, y]) => [(mirrored ? w - x : x) * width / w, y * height / h] };
  }

  // tab(): the tab on show, whose `found` holds what was read, for the picture as it is ('plain') and mirrored.
  function create({ tab }) {
    let reading = null, missing = false, shown = '';

    async function read(t, way) {
      reading = t;
      const started = performance.now();
      try {
        const { jpg, scale, toSource } = await copyOf(t, way === 'mirrored');
        const answer = await api.readText(t.token, jpg);
        missing = !!answer.missing;
        if (answer.rows) {
          const inSource = (item) => ({ ...moved(item, toSource), w: item.w / scale, h: item.h / scale });
          t.found[way] = { rows: answer.rows.map((row) => row.map(inSource)), codes: answer.codes.map(inSource) };
          api.took('text read', performance.now() - started, answer.rows.flat().length, answer.codes.length);
        } else if (!missing) t.found[way] = { failed: true };
      } catch {
        t.found[way] = { failed: true };
      }
      reading = null;
      paint();
      if (missing) install();
    }

    async function install() {
      if (!textOpen() || card.isOpen()) return;
      const run = (onNote) => { const stop = api.onInstallNote(onNote); return api.installEngine().finally(stop); };
      if (!await card.engine($('well'), 'Reading text needs the PDF engine', { install: run, back: () => $('textbtn').focus({ preventScroll: true }) })) return;
      missing = false;
      paint();
    }

    function button(glyph, text, run) {
      const made = el('button', 'btn');
      made.type = 'button';
      made.innerHTML = icon(glyph);
      made.append(el('span', '', text));
      made.onclick = run;
      return made;
    }
    function copier(label, text) {
      let back = null;
      const made = button('copy', label, async () => {
        await api.copyText(text);
        made.lastChild.textContent = 'Copied';
        clearTimeout(back);
        back = setTimeout(() => { made.lastChild.textContent = label; }, COPIED_MS);
      });
      made.lastChild.setAttribute('role', 'status');
      return made;
    }
    async function openLink(address, from) {
      if (await card.link($('well'), address, { copy: api.copyText, back: () => from.focus({ preventScroll: true }) })) api.openLink(address);
    }

    function codePart({ kind, text, link }) {
      const part = el('section'), buttons = el('div', 'rowbtns');
      if (link) { const open = button('external', 'Open', () => openLink(link, open)); buttons.append(open); }
      buttons.append(copier('Copy', text));
      part.append(el('h4', '', KINDS[kind]), el('p', 'held', text), buttons);
      return part;
    }
    function textPart(rows) {
      const text = rows.map((row) => row.map((line) => line.text).join(' ')).join('\n');
      const part = el('section'), head = el('h4', '', 'Text');
      head.append(copier('Copy all', text));
      part.append(head, el('p', 'found', text));
      return part;
    }
    function note(text, ...more) {
      const line = el('div', 'waiting');
      line.setAttribute('role', 'status');
      line.append(text, ...more);
      return line;
    }

    // The words of a line are clear and as wide as the line on the picture, so what is selected is what is seen.
    function layOver(rows, codes, toShown) {
      const made = rows.map((row) => row.map((line) => ({ node: el('span', '', line.text), at: moved(line, toShown) }))), lines = made.flat();
      const rings = codes.map((code) => ({ node: el('i', 'codering'), at: moved(code, toShown) }));
      for (const { node, at } of lines) node.style.fontSize = `${at.h}px`;
      for (const { node, at } of rings) Object.assign(node.style, { width: `${at.w}px`, height: `${at.h}px` });
      // The spaces and line breaks are for what is copied: a selection leaves none between elements that are placed by hand.
      over.replaceChildren(...made.flatMap((row) => [...row.flatMap(({ node }, i) => (i ? [' ', node] : [node])), el('br')]), ...rings.map(({ node }) => node));
      const widths = lines.map(({ node }) => node.offsetWidth);
      lines.forEach(({ node, at }, i) => { node.style.transform = `translate(${at.cx}px, ${at.cy}px) rotate(${at.angle}deg) scaleX(${at.w / widths[i]}) translate(-50%, -50%)`; });
      for (const { node, at } of rings) node.style.transform = `translate(${at.cx}px, ${at.cy}px) rotate(${at.angle}deg) translate(-50%, -50%)`;
    }

    function paint() {
      const t = textOpen() && tab()?.texture ? tab() : null;
      over.hidden = !t;
      if (!textOpen()) missing = false;
      if (!t) { shown = ''; if (textOpen()) list.replaceChildren(); return; }
      const { geometry, redact } = t.edit, way = geometry.flipH === geometry.flipV ? 'plain' : 'mirrored', found = t.found[way];
      if (!found && !missing && !reading) read(t, way);
      const now = JSON.stringify([t.token, way, !!found, !!found?.failed, missing, geometry, redact]);
      if (now === shown) return;
      shown = now;

      const [width, height] = outputSize(geometry, t.width, t.height), { toShown } = places(geometry, t.width, t.height);
      Object.assign(over.style, { width: `${width}px`, height: `${height}px` });
      if (!found?.rows) {
        over.replaceChildren(...(found || missing ? [] : [el('i', 'sweep')]));
        if (missing) list.replaceChildren(note('Reading text needs the PDF engine', button('cpu', 'Install', install)));
        else if (found) list.replaceChildren(note("This picture couldn't be read", button('refresh', 'Try again', () => { delete t.found[way]; paint(); })));
        else { const line = note('Reading…'); line.prepend(el('i', 'spin')); list.replaceChildren(line); }
        return;
      }
      const seen = (item) => { const [x, y] = toShown([item.cx, item.cy]); return x >= 0 && y >= 0 && x <= width && y <= height && !redact.some((cover) => meets(cover, item)); };
      const rows = found.rows.map((row) => row.filter(seen)).filter((row) => row.length), codes = found.codes.filter(seen);
      layOver(rows, codes, toShown);
      list.replaceChildren(...codes.map(codePart), ...(rows.length ? [textPart(rows)] : []));
      if (!list.children.length) list.append(note('No text or codes in this picture'));
    }

    // Compare shows the picture without its crop and its redactions, where the lines would not fit.
    window.editorView.onDraw(({ x, y, zoom, comparing }) => {
      over.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      over.style.setProperty('--px', `${1 / zoom}px`);
      over.classList.toggle('away', !!comparing);
    });

    return { paint };
  }

  window.editorReadText = { create };
})();
