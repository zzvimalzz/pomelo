// SPDX-License-Identifier: AGPL-3.0-or-later
// Files, Convert in the real settings window with the real store: every kind and type of file, a wheel of two pages, one order for a whole kind,
// and the card. Saves screenshots.   npx electron test/ui/customise-convert-shot.js
const { app } = require('electron');
const fs = require('fs');
const { arrange } = require('../../src/app/wheels');
const { allTargets, fileTypes } = require('../../src/features/conversion/catalog/formats');
const { expect: check, failed } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const until = require('../support/until');
const { AWAY, out, sleep, js, shot, calm, fresh, shut, getWindow, mouse, middle, click, settled, point, reach, key, door, titled, search, tabTo, settings } = require('../support/customise-window');
const { PANE, seg, chip, clockwise, hidden, state, stands, reset, said, hot, middleOfPlace, take, drop, drag } = require('../support/customise-ring');

const FORMATS = allTargets(), TYPES = fileTypes(), MOST = 8;
const PNG = 'JPG,WEBP,HEIC,TIFF,AVIF,BMP,PDF,GIF';
const labels = (type, saved) => arrange(FORMATS[type], saved).on.map(({ label }) => label);
const next = (type) => labels(type, settings().wheels[type]).join();
const kind = (id) => `${PANE} .kinds [data-id="${id}"]`;
const type = (id) => `${PANE} .filetypes [data-id="${id}"]`;
const turns = `${PANE} .wheelpages`, leaf = (n) => `${turns} button:nth-child(${n})`, all = `${PANE} .aside .btn`;
const centre = () => js(`document.querySelector('${PANE} .middle').textContent.trim()`);
const button = () => js(`(() => { const b = document.querySelector('${all}'); return b.hidden ? '' : b.textContent; })()`);
const onPage = () => js(`document.querySelector('${turns} [aria-current=true]').getAttribute('aria-label')`);
const chosen = () => js(`[...document.querySelectorAll('${PANE} [role=radio][aria-checked=true]')].map((b) => b.textContent.trim()).sort().join()`);
async function begin(theme, motion) {
  await fresh(theme, 'files', motion);
  await click(door('convert'));
  await titled('Files>Convert');
  await calm();
}

async function everyType() {
  console.log('every kind and every type');
  await begin('light');
  check('it opens on pictures, with the formats of a PNG round its file', (await state()) === `${PNG}|` && (await centre()) === 'PNG' && (await reset()) === '', `${await state()} ${await centre()}`);
  const box = await js(`(() => { const r = (s) => { const b = document.querySelector('${PANE} ' + s).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); }; return { dial: r('.dial'), types: r('.filetypes'), bin: r('.bin'), all: r('.aside .btn'), kinds: r('.kinds'), over: document.querySelector('#content').scrollHeight - document.querySelector('#content').clientHeight }; })()`);
  check('ring and tray stand as on Tools, the kinds are 600 wide under them, and nothing scrolls', box.dial[2] === 292 && box.types[0] - box.dial[0] === 316 && box.types[1] === box.dial[1] && box.bin[1] - box.types[1] - box.types[3] === 12 && box.all[1] - box.bin[1] - box.bin[3] === 12 && box.all[1] + box.all[3] === box.dial[1] + 292 && box.kinds[2] === 600 && box.kinds[0] === box.dial[0] && box.over <= 0, JSON.stringify(box));
  const seen = [], wrong = [];
  const kinds = await js(`[...document.querySelectorAll('${PANE} .kinds button')].map((b) => b.dataset.id)`);
  for (const id of kinds) {
    await click(kind(id));
    await settled();
    const types = await js(`[...document.querySelectorAll('${PANE} .filetypes button')].map((b) => b.dataset.id)`);
    for (const one of types) {
      if (types.length > 1) { await click(type(one)); await settled(); }
      seen.push(one);
      const want = labels(one), pages = Math.ceil(want.length / MOST);
      let ring = await clockwise();
      if (pages > 1) { await click(leaf(2)); await settled(); ring += `,${await clockwise()}`; }
      if (ring !== want.join() || (await js(`document.querySelector('${turns}').hidden`)) !== (pages < 2) || (await js(`document.querySelector('${PANE} .filetypes').parentNode.hidden`)) !== (types.length < 2)) wrong.push(`${one}: ${ring}`);
    }
  }
  check(`the nine kinds hold all ${TYPES.length} types once, each with its own formats`, kinds.length === 9 && seen.toSorted().join() === TYPES.map(({ ext }) => ext).sort().join() && !wrong.length, wrong.join(' ') || seen.join());
  await click(kind('pdf'));
  await settled();
  check('a kind with one type has no types to choose and nothing to use for all', (await button()) === '' && (await chosen()).endsWith('PDF'), `${await button()} ${await chosen()}`);
  await click(kind('image'));
  await settled();
  await click(type('webp'));
  await settled();
  await click(kind('doc'));
  await settled();
  await click(kind('image'));
  await settled();
  check('each kind comes back to the type that was used last', (await centre()) === 'WEBP', await centre());
  await click('#page-files .up');
  await titled('>Files');
  await settled();
  const card = await js(`({ from: document.querySelector('${door('convert')} .from').textContent.trim(), into: [...document.querySelectorAll('${door('convert')} .becomes svg')].map((s) => s.textContent.trim()).join() })`);
  check('and the card shows that type and what it becomes', card.from === 'WEBP' && card.into === next('webp').split(',').slice(0, MOST).join(), JSON.stringify(card));
  await search('tsv');
  check('a search for any type finds Convert', (await js('document.querySelector("#page-files h1").textContent')) === 'Convert');
  await shut();
}

