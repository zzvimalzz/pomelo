// SPDX-License-Identifier: AGPL-3.0-or-later
// What a window tells the user when a file cannot be read or saved.
const NOT_ALLOWED = "Windows won't let Pomelo read this file.";
const CANNOT_READ = { ENOENT: 'The file is no longer there.', ENOTFILE: 'This is not a file.', EACCES: NOT_ALLOWED, EPERM: NOT_ALLOWED, EBUSY: NOT_ALLOWED };

const whyNotRead = (error) => CANNOT_READ[error.code] || 'The file could not be read.';

// By the `stop` of replaceFile in shared/node/fs.js.
const WHY_NOT_SAVED = {
  locked: ({ name }) => `${name} is open in another program. Close it there, or save a copy.`,
  'read-only': ({ name }) => `${name} is read-only. Save a copy instead.`,
  'no-space': ({ name, drive }) => `There is not enough free space on ${drive} to save ${name}.`,
};

module.exports = { whyNotRead, WHY_NOT_SAVED };
