// SPDX-License-Identifier: AGPL-3.0-or-later
// The signatures a person keeps on this PC, in one file of the user-data folder: each has a name that no other has and a picture (a PNG
// as base64), and one is the default. For a typed signature the text and the handwriting are kept so it can be edited. No Electron in here.
const crypto = require('crypto');

const { isPng } = require('./ops');
const { readJson, writeWhole } = require('#shared/node/fs');

const MAX_SAVED = 10;
const MAX_LENGTH = 600000;
const MAX_NAME = 40;
const MAX_TEXT = 60;
const KINDS = ['type', 'draw', 'picture'];

const isPicture = (v) => isPng(v, MAX_LENGTH);
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);
const hasControl = (v) => [...v].some((c) => c.charCodeAt(0) < 32);
const isLabel = (v, max) => typeof v === 'string' && v.length <= max && !hasControl(v);
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const taken = (signatures, name, except) => signatures.some((s) => s.id !== except && sameName(s.name, name));

// The first "Signature 1", "Signature 2" … that no kept signature has.
function nextName(signatures) {
  for (let n = 1; ; n++) if (!taken(signatures, `Signature ${n}`)) return `Signature ${n}`;
}

function clean(raw) {
  if (!raw || !isId(raw.id) || !isPicture(raw.png)) return null;
  const made = { id: raw.id, name: isLabel(raw.name, MAX_NAME) ? raw.name.trim() : '', png: raw.png };
  if (KINDS.includes(raw.kind)) made.kind = raw.kind;
  if (made.kind === 'type' && isLabel(raw.text, MAX_TEXT) && isLabel(raw.face, MAX_NAME)) Object.assign(made, { text: raw.text, face: raw.face });
  return made;
}

// The sentence that says what is wrong with a name a person typed, or '' when it can be used.
function problemWith(name, signatures, except) {
  if (name.length > MAX_NAME) return `A name can have at most ${MAX_NAME} characters`;
  if (hasControl(name)) return 'That name has characters that cannot be used';
  if (taken(signatures, name, except)) return `Another signature is already called "${name}"`;
  return '';
}

function createSignatures(file) {
  // A file from an earlier version, or one edited by hand, may hold a name that is empty or used twice: the later one gets a new name.
  const read = () => {
    let stored;
    try { stored = readJson(file); } catch { throw new Error('Your saved signatures cannot be read right now. Try again'); }
    const { signatures, default: chosen } = stored;
    const list = Array.isArray(signatures) ? signatures.map(clean).filter(Boolean).slice(0, MAX_SAVED) : [];
    const named = [];
    const unnamed = [];
    for (const s of list) (s.name && !taken(named, s.name, s.id) ? named : unnamed).push(s);
    for (const s of unnamed) { s.name = nextName(named); named.push(s); }
    return { signatures: list, default: list.some((s) => s.id === chosen) ? chosen : list[0]?.id ?? null };
  };
  const write = (state) => {
    writeWhole(file, JSON.stringify(state));
    return state;
  };

  // A record with the id of one that is kept replaces it where it stands; any other is added at the end. The first one kept is the default.
  // A record with no name keeps the name it had, or gets the next "Signature N".
  const save = (record) => {
    const state = read();
    const id = isId(record?.id) ? record.id : crypto.randomBytes(8).toString('hex');
    const made = clean({ ...record, id, name: '' });
    if (!made) throw new Error('This is not a picture of a signature');
    const at = state.signatures.findIndex((s) => s.id === id);
    const wanted = typeof record.name === 'string' ? record.name.trim() : '';
    const problem = wanted && problemWith(wanted, state.signatures, id);
    if (problem) throw new Error(problem);
    if (at < 0 && state.signatures.length >= MAX_SAVED) throw new Error('Ten signatures can be kept. Delete one to add another.');
    made.name = wanted || state.signatures[at]?.name || nextName(state.signatures);
    if (at >= 0) state.signatures[at] = made;
    else state.signatures.push(made);
    if (!state.default) state.default = state.signatures[0].id;
    return write(state);
  };
  const remove = (id) => {
    const state = read();
    state.signatures = state.signatures.filter((s) => s.id !== id);
    if (!state.signatures.some((s) => s.id === state.default)) state.default = state.signatures[0]?.id ?? null;
    return write(state);
  };
  const order = (ids) => {
    const state = read();
    const same = Array.isArray(ids) && ids.length === state.signatures.length && new Set(ids).size === ids.length && ids.every((id) => state.signatures.some((s) => s.id === id));
    if (!same) throw new Error('These are not the signatures that are kept');
    state.signatures = ids.map((id) => state.signatures.find((s) => s.id === id));
    return write(state);
  };
  const makeDefault = (id) => {
    const state = read();
    if (!state.signatures.some((s) => s.id === id)) throw new Error('This signature is not kept');
    state.default = id;
    return write(state);
  };
  return { state: read, save, remove, order, makeDefault };
}

module.exports = { createSignatures };