async function twoPages() {
  console.log('ten formats on two pages');
  await begin('light', 'no-preference');
  await click(kind('doc'));
  const first = labels('docx').slice(0, MOST), second = labels('docx').slice(MOST), other = labels('docx');
  await stands(`${first}|`);
  const drawn = await js(`[...document.querySelectorAll('${turns} button')].map((b) => b.querySelectorAll('path').length).join()`);
  check('a DOCX has two pages, each a small wheel with as many segments as it has', second.length === 2 && drawn === '8,2' && (await onPage()) === 'Page 1 of 2', `${drawn} ${await onPage()}`);
  await calm();
  await click(leaf(2));
  await stands(`${second}|`);
  check('a click on one turns to its page', (await onPage()) === 'Page 2 of 2');
  await calm();
  await click(leaf(2));
  await settled();
  check('and a second click stays there', (await onPage()) === 'Page 2 of 2');
  await click(leaf(1));
  await stands(`${first}|`);
  await calm();

  const id = FORMATS.docx[1].id, mine = FORMATS.docx[1].label;
  await take(await middle(`${seg(id)} .label`), await middle(leaf(2)));
  await until('the second page', async () => (await onPage()) === 'Page 2 of 2');
  check('held over one, a format turns to its page', await js(`document.querySelector('${leaf(2)}').matches('.near') && !!document.querySelector('.carried')`));
  await shot('convert-over-page-light');
  const at = await middleOfPlace(0, 3);
  mouse('mouseMove', at, { modifiers: ['leftButtonDown'] });
  await until('room', () => js(`!!document.querySelector('${PANE} .gap')`));
  drop(at);
  const moved = other.toSpliced(1, 1).toSpliced(MOST, 0, mine);
  await stands(`${moved.slice(MOST)}|`);
  check('and lands on it', next('docx') === moved.join() && (await said()) === `${mine}, place 9 of 10` && (await reset()) === 'Reset DOCX', `${next('docx')} ${await said()} ${await reset()}`);
  await calm();
  await js(`document.querySelector('${seg(id)}').focus()`);
  key('Left');
  await stands(`${moved.slice(0, MOST)}|`);
  await calm();
  const before = moved[MOST - 1];
  check('with the arrows the focus goes on to the page before', (await js('document.activeElement.getAttribute("aria-label")')) === before, before);
  key('Right', ['control']);
  const swapped = moved.toSpliced(MOST - 1, 2, mine, before);
  await stands(`${swapped.slice(MOST)}|`);
  check('and Ctrl with an arrow carries one across', next('docx') === swapped.join() && (await js('document.activeElement.getAttribute("aria-label")')) === before, next('docx'));
  for (let i = 0; i < 2; i++) { key('Delete'); await until('one less', async () => (await js(`document.querySelectorAll('${PANE} .hiddenchip:not(.held)').length`)) === i + 1); }
  check('with eight left there is one page and nothing to turn', (await js(`document.querySelector('${turns}').hidden`)) && (await clockwise()).split(',').length === MOST, await state());
  await calm();
  await click(`${PANE} .hiddenchip`);
  await until('the second page', async () => (await js(`document.querySelectorAll('${PANE} .hiddenchip:not(.held)').length`)) === 1 && !(await js(`document.querySelector('${turns}').hidden`)));
  await calm();
  check('one that is shown again is at the end, and its page is there to see', (await clockwise()) === next('docx').split(',').at(-1), await state());
  await click('#page-files .reset');
  await until('Reset to go', async () => (await reset()) === '');
  check('Reset DOCX puts the wheel of DOCX back', next('docx') === other.join() && JSON.stringify(settings().wheels) === '{}');
  await shut();
}

