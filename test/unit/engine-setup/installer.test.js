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

  console.log('LibreOffice: unpacked into Pomelo\'s own folder, never installed');
  {
    const root = tmp();
    const seen = [];
    const run = async (cmd, args, opts) => {
      if (cmd === 'winget') { opts.onLine('  ██████▒▒▒▒▒▒  90 MB / 360 MB'); touch(path.join(args[args.indexOf('--download-directory') + 1], 'LibreOffice.msi')); }
      return { code: 0, out: '' };
    };
    await createInstaller({ root, run, redetect: () => ({ soffice: 'x' }) }).install('soffice', (text, fraction) => seen.push(fraction));
    expect('a download shown as "90 MB / 360 MB" moves the bar (a quarter of the download share)', seen.some((f) => Math.abs(f - 0.0625) < 1e-9), JSON.stringify(seen));
  }
  {
    const root = tmp();
    // The fake plays winget (puts an MSI in the download folder) and msiexec (writes what an unpacked LibreOffice contains).
    const unused = ['help/index.html', 'readmes/README_en-US', 'LibreOffice.msi', 'share/extensions/dict-de/a.dic', 'program/resource/de/a.mo', 'program/resource/pt_BR/a.mo',
      'share/registry/Langpack-de.xcd', 'share/registry/res/registry_de.xcd', 'share/registry/res/fcfg_langpack_zh-CN.xcd', 'share/config/images_colibre.zip', 'share/gallery/a', 'share/autotext/a', 'share/basic/a', 'share/wizards/a', 'share/template/common/presnt/a.otp', 'program/wizards/a', 'program/python.exe', 'program/python313.dll', 'program/python-core-3.13.17/a'];
    const needed = ['program/soffice.exe', 'program/pyuno.pyd', 'program/resource/common/a', 'program/resource/en_GB/a.mo', 'share/extensions/dict-en/a.dic', 'share/extensions/nlpsolver/a', 'share/registry/main.xcd', 'share/registry/Langpack-en-US.xcd',
      'share/registry/res/registry_en-GB.xcd', 'share/registry/res/fcfg_langpack_en-US.xcd', 'share/config/soffice.cfg/a', 'share/template/common/internal/html.oth', 'share/template/common/l10n/ja_ott_normal.ott', 'share/fonts/a.ttf'];
    const f = fake((cmd, args) => {
      if (cmd === 'winget') touch(path.join(args[args.indexOf('--download-directory') + 1], 'LibreOffice.msi'));
      if (cmd === 'msiexec.exe') {
        const target = args.find((a) => a.startsWith('TARGETDIR=')).slice(11, -1);
        for (const p of [...unused, ...needed, 'System64/vcruntime140.dll']) touch(path.join(target, p));
      }
      return null;
    });
    const inst = createInstaller({ root, run: f.run, redetect: () => ({ soffice: path.join(root, 'libreoffice', 'program', 'soffice.exe') }) });
    const seen = [];
    const r = await inst.install('soffice', (text, fraction) => seen.push(fraction));
    const dl = f.named('winget')[0];
    const msi = f.named('msiexec.exe')[0];
    const target = path.join(root, 'libreoffice');
    expect('downloads the official package with winget, hash-checked by winget, without its dependencies', r.ok && dl[1] === 'download' && dl.includes('TheDocumentFoundation.LibreOffice') && dl.includes('--skip-dependencies'), dl.join(' '));
    expect('never runs the installer: no "winget install", no administrator permission', f.named('winget').every((c) => c[1] === 'download'));
    expect('unpacks the MSI with an administrative image into Pomelo\'s folder (path quoted for spaces)', msi[1] === '/a' && msi[3] === '/qn' && msi[4] === `TARGETDIR="${target}"` && /^".*LibreOffice\.msi"$/.test(msi[2]), msi.join(' '));
    const there = (p) => fs.existsSync(path.join(target, p));
    expect('drops what a conversion never uses: help, other languages, icons, clip art, templates, macros and its Python', !unused.some(there), unused.filter(there).join());
    expect('keeps soffice, English, the fonts and the templates HTML and CJK pages are opened with', needed.every(there), needed.filter((p) => !there(p)).join());
    expect('copies the C++ runtime next to soffice.exe', fs.existsSync(path.join(target, 'program', 'vcruntime140.dll')));
    expect('removes the downloaded installer', !fs.existsSync(path.join(root, 'downloads')));
    const warm = f.calls.find((c) => /soffice\.exe$/.test(c[0]));
    expect('warms LibreOffice up with a small conversion in the first private profile, after it is tidied', !!warm && f.calls.indexOf(warm) > f.calls.indexOf(msi) && warm[0] === path.join(target, 'program', 'soffice.exe') && warm.some((a) => /^-env:UserInstallation=file:\/\/\/.*lo-profile-1$/.test(a)) && warm.includes('--headless') && warm.includes('--convert-to'), warm && warm.join(' '));
    expect('is on the manifest, so uninstall removes the folder', inst.readManifest().soffice === true && inst.readManifest().winget.length === 0);
    expect('progress only moves forward and ends below 1 (done is reported by the caller)', seen.filter((x) => x !== undefined).every((x, i, a) => i === 0 || x >= a[i - 1]) && seen.some((x) => x >= 0.97));
  }
  {
    const root = tmp();
    const f = fake((cmd, args) => {
      if (cmd === 'winget') touch(path.join(args[args.indexOf('--download-directory') + 1], 'LibreOffice.msi'));
      if (cmd === 'msiexec.exe') touch(path.join(args.find((a) => a.startsWith('TARGETDIR=')).slice(11, -1), 'program', 'soffice.exe'));
      return /soffice\.exe$/.test(cmd) ? { code: 1, out: 'crashed' } : null;
    });
    const inst = createInstaller({ root, run: f.run, redetect: () => ({ soffice: 'x' }) });
    const r = await inst.install('soffice');
    expect('a warm-up that fails does not fail the install', r.ok && inst.readManifest().soffice === true && fs.existsSync(path.join(root, 'libreoffice', 'program', 'soffice.exe')), r.message);
  }
  {
    const root = tmp();
    const f = fake((cmd, args) => {
      if (cmd === 'winget') touch(path.join(args[args.indexOf('--download-directory') + 1], 'LibreOffice.msi'));
      if (cmd === 'msiexec.exe') { touch(path.join(args.find((a) => a.startsWith('TARGETDIR=')).slice(11, -1), 'program', 'half.dll')); return { code: 1603, out: '' }; }
      return null;
    });
    const inst = createInstaller({ root, run: f.run, redetect: () => ({}) });
    const r = await inst.install('soffice');
    expect('a failed unpack says so, leaves no half-unpacked copy and records nothing', !r.ok && /1603/.test(r.message) && !fs.existsSync(path.join(root, 'libreoffice')) && !fs.existsSync(path.join(root, 'downloads')) && !inst.readManifest().soffice, r.message);
  }
  {
    const root = tmp();
    const r1 = await createInstaller({ root, run: fake((cmd) => (cmd === 'winget' ? { code: -1, out: 'spawn winget ENOENT' } : null)).run }).install('soffice');
    expect('no winget: a plain explanation', !r1.ok && /winget/.test(r1.message), r1.message);
    const r2 = await createInstaller({ root, run: fake((cmd) => (cmd === 'winget' ? { code: 1, out: 'Download failed\nInstaller hash does not match' } : null)).run }).install('soffice');
    expect('a failed download reports the reason', !r2.ok && /hash does not match/.test(r2.message), r2.message);
    const r3 = await createInstaller({ root, run: fake().run }).install('soffice');
    expect('no installer file after the download -> error', !r3.ok && /no installer file/.test(r3.message), r3.message);
  }
  {
    const f = fake((cmd) => (cmd === 'winget' ? { code: -1, out: 'spawn winget ENOENT' } : null));
    await createInstaller({ root: tmp(), run: f.run }).install('soffice');
    expect('winget is registered once and tried once more before giving up', f.named('powershell.exe').length === 1 && f.named('winget').length === 2 && f.named('powershell.exe')[0].join(' ').includes('Add-AppxPackage -RegisterByFamilyName'), JSON.stringify(f.calls.map((c) => c[0])));
  }
  {
    let registered = false;
    const f = fake((cmd, args) => {
      if (cmd === 'powershell.exe') registered = true;
      if (cmd === 'winget' && !registered) return { code: -1, out: 'spawn winget ENOENT' };
      if (cmd === 'winget') touch(path.join(args[args.indexOf('--download-directory') + 1], 'LibreOffice.msi'));
      if (cmd === 'msiexec.exe') touch(path.join(args.find((a) => a.startsWith('TARGETDIR=')).slice(11, -1), 'program', 'soffice.exe'));
      return null;
    });
    const install = () => createInstaller({ root: tmp(), run: f.run, redetect: () => ({ soffice: 'x' }) }).install('soffice');
    const r = await install();
    expect('a new account that has not registered winget yet: it is registered and the install goes ahead', r.ok && f.named('winget').length === 2 && f.named('powershell.exe').length === 1, r.message);
    const again = await install();
    expect('and a registered winget is never asked to register again', again.ok && f.named('powershell.exe').length === 1, again.message);
  }

  console.log('python pack (PDF engine + OCR + HEIC)');
  const archive = PACKS.python.pack;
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
    const unpack = pandoc();
    const run = async (cmd, args, options) => {
      if (cmd === 'winget') { await gate; return { code: 1, out: 'offline' }; }
      return unpack.run(cmd, args, options);
    };
    const inst = createInstaller({ root, run, download: downloads(), redetect: () => ({ pandoc: 'p' }) });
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

  console.log('an update that adds an engine to the PDF pack');
  {
    const root = tmp();
    const inst = createInstaller({ root, run: fake().run });
    const old = { pdf: 'py', ocr: null, heic: 'py', soffice: null, pandoc: null };
    expect('no environment built by Pomelo: nothing to add, even when an engine is missing', inst.pending(old).length === 0);
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ winget: [], pyenv: true, soffice: false }));
    const p = inst.pending(old);
    expect('PDF found but OCR missing: the pack is named once, by the engine that is missing', p.length === 1 && p[0].key === 'ocr' && p[0].label === 'PDF, OCR and HEIC components', JSON.stringify(p));
    expect('everything found: nothing to add', inst.pending({ ...old, ocr: 'py' }).length === 0);
    expect('nothing found (environment gone): left alone, the Install button is for that', inst.pending({ pdf: null, ocr: null, heic: null }).length === 0);
    expect('engines that are not in this pack are never added (LibreOffice and Pandoc stay as the user left them)', inst.pending({ pdf: 'py', ocr: 'py', heic: 'py', soffice: null, pandoc: null }).length === 0);
    expect('before engines are detected the map is empty: nothing to add', inst.pending({}).length === 0);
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
