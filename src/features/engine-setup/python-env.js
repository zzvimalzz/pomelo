// SPDX-License-Identifier: AGPL-3.0-or-later
// The private Python environment of the PDF, OCR and HEIC engine, installed from the pack Pomelo publishes (packs.js): its Python
// goes to root/pyenv/python, root/pyenv is built from that and gets the pack's packages. The PC needs no Python of its own, and
// the pack is the only thing downloaded.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PACKS } = require('./packs');
const { fetchZip } = require('./fetch-zip');
const { replaceFolder } = require('./replace-folder');
const { renameReliably } = require('#shared/node/fs');
const log = require('#shared/node/log');
const { lastMeaningfulLine } = require('#shared/node/process');
const { inApp, pyenvPython } = require('#shared/node/paths');

const requirementsSha256 = () => crypto.createHash('sha256').update(fs.readFileSync(inApp('python', 'requirements.txt'))).digest('hex');

async function installPython(deps) {
  const { run, root, folder, note } = deps;
  const unpacked = await fetchZip(deps, PACKS.python.zip, PACKS.python.short, 0.5);
  const info = JSON.parse(fs.readFileSync(path.join(unpacked, 'pack.json'), 'utf8'));
  if (info.requirements_sha256 !== requirementsSha256()) throw new Error('The PDF components download does not match this version of Pomelo');

  const step = async (text, fraction, command, args, failure) => {
    const started = Date.now();
    note(text, fraction);
    const r = await run(command, args);
    if (r.code !== 0) throw new Error(`${failure}: ${lastMeaningfulLine(r.out)}`);
    log(text, 'took', log.took(started));
  };

  // An older environment (other package versions) is rebuilt, not patched. It is built where it stays, because a venv holds
  // absolute paths and cannot be moved.
  await replaceFolder(deps, async () => {
    const base = path.join(folder, 'python');
    fs.mkdirSync(folder, { recursive: true });
    await renameReliably(path.join(unpacked, 'python'), base);
    await step('Creating a private Python environment…', 0.6, path.join(base, 'python.exe'), ['-m', 'venv', folder], 'Could not create the Python environment');
    await step('Installing the PDF, OCR and HEIC components…', 0.65, pyenvPython(root),
      ['-m', 'pip', 'install', '--no-index', '--find-links', path.join(unpacked, 'wheels'), '--no-cache-dir', '--disable-pip-version-check', '--no-input', '-r', path.join(unpacked, 'requirements.txt')],
      'Could not install the components');
    await step('Checking the components…', 0.95, pyenvPython(root), ['-W', 'ignore', '-c', `import ${PACKS.python.check}`], 'The components did not start');
  });
}

module.exports = { installPython };
