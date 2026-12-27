// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that runs one WebAssembly program on files in memory that it can only read, and lets it reach no real file, network or program.
(() => {
  const SUCCESS = 0, BAD_FILE = 8, IS_FOLDER = 31, MISSING = 44, UNKNOWN = 52, READ_ONLY = 69, NOT_SEEKABLE = 70;
  const TERMINAL = 2, FOLDER = 3, FILE = 4;
  const CREATE = 1, EMPTY = 8;
  const ROOT = 3, RANDOM = 65536;
  const text = new TextDecoder(), bytesOf = (words) => new TextEncoder().encode(words);

  class Ended extends Error {}
  class Flooded extends Error {}

  function unpack(all) {
    const start = 4 + new DataView(all.buffer, all.byteOffset).getUint32(0, true), files = new Map();
    let at = start;
    for (const [path, size] of JSON.parse(text.decode(all.subarray(4, start)))) {
      files.set(path, all.subarray(at, at + size));
      at += size;
    }
    return files;
  }

  function plain(path) {
    const parts = [];
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  }

  function run(program, args, files, most, input) {
    const nodes = new Map([['', { kind: FOLDER }]]);
    for (const [path, data] of files) {
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) nodes.set(parts.slice(0, i).join('/'), { kind: FOLDER });
      nodes.set(path, { kind: FILE, data });
    }
    const open = [{ kind: TERMINAL }, { kind: TERMINAL }, { kind: TERMINAL }, { kind: FOLDER, path: '' }], printed = [];
    if (input) open[0] = { kind: FILE, data: input, at: 0 };
    let memory, size = 0;
    const view = () => new DataView(memory.buffer), bytes = () => new Uint8Array(memory.buffer);
    const set32 = (at, value) => { view().setUint32(at, value, true); return SUCCESS; };
    const set64 = (at, value) => { view().setBigUint64(at, BigInt(value), true); return SUCCESS; };
    const nodeAt = (folder, at, length) => {
      const path = text.decode(bytes().slice(at, at + length)), whole = plain(path.startsWith('/') ? path : `${open[folder]?.path ?? ''}/${path}`);
      return { path: whole, node: nodes.get(whole) };
    };
    const parts = (at, count) => Array.from({ length: count }, (_, i) => [view().getUint32(at + i * 8, true), view().getUint32(at + i * 8 + 4, true)]);
    const list = (words) => ({
      sizes: (count, length) => { set32(count, words.length); return set32(length, words.reduce((sum, word) => sum + word.length, 0)); },
      get: (places, at) => { for (const [i, word] of words.entries()) { set32(places + i * 4, at); bytes().set(word, at); at += word.length; } return SUCCESS; },
    });
    const told = list(args.map((arg) => bytesOf(`${arg}\0`))), none = list([]);
    function describe(node, at) {
      bytes().fill(0, at, at + 64);
      view().setUint8(at + 16, node.kind);
      set64(at + 24, 1);
      return set64(at + 32, node.data?.length ?? 0);
    }
    function read(file, at, count, from) {
      let got = 0;
      for (const [to, length] of parts(at, count)) {
        const part = file.data.subarray(from + got, from + got + length);
        bytes().set(part, to);
        got += part.length;
        if (part.length < length) break;
      }
      return got;
    }
    const fileOf = (fd) => (open[fd]?.kind === FILE ? open[fd] : null);

    const calls = {
      args_sizes_get: told.sizes, args_get: told.get, environ_sizes_get: none.sizes, environ_get: none.get,
      clock_res_get: (_id, at) => set64(at, 1e6),
      clock_time_get: (id, _precision, at) => set64(at, Math.round((id ? performance.now() : Date.now()) * 1e6)),
      random_get: (at, length) => { for (let i = 0; i < length; i += RANDOM) crypto.getRandomValues(bytes().subarray(at + i, at + Math.min(length, i + RANDOM))); return SUCCESS; },
      proc_exit: (code) => { throw new Ended(String(code)); },
      sched_yield: () => SUCCESS,
      fd_close: (fd) => { if (!open[fd]) return BAD_FILE; open[fd] = null; return SUCCESS; },
      fd_fdstat_get: (fd, at) => {
        if (!open[fd]) return BAD_FILE;
        set64(at, open[fd].kind);
        set64(at + 8, 0xffffffffffffffffn);
        return set64(at + 16, 0xffffffffffffffffn);
      },
      fd_fdstat_set_flags: () => SUCCESS,
      fd_filestat_get: (fd, at) => (open[fd] ? describe(open[fd], at) : BAD_FILE),
      fd_prestat_get: (fd, at) => { if (fd !== ROOT) return BAD_FILE; set32(at, 0); return set32(at + 4, 1); },
      fd_prestat_dir_name: (_fd, at) => { bytes()[at] = 47; return SUCCESS; },
      fd_read: (fd, at, count, got) => {
        if (open[fd]?.kind === TERMINAL) return set32(got, 0);
        const file = fileOf(fd);
        if (!file) return open[fd] ? IS_FOLDER : BAD_FILE;
        const length = read(file, at, count, file.at);
        file.at += length;
        return set32(got, length);
      },
      fd_pread: (fd, at, count, from, got) => (fileOf(fd) ? set32(got, read(open[fd], at, count, Number(from))) : BAD_FILE),
      fd_seek: (fd, by, from, at) => {
        const file = fileOf(fd);
        if (!file) return open[fd] ? NOT_SEEKABLE : BAD_FILE;
        file.at = Math.max(0, Number(by) + [0, file.at, file.data.length][from]);
        return set64(at, file.at);
      },
      fd_tell: (fd, at) => (fileOf(fd) ? set64(at, open[fd].at) : BAD_FILE),
      fd_write: (fd, at, count, put) => {
        if (open[fd]?.kind !== TERMINAL) return open[fd] ? READ_ONLY : BAD_FILE;
        let length = 0;
        for (const [from, part] of parts(at, count)) {
          length += part;
          size += part;
          if (size > most) throw new Flooded('too much output');
          if (fd === 1) printed.push(bytes().slice(from, from + part));
        }
        return set32(put, length);
      },
      path_open: (folder, _follow, at, length, how, _rights, _inherited, _flags, opened) => {
        const { path, node } = nodeAt(folder, at, length);
        if (how & EMPTY || (how & CREATE && !node)) return READ_ONLY;
        if (!node) return MISSING;
        const free = open.indexOf(null), fd = free < 0 ? open.length : free;
        open[fd] = { ...node, path, at: 0 };
        return set32(opened, fd);
      },
      path_filestat_get: (folder, _follow, at, length, to) => { const { node } = nodeAt(folder, at, length); return node ? describe(node, to) : MISSING; },
    };
    const imports = {};
    for (const { module, name } of WebAssembly.Module.imports(program)) (imports[module] ??= {})[name] = calls[name] ?? (() => UNKNOWN);
    const { exports } = new WebAssembly.Instance(program, imports);
    memory = exports.memory;
    let code = 0;
    try { exports._start(); } catch (e) {
      if (!(e instanceof Ended)) throw e;
      code = Number(e.message);
    }
    const output = new Uint8Array(printed.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of printed) { output.set(part, at); at += part.length; }
    return { code, output };
  }

  self.onmessage = ({ data: { program, packed, name, bytes, args, most, input } }) => {
    let answer;
    try {
      const files = packed ? unpack(packed) : new Map();
      files.set(name, bytes);
      const { code, output } = run(new WebAssembly.Module(program), args, files, most, input);
      answer = code ? { failed: true, code } : { output };
    } catch (e) { answer = { failed: true, flooded: e instanceof Flooded }; } finally { input?.fill(0); }
    self.postMessage({ ...answer, bytes }, answer.output ? [bytes.buffer, answer.output.buffer] : [bytes.buffer]);
  };
})();
