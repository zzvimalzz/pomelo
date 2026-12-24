// SPDX-License-Identifier: AGPL-3.0-or-later
// engines/registry.js: detectEngines() builds the engines map from whatever each engine's detect() reports. The keys are a
// contract (settings, the installer and the planner read them), so they are checked under the 11 engine cases.
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
require('../../../src/features/conversion');
const loadedWithTheFeature = Object.keys(require.cache);
const { detectEngines, getEngines } = require('../../../src/features/conversion/engines/registry');
const { findPython, forgetPythons } = require('../../../src/features/conversion/engine-kit/python');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const KEYS = ['soffice', 'pandoc', 'pdf', 'ocr', 'unlock', 'cutout', 'heic', 'ffmpeg', 'sevenZip', 'oxipng'];
const CASES = { all: [], none: KEYS, ...Object.fromEntries(KEYS.map((k) => [`without-${k}`, [k]])) };

console.log('loading the feature');
const HEAVY = /node_modules[\\/](pdf-lib|docx|xlsx|mammoth|jszip|pdfjs-dist|sharp|@napi-rs|heic-convert|pptxgenjs)[\\/]/;
expect('loads no heavy library until a conversion needs one', !loadedWithTheFeature.some((f) => HEAVY.test(f)), loadedWithTheFeature.filter((f) => HEAVY.test(f))[0]);

console.log('the engines map under 12 cases');
for (const [name, missing] of Object.entries(CASES)) {
  // one fake engine per key, as the real ones are split (pdf-python answers for pdf and ocr)
  const fake = KEYS.map((k) => ({ detect: () => ({ [k]: missing.includes(k) ? null : `C:/engines/${k}.exe` }) }));
  const map = detectEngines(fake);
  const ok = Object.keys(map).join() === KEYS.join() && KEYS.every((k) => !!map[k] === !missing.includes(k));
  expect(`${name}: the ten keys, in order, found exactly where they should be`, ok, JSON.stringify(map));
}
expect('the map holds exactly the keys the engines report', Object.keys(detectEngines([{ detect: () => ({}) }])).length === 0 && Object.keys(detectEngines([{ detect: () => ({ pdf: null, ocr: null }) }])).join() === 'pdf,ocr');

console.log('finding a Python');
{
  const root = tmp.dir('pyfind');
  const touch = (...parts) => { const f = path.join(root, ...parts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  const store = touch('WindowsApps', 'Microsoft', 'WindowsApps', 'python.exe');
  const onPath = touch('bin', 'py.exe');
  const own = path.join(root, 'local', 'Pomelo', 'engines', 'pyenv', 'Scripts', 'python.exe');
  const has = { [onPath]: ['pymupdf', 'docx'], [own]: ['pymupdf', 'docx', 'rapidocr', 'msoffcrypto'] };
  const ran = [];
  const real = childProcess.execFileSync;
  childProcess.execFileSync = (py, args) => {
    ran.push(py);
    if (!(py in has)) throw new Error('not a Python');
    return JSON.stringify(Object.fromEntries(args.slice(args.indexOf('-c') + 2).map((m) => [m, has[py].includes(m)])));
  };
  const saved = { PATH: process.env.PATH, LOCALAPPDATA: process.env.LOCALAPPDATA };
  const exists = fs.existsSync;
  const vendor = path.join(__dirname, '..', '..', '..', 'vendor');
  fs.existsSync = (p) => !String(p).startsWith(vendor) && exists(p);      // a developer's own environment would be found too
  process.env.PATH = [path.dirname(store), path.join(root, 'bin')].join(path.delimiter);
  process.env.LOCALAPPDATA = path.join(root, 'local');
  try {
    forgetPythons();
    expect('the Python on PATH that has the packages is found', findPython('pymupdf, docx') === onPath);
    expect('one without OCR is not offered for OCR', findPython('rapidocr') === null);
    expect('the Store placeholder is never started', !ran.includes(store), ran.join());
    expect('a Python is run once however many engines ask', ran.filter((p) => p === onPath).length === 1, String(ran.length));

    touch('local', 'Pomelo', 'engines', 'pyenv', 'Scripts', 'python.exe');
    forgetPythons();
    ran.length = 0;
    expect('Pomelo\'s own environment wins when it has everything', findPython('pymupdf, docx, rapidocr') === own && findPython('pymupdf, msoffcrypto') === own);
    expect('and then nothing else needs to be run for it', !ran.includes(onPath), ran.join());
    detectEngines([]);
    ran.length = 0;
    findPython('pymupdf, docx');
    expect('a new detection pass asks again', ran.includes(own), ran.join());

    const base = path.dirname(touch('base', 'python.exe'));
    const packages = path.join(root, 'local', 'Pomelo', 'engines', 'pyenv', 'Lib', 'site-packages');
    for (const name of ['pymupdf', 'docx']) fs.mkdirSync(path.join(packages, name), { recursive: true });
    const config = (system) => fs.writeFileSync(path.join(root, 'local', 'Pomelo', 'engines', 'pyenv', 'pyvenv.cfg'), `home = ${base}\r\ninclude-system-site-packages = ${system}\r\nversion = 3.12.10\r\n`);
    config(false);
    forgetPythons();
    ran.length = 0;
    expect('an environment\'s packages are read from its folder', findPython('pymupdf, docx') === own && findPython('rapidocr') !== own);
    expect('without starting its Python', !ran.includes(own), ran.join());

    config(true);
    forgetPythons();
    ran.length = 0;
    expect('one that also uses the system\'s packages is asked instead', findPython('rapidocr') === own && ran.includes(own), ran.join());

    config(false);
    fs.rmSync(path.join(base, 'python.exe'));
    forgetPythons();
    ran.length = 0;
    expect('one whose Python was removed offers nothing', findPython('pymupdf, docx') !== own && !ran.includes(own), ran.join());

    process.env.PATH = path.dirname(store);
    fs.rmSync(path.join(root, 'local'), { recursive: true });
    detectEngines([]);
    ran.length = 0;
    expect('with no Python anywhere nothing is found', findPython('pymupdf, docx') === null && findPython('pillow_heif, PIL') === null);
    expect('and nothing is run', ran.length === 0, ran.join());
  } finally {
    childProcess.execFileSync = real;
    fs.existsSync = exists;
    Object.assign(process.env, saved);
  }
}

console.log('the real engines');
{
  const started = [];
  const real = childProcess.execFileSync;
  childProcess.execFileSync = (py, ...rest) => { started.push(py); return real(py, ...rest); };
  const map = detectEngines();
  childProcess.execFileSync = real;
  expect('the keys are the same ten', Object.keys(map).join() === KEYS.join(), Object.keys(map).join());
  expect('each is a path or null', Object.values(map).every((v) => v === null || typeof v === 'string'));
  expect('getEngines() returns that same object', getEngines() === map);
  expect('FFmpeg and 7-Zip ship with Pomelo, so they are always found', !!map.ffmpeg && !!map.sevenZip);
  expect('detection runs each Python once, not once per engine', new Set(started).size === started.length, started.join());
}

finish();
