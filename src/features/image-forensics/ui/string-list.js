// SPDX-License-Identifier: AGPL-3.0-or-later
// The text in the file, with a search and a chip for each kind. A classic script that adds window.forensicsStringList.
(() => {
  const { el, icon } = window.pomeloUi;
  const { LINK, PATH, CODE, FLAG } = window.forensicsStrings;
  const { button, copier, marked, seek } = window.forensicsLines;
  const KINDS = [['All', 0], ['Links', LINK], ['Paths', PATH], ['Encoded', CODE], ['Flags', FLAG]];
  // Rows are made in blocks of this many, and only near the part on show. A row is about this high until it has been drawn.
  const BLOCK = 50, ROW_H = 28;

  // host: the element it fills. paint(tab) draws it again only when it is another tab's or has just been read.
  function create(host) {
    const search = seek('Search strings', () => fill()), chips = el('div', 'chips'), body = el('div', 'scrolly'), blocks = new Map();
    let tab = null, drawn = null, kind = 0;
    chips.setAttribute('role', 'radiogroup');
    chips.setAttribute('aria-label', 'Kind');
    chips.append(...KINDS.map(([name, bit]) => { const made = button('chip', '', name, () => pick(bit)); made.setAttribute('role', 'radio'); return made; }));

    function row(at) {
      const { list: all, words } = tab.strings, wanted = search.wanted(), made = el('div', 'str'), told = words.get(at);
      made.append(marked(all[at], wanted), copier(all[at]));
      if (told === undefined) return made;
      const line = el('p');
      line.innerHTML = icon('wand');
      line.append(marked(told, wanted), copier(told));
      made.classList.add('told');
      made.append(line);
      return made;
    }
    const near = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting, boundingClientRect: { height } } of entries) {
        if (isIntersecting) {
          target.replaceChildren(...blocks.get(target).map(row));
          target.style.height = '';
        } else if (height && target.firstChild) {
          // Without a height the whole tab is out of sight, and it comes back as it was.
          target.replaceChildren();
          target.style.height = `${height}px`;
        }
      }
    }, { root: body, rootMargin: '600px 0px' });

    function fill() {
      const wanted = search.wanted(), found = tab.strings, fits = [];
      near.disconnect();
      blocks.clear();
      body.scrollTop = 0;
      if (!found || found.failed) { body.replaceChildren(...(found ? [el('p', 'nope', found.slow ? 'Took too long' : 'Could not be read')] : [])); return; }
      found.list.forEach((text, at) => { if ((!kind || found.kinds[at] & kind) && (!wanted || `${text}\n${found.words.get(at) ?? ''}`.toLowerCase().includes(wanted))) fits.push(at); });
      for (let at = 0; at < fits.length; at += BLOCK) {
        const block = el('div'), some = fits.slice(at, at + BLOCK);
        block.style.height = `${some.length * ROW_H}px`;
        blocks.set(block, some);
      }
      body.replaceChildren(...(found.more ? [el('p', 'few', `The first ${found.list.length.toLocaleString('en')}. The file has more.`)] : []), ...(fits.length ? blocks.keys() : [el('p', 'nope', found.list.length ? 'No match' : 'No text')]));
      for (const block of blocks.keys()) near.observe(block);
    }
    function pick(bit) {
      kind = bit;
      [...chips.children].forEach((chip, i) => { const on = KINDS[i][1] === kind; chip.classList.toggle('on', on); chip.setAttribute('aria-checked', String(on)); });
      fill();
    }
    function paint(to) {
      if (to === tab && to.strings === drawn) return;
      const other = to !== tab;
      tab = to;
      drawn = to.strings;
      if (other) { search.reset(); pick(0); } else fill();
    }
    host.append(search.box, chips, body);
    return { paint };
  }

  window.forensicsStringList = { create };
})();
