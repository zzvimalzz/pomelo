// SPDX-License-Identifier: AGPL-3.0-or-later
// Turns what the checks brought back into words: the findings, and the list of checks with what each one said. It says what is in the file and
// never what that proves. A classic script that adds window.forensicsFindings.
(() => {
  const { fileSize, degrees } = window.pomeloUi;
  const NAMES = { jpg: 'JPG', tiff: 'TIFF', gzip: 'GZIP', '7z': '7Z' };
  const nameOf = (kind) => NAMES[kind] ?? kind.toUpperCase();
  const article = (word) => (/^[AEIO]/.test(word) ? 'an' : 'a');
  const FILES = { zip: 'ZIP file', rar: 'RAR file', '7z': '7Z file', gzip: 'GZIP file', pdf: 'PDF', program: 'Program', text: 'Text', data: 'Unknown data', video: 'Video', jpg: 'Another picture', png: 'Another picture', gif: 'Another picture' };
  const SHORT = { program: 'Program', text: 'Text', data: 'Data', video: 'Video' };
  const ORDER = ['found', 'worth', 'note'];
  // The formats whose parts can be followed from the first to the last, so that one that ends too early is noticed.
  const FOLLOWED = ['jpg', 'png', 'webp', 'heic', 'avif'];
  const EDITORS = /photoshop|lightroom|gimp|affinity|snapseed|pixelmator|paint\.net|picsart|facetune|canva|luminar|capture one|darktable|rawtherapee|krita|photoscape|pixlr|faceapp/i;
  // Where a long text is what the detail is for: a caption, what an image generator was asked, or an editor's own record.
  const WORDY = /description|caption|abstract|keyword|subject|history|ancestor|parameters|prompt|workflow|rights|terms|copyright|thumbnail|profile|instructions|manifest|xml|regions?|pantry|ingredients/i;
  const LONG = 1000, SHOWN = 60, MAX_DECODED = 1048576, LATER_MS = 60000;

  const cut = (text) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > SHOWN ? `${line.slice(0, SHOWN)}…` : line; };
  const quoted = (text) => `“${cut(text)}”`;

  // The words in a text that was written as base64 or as hexadecimal, or null when it holds none.
  function decoded(value) {
    const text = value.trim();
    if (text.length < 16 || text.length > MAX_DECODED) return null;
    try {
      let bytes;
      if (/^(?:[0-9a-f]{2}[\s:]?){8,}$/i.test(text)) bytes = Uint8Array.from(text.match(/[0-9a-f]{2}/gi), (pair) => parseInt(pair, 16));
      else if (/^[A-Za-z0-9+/]+={0,2}$/.test(text)) bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      else return null;
      const words = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return !/[^\P{Cc}\r\n\t]/u.test(words) && (words.match(/[\p{L}\p{N}\s]/gu) ?? []).length >= words.length * .7 ? words : null;
    } catch { return null; }
  }

  function fromFile({ ext, size, details, carried }) {
    const out = [], kind = details?.kind;
    if (size === 0) return [{ id: 'empty', level: 'worth', icon: 'file', title: 'The file is empty' }];
    if (details && !details.failed && kind !== ext) {
      if (kind) out.push({ id: 'kind', level: 'worth', icon: 'file', title: `Named ${nameOf(ext)}, but it is ${article(nameOf(kind))} ${nameOf(kind)}`, text: 'The name and the content differ', part: 'details' });
      else out.push({ id: 'kind', level: 'worth', icon: 'file', title: 'Not a known kind of picture', text: `The name says ${nameOf(ext)}`, part: 'details' });
    }
    if (!carried || carried.failed) return out;
    if (!carried.followed && FOLLOWED.includes(kind)) out.push({ id: 'short', level: 'worth', icon: 'ban', title: 'The picture is cut short or damaged', text: 'The file cannot be followed to its end', more: 'A broken download looks the same.', part: 'picture' });
    const after = carried.found.find((one) => one.kind !== 'comment');
    if (after) {
      const told = [after.text && quoted(after.text), after.names?.length && cut(after.names.join(', ')), fileSize(after.size), after.locked && 'needs a password'].filter(Boolean).join(', ');
      if (after.kind === 'video') out.push({ id: 'after', level: 'note', icon: 'layers', title: 'Video after the picture', text: told, more: 'Phones save a short video with a moving photo.', part: 'extra' });
      else out.push({ id: 'after', level: after.kind === 'data' ? 'worth' : 'found', icon: after.locked ? 'lock' : 'box', title: `${FILES[after.kind]} after the picture`, text: told, more: 'Photo apps skip it. It can be harmless.', part: 'extra' });
    }
    if (carried.rows) out.push({ id: 'rows', level: 'found', icon: 'image', title: 'More picture than is shown', text: `${carried.rows.toLocaleString('en')} hidden ${carried.rows === 1 ? 'row' : 'rows'}`, more: 'The file says it is less high than what it holds.', part: 'picture' });
    if (carried.unknown.length) {
      const [first] = carried.unknown, many = carried.unknown.length > 1;
      out.push({ id: 'unknown', level: 'worth', icon: 'layers', title: many ? 'Unknown parts in the file' : 'Unknown part in the file', text: many ? carried.unknown.map((part) => `“${part.name}”`).join(', ') : `“${first.name}”, ${fileSize(first.size)}`, more: 'Some programs keep their settings this way.', part: 'details' });
    }
    for (const [i, { text }] of carried.found.filter((one) => one.kind === 'comment' && decoded(one.text) === null).entries()) out.push({ id: `comment-${i}`, level: 'note', icon: 'comment', title: 'Comment in the file', text: quoted(text), more: 'Cameras and programs leave comments too.', find: 'Comment', part: 'details' });
    return out;
  }

  const dateOf = (value) => /^(\d{4}):(\d\d):(\d\d)[ T](\d\d:\d\d:\d\d)/.exec(value ?? '');
  const spoken = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  function fromDetails({ rows, fields }) {
    const out = [], value = (group, name) => rows.find((row) => group.test(row.group) && row.name === name)?.value;
    const program = [value(/^IFD0/, 'Software'), value(/^XMP/, 'Creator Tool')].find((name) => EDITORS.test(name ?? ''));
    const saved = dateOf(value(/^IFD0/, 'Modify Date') ?? value(/^XMP/, 'Modify Date')), when = saved && `${saved[1]}-${saved[2]}-${saved[3]}T${saved[4]}`;
    const later = !!when && !!fields.when && new Date(when) - new Date(fields.when) > LATER_MS;
    if (fields.when && (program || later)) out.push({ id: 'saved', level: 'worth', icon: 'pen', title: 'Saved again after it was taken', text: [program && cut(program), later && spoken(when)].filter(Boolean).join(', '), more: 'Cropping or brightening does this too.', find: program ? cut(program).replace('…', '') : 'Modify Date', part: 'details' });
    const own = rows.filter((row) => row.own);
    for (const row of own) {
      const words = decoded(row.value);
      if (words !== null) out.push({ id: `code-${row.group}-${row.name}`, level: 'worth', icon: 'type', title: 'Encoded text in a detail', text: `${row.name}: ${quoted(words)}`, more: 'Some programs store data like this.', find: row.name, part: 'details' });
      else if (row.value.length > LONG && !WORDY.test(row.name)) out.push({ id: `long-${row.group}-${row.name}`, level: 'worth', icon: 'type', title: 'Unusually long text in a detail', text: `${row.name}, ${row.value.length.toLocaleString('en')} characters`, more: 'Some programs store data like this.', find: row.name, part: 'details' });
    }
    const { place } = fields;
    if (place) out.push({ id: 'place', level: 'note', icon: 'pin', title: 'Says where it was taken', text: place.name || degrees(place), more: 'A place in a file can be changed.', find: place.name || 'GPS', part: 'details' });
    return out;
  }

  // What is known so far of one picture: { ext, size, details, carried }, each of the last two missing until its check is done. The findings
  // as { id, level, icon, title, text, more, find, part }, the plainest first. find: what to look for in Details. part: of the ribbon.
  function list(known) {
    const all = [...fromFile(known), ...(known.details && !known.details.failed ? fromDetails(known.details) : [])];
    return ORDER.flatMap((level) => all.filter((one) => one.level === level));
  }

  // [{ name, state, result }] with state ok, off (does not apply), bad (did not finish) or wait.
  function checks({ ext, file, details, carried, layout }) {
    const line = (name, from, say) => {
      if (!from) return { name, state: 'wait', result: '' };
      if (from.failed) return { name, state: 'bad', result: from.slow ? 'Took too long' : 'Could not be read' };
      const { off, text } = say();
      return { name, state: off ? 'off' : 'ok', result: off ?? text };
    };
    const kind = details?.kind ?? ext, blind = { off: `Not for ${nameOf(kind)}` }, damaged = () => (FOLLOWED.includes(kind) ? { text: 'Cut short' } : blind);
    const after = carried?.found?.find((one) => one.kind !== 'comment');
    const built = () => (carried.rows ? { text: 'Hidden rows' } : carried.unknown.length ? { text: `${carried.unknown.length} unknown` } : { text: 'As expected' });
    return [
      line('Bytes of the file', file?.failed ? file : layout, () => ({ text: 'Read' })),
      line('Details', details, () => ({ text: String(details.rows.length) })),
      line('Kind of file', details, () => ({ text: details.kind === ext ? 'Matches' : details.kind ? nameOf(details.kind) : 'Not known' })),
      line('After the picture', carried, () => (carried.followed ? { text: after ? SHORT[after.kind] ?? nameOf(after.kind) : 'Nothing' } : damaged())),
      line('Parts of the file', carried, () => (carried.followed ? built() : damaged())),
    ];
  }

  window.forensicsFindings = { list, checks, decoded, nameOf, spoken };
})();
