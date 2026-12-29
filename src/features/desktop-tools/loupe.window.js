// SPDX-License-Identifier: AGPL-3.0-or-later
// The loupe that picks a colour from the screen. It is Chromium's own, which opens only for a page that has the focus, so a window of one pixel is there for as long.
const path = require('path');
const { createFloatingWindow } = require('#shared/electron/windows');
const log = require('#shared/node/log');

async function pickColour() {
  const startedAt = Date.now();
  const win = createFloatingWindow({ width: 1, height: 1, level: 'screen-saver', type: 'toolbar' });
  try {
    await win.loadFile(path.join(__dirname, 'ui', 'loupe.html'));
    win.setFocusable(true);
    win.setSkipTaskbar(true);
    win.show();
    log('loupe asked for after', log.took(startedAt));
    return await win.webContents.executeJavaScript('new EyeDropper().open().then((picked) => picked.sRGBHex, () => null)', true);
  } finally { win.destroy(); }
}

module.exports = { pickColour };
