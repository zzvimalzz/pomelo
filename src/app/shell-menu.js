// SPDX-License-Identifier: AGPL-3.0-or-later
// "Convert with Pomelo" in Explorer's right-click menu, "Open in Pomelo" for PDFs and "Edit in Pomelo" for pictures. Registered for the current user only (no administrator rights), once for each
// format Pomelo reads and once for folders. Explorer starts `Pomelo.exe "--convert=<file>"` for every selected file, so the files
// of one selection arrive as several starts a moment apart and are gathered into one batch.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { runStatus } = require('#shared/node/process');
const { withTempFile } = require('#shared/node/fs');

const CLASSES = 'HKEY_CURRENT_USER\\Software\\Classes';
const keyOf = (ext, verb = 'Pomelo') => `${CLASSES}\\SystemFileAssociations\\.${ext}\\shell\\${verb}`;
const FOLDER_KEY = `${CLASSES}\\Directory\\shell\\Pomelo`;
const OPEN_KEY = keyOf('pdf', 'PomeloOpen');
const editKeyOf = (ext) => keyOf(ext, 'PomeloEdit');
const CONVERT = '--convert=';
const OPEN = '--open=';
const EDIT = '--edit=';
const regString =(s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function addLines(key, exe, command, mark, text = 'Convert with Pomelo') {
  return [
    `[${key}]`, `@=${regString(text)}`, `"Icon"=${regString(`"${exe}",0`)}`, `"PomeloMenu"=${regString(mark)}`, '',
    `[${key}\\command]`, `@=${regString(command)}`, '',
  ];
}

// .reg files are read as UTF-16 with a byte order mark, which keeps a user name with accents intact.
function importReg(lines, run) {
  const text = ['Windows Registry Editor Version 5.00', '', ...lines].join('\r\n');
  return withTempFile('reg', (file) => {
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    return run('reg', ['import', file], { timeout: 30000 });
  });
}

// Writes the entries unless they are already there for this version, this command and this list of formats. -> true when written.
// `launch` goes between the program and the switch: empty for the installed app, the app folder when Electron runs from source.
// The path is part of the switch (`--convert=<path>`) because Electron moves switches in front of other arguments when it passes a
// second start to the running Pomelo, which would separate `--convert` from the path after it.
async function installShellMenu({ exe, launch = [], version, exts, editExts, run = runStatus }) {
  const command = [...[exe, ...launch].map((part) => `"${part}"`), '"--convert=%1"'].join(' ');
  const open = command.replace(CONVERT, OPEN);
  const edit = command.replace(CONVERT, EDIT);
  // reg.exe answers in the console's code page, which has no room for every letter a path can hold: the mark is plain ASCII.
  const mark = `${version}|${crypto.createHash('sha256').update(command).digest('hex')}|${exts.length}|open|edit`;
  const current = await run('reg', ['query', FOLDER_KEY, '/v', 'PomeloMenu'], { timeout: 10000 });
  if (current.code === 0 && current.out.includes(mark)) return false;
  const lines = [...exts.flatMap((ext) => addLines(keyOf(ext), exe, command, mark)), ...addLines(FOLDER_KEY, exe, command, mark), ...addLines(OPEN_KEY, exe, open, mark, 'Open in Pomelo'),
    ...editExts.flatMap((ext) => addLines(editKeyOf(ext), exe, edit, mark, 'Edit in Pomelo'))];
  return (await importReg(lines, run)).code === 0;
}

async function removeShellMenu({ exts, run = runStatus }) {
  await importReg([...exts.flatMap((ext) => [`[-${keyOf(ext)}]`, `[-${editKeyOf(ext)}]`]), `[-${FOLDER_KEY}]`, `[-${OPEN_KEY}]`], run);
}

// The file or folder a `--convert=<path>` start was asked to convert: [] when there is none or it is not a path that exists.
function convertPathsFromArgv(argv) {
  const given = argv.find((a) => a.startsWith(CONVERT))?.slice(CONVERT.length);
  return given && path.isAbsolute(given) && fs.existsSync(given) ? [given] : [];
}

// The file a `--open=<path>` or `--edit=<path>` start was asked to show: [] when there is no such switch. A relative path is taken
// from `cwd`, the folder the start was made in.
const switchPaths = (name) => (argv, cwd) => {
  const given = argv.find((a) => a.startsWith(name))?.slice(name.length);
  return given ? [path.resolve(cwd, given)] : [];
};
const openPathsFromArgv = switchPaths(OPEN);
const editPathsFromArgv = switchPaths(EDIT);

// Gathers the paths added within `delayMs` of each other and hands them over once, sorted.
function createBatcher(delayMs, onBatch) {
  let paths = new Set();
  let timer = null;
  return {
    add(list) {
      for (const p of list) paths.add(p);
      clearTimeout(timer);
      timer = setTimeout(() => { const batch = [...paths].sort(); paths = new Set(); onBatch(batch); }, delayMs);
    },
  };
}

module.exports = { installShellMenu, removeShellMenu, convertPathsFromArgv, openPathsFromArgv, editPathsFromArgv, createBatcher };
