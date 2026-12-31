// SPDX-License-Identifier: AGPL-3.0-or-later
// What the file explorer of the Forensic window makes of each kind of file, hostile ones above all: web pages, pictures, PDFs and sounds, and a
// picture that is examined in a tab of its own.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { pathToFileURL } = require('url');
const sharp = require('sharp');
const { PDFDocument, PDFName, PDFString } = require('pdf-lib');
const locked = require('../support/locked-zip');
const { encryptedPdf } = require('../support/encrypted-pdf');
const { expect: check } = require('../support/expect');
const { until, windowOf, pixelsOf } = require('../support/editor-window');
const { zipOf, wavOf, page, press, can, push, text, saved, isOpen, rows, shown, views, turn, open, choose } = require('../support/forensics-explorer');

const MB = 1048576;

module.exports = async function explorerFiles({ at, start, open: openPictures, ready, shot, logged, errors, notices, forensics, offered, saveTo }) {
  const small = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#c83c5a' } }).png().toBuffer();
  const opened = async (files, more) => {
    fs.writeFileSync(at('files.png'), Buffer.concat([small, await zipOf(files, more)]));
    await start('light', ['files.png']);
    await ready();
    await open();
    await shown(Object.keys(files)[0]);
  };
  const said = () => text('.stage .middle h3');
  const sight = () => page(`document.querySelector('.stage > .sight').className`);

  console.log('a web page is sealed');
  const asked = [], server = http.createServer((request, answer) => { asked.push(request.url); answer.end(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const web = `http://127.0.0.1:${server.address().port}`, green = at('on-the-disk.png'), onDisk = pathToFileURL(green).href;
  await sharp({ create: { width: 400, height: 300, channels: 3, background: '#00ff00' } }).png().toFile(green);
  const inside = `data:image/png;base64,${(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#0000ff' } }).png().toBuffer()).toString('base64')}`;
  const tricks = {
    script: `<script>top.document.title = 'ran'; fetch('${web}/script')</script><script src="${web}/script.js"></script>`,
    'script in a drawing': `<svg onload="top.document.title = 'ran'"><script href="${web}/svg.js"></script><image href="${web}/svg.png"/><use href="${web}/x.svg#a"/></svg>`,
    'on load': `<body onload="top.document.title = 'ran'"><img src="x" onerror="top.document.title = 'ran'"><details open ontoggle="top.document.title = 'ran'">`,
    refresh: `<meta http-equiv="refresh" content="0;url=${web}/refresh">`,
    base: `<base href="${web}/"><img src="base.png"><a href="next">next</a>`,
    'links in the head': `<link rel="stylesheet" href="${web}/a.css"><link rel="prefetch" href="${web}/b"><link rel="dns-prefetch" href="${web}"><link rel="icon" href="${web}/icon">`,
    'styles that fetch': `<style>@import url('${web}/c.css'); @font-face { font-family: x; src: url('${web}/font'); } p { font-family: x; background: url('${web}/d.png'); } p::after { content: url('${web}/after.png'); }</style><p style="background: url('${web}/e.png'); list-style: url('${onDisk}')">text</p>`,
    frames: `<iframe src="${web}/frame"></iframe><iframe srcdoc="<script>top.document.title = 'ran'</script>"></iframe><object data="${web}/object"></object><embed src="${web}/embed"><frameset><frame src="${web}/frame2"></frameset>`,
    media: `<video src="${web}/video" poster="${web}/poster" autoplay></video><audio src="${web}/audio" autoplay></audio>`,
    form: `<form action="${web}/form"><input name="a" autofocus onfocus="top.document.title = 'ran'"><button id="b" formaction="${web}/button">Send</button></form>`,
    pictures: `<img src="${web}/img.png"><img srcset="${web}/set.png 2x"><picture><source srcset="${web}/source.png"><img src="${web}/img2.png"></picture><table background="${web}/table.png"><tr><td>a</table>`,
    'a picture on the disk': `<img src="${onDisk}" width="400" height="300"><div style="width: 400px; height: 300px; background: url('${onDisk}')"></div><img src="file://127.0.0.1/share/x.png">`,
    'a template': `<template><img src="${web}/template.png"></template><div><template shadowrootmode="open"><img src="${web}/shadow.png"></template></div><noscript><img src="${web}/noscript.png"></noscript>`,
    'markup that is mended': `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=top.document.title='ran'&gt;">`,
    links: `<a id="a" href="${web}/link" target="_blank" ping="${web}/ping" style="display: block; font-size: 60px">a link</a><a href="javascript:top.document.title='ran'">another</a><area href="${web}/area">`,
  };
  await opened(Object.fromEntries(Object.entries(tricks).map(([name, body]) => [`${name}.html`, `<!doctype html><html><head><title>x</title></head>${body}`])));
  const title = await page('document.title'), windows = require('electron').BrowserWindow.getAllWindows().length;
  // What is left in the page that could run, load or lead away.
  const left = () => page(`(() => { const d = document.querySelector('.page iframe').contentDocument, found = []; for (const n of d.querySelectorAll('*')) { if (n.matches('script, iframe, frame, object, embed, base, link, form, svg, video, audio, source, template')) found.push(n.localName); for (const { name, value } of n.attributes) if (/^on|href|srcset|action|ping|poster|background|srcdoc/.test(name) || (name === 'src' && !value.startsWith('data:'))) found.push(name); } return found.join(); })()`);
  for (const name of Object.keys(tricks)) {
    await choose(`${name}.html`);
    await until('the page', () => page(`document.querySelector('.page iframe')?.contentDocument?.readyState === 'complete' && document.querySelector('.page iframe').contentDocument.adoptedStyleSheets !== undefined`));
    const rest = await left();
    check(`${name}: nothing is left that could run, load or lead away`, rest === '' && await page('document.title') === title, rest);
    if (name === 'a picture on the disk') {
      const { width, height, at: colour } = await pixelsOf(windowOf());
      let seen = 0;
      for (let y = 0; y < height; y += 10) for (let x = 0; x < width; x += 10) { const [r, g, b] = colour(x, y); if (g > 240 && r < 20 && b < 20) seen++; }
      check('and it does not appear', seen === 0, String(seen));
    }
  }
  const place = await page(`(() => { const f = document.querySelector('.page iframe'), r = f.getBoundingClientRect(), a = f.contentDocument.getElementById('a').getBoundingClientRect(); return [r.left + a.left + 60, r.top + a.top + a.height / 2]; })()`);
  for (const type of ['mouseDown', 'mouseUp']) windowOf().webContents.sendInputEvent({ type, x: Math.round(place[0]), y: Math.round(place[1]), button: 'left', clickCount: 1 });
  await press('Tab');
  await press('Enter');
  check('a click and Enter on a link lead nowhere', await isOpen() && require('electron').BrowserWindow.getAllWindows().length === windows && await page('document.title') === title);
  await page(`document.querySelector('.page iframe').contentWindow.focus()`);
  await press('Escape');
  check('Esc closes the explorer from inside the page too', !(await isOpen()));
  const walls = `<html><body style="background: rgb(1, 2, 3)" class="k"><style>.k p { color: rgb(200, 30, 60); }</style><p id="p">styled</p><img id="i" src="${inside}">`;
  await opened({ 'styled.html': walls, 'large.html': `<html>${'<p>a line of a long page</p>'.repeat(16 * MB / 28 - 10)}` });
  check('the frame has its own rule and may run nothing', await page(`(() => { const f = document.querySelector('.page iframe'); return f.getAttribute('sandbox') === 'allow-same-origin' && f.contentDocument.head.querySelector('meta[http-equiv="Content-Security-Policy"]').content === "default-src 'none'; img-src data:"; })()`));
  // Put in behind the cleaning, so that only the rule in the frame is left to stop them.
  const stopped = await page(`(async () => { const d = document.querySelector('.page iframe').contentDocument, tried = await Promise.all(['${onDisk}', '${web}/late.png'].map((src) => new Promise((done) => { const img = d.createElement('img'); img.onload = () => done('shown'); img.onerror = () => done('stopped'); img.src = src; d.body.append(img); }))); return tried.join(); })()`);
  check('which also stops what the cleaning would have missed', stopped === 'stopped,stopped', stopped);
  check('its own styles and the pictures inside it are shown', await until('the picture', () => page(`(() => { const f = document.querySelector('.page iframe'), d = f.contentDocument, css = (n) => f.contentWindow.getComputedStyle(n); return css(d.getElementById('p')).color === 'rgb(200, 30, 60)' && css(d.body).backgroundColor === 'rgb(1, 2, 3)' && d.getElementById('i').naturalWidth === 40; })()`)));
  await shot('light-explorer-page');
  await turn('Text');
  check('its text is there to read', await page(`document.querySelector('.words').textContent`) === walls && await views() === 'Page,Text,Hex,Details');
  const began = Date.now();
  await choose('large.html');
  check(`one of 16 MB is shown as far as its text (${Date.now() - began} ms)`, await page(`document.querySelector('.page iframe').contentDocument.querySelectorAll('p').length`) > 30000);
  check('and nothing was asked of the internet', asked.length === 0, asked.join());
  server.close();
  // DOMParser says for each style of the page that the window's rules refuse it, which is what they are for.
  const others = errors().filter((line) => !/violates the following Content Security Policy directive/.test(line));
  check('no other error in the page', others.length === 0, others.join('\n'));

  console.log('pictures');
  const draw = (format, options) => sharp({ create: { width: 120, height: 80, channels: 3, background: '#2040c0' } }).toFormat(format, options).toBuffer();
  const frames = await sharp(Buffer.concat([0, 120, 240].map((v) => Buffer.alloc(40 * 30 * 3, v))), { raw: { width: 40, height: 90, channels: 3, pageHeight: 30 } }).gif({ delay: [50, 50, 50] }).toBuffer();
  const huge = await sharp({ create: { width: 12000, height: 12000, channels: 3, background: '#808080' } }).png({ compressionLevel: 3 }).toBuffer();
  const wide = await sharp({ create: { width: 9000, height: 3000, channels: 3, background: '#2040c0' } }).jpeg().toBuffer();
  const [jpg, png] = [await draw('jpeg'), await draw('png')];
  const kinds = { 'a.jpg': jpg, 'a.png': png, 'a.webp': await draw('webp'), 'a.avif': await draw('avif'), 'a.gif': frames, 'really a png.txt': png };
  await opened({ ...kinds, 'photo.png': Buffer.from('MZ\x90\0\x03 not a photo', 'latin1'), 'torn.jpg': jpg.subarray(0, 60), 'wide.jpg': wide, 'torn wide.jpg': wide.subarray(0, 300), 'huge.png': huge, 'a.tif': await draw('tiff') });
  for (const name of Object.keys(kinds)) {
    const kind = await choose(name);
    check(`${name} is shown as the ${kind}`, / picture · /.test(kind) && await sight() === 'sight pic' && await page(`document.querySelector('.pic img').naturalWidth`) === (name === 'a.gif' ? 40 : 120) && await can('Examine'), kind);
  }
  check('a program called photo.png is a program', await choose('photo.png') === 'Program · 17 B · Never run' && !(await can('Examine')) && await views() === 'Hex,Details');
  await choose('torn.jpg');
  check('one that is damaged says so, and its bytes can still be read', await said() === "This picture can't be shown" && await views() === 'Picture,Hex,Details');
  await choose('wide.jpg');
  check('one that is larger than the screen is kept no larger than the screen, in its own shape, with its name', await page(`(({ tagName, width, height, ariaLabel }) => tagName === 'CANVAS' && width <= Math.ceil(screen.width * devicePixelRatio) && Math.abs(width / height - 3) < .02 && ariaLabel === 'wide.jpg')(document.querySelector('.pic > [role=img]'))`));
  await choose('torn wide.jpg');
  check('and a damaged one of that size says so', await said() === "This picture can't be shown");
  await choose('huge.png');
  check('one of 144 megapixels is not unpacked, but can be examined', await said() === 'Too large to show here' && await can('Examine'));
  await shot('light-explorer-huge');
  await choose('a.tif');
  check('a TIFF is a picture that Chromium cannot show', await said() === "This picture can't be shown" && await can('Examine'));
  await push('Tiles');
  await until('the faces', () => page(`document.querySelectorAll('.tile canvas.small').length >= 7`));
  check('in tiles a program and a damaged picture keep their sign', await page(`[...document.querySelectorAll('.tile')].filter((n) => ['photo.png', 'torn.jpg', 'torn wide.jpg'].includes(n.title)).every((n) => n.querySelector('.face svg'))`));
  await shot('light-explorer-faces');

  console.log('examine');
  const mine = () => fs.readdirSync(os.tmpdir()).filter((name) => name.includes(`-${process.pid}-`) && name.endsWith('.forensic.d'));
  const pictureTab = async (name) => { await until(`the tab ${name}`, async () => await text('.tab.on') === name); await ready(); };
  await choose('a.jpg');
  await push('Examine');
  await pictureTab('a.jpg');
  check('the picture has a tab of its own, and the explorer is closed', !(await isOpen()) && await page(`document.querySelectorAll('.tab').length`) === 2 && mine().length === 1 && notices.length === 0, JSON.stringify(notices));
  const sums = await page(`Object.fromEntries([...document.querySelectorAll('#details .line')].map((n) => [n.children[0].textContent, n.children[1].textContent]))`);
  check('it is the same file, with nothing said of where it lies', sums['SHA-256'] === crypto.createHash('sha256').update(jpg).digest('hex') && sums.MD5.length === 32 && !Object.values(sums).some((value) => value.includes('.forensic.d')));
  fs.writeFileSync(at('both.jpg'), Buffer.concat([jpg, await zipOf({ 'deeper.txt': 'deeper' })]));
  await page(`document.querySelector('.tab').click()`);
  await ready();
  await press('7');
  await open();
  await choose('a.jpg');
  await push('Examine');
  await pictureTab('a.jpg');
  check('asked for again, over Compare, its tab is shown and none is added', await text('#tools .on') === 'Picture' && await page(`document.querySelectorAll('.tab').length`) === 2 && mine().length === 1);
  await press('W', ['control']);
  check('its file goes with the tab', await until('the folder', () => mine().length === 0));
  const outcome = (tried) => page(`(async () => { const { pictures: [{ token }] } = await forensicsApi.state(); return (await Promise.all(${tried}.map((one) => one().then((got) => String(got), () => 'refused')))).join(); })()`);
  const poured = `async (bytes) => { const id = await forensicsApi.pour(token, 'examine', { kind: 'png', name: 'photo.png', size: bytes.length }); await forensicsApi.pourPiece(id, bytes); return forensicsApi.pourEnd(id, true); }`;
  check('what is no picture is not opened, whatever its name', await outcome(`[() => (${poured})(new TextEncoder().encode('MZ not a photo'))]`) === 'undefined' && await page(`document.querySelectorAll('.tab').length`) === 1 && mine().length === 0);
  const wrong = `['x', 'hashes', { kind: 'png', size: 1 }], [token, 'run', { kind: 'png', size: 1 }], [token, 'examine', null], [token, 'examine', { kind: 'exe', size: 1 }], [token, 'save', { kind: 'png', name: 5, size: 1 }], [token, 'hashes', { kind: 'png', sum: '1', size: 1 }], [token, 'save', { kind: 'png' }], [token, 'save', { kind: 'png', size: -1 }]`;
  check('and what is asked for in another way is refused', await outcome(`[${wrong}].map((one) => () => forensicsApi.pour(...one))`) === Array(8).fill('refused').join() && await outcome(`[() => forensicsApi.pourPiece('x', new Uint8Array(1)), () => forensicsApi.pourEnd('x', true)]`) === 'refused,refused');
  fs.writeFileSync(at('holds.png'), Buffer.concat([small, await zipOf({ 'both.jpg': fs.readFileSync(at('both.jpg')) })]));
  await start('light', ['holds.png']);
  await ready();
  await open();
  await shown('both.jpg');
  await push('Examine');
  await pictureTab('both.jpg');
  check('its tab finds what the picture carries', (await text('.finding')).includes('ZIP file after the picture') && (await text('.finding')).includes('deeper.txt'), await text('.finding'));
  const target = at('from the tab.zip');
  saveTo(target);
  await page(`document.querySelector('.finding > button').getAttribute('aria-expanded') === 'true' || document.querySelector('.finding > button').click()`);
  await push('Save as…', '.finding.open');
  await saved(target);
  check('Save as starts where the first picture lies', offered() === at('both (hidden).zip'), offered());
  for (let i = 0; i < 8; i++) fs.copyFileSync(at('files.png'), at(`copy ${i}.png`));
  await openPictures(Array.from({ length: 8 }, (_, i) => `copy ${i}.png`));
  await until('ten tabs', () => page(`document.querySelectorAll('.tab').length === 10`));
  await ready();
  await open();
  await choose('a.png');
  await push('Examine');
  check('an eleventh tab is refused as ever, and leaves nothing behind', await until('the notice', () => notices.at(-1)?.title === 'Too many pictures open') && await page(`document.querySelectorAll('.tab').length`) === 10 && await until('the folder', () => mine().length === 1));
  windowOf().close();
  check('closing the window takes the files along', await until('the folder', () => mine().length === 0));
  const crashed = `${os.tmpdir()}/pomelo-a0404922-4194303-1-x.forensic.d`;
  fs.mkdirSync(crashed);
  fs.writeFileSync(`${crashed}/picture.png`, small);
  forensics().sweep();
  check('and the next start those of one that crashed', !fs.existsSync(crashed));

  console.log('PDFs');
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 500; i++) pdf.addPage([400, 560]).drawText(`Page ${i + 1}`, { x: 60, y: 450 });
  pdf.addJavaScript('x', 'app.alert(1)');
  const link = pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 400, 560], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com') } }));
  pdf.getPage(0).node.set(PDFName.of('Annots'), pdf.context.obj([link]));
  await opened({ 'long.pdf': Buffer.from(await pdf.save()), 'locked.pdf': encryptedPdf('open'), 'torn.pdf': '%PDF-1.4\nnothing' });
  await until('the first page', () => page(`!!document.querySelector('.pages canvas')`));
  check('a PDF of 500 pages is shown, and only what is in view is drawn', await page(`document.querySelectorAll('.pages article').length < 6 && document.querySelector('.pages article').getAttribute('aria-label') === 'Page 1 of 500'`) && await views() === 'Pages,Hex,Details');
  check('nothing in it can be clicked', await page(`!document.querySelector('.pages a') && [...document.querySelectorAll('.pages article *')].every((n) => n.localName === 'canvas')`));
  await shot('light-explorer-pdf');
  await page(`document.querySelector('.pages').scrollTop = 1e9`);
  check('its last page is reached', await until('the last page', () => page(`!!document.querySelector('.pages [aria-label="Page 500 of 500"] canvas') && document.querySelectorAll('.pages article').length < 6`)));
  await choose('locked.pdf');
  check('a locked one says so', await said() === 'This PDF is password-protected' && await can('Save as…'), await said());
  await choose('torn.pdf');
  check('and so does a damaged one', await said() === "This PDF can't be shown", await said());
  check('the log has the time of the first page', logged.some((line) => /first page of a PDF drawn in \d+ ms: 500/.test(line)));

  console.log('sounds');
  const packed = wavOf(1), hushed = wavOf(3600);
  hushed.fill(0, Math.floor(hushed.length * .95));
  for (const [value, at, size] of [[7, 20, 2], [8000, 28, 4], [1, 32, 2], [8, 34, 2]]) packed.writeUIntLE(value, at, size);
  await opened({ 'short.wav': wavOf(2), 'packed.wav': packed, 'long.wav': hushed, 'torn.mp3': Buffer.concat([Buffer.from('ID3'), crypto.randomBytes(4000)]) });
  await push('Play');
  await until('it plays', () => can('Pause'));
  // Presses at one part of a wave, from 0 to 1, moves to each of the others and lets go. Resolves the time that was shown at each.
  const PAD = 28;
  const drag = (selector, ...parts) => page(`(() => {
    const c = document.querySelector('${selector}'), r = c.getBoundingClientRect(), told = [], send = (type, part) => c.dispatchEvent(new PointerEvent(type, { clientX: r.left + ${PAD} + (r.width - ${PAD * 2}) * part, clientY: r.top + 40, bubbles: true }));
    c.setPointerCapture = () => {};
    [${parts}].forEach((part, i) => { send(i ? 'pointermove' : 'pointerdown', part); told.push(document.querySelector('.sound div span').textContent.split(' ')[0]); });
    send('pointerup', ${parts.at(-1)});
    return told.join();
  })()`);
  check('a press on the wave moves there', await drag('.sound canvas', .75) === '0:01' && await text('.sound div span') === '0:01 / 0:02', await text('.sound div span'));
  check('and it goes on playing', await until('it plays again', () => can('Pause')));
  await push('Pause');
  check('a short one has no part close up', await page(`!document.querySelector('.near')`));
  await drag('.sound canvas', 0);
  // Where the first ink is at so many pixels from the top of the wave.
  const inked = (y) => page(`(() => { const c = document.querySelector('.sound canvas'), d = devicePixelRatio, row = c.getContext('2d').getImageData(0, Math.round(${y} * d), c.width, 1).data; return row.findIndex((n, i) => i % 4 === 3 && n > 99) / 4 / d; })()`);
  const [handle, first] = [await inked(30), await inked(await page(`(document.querySelector('.sound canvas').clientHeight - 26) / 2`))];
  check('at 0 the handle stands at the first bar', Math.abs(handle - PAD) < 3 && Math.abs(first - PAD) < 3, `${handle} ${first}`);
  await page(`document.querySelector('.sight.sound').focus()`);
  for (let i = 0; i < 12; i++) await press('Right');
  check('and the arrow keys move along it', await text('.sound div span') === '0:01 / 0:02', await text('.sound div span'));
  const waves = () => page(`(() => { const c = document.querySelector('.sound canvas'), { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data, tall = (x) => { let n = 0; for (let y = 0; y < h; y++) if (d[(y * w + Math.floor(x * w)) * 4 + 3] > 99) n++; return n / h; }; let last = 0; for (let x = .96; x < 1; x += 1 / w) last = Math.max(last, tall(x)); let top = 0; for (let x = 0; x < .9; x += 1 / w) top = Math.max(top, tall(x)); return [top, last]; })()`);
  const plain = () => page(`!!document.querySelector('.sound input[type=range]') && !document.querySelector('.sound canvas')`);
  await choose('long.wav');
  check('one of an hour that falls silent at its end has a wave that does so too', await until('its wave', () => logged.some((line) => /wave of a sound drawn in \d+ ms: 3600/.test(line))) && await text('.sound div span') === '0:00 / 1:00:00' && await waves().then(([top, last]) => top > .2 && last < .05), `${await waves()} ${await text('.sound div span')}`);
  check('dragging along it goes through the hour', await drag('.sound canvas', .25, .5, .75) === '15:00,30:00,45:00', await text('.sound div span'));
  const near = await page(`document.querySelector('.near').clientWidth`) - PAD * 2;
  check('dragging the part close up goes on by seconds', await drag('.near', .5, .5 - 240 / near) === '45:00,45:10', await text('.sound div span'));
  await page(`document.querySelector('.sight.sound').focus()`);
  await press('Right');
  check('and a key by five', await text('.sound div span') === '45:15 / 1:00:00', await text('.sound div span'));
  check('that part has its own wave', await until('its wave', () => page(`(() => { const c = document.querySelector('.near'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height - 30).data, y = Math.floor(c.height * .22), row = d.subarray(y * c.width * 4, (y + 1) * c.width * 4); return row.filter((n, i) => i % 4 === 3 && n > 99).length > 20; })()`)));
  await shot('light-explorer-long-sound');
  // How strong the darkest ink is in the last quarter of the wave: what is still to come is faint.
  const strongest = () => page(`(() => { const c = document.querySelector('.sound canvas'), from = Math.round(c.width * .75), y = Math.round((c.height - 26 * devicePixelRatio) / 2); return c.getContext('2d').getImageData(from, y, c.width - from, 1).data.reduce((most, n, i) => (i % 4 === 3 && n > most ? n : most), 0); })()`);
  const motion = (value) => windowOf().webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  windowOf().webContents.debugger.attach();
  await motion('no-preference');
  await choose('short.wav');
  check('a wave that is read comes in from its start', await until('the part to come', async () => { const ink = await strongest(); return ink > 60 && ink < 150; }) && await until('all of it', async () => await strongest() > 230), `${await strongest()}`);
  await motion('reduce');
  await choose('packed.wav');
  check('and so has a WAV that is packed, which can stand for hours', await plain() && await text('.sound div span') === '0:00 / 0:02', await text('.sound div span'));
  await choose('torn.mp3');
  check('a damaged one says so', await said() === "This sound can't be played", await said());

  console.log('chosen quickly, and passphrases that differ');
  const quick = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `file ${i}`]));
  await opened(quick);
  await page(`[...document.querySelectorAll('.rows [role=treeitem]')].forEach((n, i) => setTimeout(() => document.querySelectorAll('.rows [role=treeitem]')[i].click(), i))`);
  await shown('11.txt');
  await until('all of them', async () => (await rows()).at(-1) === '11.txt*');
  check('the last one wins', await page(`document.querySelector('.words').textContent`) === 'file 11' && await page(`document.querySelector('.read .busy').hidden`));
  fs.writeFileSync(at('two.png'), Buffer.concat([small, joined(locked.aes128, locked.old)]));
  await start('light', ['two.png']);
  await ready();
  await open();
  const unlock = async (words) => { await until('the field', () => page(`document.activeElement.matches('.middle input')`)); await windowOf().webContents.insertText(words); await press('Enter'); };
  await unlock(locked.phrase);
  await shown('letter.txt');
  await page(`document.querySelectorAll('.item')[1].click()`);
  check('a file with another passphrase has its lock back, and the field for it', await until('its lock', async () => await text('.middle h3') === '1 locked file') && await page(`[...document.querySelectorAll('.item')].map((n) => n.getAttribute('aria-description')).join()`) === ',Locked');
  await unlock(locked.oldPhrase);
  await shown('letter.txt');
  await turn('Text');
  await page(`document.querySelectorAll('.item')[0].click()`);
  check('then both are open', await until('the first', () => page(`document.querySelector('.item').classList.contains('on') && document.querySelector('.words')?.textContent === ${JSON.stringify(locked.letter)}`)));
};

// Two ZIPs of one file each as one of two files.
function joined(a, b) {
  const partsOf = (zip) => { const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1'), list = zip.readUInt32LE(end + 16); return [zip.subarray(0, list), Buffer.from(zip.subarray(list, end))]; };
  const [[first, one], [second, other]] = [partsOf(a), partsOf(b)], end = Buffer.alloc(22);
  other.writeUInt32LE(other.readUInt32LE(42) + first.length, 42);
  end.write('PK\x05\x06', 'latin1');
  for (const at of [8, 10]) end.writeUInt16LE(2, at);
  end.writeUInt32LE(one.length + other.length, 12);
  end.writeUInt32LE(first.length + second.length, 16);
  return Buffer.concat([first, second, one, other, end]);
}
