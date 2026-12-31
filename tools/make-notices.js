// SPDX-License-Identifier: AGPL-3.0-or-later
// Regenerates THIRD_PARTY_NOTICES.md: every npm package that ships with Pomelo (read from node_modules),
// plus the programs and Python packages it runs. Run it after changing dependencies.   node tools/make-notices.js
const fs = require('fs');
const path = require('path');
const checker = require('license-checker-rseidelsohn');
const { TOOLS } = require('./fetch-tools');
const { PACKS } = require('../src/features/engine-setup/packs');

const root = path.join(__dirname, '..');

const LIBREOFFICE = /^\$version = '([\d.]+)'/m.exec(fs.readFileSync(path.join(__dirname, 'build-libreoffice-pack.ps1'), 'utf8'))[1];
const PANDOC = PACKS.pandoc.zip.version;
const FORENSIC = fs.readFileSync(path.join(__dirname, 'build-forensic-tools.py'), 'utf8');
const [BINWALK, ZSTEG] = ['binwalk', 'zsteg'].map((name) => new RegExp(`"${name}", "([\\d.]+)"`).exec(FORENSIC)[1]);

// Programs started as separate processes. Versions are the ones the tests were run with.
const shipped = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
const PROGRAMS = [
  ['Electron', 'MIT (bundles Chromium and Node.js under their own licences)', 'https://www.electronjs.org', 'the app shell'],
  [`LibreOffice ${LIBREOFFICE}`, 'MPL-2.0', 'https://www.libreoffice.org', 'optional, in the Windows installer: Office formats and PDF export'],
  [`Pandoc ${PANDOC}`, 'GPL-2.0-or-later', 'https://pandoc.org', 'optional, in the Windows installer: Markdown, HTML, RTF, ODT, EPUB'],
  [`FFmpeg ${shipped.FFmpeg.version} (gyan.dev "essentials" GPL build)`, 'GPL-3.0-or-later', 'https://ffmpeg.org', 'video and audio'],
  [`7-Zip ${shipped['7-Zip'].version} (7za from 7-Zip Extra, without the unRAR code)`, 'LGPL-2.1-or-later, parts BSD-3-Clause', 'https://www.7-zip.org', 'zip, 7z and tar archives'],
  [`oxipng ${shipped.oxipng.version}`, 'MIT', 'https://github.com/shssoichiro/oxipng', 'making PNG files smaller without changing a pixel'],
  [`ExifTool ${shipped.ExifTool.version} (with Strawberry Perl)`, 'GPL-1.0-or-later or Artistic-1.0-Perl, for ExifTool and for Perl', 'https://exiftool.org', 'reading and changing the details in pictures'],
  [`binwalk ${BINWALK}, as WebAssembly (with liblzma)`, 'MIT; liblzma: public domain', 'https://github.com/ReFirmLabs/binwalk', 'finding files inside a picture'],
  [`zsteg ${ZSTEG}, as WebAssembly (with zpng, iostruct, rainbow and Ruby 3.4)`, 'MIT; Ruby: Ruby or BSD-2-Clause', 'https://github.com/zed-0xff/zsteg', 'finding what is hidden in the lowest bits of a picture'],
  ['stegseek 0.6 extractor, as WebAssembly', 'GPL-2.0-or-later, with libmcrypt and mhash (LGPL), libjpeg-turbo (IJG and BSD) and zlib', 'https://github.com/RickdeJager/stegseek', 'extracting a file with a known passphrase'],
  ['bsdtar / libarchive (tar.exe shipped with Windows 10 and 11)', 'BSD-2-Clause', 'https://www.libarchive.org', 'reading RAR archives'],
];