async function oneForAll() {
  console.log('one order for a whole kind');
  await begin('dark', 'no-preference');
  const first = await js(`document.querySelector('${PANE} .middle .picon').getAnimations().length`);
  await click(kind('doc'));
  const flies = await until('the file to fly in', () => js(`document.querySelector('${PANE} .middle .picon').getAnimations().some((a) => a.effect.getTiming().duration === 460)`));
  check('a click on a kind sends its file into the wheel', !first && flies);
  await stands(`${labels('docx').slice(0, MOST)}|`);
  await calm();
  await point(await middle(`${seg('txt')} .label`));
  await click(`${seg('txt')} .minus`);
  await until('TXT to be hidden', () => js(`!!document.querySelector('${chip('txt')}:not(.held)')`));
  await click(kind('image'));
  await stands(`${PNG}|`);
  await calm();
  await drag(await middle(`${seg('pdf')} .label`), await middleOfPlace(0, 8));
  await stands('PDF,JPG,WEBP,HEIC,TIFF,AVIF,BMP,GIF|');
  await calm();
  await point(await middle(`${seg('bmp')} .label`));
  check('the centre says what the file becomes', (await hot()).words === 'to BMP', JSON.stringify(await hot()));
  await click(`${seg('bmp')} .minus`);
  await stands('PDF,JPG,WEBP,HEIC,TIFF,AVIF,GIF|BMP');
  await calm();
  const before = JSON.stringify(settings().wheels);
  check('the button names the kind', (await button()) === 'Use for all pictures', await button());
  await click(all);
  await until('Undo', async () => (await button()) === 'Undo');
  check('every picture gets that order, and where PNG has JPG, JPG has PNG', next('jpg').startsWith('PDF,PNG,WEBP,HEIC,TIFF,AVIF,GIF') && !next('jpg').includes('BMP') && next('webp').startsWith('PDF,JPG,PNG,HEIC'), `${next('jpg')} ${next('webp')}`);
  check('the other kinds keep theirs', settings().wheels.docx.off.join() === 'txt' && !settings().wheels.pdf);
  await point(AWAY);
  await shot('convert-undo-dark');
  await click(all);
  await until('the button to come back', async () => (await button()) === 'Use for all pictures');
  check('Undo takes back just that', JSON.stringify(settings().wheels) === before, JSON.stringify(settings().wheels));
  await click(all);
  await until('Undo', async () => (await button()) === 'Undo');
  await click(type('jpg'));
  await until('the wheel of JPG', async () => (await centre()) === 'JPG');
  check('on another type Undo is still there, and Reset names that one', (await button()) === 'Undo' && (await reset()) === 'Reset JPG', `${await button()} ${await reset()}`);
  await click(kind('doc'));
  await until('the documents', async () => (await button()) === 'Use for all documents');
  await click(kind('image'));
  await until('the pictures', async () => (await centre()) === 'JPG');
  check('and after another kind too', (await button()) === 'Undo', await button());
  await stands(`${next('jpg').split(',').slice(0, MOST)}|BMP`);
  await calm();
  await click('#page-files .reset');
  await until('Reset to go', async () => (await reset()) === '');
  check('Reset JPG leaves the wheel of PNG, and there is no Undo for it', (await button()) === 'Use for all pictures' && !settings().wheels.jpg && !!settings().wheels.png && next('jpg') === labels('jpg').join());
  await click(type('png'));
  await until('the wheel of PNG', async () => (await centre()) === 'PNG');
  await click(all);
  await until('Undo', async () => (await button()) === 'Undo');
  await shut();

  await begin('dark');
  await click(kind('subtitle'));
  await until('the subtitles', async () => (await button()) === 'Same for all subtitles');
  check('where every type has that order already the button says so and does nothing', await js(`document.querySelector('${all}').disabled`));
  await shot('convert-same-dark');
  await click(kind('image'));
  await stands(`${PNG}|`);
  await calm();
  await js('window.frames = 0; const real = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.frames++; return real(f); }; 1');
  await point(await middle(`${seg('webp')} .label`));
  await point(AWAY);
  const drawn = await js('window.frames');
  await sleep(300);
  check('nothing runs while nothing moves', (await js('window.frames')) === drawn);
  await shut();
}

