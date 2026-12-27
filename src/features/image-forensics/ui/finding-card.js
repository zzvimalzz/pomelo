// SPDX-License-Identifier: AGPL-3.0-or-later
// The card of one finding: what it says, and the buttons that show, open and save what was found. Everything that comes from a file goes in as
// text. A classic script that adds window.forensicsCard.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;
  const LEVELS = { found: 'Found', worth: 'Worth a look', note: 'Note' };
  const SAVED_MS = 1200;

  function pairOf([shown, inside]) {
    const pair = el('div', 'pair');
    for (const [canvas, words] of [[shown, 'On show'], [inside, 'Inside']]) {
      const one = el('figure');
      one.append(canvas, el('figcaption', '', words));
      pair.append(one);
    }
    return pair;
  }

  // Off while what it starts is running. The keyboard comes back to it then, or to its card when that was drawn again without it.
  function starter(card, cls, label, run) {
    const made = button(cls, '', label, async () => {
      const held = document.activeElement === made;
      made.disabled = true;
      await run().catch(() => {});
      made.disabled = false;
      if (held && document.activeElement === document.body) (made.isConnected ? made : card.firstChild).focus();
    });
    return made;
  }

  function saver(card, { id, label, what = id }, save) {
    const made = starter(card, 'btn soft', label, async () => {
      if (!await save(what)) return;
      made.textContent = 'Saved';
      setTimeout(() => { made.textContent = label; }, SAVED_MS);
    });
    return made;
  }

  function sayOf(says) {
    const made = el('div', 'said bad');
    made.setAttribute('role', 'status');
    made.append(...says.map((one) => el('div', '', typeof one === 'string' ? one : `${window.forensicsFindings.shownName(one[0])}: ${one[1]}`)));
    return made;
  }

  // choose, reveal, goTo, lookAt, look, save, openZip: what a card can start, see panel.js. Returns { finding, card, shown, revealer }: shown() is
  // called when the card opens, and revealer is the button that shows what a file leaves out, on the card that has one.
  function create(finding, { choose, reveal, goTo, lookAt, look, save, openZip }) {
    const card = el('article', `finding ${finding.level}`), mark = el('i'), text = el('span'), more = el('div', 'more'), inner = el('div'), acts = el('nav');
    const head = button('', '', '', () => choose(finding.id)), level = el('div', 'lv', LEVELS[finding.level]);
    mark.innerHTML = icon(finding.icon);
    if (finding.method) level.append(el('span', '', finding.method));
    text.append(level, el('div', 'tt', finding.title));
    if (finding.text) text.append(el('div', 'ds', finding.text));
    head.append(mark, text);
    head.setAttribute('aria-expanded', 'false');
    if (finding.pair) inner.append(pairOf(finding.pair));
    if (finding.more) inner.append(el('p', '', finding.more));
    const revealer = finding.whole && starter(card, 'btn soft', 'Show', reveal);
    if (revealer) acts.append(revealer);
    if (finding.view) acts.append(button('btn soft', '', 'Show', () => lookAt(finding.view, finding.frame ?? 0)));
    else if (finding.frame !== undefined) acts.append(button('btn soft', '', 'Show', () => goTo(finding.frame)));
    const kept = [...(finding.opens ?? []).map((zip) => starter(card, 'btn primary', zip.label, () => openZip(zip))), ...(finding.saves ?? []).map((one) => saver(card, one, save))];
    const payload = finding.file && window.forensicsPayload.create(finding.file, kept);
    if (payload) {
      card.classList.add('payload');
      inner.append(payload.el);
    } else acts.append(...kept);
    if (finding.find) acts.append(button('btn soft', '', 'Show in Details', () => look(finding.find)));
    if (acts.firstChild) inner.append(acts);
    if (finding.says?.length) inner.append(sayOf(finding.says));
    more.inert = true;
    more.append(inner);
    card.append(head, more);
    return { finding, card, shown: payload?.show, revealer };
  }

  window.forensicsCard = { create };
})();
