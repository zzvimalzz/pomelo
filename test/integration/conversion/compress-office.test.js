// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for Word, Excel, PowerPoint, OpenDocument and EPUB files: every part is kept in its place and byte for byte, except the JPEG and PNG pictures,
// which get smaller and are scaled down to the size the document shows them at. Macros stay as they are, and protected, signed and damaged files are
// refused with a reason and leave nothing behind.   node test/integration/conversion/compress-office.test.js
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const sharp = require('sharp');
const convert = require('../../../src/features/conversion');
const { openZip, closeZip, createWriter } = require('../../../src/features/conversion/lib/zip-parts');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const reasonOf = (promise) => promise.then(() => null, (e) => e.message);
const EMU = 914400;

async function noisy(width, height, format) {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 7;
  for (let i = 0; i < raw.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; raw[i] = (seed >> 16) & 255; }
  const img = sharp(raw, { raw: { width, height, channels: 3 } });
  return format === 'png' ? img.png({ compressionLevel: 1 }).toBuffer() : img.jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).toBuffer();
}

const drawing = (id, inches) => `<w:drawing><wp:inline><wp:extent cx="${Math.round(inches * EMU)}" cy="${Math.round(inches * EMU * 0.75)}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
const rel = (id, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`;

async function save(file, parts, order = Object.keys(parts)) {
  const zip = new JSZip();
  for (const name of order) zip.file(name, parts[name], { compression: name === 'mimetype' ? 'STORE' : 'DEFLATE' });
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 1 } }));
  return file;
}

const read = async (file) => {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const parts = {};
  for (const name of Object.keys(zip.files)) if (!zip.files[name].dir) parts[name] = await zip.file(name).async('nodebuffer');
  return { zip, parts, names: Object.keys(zip.files) };
};
const entriesOf = (file) => { const z = openZip(file); const out = z.entries.map((e) => ({ name: e.name, method: e.method })); closeZip(z); return out; };

