// SPDX-License-Identifier: AGPL-3.0-or-later
// Windows Package Manager (winget) calls.
const log = require('#shared/node/log');

// A new Windows account has winget installed but not yet registered for it: the first call finds no program. Registering takes seconds.
const REGISTER = ['-NoProfile', '-NonInteractive', '-Command', 'Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe'];

// Runs winget. A code of -1 with ENOENT means winget itself could not be started, as opposed to a package that failed.
async function runWinget(run, args, options) {
  const missing = (r) => r.code === -1 && /ENOENT/.test(r.out);
  let r = await run('winget', args, options);
  if (missing(r)) {
    const started = Date.now();
    await run('powershell.exe', REGISTER, { timeout: 60000 });
    log('registered winget in', log.took(started));
    r = await run('winget', args, options);
  }
  if (missing(r)) throw new Error('Windows Package Manager (winget) is not available on this PC');
  return r;
}

module.exports = { runWinget };
