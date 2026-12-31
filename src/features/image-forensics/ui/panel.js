// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel beside the picture: the ribbon with a card for each finding and the list of checks, and the details with their search. The text in
// the file is in string-list.js. Everything that comes from a file goes in as text. A classic script that adds window.forensicsPanel.
(() => {
  const { el, icon, fileSize, degrees, detailGroup } = window.pomeloUi;
  const { list, checks, nameOf, spoken, seconds, spanOf } = window.forensicsFindings;
  const { button, copier, marked, seek } = window.forensicsLines;
  const STATES = { ok: 'check', off: 'minus', bad: 'close', later: 'ring' }, WAITING = { state: 'wait', result: '' };
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // findings, details, strings: the elements it fills. turn(name): bring that one of them on show. reveal(): resolves when the picture is shown
  // with what its file leaves out, or as it was again, by turns. goTo(frame): bring that frame on show. lookAt(view, frame): show that frame that way.
  // save(what): resolves whether something that was found is saved. extraction, deep, explorer: what extraction.js, deep.js and explorer.js make. working(): called when work on the picture starts or ends.
  function create({ findings, details, strings, turn, reveal, goTo, lookAt, save, extraction, deep, explorer, working }) {
    let tab = null, cards = new Map(), chosen = null, drawn = '', aim = '', sample;
    const ribbon = window.forensicsRibbon.create(), stack = el('div'), quiet = el('div', 'quiet'), folds = el('div', 'folds');
    const search = seek('Search details', () => { aim = ''; paintDetails(); }), body = el('div', 'scrolly'), texts = window.forensicsStringList.create(strings);
    const hist = el('canvas', 'hist'), histogram = window.pomeloHistogram.create(hist), verdict = el('b');

    const changed = (t) => { if (t === tab) { working(); paint(t); } }, hiding = window.forensicsHiddenContent.create({ extraction, changed }), deeper = window.forensicsDeepAnalysis.create({ deep, changed }), beyond = el('div', 'group', 'Deep analysis');
    const checked = window.pomeloSection.create('Checks', { open: true }), sum = el('span', 'n'), rows = new Map();
    let later = 0;

    const paintRibbon = () => ribbon.paint(tab, cards.get(chosen)?.finding.part);

    function choose(id) {
      chosen = chosen === id ? null : id;
      for (const [key, { card }] of cards) {
        card.classList.toggle('open', key === chosen);
        card.firstChild.setAttribute('aria-expanded', String(key === chosen));
        card.lastChild.inert = key !== chosen;
      }
      paintRibbon();
    }
    function present(id) {
      if (chosen !== id) choose(id);
      findings.scrollTop = 0;
      if (!document.activeElement.value) cards.get(id).card.firstChild.focus();
    }

    // Opens what a finding holds in the explorer. pressed: the button on its card, which a card that is made anew has again.
    async function explore({ file, ...zip }, pressed) {
      const t = tab, id = chosen, from = () => (pressed.isConnected ? pressed : cards.get(id)?.card.querySelector('.btn.primary'));
      if (file) explorer.openFile(t, file, from); else await explorer.openZip(t, zip, () => t === tab, from);
    }

    const wordsOf = ({ text, method, says = [], opens = [] }) => [text, method, ...says, ...opens.map(({ label }) => label)].join();

    // Cards that are there already stay as they are, so one that is open or being read does not move under the pointer.
    function paintCards() {
      const now = list(tab);
      for (const id of cards.keys()) if (!now.some((one) => one.id === id)) cards.delete(id);
      for (const finding of now) {
        const { id } = finding, before = cards.get(id);
        if (before && wordsOf(before.finding) === wordsOf(finding)) continue;
        const made = window.forensicsCard.create(finding, { choose, reveal, goTo, lookAt, look, save, explore });
        if (before) {
          before.card.replaceChildren(...made.card.childNodes);
          made.card = before.card;
        }
        cards.set(id, made);
        if (id === chosen) { chosen = null; choose(id); }
      }
      const wanted = now.map(({ id }) => cards.get(id).card);
      if (wanted.length !== stack.children.length || wanted.some((card, i) => card !== stack.children[i])) stack.replaceChildren(...wanted);
      quiet.hidden = !window.forensicsRibbon.isOver(tab) || now.length > 0;
    }

    function paintChecks() {
      // Most checks end at once, so their answers come one after the other for as long as the ribbon moves at least.
      const all = checks(tab), pace = window.forensicsRibbon.LEAST_MS / (all.length + 1), since = performance.now() - tab.since, open = still.matches || tab.played ? all.length : Math.floor(since / pace);
      const quick = all.map((line, i) => (i < open ? line : { ...line, ...WAITING })), further = deep.rows(tab), lines = [...quick, ...further], bad = lines.filter((line) => line.state === 'bad').length;
      clearTimeout(later);
      if (open < all.length) later = setTimeout(paintChecks, (open + 1) * pace - since);
      sum.className = bad ? 'n bad' : 'n';
      const ran = lines.filter((line) => line.state === 'ok').length, left = lines.filter((line) => ['wait', 'later'].includes(line.state)).length;
      sum.textContent = bad ? `${bad} not finished` : left ? `${ran} of ${ran + left}` : String(ran);
      const rowOf = ({ name, state, result }) => {
        const row = rows.get(name) ?? el('div'), cls = `line done ${state}`;
        rows.set(name, row);
        if (row.className === cls && row.lastChild.textContent === result) return row;
        row.className = cls;
        row.innerHTML = state === 'wait' ? '<i class="spin"></i>' : icon(STATES[state]);
        row.append(el('b', '', name), el('span', '', result));
        return row;
      };
      const wanted = [...quick.map(rowOf), ...(further.length ? [beyond] : []), ...further.map(rowOf)];
      if (wanted.length !== checked.inner.children.length || wanted.some((row, i) => row !== checked.inner.children[i])) checked.inner.replaceChildren(...wanted);
      verdict.textContent = bad ? 'Not everything was checked' : 'Nothing found by the first checks';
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
        ['Frames', moving && times.length.toLocaleString('en')], ['Shown for', moving && (least === most ? seconds(least) : `${seconds(middle)}, ${parseFloat(seconds(least))} to ${seconds(most)}`)], ['Pages', !moving && picture?.pages > 1 && picture.pages.toLocaleString('en')],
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
        if (!checked.isOpen()) checked.toggle.click();
        clearTimeout(later); rows.clear(); checked.inner.replaceChildren();
        tab = to; cards = new Map(); chosen = null; aim = ''; drawn = ''; search.reset(); stack.replaceChildren(); findings.scrollTop = 0; body.scrollTop = 0;
      }
      hiding.paint(tab);
      deeper.paint(tab);
      if (!tab) { ribbon.paint(null); return; }
      texts.paint(tab);
      for (const { revealer } of cards.values()) if (revealer) revealer.textContent = tab.whole ? 'Hide' : 'Show';
      if (sample !== tab.picture?.sample) {
        sample = tab.picture?.sample;
        histogram.show(sample?.data ?? null);
      }
      const known = [tab.token, `${tab.picture?.width} ${tab.picture?.height}`, tab.file, tab.details, tab.carried, tab.layout, tab.rows, tab.inside, tab.unseen, tab.picture, tab.files, tab.bits, tab.done, tab.complete, tab.played, String(tab.taken?.length), JSON.stringify([tab.zips, tab.ran, tab.deep, tab.job?.id])].map((one) => (typeof one === 'string' ? one : !!one)).join();
      // Drawing the same again would fold and scroll back what the user opened.
      if (known === drawn) { presentNew(); return; }
      drawn = known;
      paintCards();
      paintRibbon();
      paintChecks();
      paintDetails();
      presentNew();
    }
    function presentNew() {
      const { shows } = tab;
      tab.shows = null;
      if (!shows) return;
      present(shows);
      const { card, finding } = cards.get(shows);
      if (finding.method) card.querySelector('.btn.primary').click();
    }

    const mark = el('span');
    mark.innerHTML = icon('fingerprint');
    quiet.append(mark, verdict);
    hist.setAttribute('role', 'img');
    hist.setAttribute('aria-label', 'Histogram');
    checked.toggle.append(sum);
    folds.append(hiding.el, deeper.el, checked.el);
    findings.append(ribbon.el, stack, quiet, folds);
    details.append(search.box, body);

    return { paint };
  }

  window.forensicsPanel = { create };
})();
