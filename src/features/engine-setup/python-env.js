// SPDX-License-Identifier: AGPL-3.0-or-later
// The private Python environment of the PDF, OCR and HEIC engine, installed from the pack Pomelo publishes (packs.js): its Python
// goes to root/pyenv/python, root/pyenv is built from that and gets the pack's packages. The PC needs no Python of its own, and
// the pack is the only thing downloaded.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PACKS } = require('./packs');
const { fetchZip } = require('./fetch-zip');
const { removeDirReliably, renameReliably } = require('#shared/node/fs');
const log = require('#shared/node/log');
const { lastMeaningfulLine } = require('#shared/node/process');
const { inApp, pyenvPython } = require('#shared/node/paths');

const requirementsSha256 = () => crypto.createHash('sha256').update(fs.readFileSync(inApp('python', 'requirements.txt'))).digest('hex');

async function installPython(deps) {
  const { run, root, note, manifest } = deps;
  const unpacked = await fetchZip(deps, PACKS.python.pack, 'the PDF components', 0.5);
  const info = JSON.parse(fs.readFileSync(path.join(unpacked, 'pack.json'), 'utf8'));
  if (info.requirements_sha256 !== requirementsSha256()) throw new Error('The PDF components download does not match this version of Pomelo');

  const step = async (text, fraction, command, args, failure) => {
    const started = Date.now();
    note(text, fraction);
    const r = await run(command, args);
    if (r.code !== 0) throw new Error(`${failure}: ${lastMeaningfulLine(r.out)}`);
    log(text, 'took', log.took(started));
  };

  // An older environment (other package versions) is rebuilt, not patched. It is moved aside, not deleted, and comes back if the new
  // one fails, so a failed rebuild never takes away an engine that worked. A previous copy left by a rebuild that was cut off wins.
  const env = path.join(root, 'pyenv');
  const previous = path.join(root, 'pyenv.previous');
  if (fs.existsSync(previous)) { await removeDirReliably(env); fs.renameSync(previous, env); }
  if (fs.existsSync(env)) {
    try { fs.renameSync(env, previous); } catch { throw new Error('The PDF components are in use. Wait for conversions to finish and try again'); }
  }
  try {
    const base = path.join(env, 'python');
    fs.mkdirSync(env, { recursive: true });
    await renameReliably(path.join(unpacked, 'python'), base);
    manifest.record({ pyenv: true });
    await step('Creating a private Python environment…', 0.6, path.join(base, 'python.exe'), ['-m', 'venv', env], 'Could not create the Python environment');
    await step('Installing the PDF, OCR and HEIC components…', 0.65, pyenvPython(root),
      ['-m', 'pip', 'install', '--no-index', '--find-links', path.join(unpacked, 'wheels'), '--no-cache-dir', '--disable-pip-version-check', '--no-input', '-r', path.join(unpacked, 'requirements.txt')],
      'Could not install the components');
    await step('Checking the components…', 0.95, pyenvPython(root), ['-W', 'ignore', '-c', `import ${PACKS.python.check}`], 'The components did not start');
  } catch (e) {
    await removeDirReliably(env);
    if (fs.existsSync(previous)) fs.renameSync(previous, env);
    throw e;
  }
  await removeDirReliably(previous);
}

module.exports = { installPython };
