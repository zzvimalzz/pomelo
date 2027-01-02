// SPDX-License-Identifier: AGPL-3.0-or-later
// The card that makes or changes a signature: type a name, draw it, or take a picture of one. A classic script that adds window.workspaceSignatureCard.
(() => {
  const { el } = window.pomeloUi;
  const { INK, finish, typed, fromPicture, fromPng } = window.workspaceSignaturePicture;
  const FACES = ['Segoe Script', 'Ink Free', 'Lucida Handwriting'];
  const PAD = { width: 760, height: 300 };
  const TABS = [['type', 'Type'], ['draw', 'Draw'], ['picture', 'Picture']];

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

  function ask(editing, full) {
    const { box, close } = window.workspaceDialogs.frame();
    box.classList.add('sigcard');
    window.pomeloCard.heading(box, editing ? 'Edit signature' : 'New signature', 'sign');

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
    keep.checked = !full;
    keep.disabled = !keep.checked;
    const keepLabel = el('label', 'sigkeep');
    keepLabel.append(keep, 'Keep on this PC for next time');
    if (keep.disabled) keepLabel.title = 'Ten signatures are kept. Delete one to keep another.';
    keepLabel.hidden = !!editing;
    const cancel = el('button', 'btn', 'Cancel');
    const use = el('button', 'btn primary', editing ? 'Save' : 'Use');
    const row = el('div', 'row');
    row.append(cancel, use);
    box.append(tabs, ...Object.values(panes), keepLabel, row);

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
      const done = (answer) => { close(); resolve(answer); };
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

  window.workspaceSignatureCard = { ask };
})();
