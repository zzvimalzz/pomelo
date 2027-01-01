// SPDX-License-Identifier: AGPL-3.0-or-later
// A page that a PDF stored turned is one turned text box in the Word file made from it (python/pdf_flow/builder_drawing.py, turned_page), and
// LibreOffice prints the text of a turned box upright. Such a page is printed from an upright copy, and turned in the PDF.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { DAMAGED, openZip, closeZip, readPart, copyPacked, createWriter } = require('../../lib/zip-parts');

const MAX_TEXT = 64 * 1024 * 1024;
const MARK = 'name="Page ';
const DEGREE = 60000;
// LibreOffice makes a sheet that is a point off a paper size that size, so a turned page is told from the others by 10 points of width for each quarter.
const OFF = 2;
const wider = (turn) => turn / 9;
const VERT = { vert: 90, vert270: 270 };
const START = '<wp:anchor';
const END = '</wp:anchor>';

const swapped = (tag) => tag.replace(/cx="(\d+)" cy="(\d+)"/, 'cx="$2" cy="$1"');
const offset = (value) => `<wp:posOffset>${Math.round(value)}</wp:posOffset>`;
const extent = (drawing) => /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(drawing)?.slice(1).map(Number);

function upright(drawing, turn, width, height) {
  const at = [...drawing.matchAll(/<wp:position[HV] relativeFrom="page">\s*<wp:posOffset>(-?\d+)<\/wp:posOffset>/g)].map((m) => Number(m[1]));
  const size = extent(drawing);
  if (at.length < 2 || !size) return drawing;
  const x = at[0] + size[0] / 2, y = at[1] + size[1] / 2;
  const [cx, cy] = { 90: [y, height - x], 180: [width - x, height - y], 270: [width - y, x] }[turn];
  const rot = /<a:xfrm\b[^<>]*? rot="(-?\d+)"/.exec(drawing), rigid = rot || drawing.includes('<pic:pic');
  const angle = rigid ? Number(rot?.[1] ?? 0) / DEGREE : VERT[/<wps:bodyPr\b[^<>]*? vert="(\w+)"/.exec(drawing)?.[1]] ?? 0;
  const left = (angle - turn + 360) % 360;
  let made = drawing.replace(/(<a:xfrm\b[^<>]*?) rot="-?\d+"/, '$1').replace(/(<wps:bodyPr\b[^<>]*?) vert="\w+"/, '$1');
  if (!rigid && turn !== 180) made = made.replace(/<wp:extent [^<>]*>/, swapped).replace(/<a:ext cx[^<>]*>/, swapped);
  if (!rigid && left % 180) made = made.replace('<wps:bodyPr', `<wps:bodyPr vert="${left === 90 ? 'vert' : 'vert270'}"`);
  else if (left && (rigid || made.includes('<wps:txbx'))) made = made.replace('<a:xfrm', `<a:xfrm rot="${left * DEGREE}"`);
  const [w, h] = extent(made), corner = [cx - w / 2, cy - h / 2];
  let n = 0;
  return made.replace(/<wp:posOffset>-?\d+<\/wp:posOffset>/g, (was) => (n < 2 ? offset(corner[n++]) : was));
}

function straighten(xml) {
  const pieces = xml.split(/<mc:Fallback>|<\/mc:Fallback>/).filter((_, i) => i % 2 === 0).join('').split(START), sheets = [];
  for (let i = 1; i < pieces.length; i++) {
    const head = pieces[i].split('<wps:txbx', 1)[0];
    const turn = /<wp:docPr\b[^<>]* name="Page \d+"/.test(head) && Number(/<a:xfrm\b[^<>]*? rot="(\d+)"/.exec(head)?.[1]) / DEGREE;
    const box = extent(head);
    if (!box || ![90, 180, 270].includes(turn)) continue;
    for (let sheet = false; i < pieces.length; i++) {
      const end = pieces[i].indexOf(END);
      if (end < 0) continue;
      let rest = pieces[i].slice(end);
      const size = !sheet && /<w:pgSz\b(?=[^<>]* w:w="(\d+)")(?=[^<>]* w:h="(\d+)")[^<>]*>/.exec(rest);
      if (size) {
        const w = Number(size[1]), h = Number(size[2]);
        const [wide, high] = turn === 180 ? [w, h] : [h, w];
        const tag = `<w:pgSz w:w="${wide + wider(turn) * 20}" w:h="${high}"${wide > high ? ' w:orient="landscape"' : ''}/>`;
        rest = rest.replace(size[0], tag);
        sheet = rest.slice(rest.indexOf(tag));
        sheets.push({ turn, width: wide / 20, height: high / 20 });
      } else if (sheet) sheet = rest;
      pieces[i] = upright(pieces[i].slice(0, end), turn, ...box) + rest;
      if (sheet && /<w:p[ >]/.test(sheet)) break;
    }
  }
  return { xml: pieces.join(START), sheets };
}

async function uprightCopy(src, dir) {
  let zip;
  try {
    zip = openZip(src);
    const main = zip.entries.find((e) => e.name === 'word/document.xml');
    if (!main || Math.max(main.size, main.packed) > MAX_TEXT) return null;
    const text = await readPart(zip, main, MAX_TEXT);
    if (!text.includes(MARK)) return null;
    const { xml, sheets } = straighten(text.toString('utf8'));
    if (!sheets.length) return null;
    fs.mkdirSync(dir);
    const file = path.join(dir, path.basename(src));
    const writer = createWriter(file);
    try {
      for (const entry of zip.entries) {
        if (entry !== main) { await writer.add(entry, entry, (write) => copyPacked(zip, entry, write)); continue; }
        const data = Buffer.from(xml), packed = zlib.deflateRawSync(data, { level: 1 });
        await writer.add(entry, { method: 8, crc: zlib.crc32(data), size: data.length, packed: packed.length }, (write) => write(packed));
      }
      writer.finish();
    } finally { writer.close(); }
    return { file, sheets };
  } catch (e) {
    if (e.code === DAMAGED) return null;
    throw e;
  } finally { if (zip) closeZip(zip); }
}

async function turnPages(pdf, sheets) {
  const { PDFDocument, degrees } = require('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(pdf), { updateMetadata: false });
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const sheet = sheets.find((s) => Math.abs(s.width + wider(s.turn) - width) < OFF && Math.abs(s.height - height) < OFF);
    if (!sheet) continue;
    page.setSize(sheet.width, sheet.height);
    page.setRotation(degrees(sheet.turn));
  }
  fs.writeFileSync(pdf, await doc.save());
}

module.exports = { uprightCopy, turnPages };
