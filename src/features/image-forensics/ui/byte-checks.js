// SPDX-License-Identifier: AGPL-3.0-or-later
// The checks that read the bytes of a file in a worker of their own: layout.js, and the programs in box.js that look for files and for hidden text.
// A classic script that adds window.forensicsBytes.
(() => {
  const LAYOUT_MS = 10000;
  const TOOLS = {
    extract: { program: 'extract.wasm', ms: 30000, most: 16 * 1048576, args: () => ['extract'] },
    files: { program: 'binwalk.wasm', ms: 20000, most: 8 * 1048576, args: (name) => ['binwalk', `/${name}`] },
    bits: { program: 'ruby.wasm', packed: 'ruby.files', ms: 30000, most: 8 * 1048576, args: (name) => ['ruby', '--disable-gems', '/z/run.rb', `/${name}`] },
  };
  const WITH_BITS = ['png', 'bmp'];
  // By the name binwalk has for them. The rest of its list is for the insides of devices.
  const KINDS = { zip: 'zip', rar: 'rar', '7zip': '7z', gzip: 'gzip', bzip2: 'bzip2', xz: 'xz', tarball: 'tar', pdf: 'pdf', elf: 'program', pe: 'program', png: 'png', jpeg: 'jpg', gif: 'gif' };
  const SURE = 128;
  // These, and a JPG before its end, can keep small copies of the picture as JPGs.
  const WITH_COPIES = ['tiff', 'heic', 'avif'];
  // Bits make up a short text by chance, and in a smooth picture the bits 2 and 3 a long one.
  const AT_START = 8, ANYWHERE = 16, READABLE = .7, VARIED = 5, SMOOTH = 3;
  const SHOWN = 4;
  const latin = new TextDecoder('latin1');

  function filesIn(output, kind, { end, found = [], before, stored = [], thumbnail }) {
    const known = new Set([0, before && before.from + (before.at ?? 0), thumbnail?.at, ...found.filter((one) => one.kind !== 'comment').map((one) => end + (one.at ?? 0)), ...stored.map(({ at }) => at)]);
    return JSON.parse(latin.decode(output))
      .filter(({ name, offset, size, confidence }) => Object.hasOwn(KINDS, name) && confidence >= SURE && size > 0 && !known.has(offset) && !(name === 'jpeg' && (WITH_COPIES.includes(kind) || (kind === 'jpg' && !(end && offset >= end)))))
      .map(({ name, offset, size }) => ({ kind: KINDS[name], at: offset, size }));
  }

  function reads(text, atStart, bits) {
    if (text.length < (atStart && bits < SMOOTH ? AT_START : ANYWHERE) || new Set(text).size < VARIED) return false;
    if (text.match(/[a-z\d ]/gi)?.length / text.length >= READABLE) return bits < SMOOTH || /[a-z]{2,}[,.]? [a-z]{2,}/i.test(text);
    return false;
  }

  function bitsIn(output) {
    const seen = new Set(), out = [];
    for (const line of latin.decode(output).split('\n').filter(Boolean)) {
      const [where, found, offset, name, start, first] = line.split('\t'), text = atob(start), channel = Math.max(0, 'rgba'.indexOf(where.split(',')[1][0]));
      const readable = reads(text, offset === '0', Number(where[1]));
      if (found === 'text' ? !readable || seen.has(text) : found === 'zlib' && Number(name) < ANYWHERE) continue;
      seen.add(text);
      out.push({ kind: { text: 'text', zlib: 'data', openstego: 'openstego' }[found] ?? name, where, channel, text: found === 'openstego' || readable ? text : '', at: Number(offset), first: atob(first) });
    }
    return out.slice(0, SHOWN);
  }

  // Of a picture with 16 bits a channel, zsteg saw other bytes than the pixels here hold.
  function partOf(bytes, { kind, at, first }) {
    if ([...first].some((letter, i) => letter.charCodeAt(0) !== bytes[i])) return null;
    const end = kind === 'text' ? bytes.findIndex((byte, i) => i >= at && !(byte > 31 && byte < 127) && ![9, 10, 13].includes(byte)) : -1;
    return bytes.slice(at, end < 0 ? bytes.length : end);
  }

  function create({ api, bytesOf, foundOf, pixels, isOpen }) {
    let turn = Promise.resolve(), running = null;

    function layout(bytes, end, kind) {
      const started = performance.now(), { length } = bytes, worker = new Worker('layout.js'), answers = Object.fromEntries(['layout', 'rows', 'strings', 'bytes'].map((name) => [name, Promise.withResolvers()]));
      const fail = (why) => { answers.bytes.resolve(null); for (const { resolve } of Object.values(answers)) resolve(why); };
      const late = setTimeout(() => fail({ failed: true, slow: true }), LAYOUT_MS);
      worker.onerror = () => fail({ failed: true });
      worker.onmessage = ({ data: { name, found } }) => {
        if (name !== 'bytes' && !found.off) api.took(name, performance.now() - started, found.list?.length ?? length);
        answers[name].resolve(found);
      };
      worker.postMessage({ bytes: bytes.buffer, end, kind }, [bytes.buffer]);
      answers.bytes.promise.then(() => { clearTimeout(late); worker.terminate(); });
      return Object.fromEntries(Object.entries(answers).map(([name, { promise }]) => [name, promise]));
    }

    async function start(t, tool, { kind, bytes, input, signal }) {
      const { program, packed, ms, most, args } = TOOLS[tool], name = kind ? `picture.${kind}` : 'picture';
      if (signal?.aborted) return { failed: true };
      const [module, files] = await Promise.all([api.tool(program), packed ? api.tool(packed) : null]);
      if (!isOpen(t) || signal?.aborted) return { failed: true };
      if (input) bytes = await bytesOf(t);
      if (!bytes || !isOpen(t) || signal?.aborted) return { failed: true };
      const started = performance.now(), worker = new Worker('box.js'), { promise, resolve } = Promise.withResolvers();
      running = { t, end: () => resolve({ failed: true }) };
      const late = setTimeout(() => resolve({ failed: true, slow: true }), ms);
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = () => resolve({ failed: true });
      signal?.addEventListener('abort', running.end);
      try {
        const transfers = [module.buffer, bytes.buffer];
        if (input) transfers.push(input.buffer);
        worker.postMessage({ program: module, packed: files, name, bytes, args: args(name), most, input }, transfers);
        const answer = await promise;
        if (!answer.failed && !input) api.took(tool, performance.now() - started, answer.output.length);
        return answer;
      } finally {
        clearTimeout(late);
        signal?.removeEventListener('abort', running.end);
        worker.terminate();
        running = null;
      }
    }
    // One at a time, because each can take 1 GB.
    function run(...what) {
      const answer = turn.then(() => (isOpen(what[0]) ? start(...what) : { failed: true })).catch(() => ({ failed: true }));
      turn = answer.then(() => {});
      return answer;
    }

    async function look(t, kind, bytes, check, faint) {
      let all = bytes;
      const use = async (tool, read, cut) => {
        const whole = all ?? await bytesOf(t), given = whole && cut ? await cut(kind, whole).catch(() => null) : whole;
        all = null;
        if (!given) return { failed: true };
        const { output, bytes: back, failed, slow } = await run(t, tool, { kind, bytes: given });
        all = back;
        return failed ? { failed, slow } : { list: read(output) };
      };
      await check('files', () => use('files', (output) => filesIn(output, kind, t.carried)));
      if (!isOpen(t)) return;
      const withBits = WITH_BITS.includes(kind);
      await Promise.all([faint(withBits ? null : all), check('bits', async () => (withBits ? use('bits', bitsIn, window.forensicsFirstRows) : { list: [], none: true }))]);
    }

    async function extract(t, input, signal) {
      const started = performance.now();
      const clear = () => { if (input.byteLength) input.fill(0); };
      signal.addEventListener('abort', clear);
      const { output, slow, flooded } = await run(t, 'extract', { input, signal });
      signal.removeEventListener('abort', clear);
      clear();
      api.took('extract', performance.now() - started, output?.length ?? 0);
      return { output, slow, flooded };
    }

    async function lowBits(t, what) {
      const { data, width, height } = await pixels(t, true, 0);
      if (!data) return null;
      const worker = window.forensicsWorker.open('low-bits.js', async () => [{ pixels: data.buffer, width, height }, [data.buffer]], () => worker.end()), taken = await worker.ask({ where: what.where });
      worker.end();
      return taken && partOf(taken, what);
    }

    async function save(t, what) {
      if (!what.where) return api.save(t.token, what);
      const bytes = await lowBits(t, what);
      return bytes?.length ? api.save(t.token, { kind: what.kind, bytes }) : null;
    }

    // The bytes of something that was found, to look into, or null. Like save, it takes what a finding says of it.
    const take = async (t, what) => (what.bytes ? what.bytes.slice() : what.where ? lowBits(t, what) : foundOf(t, what));

    return { layout, look, extract, save, take, close: (t) => { if (running?.t === t) running.end(); } };
  }

  window.forensicsBytes = { create, filesIn, bitsIn, partOf };
})();
