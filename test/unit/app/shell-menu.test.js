// SPDX-License-Identifier: AGPL-3.0-or-later
// The right-click menu: what is written to the registry (with a fake `reg`, nothing real is touched), reading the path Explorer passes,
// and gathering one selection's starts into a batch.   node test/unit/app/shell-menu.test.js
const fs = require('fs');
const path = require('path');
const { installShellMenu, removeShellMenu, convertPathsFromArgv, openPathsFromArgv, editPathsFromArgv, createBatcher } = require('../../../src/app/shell-menu');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir: tmpDir } = require('../../support/tmp');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readReg = (file) => fs.readFileSync(file).subarray(2).toString('utf16le');

(async () => {
  console.log('the path Explorer passes');
  const root = tmpDir('shell');
  const real = path.join(root, 'report.docx');
  fs.writeFileSync(real, 'x');
  expect('an existing file is taken', convertPathsFromArgv(['Pomelo.exe', `--convert=${real}`]).join() === real);
  expect('a folder is taken too', convertPathsFromArgv(['Pomelo.exe', `--convert=${root}`]).join() === root);
  expect('it does not matter where Electron put the switch', convertPathsFromArgv(['electron.exe', '--allow-file-access-from-files', `--convert=${real}`, 'C:/app']).join() === real);
  expect('a path that does not exist is ignored', convertPathsFromArgv(['Pomelo.exe', `--convert=${path.join(root, 'nope.docx')}`]).length === 0);
  expect('a relative path is ignored', convertPathsFromArgv(['Pomelo.exe', '--convert=report.docx']).length === 0);
  expect('an empty path is ignored', convertPathsFromArgv(['Pomelo.exe', '--convert=']).length === 0);
  expect('an ordinary start has nothing to convert', convertPathsFromArgv(['Pomelo.exe', '--hidden']).length === 0);

  console.log('the file --open names');
  const pdf = path.join(root, 'a b.pdf');
  expect('an absolute path is taken as it is', openPathsFromArgv(['Pomelo.exe', `--open=${pdf}`], 'C:\\elsewhere').join() === pdf);
  expect('a relative path starts from the folder of the start', openPathsFromArgv(['Pomelo.exe', '--open=a b.pdf'], root).join() === pdf);
  expect('a path that does not exist is still returned, so the window can say so', openPathsFromArgv(['Pomelo.exe', `--open=${path.join(root, 'nope.pdf')}`], root).length === 1);
  expect('it does not matter where Electron put the switch', openPathsFromArgv(['electron.exe', '--allow-file-access-from-files', `--open=${pdf}`, 'C:/app'], root).join() === pdf);
  expect('an empty path or no switch gives nothing', openPathsFromArgv(['Pomelo.exe', '--open='], root).length === 0 && openPathsFromArgv(['Pomelo.exe', '--hidden'], root).length === 0);

  console.log('the file --edit names');
  const png = path.join(root, 'a b.png');
  expect('an absolute path is taken as it is', editPathsFromArgv(['Pomelo.exe', `--edit=${png}`], 'C:\\elsewhere').join() === png);
  expect('a relative path starts from the folder of the start', editPathsFromArgv(['Pomelo.exe', '--edit=a b.png'], root).join() === png);
  expect('an empty path or no switch gives nothing', editPathsFromArgv(['Pomelo.exe', '--edit='], root).length === 0 && editPathsFromArgv(['Pomelo.exe', `--open=${png}`], root).length === 0);
  expect('--edit is not read as --open', openPathsFromArgv(['Pomelo.exe', `--edit=${png}`], root).length === 0);

  console.log('one selection, several starts');
  const batches = [];
  const batcher = createBatcher(40, (b) => batches.push(b));
  batcher.add(['b.txt']); await sleep(10); batcher.add(['a.txt']); await sleep(10); batcher.add(['b.txt']);
  expect('nothing is handed over while files keep arriving', batches.length === 0);
  await sleep(90);
  expect('they arrive as one sorted batch without repeats', batches.length === 1 && batches[0].join() === 'a.txt,b.txt', JSON.stringify(batches));
  batcher.add(['c.txt']); await sleep(90);
  expect('the next selection is a batch of its own', batches.length === 2 && batches[1].join() === 'c.txt');

  console.log('the registry entries');
  const exe = 'C:\\Users\\Zoë\\AppData\\Local\\Programs\\Pomelo\\Pomelo.exe';
  const calls = [];
  let written = '';
  let mark = '';
  // reg.exe answers in the code page of the console, where an accented letter is another byte or a question mark.
  const run = (known, change = (kept) => kept) => async (cmd, args) => {
    calls.push(args[0]);
    if (args[0] === 'query') return known ? { code: 0, out: `    PomeloMenu    REG_SZ    ${change(mark).replace(/[^\x20-\x7e]/g, '?')}\r\n` } : { code: 1, out: '' };
    written = readReg(args[1]);
    return { code: 0, out: '' };
  };
  const menu = { exe, version: '0.2.0', exts: ['docx', 'png'], editExts: ['png'] };
  const wrote = await installShellMenu({ ...menu, run: run(false) });
  expect('a first start writes the entries', wrote === true && calls.join() === 'query,import', calls.join());
  mark = /"PomeloMenu"="(.*)"/.exec(written)[1].replace(/\\(.)/g, '$1');
  expect('for each format, under the file association of that format', written.includes('[HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\.docx\\shell\\Pomelo]') && written.includes('SystemFileAssociations\\.png\\shell\\Pomelo]'));
  expect('and for folders', written.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\Pomelo]'));
  expect('with the text of the menu entry', written.includes('@="Convert with Pomelo"'));
  expect('the command passes the selected file and keeps the quotes and an accented user name', written.includes('@="\\"C:\\\\Users\\\\Zoë\\\\AppData\\\\Local\\\\Programs\\\\Pomelo\\\\Pomelo.exe\\" \\"--convert=%1\\""'), written.split('\r\n').find((l) => l.includes('--convert')));
  expect('the file starts with the registry header', written.startsWith('Windows Registry Editor Version 5.00'));
  const openKey = (ext, name) => `[HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\.${ext}\\shell\\${name}]`;
  expect('PDFs alone get Open in Pomelo, which starts the same program with --open', written.includes(openKey('pdf', 'PomeloOpen')) && written.includes('@="Open in Pomelo"') && written.includes('--open=%1') && !written.includes(openKey('docx', 'PomeloOpen')) && !written.includes('Directory\\shell\\PomeloOpen'));
  expect('pictures alone get Edit in Pomelo, which starts the same program with --edit', written.includes(openKey('png', 'PomeloEdit')) && written.includes('@="Edit in Pomelo"') && written.includes('--edit=%1') && !written.includes(openKey('docx', 'PomeloEdit')) && !written.includes('Directory\\shell\\PomeloEdit'));
  calls.length = 0;
  const again = await installShellMenu({ ...menu, run: run(true) });
  expect('a start that finds them already there writes nothing, whatever letters the path has', again === false && calls.join() === 'query', calls.join());
  calls.length = 0;
  const before = await installShellMenu({ ...menu, run: run(true, (kept) => kept.replace('|edit', '')) });
  expect('a menu written before the Edit entry existed is written again, even for the same version', before === true && calls.join() === 'query,import');
  calls.length = 0;
  const newer = await installShellMenu({ ...menu, version: '0.3.0', run: run(true) });
  expect('a new version writes them again', newer === true && calls.join() === 'query,import');
  calls.length = 0;
  const moved = await installShellMenu({ ...menu, exe: exe.replace('Zoë', 'Zoé'), run: run(true) });
  expect('and so does another place, even when only an accent is different', moved === true && calls.join() === 'query,import');
  calls.length = 0;
  await installShellMenu({ exe: 'C:\\electron\\electron.exe', launch: ['C:\\src\\pomelo'], version: '0.2.0', exts: ['docx'], editExts: [], run: run(false) });
  expect('run from source, the command carries the app folder', written.includes('@="\\"C:\\\\electron\\\\electron.exe\\" \\"C:\\\\src\\\\pomelo\\" \\"--convert=%1\\""'), written.split('\r\n').find((l) => l.includes('--convert')));
  calls.length = 0;
  await removeShellMenu({ exts: ['docx', 'png'], run: run(true) });
  expect('removing deletes every key it wrote', written.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\.docx\\shell\\Pomelo]') && written.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\Pomelo]') && written.includes(`[-${openKey('pdf', 'PomeloOpen').slice(1)}`) && written.includes(`[-${openKey('png', 'PomeloEdit').slice(1)}`) && !written.includes('--convert'));

  finish();
})().catch((e) => { console.error(e); finish(1); });
