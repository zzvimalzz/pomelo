// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that opens a ZIP, also one that is locked in the old way or with AES. It gets { bytes } once, and then answers the questions in
// ANSWERS. The ZIP is hostile input: a number in it is used only after it was compared with its length.
self.importScripts('aes.js', 'mixed.js');
(() => {
  const FILES = 10000, LETTERS = 1000, WHOLE = 16 * 1048576, LARGEST = 1073741824, PIECE = 1048576, SAMPLE = 16384, READERS = 3, FED = 65536;
  const [LOCAL, ENTRY, END, SPLIT, WIDE_END, WIDE_PLACE] = [0x04034b50, 0x02014b50, 0x06054b50, 0x08074b50, 0x06064b50, 0x07064b50];
  const LOCKED = 1, LATE_SUM = 8, UTF8 = 2048, OTHER_LOCKS = 64 | 8192;
  const STORED = 0, DEFLATED = 8, AES = 99;
  const WIDE = 1, AES_EXTRA = 0x9901, FULL = 0xffffffff;
  const OLD_HEAD = 12, CODE = 10, CHECK = 2, ROUNDS = 1000;
  // The letters from 128 on in a name that is not UTF-8: code page 437, as Windows and DOS write them.
  const OLD_LETTERS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

  // The ZIP, how many files it holds, the first of them as `look` gives them, the passphrases that opened one, and how far large files are read.
  let data, view, count, files;
  const keys = [], readers = [];

  // Why a ZIP or a file in it does not open: part, damaged, kind, large or locked.
  class Refused extends Error {}
  const refuse = (why) => { throw new Refused(why); };

  const SUMS = Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ i >>> 1 : i >>> 1; return i; });
  const added = (sum, byte) => (SUMS[(sum ^ byte) & 255] ^ sum >>> 8) >>> 0;
  function sumOn(sum, bytes) {
    for (let i = 0; i < bytes.length; i++) sum = added(sum, bytes[i]);
    return sum;
  }

  // Where the list of the files begins, and what the places in it are off by: they can count from the start of the picture the ZIP was in.
  function listIn() {
    const { byteLength: length } = view, is = (at, sign) => at >= 0 && at + 4 <= length && view.getUint32(at, true) === sign;
    let part = is(0, SPLIT), empty = false;
    for (let at = length - 22; at >= 0; at--) {
      if (!is(at, END)) continue;
      const disk = view.getUint16(at + 4, true), wide = is(at - 20, WIDE_PLACE) && is(at - 76, WIDE_END), end = wide ? at - 76 : at;
      const [size, place] = wide ? [Number(view.getBigUint64(end + 40, true)), Number(view.getBigUint64(end + 48, true))] : [view.getUint32(at + 12, true), view.getUint32(at + 16, true)];
      if (disk && disk !== 0xffff) { part = true; continue; }
      const start = [end - size, place].find((one) => is(one, ENTRY));
      if (start !== undefined) return { start, off: start - place };
      empty ||= size === 0;
    }
    return part ? refuse('part') : empty ? { start: length, off: 0 } : refuse('damaged');
  }

  function* entriesFrom(at) {
    while (at + 46 <= view.byteLength && view.getUint32(at, true) === ENTRY) {
      const [name, extra, note] = [28, 30, 32].map((from) => view.getUint16(at + from, true)), names = at + 46, extras = names + name;
      if (extras + extra > view.byteLength) return;
      yield { at, names, extras, end: extras + extra };
      at = extras + extra + note;
    }
  }

  // Where the extra field `id` of an entry begins, or -1 when it has none of at least `least` bytes.
  function extraAt({ extras, end }, id, least) {
    for (let at = extras; at + 4 <= end;) {
      const size = view.getUint16(at + 2, true);
      if (at + 4 + size > end) return -1;
      if (view.getUint16(at, true) === id && size >= least) return at + 4;
      at += 4 + size;
    }
    return -1;
  }

  function nameOf(letters, flags) {
    try { return new TextDecoder('utf-8', { fatal: !(flags & UTF8) }).decode(letters); } catch { return Array.from(letters, (byte) => (byte < 128 ? String.fromCharCode(byte) : OLD_LETTERS[byte - 128])).join(''); }
  }

  // A size or a place that does not fit in 32 bits stands in an extra field, in this order and only when it is needed.
  function placesOf(entry) {
    const told = [24, 20, 42].map((from) => view.getUint32(entry.at + from, true)), many = told.filter((one) => one === FULL).length;
    let from = many ? extraAt(entry, WIDE, many * 8) : 0;
    if (from < 0) refuse('damaged');
    return told.map((one) => { if (one !== FULL) return one; from += 8; return Number(view.getBigUint64(from - 8, true)); });
  }

  function* cut(body, size) {
    for (let at = 0; at < body.length; at += size) yield body.subarray(at, at + size);
  }

  async function* partsOf({ way }, body) {
    if (way.method === STORED) { yield* cut(body, PIECE); return; }
    const packed = cut(body, FED), source = new ReadableStream({ pull(to) { const { done, value } = packed.next(); if (done) to.close(); else to.enqueue(value); } });
    const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read().catch(() => refuse('damaged'));
        if (done) return;
        yield value;
      }
    } finally { reader.cancel().catch(() => {}); }
  }

  function openOld(locked, passphrase) {
    let a = 0x12345678, b = 0x23456789, c = 0x34567890;
    const out = new Uint8Array(locked.length), mix = (byte) => { a = added(a, byte); b = Math.imul(b + (a & 255), 134775813) + 1 >>> 0; c = added(c, b >>> 24); };
    passphrase.forEach(mix);
    for (let i = 0; i < locked.length; i++) {
      const t = (c | 2) & 0xffff;
      out[i] = locked[i] ^ Math.imul(t, t ^ 1) >>> 8;
      mix(out[i]);
    }
    return out;
  }

  // strength: 1 to 3, for keys of 128, 192 and 256 bits. Two bytes tell a wrong passphrase, the code at the end that something was changed.
  async function openAes(locked, passphrase, strength) {
    const size = 8 + strength * 8, salt = size / 2, { subtle } = crypto;
    if (locked.length < salt + CHECK + CODE) refuse('damaged');
    const secret = await subtle.importKey('raw', passphrase, 'PBKDF2', false, ['deriveBits']);
    const keys = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: locked.slice(0, salt), iterations: ROUNDS }, secret, (size * 2 + CHECK) * 8));
    if (keys[size * 2] !== locked[salt] || keys[size * 2 + 1] !== locked[salt + 1]) refuse('locked');
    const body = locked.subarray(salt + CHECK, -CODE), signer = await subtle.importKey('raw', keys.slice(size, size * 2), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const code = new Uint8Array(await subtle.sign('HMAC', signer, body));
    if (locked.subarray(-CODE).some((byte, i) => byte !== code[i])) refuse('damaged');
    return self.forensicsAes.unlock(keys.slice(0, size), body);
  }

  // What the list says of one file, and where its bytes begin. why: what stops it from being opened, whatever the passphrase.
  function look(entry, off) {
    const { at, names, extras } = entry, [flags, listed, time] = [8, 10, 12].map((from) => view.getUint16(at + from, true)), sum = view.getUint32(at + 16, true);
    const aes = listed === AES ? extraAt(entry, AES_EXTRA, 7) : -1, method = aes < 0 ? listed : view.getUint16(aes + 5, true), strength = aes < 0 ? 0 : data[aes + 4];
    const lock = !(flags & LOCKED) ? '' : strength ? `AES-${64 + strength * 64}` : 'ZipCrypto';
    const file = { path: nameOf(data.subarray(names, extras), flags).slice(0, LETTERS), lock, size: view.getUint32(at + 24, true), packed: 0, place: 0, mixed: 0, sum: null };
    // The newer of the two kinds of AES has no sum of the contents, because its code is enough.
    const way = { from: 0, method, strength, sum, unsummed: aes >= 0 && view.getUint16(aes, true) === 2, check: flags & LATE_SUM ? time >>> 8 : sum >>> 24 };
    if (!way.unsummed) file.sum = sum;
    try {
      if (flags & OTHER_LOCKS || ![STORED, DEFLATED].includes(method) || strength > 3 || (aes >= 0 && !(strength && lock))) refuse('kind');
      const [size, packed, place] = placesOf(entry), head = place + off;
      if (head < 0 || head + 30 > data.length || view.getUint32(head, true) !== LOCAL) refuse('damaged');
      const from = head + 30 + view.getUint16(head + 26, true) + view.getUint16(head + 28, true);
      if (from + packed > data.length) refuse('damaged');
      way.from = from;
      Object.assign(file, { size, packed, place: head, mixed: self.forensicsMixed(data, from, from + Math.min(packed, SAMPLE)) });
      if (Math.max(size, packed) > LARGEST) refuse('large');
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      file.why = e.message;
    }
    return { file, way };
  }

  const isLarge = ({ file }) => file.size > WHOLE, wrongIn = ({ file, way }) => (file.lock && !way.strength ? 'locked' : 'damaged');

  // The bytes of one file as they were packed. passphrase: what opens it when it is locked.
  async function bodyOf({ file, way }, passphrase) {
    if (file.why && file.why !== 'large') refuse(file.why);
    const body = data.subarray(way.from, way.from + file.packed);
    if (way.strength) return openAes(body, passphrase, way.strength);
    if (!file.lock) return body;
    if (body.length < OLD_HEAD) refuse('damaged');
    const opened = openOld(body, passphrase);
    if (opened[OLD_HEAD - 1] !== way.check) refuse('locked');
    return opened.subarray(OLD_HEAD);
  }

  // Unpacks a file to its end and hands each part to `use`. Its size and its sum have to be what the list says.
  async function through(one, body, use) {
    let size = 0, sum = FULL;
    try {
      for await (const part of partsOf(one, body)) {
        size += part.length;
        if (size > one.file.size) break;
        if (!one.way.unsummed) sum = sumOn(sum, part);
        use(part);
      }
    } catch (e) { if (!(e instanceof Refused)) throw e; refuse(e.message === 'damaged' ? wrongIn(one) : e.message); }
    if (size !== one.file.size || (!one.way.unsummed && ~sum >>> 0 !== one.way.sum)) refuse(wrongIn(one));
  }

  async function unpack(one, passphrase) {
    const all = new Uint8Array(one.file.why ? 0 : one.file.size);
    let at = 0;
    await through(one, await bodyOf(one, passphrase), (part) => { all.set(part, at); at += part.length; });
    return all;
  }
  // The old lock tells a wrong passphrase by one byte only, so a large file is read to its end once, unless it is too large to open.
  async function openLarge(one, passphrase) {
    const body = await bodyOf(one, passphrase);
    if (one.file.lock && !one.way.strength && !one.file.why) await through(one, body, () => {});
    return body;
  }
  const tried = (one, passphrase) => (isLarge(one) ? openLarge : unpack)(one, passphrase);

  async function opened(one) {
    if (!one.file.lock) return tried(one);
    if (one.key && isLarge(one)) return bodyOf(one, one.key);
    for (const passphrase of keys) {
      const found = await tried(one, passphrase).catch((e) => { if (e.message !== 'locked') throw e; });
      if (found) { one.key = passphrase; return found; }
    }
    return refuse('locked');
  }

  // A packed file can only be read from its start, so a reader goes on where it stopped, and what lies before that needs another one.
  async function readerAt(one, from) {
    const mine = readers.filter((reader) => reader.one === one), near = mine.filter(({ at }) => at <= from).sort((a, b) => b.at - a.at)[0];
    if (near) { readers.push(...readers.splice(readers.indexOf(near), 1)); return near; }
    const body = mine[0]?.body ?? await opened(one), made = { one, body, parts: partsOf(one, body), left: new Uint8Array(0), at: 0 };
    readers.push(made);
    if (readers.length > READERS) readers.shift().parts.return();
    return made;
  }
  async function pieceOf(one, n) {
    const from = n * PIECE, piece = new Uint8Array(Math.min(PIECE, one.file.size - from)), reader = await readerAt(one, from);
    let filled = 0;
    while (filled < piece.length) {
      if (!reader.left.length) {
        const { done, value } = await reader.parts.next();
        if (done) refuse('damaged');
        reader.left = value;
      }
      const skip = Math.min(reader.left.length, from + filled - reader.at), some = reader.left.subarray(skip, skip + piece.length - filled);
      piece.set(some, filled);
      filled += some.length;
      reader.at += skip + some.length;
      reader.left = reader.left.subarray(skip + some.length);
    }
    return piece;
  }

  function readList() {
    const { start, off } = listIn();
    count = 0;
    files = [];
    for (const entry of entriesFrom(start)) {
      if ([47, 92].includes(data[entry.extras - 1]) && view.getUint32(entry.at + 24, true) === 0) continue;
      if (++count <= FILES) files.push(look(entry, off));
    }
  }

  const ANSWERS = {
    list: () => ({ count, files: files.map(({ file }) => file) }),
    // All of a file, or the first piece of a large one.
    take: async ({ n }) => (isLarge(files[n]) ? { bytes: await pieceOf(files[n], 0), more: true } : { bytes: await opened(files[n]) }),
    piece: async ({ n, at }) => ({ bytes: await pieceOf(files[n], at) }),
    // Tries a passphrase on file `n`, or on the smallest locked one when `n` cannot tell whether it is right. why: locked when it is wrong, or
    // what is the matter with `n` when no file could tell.
    async unlock({ n, passphrase }) {
      const others = files.filter(({ file }) => file.lock && !file.why).sort((a, b) => a.file.packed - b.file.packed);
      let stuck;
      for (const one of files[n].file.why ? [...others, files[n]] : [files[n], ...others]) {
        const why = await tried(one, passphrase).then(() => 'right', (e) => { if (!(e instanceof Refused)) throw e; return e.message; });
        if (why === 'right') { keys.push(passphrase); one.key = passphrase; return {}; }
        stuck = why === 'locked' ? why : stuck ?? why;
        if (why === 'locked') break;
      }
      passphrase.fill(0);
      return { why: stuck };
    },
    back: () => ({ bytes: data, keys }),
    forget() {
      for (const passphrase of keys.splice(0)) passphrase.fill(0);
      for (const one of files ?? []) one.key = null;
      return {};
    },
  };

  self.onmessage = async ({ data: { id, bytes, keys: known = [], what, ...more } }) => {
    if (bytes) {
      data = bytes;
      keys.push(...known);
      view = new DataView(data.buffer, data.byteOffset, data.length);
      files = null;
      return;
    }
    const answer = await (async () => { if (!files) readList(); return ANSWERS[what](more); })().catch((e) => (e instanceof Refused ? { why: e.message } : null));
    self.postMessage(answer ? { id, answer } : { failed: true }, answer?.bytes ? [answer.bytes.buffer] : []);
  };
})();
