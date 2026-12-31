// SPDX-License-Identifier: AGPL-3.0-or-later
// Packages the app with its own Electron into dist/Pomelo-win32-x64/Pomelo.exe (what the installer installs).   npm run package
// The app is one asar archive, so there are few files to write and scan. What another program or a native library opens by path is
// unpacked next to it, in resources/app.asar.unpacked.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');

// Everything the running app needs is shipped; development folders and files are left out (paths start with "/").
const IGNORE = [
  /^\/(\.git|\.github|\.claude|dist|docs|test|tools|installer|site|vendor)(\/|$)/,
  /^\/(\.editorconfig|\.gitattributes|\.gitignore|\.npmrc|AGENTS\.md|CLAUDE\.md|\.env[^/]*|eslint\.config\.js|package-lock\.json|Start Pomelo\.bat)$/,
  /^\/(README|CONTRIBUTING|CLA|CODE_OF_CONDUCT|SECURITY)\.md$/,     // LICENSE, THIRD_PARTY_NOTICES.md and CHANGELOG.md (the release history in Settings) ship
  /^\/(src|python|native)\/.*\.md$/,                                         // developer notes next to the code
  /^\/native\/bin\/.*\.source$/,
  /^\/assets\/(screenshots|icon\.ico)/,
  /^\/python\/(.*\/)?__pycache__(\/|$)/,
  /^\/node_modules\/.*\.(map|[cm]?ts)$/,
  /^\/node_modules\/(.*\/)?(@types|test|tests|__tests__|example|examples|docs|\.github)(\/|$)/,
  // Builds for browsers and other module loaders. What stays is what require() and the PDF window's URLs resolve to.
  /^\/node_modules\/(.*\/)?pdf-lib\/(es|dist|src|ts3\.4)(\/|$)/,
  /^\/node_modules\/docx\/dist\/.*\.(mjs|umd\.cjs|iife\.js)$/,
  /^\/node_modules\/pptxgenjs\/dist\/pptxgen\.(bundle|es|min)\.js$/,
  /^\/node_modules\/xlsx\/(bin\/|xlsx\.mjs$|xlsxworker\.js$|dist\/(?!cpexcel\.js$|LICENSE$))/,
  /^\/node_modules\/underscore\/(amd|cjs|modules|underscore(-esm|-umd)?(-min)?\.js|underscore-node\.mjs)(\/|$)/,
  /^\/node_modules\/mammoth\/(browser|mammoth\.browser(\.min)?\.js)(\/|$)/,
  /^\/node_modules\/libheif-js\/(libheif\/libheif\.js|libheif-wasm\/(libheif\.js|libheif\.wasm|libheif-bundle\.mjs))$/,
  /^\/node_modules\/pdfjs-dist\/(image_decoders|types|webpack\.mjs|legacy\/(image_decoders|web|webpack\.mjs)|build\/(?!pdf(\.worker)?\.min\.mjs$)|legacy\/build\/(?!pdf(\.worker)?\.mjs$))/,
];

// Markdown in node_modules is documentation, except where a README is the only copy of a package's licence text.
function dropDocs(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const hasLicence = entries.some((e) => /^(licen[cs]e|copying)/i.test(e.name));
  for (const e of entries) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) dropDocs(file);
    else if (/\.(md|markdown)$/i.test(e.name) && !/^(licen[cs]e|copying|notice|authors)/i.test(e.name) && (hasLicence || !/^readme/i.test(e.name))) fs.rmSync(file);
  }
}

const UNPACKED = ['native/bin/ffmpeg.exe', 'native/bin/7za.exe', 'native/bin/oxipng.exe', 'native/bin/exiftool/exiftool.pl', 'native/bin/exiftool/lib/Image/ExifTool.pm', 'native/bin/forensic/binwalk.wasm', 'native/bin/forensic/ruby.wasm', 'native/bin/forensic/ruby.files', 'native/bin/forensic/extract.wasm', 'native/bin/pomelo-input.exe', 'native/bin/pomelo-desktop.exe', 'python/helper.py', 'python/requirements.txt', 'node_modules/@napi-rs/canvas-win32-x64-msvc/icudtl.dat'];

// Loads every library from the finished package, so that a file left out above, or moved by a dependency update, fails the build.
const LOAD_ALL = `
const path = require('path');
const load = require('module').createRequire(path.join(process.argv[1], 'package.json'));
(async () => {
  for (const name of Object.keys(load('./package.json').dependencies)) if (name !== 'pdfjs-dist') load(name);
  for (const file of ['pdf.mjs', 'pdf.worker.mjs']) await import(require('url').pathToFileURL(load.resolve('pdfjs-dist/legacy/build/' + file)).href);
  for (const file of ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs', 'web/pdf_viewer.mjs', 'web/pdf_viewer.css']) load.resolve('pdfjs-dist/' + file);
})().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
`;

function check(dir) {
  const missing = UNPACKED.filter((file) => !fs.existsSync(path.join(dir, 'resources', 'app.asar.unpacked', file)));
  if (missing.length) throw new Error(`not unpacked from the archive: ${missing.join(', ')}`);
  execFileSync(path.join(dir, 'Pomelo.exe'), ['-e', LOAD_ALL, path.join(dir, 'resources', 'app.asar')], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  console.log('every library loads from the package');
}

packager({
  dir: root,
  out: path.join(root, 'dist'),
  name: 'Pomelo',
  platform: 'win32',
  arch: 'x64',
  asar: { unpack: '*.{node,dll,exe,dat}', unpackDir: '{python,native/bin/exiftool,native/bin/forensic}' },
  prune: true,
  overwrite: true,
  icon: path.join(root, 'assets', 'icon.ico'),
  appVersion: pkg.version,
  appCopyright: 'Copyright (C) 2026 Vimal, AGPL-3.0-or-later',
  ignore: IGNORE,
  afterPrune: [({ buildPath }) => dropDocs(path.join(buildPath, 'node_modules'))],
  win32metadata: {
    CompanyName: 'Vimal',
    FileDescription: 'Pomelo file converter',
    ProductName: 'Pomelo',
    OriginalFilename: 'Pomelo.exe',
  },
}).then(([dir]) => { check(dir); console.log(`packaged: ${dir}`); }).catch((e) => { console.error(e.message); process.exit(1); });
