// SPDX-License-Identifier: AGPL-3.0-or-later
// The reader behind the image editor's Text panel, python/read_picture.py: lines and their places on a page turned each way, the order of columns and
// rows, codes, and a file that is no picture. And python/hidden_codes.py, which uses it, for the Forensic window. Both need the OCR engine.
//   node test/integration/python/read-picture.test.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const sharp = require('sharp');
const { detectEngines, getEngines, readPicture, hiddenCodes } = require('../../../src/features/conversion');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');
const until = require('../../support/until');

(async () => {
  detectEngines();
  const python = getEngines().ocr;
  if (!python) { console.log('  OCR engine not installed: skipped'); finish(0); return; }
  const drawer = path.join(__dirname, '..', '..', 'support', 'read-picture.py'), folder = path.dirname(scriptPath('read_picture.py'));
  const draw = (...args) => spawnSync(python, ['-W', 'ignore', drawer, folder, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 1 << 24 });

  const made = draw();
  if (made.status !== 0) throw new Error(made.stderr);
  const found = JSON.parse(made.stdout);
  const copied = (name) => found[name].lines.map((line) => line.before + line.text).join('');
  const words = (name) => copied(name).split(/\n+/).filter(Boolean);
  const near = (a, b, by = 12) => Math.abs(a - b) <= by;

  console.log('lines');
  const page = ['A title that stands over both of the columns', ...['Left', 'Right'].flatMap((side) => [1, 2, 3, 4, 5, 6, 7].map((n) => `${side} column line ${n} runs on`))];
  expect('two columns are read one after the other, under the title over both', words('columns').join('\n') === page.join('\n'), words('columns').join(' / '));
  for (const angle of [90, 180, 270, 8]) expect(`and so is the page turned ${angle} degrees`, words(`turned ${angle}`).join('\n') === page.join('\n'), words(`turned ${angle}`).join(' / '));
  const title = found.columns.lines[0];
  expect('a line is where it stands, level', near(title.cx - title.w / 2, 200) && near(title.cy, 56) && title.angle === 0 && title.w > 850 && title.h < 70, JSON.stringify(title));
  const [left, over, right] = [90, 180, 270].map((angle) => found[`turned ${angle}`].lines[0]);
  expect('on its side or upside down its angle says which way it runs', near(left.angle, -90, 3) && near(Math.abs(over.angle), 180, 3) && near(right.angle, 90, 3) && [left, over, right].every((line) => near(line.w, title.w, 20) && near(line.h, title.h)), JSON.stringify([left, over, right]));
  expect('and its place is turned with the page', near(left.cx, title.cy) && near(left.cy, 1600 - title.cx) && near(over.cx, 1600 - title.cx) && near(over.cy, 700 - title.cy) && near(right.cx, 700 - title.cy) && near(right.cy, title.cx), JSON.stringify([left, over, right]));
  expect('a price stays in the row of what it is for', words('receipt').join() === [1, 2, 3, 4, 5].map((n) => `Oat milk number ${n}\t${n + 2}.50`).join(), words('receipt').join(' / '));
  expect('a blank picture has nothing', found.blank.lines.length === 0 && found.blank.codes.length === 0);

  const story = ['The morning ferry', 'The boat leaves at seven and calls at both of the islands before noon. Bring a coat, because the wind is cold.\nTickets are sold on board.',
    'Dogs travel free of charge.', 'Adult\t12.50\nChild\t6.25'];
  expect('a wrapped line runs on, a paragraph and a heading stand by themselves, and the cells of a table are kept apart', copied('story') === story.join('\n\n'), JSON.stringify(copied('story')));
  expect('short columns whose rows do not line up are read one after the other', copied('badge') === 'Sample Person\n12 Example Road\nExample Park\n10000 Sampletown\n\nVisitor\nDay pass', JSON.stringify(copied('badge')));
  const entries = Array.from({ length: 50 }, (_, i) => `Entry number ${i + 1} of the long page is here`);
  expect('a long screenshot is read to its end, each line once', words('tall').join('\n') === entries.join('\n'), words('tall').join(' / ').slice(0, 600));
  const last = found.tall.lines.at(-1);
  expect('and its lines are where they stand', near(last.cx - last.w / 2, 80) && near(last.cy, 60 + 49 * 110 + 13), JSON.stringify(last));
  expect('small icons beside words are not taken for letters', words('icons').join() === 'Lecture notes,Practice quiz,Reading list,Final grade: 0', words('icons').join(' / '));

  console.log('codes');
  const held = ['barcode 036000291452', 'barcode 4006381333931', 'barcode 96385074', 'qr WIFI:T:WPA;S:Home;P:secret;;', 'qr https://example.com/a?b=1', 'qr javascript:alert(1)'];
  for (const name of ['codes', 'codes on their side']) {
    const codes = found[name].codes.map((code) => `${code.kind} ${code.text}`).sort();
    expect(`${name}: three QR codes, an EAN-13, a UPC-A and an EAN-8, each once`, codes.join() === held.join(), codes.join());
  }
  const upright = copied('card');
  expect('a card with a pattern behind its letters is read whole', upright === 'SAMPLE PERSON\nFLAT 12\nTHE EXAMPLE BUILDING\nLONG SAMPLE STREET\n10000 SAMPLETOWN\nEXAMPLE COUNTY', JSON.stringify(upright));
  for (const [name, angle] of [['card on its side', -90], ['card on its other side', 90]]) {
    expect(`and so is a ${name}`, copied(name) === upright && found[name].lines.every((line) => near(line.angle, angle, 3)), JSON.stringify(found[name].lines.map((line) => [line.text, line.angle])));
  }
  const [far] = found.far.codes;
  expect('a small barcode at an angle in a large photo is found where it stands', found.far.codes.length === 1 && far.text === '4006381333931' && near(far.cx, 1900 + 357 / 2, 30) && near(far.cy, 1470, 30) && near(Math.max(far.w, far.h), 285, 90), JSON.stringify(found.far.codes));
  expect('the squares of a code are not taken for letters', found.codes.lines.length === 0, words('codes').join(' / '));
  const first = found.codes.codes.find((code) => code.text.startsWith('https:'));
  expect('a code is where it stands', near(first.cx, 208, 20) && near(first.cy, 248, 20) && near(first.w, first.h, 6), JSON.stringify(first));

  console.log('as the editor asks for it');
  const jpg = path.join(tmp.dir('read-picture'), 'codes.jpg');
  if (draw(jpg).status !== 0) throw new Error('no picture');
  const answer = await readPicture(fs.readFileSync(jpg));
  expect('a JPG on its standard input gives the same codes', answer.codes.map((code) => `${code.kind} ${code.text}`).sort().join() === held.join() && Array.isArray(answer.lines), JSON.stringify(answer.codes.map((code) => code.text)));
  const why = await readPicture(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3])).catch((e) => e.message);
  expect('a damaged one gives a plain reason', why === 'The picture could not be read', String(why));

  console.log('codes that only the pixels hold');
  const { data: drawn, info: { width, height, channels } } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true }), size = { width, height, low: 2 };
  let seed = 5;
  const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
  const filled = (of) => { const pixels = Buffer.alloc(width * height * 4, 255); for (let i = 0; i < width * height; i++) pixels.set(of(drawn[i * channels] > 127), i * 4); return pixels; };
  const all = async (pixels, more = size) => (await hiddenCodes(pixels, more)).map(({ kind, text, channel, bit }) => `${channel} ${bit} ${kind} ${text}`).sort().join();
  const inBlue = filled((light) => [noise(), noise(), noise() & 254 | light]), expected = (place) => held.slice(1).filter((code) => !code.includes('96385074')).map((code) => `${place} ${code}`).join();
  expect('in the lowest bit of blue', await all(inBlue) === expected('2 0'), await all(inBlue));
  expect('that bit is left alone when it is not asked for', await all(inBlue, { ...size, low: 0 }) === '');
  const faint = await all(filled((light) => [90, 90, 90, light ? 255 : 251]));
  expect('in the alpha channel, however faint', faint === expected('3 null'), faint);
  expect('one that can be seen in the picture is not hidden', await all(filled((light) => Array(3).fill(light ? 255 : 0))) === '');
  expect('noise holds none', await all(filled(() => [noise(), noise(), noise()])) === '');
  const refused = await hiddenCodes(inBlue.subarray(4), size).catch((e) => e.message);
  expect('pixels that do not fit the size give a plain reason', refused === 'The picture could not be read', String(refused));

  console.log('Stop');
  const running = () => spawnSync('powershell', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | Where-Object CommandLine -match 'hidden_codes.py.* 6007 4001').Count"], { encoding: 'utf8', windowsHide: true }).stdout.trim();
  const stop = new AbortController(), large = hiddenCodes(Buffer.alloc(6007 * 4001 * 4, 90), { width: 6007, height: 4001, low: 2, signal: stop.signal }).then(() => 'done', () => 'stopped');
  expect('the reader runs', await until('the reader', () => running() !== '0'));
  stop.abort();
  expect('and is gone when it is stopped', await large === 'stopped' && await until('its end', () => running() === '0'));

  finish();
})();
