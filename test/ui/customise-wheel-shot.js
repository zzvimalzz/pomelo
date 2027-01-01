// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of Customise with a wheel, in the real settings window with the real store: things are dragged round it, off it and back, by mouse and
// by keyboard, and the next wheel has them as they were left. Saves screenshots.   npx electron test/ui/customise-wheel-shot.js
const { app } = require('electron');
const fs = require('fs');
const { FILE_TOOLS } = require('../../src/app/drop-flow');
const { DESKTOP_TOOLS } = require('../../src/app/desktop-wheel');
const { arrange } = require('../../src/app/wheels');
const { expect: check, failed } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const until = require('../support/until');
const { AWAY, out, sleep, js, shot, calm, fresh, shut, mouse, middle, click, settled, point, key, door, nav, title, titled, search, tabTo, settings } = require('../support/customise-window');

const PANE = '.page:not([hidden]) .pane:not([hidden])';
const SHIPPED = 'Open,Edit,Collage,Compress,Stack';
const seg = (id) => `${PANE} .seg[data-id="${id}"]`;
const chip = (id) => `${PANE} .hiddenchip[data-id="${id}"]`;
const clockwise = () => js(`(() => { const box = document.querySelector('${PANE} .dial').getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
  return [...document.querySelectorAll('${PANE} .seg')].map((s) => { const r = s.querySelector('.label').getBoundingClientRect(); return [Math.round(Math.atan2(r.left + r.width / 2 - x, y - r.top) * 180 / Math.PI + 360.5) % 360, s.querySelector('.label').textContent]; })
    .sort((a, b) => a[0] - b[0]).map(([, name]) => name).join(); })()`);
const hidden = () => js(`[...document.querySelectorAll('${PANE} .hiddenchip')].map((c) => c.textContent).join()`);
const state = async () => `${await clockwise()}|${await hidden()}`;
const stands = (want) => until(`the wheel ${want}`, async () => (await state()) === want && js('!document.querySelector(".carried, .gap, .held")'));
const reset = () => js('(() => { const b = document.querySelector(".page:not([hidden]) .reset"); return getComputedStyle(b).visibility === "visible" ? b.textContent : ""; })()');
const said = () => js(`document.querySelector('${PANE} .said').textContent`);
const hot = () => js(`(() => { const s = document.querySelector('${PANE} .seg.hot'), d = document.querySelector('${PANE} .dial'); return s && { name: s.dataset.id, words: d.querySelector('.name').textContent, shown: getComputedStyle(d.querySelector('.name')).opacity, minus: getComputedStyle(s.querySelector('.minus')).opacity, out: getComputedStyle(s).translate, focus: s.matches(':focus-visible') }; })()`);
const words = (list, saved) => arrange(list, saved).on.map(({ label }) => label).join();
const nextTools = () => words(FILE_TOOLS, settings().wheels.tools);
const nextDesktop = () => words(DESKTOP_TOOLS, settings().wheels.desktop);

const middleOfPlace = (n, count) => js(`(() => { const r = document.querySelector('${PANE} .dial').getBoundingClientRect(), a = (${n} * 360 / ${count} - 90) * Math.PI / 180, k = 114 * r.width / 340; return [r.left + r.width / 2 + k * Math.cos(a), r.top + r.height / 2 + k * Math.sin(a)]; })()`);
async function take(from, to) {
  mouse('mouseMove', from);
  mouse('mouseDown', from, { button: 'left', clickCount: 1 });
  mouse('mouseMove', [from[0] + 8, from[1] + 8], { modifiers: ['leftButtonDown'] });
  await until('the chip', () => js('!!document.querySelector(".carried")'));
  mouse('mouseMove', to, { modifiers: ['leftButtonDown'] });
  await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
}
const drop = (at) => mouse('mouseUp', at, { button: 'left', clickCount: 1 });
async function drag(from, to) { await take(from, to); drop(to); }
const open = async (page, part, name) => { await click(nav(page)); await titled(`>${name.split('>')[0]}`); await calm(); await click(door(part)); await titled(name); await calm(); };

