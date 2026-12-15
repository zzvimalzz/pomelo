// SPDX-License-Identifier: AGPL-3.0-or-later
// Makes a PNG smaller without changing a pixel, with oxipng (see lib/oxipng.js). Needs native/bin/oxipng.exe.
const fs = require('fs');
const path = require('path');
const { uniquePath } = require('../../engine-kit/outputs');
const { optimisePng } = require('../../lib/oxipng');
const { inApp } = require('#shared/node/paths');

module.exports = {
  name: 'oxipng',
  detect: () => {
    const exe = inApp('native', 'bin', 'oxipng.exe');
    return { oxipng: fs.existsSync(exe) ? exe : null };
  },
  supports: (from, to, engines) => from === 'png' && to === 'compress' && !!engines.oxipng,
  async run({ src, dir, base, engines }) {
    const out = uniquePath(dir, base, path.extname(src).slice(1));
    await optimisePng(engines.oxipng, src, out);
    return [out];
  },
};