async function card() {
  console.log('the card');
  await fresh('light', 'files', 'no-preference');
  await point(AWAY);
  const row = () => js(`[...document.querySelectorAll('${door('convert')} .becomes svg')].map((s) => ({ name: s.textContent.trim(), size: +s.style.transform.match(/scale\\((.*)\\)/)[1], seen: +s.style.opacity }))`);
  const large = async () => (await row()).sort((a, b) => b.size - a.size)[0].name;
  const still = await row();
  check('a PNG, and under it JPG between two paler and smaller ones', still[0].name === 'JPG' && still[0].size === 1 && still.filter((s) => s.seen > 0).length === 3 && still.every((s, i) => !i || (s.size < 0.7 && s.seen < 0.5)), JSON.stringify(still));
  await shot('files-convert-light');
  const [x, y, width] = await js(`(() => { const b = document.querySelector('${door('convert')}').getBoundingClientRect(); return [b.left, b.top + b.height / 2, b.width]; })()`);
  await reach('convert', [x + width * 0.7, y]);
  const passed = await until('the next one', async () => (await large()) === 'WEBP');
  await point([x + width * 0.3, y]);
  check('the results pass by with the pointer, both ways round', passed && await until('the one before', async () => (await large()) === 'GIF'));
  await point(AWAY);
  await until('the first one', async () => (await row())[0].size === 1);
  await js('window.frames = 0; const real = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.frames++; return real(f); }; 1');
  await sleep(300);
  check('without it the first one is back, and nothing runs', (await large()) === 'JPG' && (await js('window.frames')) === 0);
  await tabTo(door('convert'));
  check('with the focus of the keyboard the second one comes to the middle', await until('the second', async () => (await large()) === 'WEBP'));
  key('Enter');
  check('Enter opens the part', await titled('Files>Convert'));
  await shut();
}

async function looks() {
  console.log('both themes and 640 px');
  for (const theme of ['light', 'dark']) {
    await begin(theme);
    const ratio = async (selector) => { const { text, back } = await js(`(() => { ${SEEN} return ink(document.querySelector('${selector}')); })()`); return +contrast(text, back).toFixed(2); };
    await point(await middle(`${seg('gif')} .label`));
    await shot(`convert-pointed-${theme}`);
    await click(`${seg('gif')} .minus`);
    await settled();
    await click(kind('doc'));
    await settled();
    await click(kind('image'));
    await point(AWAY);
    const seen = {};
    for (const [what, selector] of Object.entries({ type: type('jpg'), chosen: type('png'), kind: `${kind('doc')} span`, 'chosen kind': `${kind('image')} span`, hidden: chip('gif'), all })) seen[what] = await ratio(selector);
    check(`${theme}: every word is 4.5:1`, Object.values(seen).every((r) => r >= 4.5), JSON.stringify(seen));
    const inside = await js(`(() => { const d = document.querySelector('${PANE} .dial'), disc = d.querySelector('.disc').getBoundingClientRect(), name = d.querySelector('.name'); return ${JSON.stringify([...new Set(Object.values(FORMATS).flat().map(({ label }) => `to ${label}`))])}.filter((words) => { name.textContent = words; return name.getBoundingClientRect().width > disc.width - 12; }); })()`);
    check(`${theme}: the longest name fits in the centre`, !inside.length, inside.join());
    await tabTo(type('png'));
    await settled();
    check(`${theme}: the keyboard's focus is seen on a type`, await js(`(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; })()`));
    await shot(`convert-hidden-${theme}`);
    await click(kind('doc'));
    await settled();
    getWindow().setContentSize(640, 600);
    await until('the narrow window', () => js('innerWidth === 640'));
    await settled();
    const narrow = await js(`(() => { const r = (s) => document.querySelector('${PANE} ' + s).getBoundingClientRect(), d = r('.dial'), p = r('.wheelpages'), a = r('.aside'), k = r('.kinds'); return { stacked: a.top >= p.bottom, below: k.top >= a.bottom, fits: k.right <= innerWidth && d.left >= 0 && document.documentElement.scrollWidth <= innerWidth }; })()`);
    const pagesSeen = await js(`(() => { ${SEEN} return [...document.querySelectorAll('${turns} button')].map((b) => ink(b)); })()`);
    check(`${theme}: the small wheel of a page is 3:1, the one on show and the other`, pagesSeen.length === 2 && pagesSeen.every(({ text, back }) => contrast(text, back) >= 3), pagesSeen.map(({ text, back }) => contrast(text, back).toFixed(2)).join());
    const row = await js(`(() => { const r = (s) => document.querySelector('#page-files ' + s).getBoundingClientRect(), t = r('.title'), k = r('.dragkeys'), d = r('.pane:not([hidden]) .dial'); return { under: k.top >= t.bottom, over: k.bottom <= d.top, fits: k.right <= innerWidth }; })()`);
    check(`${theme}: at 640 px the keys stand under the title`, row.under && row.over && row.fits, JSON.stringify(row));
    check(`${theme}: at 640 px the tray stands under the pages and the kinds under that`, narrow.stacked && narrow.below && narrow.fits, JSON.stringify(narrow));
    await shot(`convert-640-${theme}`);
    check(`${theme}: what was hidden stays hidden`, !next('png').includes('GIF') && !(await hidden()), next('png'));
    await shut();
  }
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const run of [everyType, twoPages, oneForAll, card, looks]) await run();
  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
});