async function byMouse() {
  console.log('the wheel of a file: dragged round, off and back');
  await fresh('light', 'files', 'no-preference');
  await click(door('tools'));
  await titled('Files>Tools');
  await calm();
  check('the ring has the tools as Pomelo ships them, and Forensic waits beside it', (await state()) === `${SHIPPED}|Forensic` && (await reset()) === '', await state());
  const grid = await js(`(() => { const box = (s) => { const r = document.querySelector('${PANE} ' + s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }; return { dial: box('.dial'), list: box('.dd-btn'), bin: box('.bin'), pane: box('.arrange') }; })()`);
  check('the ring is 292 wide, the list and the tray 284 beside it with 24 between, together as high as the ring', grid.dial[2] === 292 && grid.bin[2] === 284 && grid.bin[0] - grid.dial[0] === 316 && grid.list[0] === grid.bin[0] && grid.list[2] === 284 && grid.list[1] === grid.dial[1] && grid.bin[1] - grid.list[1] - grid.list[3] === 12 && grid.bin[1] + grid.bin[3] === grid.dial[1] + 292 && grid.pane[2] === 600, JSON.stringify(grid));
  await point(await middle(`${seg('edit')} .label`));
  const pointed = await hot();
  check('the one under the pointer is pink, moves out 7 px, has a minus, and the centre says what it is for', pointed?.name === 'edit' && pointed.words === 'for pictures' && pointed.shown === '1' && pointed.minus === '1' && Math.abs(Math.hypot(...pointed.out.split(' ').map(parseFloat)) - 7) < 0.1 && !pointed.focus, JSON.stringify(pointed));
  await shot('ring-pointed-light');

  const from = await middle(`${seg('edit')} .label`);
  await take(from, await middleOfPlace(3, 5));
  await calm();
  const carried = await js(`({ chip: document.querySelector('.carried').textContent, gap: document.querySelector('${PANE} .gap').dataset.id, minus: document.querySelectorAll('${PANE} .hot').length })`);
  check('carried, it is a chip under the pointer, the others make room, and its place is a pale gap', carried.chip === 'Edit' && carried.gap === 'edit' && !carried.minus && (await until('room', async () => (await clockwise()) === 'Open,Collage,Compress,Edit,Stack')), JSON.stringify(carried));
  await shot('ring-carried-light');
  key('Escape');
  await stands(`${SHIPPED}|Forensic`);
  drop(await middleOfPlace(3, 5));
  check('Esc puts it back, and nothing is stored', JSON.stringify(settings().wheels) === '{}' && (await title()) === 'Files>Tools');
  await take(from, await middleOfPlace(3, 5));
  await js('document.body.dispatchEvent(new PointerEvent("lostpointercapture"))');
  drop(await middleOfPlace(3, 5));
  await stands(`${SHIPPED}|Forensic`);
  check('so does a pointer that is taken away', JSON.stringify(settings().wheels) === '{}');

  await drag(from, await middleOfPlace(3, 5));
  await stands('Open,Collage,Compress,Edit,Stack|Forensic');
  check('let go, it stays there, the next wheel has it there, and Reset Tools appears', nextTools() === 'Open,Collage,Compress,Edit,Stack' && (await until('Reset', async () => (await reset()) === 'Reset Tools')) && (await said()) === 'Edit, place 4 of 5', nextTools());
  await take(await middle(chip('forensic')), await middleOfPlace(1, 6));
  await drop(await middleOfPlace(1, 6));
  await stands('Open,Forensic,Collage,Compress,Edit,Stack|');
  check('Forensic is switched on by dragging it onto the wheel', nextTools() === 'Open,Forensic,Collage,Compress,Edit,Stack', nextTools());
  check('an empty tray says what it is for', (await js(`getComputedStyle(document.querySelector('${PANE} .bin-list'), '::before').content`)) === '"Drag here to hide"');
  await point(AWAY);
  await shot('ring-all-light');

  await take(await middle(`${seg('collage')} .label`), await middle(`${PANE} .bin`));
  check('over the tray the tray has a pink edge', await js(`document.querySelector('${PANE} .bin').matches('.near')`));
  await calm();
  await shot('ring-tray-light');
  drop(await middle(`${PANE} .bin`));
  await stands('Open,Forensic,Compress,Edit,Stack|Collage');
  check('let go there it is hidden, and not on the next wheel', nextTools() === 'Open,Forensic,Compress,Edit,Stack' && (await said()) === 'Collage hidden' && await js(`!document.querySelector('${PANE} .near')`), nextTools());
  await point(await middle(`${seg('compress')} .label`));
  await click(`${seg('compress')} .minus`);
  await stands('Open,Forensic,Edit,Stack|Collage,Compress');
  check('the minus hides too', nextTools() === 'Open,Forensic,Edit,Stack');
  await click(chip('collage'));
  await stands('Open,Forensic,Edit,Stack,Collage|Compress');
  check('a click on a hidden one puts it at the end', nextTools() === 'Open,Forensic,Edit,Stack,Collage');
  for (const id of ['open', 'forensic', 'edit', 'stack']) {
    await point(await middle(`${seg(id)} .label`));
    await click(`${seg(id)} .minus`);
    await until(`${id} to be hidden`, () => js(`!!document.querySelector('${chip(id)}:not(.held)')`));
  }
  await calm();
  check('one left is the whole ring', await js(`document.querySelector('${seg('collage')} .face').getAttribute('d').split('M').length === 3`));
  await point(await middle(`${seg('collage')} .label`));
  await shot('ring-last-light');
  await click(`${seg('collage')} .minus`);
  const shaken = await js(`document.querySelector('${seg('collage')}').getAnimations({ subtree: true }).length`);
  await drag(await middle(`${seg('collage')} .label`), await middle(`${PANE} .bin`));
  await stands('Collage|Compress,Open,Forensic,Edit,Stack');
  check('the last one shakes and stays, by the minus and by dragging', shaken > 0 && nextTools() === 'Collage' && settings().wheels.tools.on.join() === 'collage');
  await click('#page-files .up');
  await titled('>Files');
  await calm();
  const small = () => js(`[...document.querySelectorAll('${door('tools')} .toolrow i')].map((t) => t.textContent).join()`);
  await point(await middle(door('tools')));
  check('its card shows the one that is left, and answers the pointer', (await small()) === 'Collage' && await js(`!!document.querySelector('${door('tools')} .toolrow .hot')`));
  await click(door('tools'));
  await titled('Files>Tools');
  await calm();
  await click('#page-files .reset');
  await stands(`${SHIPPED}|Forensic`);
  check('Reset Tools puts everything back as Pomelo ships it, and goes', JSON.stringify(settings().wheels) === '{}' && (await until('Reset to go', async () => (await reset()) === '')) && await js('document.activeElement === document.querySelector("#page-files .up")'));
  await calm();
  await point(await middle(`${seg('edit')} .label`));
  await click(`${seg('edit')} .minus`);
  await until('Reset to come back', async () => (await reset()) === 'Reset Tools');
  await js(`document.getAnimations().forEach((a) => a.updatePlaybackRate(0.05)), document.querySelector('#page-files .reset').click()`);
  await stands(`${SHIPPED}|Forensic`);
  check('Reset while a tool is still on its way puts it back too', JSON.stringify(settings().wheels) === '{}' && (await state()) === `${SHIPPED}|Forensic`, await state());
  await calm();
  const listed = () => js(`({ shown: document.querySelector('${PANE} .dd-btn').textContent, all: [...document.querySelectorAll('${PANE} .dd-menu [role="option"]')].map((o) => o.textContent).join() })`);
  check('the list says that Shift opens the tools', JSON.stringify(await listed()) === '{"shown":"Shift while dragging","all":"Shift while dragging,Off"}', JSON.stringify(await listed()));
  await click(`${PANE} .dd-btn`);
  await until('the list', () => js(`!!document.querySelector('${PANE} .dd-menu:popover-open')`));
  await shot('tools-list-light');
  await click(`${PANE} .dd-menu [data-v="off"]`);
  await until('Reset to come', async () => (await reset()) === 'Reset Tools');
  check('Off turns the tools off, keeps how they are arranged, and can be reset', settings().toolsKey === 'off' && (await listed()).shown === 'Off' && (await state()) === `${SHIPPED}|Forensic`);
  await click('#page-files .reset');
  await until('Reset to go', async () => (await reset()) === '');
  check('Reset Tools turns them on again', settings().toolsKey === 'shift' && (await listed()).shown === 'Shift while dragging');
  await calm();
  await js('window.frames = 0; const real = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.frames++; return real(f); }; 1');
  await point(await middle(`${seg('open')} .label`));
  await point(AWAY);
  const before = await js('window.frames');
  await sleep(300);
  check('nothing runs while nothing moves', (await js('window.frames')) === before, `${before} then ${await js('window.frames')}`);
  await shut();
}

