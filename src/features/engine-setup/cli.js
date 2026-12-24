// SPDX-License-Identifier: AGPL-3.0-or-later
// Headless switches for the Windows installer and uninstaller. Pomelo.exe runs them itself, so the installer reuses the
// code behind the Settings Install buttons instead of having a second implementation. No window is shown.
//
//   Pomelo.exe --install-engines=pdf,soffice,pandoc,cutout installs the named engines, all at the same time
//   Pomelo.exe --uninstall-engines                         removes what Pomelo installed, switches off "Start with Windows" and removes the right-click menu entries
//   --progress-file=<path>                                 optional: where to keep progress for the wizard (see fileProgress)
//   --engines-from=<folder>                                optional: install from the zips in this folder and download nothing
//
// Engine names are the keys in packs.js (pdf, ocr and heic come from the same install).
// Exit code 0: everything worked. 1: something failed (the message is printed and logged).
const fs = require('fs');
const { PACKS, PACK, installingText } = require('./packs');

const ascii = (s) => String(s).replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);

// -> { action: 'install', keys, progressFile, from } | { action: 'uninstall', progressFile } | null when Pomelo was started normally.
function parse(argv) {
  const value = (name) => argv.find((a) => a.startsWith(name))?.slice(name.length) ?? null;
  const progressFile = value('--progress-file=') || null;
  for (const arg of argv) {
    if (arg === '--uninstall-engines') return { action: 'uninstall', progressFile };
    const m = /^--install-engines=(.*)$/.exec(arg);
    if (m) return { action: 'install', keys: m[1].split(',').map((k) => k.trim()).filter(Boolean), progressFile, from: value('--engines-from=') };
  }
  return null;
}

// Progress for the installer's wizard: a small key=value text file it polls. Replaced in one step on every update so it
// is never read half-written. fraction is 0..1; done=1 means the work is over and `failed` lists what did not work.
function fileProgress(file) {
  if (!file) return () => {};
  return ({ fraction, text, detail = '', done = false, failed = [] }) => {
    const lines = [`permille=${Math.round(fraction * 1000)}`, `text=${text}`, `detail=${detail}`, `done=${done ? 1 : 0}`, `failed=${failed.join(', ')}`];
    try { fs.writeFileSync(`${file}.tmp`, lines.join('\n')); fs.renameSync(`${file}.tmp`, file); } catch { /* the wizard just shows less */ }
  };
}

async function run(cmd, { installer, setLoginItem, removeShellMenu = async () => {}, say = console.log, progress = () => {} }) {
  if (cmd.action === 'uninstall') {
    setLoginItem(false);
    await removeShellMenu();
    let last = 0;
    progress({ fraction: 0, text: 'Removing conversion engines' });
    const { failed } = await installer.uninstall((text, fraction) => {
      if (fraction !== undefined) last = fraction;
      say(text);
      progress({ fraction: last, text: 'Removing conversion engines', detail: ascii(text) });
    });
    failed.forEach((name) => say(`Could not remove ${name}`));
    progress({ fraction: 1, text: 'Done', done: true, failed });
    return failed.length ? 1 : 0;
  }

  const queue = [];                                    // adding PDF also adds HEIC, so a second one from the same install is skipped
  for (const key of cmd.keys) if (!PACK[key] || !queue.some((k) => PACK[k] === PACK[key])) queue.push(key);
  queue.sort((a, b) => !!PACKS[PACK[a]]?.needs - !!PACKS[PACK[b]]?.needs);        // one that needs another waits for it, which has to have started
  const jobs = queue.map((key) => {
    const pack = PACKS[PACK[key]];
    const weight = installer.current(key) ? 0 : pack?.weight || 1;        // nothing to do for it, so it takes no share of the bar
    return { key, label: pack?.label || key, name: pack?.short || key, weight, fraction: 0, running: true, ok: false };
  });
  const total = jobs.reduce((sum, job) => sum + job.weight, 0) || 1;
  const report = (detail) => progress({
    fraction: jobs.reduce((sum, job) => sum + job.weight * job.fraction, 0) / total,
    text: installingText(jobs.filter((job) => job.running).map((job) => job.name)),
    detail,
  });
  if (jobs.length) report('');
  await Promise.all(jobs.map(async (job) => {
    const r = await installer.install(job.key, (text, fraction) => {
      if (fraction !== undefined) job.fraction = Math.min(fraction, 0.99);
      say(text);
      report(ascii(text));
    }, cmd.from);
    Object.assign(job, { running: false, fraction: 1, ok: r.ok });
    if (!r.ok) say(`${job.key}: ${r.message}`);
    if (jobs.some((other) => other.running)) report('');
  }));
  const failed = jobs.filter((job) => !job.ok).map((job) => job.label);
  progress({ fraction: 1, text: 'Done', done: true, failed });
  return failed.length ? 1 : 0;
}

module.exports = { parse, run, fileProgress };
