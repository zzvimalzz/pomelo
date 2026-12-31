// SPDX-License-Identifier: AGPL-3.0-or-later
// A card over a veil, for the windows' questions. frame(host) puts one inside an element and makes everything round it inert; loop keeps
// Tab inside the card. link and engine are the two cards more than one window asks with. A classic script that adds window.pomeloCard.
(() => {
  const { el, icon, iconButton } = window.pomeloUi;
  let linkOpen = false;

  // look: its class. The card is labelled by the element whose id is dialog-title. While it is up everything round it is inert, so nothing behind it
  // can be clicked, selected or scrolled, and close() gives that back (a folded dock stays inert).
  function frame(host, look = 'card') {
    const box = el('div', look);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'dialog-title');
    const veil = el('div', 'veil');
    veil.append(box);
    veil.addEventListener('mousedown', (e) => { if (e.target === veil) e.preventDefault(); });
    host.append(veil);
    const idle = [];
    for (let n = veil; n !== document.body; n = n.parentElement) {
      for (const other of n.parentElement.children) if (other !== n && !other.inert) { other.inert = true; idle.push(other); }
    }
    const close = () => { veil.remove(); for (const n of idle) n.inert = false; };
    return { box, close };
  }

  function loop(e, stops) {
    const live = stops.filter((s) => !s.disabled);
    const next = live[(live.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + live.length) % live.length];
    e.preventDefault();
    next.focus();
  }

  function heading(box, text, glyph) {
    const head = el('div', 'uhead'), title = el('h3', '', text);
    title.id = 'dialog-title';
    if (glyph) {
      const badge = el('i', 'badge');
      badge.innerHTML = icon(glyph);
      head.append(badge);
    }
    head.append(title);
    box.append(head);
  }

  function choose({ box, close }, title, detail, buttons) {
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

  // Resolves with true when the user chooses to open the address, false otherwise. The address is shown whole: it is what the link
  // really opens, which the text over it may not say. copy(address): copies it. back(): puts the focus back when the card has gone.
  function link(host, address, { copy: copyLink, back }) {
    if (linkOpen) return Promise.resolve(false);
    const { box, close } = frame(host);
    heading(box, 'Open this link?', 'external');
    const shown = el('p', 'addr slimbar', address);
    const cancel = el('button', 'btn', 'Cancel');
    const open = el('button', 'btn primary', 'Open');
    const tip = el('span', 'tip');
    tip.setAttribute('role', 'status');
    let fading = null;
    const copy = iconButton('copy', 'copy', 'Copy link', async () => {
      await copyLink(address);
      tip.textContent = 'Copied';
      tip.classList.add('on');
      clearTimeout(fading);
      fading = setTimeout(() => tip.classList.remove('on'), 1400);
    });
    const field = el('div', 'addrbox');
    field.append(shown, copy, tip);
    const row = el('div', 'row');
    row.append(cancel, open);
    box.append(field, row);
    linkOpen = true;
    return new Promise((resolve) => {
      const done = (answer) => {
        close();
        linkOpen = false;
        back();
        resolve(answer);
      };
      cancel.onclick = () => done(false);
      open.onclick = () => done(true);
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Tab') loop(e, [copy, cancel, open]);
      });
      open.focus();
    });
  }

  // Resolves true once an engine has been installed from the card, false when the user says Not now. While it installs the card
  // cannot be closed; a failed install says why in the card and the button offers Retry. install(onNote): installs it, telling
  // onNote({ note, fraction }) how far it is, and resolves { ok, message }.
  function engine(host, title, { install: run, back }) {
    const { box, close } = frame(host);
    heading(box, title, 'cpu');
    const note = el('p', 'note', 'A one-time download. It runs on this PC and works offline.');
    const meter = el('div', 'meter');
    const line = el('i', 'scanline busy');
    meter.hidden = true;
    meter.append(line);
    const message = el('p');
    message.setAttribute('role', 'alert');
    const inner = el('div');
    inner.append(message);
    const room = el('div', 'emsg');
    room.append(inner);
    const later = el('button', 'btn', 'Not now');
    const install = el('button', 'btn primary', 'Install');
    const row = el('div', 'row');
    row.append(later, install);
    box.append(note, meter, room, row);
    let working = false;
    return new Promise((resolve) => {
      const done = (answer) => {
        close();
        back();
        resolve(answer);
      };
      const rest = (on) => {
        working = on;
        later.disabled = on;
        install.disabled = on;
        install.replaceChildren(on ? el('span', 'spin') : document.createTextNode('Retry'));
        meter.hidden = !on;
      };
      install.onclick = async () => {
        room.classList.remove('on');
        rest(true);
        const result = await run(({ note: text, fraction }) => {
          note.textContent = text;
          line.classList.toggle('busy', typeof fraction !== 'number');
          if (typeof fraction === 'number') line.style.setProperty('--done', `${Math.round(fraction * 100)}%`);
        });
        if (result.ok) { done(true); return; }
        rest(false);
        note.textContent = 'A one-time download. It runs on this PC and works offline.';
        message.textContent = result.message || 'It could not be installed';
        room.classList.add('on');
        install.focus();
      };
      later.onclick = () => done(false);
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); if (!working) done(false); }
        else if (e.key === 'Tab') loop(e, [later, install]);
      });
      install.focus();
    });
  }

  window.pomeloCard = { frame, heading, choose, loop, link, engine, isOpen: () => !!document.querySelector('[aria-modal="true"]') };
})();
