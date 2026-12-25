// SPDX-License-Identifier: AGPL-3.0-or-later
// Built-in converters for PDFs (pdf.js): text formats and EPUB from the extracted blocks, pages as images, and one image per slide.
const fs = require('fs');
const path = require('path');
const { uniquePath } = require('../../engine-kit/outputs');
const pdf = require('../../lib/pdfjs');
const epub = require('../../lib/epub');
const { newDeck } = require('../../lib/pptx');
const { blocksToHtml, writeBlocks } = require('../../lib/text-blocks');

// One image per slide, slide size = page size. Looks identical but is not editable text (LibreOffice gives editable slides).
async function pdfToPptx({ src, dir, base, onProgress }) {
  const sharp = require('sharp');
  const DPI = 150;
  let pptx;
  await pdf.renderPages(src, { format: 'jpg', dpi: DPI, onProgress }, async (image) => {
    const m = await sharp(image).metadata();
    pptx ??= newDeck(m.width / DPI, m.height / DPI);
    pptx.addSlide().addImage({ data: 'image/jpeg;base64,' + image.toString('base64'), x: 0, y: 0, w: m.width / DPI, h: m.height / DPI });
  });
  const out = uniquePath(dir, base, 'pptx');
  await pptx.writeFile({ fileName: out });
  return [out];
}

async function pdfRun({ src, to, dir, base, onProgress }) {
  if (to === 'pptx') return pdfToPptx({ src, dir, base, onProgress });
  if (to === 'png' || to === 'jpg') {
    const outs = [];
    let folder;
    await pdf.renderPages(src, { format: to, dpi: 200, onProgress }, (image, n, count) => {
      if (count > 1 && !folder) { folder = uniquePath(dir, `${base} (${to.toUpperCase()})`, ''); fs.mkdirSync(folder); }
      const out = folder ? path.join(folder, `${base}-${n}.${to}`) : uniquePath(dir, base, to);
      fs.writeFileSync(out, image);
      outs.push(out);
    });
    return outs;
  }
  const { pages } = await pdf.extractBlocks(src, onProgress);
  const out = uniquePath(dir, base, to);
  if (to === 'epub') { await epub.write(blocksToHtml(pages, base), { title: base }, out); return [out]; }
  await writeBlocks(pages, to, out, base);
  return [out];
}

const PDF_TO = ['txt', 'md', 'html', 'docx', 'png', 'jpg', 'epub', 'pptx'];

module.exports = { reads: (from) => from === 'pdf', writes: () => PDF_TO, run: pdfRun };