async function byKeyboard() {
  console.log('the wheel without a file, by keyboard');
  await fresh('dark', 'desktop', 'no-preference');
  await tabTo(door('wheel'));
  key('Enter');
  await titled('Desktop>Wheel');
  await calm();
  check('the ring has the seven tools, nothing is hidden, and the list of keys stands above the tray', (await state()) === 'Focus,On top,Snip,Colour,Stack,Music,Awake|' && await js(`(() => { const [dial, list, bin] = ['.dial', '.dd-btn', '.bin'].map((s) => document.querySelector('${PANE} ' + s).getBoundingClientRect()); return list.top === dial.top && bin.top - list.bottom === 12 && Math.abs(bin.bottom - dial.bottom) < 1 && list.left === bin.left && list.right === bin.right; })()`), await state());
  check('Tab reaches the ring once, at its first tool', await tabTo(seg('focus')) && (await js(`document.querySelectorAll('${PANE} .seg[tabindex="0"]').length`)) === 1);
  await settled();
  const first = await hot();
  check('it is pink with a ring round it, and the centre says its name', first.name === 'focus' && first.focus && first.words === 'Focus' && await js(`getComputedStyle(document.querySelector('${seg('focus')} .outline')).stroke === 'rgb(245, 245, 247)'`), JSON.stringify(first));
  key('Right');
  key('Right');
  await settled();
  check('the arrows go round', (await hot()).name === 'snip');
  await shot('ring-focus-dark');
  key('Left', ['control']);
  key('Left', ['control']);
  key('Left', ['control']);
  await stands('Focus,On top,Colour,Stack,Music,Awake,Snip|');
  check('Ctrl with an arrow moves it, round the end too, and says where it is', nextDesktop() === 'Focus,On top,Colour,Stack,Music,Awake,Snip' && (await said()) === 'Snip, place 7 of 7' && (await hot()).name === 'snip', await said());
  key('Delete');
  await stands('Focus,On top,Colour,Stack,Music,Awake|Snip');
  await settled();
  check('Delete hides it, says so, and the focus goes to its neighbour', nextDesktop() === 'Focus,On top,Colour,Stack,Music,Awake' && (await said()) === 'Snip hidden' && (await hot()).name === 'awake' && (await hot()).focus);
  key('Tab');
  key('Tab');
  const button = await js('({ name: document.activeElement.getAttribute("aria-label"), tag: document.activeElement.tagName })');
  check('Tab goes on to the list and then to what is hidden, a button', button.name === 'Show Snip' && button.tag === 'BUTTON', JSON.stringify(button));
  key('Enter');
  await stands('Focus,On top,Colour,Stack,Music,Awake,Snip|');
  await settled();
  check('Enter shows it again, and the focus follows it', nextDesktop() === 'Focus,On top,Colour,Stack,Music,Awake,Snip' && (await hot())?.name === 'snip' && (await hot()).focus);
  key('Left', ['alt']);
  check('Alt with the Left key still leads back', await titled('>Desktop'));
  await calm();
  check('the card has the new order', (await js(`[...document.querySelectorAll('${door('wheel')} .label')].map((l) => l.textContent).join()`)) === 'Focus,On top,Colour,Stack,Music,Awake,Snip');
  await click(door('wheel'));
  await titled('Desktop>Wheel');
  await calm();
  await js(`settingsApi.set({ desktopKey: 'off', wheels: { desktop: { on: ['music'], off: [] }, tools: { on: ['stack'], off: [] } } })`);
  await open('files', 'tools', 'Files>Tools');
  await open('desktop', 'wheel', 'Desktop>Wheel');
  await js(`[...document.querySelectorAll('${PANE} .dd-menu [role="option"]')].find((o) => o.textContent === 'Ctrl twice').click()`);
  await stands('Music,Focus,On top,Snip,Colour,Stack,Awake|');
  await click('#page-desktop .reset');
  await stands('Focus,On top,Snip,Colour,Stack,Music,Awake|');
  check('Reset Wheel puts the key and this wheel back, and leaves the other wheel', settings().desktopKey === 'both' && JSON.stringify(settings().wheels) === '{"tools":{"on":["stack"],"off":[]}}', JSON.stringify(settings().wheels));
  await shut();
}

