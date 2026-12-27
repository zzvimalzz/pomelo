// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that opens a ZIP, also one that is locked in the old way or with AES. It gets { bytes, passphrase } and gives what `open` says. The
// ZIP is hostile input: a number in it is used only after it was compared with its length.
self.importScripts('aes.js');
(() => {
  const FILES = 16, MOST = 16 * 1048576;
  const [LOCAL, ENTRY, END, SPLIT, WIDE_END, WIDE_PLACE] = [0x04034b50, 0x02014b50, 0x06054b50, 0x08074b50, 0x06064b50, 0x07064b50];
  const LOCKED = 1, LATE_SUM = 8, UTF8 = 2048, OTHER_LOCKS = 64 | 8192;
  const STORED = 0, DEFLATED = 8, AES = 99;
  const WIDE = 1, AES_EXTRA = 0x9901, FULL = 0xffffffff;
  const OLD_HEAD = 12, CODE = 10, CHECK = 2, ROUNDS = 1000;
  // The letters from 128 on in a name that is not UTF-8: code page 437, as Windows and DOS write them.
  const OLD_LETTERS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

  // Why a ZIP or a file in it does not open: part, damaged, kind, large or locked.
  class Refused extends Error {}
  const refuse = (why) => { throw new Refused(why); };

  const SUMS = Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ i >>> 1 : i >>> 1; return i; });
  const added = (sum, byte) => (SUMS[(sum ^ byte) & 255] ^ sum >>> 8) >>> 0;
  const sumOf = (data) => { let sum = FULL; for (const byte of data) sum = added(sum, byte); return ~sum >>> 0; };

  // Where the list of the files begins, and what the places in it are off by: they can count from the start of the picture the ZIP was in.
  function listIn(view) {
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

  function* entriesFrom(view, at) {
    while (at + 46 <= view.byteLength && view.getUint32(at, true) === ENTRY) {
      const [name, extra, note] = [28, 30, 32].map((from) => view.getUint16(at + from, true)), names = at + 46, extras = names + name;
      if (extras + extra > view.byteLength) return;
      yield { at, names, extras, end: extras + extra };
      at = extras + extra + note;
    }
  }

  // Where the extra field `id` of an entry begins, or -1 when it has none of at least `least` bytes.
  function extraAt(view, { extras, end }, id, least) {
    for (let at = extras; at + 4 <= end;) {
      const size = view.getUint16(at + 2, true);
      if (at + 4 + size > end) return -1;
      if (view.getUint16(at, true) === id && size >= least) return at + 4;
      at += 4 + size;
    }
    return -1;
  }

  function nameOf(data, flags) {
    try { return new TextDecoder('utf-8', { fatal: !(flags & UTF8) }).decode(data); } catch { return Array.from(data, (byte) => (byte < 128 ? String.fromCharCode(byte) : OLD_LETTERS[byte - 128])).join(''); }
  }

  // A size or a place that does not fit in 32 bits stands in an extra field, in this order and only when it is needed.
  function placesOf(view, entry) {
    const told = [24, 20, 42].map((from) => view.getUint32(entry.at + from, true)), many = told.filter((one) => one === FULL).length;
    let from = many ? extraAt(view, entry, WIDE, many * 8) : 0;
    if (from < 0) refuse('damaged');
    return told.map((one) => { if (one !== FULL) return one; from += 8; return Number(view.getBigUint64(from - 8, true)); });
  }

  async function inflate(data) {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read().catch(() => refuse('damaged'));
      if (done) break;
      size += value.length;
      if (size > MOST) { reader.cancel().catch(() => {}); refuse('large'); }
      parts.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { all.set(part, at); at += part.length; }
    return all;
  }

  function openOld(data, passphrase) {
    let a = 0x12345678, b = 0x23456789, c = 0x34567890;
    const out = new Uint8Array(data.length), mix = (byte) => { a = added(a, byte); b = Math.imul(b + (a & 255), 134775813) + 1 >>> 0; c = added(c, b >>> 24); };
    passphrase.forEach(mix);
    for (let i = 0; i < data.length; i++) {
      const t = (c | 2) & 0xffff;
      out[i] = data[i] ^ Math.imul(t, t ^ 1) >>> 8;
      mix(out[i]);
    }
    return out;
  }

  // strength: 1 to 3, for keys of 128, 192 and 256 bits. The code at the end says whether the passphrase is right and nothing was changed.
  async function openAes(data, passphrase, strength) {
    const size = 8 + strength * 8, salt = size / 2, { subtle } = crypto;
    if (data.length < salt + CHECK + CODE) refuse('damaged');
    const secret = await subtle.importKey('raw', passphrase, 'PBKDF2', false, ['deriveBits']);
    const keys = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: data.slice(0, salt), iterations: ROUNDS }, secret, (size * 2 + CHECK) * 8));
    if (keys[size * 2] !== data[salt] || keys[size * 2 + 1] !== data[salt + 1]) refuse('locked');
    const body = data.subarray(salt + CHECK, -CODE), signer = await subtle.importKey('raw', keys.slice(size, size * 2), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const code = new Uint8Array(await subtle.sign('HMAC', signer, body));
    if (data.subarray(-CODE).some((byte, i) => byte !== code[i])) refuse('locked');
    return self.forensicsAes.unlock(keys.slice(0, size), body);
  }

  // The contents of one file, as { bytes, lock, packed }. Without a passphrase one that is locked is refused.
  async function take(data, view, entry, off, passphrase) {
    const [flags, listed, time] = [8, 10, 12].map((from) => view.getUint16(entry.at + from, true)), sum = view.getUint32(entry.at + 16, true), locked = !!(flags & LOCKED);
    const aes = listed === AES ? extraAt(view, entry, AES_EXTRA, 7) : -1, method = aes < 0 ? listed : view.getUint16(aes + 5, true), strength = aes < 0 ? 0 : data[aes + 4];
    if (flags & OTHER_LOCKS || ![STORED, DEFLATED].includes(method) || strength > 3 || (aes >= 0 && !(strength && locked))) refuse('kind');
    const [, size, place] = placesOf(view, entry), at = place + off;
    if (at < 0 || at + 30 > data.length || view.getUint32(at, true) !== LOCAL) refuse('damaged');
    const from = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    if (from + size > data.length) refuse('damaged');
    if (locked && !passphrase) refuse('locked');
    if (size > MOST) refuse('large');
    let body = data.subarray(from, from + size);
    if (aes >= 0) body = await openAes(body, passphrase, strength);
    else if (locked) {
      if (size < OLD_HEAD) refuse('damaged');
      body = openOld(body, passphrase);
      if (body[OLD_HEAD - 1] !== (flags & LATE_SUM ? time >>> 8 : sum >>> 24)) refuse('locked');
      body = body.subarray(OLD_HEAD);
    }
    const wrong = locked && aes < 0 ? 'locked' : 'damaged';
    const bytes = method === STORED ? body.slice() : await inflate(body).catch((e) => refuse(e.message === 'large' ? 'large' : wrong));
    // The newer of the two kinds of AES has no sum of the contents, because its code is enough.
    if (!(aes >= 0 && view.getUint16(aes, true) === 2) && sumOf(bytes) !== sum) refuse(wrong);
    return { bytes, lock: strength ? `AES-${64 + strength * 64}` : locked ? 'ZipCrypto' : '', packed: method === DEFLATED };
  }

  const same = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

  // Resolves { count, files, left }: how many files it holds, the first of them as { name, bytes, lock, packed }, and those of the first that did not
  // come out, as { name, why }. The same contents twice are one buffer and count once. A ZIP that has no list gives { refused }.
  async function open(data, passphrase) {
    const view = new DataView(data.buffer, data.byteOffset, data.length), files = [], left = [];
    let count = 0, room = MOST;
    try {
      const { start, off } = listIn(view);
      for (const entry of entriesFrom(view, start)) {
        const { names, extras } = entry;
        if ([47, 92].includes(data[extras - 1]) && view.getUint32(entry.at + 24, true) === 0) continue;
        if (++count > FILES) continue;
        const name = nameOf(data.subarray(names, extras), view.getUint16(entry.at + 8, true));
        try {
          const file = await take(data, view, entry, off, passphrase), twin = files.find(({ bytes }) => same(bytes, file.bytes));
          if (twin) file.bytes = twin.bytes;
          else if (file.bytes.length > room) refuse('large');
          else room -= file.bytes.length;
          files.push({ name, ...file });
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          left.push({ name, why: e.message });
        }
      }
      return { count, files, left };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return { refused: e.message };
    }
  }

  self.onmessage = async ({ data: { bytes, passphrase } }) => {
    const answer = await open(bytes, passphrase).catch(() => ({ failed: true }));
    passphrase?.fill(0);
    self.postMessage(answer, [...new Set(answer.files?.map((file) => file.bytes.buffer))]);
  };
})();
