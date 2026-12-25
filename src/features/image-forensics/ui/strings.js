// SPDX-License-Identifier: AGPL-3.0-or-later
// The text in the bytes of a file, what kind each piece is, and the words in one that was encoded. The page and the worker (layout.js) both
// load it. It adds forensicsStrings. The file is hostile input, so no pattern here may look back over a long text again and again.
(() => {
  const FEWEST = 6;
  // A longer text is listed in pieces of this many bytes, which base64 can be cut at. A pattern run on 12 MB at once ends in an error.
  const LONGEST = 1048576;
  // A picture of 100 MB has about 170,000 strings. One that is plain pixels or plain text can have many more.
  const MOST = 500000, MOST_LETTERS = 16 * 1048576;
  const LINK = 1, PATH = 2, CODE = 4, FLAG = 8;
  const LOOKS = [
    [LINK, /[a-z]{3}:\/\/\w|\bwww\.\w|\w@[\w-]{2,}\.[a-z]{2}/i],
    [PATH, /\b[a-z]:\\\w{2}|\\\\\w+\\\w|\/(?:home|users|usr|etc|var|tmp|opt|mnt|root|library|applications)\/\w|[\w-]{2}\.(?:txt|docx?|xlsx?|pptx?|pdf|zip|rar|7z|gz|exe|dll|bat|ps1|sh|py|js|html?|json|xml|csv|db|key|pem|jpe?g|png|gif|bmp|psd|xcf|tiff?|mp[34]|wav)\b/i],
    // Three letters before the bracket and five plain ones in it: with fewer, one picture in ten has a flag by chance.
    [FLAG, /[a-z]\w\w\{[\w!?@#$%&*+.,:' -]{5,200}\}/i],
  ];

  // The words in a text that was written as base64 or as hexadecimal, or null when it holds none.
  function decoded(value) {
    const text = value.trim();
    if (text.length < 16 || text.length > LONGEST) return null;
    try {
      let bytes;
      if (/^(?:[0-9a-f]{2}[\s:]?){8,}$/i.test(text)) bytes = Uint8Array.from(text.match(/[0-9a-f]{2}/gi), (pair) => parseInt(pair, 16));
      else if (/^[A-Za-z0-9+/]+={0,2}$/.test(text)) bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      else return null;
      const words = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return !/[^\P{Cc}\r\n\t]/u.test(words) && (words.match(/[\p{L}\p{N}\s]/gu) ?? []).length >= words.length * .7 ? words : null;
    } catch { return null; }
  }

  // The same for a text that has the encoded part somewhere in it.
  function decodedIn(text) {
    const whole = decoded(text);
    if (whole !== null) return whole;
    for (const part of text.match(/[A-Za-z0-9+/]{16,}={0,2}/g) ?? []) {
      const words = part === text ? null : decoded(part);
      if (words !== null) return words;
    }
    return null;
  }

  // Chromium takes about 25 µs to start a TextDecoder on a text, however short, and a large file has 170,000 short ones.
  const SHORT = 1024, ascii = new TextDecoder('latin1');
  const textOf = (b) => (b.length > SHORT ? ascii.decode(b) : String.fromCharCode.apply(null, b));
  const shown = (byte) => (byte >= 32 && byte < 127) || byte === 9;

  // Text of six characters or more, as ASCII or as UTF-16 of either byte order, in the order of the file. Gives { list, kinds, words, more }:
  // the kinds of each text as bits, the decoded words by its place in the list, and whether there were too many to list.
  function find(b) {
    const list = [], kinds = [], words = new Map();
    let letters = 0;
    for (let at = 0; at < b.length;) {
      if (!shown(b[at])) { at++; continue; }
      let to = at + 1;
      const end = at + LONGEST, big = b[at - 1] === 0, double = b[to] === 0;
      // The last letter of a text with the low byte first has a zero after it. With the high byte first, what comes after it is not text.
      if (double) while (to < end && b[to] === 0 && shown(b[to + 1]) && (b[to + 2] === 0 || (big && !shown(b[to + 2])))) to += 2;
      else while (to < end && shown(b[to])) to++;
      if (to - at >= (double ? FEWEST * 2 - 1 : FEWEST)) {
        const part = b.subarray(at, to), text = textOf(double ? part.filter((_, i) => i % 2 === 0) : part).trim();
        if (text.length >= FEWEST) {
          letters += text.length;
          if (list.length === MOST || letters > MOST_LETTERS) return { list, kinds: Uint8Array.from(kinds), words, more: true };
          const told = text.length < 16 ? null : decodedIn(text), read = told === null ? text : `${text}\n${told}`;
          if (told !== null) words.set(list.length, told);
          kinds.push(LOOKS.reduce((all, [kind, looks]) => (looks.test(read) ? all | kind : all), told === null ? 0 : CODE));
          list.push(text);
        }
      }
      at = to;
    }
    return { list, kinds: Uint8Array.from(kinds), words, more: false };
  }

  self.forensicsStrings = { find, decoded, LINK, PATH, CODE, FLAG };
})();
