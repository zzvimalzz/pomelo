// SPDX-License-Identifier: AGPL-3.0-or-later
// Running helper programs. Two runners, because their results mean different things:
//   runCapture  resolves with stdout and rejects with the program's last meaningful line when it fails
//   runStatus   never throws; resolves { code, out } so the caller decides what a failure means
// Every child is tracked, so quitting Pomelo in the middle of a job does not leave LibreOffice, FFmpeg or Python running.
const { execFile, execFileSync, spawn } = require('child_process');

const children = new Set();
function track(child) {
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
const anyRunning = () => children.size > 0;

function isRunning(pid) {
  try { return process.kill(pid, 0); } catch (e) { return e.code === 'EPERM'; }
}

// Kill a helper and everything it started (soffice.exe starts soffice.bin).
const killTree = (child) => execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});

// The same, finished by the time it returns, for the moment before Pomelo itself ends.
function killTreeNow(pid) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* already gone */ }
}

function killAll() {
  for (const child of children) killTreeNow(child.pid);
  children.clear();
}

// Kill `child` when `signal` aborts (at once if it already has). Returns a function that stops listening.
function killOnAbort(child, signal) {
  if (!signal) return () => {};
  if (signal.aborted) { killTree(child); return () => {}; }
  const onAbort = () => killTree(child);
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

// Calls onLine(line) for every line a stream produces as it arrives (a carriage return ends a line too, which is how
// console progress bars redraw themselves).
function watchLines(stream, onLine) {
  let rest = '';
  const pass = (line) => { if (line) { try { onLine(line); } catch { /* a bad progress parser must never fail a conversion */ } } };
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    const parts = (rest + chunk).split(/\r\n|\r|\n/);
    rest = parts.pop();
    parts.forEach(pass);
  });
  stream.on('end', () => pass(rest));
}

// The last line of a program's output that says something: words, not a progress bar, not a logger's [INFO] chatter,
// and not a note one of Pomelo's scripts wrote for the debug log.
const lastMeaningfulLine = (text, fallback = 'unknown error') => String(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => /[A-Za-z]{3}/.test(l) && !/^(\[(INFO|WARNING)\]|POMELO_LOG )/.test(l)).pop() || fallback;

// How far a job is, from "45%" or "123 MB / 359 MB" (0..1), or undefined when the line says nothing about it.
function parsePercent(line) {
  const mb = /([\d.]+)\s*MB\s*\/\s*([\d.]+)\s*MB/i.exec(line);
  if (mb && +mb[2] > 0) return Math.min(1, +mb[1] / +mb[2]);
  const m = /(\d{1,3})\s*%/.exec(line);
  return m ? Math.min(100, +m[1]) / 100 : undefined;
}

// timeout: when it is over the program and all it started are stopped, and the error's exitCode is null.
// env: extra environment variables for the child. onLine: each output line while the program runs (progress).
// signal: an AbortSignal; aborting it kills the program and rejects (with the program's message, or at once if already aborted).
// input: written to the program's standard input, which is always closed afterwards: 7-Zip waits at its password prompt for as long as
// the pipe stays open, and with it closed it gives up at once. maxBuffer: the most output kept; past it the program is stopped.
function runCapture(cmd, args, { timeout = 180000, cwd, env, onLine, signal, input, maxBuffer = 16 * 1024 * 1024 } = {}) {
  if (signal?.aborted) return Promise.reject(new Error('Cancelled'));
  return new Promise((resolve, reject) => {
    let stop = () => {};
    let late = false;
    // execFile's own time limit ends only the program it started, not what that program started.
    const timer = setTimeout(() => { late = true; killTree(child); }, timeout);
    const child = execFile(cmd, args, { windowsHide: true, cwd, env: env && { ...process.env, ...env }, maxBuffer }, (err, stdout, stderr) => {
      clearTimeout(timer);
      stop();
      if (err) return reject(Object.assign(new Error(lastMeaningfulLine(stderr || stdout || err.message, err.message)), { exitCode: late ? null : err.code }));   // pdf2docx and friends log progress to stderr
      resolve(stdout.toString());
    });
    track(child);
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    stop = killOnAbort(child, signal);
    if (onLine) { watchLines(child.stdout, onLine); watchLines(child.stderr, onLine); }
    child.on('error', reject);
  });
}

// onLine gets each line of output that has text or a progress bar's numbers. env: extra environment variables for the child.
// input: a promise of the text for the program's standard input, which is closed after it.
function runStatus(cmd, args, { onLine, timeout = 45 * 60 * 1000, env, cwd, input } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = track(spawn(cmd, args, { cwd, windowsHide: true, env: env && { ...process.env, ...env } })); } catch (e) { return resolve({ code: -1, out: e.message }); }
    if (input) {
      child.stdin.on('error', () => {});
      input.then((text) => child.stdin.end(text));
    }
    const timer = setTimeout(() => killTree(child), timeout);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (d) => { out = (out + d).slice(-8000); });
      if (onLine) watchLines(stream, (line) => { if (/[A-Za-z]{3}/.test(line) || /\d\s*(%|[KMG]B)/.test(line)) onLine(line.trim()); });
    }
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out }); });
  });
}

module.exports = { track, anyRunning, isRunning, killTreeNow, killAll, killOnAbort, lastMeaningfulLine, parsePercent, runCapture, runStatus };
