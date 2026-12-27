// SPDX-License-Identifier: AGPL-3.0-or-later
// The file explorer of the Forensic window: the list, the tiles, the search, the strip, the path into ZIPs in ZIPs, passphrases, the keys and
// closing, in light and dark.
const crypto = require('crypto');
const fs = require('fs');
const sharp = require('sharp');
const locked = require('../support/locked-zip');
const { expect: check } = require('../support/expect');
const { until, windowOf } = require('../support/editor-window');
const { zipOf, wavOf, page, press, can, push, text, saved, isOpen, rows, chosen, shown, views, turn, open, choose } = require('../support/forensics-explorer');

const LETTER = 'Dear Mara,\nthe map shows both paths to the boathouse.', LONG = `${'the boathouse in spring '.repeat(6)}.jpg`;

module.exports = async function explorer({ at, start, open: openPictures, ready, shot, readable, logged, copied, errors, offered, saveTo }) {
  const small = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#c83c5a' } }).png().toBuffer(), photo = fs.readFileSync(at('plain.jpg'));
  const put = async (name, zip) => fs.writeFileSync(at(name), Buffer.concat([small, zip]));
  const typed = async (words) => { await until('the field', () => page(`document.activeElement.matches('.middle input[type=password][aria-label=Passphrase]')`)); await windowOf().webContents.insertText(words); };
  const legible = async (theme, ...selectors) => { for (const selector of selectors) { const ratio = await readable(selector); check(`${theme}: ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5); } };
  const fits = () => page(`(() => { const box = document.querySelector('.case').getBoundingClientRect(); return box.right <= innerWidth && box.bottom <= innerHeight && [...document.querySelectorAll('.case header, .shelf .head, .rows, .read .top, .stage, .sight.bytes')].every((n) => n.scrollWidth <= n.clientWidth) && [...document.querySelectorAll('.case button')].filter((n) => n.checkVisibility()).every((n) => { const r = n.getBoundingClientRect(); return r.right <= box.right && r.left >= box.left && r.width > 0; }); })()`);
  const facts = () => page(`(() => { const all = [...document.querySelectorAll('.about dl > *')], out = {}; all.forEach((n, i) => { if (n.localName === 'dt') out[n.textContent] = all[i + 1].textContent; }); return out; })()`);
  const pink = () => page(`(() => { const c = document.querySelector('.map canvas'), d = c.getContext('2d').getImageData(0, c.height / 2, c.width, 1).data; let first = -1, last = -1; for (let x = 0; x < c.width; x++) if (d[x * 4] > 200 && d[x * 4 + 1] < 110 && d[x * 4 + 3] > 200) { if (first < 0) first = x; last = x; } return [first / c.width, last / c.width]; })()`);

  let deep = await zipOf({ 'end.txt': 'the end' });
  for (let i = 9; i > 1; i--) deep = await zipOf({ [`level ${i}.zip`]: deep, 'note.txt': `level ${i}` });
  const inner = await zipOf({ 'one.txt': 'first', 'two.txt': 'second' });
  await put('market.png', await zipOf({ 'letter.txt': LETTER, 'sound.wav': wavOf(4), 'older.zip': inner, 'setup.exe': Buffer.from('MZ\x90\0\x03', 'latin1'), 'data.bin': crypto.randomBytes(3000), 'pictures/map.png': small, [`pictures/${LONG}`]: photo, 'pictures\\old\\note.txt': 'an old note', 'empty/': '' }));
  await put('deep.png', deep);
  let chain = await zipOf({ 'letter.txt': LETTER });
  for (let i = 60; i > 0; i--) chain = await zipOf({ [`${i}.zip`]: chain });
  await put('chain.png', chain);
  await put('single.png', await zipOf({ 'letter.txt': LETTER }));
  await put('sealed.png', locked.aes256);
  await put('many.png', await zipOf(Object.fromEntries(Array.from({ length: 240 }, (_, i) => [`${i % 3 ? `folder ${i % 3}/` : ''}file ${String(i).padStart(3, '0')}.txt`, `this is file ${i}`]))));
  await put('crowd.png', await zipOf(Object.fromEntries(Array.from({ length: 10050 }, (_, i) => [`file ${String(i).padStart(5, '0')}.txt`, String(i)])), { compression: 'STORE' }));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a ZIP is opened`);
    await start(theme, ['market.png'], {}, [900, 600]);
    await ready();
    check('its card says how many files', await text('.finding .ds') === '8 files', await text('.finding .ds'));
    await open();
    check('the first file is chosen and shown, and the keyboard is on the list', (await shown('letter.txt')) === 'Plain text · 53 B' && await chosen() === 'letter.txt' && await page(`document.activeElement.matches('.rows[role=tree]')`));
    check('the files are in their folders, in the order of the ZIP', (await rows()).join() === `letter.txt*,sound.wav,older.zip,setup.exe,data.bin,pictures,pictures/map.png,pictures/${LONG},pictures/old,pictures/old/note.txt`, (await rows()).join());
    check('the path leads from the picture to the ZIP, and names the box', await text('.crumbs') === 'market.png ZIP after the picture' && await page(`document.getElementById(document.querySelector('[role=dialog]').getAttribute('aria-labelledby')).textContent`) === 'ZIP after the picture');
    check('nothing behind it can be reached', await page(`[...document.querySelectorAll('.titlerow, #panel, .well')].every((n) => n.closest('[inert]'))`));
    check('its text is shown whole, in the views that fit', await page(`document.querySelector('.words').textContent`) === LETTER && await views() === 'Text,Hex,Details');
    check('it fits the smallest window', await fits());
    await shot(`${theme}-explorer`);
    await legible(theme, '.told', '.who b', '.who span', '.item.on .nm', '.item.on small', '.item:not(.on) small', '.item.folder .nm', '.crumbs button:not([aria-current])', '.words');
    await push('Copy text');
    check('the icon in the text copies it', copied().at(-1) === LETTER);

    console.log(`${theme}: the keys`);
    await page(`document.querySelector('.rows').focus()`);
    await press('Down');
    check('down chooses the next file', await shown('sound.wav') === 'WAV sound · 64 KB');
    check('a sound has its wave', await page(`!!document.querySelector('.sound canvas') && document.querySelector('.sound div span').textContent === '0:00 / 0:04'`) && await views() === 'Sound,Hex,Details');
    await shot(`${theme}-explorer-sound`);
    await press('Space');
    check('Space plays it', await until('the sound', () => can('Pause')));
    await push('Tiles');
    check('tiles take the place of the list, and the sound plays on', await page(`document.querySelectorAll('.tile').length >= 4 && !document.querySelector('.item:not(.folder)')`) && await can('Pause') && await chosen() === 'sound.wav');
    await until('the faces', () => page(`!!document.querySelector('.tile canvas.wave') && !!document.querySelector('.tile .face p')`));
    await shot(`${theme}-explorer-tiles`);
    await legible(theme, '.tile.on b', '.tile.on small', '.tile:not(.on) small');
    await page(`document.querySelector('.rows').focus()`);
    await press('Down');
    check('down goes to the tile below, and the sound stops', await shown('setup.exe') === 'Program · 5 B · Never run' && !(await can('Pause')));
    await press('Left');
    check('left to the one beside it', await shown('older.zip') === 'ZIP file · 217 B', await text('.who span'));
    await push('List');
    await page(`document.querySelector('.rows').focus()`);
    await press('End');
    check('End goes to the last file', await shown('note.txt') === 'Plain text · 11 B');
    await press('Left');
    await press('Left');
    check('left goes to its folder, and folds it', !(await rows()).includes('pictures/old/note.txt') && await page(`document.querySelector('.rows .at').getAttribute('aria-expanded') === 'false' && document.getElementById(document.querySelector('.rows').getAttribute('aria-activedescendant')) === document.querySelector('.rows .at')`));
    await press('Right');
    check('right opens it again', (await rows()).some((name) => name.startsWith('pictures/old/note.txt')));

    console.log(`${theme}: a file`);
    await choose('data.bin');
    check('one without words is shown as bytes', await views() === 'Hex,Details' && /^0000 ([0-9a-f]{2} ){16}/.test(await text('.bytes .roll > div')));
    await shot(`${theme}-explorer-hex`);
    await turn('Details');
    const all = await facts();
    check('its details are right', all.Kind === 'Data' && all['Exact size'] === '3,000 bytes' && all.Method === 'ZIP' && all.Place === 'After the picture' && all.Encryption === 'None' && all.Integrity === 'Verified' && all.MD5.length === 32 && all['SHA-256'].length === 64, JSON.stringify(all));
    await push('Copy SHA-256');
    check('a sum can be copied', copied().at(-1) === all['SHA-256']);
    await shot(`${theme}-explorer-details`);
    await legible(theme, '.about dt', '.about dd', '.about .sum');
    await choose(`pictures/${LONG}`);
    check('a picture can be examined, and a long name fits', await can('Examine') && await until('the picture', () => page(`document.querySelector('.pic > [role=img]') !== null`)) && await fits());
    await shot(`${theme}-explorer-picture`);
    const target = at(`${theme}-up.bin`);
    saveTo(target);
    await choose('setup.exe');
    await push('Save as…');
    await saved(target);
    check('a program is saved under a name that does not start it', offered() === at('setup.exe.bin') && fs.readFileSync(target, 'latin1') === 'MZ\x90\0\x03', offered());

    console.log(`${theme}: a ZIP in the ZIP`);
    await choose('older.zip');
    check('it says what it holds', await text('.middle h3') === '2 files' && await can('Open'));
    await legible(theme, '.middle h3');
    await page(`document.querySelector('.rows').focus()`);
    await press('Enter');
    check('Enter opens it, one step further on the path', await shown('one.txt') === 'Plain text · 5 B' && await text('.crumbs') === 'market.png ZIP after the picture older.zip' && (await rows()).join() === 'one.txt*,two.txt');
    await shot(`${theme}-explorer-inner`);
    await push('ZIP after the picture');
    check('the path leads back to where one was', await shown('older.zip') && await chosen() === 'older.zip' && await text('.crumbs') === 'market.png ZIP after the picture');
    await press('Escape');
    check('Esc closes it, and the button it was opened with has the keyboard', !(await isOpen()) && await page(`document.activeElement.textContent === 'Open' && !document.querySelector('.well').closest('[inert]')`));

    console.log(`${theme}: a locked one`);
    await start(theme, ['sealed.png'], {}, [900, 600]);
    await ready();
    check('its card says what it needs', await text('.finding .ds') === '2 files, needs a passphrase', await text('.finding .ds'));
    await open();
    await typed('nope');
    check('every file has a lock, and the field is beside them', await text('.middle h3') === '2 locked files' && await page(`document.querySelectorAll('.item [aria-description], .item[aria-description=Locked]').length`) === 2);
    await shot(`${theme}-explorer-locked`);
    await press('Enter');
    check('a wrong passphrase says so and empties the field', await until('the answer', async () => await text('.middle .said') === 'Could not extract with this passphrase.') && await page(`document.activeElement.value === ''`));
    await shot(`${theme}-explorer-wrong`);
    await legible(theme, '.middle .said', '.middle .btn.primary');
    await typed(locked.phrase);
    await press('Enter');
    check('the right one shows the file, and the locks are gone', await shown('inner.zip') === 'ZIP file · 121 B' && await page(`!document.querySelector('.item[aria-description]')`));
    await choose('letter.txt');
    await turn('Details');
    check('it is asked for once, and the lock is in the details', (await facts()).Encryption === 'AES-256');
    check('the log has the times and neither passphrase nor name', logged.some((line) => /ZIP listed in \d+ ms: 2/.test(line)) && logged.some((line) => /file of a ZIP shown in \d+ ms: 89/.test(line)) && !logged.some((line) => /nope|two {2}boats|letter|inner/.test(line)));

    console.log(`${theme}: many files`);
    await start(theme, ['many.png'], {}, [1200, 800]);
    await ready();
    await open();
    await shown('file 000.txt');
    check('with many files there is a search, and the count is below', await text('.shelf footer') === '240 files, 4 KB' && await page(`document.querySelectorAll('.item').length < 60`), await text('.shelf footer'));
    await shot(`${theme}-explorer-many`);
    await page(`document.querySelector('.shelf input').focus()`);
    await windowOf().webContents.insertText('23');
    check('it leaves the files that match and marks why', await text('.shelf footer') === '13 of 240' && await page(`document.querySelectorAll('.rows mark').length >= 10`), await text('.shelf footer'));
    await shot(`${theme}-explorer-search`);
    await legible(theme, '.rows mark', '.shelf footer .told');
    await windowOf().webContents.insertText('nothing');
    check('or says that there is none', await text('.nope') === 'No match' && await page(`document.querySelector('.shelf .nope').checkVisibility()`) && (await rows()).length === 0);
    await press('Escape');
    check('Esc in the search empties it first', await isOpen() && await text('.shelf footer') === '240 files, 4 KB');
    await page(`document.querySelector('.rows').focus()`);
    await press('End');
    check('the last file of the last folder comes into view and is shown', await shown('file 239.txt') && await page(`(() => { const box = document.querySelector('.rows').getBoundingClientRect(), row = document.querySelector('.item.on').getBoundingClientRect(); return row.top >= box.top && row.bottom <= box.bottom; })()`) && await page(`document.querySelector('.words').textContent`) === 'this is file 239');
    const [from, to] = await pink();
    check('the strip shows where it is, at the end', from > .97 && to > .98, `${from} ${to}`);
    await page(`(() => { const c = document.querySelector('.map canvas'), r = c.getBoundingClientRect(), of = (type) => c.dispatchEvent(new PointerEvent(type, { clientX: r.left + 2, clientY: r.top + 10, bubbles: true })); of('pointermove'); window.tip = document.querySelector('.map output').textContent; of('click'); })()`);
    check('pointing at the strip names a file, and a click chooses it', await page('tip') === 'file 000.txt' && await shown('file 000.txt') && await chosen() === 'file 000.txt', await page('tip'));
    for (const zoom of [1.25, 1.5]) {
      windowOf().webContents.setZoomFactor(zoom);
      await until('the size', () => page(`innerWidth < 1100`));
      await turn('Hex');
      check(`it fits at ${zoom * 100} %`, await fits());
      await shot(`${theme}-explorer-${zoom * 100}`);
    }
    windowOf().webContents.setZoomFactor(1);
  }

  console.log('a single file');
  await start('light', ['single.png'], {}, [900, 600]);
  await ready();
  check('its card names it', await text('.finding .ds') === 'letter.txt, 53 B', await text('.finding .ds'));
  await open();
  await shown('letter.txt');
  check('has no list and no strip, and the keyboard is on the file', await page(`!document.querySelector('.shelf').checkVisibility() && !document.querySelector('.map').checkVisibility() && document.activeElement.matches('.words')`) && await fits());
  await shot('light-explorer-single');
  await push('Close');
  check('the cross closes it', !(await isOpen()));

  console.log('nine deep');
  await start('light', ['deep.png'], {}, [900, 600]);
  await ready();
  await open();
  const here = () => text('#dialog-title'), path = () => page(`[...document.querySelectorAll('.crumbs button')].map((n) => n.textContent).join(' > ')`);
  for (let i = 2; i <= 9; i++) { await shown(`level ${i}.zip`); await page(`(() => { const go = document.querySelector('.middle .btn.primary'); go.click(); go.click(); })()`); await until('one further', async () => await here() === `level ${i}.zip`); }
  await shown('end.txt');
  check('the last is as far as it goes, and the middle of the path is left out', await path() === 'deep.png > ZIP after the picture > … > level 8.zip > level 9.zip', await path());
  check('the path fits', await fits());
  await shot('light-explorer-deep');
  await push('level 8.zip');
  check('one step on the path goes back one', await shown('level 9.zip') && await here() === 'level 8.zip');
  await push('…');
  check('the dots go back to the last one they stand for', await shown('level 7.zip') && await here() === 'level 6.zip', await here());
  await push('ZIP after the picture');
  await shown('level 2.zip');
  await until('it is opened again', () => can('Open'));
  await push('Open', '.read');
  check('and one that was left long ago opens as before', await shown('level 3.zip') && await page(`document.querySelectorAll('.crumbs button').length === 3`));
  await push('deep.png');
  check('and the picture closes all of it', !(await isOpen()));

  console.log('ZIPs that hold nothing but a ZIP');
  await start('light', ['chain.png']);
  await ready();
  await open();
  await shown('1.zip');
  await push('Open', '.read');
  check('fifty of them are gone through at once', await shown('52.zip') && await here() === '51.zip', await here());
  await push('Open', '.read');
  check('and the rest with the next press, down to the letter', await shown('letter.txt') && await page(`document.querySelector('.words').textContent`) === LETTER);
  await push('…');
  check('the way back stops at each', await shown('59.zip') && await can('Open'));
  await push('Open', '.read');
  await page(`document.querySelector('.crumbs button').click()`);
  check('it can be closed on the way', !(await isOpen()) && errors().length === 0, errors().join());

  console.log('ten thousand files');
  await start('light', ['crowd.png'], {}, [1200, 800]);
  await ready();
  await open();
  await shown('file 00000.txt');
  const took = Number(/listed in (\d+) ms: 10050/.exec(logged.find((line) => /ZIP listed/.test(line)))?.[1]);
  check(`the first ten thousand are listed, and it says so (${took} ms)`, await text('.shelf footer') === '10,000 of 10,050 files' && took < 1500, await text('.shelf footer'));
  await page(`document.querySelector('.rows').focus()`);
  const began = Date.now();
  await press('End');
  check(`the last is a key away (${Date.now() - began} ms)`, await shown('file 09999.txt') && await page(`document.querySelectorAll('.item').length < 60`));

  console.log('ways to close it');
  await openPictures(['single.png']);
  await until('the other picture', async () => await text('.tab.on') === 'single.png');
  check('another picture that is opened closes it', !(await isOpen()));
  await ready();
  await open();
  await page(`document.querySelector('.veil').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
  check('and so does a press beside it', !(await isOpen()));
  check('no error in the page', errors().length === 0, errors().join('\n'));
};