async function looks() {
  console.log('both themes and reduced motion');
  for (const theme of ['light', 'dark']) {
    await fresh(theme, 'files');
    const ratio = async (selector) => { const { text, back } = await js(`(() => { ${SEEN} return ink(document.querySelector('${selector}')); })()`); return +contrast(text, back).toFixed(2); };
    await click(door('tools'));
    await titled('Files>Tools');
    await shot(`tools-${theme}`);
    check(`${theme}: the name of a hidden tool is 4.5:1`, (await ratio(chip('forensic'))) >= 4.5, String(await ratio(chip('forensic'))));
    const colours = await js(`(() => { const s = document.querySelector('${seg('open')}'), c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }, of = (n, what) => rgb(getComputedStyle(n)[what]);
      const idle = [of(s.querySelector('.label'), 'fill'), of(s.querySelector('.face'), 'fill')], d = document.querySelector('${PANE} .dial'), name = [of(d.querySelector('.name'), 'fill'), of(d.querySelector('.disc'), 'fill')], minus = [of(s.querySelector('.minus circle'), 'fill'), of(s.querySelector('.minus path'), 'stroke')];
      return { idle, name, minus }; })()`);
    await point(await middle(`${seg('open')} .label`));
    colours.hot = await js(`(() => { const s = document.querySelector('${seg('open')}'), c = document.createElement('canvas').getContext('2d'); const of = (n) => { c.fillStyle = getComputedStyle(n).fill; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }; return [of(s.querySelector('.label')), of(s.querySelector('.face'))]; })()`);
    const seen = Object.fromEntries(Object.entries(colours).map(([what, pair]) => [what, +contrast(...pair).toFixed(2)]));
    check(`${theme}: the words on a segment, on the pink one and in the centre, and the minus are 4.5:1`, Object.values(seen).every((r) => r >= 4.5), JSON.stringify(seen));
    const inside = await js(`(() => { const d = document.querySelector('${PANE} .dial'), disc = d.querySelector('.disc').getBoundingClientRect(), name = d.querySelector('.name'), r = disc.width / 2; return ['for PDFs', 'for pictures', 'for 2+ pictures', 'for most files', 'for any file', 'On top'].filter((words) => { name.textContent = words; const b = name.getBoundingClientRect(); return Math.hypot(b.width / 2, b.bottom - 3 - disc.top - r) > r - 2; }); })()`);
    check(`${theme}: the words fit in the centre`, !inside.length, inside.join());
    await click(chip('forensic'));
    await stands(`${SHIPPED},Forensic|`);
    check(`${theme}: with reduced motion it is there at once`, await js('!document.getAnimations().length'));
    await point(AWAY);
    await shot(`tools-empty-tray-${theme}`);
    const empty = await js(`(() => { ${SEEN} const list = document.querySelector('${PANE} .bin-list'), text = getComputedStyle(list, '::before').color, look = document.createElement('span'); look.style.color = text; look.textContent = 'x'; list.append(look); const pair = ink(look); look.remove(); return pair; })()`);
    check(`${theme}: "Drag here to hide" is 4.5:1`, contrast(empty.text, empty.back) >= 4.5, contrast(empty.text, empty.back).toFixed(2));
    await search('forensic');
    await shot(`search-wheel-${theme}`);
    await shut();
  }
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const run of [byMouse, byKeyboard, looks]) await run();
  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
});
