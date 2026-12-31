// SPDX-License-Identifier: AGPL-3.0-or-later
// File helpers shared by every part of the app: temp paths that clean up after themselves, text decoding, folder sizes and removal,
// and replacing a file the way Windows allows.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SYSTEM32 } = require('./paths');
const { isRunning, runStatus } = require('./process');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const RUN_ID = 'a0404922af06c3bcb51ce919768e87f2eb352326a6aec8a0193d696c10ca2c02';

function tempPath(ext) {
  return path.join(os.tmpdir(), `pomelo-${RUN_ID.slice(0, 8)}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

// The virus scanner can hold a file that was just written for a moment. One that stays held is left: the work in it is done.
const discard = (target) => fs.promises.rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});

// Runs fn(file) with a fresh temp file path and deletes the file afterwards, whether or not fn created it or threw.
async function withTempFile(ext, fn) {
  const file = tempPath(ext);
  try { return await fn(file); } finally { await discard(file); }
}

// Runs fn(dir) with a fresh empty temp folder and deletes it afterwards.
async function withTempDir(fn) {
  const dir = tempPath('d');
  fs.mkdirSync(dir);
  try { return await fn(dir); } finally { await discard(dir); }
}

// A folder that stays until the caller removes it, for work that outlives one function call. The tag ends the name so
// sweepTempDirs can find the folders of one kind that an earlier run left behind.
function makeTempDir(tag) {
  const dir = tempPath(`${tag}.d`);
  fs.mkdirSync(dir);
  return dir;
}

function sweepTempDirs(tag, unwanted) {
  const prefix = `pomelo-${RUN_ID.slice(0, 8)}-`;
  const suffix = `.${tag}.d`;
  const root = os.tmpdir();
  let names;
  try { names = fs.readdirSync(root); } catch { return; }
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    const dir = path.join(root, name);
    const pid = Number.parseInt(name.slice(prefix.length), 10);
    try {
      if (unwanted(pid, Date.now() - fs.statSync(dir).mtimeMs)) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* in use, or gone already */ }
  }
}

// Text file -> string: handles UTF-8/UTF-16 BOMs, and falls back to Windows-1252 for legacy files.
const readText = (file) => decodeText(fs.readFileSync(file));

function decodeText(b, onlyStart = false) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.slice(2).toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, b.length - (b.length % 2))).swap16().toString('utf16le');
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.slice(3).toString('utf8');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: onlyStart }); } catch { return new TextDecoder('windows-1252').decode(b); }
}

// What a JSON file holds, or {} when there is none yet. A damaged one gives {} too, and a copy of it is kept as <name>.damaged. Throws when
// the file is there but cannot be read, so that it is not taken for empty and written over.
function readJson(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  try { return JSON.parse(text) ?? {}; } catch { fs.copyFileSync(file, `${file}.damaged`); return {}; }
}

// Writes a small file so that a crash or a power cut leaves the old text or the new one, never part of it. Without the flush Windows can
// put the new name on the disk before the text.
function writeWhole(file, text) {
  const temp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, text, { flush: true });
  fs.renameSync(temp, file);
}

function dirBytes(dir) {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      total += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
    }
  } catch { /* still being written */ }
  return total;
}

// Windows can hold a folder for a moment after it is emptied (the virus scanner, the search indexer), so remove it, check
// that it is really gone, and try again for a few seconds if not. Resolves whether it is gone.
// Not rmSync: a folder the size of LibreOffice's froze the app for most of a second on a fast disk.
const sweepLeftDirs = (tag) => sweepTempDirs(tag, (pid, age) => !isRunning(pid) || age > 24 * 3600 * 1000);
const dropOwnDirs = (tag) => sweepTempDirs(tag, (pid) => pid === process.pid);

async function removeDirReliably(dir) {
  for (let attempt = 0; attempt < 14; attempt++) {
    try { await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* try again below */ }
    if (!fs.existsSync(dir)) return true;
    await sleep(500);
  }
  return false;
}

// Windows refuses to move a folder while anything inside it is open, and the virus scanner opens files that have just been
// written, so a move straight after unpacking is tried again for a few seconds.
async function renameReliably(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { return fs.renameSync(from, to); } catch (e) { if (attempt === 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; }
    await sleep(500);
  }
}

// Which file a path is now, as far as Windows can say: the NTFS file index, the size and the time of the last change.
async function fileIdentity(file) {
  const st = await fs.promises.stat(file, { bigint: true });
  return { ino: String(st.ino), size: Number(st.size), mtimeMs: Number(st.mtimeMs) };
}

const sameFile = (a, b) => a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;

// Windows notes that a file was downloaded in a stream beside its bytes, which a newly written file does not have: Office would run the macros of a
// copy that it blocks in the original. Gives `written`, or every file in it when it is a folder, the note that `src` has, and keeps each file's date.
function keepDownloadMark(src, written) {
  let mark;
  try { mark = fs.readFileSync(`${src}:Zone.Identifier`); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  // Not readdirSync with `recursive`, which follows links: an archive can hold one that points back at its own folder.
  const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return filesIn(full);
    return e.isFile() ? [full] : [];
  });
  const files = fs.statSync(written).isDirectory() ? filesIn(written) : [written];
  let failed;
  for (const file of files) {
    try {
      const { mode, atime, mtime } = fs.statSync(file);
      const readOnly = !(mode & 0o200);      // an archive can hold read-only files, which refuse the write
      if (readOnly) fs.chmodSync(file, 0o666);
      try {
        fs.writeFileSync(`${file}:Zone.Identifier`, mark);
        fs.utimesSync(file, atime, mtime);
      } finally { if (readOnly) fs.chmodSync(file, mode); }
    } catch (e) { failed = e; }
  }
  if (failed) throw failed;
}

const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
// The paths travel in the environment, never in the command text. PowerShell takes about 0.2 s to start, so it is started before the new
// file is ready and waits for the word. A sharing violation is worth another try; exit 3 says that it stayed.
const REPLACE = `if ([Console]::In.ReadLine() -ne 'go') { exit 1 }
foreach ($wait in 50, 100, 200, 400, 500, 0) {
  try { [IO.File]::Replace($env:POMELO_FROM, $env:POMELO_TO, [NullString]::Value); exit 0 }
  catch [IO.IOException] { Start-Sleep -Milliseconds $wait }
  catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }
}
exit 3`;

const FREE_MARGIN = 64 * 1048576;                // what stays free on a drive when Pomelo writes to it
const freeBytes = async (dir) => { const disk = await fs.promises.statfs(dir); return disk.bavail * disk.bsize; };

// Puts the bytes of src where target is. `expected` is the identity target had when the caller last looked, or null when nothing
// may be there yet. Resolves { identity } of the new file, or { stop } with why nothing was changed: 'changed' (another program
// replaced target, or made it), 'read-only', 'no-space' or 'locked' (another program holds target open without letting go of it).
// A rename over the target fails with EPERM while any handle on it is open, Pomelo's own included, so an existing target goes
// through ReplaceFileW, which also keeps its permissions, creation time and Zone.Identifier stream. `complete(tail)` says whether
// the last bytes of the copy look like a finished file; the default is a PDF's end marker. `prepare()` may resolve the path of a temp file
// to put there instead of src; that file is used up.
const PDF_END = (tail) => tail.includes('%%EOF');
async function replaceFile(src, target, expected, { complete = PDF_END, prepare = async () => null } = {}) {
  const there = () => fileIdentity(target).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  const changed = (now) => (expected ? !now || !sameFile(now, expected) : !!now);
  const now = await there();
  if (changed(now)) return { stop: 'changed' };
  if (now) { try { await fs.promises.access(target, fs.constants.W_OK); } catch { return { stop: 'read-only' }; } }
  if (await freeBytes(path.dirname(target)) < (await fs.promises.stat(src)).size + FREE_MARGIN) return { stop: 'no-space' };

  const temp = path.join(path.dirname(target), `.pomelo-${crypto.randomBytes(4).toString('hex')}.tmp`);
  let say;
  const swap = now && runStatus(POWERSHELL, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', REPLACE],
    { env: { POMELO_FROM: temp, POMELO_TO: target }, input: new Promise((resolve) => { say = resolve; }) });
  try {
    const made = await prepare();
    const { size } = await fs.promises.stat(made ?? src);
    // A file moved out of the temp folder keeps the permissions it had there, unless it takes the place of one that has its own.
    const moved = made && now && await fs.promises.rename(made, temp).then(() => true, () => false);
    if (!moved) await fs.promises.copyFile(made ?? src, temp, fs.constants.COPYFILE_EXCL);
    const handle = await fs.promises.open(temp, 'r+');
    try {
      await handle.sync();
      const tail = Buffer.alloc(Math.min(size, 1024));
      await handle.read(tail, 0, tail.length, size - tail.length);
      if ((await handle.stat()).size !== size || !complete(tail)) throw new Error('The copy to save is incomplete');
    } finally { await handle.close(); }
    if (changed(await there())) return { stop: 'changed' };
    if (!now) await fs.promises.rename(temp, target);
    else {
      say('go\n');
      const { code, out } = await swap;
      if (code === 3) return { stop: 'locked' };
      if (code !== 0) throw new Error(out.trim() || 'Windows would not replace the file');
    }
    return { identity: await fileIdentity(target) };
  } finally {
    say?.('');
    fs.rmSync(temp, { force: true });
  }
}

// Windows paths are not case-sensitive, so two spellings of one path have the same key.
const keyOf = (file) => path.resolve(file).toLowerCase();
const driveOf = (file) => path.parse(path.resolve(file)).root.replace(/\\$/, '');

module.exports = { sleep, driveOf, keyOf, FREE_MARGIN, freeBytes, withTempFile, withTempDir, makeTempDir, sweepTempDirs, sweepLeftDirs, dropOwnDirs, readText, decodeText, readJson, writeWhole, dirBytes, removeDirReliably, renameReliably, fileIdentity, sameFile, keepDownloadMark, replaceFile };
