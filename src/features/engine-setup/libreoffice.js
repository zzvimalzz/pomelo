// SPDX-License-Identifier: AGPL-3.0-or-later
// LibreOffice: the pack Pomelo publishes (tools/build-libreoffice-pack.ps1), unpacked into root/libreoffice. No installation,
// so no administrator permission, no shortcuts and no registry entries; removing it is deleting the folder.
const fs = require('fs');
const path = require('path');
const { PACKS } = require('./packs');
const { fetchZip } = require('./fetch-zip');
const { replaceFolder } = require('./replace-folder');
const { renameReliably, withTempDir } = require('#shared/node/fs');
const log = require('#shared/node/log');
const { profileUrl } = require('#shared/node/paths');

// The first conversion with a new profile builds the profile and makes Windows scan LibreOffice's files, which takes a minute on a PC
// that has never run it. Converting a small file here, with the first profile a conversion will use, moves that wait into the install
// the user is already waiting for. (--terminate_after_init leaves most of it undone.) A failure only costs the user that wait later.
async function warmUp({ run, root, soffice }) {
  const started = Date.now();
  try {
    await withTempDir(async (work) => {
      const sample = path.join(work, 'warm-up.txt');
      fs.writeFileSync(sample, 'Pomelo\n');
      const r = await run(soffice, [`-env:UserInstallation=${profileUrl(1, root)}`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', work, sample], { timeout: 180000 });
      if (r.code !== 0) log('LibreOffice warm-up ended with code', r.code);
    });
  } catch (e) { log('LibreOffice warm-up failed:', e.message); }
  log('LibreOffice prepared in', log.took(started));
}

async function installLibreOffice(deps) {
  const { run, root, folder, note } = deps;
  const { zip, program } = PACKS.soffice;
  const unpacked = await fetchZip(deps, zip, 'LibreOffice', 0.7);
  if (!fs.existsSync(path.join(unpacked, program))) throw new Error('The LibreOffice download does not hold LibreOffice');
  await replaceFolder(deps, async () => {
    await renameReliably(unpacked, folder);
    note('Preparing LibreOffice…', 0.9);
    await warmUp({ run, root, soffice: path.join(folder, program) });
  });
}

module.exports = { installLibreOffice };
