// SPDX-License-Identifier: AGPL-3.0-or-later
// Stopping everything Pomelo started: the helpers, the conversion process and every converter program. Used when the app quits
// and before an update takes over (app.exit does not run the will-quit handlers).
const { killAll } = require('#shared/node/process');

function stopAll(helper, converter, desktopTools) {
  helper?.stop();
  desktopTools?.stop();
  converter?.stop();
  killAll();
}

module.exports = { stopAll };
