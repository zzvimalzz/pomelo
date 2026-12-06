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
  const MAX_KEPT = 10;
  let library = { signatures: [], default: null };
  let armed = null;
  let on = false;
  let hooks = { redraw() {}, cancel() {} };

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
    const pad = {
      canvas,
      empty: true,
      clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); pad.empty = true; changed(); },
      fill(image) {
        const k = Math.min(canvas.width / image.width, canvas.height / image.height) * 0.9;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, (canvas.width - image.width * k) / 2, (canvas.height - image.height * k) / 2, image.width * k, image.height * k);
        pad.empty = false;
        changed();
      },
    };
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

  async function fromPng(png) {
    const bitmap = await createImageBitmap(blobOf(png));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas;
  }

  function ask(editing) {
    const { box, close } = window.pomeloCard.frame(document.querySelector('.well'));
    box.classList.add('sigcard');
    const badge = el('i', 'badge');
    badge.innerHTML = icon('sign');
    const title = el('h3', '', editing ? 'Edit signature' : 'New signature');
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
    keep.checked = library.signatures.length < MAX_KEPT;
    keep.disabled = !keep.checked;
    const keepLabel = el('label', 'sigkeep');
    keepLabel.append(keep, 'Keep on this PC for next time');
    if (keep.disabled) keepLabel.title = 'Ten signatures are kept. Delete one to keep another.';
    keepLabel.hidden = !!editing;
    const cancel = el('button', 'btn', 'Cancel');
    const use = el('button', 'btn primary', editing ? 'Save' : 'Use');
    const row = el('div', 'row');
    row.append(cancel, use);
    box.append(head, tabs, ...Object.values(panes), keepLabel, row);

    let tab = editing ? editing.kind ?? 'draw' : 'type';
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
    if (editing?.kind === 'type') {
      name.value = editing.text ?? '';
      if (FACES.includes(editing.face)) face = editing.face;
    }
    showFace();
    show(tab);
    if (editing && tab !== 'type') {
      fromPng(editing.png).then((image) => {
        if (tab === 'draw') pad.fill(image);
        else { picture = image; preview.width = image.width; preview.height = image.height; preview.getContext('2d').drawImage(image, 0, 0); preview.hidden = false; zone.hidden = true; ready(); }
      });
    }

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
        const typedName = tab === 'type' ? { text: name.value.trim(), face } : {};
        done({ made, kind: tab, keep: !!editing || keep.checked, ...typedName });
      };
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
        else if (e.key === 'Enter' && e.target === name && !use.disabled) { e.preventDefault(); use.click(); }
        else if (e.key === 'Tab') window.pomeloCard.loop(e, [...box.querySelectorAll('button, input:not([type="file"])')].filter((n) => n.offsetParent !== null));
      });
      (tab === 'type' ? name : buttons.find((b) => b.dataset.tab === tab)).focus();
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

  const record = (id) => library.signatures.find((s) => s.id === id);

  async function placeable(png, id) {
    const bitmap = await createImageBitmap(blobOf(png));
    const made = { id, blob: blobOf(png), width: bitmap.width / SCALE, height: bitmap.height / SCALE };
    bitmap.close();
    return made;
  }

  const redraw = () => { window.workspaceSignatures.refresh(); hooks.redraw(); };

  async function arm(kept) {
    const next = await placeable(kept.png, kept.id);
    if (!on) return;
    armed = next;
    redraw();
  }

  // Takes a new state of the kept signatures. The one waiting to be placed gives way to the default when it has gone.
  async function adopt(state) {
    library = state;
    if (armed?.id && !record(armed.id)) armed = null;
    if (on && !armed && record(library.default)) await arm(record(library.default));
    else redraw();
  }

  // Takes what the main process answers: the new state of the kept signatures, or { error } with the sentence that says why not.
  // Resolves that sentence, or '' when it was done.
  async function change(call) {
    const result = await call.catch(() => ({ error: 'The signatures could not be saved' }));
    if (result?.error) {
      window.workspaceSignatures.say(result.error);
      return result.error;
    }
    window.workspaceSignatures.say('');
    await adopt(result);
    return '';
  }

  async function add() {
    const answer = await ask(null);
    if (!answer) return;
    const { made, keep, ...kind } = answer;
    const png = await base64(made.blob);
    if (!keep) {
      armed = await placeable(png);
      redraw();
      return;
    }
    if (await change(window.workspaceApi.saveSignature({ png, ...kind }))) return;
    const kept = library.signatures.at(-1);
    if (kept?.png === png) await arm(kept);
  }

  async function edit(kept) {
    const answer = await ask(kept);
    if (!answer) return;
    const { made, ...kind } = answer;
    if (await change(window.workspaceApi.saveSignature({ id: kept.id, name: kept.name, png: await base64(made.blob), ...kind }))) return;
    if (armed?.id === kept.id) await arm(record(kept.id));
  }

  const button = (name, title, pressed, run) => {
    const b = ui.option(name, title, pressed, run);
    if (pressed === null) b.removeAttribute('aria-pressed');
    return b;
  };

  const panel = (open) => window.workspaceSignatures.show(open);

  function bar() {
    const hint = armed ? 'Click the page to place it' : library.signatures.length ? 'Choose a signature' : 'Add a signature';
    return [
      el('span', 'hint', hint), el('span', 'sep'),
      button('sign', 'Signatures', window.workspaceSignatures.isOpen(), () => panel(!window.workspaceSignatures.isOpen())),
      button('close', 'Cancel', null, hooks.cancel),
    ];
  }

  function place(viewer, e) {
    const page = e.target.closest?.('.page');
    const layer = page && armed && viewer.getPageView(Number(page.dataset.pageNumber) - 1)?.annotationEditorLayer?.annotationEditorLayer;
    if (!layer) return false;
    const at = layer.div.getBoundingClientRect();
    const [across, down] = [e.clientX - at.left, e.clientY - at.top];
    // The editor counts a turned page's offsets from the page's own corner, as pdf.js does for the middle of the page.
    const sideways = viewer.getPageView(Number(page.dataset.pageNumber) - 1).viewport.rotation % 180 !== 0;
    const editor = layer.createAndAddNewEditor({ offsetX: sideways ? down : across, offsetY: sideways ? across : down }, true, { bitmapFile: new File([armed.blob], 'signature.png', { type: 'image/png' }) });
    const [width, height] = editor.pageDimensions;
    editor.width = armed.width / width;
    editor.height = armed.height / height;
    layer.setSelected(editor);
    return true;
  }

  async function enter() {
    on = true;
    armed = null;
    window.workspaceSignatures.show(true);
    library = await window.workspaceApi.signatures().catch(() => library);
    if (on) await adopt(library);
  }

  function leave() {
    on = false;
    armed = null;
    window.workspaceSignatures.show(false);
  }

  window.workspaceSignature = {
    bar, place, encode, enter, leave, panel, add, edit, thumbnail,
    bind: (given) => {
      hooks = given;
      window.workspaceSignatures.onchange(() => hooks.redraw());
    },
    library: () => library,
    armedId: () => armed?.id ?? null,
    use: (kept) => arm(kept),
    rename: (kept, name) => change(window.workspaceApi.saveSignature({ ...kept, name })),
    remove: (kept) => change(window.workspaceApi.forgetSignature(kept.id)),
    reorder: (ids) => change(window.workspaceApi.orderSignatures(ids)),
    makeDefault: (kept) => change(window.workspaceApi.defaultSignature(kept.id)),
  };
})();
