// SPDX-License-Identifier: AGPL-3.0-or-later
// manifest.json in the engines folder: everything Pomelo itself added, so uninstalling never touches software the user installed.
//   { "winget": [{ "id": "...", "name": "..." }], "pyenv": true, "soffice": true, "packs": { "<pack id>": "<SHA-256>" } }
// The first three keys are fixed: the installer's uninstaller and older versions of Pomelo read them. packs holds the
// checksum of the zip each private copy came from, written only once that copy is in place.
const path = require('path');
const { readJson, writeWhole } = require('#shared/node/fs');

const EMPTY = () => ({ winget: [], pyenv: false, soffice: false });

function createManifest(root) {
  const file = path.join(root, 'manifest.json');

  const stored = () => ({ ...EMPTY(), ...readJson(file) });
  const read = () => { try { return stored(); } catch { return EMPTY(); } };
  const write = (m) => writeWhole(file, JSON.stringify(m, null, 2));
  const record = (id, sha256, flag) => {
    const m = stored();
    if (flag) m[flag] = true;
    write({ ...m, packs: { ...m.packs, [id]: sha256 } });
  };

  return { read, write, record };
}

module.exports = { createManifest };
