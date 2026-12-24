// SPDX-License-Identifier: AGPL-3.0-or-later
// Engine installer and uninstaller logic with a fake command runner (nothing is installed).   node test/unit/engine-setup/installer.test.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createInstaller } = require('../../../src/features/engine-setup/installer');
const { PACKS } = require('../../../src/features/engine-setup/packs');

const { expect, failed } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir: tmpDir } = require('../../support/tmp');
const tmp = () => tmpDir('inst');
const touch = (p) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); };

// Plays the downloader: records what it was asked for and leaves a file where the archive would be.
const downloads = (asked = []) => async (request) => {
  asked.push(request);
  fs.mkdirSync(request.dir, { recursive: true });
  request.onProgress({ received: request.size / 2, total: request.size, fraction: 0.5 });
  touch(path.join(request.dir, request.name));
};

// A runner that records every call. `script(cmd, args)` may return { code, out } to override the default success.
function fake(script = () => null) {
  const calls = [];
  const run = async (cmd, args, options) => { calls.push([cmd, ...args]); return script(cmd, args, options) || { code: 0, out: '' }; };
  return { run, calls, named: (cmd) => calls.filter((c) => c[0] === cmd) };
}

(async () => {
  console.log('Pandoc: its release archive, unpacked into Pomelo\'s own folder');
  // A runner that plays tar: it "unpacks" the one folder the Pandoc archive holds.
  const pandoc = () => fake((cmd, args, options) => {
    if (/tar\.exe$/i.test(cmd)) for (const f of ['pandoc.exe', 'COPYRIGHT.txt']) touch(path.join(options.cwd, args[args.indexOf('-C') + 1], `pandoc-${PACKS.pandoc.zip.version}`, f));
    return null;
  });
  {
    const root = tmp(); const asked = []; const f = pandoc(); const texts = [];
    const inst = createInstaller({ root, run: f.run, download: downloads(asked), redetect: () => ({ pandoc: path.join(root, 'pandoc', 'pandoc.exe') }) });
    const r = await inst.install('pandoc', (text) => texts.push(text));
    const { zip } = PACKS.pandoc;
    expect('downloads the pinned release, to be checked against its size and SHA-256', r.ok && asked.length === 1 && asked[0].url === zip.url && asked[0].sha256 === zip.sha256 && asked[0].size === zip.size, r.message);
    expect('needs no winget and runs no installer: only Windows\' tar', f.calls.length === 1 && /tar\.exe$/i.test(f.calls[0][0]), f.calls.map((c) => c[0]).join(', '));
    expect('puts pandoc.exe and its licence in Pomelo\'s own folder and keeps no download', ['pandoc.exe', 'COPYRIGHT.txt'].every((p) => fs.existsSync(path.join(root, 'pandoc', p))) && !fs.existsSync(path.join(root, 'downloads')));
    expect('progress text is reported', texts.some((t) => /^Downloading Pandoc/.test(t)), texts.join(' | '));
    expect('is named in the uninstall confirmation', inst.installed().join() === 'Pandoc');
    expect('the same install can be repeated afterwards', (await inst.install('pandoc')).ok);
    const u = await inst.uninstall();
    expect('uninstall removes the folder, without winget', u.removed.join() === 'Pandoc' && !fs.existsSync(root) && f.named('winget').length === 0, JSON.stringify(u));
  }
  {
    const root = tmp();
    const inst = createInstaller({ root, run: pandoc().run, download: async () => { throw new Error('The download does not match its checksum, so it was not installed'); } });
    const r = await inst.install('pandoc');
    expect('a failed download reports the reason and installs nothing', !r.ok && /^Could not download Pandoc: The download does not match/.test(r.message) && !fs.existsSync(path.join(root, 'pandoc')) && inst.installed().length === 0, r.message);
  }
  {
    const r = await createInstaller({ root: tmp(), run: pandoc().run, download: downloads(), redetect: () => ({ pandoc: null }) }).install('pandoc');
    expect('install "succeeded" but the engine is still not found -> error, not a fake Ready', !r.ok && /still cannot find/.test(r.message), r.message);
  }
  for (const name of ['rm -rf', 'constructor', '__proto__']) {
    const r = await createInstaller({ root: tmp(), run: fake().run }).install(name);
    expect(`unknown engine "${name}" is refused`, !r.ok && r.message === 'Unknown engine', r.message);
  }

  console.log('LibreOffice: its pack, unpacked into Pomelo\'s own folder');
  // A runner that plays tar: it "unpacks" what the LibreOffice pack holds.
  const libreOffice = (script = () => null) => fake((cmd, args, options) => {
    if (/tar\.exe$/i.test(cmd)) for (const f of ['program/soffice.exe', 'LICENSE.html']) touch(path.join(options.cwd, args[args.indexOf('-C') + 1], f));
    return script(cmd, args);
  });
  {
    const root = tmp(); const asked = []; const f = libreOffice(); const fractions = [];
    const old = path.join(root, 'libreoffice', 'old.txt'); touch(old);
    const inst = createInstaller({ root, run: f.run, download: downloads(asked), redetect: () => ({ soffice: 'x' }) });
    const r = await inst.install('soffice', (text, fraction) => fractions.push(fraction));
    const { zip } = PACKS.soffice;
    const target = path.join(root, 'libreoffice');
    const soffice = path.join(target, 'program', 'soffice.exe');
    expect('downloads what packs.js names, to be checked against its size and SHA-256', r.ok && asked.length === 1 && asked[0].url === zip.url && asked[0].sha256 === zip.sha256 && asked[0].size === zip.size, r.message);
    expect('needs no winget and no Windows Installer: it runs only Windows\' tar and soffice', f.calls.length === 2 && /tar\.exe$/i.test(f.calls[0][0]) && f.calls[1][0] === soffice, f.calls.map((c) => c[0]).join(', '));
    expect('the unpacked pack replaces an earlier folder and no download is kept', fs.existsSync(soffice) && fs.existsSync(path.join(target, 'LICENSE.html')) && !fs.existsSync(old) && !fs.existsSync(path.join(root, 'downloads')));
    const warm = f.calls[1];
    expect('warms LibreOffice up with a small conversion in the first private profile', warm.some((a) => /^-env:UserInstallation=file:\/\/\/.*lo-profile-1$/.test(a)) && warm.includes('--headless') && warm.includes('--convert-to'), warm.join(' '));
    expect('is on the manifest, so uninstall removes the folder', inst.readManifest().soffice === true && inst.readManifest().winget.length === 0);
    expect('progress only moves forward and ends below 1 (done is reported by the caller)', fractions.every((x, i, a) => i === 0 || x >= a[i - 1]) && fractions.at(-1) < 1, JSON.stringify(fractions));
  }
  {
    const root = tmp();
    const f = libreOffice((cmd) => (/soffice\.exe$/.test(cmd) ? { code: 1, out: 'crashed' } : null));
    const inst = createInstaller({ root, run: f.run, download: downloads(), redetect: () => ({ soffice: 'x' }) });
    const r = await inst.install('soffice');
    expect('a warm-up that fails does not fail the install', r.ok && inst.readManifest().soffice === true && fs.existsSync(path.join(root, 'libreoffice', 'program', 'soffice.exe')), r.message);
  }
  {
    const root = tmp(); const working = path.join(root, 'libreoffice', 'working.txt'); touch(working);
    const wrong = fake((cmd, args, options) => { if (/tar\.exe$/i.test(cmd)) touch(path.join(options.cwd, args[args.indexOf('-C') + 1], 'program', 'other.exe')); return null; });
    const r = await createInstaller({ root, run: wrong.run, download: downloads() }).install('soffice');
    expect('an archive without soffice.exe is refused before anything is replaced', !r.ok && /does not hold LibreOffice/.test(r.message) && fs.existsSync(working) && !fs.existsSync(path.join(root, 'libreoffice.previous')), r.message);
  }
  {
    const root = tmp(); const working = path.join(root, 'libreoffice', 'working.txt'); touch(working);
    const inst = createInstaller({ root, run: libreOffice().run, download: downloads() });
    const r = await inst.install('soffice', (text) => { if (/^Preparing/.test(text)) throw new Error('stopped'); });
    expect('an install that fails before the new copy is in place puts the old one back', !r.ok && r.message === 'stopped' && fs.existsSync(working) && !fs.existsSync(path.join(root, 'libreoffice', 'program')) && !fs.existsSync(path.join(root, 'libreoffice.previous')) && !inst.readManifest().packs, r.message);
  }
  {
    const root = tmp(); const working = path.join(root, 'libreoffice', 'working.txt'); touch(working);
    const inst = createInstaller({ root, run: libreOffice().run, download: async () => { throw new Error('The download does not match its checksum, so it was not installed'); } });
    const r = await inst.install('soffice');
    expect('a failed download reports the reason, records nothing and leaves what was there', !r.ok && /^Could not download LibreOffice: The download does not match/.test(r.message) && fs.existsSync(working) && !fs.existsSync(path.join(root, 'downloads')) && !inst.readManifest().soffice, r.message);
  }

  console.log('python pack (PDF engine + OCR + HEIC)');
  const archive = PACKS.python.zip;
  // A runner that plays tar and Python: tar "unpacks" what the pack holds, venv makes the environment's python.exe.
  const python = (script = () => null, requirements = archive.requirementsSha256) => fake((cmd, args, options) => {
    if (/tar\.exe$/i.test(cmd)) {
      const out = path.join(options.cwd, args[args.indexOf('-C') + 1]);
      for (const f of ['python/python.exe', 'wheels/a.whl', 'requirements.txt']) touch(path.join(out, f));
      fs.writeFileSync(path.join(out, 'pack.json'), JSON.stringify({ requirements_sha256: requirements }));
    }
    if (args[1] === 'venv') touch(path.join(args[2], 'Scripts', 'python.exe'));
    return script(cmd, args);
  });
  const everything = () => ({ pdf: 'x', ocr: 'z', heic: 'y' });
  {
    const file = path.join(__dirname, '..', '..', '..', 'python', 'requirements.txt');
    const text = fs.readFileSync(file);
    expect('the pinned pack was built from the python/requirements.txt that ships (changing a package needs a new pack)', crypto.createHash('sha256').update(text).digest('hex') === archive.requirementsSha256);
    const pins = text.toString().split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    expect('which pins PyMuPDF (so its 2.x layout stack is not pulled in), python-docx, OCR and HEIC', pins.includes('pymupdf==1.28.2') && pins.some((a) => /^python-docx==/.test(a)) && pins.some((a) => /^pillow-heif==/.test(a)) && pins.some((a) => /^onnxruntime==/.test(a)) && pins.some((a) => /^rapidocr==/.test(a)) && !pins.some((a) => /pdf2docx|pymupdf4llm/.test(a)), pins.join(' '));
  }
  {
    const root = tmp(); const asked = []; const f = python(); const texts = []; const fractions = [];
    const inst = createInstaller({ root, run: f.run, download: downloads(asked), redetect: everything });
    const r = await inst.install('pdf', (text, fraction) => { texts.push(text); fractions.push(fraction); });
    const env = path.join(root, 'pyenv');
    const [tar, venv, pip, check] = f.calls;
    expect('downloads the pinned pack, to be checked against its size and SHA-256', r.ok && asked.length === 1 && asked[0].url === archive.url && asked[0].sha256 === archive.sha256 && asked[0].size === archive.size, r.message);
    expect('only from GitHub and its storage hosts', asked[0].allowed(archive.url) && asked[0].allowed('https://release-assets.githubusercontent.com/x') && !asked[0].allowed('https://example.com/x') && !asked[0].allowed('http://github.com/x'));
    expect('needs no Python and no winget: it runs only Windows\' tar and the Python it unpacked', f.calls.length === 4 && /System32\\tar\.exe$/i.test(tar[0]) && [venv, pip, check].every((c) => c[0].startsWith(env)), f.calls.map((c) => c[0]).join(', '));
    expect('builds the environment from the Python in the pack', venv[0] === path.join(env, 'python', 'python.exe') && venv.slice(1).join(' ') === `-m venv ${env}`, venv.join(' '));
    expect('installs the packages from the pack alone, nothing from the internet', pip[0] === path.join(env, 'Scripts', 'python.exe') && pip.includes('--no-index') && /unpacked[\\/]wheels$/.test(pip[pip.indexOf('--find-links') + 1]) && /unpacked[\\/]requirements\.txt$/.test(pip[pip.indexOf('-r') + 1]), pip.join(' '));
    expect('and checks that they import', check.at(-1) === `import ${PACKS.python.check}`);
    expect('environment lives under the engines folder, is on the manifest, and the download is gone', inst.readManifest().pyenv === true && inst.readManifest().winget.length === 0 && fs.existsSync(path.join(env, 'python', 'python.exe')) && fs.existsSync(path.join(env, 'Scripts', 'python.exe')) && !fs.existsSync(path.join(root, 'downloads')));
    expect('the progress text says how much has arrived', texts.some((t) => /^Downloading the PDF components: \d+ of \d+ MB/.test(t)), texts.join(' | '));
    expect('progress only moves forward and ends below 1', fractions.every((x, i, a) => i === 0 || x >= a[i - 1]) && fractions.at(-1) < 1, JSON.stringify(fractions));
  }
  {
    const root = tmp(); const working = path.join(root, 'pyenv', 'working.txt'); touch(working);
    const f = python(undefined, 'f'.repeat(64));
    const r = await createInstaller({ root, run: f.run, download: downloads() }).install('pdf');
    expect('a pack built for other packages is refused, and the engine that was there stays', !r.ok && r.message === 'The PDF components download does not match this version of Pomelo' && fs.existsSync(working) && f.calls.length === 1 && !fs.existsSync(path.join(root, 'downloads')), r.message);
  }
  {
    const root = tmp(); const f = python();
    const r1 = await createInstaller({ root, run: f.run, download: async () => { throw new TypeError('fetch failed'); } }).install('pdf');
    expect('no connection: said in words, nothing built', !r1.ok && r1.message === 'Could not download the PDF components: check your internet connection and try again' && f.calls.length === 0 && !fs.existsSync(path.join(root, 'pyenv')), r1.message);
    const r2 = await createInstaller({ root, run: f.run, download: async () => { throw new Error('The download does not match its checksum, so it was not installed'); } }).install('pdf');
    expect('a download that fails its checksum is not unpacked', !r2.ok && /does not match its checksum/.test(r2.message) && f.calls.length === 0, r2.message);
    const broken = python((cmd) => (/tar\.exe$/i.test(cmd) ? { code: 1, out: 'tar.exe: Damaged tar archive' } : null));
    const r3 = await createInstaller({ root, run: broken.run, download: downloads() }).install('pdf');
    expect('an archive that will not unpack: the reason, and nothing left behind', !r3.ok && /Could not unpack the PDF components: tar\.exe: Damaged/.test(r3.message) && !fs.existsSync(path.join(root, 'pyenv')) && !fs.existsSync(path.join(root, 'downloads')), r3.message);
  }
  const noWheel = (cmd, args) => (args.includes('pip') ? { code: 1, out: 'ERROR: No matching distribution found for pymupdf' } : null);
  {
    const root = tmp();
    const r = await createInstaller({ root, run: python(noWheel).run, download: downloads() }).install('pdf');
    expect('pip failure: reason shown, half-built environment removed', !r.ok && /No matching distribution/.test(r.message) && !fs.existsSync(path.join(root, 'pyenv')), r.message);
  }
  {
    const root = tmp();
    const working = path.join(root, 'pyenv', 'working.txt'); touch(working);
    const r = await createInstaller({ root, run: python(noWheel).run, download: downloads() }).install('pdf');
    expect('a rebuild that fails puts the environment that worked back, untouched', !r.ok && fs.existsSync(working) && !fs.existsSync(path.join(root, 'pyenv', 'Scripts')) && !fs.existsSync(path.join(root, 'pyenv.previous')), r.message);
    const again = await createInstaller({ root, run: python().run, download: downloads(), redetect: everything }).install('pdf');
    expect('a rebuild that works replaces it and leaves no copy behind', again.ok && !fs.existsSync(working) && fs.existsSync(path.join(root, 'pyenv', 'Scripts', 'python.exe')) && !fs.existsSync(path.join(root, 'pyenv.previous')), again.message);
  }
  console.log('two installs at once');
  {
    const root = tmp(); let release;
    const gate = new Promise((r) => { release = r; });
    // LibreOffice waits in its download while Pandoc runs through.
    const fetch = downloads();
    const download = async (request) => {
      if (request.url === PACKS.soffice.zip.url) { await gate; throw new Error('offline'); }
      return fetch(request);
    };
    const inst = createInstaller({ root, run: pandoc().run, download, redetect: () => ({ pandoc: 'p' }) });
    const first = inst.install('soffice');
    const second = await inst.install('soffice');
    expect('a second Install of the same engine while one is running is refused politely', !second.ok && second.message === 'Still installing LibreOffice. Wait for it to finish', second.message);
    const other = await inst.install('pandoc');
    expect('another engine installs at the same time', other.ok && fs.existsSync(path.join(root, 'pandoc', 'pandoc.exe')), other.message);
    expect('and leaves the first one\'s download folder alone', fs.existsSync(path.join(root, 'downloads', 'soffice')));
    release();
    const r = await first;
    expect('one failing does not undo the other', !r.ok && fs.existsSync(path.join(root, 'pandoc', 'pandoc.exe')) && !fs.existsSync(path.join(root, 'downloads')), r.message);
  }

  // One runner that plays every pack's tar and Python.
  const anyPack = (script = () => null) => fake((cmd, args, options) => {
    if (/tar\.exe$/i.test(cmd)) {
      const out = path.join(options.cwd, args[args.indexOf('-C') + 1]);
      for (const f of ['program/soffice.exe', `pandoc-${PACKS.pandoc.zip.version}/pandoc.exe`, 'python/python.exe', 'model.onnx']) touch(path.join(out, f));
      fs.writeFileSync(path.join(out, 'pack.json'), JSON.stringify({ requirements_sha256: archive.requirementsSha256 }));
    }
    if (args[1] === 'venv') touch(path.join(args[2], 'Scripts', 'python.exe'));
    return script(cmd, args);
  });
  const found = () => ({ pdf: 'x', ocr: 'x', heic: 'x', soffice: 'x', pandoc: 'x', cutout: 'x' });
  const IDS = Object.keys(PACKS);
  const KEY = { python: 'pdf', soffice: 'soffice', pandoc: 'pandoc', cutout: 'cutout' };
  const offline = async () => { throw new Error('offline'); };
  const manifestOf = (root) => path.join(root, 'manifest.json');
  const readJson = (root) => JSON.parse(fs.readFileSync(manifestOf(root), 'utf8'));
  const programOf = (root, id) => path.join(root, PACKS[id].folder, PACKS[id].program);

  console.log('what is recorded, and a pack that is already current');
  {
    const root = tmp(); const asked = []; const f = anyPack();
    const inst = createInstaller({ root, run: f.run, download: downloads(asked), redetect: found });
    const all = await Promise.all(IDS.map((id) => inst.install(KEY[id])));
    const m = readJson(root);
    expect('packs installed at once are all recorded with the checksum of their zip', all.every((r) => r.ok) && IDS.every((id) => m.packs[id] === PACKS[id].zip.sha256), JSON.stringify(m));
    expect('beside the keys older versions read', m.pyenv === true && m.soffice === true && Array.isArray(m.winget), JSON.stringify(m));
    expect('and nothing is left to update', inst.pending().length === 0 && IDS.every((id) => inst.current(KEY[id])));
    const calls = f.calls.length;
    const again = await Promise.all(IDS.map((id) => inst.install(KEY[id])));
    expect('installing them again reports success without downloading or running anything', again.every((r) => r.ok && r.engines) && asked.length === IDS.length && f.calls.length === calls, JSON.stringify(again.map((r) => r.message)));
    expect('an engine that does not work is installed again, whatever the record says', (await createInstaller({ root, run: f.run, download: downloads(asked), redetect: () => ({ pandoc: asked.length > IDS.length ? 'x' : null }) }).install('pandoc')).ok && asked.length === IDS.length + 1);
    fs.rmSync(programOf(root, 'soffice'));
    expect('so is a copy whose program file is gone', !inst.current('soffice') && (await inst.install('soffice')).ok && asked.length === IDS.length + 2 && fs.existsSync(programOf(root, 'soffice')));
    expect('an unknown engine is never current', !inst.current('constructor'));
  }

  console.log('background removal, which runs on the Python of the OCR engine');
  {
    // What is on the disk is what is found, as in the app.
    const there = (root) => () => Object.fromEntries(Object.entries(PACKS).flatMap(([id, { keys }]) => keys.map((key) => [key, fs.existsSync(programOf(root, id)) ? 'x' : null])));
    const names = (asked) => asked.map((r) => path.basename(r.url)).join();
    const [python, model] = ['python', 'cutout'].map((id) => path.basename(PACKS[id].zip.url));
    let root = tmp(), asked = [];
    const shares = [];
    const both = await createInstaller({ root, run: anyPack().run, download: downloads(asked), redetect: there(root) }).install('cutout', (text, fraction) => { if (fraction !== undefined) shares.push(fraction); });
    expect('without that Python it is installed first, and both are recorded', both.ok && names(asked) === `${python},${model}` && Object.keys(readJson(root).packs).join() === 'python,cutout', both.message);
    expect('the bar goes once from one end to the other', shares.every((v, i) => v >= (shares[i - 1] ?? 0) && v <= 1), shares.join());
    asked = [];
    fs.rmSync(path.join(root, 'cutout'), { recursive: true });
    const alone = await createInstaller({ root, run: anyPack().run, download: downloads(asked), redetect: there(root) }).install('cutout');
    expect('with it only the model is downloaded', alone.ok && names(asked) === model, names(asked));
    root = tmp(); asked = [];
    const inst = createInstaller({ root, run: anyPack().run, download: downloads(asked), redetect: there(root) });
    const together = await Promise.all([inst.install('pdf'), inst.install('cutout')]);
    expect('while that Python is being installed it waits for it', together.every((r) => r.ok) && names(asked) === `${python},${model}`, JSON.stringify(together.map((r) => r.message)));
    root = tmp();
    const broken = await createInstaller({ root, run: anyPack().run, download: offline, redetect: there(root) }).install('cutout');
    expect('when that Python cannot be installed it says why and leaves nothing', !broken.ok && /offline/.test(broken.message) && !fs.existsSync(path.join(root, 'cutout')) && !fs.existsSync(path.join(root, 'downloads')), broken.message);
  }

  console.log('packs an update has to fetch again');
  {
    const root = tmp();
    const inst = createInstaller({ root, run: fake().run });
    expect('nothing installed: nothing to fetch', inst.pending().length === 0);
    for (const id of IDS) touch(programOf(root, id));
    expect('a half-installed pack with no record is not listed (the folder of Pandoc and of the background removal is its own record)', inst.pending().map((p) => p.key).join() === 'pandoc,cutout', JSON.stringify(inst.pending()));
    fs.writeFileSync(manifestOf(root), JSON.stringify({ winget: [], pyenv: true, soffice: true }));
    const legacy = inst.pending();
    expect('a 0.2.0 manifest has no checksums, so every private copy it names is listed, once per pack', legacy.map((p) => p.key).join() === 'pdf,soffice,pandoc,cutout' && legacy[0].label === PACKS.python.label && legacy[0].keys.includes('ocr'), JSON.stringify(legacy));
    const current = Object.fromEntries(IDS.map((id) => [id, PACKS[id].zip.sha256]));
    fs.writeFileSync(manifestOf(root), JSON.stringify({ winget: [], pyenv: true, soffice: true, packs: current }));
    expect('the same pins: nothing to fetch', inst.pending().length === 0);
    fs.writeFileSync(manifestOf(root), JSON.stringify({ winget: [], pyenv: true, soffice: true, packs: { ...current, soffice: '0'.repeat(64) } }));
    expect('one changed pin: that pack alone', inst.pending().map((p) => p.key).join() === 'soffice', JSON.stringify(inst.pending()));
    fs.renameSync(path.join(root, 'libreoffice'), path.join(root, 'libreoffice.previous'));
    expect('a pack whose install was cut off is still listed', inst.pending().map((p) => p.key).join() === 'soffice');
    fs.rmSync(path.join(root, 'libreoffice.previous'), { recursive: true });
    expect('a pack the user removed is not fetched again, whatever its record says', inst.pending().length === 0, JSON.stringify(inst.pending()));
    fs.writeFileSync(manifestOf(root), JSON.stringify({ winget: [{ id: 'TheDocumentFoundation.LibreOffice', name: 'LibreOffice' }], pyenv: false, soffice: false }));
    fs.rmSync(path.join(root, 'pyenv'), { recursive: true }); fs.rmSync(path.join(root, 'pandoc'), { recursive: true }); fs.rmSync(path.join(root, 'cutout'), { recursive: true });
    expect('what an old version installed with winget is left to the system', inst.pending().length === 0);
  }

  console.log('a failed or cut-off install, for each pack');
  for (const id of IDS) {
    const { label, folder } = PACKS[id];
    const root = tmp(); const dir = path.join(root, folder);
    const working = path.join(dir, 'working.txt');
    touch(path.join(`${dir}.previous`, 'working.txt'));
    touch(path.join(dir, 'half.txt'));
    touch(path.join(`${dir}.discard`, 'stale.txt'));
    const cut = await createInstaller({ root, run: anyPack().run, download: offline }).install(KEY[id]);
    expect(`${label}: after a cut-off install the copy set aside comes back, the half-built one and the leftover go`, !cut.ok && fs.existsSync(working) && !fs.existsSync(path.join(dir, 'half.txt')) && !fs.existsSync(`${dir}.previous`) && !fs.existsSync(`${dir}.discard`), cut.message);

    fs.writeFileSync(manifestOf(root), JSON.stringify({ winget: [], pyenv: true, soffice: true, packs: { [id]: 'old' } }));
    fs.chmodSync(manifestOf(root), 0o444);
    const unrecorded = await createInstaller({ root, run: anyPack().run, download: downloads(), redetect: found }).install(KEY[id]);
    fs.chmodSync(manifestOf(root), 0o666);
    expect(`${label}: if the record cannot be written the new copy stays, the old checksum stays and the failure is reported`, !unrecorded.ok && fs.existsSync(programOf(root, id)) && !fs.existsSync(working) && !fs.existsSync(`${dir}.previous`) && readJson(root).packs[id] === 'old', unrecorded.message);
    const retry = createInstaller({ root, run: anyPack().run, download: downloads(), redetect: found });
    expect(`${label}: so it is listed for another try, which records it and clears what was left`, retry.pending().some((p) => p.key === KEY[id]) && (await retry.install(KEY[id])).ok && retry.current(KEY[id]) && !fs.existsSync(`${dir}.discard`));

    touch(working);
    fs.rmSync(programOf(root, id));                                        // so that there is something to install
    const rename = fs.renameSync;
    // a code renameReliably does not wait on, so the test does not sit through its retries
    fs.renameSync = (from, to) => { if (from === dir) throw Object.assign(new Error('held'), { code: 'EXDEV' }); rename(from, to); };
    const held = await createInstaller({ root, run: anyPack().run, download: downloads(), redetect: found }).install(KEY[id]);
    fs.renameSync = rename;
    expect(`${label}: a folder that is in use is left alone and said to be in use`, !held.ok && held.message === PACKS[id].inUse && fs.existsSync(working) && !fs.existsSync(`${dir}.previous`), held.message);

    touch(path.join(`${dir}.previous`, 'working.txt'));
    fs.renameSync = (from, to) => { if (from === `${dir}.previous`) throw Object.assign(new Error('held'), { code: 'EXDEV' }); rename(from, to); };
    const stuck = await createInstaller({ root, run: anyPack().run, download: downloads(), redetect: found }).install(KEY[id]);
    fs.renameSync = rename;
    expect(`${label}: so is a cut-off copy that cannot be put back, which stays where it is`, !stuck.ok && stuck.message === PACKS[id].inUse && fs.existsSync(path.join(`${dir}.previous`, 'working.txt')), stuck.message);
  }
  {
    const root = tmp(); const pandocDir = path.join(root, 'pandoc'); touch(path.join(pandocDir, 'working.txt'));
    const empty = fake((cmd, args, options) => { if (/tar\.exe$/i.test(cmd)) fs.mkdirSync(path.join(options.cwd, args[args.indexOf('-C') + 1], `pandoc-${PACKS.pandoc.zip.version}`)); return null; });
    const r = await createInstaller({ root, run: empty.run, download: downloads() }).install('pandoc');
    expect('an archive without pandoc.exe is refused before anything is replaced', !r.ok && r.message === 'The Pandoc download does not hold Pandoc' && fs.existsSync(path.join(pandocDir, 'working.txt')), r.message);
  }

  console.log('the zips Setup carries');
  {
    const from = path.join(tmp(), 'Zoë 設定'); fs.mkdirSync(from);
    const zip = PACKS.pandoc.zip; const real = { sha256: zip.sha256, size: zip.size };
    const file = path.join(from, path.basename(zip.url));
    const bytes = Buffer.from('a stand-in for the Pandoc zip');
    Object.assign(zip, { size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
    let asked = 0;
    const never = async () => { asked++; throw new Error('the downloader was called'); };
    const attempt = async (write) => {
      const root = tmp(); const f = anyPack();
      write();
      const r = await createInstaller({ root, run: f.run, download: never, redetect: found }).install('pandoc', undefined, from);
      return { root, f, r };
    };
    const good = await attempt(() => fs.writeFileSync(file, bytes));
    expect('are unpacked without a download, from a folder with any characters in its name', good.r.ok && asked === 0 && fs.existsSync(programOf(good.root, 'pandoc')) && readJson(good.root).packs.pandoc === zip.sha256 && fs.existsSync(file), good.r.message);
    expect('with the same relative tar arguments as a download', good.f.calls[0].slice(1).join(' ') === `-xf ${path.join('zip', 'download.zip')} -C unpacked`, good.f.calls[0].join(' '));
    for (const [name, write] of [
      ['a missing zip', () => fs.rmSync(file)],
      ['a zip with other contents of the same size', () => fs.writeFileSync(file, Buffer.alloc(bytes.length))],
      ['a cut-short zip', () => fs.writeFileSync(file, bytes.subarray(1))],
    ]) {
      const bad = await attempt(write);
      expect(`${name} fails in words, unpacks nothing and never falls back to the internet`, !bad.r.ok && bad.r.message === 'Setup\'s copy of Pandoc is missing or damaged. Download the installer again' && asked === 0 && bad.f.calls.length === 0 && !fs.existsSync(bad.root + '/pandoc') && !fs.existsSync(path.join(bad.root, 'downloads')), bad.r.message);
    }
    Object.assign(zip, real);
  }

  console.log('uninstall removes only what Pomelo installed');
  {
    const root = tmp();
    touch(path.join(root, 'pyenv', 'Scripts', 'python.exe'));
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ pyenv: true, winget: [{ id: 'Python.Python.3.12', name: 'Python' }, { id: 'JohnMacFarlane.Pandoc', name: 'Pandoc' }] }));
    const f = fake();
    const r = await createInstaller({ root, run: f.run }).uninstall();
    const ids = f.named('winget').map((c) => c[c.indexOf('--id') + 1]);
    expect('uninstalls exactly the listed packages, newest first so Python goes last', ids.join() === 'JohnMacFarlane.Pandoc,Python.Python.3.12', ids.join());
    expect('LibreOffice (not on the list) is never touched', !ids.includes('TheDocumentFoundation.LibreOffice'));
    expect('the engines folder is gone', !fs.existsSync(root) && r.failed.length === 0, JSON.stringify(r));
  }
  {
    const root = tmp();
    touch(path.join(root, 'libreoffice', 'program', 'soffice.exe'));
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ pyenv: false, soffice: true, winget: [] }));
    const f = fake();
    const fractions = [];
    const r = await createInstaller({ root, run: f.run }).uninstall((text, fraction) => fractions.push(fraction));
    expect('the unpacked LibreOffice is removed by deleting its folder: no winget, no administrator permission', f.calls.length === 0 && r.removed.join() === 'LibreOffice' && r.failed.length === 0 && !fs.existsSync(root), JSON.stringify(r));
    expect('removal progress is reported as a fraction', fractions.length === 1 && fractions[0] === 0, JSON.stringify(fractions));
  }
  {
    const root = tmp(); touch(path.join(root, 'pyenv', 'Scripts', 'python.exe'));
    const inst = createInstaller({ root, run: fake().run });
    expect('a pack that was cut off before its record is still named and removed', inst.installed().join() === PACKS.python.label && (await inst.uninstall()).removed.join() === PACKS.python.label && !fs.existsSync(root));
  }
  {
    const root = tmp();
    const f = fake();
    const r = await createInstaller({ root, run: f.run }).uninstall();
    expect('nothing recorded -> nothing is uninstalled', f.calls.length === 0 && r.removed.length === 0 && r.failed.length === 0);
  }
  {
    const root = tmp();
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ pyenv: false, winget: [{ id: 'A.One', name: 'One' }, { id: 'B.Two', name: 'Two' }] }));
    const f = fake((cmd, args) => (args.includes('A.One') ? { code: 1, out: 'busy' } : null));
    const inst = createInstaller({ root, run: f.run });
    const r = await inst.uninstall();
    expect('a package that will not uninstall stays on the list for next time', r.failed.join() === 'One' && r.removed.join() === 'Two' && inst.readManifest().winget.map((w) => w.name).join() === 'One');
  }
  {
    // The manifest an install made with Pomelo 0.1.2 (the same format today): what is still installed is kept by id, not by name.
    const root = tmp();
    touch(path.join(root, 'pyenv', 'Scripts', 'python.exe'));
    touch(path.join(root, 'libreoffice', 'program', 'soffice.exe'));
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ winget: [{ id: 'Python.Python.3.12', name: 'Python' }, { id: 'JohnMacFarlane.Pandoc', name: 'Pandoc' }], pyenv: true, soffice: true }));
    const f = fake((cmd, args) => (args.includes('JohnMacFarlane.Pandoc') ? { code: 1, out: 'in use' } : null));
    const inst = createInstaller({ root, run: f.run });
    const r = await inst.uninstall();
    const m = inst.readManifest();
    expect('the Python environment and LibreOffice are removed, Python is uninstalled, Pandoc fails', r.removed.join() === 'PDF, OCR and HEIC components,LibreOffice,Python' && r.failed.join() === 'Pandoc', JSON.stringify(r));
    expect('only Pandoc stays on the manifest, and the flags for what is gone are cleared', m.winget.map((w) => w.id).join() === 'JohnMacFarlane.Pandoc' && m.pyenv === false && m.soffice === false, JSON.stringify(m));
    expect('and the names for the confirmation come from the manifest', inst.installed().join() === 'Pandoc');
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
})();