// What the PDF engine pack holds (tools/build-engine-pack.ps1), which the installer carries. The pinned packages
// come from python/requirements.txt; the versions of the others are the ones the published pack was built with.
const PYTHON = [
  ['PyMuPDF', '1.28.2', 'AGPL-3.0-or-later or Artifex commercial'], ['python-docx', '1.2.0', 'MIT'], ['lxml', '6.2.1', 'BSD-3-Clause (the wheel includes libxml2 and libxslt, MIT, and libiconv, LGPL-2.1)'],
  ['RapidOCR', '3.10.0', 'Apache-2.0 (its PP-OCR models, PaddleOCR / RapidAI: Apache-2.0)'], ['ONNX Runtime', '1.31.1', 'MIT'],
  ['opencv-python-headless', '5.1.0.95', 'Apache-2.0 (the wheel includes FFmpeg, LGPL-2.1-or-later)'],
  ['NumPy', '2.5.5', 'BSD-3-Clause and others (the wheel includes OpenBLAS, BSD-3-Clause, and the GCC runtime, GPL-3.0 with the GCC exception)'],
  ['Shapely', '2.2.0', 'BSD-3-Clause (the wheel includes GEOS, LGPL-2.1)'],
  ['pyclipper', '1.4.0', 'MIT'], ['PyYAML', '6.0.4', 'MIT'], ['OmegaConf', '2.4.0', 'BSD-3-Clause'], ['colorlog', '6.12.0', 'MIT'],
  ['tqdm', '4.70.1', 'MPL-2.0 AND MIT'], ['requests', '2.34.2', 'Apache-2.0'], ['urllib3', '2.8.0', 'MIT'], ['idna', '3.22', 'BSD-3-Clause'],
  ['charset-normalizer', '3.5.3', 'MIT'], ['certifi', '2026.11.20', 'MPL-2.0'], ['flatbuffers', '25.12.19', 'Apache-2.0'], ['protobuf', '7.37.0', 'BSD-3-Clause'],
  ['packaging', '26.4', 'Apache-2.0 OR BSD-2-Clause'], ['six', '1.17.0', 'MIT'], ['colorama', '0.4.6', 'BSD-3-Clause'],
  ['pillow-heif', '1.8.1', 'BSD-3-Clause (the wheel includes libheif LGPL-3.0, libde265 LGPL-3.0, the x265 encoder GPL-2.0-or-later and the GCC runtime, GPL-3.0 with the GCC exception)'],
  ['Pillow', '13.0.0', 'MIT-CMU'], ['typing_extensions', '4.16.0', 'PSF-2.0'],
  ['msoffcrypto-tool', '6.1.0', 'MIT'], ['cryptography', '51.0.1', 'Apache-2.0 OR BSD-3-Clause'], ['olefile', '0.47', 'BSD-2-Clause'],
  ['cffi', '2.1.1', 'MIT-0'], ['pycparser', '3.12', 'BSD-3-Clause'],
];

// The models Pomelo runs with those packages.
const MODELS = [['BiRefNet_lite', 'MIT', 'https://github.com/ZhengPeng7/BiRefNet', 'optional, in the Windows installer: finding the subject of a picture, to remove its background']];

