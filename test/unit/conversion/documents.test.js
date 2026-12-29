// SPDX-License-Identifier: AGPL-3.0-or-later
// Documents through the built-in converter, without Pandoc: an EPUB keeps every chapter whatever its files are called, and Markdown holds only what the page shows.
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const documents = require('../../../src/features/conversion/engines/builtin/documents');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const dir = tmp.dir('documents');
const f = (name) => path.join(dir, name);
const convert = async (name, to) => fs.readFileSync((await documents.run({ src: f(name), from: path.extname(name).slice(1), to, dir, base: `out-${path.parse(name).name}` }))[0], 'utf8');
const reason = (promise) => promise.then(() => '', (e) => e.message);
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// chapters: [name in the ZIP, link in the package document, quote round the link]; a name of null leaves the file out.
async function book(name, chapters, { folder = 'OEBPS', body = (i) => `<p>Chapter ${i}</p>`, files = {}, title = 'Book' } = {}) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', `<container><rootfiles><rootfile full-path="${folder.replace('&', '&amp;')}/content.opf"/></rootfiles></container>`);
  const items = chapters.map(([, link, quote = '"'], i) => `<item id="c${i + 1}" ${link === undefined ? '' : `href=${quote}${link}${quote}`} media-type="application/xhtml+xml"/>`);
  zip.file(`${folder}/content.opf`, `<package><metadata><dc:title>${title}</dc:title></metadata><manifest>${items.join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  chapters.forEach(([file], i) => { if (file) zip.file(`${folder}/${file}`, `<html><head><title>t</title></head><body>${body(i + 1)}</body></html>`); });
  for (const [file, data] of Object.entries(files)) zip.file(`${folder}/${file}`, data);
  fs.writeFileSync(f(name), await zip.generateAsync({ type: 'nodebuffer' }));
}

(async () => {
  console.log('chapters of an EPUB');
  const chapters = [
    ['plain.xhtml', 'plain.xhtml'], ['salt & pepper.xhtml', 'salt%20&amp;%20pepper.xhtml'], ["it's.xhtml", "it's.xhtml"], ["that's.xhtml", 'that&#39;s.xhtml', "'"],
    ['part #1.xhtml', 'part%20%231.xhtml'], ['what?.xhtml', 'what%3F.xhtml'], ['a, b; c.xhtml', 'a%2C%20b%3B%20c.xhtml'], ['é.xhtml', '%C3%A9.xhtml'], ['ü.xhtml', '&#xFC;.xhtml'],
    ['100%.xhtml', '100%.xhtml'], ['50%25.xhtml', '50%2525.xhtml'], ['text/deep.xhtml', './text/../text/deep.xhtml#start'],
  ];
  await book('names.epub', chapters);
  const text = await convert('names.epub', 'txt');
  const lost = chapters.filter((_, i) => !new RegExp(`Chapter ${i + 1}\\b`).test(text)).map(([name]) => name);
  expect(`all ${chapters.length} are there, whatever their files are called`, !lost.length, `lost: ${lost.join(' | ')}`);
  await book('folder.epub', [['one.xhtml', 'one.xhtml']], { folder: 'Q & A' });
  expect('so is one in a folder with an &', /Chapter 1/.test(await convert('folder.epub', 'txt')));
  await book('empty.epub', [['one.xhtml', 'one.xhtml'], ['blank.xhtml', 'blank.xhtml']], { body: (i) => (i === 1 ? '<p>Words</p>' : '') });
  expect('a chapter with nothing in it is no error', /Words/.test(await convert('empty.epub', 'txt')));

  const DAMAGED = 'This EPUB is damaged: a chapter is missing from it';
  for (const [what, second] of [['is not in the file', [null, 'gone.xhtml']], ['has no link', ['two.xhtml', undefined]], ['has a link with a number that is no character', ['two.xhtml', '&#x110000;&#9999999;.xhtml']]]) {
    await book('damaged.epub', [['one.xhtml', 'one.xhtml'], second]);
    const why = await reason(convert('damaged.epub', 'txt'));
    expect(`a chapter that ${what} is an error, not a shorter book`, why === DAMAGED, why || 'converted');
  }

  await book('title.epub', [['one.xhtml', 'one.xhtml']], { title: 'Salt &amp; pepper' });
  expect('the title is escaped once', (await convert('title.epub', 'html')).includes('<title>Salt &amp; pepper</title>'));

  console.log('to an EPUB');
  const chapterOf = async (name) => (await JSZip.loadAsync(fs.readFileSync((await documents.run({ src: f(name), from: path.extname(name).slice(1), to: 'epub', dir, base: `book-${path.parse(name).name}` }))[0]))).file('OEBPS/chapter1.xhtml').async('string');
  fs.writeFileSync(f('controls.txt'), 'be\u0007fore\ttab\u000c after \ufffe\u{1F600}');
  const controls = await chapterOf('controls.txt');
  expect('characters that XML does not allow are left out, and the others stay', controls.includes('<p>before\ttab after \u{1F600}</p>'), JSON.stringify(controls.slice(-90)));
  fs.writeFileSync(f('controls.html'), '<p>a&#7;b&#x1F;c&#65;&#x1F600;&#xD800;d</p>');
  const numbered = await chapterOf('controls.html');
  expect('also when they are written as a number', numbered.includes('<p>abc&#65;&#x1F600;d</p>'), JSON.stringify(numbered.slice(-90)));

  console.log('pictures of an EPUB');
  const links = { '100%.png': '100%.png', 'a $& b.png': 'a%20$&amp;%20b.png', "it's.png": "it's.png" };
  await book('pictures.epub', [['one.xhtml', 'one.xhtml']], { body: () => Object.values(links).map((link) => `<img src="${link}" alt="x"/>`).join(''), files: Object.fromEntries(Object.keys(links).map((name) => [name, PIXEL])) });
  const html = await convert('pictures.epub', 'html');
  const shown = html.split(`src="data:image/png;base64,${PIXEL.toString('base64')}"`).length - 1;
  expect('a picture is found whatever its file is called', shown === Object.keys(links).length, `${shown} of ${Object.keys(links).length}`);

  console.log('to Markdown');
  fs.writeFileSync(f('page.html'), '<!doctype html><html><head><title>Tab title</title><style>p { color: red }</style><script>let hidden = 1;</script></head><body><h1>Heading</h1><p>Shown<script>let inside = 2;</script></p></body></html>');
  const page = await convert('page.html', 'md');
  expect('HTML leaves out the title, the styles and the scripts', page === '# Heading\n\nShown\n', JSON.stringify(page));
  fs.writeFileSync(f('tables.html'), '<p>Before</p><table></table><table><caption>Only a caption</caption></table><table><tr><th>a</th></tr><tr><td>1</td></tr></table>');
  const tables = await convert('tables.html', 'md').catch((e) => e.message);
  expect('a table without rows is left out, and the page around it stays', tables === 'Before\n\nOnly a caption\n\n| a |\n| --- |\n| 1 |\n', JSON.stringify(tables));
  fs.writeFileSync(f('notes.md'), '# Notes\n\n[more](more.md)\n');
  fs.writeFileSync(f('bare.html'), '<h1>Heading</h1><p>Shown</p>');
  const kept = [await convert('notes.md', 'html'), await convert('bare.html', 'md'), await convert('bare.html', 'txt')];
  const packed = await Promise.all((await Promise.all(['notes.md', 'bare.html'].map(async (name) => JSZip.loadAsync(fs.readFileSync((await documents.run({ src: f(name), from: path.extname(name).slice(1), to: 'epub', dir, base: 'book' }))[0]))))).flatMap((zip) => Object.values(zip.files).map((entry) => entry.async('string'))));
  expect('a file that is kept does not name the folder it was made in', [...kept, ...packed].every((text) => !text.includes('file:') && !text.includes(path.basename(dir))) && kept[0].includes('href="more.md"'));

  const { Document, Packer, Paragraph } = require('docx');
  fs.writeFileSync(f('letter.docx'), await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Dear reader')] }] })));
  const letter = await convert('letter.docx', 'md');
  expect('so does Word', letter === 'Dear reader\n', JSON.stringify(letter));

  console.log('a web page to Word');
  fs.writeFileSync(f('code.html'), '<pre>\nfirst line\n    <b>second</b> line\n\nlast</pre><ol type="1" start="3"><li>three</li></ol><ol><li>one</li></ol>');
  const word = await JSZip.loadAsync(fs.readFileSync((await documents.run({ src: f('code.html'), from: 'html', to: 'docx', dir, base: 'code' }))[0]));
  const partOf = async (name) => (await word.file(name).async('string')).replace(/>\s*\n\s*</g, '><');
  const lines = (await partOf('word/document.xml')).replace(/<w:br [^>]*>|<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  expect('the lines of a code listing stay apart, with their indent', lines.startsWith('first line\n    second line\n\nlast\n'), JSON.stringify(lines));
  const starts = [...(await partOf('word/numbering.xml')).matchAll(/<w:lvl w:ilvl="0"[^>]*><w:start w:val="(\d+)"/g)].map((m) => m[1]);
  expect('a list starts at the number it states', starts.join() === '3,1', starts.join());

  console.log('a web page to text');
  const sample = `<title>Not this</title><body><style>p { color: red }</style>
    <h1>Straße &amp; <i>more</i></h1> <p>One  <b>two</b>
    three<br>four &lt;b&gt; <img src="x.png" alt="no"></p><hr>
    <ul><!-- note --><li>first <ol type="a" start="26"><li>z</li><li><p>aa</p>more</li></ol></li><li>second</li></ul>
    <blockquote><p>He said</p><p>this</p></blockquote>
    <pre>  a\n    b <a href="https://a.b/c">c</a></pre>
    <a href="mailto:me@a.b">Write</a> <a href="#top">Up</a> <a href="https://a.b/?x=1&amp;y=2"><img src="x.png"></a>
    <table><tr><th>a</th><th>b c</th><th>d</th></tr><tr><td>1</td> <td></td> <td>2</td></tr></table><script>no()</script>`;
  fs.writeFileSync(f('sample.html'), sample);
  const plain = (await convert('sample.html', 'txt')).replace(/ +$/gm, '');
  expect('keeps headings, lists, quotes, code, links and tables', plain === `STRASSE & MORE

One two three
four <b>

----------------------------------------

 * first
   z.  z

   aa. aa

       more
 * second

> He said
>
> this

  a
    b c [https://a.b/c]

Write [me@a.b] Up https://a.b/?x=1&y=2

a	b c	d
1		2
`, JSON.stringify(plain));
  fs.writeFileSync(f('long.html'), `${'<p>A line of a very long page.</p>\n'.repeat(500000)}<p>The end</p>`);
  expect('keeps the end of a page over 16 MB', (await convert('long.html', 'txt')).endsWith('page.\n\nThe end\n'));

  fs.writeFileSync(f('large.html'), `<body id="page"><h1>Top</h1>${'<p>A <b>b</b></p>'.repeat(9000)}<p>End</p>`);
  const large = await convert('large.html', 'md');
  expect('a page of 18,000 elements to Markdown is whole', large.startsWith('# Top\n\nA **b**\n\n') && large.endsWith('A **b**\n\nEnd\n') && large.length === 7 + 9000 * 9 + 4, `${large.length}`);

  fs.writeFileSync(f('list.html'), '<ul><!-- note --><li>one</li><!-- note --><li>two</li></ul><script>no()</script><p>three</p>');
  const [docx] = await documents.run({ src: f('list.html'), from: 'html', to: 'docx', dir, base: 'out-list' });
  const written = [...(await (await JSZip.loadAsync(fs.readFileSync(docx))).file('word/document.xml').async('string')).matchAll(/<w:t[ >][^<]*/g)].map(([t]) => t.replace(/.*>/, ''));
  expect('Word gets the whole list, and no script', written.join() === 'one,two,three', written.join());

  console.log('elements inside one another');
  const TOO_DEEP = 'This file is too complicated to convert: too many of its parts sit inside one another';
  fs.writeFileSync(f('deep.html'), `${'<div>'.repeat(20000)}words`);
  for (const to of ['txt', 'md', 'docx']) {
    const why = await reason(convert('deep.html', to));
    expect(`20,000 of them to ${to.toUpperCase()} are refused with a reason`, why === TOO_DEEP, why || 'converted');
  }
  fs.writeFileSync(f('hidden.html'), `${'<div title="</div>"><!--</div>-->'.repeat(20000)}words`);
  const hidden = await reason(convert('hidden.html', 'md'));
  expect('closing tags in comments and attributes hide none of them', hidden === TOO_DEEP, hidden || 'converted');
  fs.writeFileSync(f('nested.html'), `${'<div>'.repeat(490)}words${'</div>'.repeat(490)}`);
  fs.writeFileSync(f('late.html'), `${'<p>words</p>'.repeat(9000)}${'<div>'.repeat(20000)}words`);
  const late = await reason(convert('late.html', 'md'));
  expect('nor does a long page before them', late === TOO_DEEP, late || 'converted');
  fs.writeFileSync(f('untidy.html'), `<ul>${'<li>item<br>'.repeat(600)}</ul>${'<p>text<img src="x.png">'.repeat(600)}<!-- ${'<div>'.repeat(600)} --><script>"${'<div>'.repeat(600)}"</script><p>words`);
  for (const [what, name] of [['490 of them', 'nested.html'], ['a long page that leaves its elements open', 'untidy.html']]) {
    const texts = [await convert(name, 'txt'), await convert(name, 'md')];
    expect(`${what} convert`, texts.every((text) => text.trim().endsWith('words')) && (await convert(name, 'docx')).startsWith('PK'));
  }

  finish();
})();
