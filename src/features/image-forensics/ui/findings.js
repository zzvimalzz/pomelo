// SPDX-License-Identifier: AGPL-3.0-or-later
// Turns what the checks brought back into words: the findings, and the list of checks with what each one said. It says what is in the file and
// never what that proves. A classic script that adds window.forensicsFindings.
(() => {
  const { fileSize, degrees } = window.pomeloUi;
  const { decoded } = window.forensicsStrings;
  const NAMES = { jpg: 'JPG', tiff: 'TIFF', gzip: 'GZIP', '7z': '7Z', sqlite: 'SQLite' };
  const nameOf = (kind) => NAMES[kind] ?? kind.toUpperCase();
  const article = (word) => (/^[AEIO]/.test(word) ? 'an' : 'a');
  const FILES = {
    zip: 'ZIP file', rar: 'RAR file', '7z': '7Z file', gzip: 'GZIP file', xz: 'XZ file', bzip2: 'BZIP2 file', sqlite: 'SQLite database', pdf: 'PDF', program: 'Program', text: 'Text', data: 'Unknown data', video: 'Video',
    ...Object.fromEntries(['jpg', 'png', 'gif', 'webp', 'bmp', 'tiff'].map((kind) => [kind, 'Another picture'])), ...Object.fromEntries(['wav', 'mp3', 'ogg', 'flac'].map((kind) => [kind, 'Sound'])),
  };
  const CHANNELS = ['Red', 'Green', 'Blue', 'Alpha'];
  const SHORT = { program: 'Program', text: 'Text', data: 'Data', video: 'Video' };
  const ORDER = ['found', 'worth', 'note'];
  // The formats whose parts can be followed from the first to the last, so that one that ends too early is noticed.
  const FOLLOWED = ['jpg', 'png', 'webp', 'gif', 'heic', 'avif'];
  // The formats that are looked through for parts of their own, or for pixels that are left out.
  const BUILT = ['jpg', 'png', 'webp', 'gif', 'bmp'];
  const EDITORS = /photoshop|lightroom|gimp|affinity|snapseed|pixelmator|paint\.net|picsart|facetune|canva|luminar|capture one|darktable|rawtherapee|krita|photoscape|pixlr|faceapp/i;
  // Where a long text is what the detail is for: a caption, what an image generator was asked, or an editor's own record.
  const WORDY = /description|caption|abstract|keyword|subject|history|ancestor|parameters|prompt|workflow|rights|terms|copyright|thumbnail|profile|instructions|manifest|xml|regions?|pantry|ingredients/i;
  const LONG = 1000, SHOWN = 60, LATER_MS = 60000;
  // A frame this many times shorter than the middle one, when that one can be seen for a while, is over before it is noticed.
  const SHORTER = 4, SEEN_MS = 100;
  // Times of a hundredth of a second each that are all the codes of letters, and not the same few over and over.
  const LETTERS = 8, FIRST = 32, LAST = 126;
  // Emoji flags have up to 6 of these in a row, and other scripts one at a time.
  const UNSEEN = /\p{Default_Ignorable_Code_Point}{8,}/u;

  const seconds = (ms) => `${Number((ms / 1000).toFixed(3))} s`;
  const cut = (text) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > SHOWN ? `${line.slice(0, SHOWN)}…` : line; };
  const quoted = (text) => `“${cut(text)}”`;

  const counted = (n, what) => `${n.toLocaleString('en')} hidden ${what}${n === 1 ? '' : 's'}`;

  // A file that was found in the picture, by where it stands.
  function fileFound(id, one, where, part) {
    const told = [one.text && quoted(one.text), one.names?.length && cut(one.names.join(', ')), FILES[one.kind] === 'Sound' && nameOf(one.kind), fileSize(one.size), one.locked && 'needs a password'].filter(Boolean).join(', ');
    const found = { id, text: told, saves: [{ id, label: 'Save as…' }], part };
    if (one.kind === 'video') return { ...found, level: 'note', icon: 'layers', title: `Video ${where}`, more: 'Phones save a short video with a moving photo.' };
    return { ...found, level: one.kind === 'data' ? 'worth' : 'found', icon: one.locked ? 'lock' : 'box', title: `${FILES[one.kind]} ${where}`, more: 'Photo apps skip it. It can be harmless.' };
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
    if (after) out.push(fileFound('after', after, 'after the picture', 'extra'));
    if (carried.before) out.push(fileFound('before', carried.before, 'before the pixels', 'details'));
    for (const [i, one] of carried.stored.entries()) out.push({ id: `stored ${i}`, level: 'worth', icon: 'image', title: 'Another picture stored with it', text: `${one.width.toLocaleString('en')} × ${one.height.toLocaleString('en')}, ${fileSize(one.size)}`, more: 'Some phones store a second view this way.', saves: [{ id: `stored ${i}`, label: 'Save as…' }], part: 'picture' });
    if (carried.unknown.length) {
      const [first] = carried.unknown, many = carried.unknown.length > 1;
      const saves = carried.unknown.filter((part) => part.size).map(({ name }) => ({ id: `part ${name}`, label: many ? `Save “${name}”…` : 'Save as…' }));
      out.push({ id: 'unknown', level: 'worth', icon: 'layers', title: many ? 'Unknown parts in the file' : 'Unknown part in the file', text: many ? carried.unknown.map((part) => `“${part.name}”`).join(', ') : `“${first.name}”, ${fileSize(first.size)}`, more: 'Some programs keep their settings this way.', saves, part: 'details' });
    }
    for (const [i, { text }] of carried.found.filter((one) => one.kind === 'comment' && decoded(one.text) === null).entries()) out.push({ id: `comment-${i}`, level: 'note', icon: 'comment', title: 'Comment in the file', text: quoted(text), more: 'Cameras and programs leave comments too.', find: 'Comment', part: 'details' });
    return out;
  }

  // Pixels that are stored and not shown, and the small picture inside. Rows that a JPG hides are counted by a check of their own.
  function fromPixels({ carried, rows, inside }) {
    const out = [], left = rows?.rows ? rows : carried ?? {};
    const more = left.frame ? 'This frame is larger than the picture.' : 'The file says it is less high than what it holds.';
    if (left.rows || left.columns) out.push({ id: 'rows', level: 'found', icon: 'image', title: 'More picture than is shown', text: [left.frame && `Frame ${left.frame}`, left.rows ? counted(left.rows, 'row') : counted(left.columns, 'column')].filter(Boolean).join(', '), more, whole: true, part: 'picture' });
    if (inside?.differs) out.push({ id: 'inside', level: 'worth', icon: 'image', title: 'The small picture inside differs', text: 'Not the same as the picture on show', more: 'It is often left over from before a crop.', pair: inside.pair, saves: [{ id: 'thumbnail', label: 'Save as…' }], part: 'details' });
    return out;
  }

  // What pixel-findings.js saw in the pixels, which of several pages is the first.
  function fromUnseen({ unseen, picture }) {
    const out = [], { low, clear } = unseen ?? {}, page = picture?.pages > 1 && 'page 1';
    if (low) out.push({ id: 'low', level: 'worth', icon: 'bits', title: 'A pattern in the lowest bits', text: [CHANNELS[low.channel], `bit ${low.bit}`, page].filter(Boolean).join(', '), more: 'Noise is normal there. A pattern is rare.', view: { view: 'bits', ...low }, part: 'picture' });
    if (clear) out.push({ id: 'clear', level: 'note', icon: 'eye-off', title: 'Colour under the clear parts', text: [CHANNELS[clear.channel], page].filter(Boolean).join(', '), more: 'Programs often leave it there.', view: { view: 'channels', ...clear }, part: 'picture' });
    return out;
  }

  function spanOf(times) {
    const sorted = [...times].sort((a, b) => a - b);
    return { least: sorted[0], middle: sorted[sorted.length >> 1], most: sorted.at(-1) };
  }

  // How long the frames of an animated picture are shown.
  function fromFrames({ carried }) {
    const out = [], times = carried?.times ?? [], { middle } = spanOf(times), codes = times.map((time) => Math.round(time / 10));
    const short = middle >= SEEN_MS ? times.flatMap((time, i) => (time * SHORTER <= middle ? [i] : [])) : [], [frame] = short;
    if (short.length) out.push({ id: 'short-frame', level: 'worth', icon: 'eye', title: 'A frame too short to see', text: `Frame ${frame + 1}, ${seconds(times[frame])}${short.length > 1 ? `, and ${short.length - 1} more` : ''}`, more: 'Most of the others are on show much longer.', frame, part: 'picture' });
    if (codes.length >= LETTERS && codes.every((code) => code >= FIRST && code <= LAST) && new Set(codes).size * 2 >= codes.length) out.push({ id: 'letters', level: 'worth', icon: 'type', title: 'Frame times that spell text', text: quoted(codes.map((code) => String.fromCharCode(code)).join('')), more: 'Each frame is on show as long as the code of a letter.', part: 'picture' });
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
    for (const row of rows.filter(({ own, group }) => own || group === 'PNG')) {
      const words = decoded(row.value);
      if (words !== null) out.push({ id: `code-${row.group}-${row.name}`, level: 'worth', icon: 'type', title: 'Encoded text in a detail', text: `${row.name}: ${quoted(words)}`, more: 'Some programs store data like this.', find: row.name, part: 'details' });
      else if (UNSEEN.test(row.value)) out.push({ id: `unseen-${row.group}-${row.name}`, level: 'worth', icon: 'eye-off', title: "Characters that can't be seen", text: `${row.name}, ${row.value.match(/\p{Default_Ignorable_Code_Point}/gu).length.toLocaleString('en')}`, more: 'Text copied from a web page can hold some.', find: row.name, part: 'details' });
      else if (row.own && row.value.length > LONG && !WORDY.test(row.name)) out.push({ id: `long-${row.group}-${row.name}`, level: 'worth', icon: 'type', title: 'Unusually long text in a detail', text: `${row.name}, ${row.value.length.toLocaleString('en')} characters`, more: 'Some programs store data like this.', find: row.name, part: 'details' });
    }
    const { place } = fields;
    if (place) out.push({ id: 'place', level: 'note', icon: 'pin', title: 'Says where it was taken', text: place.name || degrees(place), more: 'A place in a file can be changed.', find: place.name || 'GPS', part: 'details' });
    return out;
  }

  // What is known so far of one picture: { ext, size, details, carried, rows, inside, unseen, picture }, each from details on missing until its check is done. The
  // findings as { id, level, icon, title, text, more, find, saves, whole, frame, view, pair, part }, the plainest first. find: what to look for in Details.
  // saves: what can be saved, as { id, label }. whole: the picture can be shown with what it leaves out. frame: the one it is about, from 0. view: the way to look at the picture that
  // shows it. pair: two pictures to compare. part: of
  // the ribbon.
  function list(known) {
    const all = [...fromFile(known), ...fromPixels(known), ...fromFrames(known), ...fromUnseen(known), ...(known.details && !known.details.failed ? fromDetails(known.details) : [])];
    return ORDER.flatMap((level) => all.filter((one) => one.level === level));
  }

  // [{ name, state, result }] with state ok, off (does not apply), bad (did not finish) or wait.
  function checks({ ext, file, details, carried, layout, rows, strings, inside, unseen }) {
    const line = (name, from, say) => {
      if (!from) return { name, state: 'wait', result: '' };
      if (from.failed) return { name, state: 'bad', result: from.slow ? 'Took too long' : 'Could not be read' };
      const { off, text } = say();
      return { name, state: off ? 'off' : 'ok', result: off ?? text };
    };
    const kind = details?.kind ?? ext, blind = { off: `Not for ${nameOf(kind)}` }, damaged = () => (FOLLOWED.includes(kind) ? { text: 'Cut short' } : blind);
    const listed = () => ({ text: `${strings.more ? 'First ' : ''}${strings.list.length.toLocaleString('en')}` });
    const after = carried?.found?.find((one) => one.kind !== 'comment');
    const special = () => (rows?.rows || carried.rows || carried.columns ? 'Hidden rows' : carried.unknown.length ? `${carried.unknown.length} unknown` : carried.before ? SHORT[carried.before.kind] ?? nameOf(carried.before.kind) : 'As expected');
    const built = () => (!BUILT.includes(kind) ? blind : kind === 'jpg' && rows.off ? { off: 'Not for this JPG' } : { text: special() });
    return [
      line('Bytes of the file', file?.failed ? file : layout, () => ({ text: 'Read' })),
      line('Details', details, () => ({ text: String(details.rows.length) })),
      line('Kind of file', details, () => ({ text: details.kind === ext ? 'Matches' : details.kind ? nameOf(details.kind) : 'Not known' })),
      line('After the picture', carried, () => (carried.followed ? { text: after ? SHORT[after.kind] ?? nameOf(after.kind) : 'Nothing' } : damaged())),
      line('Parts of the file', kind === 'jpg' && carried?.followed ? rows : carried, () => (carried.followed ? built() : damaged())),
      line('Pixels', unseen, () => (unseen.low ? { text: 'Pattern' } : unseen.clear ? { text: 'Colour' } : unseen.off ? unseen : { text: 'As expected' })),
      line('Small picture inside', inside, () => (inside.off ? inside : { text: inside.differs ? 'Differs' : 'Matches' })),
      line('Strings', file?.failed ? file : strings, listed),
    ];
  }

  window.forensicsFindings = { CHANNELS, list, checks, nameOf, spoken, seconds, spanOf };
})();
