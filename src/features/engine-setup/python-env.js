// SPDX-License-Identifier: AGPL-3.0-or-later
// The private Python environment of the PDF, OCR and HEIC engine: find (or add) a Python, build root/pyenv, install the packages
// of python/requirements.txt and check they import.
const fs = require('fs');
const path = require('path');
const { PACKS } = require('./packs');
const { wingetInstall } = require('./winget');
const { removeDirReliably } = require('#shared/node/fs');
const { lastMeaningfulLine } = require('#shared/node/process');
const { inApp, pyenvPython } = require('#shared/node/paths');

const requirementsFile = () => inApp('python', 'requirements.txt');

// The engine's packages ship wheels only for standard x64 CPython 3.11 to 3.13: ONNX Runtime 1.31 needs 3.11 and has no 32-bit
// build, pyclipper (for RapidOCR) has no ARM64 one, and PyMuPDF's abi3 wheels do not load in a free-threaded build. Another build
// prints 0 here; an older Python, or a pre-release such as 3.15 that `py -3` can pick, fails the range check.
const PROBE = "import sys, sysconfig; print((sys.version_info[0] * 100 + sys.version_info[1]) * (sysconfig.get_platform() == 'win-amd64' and not sysconfig.get_config_var('Py_GIL_DISABLED'))); print(sys.executable)";

async function usablePython(run, cmd, args) {
  const r = await run(cmd, [...args, '-c', PROBE]);
  if (r.code !== 0) return null;
  const [version, exe] = r.out.trim().split(/\r?\n/).slice(-2);
  return +version >= 311 && +version <= 313 && exe && fs.existsSync(exe.trim()) ? exe.trim() : null;   // skips the Microsoft Store stub, which prints nothing useful
}

async function findSystemPython(run) {
  for (const [cmd, args] of [['py', ['-3.12']], ['py', ['-3.13']], ['py', ['-3.11']], ['python', []], ['py', ['-3']]]) {
    const exe = await usablePython(run, cmd, args);
    if (exe) return exe;
  }
  return null;
}

async function installPython({ run, root, note, manifest }) {
  let py = await findSystemPython(run);
  if (!py) {
    const runtime = PACKS.python.runtime;
    // On an ARM64 PC winget would pick the ARM64 build, and a Python312 folder already there may be any build, so it is probed too.
    // A 32-bit Python 3.12 of the same version installed with winget makes it treat the x64 one as an upgrade and refuse it.
    try {
      await wingetInstall(run, { ...runtime, args: ['--scope', 'user', '--architecture', 'x64'] }, note);
    } catch (err) {
      throw new Error(`${err.message.replace(/\.$/, '')}. Install the 64-bit (x64) Python 3.12 from python.org, then try again`, { cause: err });
    }
    manifest.record({ winget: runtime });
    const known = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe');
    py = (fs.existsSync(known) && await usablePython(run, known, [])) || await findSystemPython(run);
    if (!py) throw new Error('Python 3.12 (x64) could not be found after it was installed. Restart Pomelo and try again, or install the 64-bit (x64) Python 3.12 from python.org');
  }
  // An older environment (other package versions) is rebuilt, not patched. It is moved aside, not deleted, and comes back if the new
  // one fails, so a failed rebuild never takes away an engine that worked. A previous copy left by a rebuild that was cut off wins.
  const env = path.join(root, 'pyenv');
  const previous = path.join(root, 'pyenv.previous');
  if (fs.existsSync(previous)) { await removeDirReliably(env); fs.renameSync(previous, env); }
  if (fs.existsSync(env)) {
    try { fs.renameSync(env, previous); } catch { throw new Error('The PDF components are in use. Wait for conversions to finish and try again'); }
  }
  try {
    note('Creating a private Python environment…', 0.05);
    let r = await run(py, ['-m', 'venv', env]);
    if (r.code !== 0) throw new Error(`Could not create the Python environment: ${lastMeaningfulLine(r.out)}`);
    manifest.record({ pyenv: true });
    note('Downloading the PDF, OCR and HEIC components…', 0.1);
    r = await run(pyenvPython(root), ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '-r', requirementsFile()], { onLine: (l) => note(l.slice(0, 90)) });
    if (r.code !== 0) throw new Error(`Could not download the components: ${lastMeaningfulLine(r.out)}`);
    note('Checking the components…', 0.85);
    r = await run(pyenvPython(root), ['-W', 'ignore', '-c', `import ${PACKS.python.check}`]);
    if (r.code !== 0) throw new Error(`The components did not start: ${lastMeaningfulLine(r.out)}`);
  } catch (e) {
    await removeDirReliably(env);
    if (fs.existsSync(previous)) fs.renameSync(previous, env);
    throw e;
  }
  await removeDirReliably(previous);
}

module.exports = { installPython };
