// SPDX-License-Identifier: AGPL-3.0-or-later
// The Info panel: what the picture's file says about it (when, where, camera, title and so on) and what is hidden in it, to change or to take
// away. What the file says is read when the panel opens and stays with the tab; the edit holds only what differs from it, and Save writes
// that. Everything that comes from a file goes in as text. A classic script that adds window.editorDetails.
(() => {
  const { el, icon } = window.pomeloUi;
  const { infoOpen } = window.editorPanel;
  const api = window.editorApi;
  const view = document.getElementById('infoview');

  const TEXTS = [['title', 'Title'], ['description', 'Description'], ['author', 'Author'], ['copyright', 'Copyright'], ['keywords', 'Keywords']];
  const NAMES = { when: 'Taken', rating: 'Rating', ...Object.fromEntries(TEXTS) };
  const EMPTY = { when: '', place: null, camera: null, rating: 0, ...Object.fromEntries(TEXTS.map(([key]) => [key, ''])) };
  const ORDER = ['all', 'hidden', ...Object.keys(EMPTY)];
  const KINDS = {
    zip: 'ZIP archive', rar: 'RAR archive', '7z': '7z archive', gzip: 'GZIP archive', pdf: 'PDF', jpg: 'Another picture (JPG)', png: 'Another picture (PNG)',
    gif: 'Another picture (GIF)', program: 'Program', video: 'Video', text: 'Text', comment: 'Comment', data: 'Unknown data',
  };
  const GROUPS = [[/^(IFD|ExifIFD|SubIFD|InteropIFD)/, 'EXIF'], [/^XMP/, 'XMP'], [/^ICC/, 'Colour profile'], [/^IPTC/, 'IPTC']];
  const MAX_TEXT = 2000, STARS = 5, COPIED_MS = 1400, TYPING_MS = 120;

  const bytes = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
  const degrees = ({ lat, lon }) => `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const groupName = (group) => GROUPS.find(([is]) => is.test(group))?.[1] ?? group;

  function button(cls, glyph, text, run) {
    const made = el('button', cls);
    made.type = 'button';
    if (glyph) made.innerHTML = icon(glyph);
    if (cls === 'sm') { made.title = text; made.setAttribute('aria-label', text); } else made.append(el('span', '', text));
    made.onclick = run;
    return made;
  }
  function row(label, node) {
    const line = el('label', 'fact');
    line.append(el('span', '', label), node);
    return line;
  }

  // tab(): the tab on show, whose `info` holds what was read. commit(details, key): make this the edit's details; changes with one key in a
  // row are one step to undo.
  function create({ tab, commit }) {
    let built = null, sync = [], timer = 0;

    const pending = () => tab().edit.details;
    const base = (key) => (pending().all ? EMPTY : tab().info.fields)[key];
    const now = (key) => (Object.hasOwn(pending(), key) ? pending()[key] : base(key));
    const hidden = () => (pending().all || pending().hidden ? [] : tab().info.hidden);
    const rows = () => tab().info.rows.filter(({ own, field, part }) => !(pending().all && own) && !(field in pending()) && !(part in pending()));

    // Keeps only what differs from the file, always in the same order, so that going back to what the file says is no change.
    function change(patch, key = null) {
      const all = { ...pending(), ...patch }, from = all.all ? EMPTY : tab().info.fields;
      commit(Object.fromEntries(ORDER.filter((name) => Object.hasOwn(all, name) && !(name in from && same(all[name], from[name]))).map((name) => [name, all[name]])), key);
    }

    async function read(t) {
      t.reading = true;
      t.info = await api.details(t.token).catch(() => ({ failed: true }));
      t.reading = false;
      if (t === tab()) { built = null; paint(); }
    }

    // A card with its name, and a button that empties it. fill(body) draws it once; has(): whether there is anything to take away.
    function card(title, what, has, clear) {
      const section = el('section'), head = el('h4', '', title), body = el('div');
      const remove = button('sm', 'trash', `Remove ${what}`, clear);
      head.append(remove);
      section.append(head, body);
      sync.push(() => { remove.hidden = !tab().holdsDetails || !has(); });
      return { section, body };
    }

    // What is typed is the edit at once, as one step to undo; Esc goes back to what was there before.
    function field(key, input) {
      let before = '';
      input.disabled = !tab().holdsDetails;
      input.onfocus = () => { before = now(key); };
      input.oninput = () => { if (input.validity.valid) change({ [key]: input.value }, `details-${key}`); };
      input.onblur = () => { if (input.value !== input.value.trim()) change({ [key]: input.value.trim() }, `details-${key}`); };
      input.onkeydown = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); change({ [key]: before }, `details-${key}`); input.blur(); }
        else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); input.blur(); }
      };
      sync.push(() => { if (input.value !== now(key)) input.value = now(key); });
      return input;
    }

    function whenCard() {
      const { section, body } = card('When', 'the date', () => now('when'), () => change({ when: '' }));
      const input = field('when', Object.assign(el('input', 'value'), { type: 'datetime-local', step: '1', min: '1000-01-01T00:00', max: '9999-12-31T23:59' }));
      const line = row('Taken', input), add = button('btn soft', 'plus', 'Add a date', () => { line.hidden = false; add.hidden = true; input.focus(); });
      add.disabled = input.disabled;
      sync.push(() => { const show = !!now('when') || document.activeElement === input; line.hidden = !show; add.hidden = show; });
      input.addEventListener('blur', () => { if (!now('when')) { input.value = ''; line.hidden = true; add.hidden = false; } });
      body.append(line, add);
      return section;
    }

    function whereCard() {
      const { section, body } = card('Where', 'the location', () => now('place'), () => change({ place: null }));
      let drawn;
      const draw = () => {
        const place = now('place');
        drawn = JSON.stringify(place);
        if (!place) { const add = button('btn soft', 'pin', 'Add a location', ask); add.disabled = !tab().holdsDetails; body.replaceChildren(add); return; }
        const box = el('div', 'place'), words = el('div'), badge = el('span', 'badge'), acts = el('div', 'softs');
        badge.innerHTML = icon('pin');
        words.append(el('b', '', place.name || 'A place far from any town'));
        if (place.lat !== null) words.append(el('small', '', degrees(place)));
        box.append(badge, words);
        if (tab().holdsDetails) acts.append(button('btn soft', '', 'Change', ask));
        if (place.lat !== null) {
          const copy = button('btn soft', '', 'Copy coordinates', async () => {
            await api.copyText(`${place.lat}, ${place.lon}`);
            copy.lastChild.textContent = 'Copied';
            setTimeout(() => { copy.lastChild.textContent = 'Copy coordinates'; }, COPIED_MS);
          });
          acts.append(copy);
        }
        body.replaceChildren(box, acts);
      };
      function ask() {
        const input = Object.assign(el('input', 'tfield'), { placeholder: 'City, or 3.139, 101.687', maxLength: 200 }), list = el('div', 'places');
        input.setAttribute('aria-label', 'City or coordinates');
        list.hidden = true;
        const leave = () => { draw(); body.querySelector('.btn')?.focus({ preventScroll: true }); };
        const look = async () => {
          const text = input.value, found = await api.places(text);
          if (input.value !== text || !input.isConnected) return;
          list.replaceChildren(...found.map(({ lat, lon, name, town, area }) => {
            const pick = el('button');
            pick.type = 'button';
            pick.append(el('span', '', town), el('small', '', area || degrees({ lat, lon })));
            pick.onclick = () => { drawn = null; change({ place: { lat, lon, name } }); leave(); };
            return pick;
          }));
          if (!found.length && text.trim().length > 1) list.append(el('p', '', 'No such place'));
          list.hidden = !list.children.length;
          input.scrollIntoView({ block: 'nearest' });
        };
        input.oninput = () => { clearTimeout(timer); timer = setTimeout(look, TYPING_MS); };
        const walk = (e) => {
          const stops = [input, ...list.querySelectorAll('button')], at = stops.indexOf(document.activeElement), by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (e.key === 'Escape') { e.stopPropagation(); leave(); }
          else if (by) { e.preventDefault(); stops[Math.min(Math.max(at + by, 0), stops.length - 1)].focus(); }
          else if (e.key === 'Enter' && at === 0) { e.preventDefault(); clearTimeout(timer); look().then(() => list.querySelector('button')?.click()); }
        };
        input.onkeydown = walk;
        list.onkeydown = walk;
        body.replaceChildren(input, list);
        input.focus();
      }
      sync.push(() => { if (JSON.stringify(now('place')) !== drawn) draw(); });
      return section;
    }

    function cameraCard() {
      const { section, body } = card('Camera', 'the camera', () => now('camera'), () => change({ camera: null }));
      const { camera } = tab().info.fields;
      for (const [label, value] of [['Camera', camera?.name], ['Lens', camera?.lens], ['Settings', camera?.settings]]) if (value) body.append(row(label, el('span', 'told', value)));
      sync.push(() => { section.hidden = !now('camera'); });
      return section;
    }

    function aboutCard() {
      const parts = [...TEXTS.map(([key]) => key), 'rating'];
      const { section, body } = card('About', 'all of this', () => parts.some(now), () => change(Object.fromEntries(parts.map((key) => [key, EMPTY[key]]))));
      for (const [key, label] of TEXTS) {
        const input = field(key, Object.assign(el(key === 'description' ? 'textarea' : 'input', 'value'), { maxLength: MAX_TEXT, placeholder: 'Add' }));
        if (key === 'description') input.rows = 1;
        body.append(row(label, input));
      }
      const stars = el('div', 'stars');
      stars.setAttribute('role', 'group');
      stars.setAttribute('aria-label', 'Rating');
      for (let i = 1; i <= STARS; i++) {
        const star = button('sm', 'star', `${i} of ${STARS}`, () => change({ rating: now('rating') === i ? 0 : i }, 'details-rating'));
        star.disabled = !tab().holdsDetails;
        stars.append(star);
      }
      sync.push(() => [...stars.children].forEach((star, i) => { star.classList.toggle('on', i < now('rating')); star.setAttribute('aria-pressed', String(i + 1 === now('rating'))); }));
      const line = el('div', 'fact');
      line.append(el('span', '', 'Rating'), stars);
      body.append(line);
      return section;
    }

    function hiddenCard() {
      const { section, body } = card('Hidden', 'what is hidden', () => hidden().length, () => change({ hidden: true }));
      const found = tab().info.hidden.map(({ kind, size, names, more, locked, text }) => {
        const line = el('div', 'find'), words = el('div'), mark = el('i');
        mark.innerHTML = icon(locked ? 'lock' : kind === 'comment' || kind === 'text' ? 'comment' : 'layers');
        const files = names?.length ? `${names.join(', ')}${more ? ` and ${more} more` : ''}` : '';
        words.append(el('b', '', locked ? `${KINDS[kind]} with a password` : KINDS[kind]));
        for (const told of [files || text, size && `${bytes(size)} after the picture`]) if (told) words.append(el('small', '', told));
        line.append(mark, words);
        return line;
      });
      const none = el('p', 'none', 'Nothing found beside the picture');
      none.title = "A message mixed into the pixels themselves can't be noticed.";
      body.append(...found, none);
      sync.push(() => { const some = hidden().length > 0; section.classList.toggle('some', some); none.hidden = some; for (const line of found) line.hidden = !some; });
      return section;
    }

    function allDetails() {
      const section = el('div', 'sec'), head = el('div', 'sechead'), body = el('div', 'secbody'), clip = el('div'), inner = el('div', 'secin');
      const count = el('small'), search = Object.assign(el('input', 'tfield'), { placeholder: 'Search' }), list = el('div', 'raw');
      const isOpen = () => section.classList.contains('open');
      const toggle = button('tog', 'right', 'All details', () => { section.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(isOpen())); clip.inert = !isOpen(); fill(); });
      toggle.firstChild.classList.add('chev');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.append(count);
      search.setAttribute('aria-label', 'Search details');
      const changed = () => Object.entries(NAMES).filter(([key]) => pending()[key]).map(([key, name]) => ({ group: 'Changed', name, value: key === 'when' ? pending().when.replace('T', ' ') : String(pending()[key]) }));
      function fill() {
        const every = [...changed(), ...rows()];
        count.textContent = every.length;
        if (!isOpen()) return;
        const wanted = search.value.trim().toLowerCase(), groups = new Map();
        for (const { group, name, value } of every) {
          const title = groupName(group);
          if (wanted && !`${title} ${name} ${value}`.toLowerCase().includes(wanted)) continue;
          if (!groups.has(title)) groups.set(title, []);
          const line = el('div');
          line.append(el('span', '', name), el('b', '', value));
          groups.get(title).push(line);
        }
        list.replaceChildren(...[...groups].flatMap(([title, lines]) => [el('h5', '', title), ...lines]));
        if (!groups.size) list.append(el('p', 'none', 'Nothing found'));
      }
      search.oninput = fill;
      search.onkeydown = (e) => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; fill(); } };
      clip.inert = true;
      head.append(toggle);
      inner.append(search, list);
      clip.append(inner);
      body.append(clip);
      section.append(head, body);
      sync.push(fill);
      return section;
    }

    function about() {
      const { name, width, height, ext, info } = tab(), top = el('div', 'whatis');
      const facts = [`${width} × ${height}`, `${(width * height / 1e6).toFixed(1)} MP`, info.size !== null && bytes(info.size), window.editorDialogs.formatName(ext)];
      top.append(el('b', '', name), el('span', '', facts.filter(Boolean).join(' · ')));
      if (info.profile) top.append(el('span', '', info.profile));
      top.firstChild.title = name;
      const note = el('p', 'locked');
      note.innerHTML = icon('lock');
      const words = el('span');
      note.append(words);
      top.append(note);
      sync.push(() => {
        words.textContent = !tab().holdsDetails ? `A ${window.editorDialogs.formatName(ext)} holds no details` : 'A redacted picture is saved without details';
        note.hidden = tab().holdsDetails && !tab().edit.redact.length;
      });
      return top;
    }

    function build() {
      sync = [];
      const { info, holdsDetails } = tab(), concealed = hiddenCard();
      const removeAll = button('btn soft wide', 'shield', 'Remove all details', () => change({ all: true, ...Object.fromEntries(ORDER.slice(1).map((key) => [key, undefined])) }));
      sync.push(() => { removeAll.disabled = !hidden().length && !rows().some(({ own }) => own) && !Object.keys(EMPTY).some(now); });
      const cards = holdsDetails ? [whenCard(), whereCard(), cameraCard(), aboutCard()] : [];
      const before = info.hidden.length ? [concealed] : [], after = info.hidden.length ? [] : [concealed];
      view.replaceChildren(about(), ...before, ...cards, ...after, allDetails(), ...(holdsDetails ? [removeAll] : []));
    }

    function message(text, ...more) {
      const line = el('div', 'waiting');
      line.setAttribute('role', 'status');
      line.append(text, ...more);
      view.replaceChildren(line);
    }

    function paint() {
      const t = infoOpen() ? tab() : null;
      if (!t) return;
      if (!t.info) {
        if (built !== t) { built = t; message('Reading…'); }
        if (!t.reading) read(t);
        return;
      }
      if (t.info.failed) { message("This picture's details couldn't be read", button('btn', 'refresh', 'Try again', () => { t.info = null; paint(); })); return; }
      if (built !== t.info) { built = t.info; build(); view.scrollTop = 0; }
      for (const update of sync) update();
    }

    // The file was written: what it says is read again, with the panel as it is until then.
    function saved(t) {
      t.info = null;
      if (t === tab() && infoOpen()) { built = t; read(t); }
    }

    return { paint, saved };
  }

  window.editorDetails = { create };
})();
