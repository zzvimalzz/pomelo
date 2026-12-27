// SPDX-License-Identifier: AGPL-3.0-or-later
// What the card of a file that was taken out holds: its text, its bytes or its details, never as a page and never run. A classic script that adds
// window.forensicsPayload.
(() => {
  const { el, icon, fileSize } = window.pomeloUi, { button, copier } = window.forensicsLines, { kindWords, shownName } = window.forensicsFindings, { READ } = window.forensicsExtraction;
  const api = window.forensicsApi;
  const HEX = 16384, ROW = 8;
  const SUMS = [['MD5', 'md5'], ['SHA-1', 'sha1'], ['SHA-256', 'sha256']];
  const COPIED_MS = 1200;

  function hexOf(bytes) {
    const lines = [];
    for (let at = 0; at < bytes.length; at += ROW) {
      const part = [...bytes.subarray(at, at + ROW)];
      lines.push(`${at.toString(16).padStart(4, '0')} ${part.map((byte) => byte.toString(16).padStart(2, '0')).join(' ').padEnd(ROW * 3 - 1)} ${part.map((byte) => (byte > 31 && byte < 127 ? String.fromCharCode(byte) : '.')).join('')}`);
    }
    return lines.join('\n');
  }

  // acts: the buttons that every file has. Returns { el, show }: the text or the bytes are written the first time show() is called.
  function create(file, acts) {
    const { bytes, text, hashes, ways } = file, { length } = bytes, own = shownName(file.name), wrap = el('div', 'look'), head = el('div', 'file'), about = el('div'), pick = el('div', 'seg3'), body = el('div', 'part'), nav = el('nav');
    const copy = button('btn soft', '', 'Copy text', () => {
      api.copy(new TextDecoder().decode(bytes));
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy text'; }, COPIED_MS);
    });
    const each = (key) => [...new Set(ways.map((way) => way[key]).filter(Boolean))].join(', ');

    function fact(label, value, copied) {
      const row = el('div');
      row.append(el('span', '', label), el('b', copied ? 'sum' : '', value));
      if (copied) row.append(copier(copied, `Copy ${label}`, 'ib'));
      return row;
    }
    function facts(rows) {
      const made = el('div', 'facts');
      made.append(...rows.filter(([, value]) => value).map((row) => fact(...row)));
      return made;
    }
    function view(cls, words, most) {
      const made = el('div', `view ${cls} slimbar`, words);
      made.tabIndex = 0;
      made.setAttribute('role', 'region');
      made.setAttribute('aria-label', cls === 'hex' ? 'Hex' : 'Text');
      const { sha256 } = hashes;
      return [made, ...(length > most ? [el('div', 'cut', `The first ${fileSize(most)} of ${fileSize(length)}`)] : []), facts([['Encryption', each('lock')], ['Integrity', 'Verified'], ['SHA-256', `${sha256.slice(0, 6)}…${sha256.slice(-4)}`, sha256]])];
    }
    const PARTS = {
      Text: () => view('words', text, READ),
      Hex: () => view('hex', hexOf(bytes.subarray(0, HEX)), HEX),
      Details: () => [facts([['Method', each('method')], ['Encryption', each('lock')], ['Packed', each('packed')], ['Integrity', 'Verified'], ['Place', each('place')], ['Exact size', `${length.toLocaleString('en')} bytes`], ...SUMS.map(([label, key]) => [label, hashes[key], hashes[key]])])],
    };

    function turn(name) {
      for (const one of pick.children) one.setAttribute('aria-checked', String(one.textContent === name));
      body.replaceChildren(...PARTS[name]());
      copy.hidden = name !== 'Text';
    }

    head.innerHTML = icon('file');
    about.append(el('b', '', own), el('span', '', `${kindWords(file.kind)} · ${fileSize(length)}`));
    head.append(about);
    pick.setAttribute('role', 'radiogroup');
    pick.setAttribute('aria-label', 'Shown as');
    pick.append(...Object.keys(PARTS).map((name) => { const one = button('', '', name, () => turn(name)); one.setAttribute('role', 'radio'); return one; }));
    pick.firstChild.disabled = text === null;
    nav.append(copy, ...acts);
    copy.hidden = text === null;
    wrap.append(head, pick, body, nav);
    return { el: wrap, show: () => { if (!body.firstChild) turn(text === null ? 'Hex' : 'Text'); } };
  }

  window.forensicsPayload = { create };
})();
