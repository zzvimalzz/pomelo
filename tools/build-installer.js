// SPDX-License-Identifier: AGPL-3.0-or-later
// Compiles installer/pomelo.iss twice, from the one packaged app, into dist/installer/. Run `npm run package` first.
//   Pomelo-Update-x64.exe   the app only, for Pomelo's own updater
//   Pomelo-Setup-x64.exe    the app and the engine packs of packs.js, downloaded here and checked against their pins
//   npm run build:installer             the release build
//   npm run build:installer -- --fast   a test build in a fraction of the time
// Needs Inno Setup 6.3+ (https://jrsoftware.org/isinfo.php). Set ISCC to the path of ISCC.exe if it is somewhere unusual.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const pkg = require('../package.json');
const { PACKS } = require('../src/features/engine-setup/packs');
const { download, githubUrl } = require('../src/shared/node/download');
const { withTempDir } = require('../src/shared/node/fs');

const root = path.join(__dirname, '..');
const env = process.env;
const iscc = [
  env.ISCC,
  env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Inno Setup 6', 'ISCC.exe'),
  env.ProgramFiles && path.join(env.ProgramFiles, 'Inno Setup 6', 'ISCC.exe'),
  env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe'),
].find((p) => p && fs.existsSync(p)) || 'iscc';

if (!fs.existsSync(path.join(root, 'dist', 'Pomelo-win32-x64', 'Pomelo.exe'))) { console.error('Nothing to install yet: run `npm run package` first.'); process.exit(1); }
const fast = process.argv.includes('--fast');             // quick local test build: lighter compression, a larger installer

function compile(...defines) {
  const args = [`/DAppVersion=${pkg.version}`, ...(fast ? ['/DFastBuild'] : []), ...defines, path.join(root, 'installer', 'pomelo.iss')];
  const r = spawnSync(iscc, args, { stdio: 'inherit' });
  if (r.error) throw new Error('Could not run Inno Setup (ISCC.exe). Install Inno Setup 6.3 or later, or set the ISCC environment variable.');
  if (r.status !== 0) throw new Error('Inno Setup failed');
}

// Each pack goes into a folder of its own, because the download helper empties the folder it is given, and is then moved up
// next to the others under the file name Pomelo looks for (the last part of its address).
async function stagePacks(dir) {
  for (const [id, { label, zip }] of Object.entries(PACKS)) {
    const name = path.basename(zip.url);
    console.log(`Downloading ${label}: ${name}, ${Math.round(zip.size / 1048576)} MB`);
    const file = await download({ ...zip, dir: path.join(dir, id), name, allowed: githubUrl });
    fs.renameSync(file, path.join(dir, name));
    fs.rmdirSync(path.join(dir, id));
  }
}

(async () => {
  compile('/DUpdateBuild');
  await withTempDir(async (dir) => {
    await stagePacks(dir);
    compile(`/DEngineZips=${dir}`);
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
