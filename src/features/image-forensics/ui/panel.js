// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel beside the picture: the ribbon with a card for each finding and the list of checks, the details and the text in the file, each
// with a search. Everything that comes from a file goes in as text. A classic script that adds window.forensicsPanel.
(() => {
  const { el, icon, fileSize, degrees, detailGroup } = window.pomeloUi;
  const { list, checks, nameOf, spoken } = window.forensicsFindings;
  const { LINK, PATH, CODE, FLAG } = window.forensicsStrings;
  const api = window.forensicsApi;
  const LEVELS = { found: 'Found', worth: 'Worth a look', note: 'Note' };
  const STATES = { ok: 'check', off: 'minus', bad: 'ban', wait: 'more' };
  const PARTS = { details: '--wave-text', picture: '--wave', extra: '--accent' };
  const RIBBON_W = 304, RIBBON_H = 40, GAP = 1.2;
  const MAX_VALUE = 500, BEFORE = 40, COPIED_MS = 1200;
  const KINDS = [['All', 0], ['Links', LINK], ['Paths', PATH], ['Encoded', CODE], ['Flags', FLAG]];
  // Rows are made in blocks of this many, and only near the part on show. A row is about this high until it has been drawn.
  const BLOCK = 50, ROW_H = 28;
  const dark = matchMedia('(prefers-color-scheme: dark)');

  function button(cls, glyph, text, run) {
    const made = el('button', cls);
    made.type = 'button';
    if (glyph) { made.innerHTML = icon(glyph); made.title = text; made.setAttribute('aria-label', text); } else made.textContent = text;
    made.onclick = run;
    return made;
  }

  const copier = (value) => {
    const made = button('cp', 'copy', 'Copy', () => { api.copy(value); made.innerHTML = icon('check'); setTimeout(() => { made.innerHTML = icon('copy'); }, COPIED_MS); });
    return made;
  };
  // A long text is cut, but never before the words that were searched for.
  function marked(text, wanted) {
    const hit = wanted ? text.toLowerCase().indexOf(wanted) : -1, from = hit + wanted.length > MAX_VALUE ? Math.max(0, hit - BEFORE) : 0;
    const shown = `${from ? '…' : ''}${text.slice(from, from + MAX_VALUE)}${text.length > from + MAX_VALUE ? '…' : ''}`, at = wanted ? shown.toLowerCase().indexOf(wanted) : -1, bold = el('b');
    if (at < 0) bold.textContent = shown;
    else bold.append(shown.slice(0, at), el('mark', '', shown.slice(at, at + wanted.length)), shown.slice(at + wanted.length));
    return bold;
  }

  // A search box. changed(): the user typed in it or cleared it. reset() empties it without that call.
  function seek(label, changed) {
    const box = el('div', 'seek'), input = Object.assign(el('input', 'tfield'), { type: 'search', placeholder: 'Search', spellcheck: false });
    const reset = () => { input.value = ''; clearer.hidden = true; }, clear = () => { reset(); changed(); };
    const clearer = button('clear', 'close', 'Clear the search', () => { clear(); input.focus(); });
    box.innerHTML = icon('search');
    input.setAttribute('aria-label', label);
    input.oninput = () => { clearer.hidden = !input.value; changed(); };
    input.onkeydown = (e) => { if (e.key === 'Escape' && input.value) { e.stopPropagation(); clear(); } };
    box.append(input, clearer);
    clearer.hidden = true;
    return { box, reset, wanted: () => input.value.trim().toLowerCase() };
  }

  // The text in the file, in `host`. paint(tab) draws it again only when it is another tab's or has just been read.
  function createStrings(host) {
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

  // findings, details, strings: the elements it fills. turn(name): bring that one of them on show.
  function create({ findings, details, strings, turn }) {
    let tab = null, cards = new Map(), chosen = null, listed = null, drawn = '', aim = '';
    const wave = el('canvas'), words = el('div'), ribbon = el('div', 'ribbon'), stack = el('div'), quiet = el('div', 'quiet'), folds = el('div', 'folds');
    const search = seek('Search details', () => { aim = ''; paintDetails(); }), body = el('div', 'scrolly'), texts = createStrings(strings);
    const hist = el('canvas', 'hist'), histogram = window.pomeloHistogram.create(hist), verdict = el('b');

    function paintRibbon() {
      const bars = tab?.layout?.bars, d = window.devicePixelRatio || 1, ctx = wave.getContext('2d'), css = getComputedStyle(document.documentElement);
      wave.width = RIBBON_W * d;
      wave.height = RIBBON_H * d;
      words.replaceChildren();
      ribbon.classList.toggle('waiting', !tab?.layout);
      if (!bars) return;
      const part = cards.get(chosen)?.finding.part, step = RIBBON_W / bars.length;
      ctx.scale(d, d);
      bars.forEach((bar, i) => {
        // Compressed data is close to 1 everywhere, so the differences are only seen when they are stretched.
        const h = Math.max(3, bar.height ** 3 * RIBBON_H);
        ctx.fillStyle = css.getPropertyValue(PARTS[bar.part]).trim();
        ctx.globalAlpha = part && part !== bar.part ? .3 : 1;
        ctx.beginPath();
        ctx.roundRect(i * step, (RIBBON_H - h) / 2, step - GAP, h, 1);
        ctx.fill();
      });
      const present = new Set(bars.map((bar) => bar.part)), after = tab.carried?.found?.find((one) => one.kind !== 'comment');
      if (present.has('details')) words.append(el('span', '', 'Details'));
      if (present.has('picture')) words.append(el('span', '', 'Picture'));
      if (present.has('extra')) words.append(el('span', 'hot', { data: 'Data', text: 'Text', video: 'Video', program: 'Program' }[after?.kind] ?? (after ? nameOf(after.kind) : 'More')));
    }

    function choose(id) {
      chosen = chosen === id ? null : id;
      for (const [key, { card }] of cards) {
        card.classList.toggle('open', key === chosen);
        card.firstChild.setAttribute('aria-expanded', String(key === chosen));
        card.lastChild.inert = key !== chosen;
      }
      paintRibbon();
    }

    function saver({ name, label }) {
      const { token } = tab, made = button('btn soft', '', label, async () => {
        if (!(await api.save(token, name))) return;
        made.textContent = 'Saved';
        setTimeout(() => { made.textContent = label; }, COPIED_MS);
      });
      return made;
    }
    function cardOf(finding) {
      const card = el('article', `finding ${finding.level}`), mark = el('i'), text = el('span'), more = el('div', 'more'), inner = el('div');
      const head = button('', '', '', () => choose(finding.id));
      mark.innerHTML = icon(finding.icon);
      text.append(el('div', 'lv', LEVELS[finding.level]), el('div', 'tt', finding.title));
      if (finding.text) text.append(el('div', 'ds', finding.text));
      head.append(mark, text);
      head.setAttribute('aria-expanded', 'false');
      if (finding.more) inner.append(el('p', '', finding.more));
      const acts = el('nav');
      acts.append(...(finding.saves ?? []).map(saver));
      if (finding.find) acts.append(button('btn soft', '', 'Show in Details', () => look(finding.find)));
      if (acts.firstChild) inner.append(acts);
      more.inert = true;
      more.append(inner);
      card.append(head, more);
      return card;
    }

    // Cards that are there already stay as they are, so one that is open or being read does not move under the pointer.
    function paintCards() {
      const now = list(tab);
      for (const id of cards.keys()) if (!now.some((one) => one.id === id)) cards.delete(id);
      for (const finding of now) if (!cards.has(finding.id)) cards.set(finding.id, { finding, card: cardOf(finding) });
      const wanted = now.map(({ id }) => cards.get(id).card);
      if (wanted.length !== stack.children.length || wanted.some((card, i) => card !== stack.children[i])) stack.replaceChildren(...wanted);
      quiet.hidden = !tab.done || now.length > 0;
    }

    function paintChecks() {
      const lines = checks(tab), bad = lines.filter((line) => line.state === 'bad').length, was = folds.querySelector('.sec.open') !== null;
      const { el: section, toggle, inner } = window.pomeloSection.create('Checks', { open: bad > 0 || (was && listed === tab) });
      toggle.append(el('span', bad ? 'n bad' : 'n', bad ? `${bad} not finished` : String(lines.filter((line) => line.state === 'ok').length)));
      inner.append(...lines.map(({ name, state, result }) => {
        const row = el('div', `line done ${state}`);
        row.innerHTML = icon(STATES[state]);
        row.append(el('b', '', name), el('span', '', result));
        return row;
      }));
      verdict.textContent = bad ? 'Not everything was checked' : 'Nothing found';
      folds.replaceChildren(section);
      folds.hidden = !tab.done;
      listed = tab;
    }

    function line([name, value, cls = ''], wanted) {
      const row = el('div', `line ${cls}`);
      row.classList.toggle('aimed', !!aim && `${name} ${value}`.toLowerCase().includes(aim));
      row.append(el('span', '', name), marked(value, wanted), copier(value));
      return row;
    }
    function section(title, rows, open = true) {
      const made = window.pomeloSection.create(title, { open });
      made.inner.append(...rows);
      return made.el;
    }

    function fileRows() {
      const { file, size, details: found, picture } = tab, stored = (name) => found?.rows?.find((row) => row.name === name)?.value;
      const width = picture?.width ?? stored('Image Width'), height = picture?.height ?? stored('Image Height');
      return [
        ['Kind', found?.kind && `${nameOf(found.kind)} image`], ['Size', fileSize(size)], ['Dimensions', width && height && `${Number(width).toLocaleString('en')} × ${Number(height).toLocaleString('en')}`],
        ...(file?.hashes ? [['MD5', file.hashes.md5, 'mono'], ['SHA-1', file.hashes.sha1, 'mono'], ['SHA-256', file.hashes.sha256, 'mono']] : []),
      ];
    }
    function photoRows() {
      const { fields, rows = [] } = tab.details ?? {};
      if (!fields) return [];
      const { camera, when } = fields, software = rows.find((row) => row.name === 'Software' || row.name === 'Creator Tool')?.value;
      return [
        ['Camera', camera?.name], ['Lens', camera?.lens], ['Settings', camera?.settings], ['Taken', when && `${spoken(when)}, ${when.slice(11, 16)}`], ['Software', software],
        ['Title', fields.title], ['Description', fields.description], ['Author', fields.author], ['Copyright', fields.copyright], ['Keywords', fields.keywords],
      ];
    }
    function placeRows() {
      const place = tab.details?.fields?.place;
      return place ? [['Place', place.name], ['Position', place.lat !== null && degrees(place)]] : [];
    }

    function tables() {
      const { tables: all } = tab.layout, stored = (name) => tab.details?.rows?.find((row) => row.name === name)?.value;
      const grid = el('div', 'grid8'), pick = el('div', 'seg3'), top = Math.log(1 + Math.max(...all.flatMap((one) => one.values)));
      const cells = Array.from({ length: 64 }, () => el('i')), digest = stored('JPEG Digest');
      grid.append(...cells);
      pick.setAttribute('role', 'radiogroup');
      pick.setAttribute('aria-label', 'Table');
      function show(at) {
        [...pick.children].forEach((one, i) => one.setAttribute('aria-checked', String(i === at)));
        all[at].values.forEach((value, i) => { cells[i].textContent = value; cells[i].style.setProperty('--v', ((Math.log(1 + value) / top) ** 2).toFixed(2)); });
      }
      if (all.length > 1) pick.append(...all.map(({ name }, i) => { const one = button('', '', name, () => show(i)); one.setAttribute('role', 'radio'); return one; }));
      show(0);
      // Tables that ExifTool knows from no program come back as a bare digest.
      const known = digest && !/^[0-9a-f]{32}/i.test(digest) ? digest.replace(/, Quality .*$/, '') : digest && 'No known program';
      const facts = [['Quality', stored('JPEG Quality Estimate')], ['Matches', known]].filter(([, value]) => value);
      const made = section('Quantization tables', [...facts.map((fact) => line(fact, '')), ...(all.length > 1 ? [pick] : []), grid]);
      made.classList.add('tables');
      return made;
    }

    function paintDetails() {
      const wanted = search.wanted(), out = [], fits = ([name, value]) => value && (!wanted || `${name} ${value}`.toLowerCase().includes(wanted));
      const add = (title, rows) => { const some = rows.filter(fits); if (some.length) out.push(section(title, some.map((row) => line(row, wanted)))); };
      if (!wanted && tab.picture?.sample) out.push(hist);
      add('File', fileRows());
      add('Photo', photoRows());
      add('Place', placeRows());
      if (!wanted && tab.layout?.tables?.length) out.push(tables());
      const groups = new Map();
      for (const { group, name, value } of tab.details?.rows ?? []) {
        const title = detailGroup(group);
        if (!fits([`${title} ${name}`, value])) continue;
        if (!groups.has(title)) groups.set(title, []);
        groups.get(title).push(line([name, value], wanted));
      }
      if (groups.size) out.push(section('All details', [...groups].flatMap(([title, rows]) => [el('div', 'group', title), ...rows]), !!(wanted || aim)));
      body.replaceChildren(...(out.length ? out : [el('p', 'nope', 'No match')]));
    }
    // Marks the lines about `text` and brings the first into view. The others stay, so nothing has to be cleared to see them again.
    function look(text) {
      search.reset();
      aim = text.toLowerCase();
      paintDetails();
      turn('details');
      const line = body.querySelector('.aimed');
      body.scrollTop = line ? body.scrollTop + line.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2 : 0;
    }

    // to: the tab to show, whose checks are filled in as they finish.
    function paint(to) {
      if (to !== tab) { tab = to; cards = new Map(); chosen = null; aim = ''; search.reset(); stack.replaceChildren(); findings.scrollTop = 0; body.scrollTop = 0; }
      if (!tab) return;
      texts.paint(tab);
      const known = [tab.token, tab.file, tab.details, tab.carried, tab.layout, tab.picture, tab.done].map((one) => (typeof one === 'string' ? one : !!one)).join();
      // Drawing the same again would fold and scroll back what the user opened.
      if (known === drawn) return;
      drawn = known;
      histogram.show(tab.picture?.sample ?? null);
      paintCards();
      paintRibbon();
      paintChecks();
      paintDetails();
    }

    const mark = el('span');
    mark.innerHTML = icon('fingerprint');
    quiet.append(mark, verdict);
    hist.setAttribute('role', 'img');
    hist.setAttribute('aria-label', 'Histogram');
    ribbon.title = 'The file, from its first byte to its last';
    ribbon.append(wave, words);
    findings.append(ribbon, stack, quiet, folds);
    details.append(search.box, body);
    dark.addEventListener('change', paintRibbon);

    return { paint };
  }

  window.forensicsPanel = { create };
})();
