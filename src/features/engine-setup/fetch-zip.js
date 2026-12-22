// SPDX-License-Identifier: AGPL-3.0-or-later
// Gets one of the pinned zip files of packs.js, from GitHub or from the folder Setup carries them in, checks its size and
// SHA-256, and unpacks it with Windows' tar.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { githubUrl } = require('#shared/node/download');
const log = require('#shared/node/log');
const { SYSTEM32 } = require('#shared/node/paths');
const { lastMeaningfulLine } = require('#shared/node/process');

const TAR = path.join(SYSTEM32, 'tar.exe');
const mb = (bytes) => Math.round(bytes / 1048576);
const duration = (seconds) => (seconds > 90 ? `${Math.round(seconds / 60)} min` : `${seconds} s`);

// Setup's copy is checked after copying, so that what is checked is what gets unpacked.
async function copyFromSetup(from, { url, size, sha256 }, target, what) {
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await fs.promises.copyFile(path.join(from, path.basename(url)), target);
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
    if (fs.statSync(target).size !== size || hash.digest('hex') !== sha256) throw new Error('wrong size or SHA-256');
  } catch (e) {
    log(`could not use Setup's copy of ${what}:`, e.code || e.message);
    throw new Error(`Setup's copy of ${what} is missing or damaged. Download the installer again`, { cause: e });
  }
}

// zip = { url, sha256, size }. work is an empty folder for this install. `what` names the download in the progress text and
// `share` is how much of the install's progress bar it covers. from: the folder Setup unpacked its zips to; when given, the
// zip is taken from there and nothing is ever downloaded. Resolves with the folder the zip was unpacked into.
async function fetchZip({ run, download, note, work, from }, zip, what, share) {
  const started = Date.now();
  let shown = 0;
  const onProgress = ({ received, total, fraction }) => {
    const now = Date.now();
    if (now - shown < 500 && fraction < 1) return;
    shown = now;
    const left = fraction > 0.02 ? Math.round(((now - started) / 1000) * (1 - fraction) / fraction) : null;
    note(`Downloading ${what}: ${mb(received)} of ${mb(total)} MB${left ? `, ${duration(left)} left` : ''}`, share * fraction);
  };
  const dir = path.join(work, 'zip');
  const name = 'download.zip';
  if (typeof from === 'string') {
    note(`Checking ${what}…`, 0);
    await copyFromSetup(from, zip, path.join(dir, name), what);
    log(`copied ${what} from Setup, ${mb(zip.size)} MB, in`, log.took(started));
  } else {
    note(`Downloading ${what}…`, 0);
    try {
      await download({ ...zip, dir, name, allowed: githubUrl, onProgress });
    } catch (e) {
      const reason = ['fetch failed', 'terminated'].includes(e.message) ? 'check your internet connection and try again' : e.message;
      throw new Error(`Could not download ${what}: ${reason}`, { cause: e });
    }
    log(`downloaded ${what}, ${mb(zip.size)} MB, in`, log.took(started));
  }

  const unpacking = Date.now();
  const unpacked = path.join(work, 'unpacked');
  fs.mkdirSync(unpacked);
  note(`Unpacking ${what}…`, share);
  // tar.exe cannot open a path with characters outside the system's code page, which a user name can have, so it gets relative ones.
  const r = await run(TAR, ['-xf', path.join('zip', name), '-C', 'unpacked'], { cwd: work });
  if (r.code !== 0) throw new Error(`Could not unpack ${what}: ${lastMeaningfulLine(r.out)}`);
  log(`unpacked ${what} in`, log.took(unpacking));
  return unpacked;
}

module.exports = { fetchZip };
