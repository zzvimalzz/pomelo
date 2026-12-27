// SPDX-License-Identifier: AGPL-3.0-or-later
// What something that was found is called when it is saved. The name of a hidden file is hostile input: it leads to no folder, and a program gets
// an ending that does not start it.
const { badName } = require('#shared/core/text');

// When the name of its kind is not the ending Windows knows.
const ENDINGS = { gzip: 'gz', bzip2: 'bz2', sqlite: 'db', tiff: 'tif', program: 'bin', data: 'bin', text: 'txt', video: 'mp4' };
const RUNS = /\.(exe|com|scr|pif|cpl|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|msc|lnk|url|reg|jar|scf|inf|chm|application|appref-ms)$/i;
// What a file name cannot hold, and the characters that turn the letters after them round.
const UNFIT = /[\p{Cc}<>:"|?*\u202a-\u202e\u2066-\u2069]/gu;

// base: the name of the picture without its ending. label: what tells the file from the picture. name: its own, if it has one.
function savedName(base, { kind, label, name = '' }) {
  const own = name.split(/[\\/]/).at(-1).replace(UNFIT, '_').replace(/[. ]+$/, '');
  if (badName(own)) return `${base} (${label}).${ENDINGS[kind] ?? kind}`;
  return kind === 'program' || RUNS.test(own) ? `${own}.bin` : own;
}

module.exports = { savedName };
