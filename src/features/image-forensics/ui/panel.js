// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel beside the picture: the ribbon with a card for each finding and the list of checks, and the details with their search. The text in
// the file is in string-list.js. Everything that comes from a file goes in as text. A classic script that adds window.forensicsPanel.
(() => {
  const { el, icon, fileSize, degrees, detailGroup } = window.pomeloUi;
  const { list, checks, nameOf, spoken, seconds, spanOf } = window.forensicsFindings;
  const { button, copier, marked, seek } = window.forensicsLines;
  const LEVELS = { found: 'Found', worth: 'Worth a look', note: 'Note' };
  const STATES = { ok: 'check', off: 'minus', bad: 'ban', wait: 'more' };
  const PARTS = { details: '--wave-text', picture: '--wave', extra: '--accent' };
  const RIBBON_W = 304, RIBBON_H = 40, GAP = 1.2;
  const SAVED_MS = 1200;
  const dark = matchMedia('(prefers-color-scheme: dark)');

  // findings, details, strings: the elements it fills. turn(name): bring that one of them on show. reveal(): resolves when the picture is shown
  // with what its file leaves out, or as it was again, by turns. goTo(frame): bring that frame on show. lookAt(view, frame): show that frame that way.
  // save(what): resolves whether something that was found is saved.
  function create({ findings, details, strings, turn, reveal, goTo, lookAt, save, extract }) {
    let tab = null, cards = new Map(), chosen = null, drawn = '', aim = '', revealer = null, sample;
    const wave = el('canvas'), words = el('div'), ribbon = el('div', 'ribbon'), stack = el('div'), quiet = el('div', 'quiet'), folds = el('div', 'folds');
    const search = seek('Search details', () => { aim = ''; paintDetails(); }), body = el('div', 'scrolly'), texts = window.forensicsStringList.create(strings);
    const hist = el('canvas', 'hist'), histogram = window.pomeloHistogram.create(hist), verdict = el('b');

    const pass = window.forensicsPassphrase.create((input, signal) => extract(tab, input, signal), (output) => {
      tab.extracted = output;
      paint(tab);
      choose('extracted');
      findings.scrollTop = 0;
      cards.get('extracted').card.firstChild.focus();
    });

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

    function saver({ id, label, what = id }) {
      const made = button('btn soft', '', label, async () => {
        made.disabled = true;
        const saved = await save(what);
        made.disabled = false;
        if (!saved) return;
        made.textContent = 'Saved';
        setTimeout(() => { made.textContent = label; }, SAVED_MS);
      });
      return made;
    }
    function showing() {
      revealer = button('btn soft', '', 'Show', async (e) => {
        const { currentTarget: made } = e;
        made.disabled = true;
        await reveal();
        made.disabled = false;
      });
      return revealer;
    }
    function pairOf([shown, inside]) {
      const pair = el('div', 'pair');
      for (const [canvas, words] of [[shown, 'On show'], [inside, 'Inside']]) {
        const one = el('figure');
        one.append(canvas, el('figcaption', '', words));
        pair.append(one);
      }
      return pair;
    }
    function cardOf(finding) {
      const card = el('article', `finding ${finding.level}`), mark = el('i'), text = el('span'), more = el('div', 'more'), inner = el('div');
      const head = button('', '', '', () => choose(finding.id));
      mark.innerHTML = icon(finding.icon);
      text.append(el('div', 'lv', LEVELS[finding.level]), el('div', 'tt', finding.title));
      if (finding.text) text.append(el('div', 'ds', finding.text));
      head.append(mark, text);
      head.setAttribute('aria-expanded', 'false');
      if (finding.pair) inner.append(pairOf(finding.pair));
      if (finding.more) inner.append(el('p', '', finding.more));
      const acts = el('nav');
      if (finding.whole) acts.append(showing());
      if (finding.view) acts.append(button('btn soft', '', 'Show', () => lookAt(finding.view, finding.frame ?? 0)));
      else if (finding.frame !== undefined) acts.append(button('btn soft', '', 'Show', () => goTo(finding.frame)));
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
      quiet.hidden = !tab.complete || now.length > 0;
    }

    function paintChecks() {
      const lines = checks(tab), bad = lines.filter((line) => line.state === 'bad').length, was = folds.lastElementChild?.classList.contains('open');
      const { el: section, toggle, inner } = window.pomeloSection.create('Checks', { open: bad > 0 || was });
      toggle.append(el('span', bad ? 'n bad' : 'n', bad ? `${bad} not finished` : String(lines.filter((line) => line.state === 'ok').length)));
      inner.append(...lines.map(({ name, state, result }) => {
        const row = el('div', `line done ${state}`);
        row.innerHTML = icon(STATES[state]);
        row.append(el('b', '', name), el('span', '', result));
        return row;
      }));
      verdict.textContent = bad ? 'Not everything was checked' : 'Nothing found';
      const eligible = tab.complete && !tab.extracted && !tab.file?.failed && ['jpg', 'bmp'].includes(tab.details?.kind ?? tab.ext);
      folds.replaceChildren(...(eligible ? [pass.el, section] : [section]));
      folds.hidden = !tab.done;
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
      const times = tab.carried?.times ?? [], { least, middle, most } = spanOf(times), moving = times.length > 1;
      const width = picture?.width ?? stored('Image Width'), height = picture?.height ?? stored('Image Height');
      return [
        ['Kind', found?.kind && `${nameOf(found.kind)} image`], ['Size', fileSize(size)], ['Dimensions', width && height && `${Number(width).toLocaleString('en')} × ${Number(height).toLocaleString('en')}`],
        ['Frames', moving && times.length.toLocaleString('en')], ['Shown for', moving && (least === most ? seconds(least) : `${seconds(middle)}, ${least / 1000} to ${seconds(most)}`)], ['Pages', !moving && picture?.pages > 1 && picture.pages.toLocaleString('en')],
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
      if (to !== tab) {
        pass.reset();
        folds.replaceChildren();
        tab = to; cards = new Map(); chosen = null; aim = ''; drawn = ''; search.reset(); stack.replaceChildren(); findings.scrollTop = 0; body.scrollTop = 0;
      }
      if (!tab) return;
      texts.paint(tab);
      if (revealer) revealer.textContent = tab.whole ? 'Hide' : 'Show';
      if (sample !== tab.picture?.sample) {
        sample = tab.picture?.sample;
        histogram.show(sample?.data ?? null);
      }
      const known = [tab.token, `${tab.picture?.width} ${tab.picture?.height}`, tab.file, tab.details, tab.carried, tab.layout, tab.rows, tab.inside, tab.unseen, tab.picture, tab.files, tab.bits, tab.done, tab.complete, tab.extracted].map((one) => (typeof one === 'string' ? one : !!one)).join();
      // Drawing the same again would fold and scroll back what the user opened.
      if (known === drawn) return;
      drawn = known;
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
