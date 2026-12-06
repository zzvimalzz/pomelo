// SPDX-License-Identifier: AGPL-3.0-or-later
// The Sign tool: the signatures kept for next time, the New signature card, and putting a chosen signature on a page. A signature is a
// PNG on a transparent ground, made on a canvas from a typed name, a drawing or a picture, and placed as a picture the pdf.js editor can
// move and resize. It is a picture of a signature and is never called a digital signature. A classic script that adds window.workspaceSignature.
(() => {
  const { el, icon } = window.pomeloUi;
  const ui = window.workspaceMarkupBar;
  const INK = '#1c1c1e';
  const SCALE = 4;
  const LIMIT = { width: 180 * SCALE, height: 72 * SCALE };
  const MAX_SIDE = 4096;
  const PICTURE_SIDE = 1600;
  const FACES = ['Segoe Script', 'Ink Free', 'Lucida Handwriting'];
  const PAD = { width: 760, height: 300 };
  const PAPER = { white: 240, grey: 150 };
  const TABS = [['type', 'Type'], ['draw', 'Draw'], ['picture', 'Picture']];
  let saved = [];

  async function base64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  }

  const blobOf = (png) => new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' });

  async function encode(source, turn) {
    const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    const [w, h] = [Math.round(source.width * k), Math.round(source.height * k)];
    const sideways = turn % 180 !== 0;
    const canvas = new OffscreenCanvas(sideways ? h : w, sideways ? w : h);
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
    return base64(await canvas.convertToBlob({ type: 'image/png' }));
  }

  async function finish(source) {
    const scratch = new OffscreenCanvas(source.width, source.height);
    const read = scratch.getContext('2d', { willReadFrequently: true });
    read.drawImage(source, 0, 0);
    const { data, width, height } = read.getImageData(0, 0, source.width, source.height);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] <= 8) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) return null;
    const [w, h] = [right - left + 1, bottom - top + 1];
    const k = Math.min(LIMIT.width / w, LIMIT.height / h);
    const out = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scratch, left, top, w, h, 0, 0, out.width, out.height);
    return { blob: await out.convertToBlob({ type: 'image/png' }), width: out.width / SCALE, height: out.height / SCALE };
  }

  function typed(name, face) {
    const size = 160;
    const font = `${size}px "${face}"`;
    const probe = new OffscreenCanvas(1, 1).getContext('2d');
    probe.font = font;
    const canvas = new OffscreenCanvas(Math.ceil(probe.measureText(name).width) + size, size * 2);
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    ctx.fillStyle = INK;
    ctx.fillText(name, size / 2, size * 1.3);
    return canvas;
  }

  async function fromPicture(file) {
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    for (let i = 0; i < data.length; i += 4) {
      const darkest = Math.min(data[i], data[i + 1], data[i + 2]);
      data[i + 3] *= Math.min(1, Math.max(0, (PAPER.white - darkest) / (PAPER.white - PAPER.grey)));
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  function drawPad(changed) {
    const canvas = el('canvas', 'sigpad');
    canvas.width = PAD.width;
    canvas.height = PAD.height;
    canvas.setAttribute('aria-label', 'Draw your signature here');
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 6;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = INK;
    const pad = { canvas, empty: true, clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); pad.empty = true; changed(); } };
    let last = null;
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      last = at(e);
      ctx.beginPath();
      ctx.arc(last[0], last[1], 3, 0, Math.PI * 2);
      ctx.fill();
      pad.empty = false;
      changed();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!last) return;
      const next = at(e);
      ctx.beginPath();
      ctx.moveTo(last[0], last[1]);
      ctx.lineTo(next[0], next[1]);
      ctx.stroke();
      last = next;
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { last = null; });
    return pad;
  }

  function ask() {
    const { box, close } = window.pomeloCard.frame(document.querySelector('.well'));
    box.classList.add('sigcard');
    const badge = el('i', 'badge');
    badge.innerHTML = icon('sign');
    const title = el('h3', '', 'New signature');
    title.id = 'dialog-title';
    const head = el('div', 'uhead');
    head.append(badge, title);

    const tabs = el('div', 'seg3');
    tabs.setAttribute('role', 'radiogroup');
    tabs.setAttribute('aria-label', 'How to make the signature');
    const panes = {};
    const buttons = TABS.map(([id, text]) => {
      const b = el('button', '', text);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.tab = id;
      return b;
    });
    tabs.append(...buttons);

    const name = el('input', 'fld');
    name.type = 'text';
    name.placeholder = 'Your name';
    name.maxLength = 60;
    name.autocomplete = 'off';
    name.spellcheck = false;
    name.setAttribute('aria-label', 'Your name');
    const faces = el('div', 'sigfaces');
    faces.setAttribute('role', 'radiogroup');
    faces.setAttribute('aria-label', 'Handwriting');
    let face = FACES[0];
    const faceButtons = FACES.map((family) => {
      const b = el('button', 'sigface');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', family);
      b.title = family;
      b.style.fontFamily = `"${family}"`;
      b.onclick = () => { face = family; showFace(); };
      return b;
    });
    faces.append(...faceButtons);
    const showFace = () => {
      for (const [i, b] of faceButtons.entries()) {
        b.textContent = name.value.trim() || 'Your name';
        b.setAttribute('aria-checked', String(FACES[i] === face));
      }
    };
    panes.type = el('div', 'sigpane');
    panes.type.append(name, faces);

    const pad = drawPad(() => ready());
    const clear = el('button', 'btn sigclear', 'Clear');
    clear.type = 'button';
    clear.onclick = () => pad.clear();
    panes.draw = el('div', 'sigpane');
    panes.draw.append(pad.canvas, clear);

    const choose = el('input');
    choose.type = 'file';
    choose.accept = 'image/png,image/jpeg';
    choose.hidden = true;
    const zone = el('button', 'addfiles sigdrop', 'Drop a PNG or JPG here, or click to choose one');
    zone.type = 'button';
    zone.dataset.drops = '';
    const preview = el('canvas', 'sigshown');
    preview.hidden = true;
    const problem = el('p', 'cnote bad');
    problem.setAttribute('role', 'alert');
    let picture = null;
    const take = async (file) => {
      problem.textContent = '';
      try {
        picture = await fromPicture(file);
      } catch {
        picture = null;
        problem.textContent = 'This picture could not be read';
      }
      preview.hidden = !picture;
      zone.hidden = !!picture;
      if (picture) {
        preview.width = picture.width;
        preview.height = picture.height;
        preview.getContext('2d').drawImage(picture, 0, 0);
      }
      ready();
    };
    zone.onclick = () => choose.click();
    preview.onclick = () => choose.click();
    choose.onchange = () => { if (choose.files[0]) take(choose.files[0]); };
    zone.addEventListener('dragover', (e) => e.preventDefault());
    zone.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
    panes.picture = el('div', 'sigpane');
    panes.picture.append(zone, preview, choose, problem);

    const keep = el('input');
    keep.type = 'checkbox';
    keep.checked = true;
    const keepLabel = el('label', 'sigkeep');
    keepLabel.append(keep, 'Keep on this PC for next time');
    const cancel = el('button', 'btn', 'Cancel');
    const use = el('button', 'btn primary', 'Use');
    const row = el('div', 'row');
    row.append(cancel, use);
    box.append(head, tabs, ...Object.values(panes), keepLabel, row);

    let tab = 'type';
    const source = () => ({ type: () => name.value.trim() && typed(name.value.trim(), face), draw: () => !pad.empty && pad.canvas, picture: () => picture }[tab]() || null);
    const ready = () => { use.disabled = !source(); };
    const show = (id) => {
      tab = id;
      for (const b of buttons) b.setAttribute('aria-checked', String(b.dataset.tab === id));
      for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== id;
      ready();
    };
    for (const b of buttons) b.onclick = () => { show(b.dataset.tab); (tab === 'type' ? name : b).focus(); };
    name.oninput = () => { showFace(); ready(); };
    showFace();
    show('type');

    return new Promise((resolve) => {
      const done = (answer) => {
        close();
        document.getElementById('scroller').focus();
        resolve(answer);
      };
      cancel.onclick = () => done(null);
      use.onclick = async () => {
        const made = await finish(source());
        if (!made) return;
        if (keep.checked) saved = await window.workspaceApi.saveSignature(await base64(made.blob)).catch(() => saved);
        done(made);
      };
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
        else if (e.key === 'Enter' && e.target === name && !use.disabled) { e.preventDefault(); use.click(); }
        else if (e.key === 'Tab') window.pomeloCard.loop(e, [...box.querySelectorAll('button, input:not([type="file"])')].filter((n) => n.offsetParent !== null));
      });
      name.focus();
    });
  }

  async function thumbnail(canvas, png) {
    const bitmap = await createImageBitmap(blobOf(png));
    const k = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (canvas.width - bitmap.width * k) / 2, (canvas.height - bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k);
    bitmap.close();
  }

  const button = (name, title, run) => {
    const b = ui.option(name, title, false, run);
    b.removeAttribute('aria-pressed');
    return b;
  };

  function bar({ chosen, pick, cancel, redraw }) {
    if (chosen) return [el('span', 'hint', 'Click the page to place it'), el('span', 'sep'), button('close', 'Cancel', cancel)];
    const parts = saved.map(({ id, png }) => {
      const wrap = el('span', 'sigsaved');
      const use = el('button', 'sigpick');
      use.type = 'button';
      use.title = use.ariaLabel = 'Use this signature';
      const picture = el('canvas');
      picture.width = 96;
      picture.height = 36;
      thumbnail(picture, png);
      use.append(picture);
      use.onclick = async () => {
        const bitmap = await createImageBitmap(blobOf(png));
        pick({ blob: blobOf(png), width: bitmap.width / SCALE, height: bitmap.height / SCALE });
        bitmap.close();
      };
      const remove = ui.action('trash', 'Remove this signature', async () => { saved = await window.workspaceApi.forgetSignature(id); redraw(); });
      wrap.append(use, remove);
      return wrap;
    });
    if (parts.length) parts.push(el('span', 'sep'));
    parts.push(button('plus', 'New signature', async () => { const made = await ask(); if (made) pick(made); else redraw(); }));
    return parts;
  }

  function place(viewer, e, signature) {
    const page = e.target.closest?.('.page');
    const layer = page && viewer.getPageView(Number(page.dataset.pageNumber) - 1)?.annotationEditorLayer?.annotationEditorLayer;
    if (!layer) return false;
    const at = layer.div.getBoundingClientRect();
    const [across, down] = [e.clientX - at.left, e.clientY - at.top];
    // The editor counts a turned page's offsets from the page's own corner, as pdf.js does for the middle of the page.
    const sideways = viewer.getPageView(Number(page.dataset.pageNumber) - 1).viewport.rotation % 180 !== 0;
    const editor = layer.createAndAddNewEditor({ offsetX: sideways ? down : across, offsetY: sideways ? across : down }, true, { bitmapFile: new File([signature.blob], 'signature.png', { type: 'image/png' }) });
    const [width, height] = editor.pageDimensions;
    editor.width = signature.width / width;
    editor.height = signature.height / height;
    layer.setSelected(editor);
    return true;
  }

  window.workspaceSignature = {
    bar, place, encode,
    load: async () => { saved = await window.workspaceApi.signatures().catch(() => saved); },
  };
})();
