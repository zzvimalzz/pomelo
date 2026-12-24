// SPDX-License-Identifier: AGPL-3.0-or-later
// The optional engines Pomelo can install, as four packs. The one place for their names, keys, weights and where they come from.
// An engine key (pdf, ocr, heic, soffice, pandoc, cutout) names the engine the user asked for; the pack is what gets installed.
// A pack is unpacked from zip into `folder` of the engines folder, and `program` is the file that says a copy is there.
// `flag` is the pack's key in manifest.json, for the two that have one. `inside` is the folder in the zip that holds the pack, when it is not the
// zip itself. `needs` is an engine of another pack that this one cannot work without, which is installed first when it is missing.
// weight is roughly the seconds an install takes, for one progress bar over several. The Python packages are in python/requirements.txt.

const PACKS = {
  // PDF, OCR and HEIC come from one private Python environment. pdf2docx is the name 0.1.0 to 0.1.2 used for pdf.
  python: {
    label: 'PDF, OCR and HEIC components', busy: 'the PDF, OCR and HEIC engine', short: 'the PDF components', weight: 45, keys: ['pdf', 'pdf2docx', 'ocr', 'heic', 'unlock'],
    check: 'pymupdf, docx, pillow_heif, rapidocr, msoffcrypto',                       // what must import once the packages are installed
    folder: 'pyenv', program: 'Scripts/python.exe', flag: 'pyenv',
    inUse: 'The PDF components are in use. Wait for conversions to finish and try again',
    // The archive .github/workflows/engine-pack.yml published. requirementsSha256 is that of the python/requirements.txt it was
    // built from, so a change to the packages needs a new archive, published and pinned here.
    zip: {
      url: 'https://github.com/zzvimalzz/pomelo/releases/download/pdf-engine-1/pomelo-pdf-engine-x64.zip',
      sha256: 'ca95ba40122c0a8ddf79821ac2f68d0c751613efca29106eb715a331287577ac',
      size: 163108323,
      requirementsSha256: 'd74fedecf186e223e715fbdfa3cdeaecf545dd807b8c094858946201e3c2214d',
    },
  },
  // The archive .github/workflows/engine-pack.yml publishes from the official MSI, unpacked into Pomelo's own folder.
  soffice: {
    label: 'LibreOffice', busy: 'LibreOffice', short: 'LibreOffice', weight: 60, keys: ['soffice'],
    folder: 'libreoffice', program: 'program/soffice.exe', flag: 'soffice',
    inUse: 'LibreOffice is in use. Wait for conversions to finish and try again',
    zip: {
      url: 'https://github.com/zzvimalzz/pomelo/releases/download/libreoffice-engine-1/pomelo-libreoffice-x64.zip',
      sha256: '5b7cb786a57b4b68cd04e8307d651c0e48a43c8459792158787706852bfef182',
      size: 212091583,
    },
  },
  // The official release archive, unpacked into Pomelo's own folder.
  pandoc: {
    label: 'Pandoc', busy: 'Pandoc', short: 'Pandoc', weight: 5, keys: ['pandoc'],
    folder: 'pandoc', program: 'pandoc.exe', inside: 'pandoc-3.14',
    inUse: 'Pandoc is in use. Wait for conversions to finish and try again',
    zip: {
      version: '3.14',
      url: 'https://github.com/jgm/pandoc/releases/download/3.14/pandoc-3.14-windows-x86_64.zip',
      sha256: '0144b96e8c7b023fd382ec5ef5bdc475e873f1019d6fa72502492df2c9a94a3b',
      size: 43614099,
    },
  },
  // The model that finds the subject of a picture, as tools/build-cut-out-pack.py makes it. It runs on the Python of the OCR engine.
  cutout: {
    label: 'Background removal', busy: 'background removal', short: 'background removal', weight: 10, keys: ['cutout'],
    folder: 'cutout', program: 'model.onnx', needs: 'ocr',
    inUse: 'Background removal is in use. Wait for it to finish and try again',
    zip: {
      url: 'https://github.com/zzvimalzz/pomelo/releases/download/cut-out-engine-1/pomelo-cut-out.zip',
      sha256: '10d9e96db3532d15652f9b7e6274a8075a3ca00f48a31bc6bfe9b5d8eda97d2e',
      size: 82029959,
    },
  },
};

// engine key -> pack id. No prototype, so a key from a page such as "constructor" finds nothing.
const PACK = { __proto__: null, ...Object.fromEntries(Object.entries(PACKS).flatMap(([id, p]) => p.keys.map((k) => [k, id]))) };

const installingText = (names) => `Installing ${new Intl.ListFormat('en-GB').format(names)}`;

module.exports = { PACKS, PACK, installingText };
