// SPDX-License-Identifier: AGPL-3.0-or-later
// Plain-language reason for "the wheel has nothing to offer for this selection".
const { extOf, groupOf } = require('./formats');

const filesOf = (ext) => (ext === 'folder' ? 'folders' : ext ? `.${ext} files` : 'these files');

function explainNoTargets(files) {
  const exts = [...new Set(files.map(extOf))];
  if (exts.length > 1) return { title: 'These items are different kinds', detail: 'Select items of the same kind, for example all documents or all images.' };
  const ext = exts[0];
  if (ext === 'lnk') return { title: "Shortcuts can't be converted", detail: 'Drag the file the shortcut points to instead.' };
  const what = filesOf(ext);
  if (!groupOf(ext)) return { title: `Can't convert ${what}`, detail: "Pomelo doesn't support this format yet." };
  return { title: `No converter available for ${what}`, detail: 'Open Pomelo settings to see which engines to add.' };
}

function explainNoTools(files, canConvert) {
  const exts = [...new Set(files.map(extOf))];
  if (exts.length > 1) return { title: "Can't compress these files", detail: "Pomelo can't compress this file type yet." };
  const ext = exts[0];
  if (ext === 'pdf' && !canConvert('pdf', 'compress')) return { title: 'Compressing PDFs needs the PDF engine', detail: 'Open Pomelo settings to add it.' };
  if (ext === 'heic' && !canConvert('heic', 'compress')) return { title: 'Compressing .heic files needs the HEIC engine', detail: 'Open Pomelo settings to add it.' };
  const title = `Can't compress ${filesOf(ext)}`;
  if (ext === 'bmp') return { title, detail: 'Convert it to PNG to make it smaller.' };
  if (ext === 'wav' || ext === 'aiff') return { title, detail: 'Convert it to FLAC to make it smaller.' };
  return { title, detail: "Pomelo can't compress this file type yet." };
}

module.exports = { explainNoTargets, explainNoTools };
