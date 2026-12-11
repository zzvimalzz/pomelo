// SPDX-License-Identifier: AGPL-3.0-or-later
// LibreOffice: download the official MSI (winget checks its hash), unpack it into root/libreoffice and tidy it. No installation,
// so no administrator permission, no shortcuts and no registry entries; removing it is deleting the folder.
const fs = require('fs');
const path = require('path');
const { PACKS } = require('./packs');
const { runWinget } = require('./winget');
const { removeDirReliably, dirBytes, withTempDir } = require('#shared/node/fs');
const log = require('#shared/node/log');
const { profileUrl } = require('#shared/node/paths');
const { lastMeaningfulLine, parsePercent } = require('#shared/node/process');

const LO_UNPACKED_BYTES = 1.5e9;                       // size of the unpacked MSI, to turn "bytes written so far" into a percentage

// What a conversion never uses, as [folder, names in it]: the installer itself, help, the user interface in other languages and
// its icons, spelling dictionaries other than English, clip art, document templates, macros and LibreOffice's own Python.
// Of the templates, "internal" (the one HTML files are opened with) and "l10n" (Japanese and Chinese page defaults) stay.
const UNUSED = [
  ['.', /\.msi$|^(help|readmes)$/i],
  ['program', /^(wizards|python.*)$/i],
  ['program/resource', /^(?!common$|en_)/],
  ['share', /^(autotext|basic|gallery|wizards)$/],
  ['share/template/common', /^(?!internal$|l10n$)/],
  ['share/config', /^images_.*\.zip$/],
  ['share/extensions', /^dict-(?!en$)/],
  ['share/registry', /^Langpack-(?!en-)/],
  ['share/registry/res', /^(registry|fcfg_langpack)_(?!en-)/],
];

// The Visual C++ runtime that LibreOffice ships is copied next to soffice.exe so it starts on a PC without it.
function prune(dir) {
  for (const [folder, names] of UNUSED) {
    const full = path.join(dir, folder);
    if (!fs.existsSync(full)) continue;
    for (const name of fs.readdirSync(full)) if (names.test(name)) fs.rmSync(path.join(full, name), { recursive: true, force: true });
  }
  const runtime = path.join(dir, 'System64');
  if (fs.existsSync(runtime)) {
    for (const f of fs.readdirSync(runtime)) if (/\.dll$/i.test(f)) fs.copyFileSync(path.join(runtime, f), path.join(dir, 'program', f));
  }
}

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

async function installLibreOffice({ run, root, work, note, manifest }) {
  const target = path.join(root, 'libreoffice');
  await removeDirReliably(target);
  try {
    note('Downloading LibreOffice…', 0);
    const d = await runWinget(run, ['download', '--id', PACKS.soffice.wingetId, '--exact', '--skip-dependencies', '--download-directory', work, '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'],
      { onLine: (l) => note(`LibreOffice: ${l}`.slice(0, 90), 0.25 * (parsePercent(l) ?? 0)) });
    if (d.code !== 0) throw new Error(`LibreOffice could not be downloaded: ${lastMeaningfulLine(d.out)}`);
    const msi = fs.readdirSync(work).find((f) => /\.msi$/i.test(f));
    if (!msi) throw new Error('LibreOffice could not be downloaded: no installer file was found');

    note('Unpacking LibreOffice. This takes a few minutes…', 0.25);
    const timer = setInterval(() => note('Unpacking LibreOffice. This takes a few minutes…', 0.25 + 0.7 * Math.min(1, dirBytes(target) / LO_UNPACKED_BYTES)), 2000);
    let u;
    try { u = await run('msiexec.exe', ['/a', `"${path.join(work, msi)}"`, '/qn', `TARGETDIR="${target}"`], { verbatim: true }); } finally { clearInterval(timer); }
    if (u.code !== 0) throw new Error(`LibreOffice could not be unpacked (Windows Installer code ${u.code})`);

    note('Tidying up…', 0.97);
    prune(target);
    note('Preparing LibreOffice…', 0.98);
    await warmUp({ run, root, soffice: path.join(target, 'program', 'soffice.exe') });
    manifest.record({ soffice: true });
  } catch (e) {
    await removeDirReliably(target);                                                    // no half-unpacked copy left behind
    throw e;
  }
}

module.exports = { installLibreOffice };