(async () => {
  const dir = tmp.dir('compress-office');
  const f = (name) => path.join(dir, name);
  const photo = await noisy(1600, 1200, 'jpg');
  const logo = await noisy(1200, 900, 'png');
  const sheet = Buffer.from('<row><c>12345</c><c>hello world</c></row>'.repeat(60000));
  const emf = Buffer.alloc(30000, 3);
  const thumbnail = await noisy(300, 200, 'jpg');
  const docx = {
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': `<w:document><w:body>${drawing('rId1', 2)}${drawing('rId2', 2)}${drawing('rId1', 4)}${drawing('rId4', 1)}</w:body></w:document>`,
    'word/_rels/document.xml.rels': `<Relationships>${rel('rId1', 'media/photo.jpg')}${rel('rId2', 'media/logo.png')}${rel('rId3', 'media/shape.emf')}${rel('rId4', 'media/photo.jpg')}</Relationships>`,
    'word/media/photo.jpg': photo, 'word/media/logo.png': logo, 'word/media/shape.emf': emf, 'word/styles.xml': sheet, 'docProps/thumbnail.jpeg': thumbnail,
  };
  const widthOf = async (buf) => (await sharp(buf).metadata()).width;
  const squeeze = (file, options) => convert.convertFile(file, 'compress', options);
  const refused = async (file, reason) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(file));
    expect(`${path.basename(file)} is refused: "${reason}"`, said === reason, said);
    expect('and no file is left behind', fs.readdirSync(dir).length === before);
  };

  console.log('a Word file keeps its parts, and its pictures come down to the size the page shows');
  const original = f('report.docx');
  await save(original, docx);
  const before = fs.readFileSync(original);
  const [out] = await squeeze(original, { level: 3 });
  const result = await read(out);
  const source = await read(original);
  expect('the result is a new file called report.pomelo.docx', path.basename(out) === 'report.pomelo.docx');
  expect('it is much smaller', fs.statSync(out).size < fs.statSync(original).size / 3, `${fs.statSync(original).size} to ${fs.statSync(out).size}`);
  expect('the source file is untouched', fs.readFileSync(original).equals(before));
  expect('it holds the same parts in the same order', JSON.stringify(result.names) === JSON.stringify(source.names));
  expect('every part that is not a JPEG or PNG is byte for byte the same', Object.keys(source.parts).filter((n) => !/\.(jpg|png)$/.test(n)).every((n) => result.parts[n].equals(source.parts[n])));
  expect('the picture used at 2 and 4 inches is scaled to the larger one at 150 dpi', await widthOf(result.parts['word/media/photo.jpg']) === 600);
  expect('the picture used once at 2 inches is scaled to 300 pixels', await widthOf(result.parts['word/media/logo.png']) === 300);
  expect('the thumbnail is not touched', result.parts['docProps/thumbnail.jpeg'].equals(thumbnail));

  console.log('the best quality stop keeps the size in pixels and the smallest scales further');
  const [best] = await squeeze(original, { level: 5 });
  const bestParts = (await read(best)).parts;
  expect('at stop 5 the pictures keep their pixels', await widthOf(bestParts['word/media/photo.jpg']) === 1600 && await widthOf(bestParts['word/media/logo.png']) === 1200);
  expect('and are still smaller', bestParts['word/media/photo.jpg'].length < photo.length && bestParts['word/media/logo.png'].length <= logo.length);
  const [smallest] = await squeeze(original, { level: 1 });
  expect('at stop 1 a 4 inch picture is 400 pixels wide', await widthOf((await read(smallest)).parts['word/media/photo.jpg']) === 400);
  expect('and the file is smaller than at stop 3', fs.statSync(smallest).size < fs.statSync(out).size);

  console.log('a picture that a part could not be matched to is left at its size');
  const odd = f('odd.docx');
  await save(odd, { ...docx, 'word/document.xml': docx['word/document.xml'].replace('<w:body>', '<w:body><w:pict><v:imagedata r:id="rId2"/></w:pict>').replace(drawing('rId2', 2), '<w:p/>') });
  const oddParts = (await read((await squeeze(odd, { level: 3 }))[0])).parts;
  expect('the picture whose only use cannot be read keeps its pixels', await widthOf(oddParts['word/media/logo.png']) === 1200);

  console.log('an OpenDocument file keeps its mimetype first and stored');
  const odt = f('letter.odt');
  const frame = (href) => `<draw:frame svg:width="2in" svg:height="1.5in"><draw:image xlink:href="${href}"/></draw:frame>`;
  await save(odt, { mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': `<office:text>${frame('Pictures/a.jpg')}</office:text>`, 'styles.xml': sheet, 'Pictures/a.jpg': photo, 'META-INF/manifest.xml': '<manifest/>' });
  const [odtOut] = await squeeze(odt, { level: 3 });
  const odtEntries = entriesOf(odtOut);
  expect('mimetype is the first part and is stored', odtEntries[0].name === 'mimetype' && odtEntries[0].method === 0);
  expect('the picture is scaled to 2 inches at 150 dpi', await widthOf((await read(odtOut)).parts['Pictures/a.jpg']) === 300);

  console.log('an EPUB keeps its mimetype first and stored and its pictures at their size');
  const epub = f('book.epub');
  await save(epub, { mimetype: 'application/epub+zip', 'META-INF/container.xml': '<container/>', 'OEBPS/page.xhtml': sheet, 'OEBPS/cover.jpg': photo });
  const [epubOut] = await squeeze(epub, { level: 3 });
  const epubEntries = entriesOf(epubOut);
  expect('mimetype is first and stored', epubEntries[0].name === 'mimetype' && epubEntries[0].method === 0);
  const cover = (await read(epubOut)).parts['OEBPS/cover.jpg'];
  expect('the cover is smaller and keeps its pixels', cover.length < photo.length && await widthOf(cover) === 1600);

  console.log('a spreadsheet that was stored without compression gets much smaller');
  const xlsx = f('rows.xlsx');
  const stored = new JSZip();
  stored.file('[Content_Types].xml', '<Types/>');
  stored.file('xl/worksheets/sheet1.xml', sheet);
  fs.writeFileSync(xlsx, await stored.generateAsync({ type: 'nodebuffer', compression: 'STORE' }));
  const [xlsxOut] = await squeeze(xlsx, { level: 3 });
  expect('the file is under a tenth of its size and its sheet is unchanged', fs.statSync(xlsxOut).size < fs.statSync(xlsx).size / 10 && (await read(xlsxOut)).parts['xl/worksheets/sheet1.xml'].equals(sheet));

  console.log('a file with macros is compressed, its macros are not touched and a downloaded one stays marked');
  const project = Buffer.alloc(30000, 7);
  const macro = [
    ['book.xlsm', { '[Content_Types].xml': '<Types/>', 'xl/worksheets/sheet1.xml': sheet, 'xl/vbaProject.bin': project }, 'xl/vbaProject.bin'],
    ['letter.docm', { ...docx, 'word/vbaProject.bin': project }, 'word/vbaProject.bin'],
    ['deck.pptm', { '[Content_Types].xml': '<Types/>', 'ppt/presentation.xml': sheet, 'ppt/vbaProject.bin': project }, 'ppt/vbaProject.bin'],
    ['notes.odt', { mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': sheet, 'Basic/Standard/Module1.xml': '<script/>' }, 'Basic/Standard/Module1.xml'],
  ];
  for (const [name, parts, kept] of macro) {
    await save(f(name), parts);
    fs.writeFileSync(`${f(name)}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    const [made] = await squeeze(f(name), { level: 3 });
    expect(`${name} is smaller, keeps its extension and its macros byte for byte`, fs.statSync(made).size < fs.statSync(f(name)).size && path.extname(made) === path.extname(name) && (await read(made)).parts[kept].equals(Buffer.from(parts[kept])));
    expect('and the copy carries the downloaded-file mark', fs.readFileSync(`${made}:Zone.Identifier`, 'utf8').includes('ZoneId=3'));
  }

  console.log('a file that is already small comes back as already small');
  const small = f('small.docx');
  await save(small, { '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' });
  expect('nothing is written', (await squeeze(small, { level: 3 })).length === 0);

  console.log('a cancelled compress');
  const controller = new AbortController();
  controller.abort();
  const files = fs.readdirSync(dir).length;
  const cancelled = await reasonOf(squeeze(original, { level: 3, signal: controller.signal }));
  expect('a cancelled compress says so and leaves no file', cancelled === 'Cancelled' && fs.readdirSync(dir).length === files, String(cancelled));

  console.log('protected, signed and damaged files are refused');
  const ole = f('encrypted.docx');
  fs.writeFileSync(ole, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(2000)]));
  await refused(ole, 'This file is protected. Pomelo does not compress protected files');
  const locked = f('locked.odt');
  await save(locked, { mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<x/>', 'META-INF/manifest.xml': '<manifest:manifest><manifest:encryption-data/></manifest:manifest>' });
  await refused(locked, 'This file is protected. Pomelo does not compress protected files');
  const signed = f('signed.docx');
  await save(signed, { ...docx, '_xmlsignatures/sig1.xml': '<Signature/>' });
  await refused(signed, 'This file is signed, and compressing it would break the signature');
  const text = f('notes.docx');
  fs.writeFileSync(text, 'just some text');
  await refused(text, 'This file is not really a .docx file');
  const other = f('other.docx');
  await save(other, { 'readme.txt': 'a zip file that is not a Word file' });
  await refused(other, 'This file is not really a .docx file');
  const cut = f('cut.docx');
  fs.writeFileSync(cut, before.subarray(0, Math.floor(before.length / 2)));
  await refused(cut, 'This file is not really a .docx file');

  console.log('a file whose header lies about its size, and one with too many parts, are refused');
  const lying = f('lying.docx');
  const bytes = Buffer.from(before);
  bytes.writeUInt32LE(1000, bytes.lastIndexOf('word/styles.xml') - 46 + 24);
  fs.writeFileSync(lying, bytes);
  await refused(lying, 'This file is not really a .docx file');
  const many = f('many.docx');
  const writer = createWriter(many);
  const empty = (i) => ({ flags: 0, time: 0, date: 0, nameBytes: Buffer.from(`p/${i}`), name: `p/${i}` });
  for (let i = 0; i < 100001; i++) await writer.add(empty(i), { method: 0, crc: 0, size: 0, packed: 0 }, () => {});
  writer.finish(); writer.close();
  await refused(many, 'This file is too large to compress');

  finish();
})().catch((e) => { console.error(e); finish(2); });
