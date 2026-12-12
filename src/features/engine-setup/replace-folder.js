// SPDX-License-Identifier: AGPL-3.0-or-later
// Replaces a pack's folder so that the copy that works survives an install that fails or is cut off. It is set aside as
// <folder>.previous until the new one is in place; renaming that to <folder>.discard commits the new one.
const fs = require('fs');
const { removeDirReliably, renameReliably } = require('#shared/node/fs');

const previousOf = (folder) => `${folder}.previous`;
const wasCutOff = (folder) => fs.existsSync(previousOf(folder));

// Run before looking at a copy: a .previous left behind means the last install never committed, so it is the good one.
async function recoverFolder(folder, { inUse }) {
  await removeDirReliably(`${folder}.discard`);
  if (!wasCutOff(folder)) return;
  await removeDirReliably(folder);
  await renameReliably(previousOf(folder), folder).catch((e) => { throw new Error(inUse, { cause: e }); });
}

// build() fills `folder`; record() writes the manifest. Recording only after the commit means the manifest never claims a
// newer copy than the folder holds: if it fails, the next install just runs again.
async function replaceFolder({ folder, pack, record }, build) {
  const previous = previousOf(folder);
  const discard = `${folder}.discard`;
  const had = fs.existsSync(folder);
  if (had) await renameReliably(folder, previous).catch((e) => { throw new Error(pack.inUse, { cause: e }); });
  try {
    await build();
    if (had) await renameReliably(previous, discard);
  } catch (e) {
    await removeDirReliably(folder);
    if (had) await renameReliably(previous, folder);
    throw e;
  }
  record();
  await removeDirReliably(discard);
}

module.exports = { wasCutOff, recoverFolder, replaceFolder };
