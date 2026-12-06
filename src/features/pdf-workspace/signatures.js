// SPDX-License-Identifier: AGPL-3.0-or-later
// The signatures a person keeps on this PC, in one file of the user-data folder: each has a name and a picture (a PNG as base64), and one is
// the default. For a typed signature the text and the handwriting are kept so it can be edited. No Electron in here.
const crypto = require('crypto');
const fs = require('fs');

const { isPng } = require('./ops');

const MAX_SAVED = 10;
const MAX_LENGTH = 600000;
const MAX_NAME = 40;
const MAX_TEXT = 60;
const KINDS = ['type', 'draw', 'picture'];

const isPicture = (v) => isPng(v, MAX_LENGTH);
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);
const isLabel = (v, max) => typeof v === 'string' && v.length <= max && !v.includes('\0');

function clean(raw) {
  if (!raw || !isId(raw.id) || !isPicture(raw.png)) return null;
  const made = { id: raw.id, name: isLabel(raw.name, MAX_NAME) ? raw.name.trim() : '', png: raw.png };
  if (KINDS.includes(raw.kind)) made.kind = raw.kind;
  if (made.kind === 'type' && isLabel(raw.text, MAX_TEXT) && isLabel(raw.face, MAX_NAME)) Object.assign(made, { text: raw.text, face: raw.face });
  return made;
}

function createSignatures(file) {
  const read = () => {
    try {
      const { signatures, default: chosen } = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = Array.isArray(signatures) ? signatures.map(clean).filter(Boolean).slice(0, MAX_SAVED) : [];
      return { signatures: list, default: list.some((s) => s.id === chosen) ? chosen : list[0]?.id ?? null };
    } catch {
      return { signatures: [], default: null };
    }
  };
  const write = (state) => {
    fs.writeFileSync(file, JSON.stringify(state));
    return state;
  };
  const named = (made, count) => ({ ...made, name: made.name || (made.text ? made.text.slice(0, MAX_NAME) : `Signature ${count + 1}`) });

  // A record with the id of one that is kept replaces it where it stands; any other is added at the end. The first one kept is the default.
  const save = (record) => {
    const state = read();
    const made = clean({ ...record, id: isId(record?.id) ? record.id : crypto.randomBytes(8).toString('hex') });
    if (!made) throw new Error('This is not a picture of a signature');
    const at = state.signatures.findIndex((s) => s.id === made.id);
    if (at >= 0) state.signatures[at] = named({ ...made, name: made.name || state.signatures[at].name }, at);
    else if (state.signatures.length >= MAX_SAVED) throw new Error('Ten signatures can be kept. Delete one to add another.');
    else state.signatures.push(named(made, state.signatures.length));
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
