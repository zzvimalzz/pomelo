// SPDX-License-Identifier: AGPL-3.0-or-later
// The Text panel: reads the picture on show when it opens, lists its codes and paragraphs, and lays the lines over the picture, where they can be selected. What
// a code holds is a button beside it on the picture. What is under the pointer or was clicked is marked in both places. What was read stays with the tab in pixels of the source, so it follows a crop or a turn. A classic script that adds
// window.editorReadText.
(() => {
  const { el, icon, addressParts } = window.pomeloUi;
  const { places, outputSize, moved } = window.editorGeometry;
  const { meets } = window.editorBurn;
  const { textOpen } = window.editorPanel;
  const card = window.pomeloCard;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  const over = $('lines'), list = $('textview'), well = $('well');
  // The most the reader is sent. A larger copy takes longer and finds little more, and a canvas cannot be much longer than this side.
  const MAX_PIXELS = 16e6, MAX_SIDE = 16000;
  const KINDS = { qr: 'QR code', barcode: 'Barcode' };
  // What can stand before a line (python/read_picture.py), the weakest first.
  const GAPS = ['', ' ', '\t', '\n', '\n\n'];
  // Letters this many times as high as most of the picture's are a heading.
  const LARGE = 1.35;
  const COPIED_MS = 1400;
  const BONES = 9;
  // CSS pixels between a code and its button, and kept free at the bottom of the well for the pill.
  const TAG_GAP = 8, PILL_ROOM = 76;

  // The picture as a JPG for the reader, on white where it is clear, and mirrored when it is shown mirrored: letters can only be read the right way round. Also
  // toSource, from a point of the copy to one of the source, and the scale between them.
  async function copyOf({ pixels, width, height }, mirrored) {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height))), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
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
    let reading = null, missing = false, shown = '', chosen = [], placedAt = null, tagged = [];

    async function read(t, way) {
      reading = t;
      const started = performance.now();
      try {
        const { jpg, scale, toSource } = await copyOf(t, way === 'mirrored');
        const answer = await api.readText(t.token, jpg);
        missing = !!answer.missing;
        if (answer.lines) {
          const inSource = (item) => ({ ...moved(item, toSource), w: item.w / scale, h: item.h / scale });
          t.found[way] = { lines: answer.lines.map(inSource), codes: answer.codes.map(inSource) };
          api.took('text read', performance.now() - started, answer.lines.length, answer.codes.length);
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
      if (!await card.engine(well, 'Reading text needs the PDF engine', { install: run, back: () => $('textbtn').focus({ preventScroll: true }) })) return;
      missing = false;
      paint();
    }

    // A small one shows its icon alone.
    function button(glyph, text, run, small) {
      const made = el('button', small ? 'sm' : 'btn');
      made.type = 'button';
      made.innerHTML = icon(glyph);
      made.append(el('span', '', text));
      if (small) made.title = text;
      made.onclick = run;
      return made;
    }
    // text(): what it copies.
    function copier(label, text, small) {
      let back = null;
      const say = (glyph, words) => { made.firstChild.outerHTML = icon(glyph); made.lastChild.textContent = words; };
      const made = button('copy', label, async () => {
        await api.copyText(text());
        say('check', 'Copied');
        clearTimeout(back);
        back = setTimeout(() => say('copy', label), COPIED_MS);
      }, small);
      made.lastChild.setAttribute('role', 'status');
      return made;
    }
    async function openLink(address, from) {
      if (await card.link(well, address, { copy: api.copyText, back: () => from.focus({ preventScroll: true }) })) api.openLink(address);
    }

    const joined = (lines) => lines.map(({ before, text }, i) => (i ? before : '') + text).join('');
    // One row of the list. nodes: what it lights on the picture; middle: where that is, in pixels of the picture.
    function entry(cls, what, buttons, nodes, middle) {
      const row = el('div', `entry ${cls}`), acts = el('div', 'acts');
      acts.append(...buttons);
      row.append(...what, acts);
      const light = (on) => { for (const node of nodes) node.classList.toggle('on', on); };
      row.onpointerenter = () => light(true);
      row.onpointerleave = () => light(false);
      row.onclick = (e) => { if (!e.target.closest('button') && getSelection().isCollapsed) { choose(row, nodes); window.editorView.showPoint(middle()); } };
      return row;
    }
    function choose(row, nodes) {
      for (const node of chosen) node.classList.remove('now');
      chosen = [row, ...nodes];
      for (const node of chosen) node.classList.add('now');
    }
    function codeRow({ kind, text, link, ring, tag, at }) {
      const [name, rest, glyph] = link ? addressParts(link) : [text.trim(), '', 'qr'];
      const mark = el('i'), words = el('p');
      mark.innerHTML = icon(glyph);
      words.append(el('b', '', name), rest);
      const open = link && button('external', 'Open link', () => openLink(link, open), true);
      const row = entry('code', [mark, words, el('small', '', KINDS[kind])], [copier('Copy', () => text, true), ...(link ? [open] : [])], [ring, tag], () => [at.cx, at.cy]);
      tag.onpointerenter = tag.onpointerleave = (e) => row.classList.toggle('on', e.type === 'pointerenter');
      return row;
    }
    function paragraph(lines, usual) {
      const words = el('p');
      for (const [i, line] of lines.entries()) words.append(i ? line.before : '', line.word);
      const nodes = lines.map((line) => line.node);
      const row = entry('para', [words], [copier('Copy paragraph', () => joined(lines), true)], nodes, () => [lines[0].at.cx, lines[0].at.cy]);
      row.classList.toggle('large', lines.every((line) => line.h > usual * LARGE));
      for (const { node, word } of lines) {
        node.onpointerenter = node.onpointerleave = (e) => word.classList.toggle('on', e.type === 'pointerenter');
        node.onclick = () => { if (getSelection().isCollapsed) { choose(row, nodes); word.scrollIntoView({ block: 'nearest' }); } };
      }
      return row;
    }
    function paragraphs(lines) {
      const usual = lines.map((line) => line.h).sort((a, b) => a - b)[lines.length >> 1], groups = [];
      for (const line of lines) {
        if (!groups.length || line.before === '\n\n') groups.push([]);
        groups.at(-1).push(line);
      }
      return groups.map((group) => paragraph(group, usual));
    }
    // The lines on show. One that follows lines which are not keeps the widest of the gaps between them.
    function kept(lines, seen) {
      const left = [];
      let gap = 0;
      for (const line of lines) {
        gap = Math.max(gap, GAPS.indexOf(line.before));
        if (!seen(line)) continue;
        left.push({ ...line, before: left.length ? GAPS[gap] : '', node: el('span', '', line.text), word: el('span', '', line.text) });
        gap = 0;
      }
      return left;
    }
    function counted(n, what) {
      const head = el('div', 'viewhead');
      head.append(el('span', 'total', `${n} ${what}${n === 1 ? '' : 's'}`));
      return n ? [head] : [];
    }
    function note(text, ...more) {
      const line = el('div', 'waiting');
      line.setAttribute('role', 'status');
      line.append(text, ...more);
      return line;
    }

    // Gives the lines and codes on show their places, and lays them over the picture. The words of a line are clear and as wide as the line on the picture, so what
    // is selected is what is seen.
    function layOver(lines, codes, toShown) {
      for (const item of [...lines, ...codes]) item.at = moved(item, toShown);
      for (const { node, at } of lines) node.style.fontSize = `${at.h}px`;
      for (const { ring, at } of codes) Object.assign(ring.style, { width: `${at.w}px`, height: `${at.h}px`, transform: `translate(${at.cx}px, ${at.cy}px) rotate(${at.angle}deg) translate(-50%, -50%)` });
      // What stands between the lines is for what is copied: a selection leaves nothing between elements that are placed by hand.
      over.replaceChildren(...lines.flatMap(({ before, node }) => [before, node]), ...codes.map(({ ring }) => ring));
      const widths = lines.map(({ node }) => node.offsetWidth);
      lines.forEach(({ node, at }, i) => { node.style.transform = `translate(${at.cx}px, ${at.cy}px) rotate(${at.angle}deg) scaleX(${at.w / widths[i]}) translate(-50%, -50%)`; });
      tags.replaceChildren(...codes.map(({ tag }) => tag));
      tagged = codes.map(({ tag, at }) => {
        tag.style.minWidth = `${tag.offsetWidth}px`;
        const turn = at.angle * Math.PI / 180, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
        return { tag, x: at.cx, y: at.cy, halfW: (at.w * cos + at.h * sin) / 2, halfH: (at.w * sin + at.h * cos) / 2, width: tag.offsetWidth, height: tag.offsetHeight };
      });
      placeTags();
    }

    // What a code holds, on the picture as a button: it opens an address, after the card, and copies anything else.
    function tagOf({ text, link }) {
      const [name, , glyph] = link ? addressParts(link) : [];
      const tag = link ? button(glyph, name, () => openLink(link, tag)) : copier(text.trim(), () => text);
      tag.className = 'tag';
      tag.title = link || text;
      return tag;
    }
    // Under its code, or over it where there is no room, and out of sight with it. The size on screen stays the same at any zoom.
    function placeTags() {
      if (!placedAt) return;
      const { x: left, y: top, zoom } = placedAt, right = well.clientWidth, end = well.clientHeight - PILL_ROOM;
      for (const { tag, x, y, halfW, halfH, width, height } of tagged) {
        const cx = left + x * zoom, cy = top + y * zoom, w = halfW * zoom, h = halfH * zoom, under = cy + h + TAG_GAP;
        tag.classList.toggle('away', cx + w < 0 || cx - w > right || cy + h < 0 || cy - h > well.clientHeight);
        const at = [cx - width / 2, under + height < end ? under : cy - h - TAG_GAP - height], most = [right - width - TAG_GAP, end - height];
        tag.style.transform = `translate(${at.map((v, i) => `${Math.round(Math.max(TAG_GAP, Math.min(v, most[i])))}px`).join()})`;
      }
    }

    const tags = el('div', 'tags');
    well.append(tags);

    // Beside what was selected on the picture, until the selection or the view changes.
    const offer = el('div', 'selbar');
    offer.append(copier('Copy', () => getSelection().toString()));
    offer.onpointerdown = (e) => e.preventDefault();
    document.addEventListener('pointerup', () => setTimeout(() => {
      const chosen = getSelection();
      if (over.hidden || offer.isConnected || chosen.isCollapsed || !over.contains(chosen.anchorNode)) return;
      const around = well.getBoundingClientRect(), at = chosen.getRangeAt(0).getBoundingClientRect();
      well.append(offer);
      const x = (at.left + at.right - offer.offsetWidth) / 2 - around.left, below = at.bottom - around.top + 8;
      offer.style.left = `${Math.max(8, Math.min(x, around.width - offer.offsetWidth - 8))}px`;
      offer.style.top = `${below + offer.offsetHeight + 8 < around.height ? below : Math.max(8, at.top - around.top - offer.offsetHeight - 8)}px`;
    }));
    document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) offer.remove(); });

    const copyAll = copier('Copy all', () => joined(onShow));
    let onShow = [];
    $('textclose').before(copyAll);
    copyAll.hidden = true;

    function paint() {
      const t = textOpen() && tab()?.texture ? tab() : null;
      over.hidden = tags.hidden = !t;
      if (!textOpen()) missing = false;
      if (!t) { shown = ''; if (textOpen()) list.replaceChildren(); return; }
      const { geometry, redact } = t.edit, way = geometry.flipH === geometry.flipV ? 'plain' : 'mirrored', found = t.found[way];
      if (!found && !missing && !reading) read(t, way);
      const now = JSON.stringify([t.token, way, !!found, !!found?.failed, missing, geometry, redact]);
      if (now === shown) return;
      shown = now;
      onShow = [];
      copyAll.hidden = true;
      offer.remove();
      chosen = [];
      tagged = [];
      tags.replaceChildren();

      const [width, height] = outputSize(geometry, t.width, t.height), { toShown } = places(geometry, t.width, t.height);
      Object.assign(over.style, { width: `${width}px`, height: `${height}px` });
      if (!found?.lines) {
        over.replaceChildren(...(found || missing ? [] : [el('i', 'sweep')]));
        if (missing) list.replaceChildren(note('Reading text needs the PDF engine', button('cpu', 'Install', install)));
        else if (found) list.replaceChildren(note("This picture couldn't be read", button('refresh', 'Try again', () => { delete t.found[way]; paint(); })));
        else {
          const bones = el('div', 'bones');
          for (let i = 0; i < BONES; i++) bones.append(el('i'));
          list.replaceChildren(note('Reading…'), bones);
        }
        return;
      }
      const seen = (item) => { const [x, y] = toShown([item.cx, item.cy]); return x >= 0 && y >= 0 && x <= width && y <= height && !redact.some((cover) => meets(cover, item)); };
      const codes = found.codes.filter(seen).map((code) => ({ ...code, ring: el('i', 'codering'), tag: tagOf(code) }));
      onShow = kept(found.lines, seen);
      copyAll.hidden = !onShow.length;
      layOver(onShow, codes, toShown);
      const rows = paragraphs(onShow);
      list.replaceChildren(...counted(codes.length, 'code'), ...codes.map(codeRow), ...counted(rows.length, 'paragraph'), ...rows);
      if (!list.children.length) list.append(note('No text or codes in this picture'));
    }

    // Compare shows the picture without its crop and its redactions, where the lines would not fit.
    window.editorView.onDraw(({ x, y, zoom, comparing }) => {
      offer.remove();
      placedAt = { x, y, zoom };
      placeTags();
      over.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      over.style.setProperty('--px', `${1 / zoom}px`);
      for (const layer of [over, tags]) layer.classList.toggle('away', !!comparing);
    });

    return { paint };
  }

  window.editorReadText = { create };
})();