// The licence text oxipng's release archive carries (LICENSE.txt), which the MIT licence asks to travel with the program.
const OXIPNG_LICENCE = `The MIT License (MIT)
Copyright (c) 2016 Joshua Holmer

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

// The GPL and LGPL parts of that pack, with where the source of the exact version is.
const PACK_SOURCES = [
  ['PyMuPDF 1.28.2', 'https://pypi.org/project/PyMuPDF/1.28.2/#files'],
  ['MuPDF 1.28.2 (inside PyMuPDF)', 'https://github.com/ArtifexSoftware/mupdf/tree/1.28.2'],
  ['libheif 1.23.6', 'https://github.com/strukturag/libheif/tree/v1.23.6'],
  ['libde265 1.1.3', 'https://github.com/strukturag/libde265/tree/v1.1.3'],
  ['x265 4.3', 'https://github.com/Multicorewareinc/x265/tree/4.3'],
  ['GEOS 3.14.1', 'https://github.com/libgeos/geos/tree/3.14.1'],
  ['FFmpeg as built for OpenCV 5.1.0', 'https://github.com/opencv/opencv_3rdparty and https://ffmpeg.org/download.html'],
  ['libiconv (inside lxml)', 'https://ftp.gnu.org/gnu/libiconv/'],
  ['GCC runtime libraries (inside NumPy and pillow-heif)', 'https://gcc.gnu.org/releases.html'],
];

// Every package a pack is built from must be listed here at the same version, so the notices cannot drift from what the installer installs.
const norm = (n) => n.toLowerCase().replace(/[-_. ]/g, '');
const pins = ['python/requirements.txt', 'tools/requirements.lock'].flatMap((list) => fs.readFileSync(path.join(root, list), 'utf8').split(/\r?\n/)).map((l) => /^([\w.-]+)==([\w.]+)( \\)?$/.exec(l.trim())).filter(Boolean);
const drift = pins.filter(([, name, version]) => !PYTHON.some(([n, v]) => norm(n) === norm(name) && v === version));
if (drift.length) { console.error('python/requirements.txt or tools/requirements.lock pins that THIRD_PARTY_NOTICES does not list at that version: ' + drift.map(([, n, v]) => `${n}==${v}`).join(', ')); process.exit(1); }

// Not allowed: licences that are not open source or that conflict with AGPL-3.0-or-later.
const FORBIDDEN = /PolyForm|Noncommercial|Commons-Clause|SSPL|BUSL|Proprietary|UNLICENSED|CC-BY-NC/i;

checker.init({ start: root, production: true, excludePrivatePackages: true }, (err, packages) => {
  if (err) throw err;
  const rows = Object.entries(packages)
    .map(([id, p]) => ({ id, licenses: [].concat(p.licenses).join(', '), repo: p.repository || '' }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const bad = rows.filter((r) => FORBIDDEN.test(r.licenses));
  if (bad.length) { console.error('Licence problem:\n' + bad.map((r) => `  ${r.id}: ${r.licenses}`).join('\n')); process.exit(1); }

  const md = [
    '# Third-party notices',
    '',
    'Pomelo is licensed under the [GNU AGPL v3 or later](LICENSE). It builds on the open-source software listed here, each under its own licence. This file is generated by `node tools/make-notices.js`; do not edit it by hand.',
    '',
    '## Programs Pomelo runs',
    '',
    '| Program | Licence | Used for |',
    '| --- | --- | --- |',
    ...PROGRAMS.map(([n, l, url, why]) => `| [${n}](${url}) | ${l} | ${why} |`),
    '',
    'The Windows installer carries LibreOffice and Pandoc, and Settings downloads the same archives. Copies you installed yourself are detected and used too. FFmpeg, 7-Zip, oxipng, ExifTool, binwalk, zsteg and the stegseek extractor are downloaded by `npm install` (`tools/fetch-tools.js`, which checks each against its published SHA-256).',
    '',
    '## Source code of the programs Pomelo ships',
    '',
    'The installer includes FFmpeg, 7-Zip, oxipng, ExifTool, binwalk, zsteg, the stegseek extractor, LibreOffice and Pandoc as separate programs. Their source code is available from:',
    '',
    ...TOOLS.map((t) => `- ${t.name} ${t.version}: <${t.source}>. The build in the installer is the one at <${t.url}>.`),
    `- LibreOffice ${LIBREOFFICE}: <https://downloadarchive.documentfoundation.org/libreoffice/old/${LIBREOFFICE}/src/>. The build in the installer is its official one without the parts a conversion never uses, from <${PACKS.soffice.zip.url}>; its licence texts are at the top of that archive.`,
    `- Pandoc ${PANDOC}: <https://github.com/jgm/pandoc/archive/refs/tags/${PANDOC}.tar.gz>. The build in the installer is the one at <${PACKS.pandoc.zip.url}>.`,
    '',
    'The LGPL libraries in the npm list below (libvips in `@img/sharp-win32-x64`, `libheif-js`) have their source at the repositories linked there. If any of these links stops working, open an issue at <https://github.com/zzvimalzz/pomelo/issues> and the source for the version you have will be provided.',
    '',
    'ExifTool comes with Strawberry Perl, whose source is at <https://strawberryperl.com>; the licence texts of both are in the `exiftool` folder. The names and places of towns in it come from [GeoNames](https://www.geonames.org) under the [Creative Commons Attribution 4.0 licence](https://creativecommons.org/licenses/by/4.0/), in the shortened form ExifTool gives them. The licence texts of binwalk, zsteg, the stegseek extractor and what they are built with are in the `forensic` folder, and `tools/build-forensic-tools.py` says where their source is and what is changed.',
    '',
    '## Licence of oxipng',
    '',
    ...OXIPNG_LICENCE.split('\n').map((line) => (line ? `    ${line}` : line)),
    '',
    '## The PDF engine pack (optional PDF, OCR and HEIC engines)',
    '',
    'The Windows installer carries one archive, which Pomelo\'s Install button also downloads; it is published with the releases at <https://github.com/zzvimalzz/pomelo/releases>. It holds Python 3.12 for Windows from python.org ([PSF licence](https://docs.python.org/3.12/license.html)), the Microsoft Visual C++ runtime files that Python and the packages need (redistributable under the [Microsoft Visual Studio licence terms](https://visualstudio.microsoft.com/license-terms/)) and the packages below. The licence texts are in its `LICENSES` folder. `npm run setup:pdf` installs the same packages from PyPI.',
    '',
    '| Package | Version | Licence |',
    '| --- | --- | --- |',
    ...PYTHON.map(([n, v, l]) => `| ${n} | ${v} | ${l} |`),
    '',
    'Source code of the GPL and LGPL parts:',
    '',
    ...PACK_SOURCES.map(([n, where]) => `- ${n}: ${where.split(' and ').map((url) => `<${url}>`).join(' and ')}`),
    '',
    '## The background removal pack (optional)',
    '',
    `The Windows installer carries this archive too, and Pomelo's Install button downloads it from <${PACKS.cutout.zip.url}>. It holds one model and its licence text, and is made from the published ONNX file by \`tools/build-cut-out-pack.py\`, which says what is changed.`,
    '',
    '| Model | Licence | Used for |',
    '| --- | --- | --- |',
    ...MODELS.map(([n, l, url, why]) => `| [${n}](${url}) | ${l} | ${why} |`),
    '',
    `## npm packages (${rows.length})`,
    '',
    'Everything installed by `npm install --omit=dev`, including transitive dependencies. The full licence text of each package is in its folder under `node_modules` and must travel with any redistributed copy.',
    '',
    '| Package | Licence |',
    '| --- | --- |',
    ...rows.map((r) => `| ${r.repo ? `[${r.id}](${r.repo})` : r.id} | ${r.licenses} |`),
    '',
  ].join('\n');

  fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), md);
  console.log(`THIRD_PARTY_NOTICES.md written: ${rows.length} npm packages, ${PROGRAMS.length} programs, ${PYTHON.length} Python packages`);
});
