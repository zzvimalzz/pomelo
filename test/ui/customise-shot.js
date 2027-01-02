// SPDX-License-Identifier: AGPL-3.0-or-later
// Opens the real settings window on Customise, with the real store: the drawer, the cards, the parts with Reset, the sliders and the search,
// in both themes, at 640 px and with reduced motion. Saves screenshots.
const { app, screen } = require('electron');
const fs = require('fs');
const { expect: check, failed } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const until = require('../support/until');
const { AWAY, KEYS, out, qualities, sleep, js, motion, shot, calm, fresh, shut, mouse, press, middle, click, settled, point, reach, key, nav, door, title, titled, shownPages, search, current, tabTo, settings, getWindow, slowDown } = require('../support/customise-window');

async function drawer() {
  console.log('the drawer in the side panel');
  await fresh('light', undefined, 'no-preference');
  const state = () => js(`(() => { const d = document.getElementById('drawer'), m = document.querySelector('.marker').getBoundingClientRect(), n = document.querySelector('.nav[aria-current=page]');
    const r = n.getBoundingClientRect(); return { open: document.querySelector('${nav('customize')}').getAttribute('aria-expanded'), inert: d.inert, height: d.offsetHeight, at: n.dataset.v, off: Math.abs((m.top + m.bottom) / 2 - (r.top + r.bottom) / 2), scrolls: document.getElementById('nav').scrollHeight > document.getElementById('nav').clientHeight }; })()`);
  const first = await state();
  check('at first it is shut and out of the reach of the keyboard, and the mark is at General', first.open === 'false' && first.inert && first.height === 0 && first.at === 'general' && first.off < 1, JSON.stringify(first));
  const gaps = await js(`['appearance', 'customize', 'engines', 'updates'].map((id) => document.querySelector('.nav[data-v=' + id + ']').getBoundingClientRect()).map((r, i, all) => i ? +(r.top - all[i - 1].bottom).toFixed(1) : 2).join()`);
  check('shut, it leaves no gap between Customise and Engines', gaps === '2,2,2,2', gaps);

  await click(nav('customize'));
  await titled('>Files');
  await calm();
  const pulled = await state();
  check('a click on Customise opens it on Files, and the mark glides there', pulled.open === 'true' && !pulled.inert && pulled.at === 'files' && pulled.off < 1 && await shownPages() === 'files', JSON.stringify(pulled));
  check('the side panel does not scroll with the drawer open', !pulled.scrolls, await js('`${document.getElementById("nav").scrollHeight} of ${document.getElementById("nav").clientHeight}`'));
  await shot('drawer-light');
  await click(nav('engines'));
  await titled('>Engines');
  await calm();
  const below = await state();
  check('a section under the drawer gets the mark where it stands now', below.at === 'engines' && below.off < 1, JSON.stringify(below));

  await click(nav('desktop'));
  await titled('>Desktop');
  await click(nav('customize'));
  await until('the drawer to shut', async () => (await state()).open === 'false');
  await calm();
  const closed = await state();
  check('a second click shuts it, the page stays, and Customise has the mark', closed.open === 'false' && closed.inert && closed.height === 0 && closed.at === 'customize' && closed.off < 1 && await shownPages() === 'desktop', JSON.stringify(closed));
  await click(nav('general'));
  await until('General', async () => (await shownPages()) === 'general');
  await click(nav('customize'));
  await titled('>Desktop');
  check('from another section it opens on the page that was used last', (await shownPages()) === 'desktop' && (await current()) === 'desktop');

  await click(nav('general'));
  await until('General', async () => (await shownPages()) === 'general');
  getWindow().webContents.send('settings:go', { page: 'customize' });
  await titled('>Desktop');
  check('the app can still ask for Customise', (await shownPages()) === 'desktop');
  await shut();
}

async function cards() {
  console.log('the cards: the grid, and what each does under the pointer');
  await fresh('light', 'files', 'no-preference');
  const box = (selector) => js(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => +n.toFixed(1)); })()`);
  const names = () => js('[...document.querySelectorAll(".page:not([hidden]) .door")].map((d) => d.textContent.replace(/\\s+/g, " ").trim().split(" ").pop() && d.querySelector(":scope > b").textContent).join()');
  check('Files has the cards Convert, Tools and Compress', (await names()) === 'Convert,Tools,Compress', await names());
  const [head, high, one, two] = [await box('#page-files .page-head'), await box(door('convert')), await box(door('tools')), await box(door('compress'))];
  check('the page is 600 wide with a title of 30, 16 under it, and cards of 292 x 212 with 16 between, the first two rows high', head[2] === 600 && head[3] === 30 && high[0] === head[0] && high[1] - head[1] === 46 && high[2] === 292 && high[3] === 440 && one[0] - high[0] === 308 && one[1] === high[1] && one[2] === 292 && one[3] === 212 && two[0] === one[0] && two[1] - one[1] === 228 && one[0] + one[2] === head[0] + 600, JSON.stringify([head, high, one, two]));
  check('a card is one button with the name of its part, and its picture is not read out', await js(`[...document.querySelectorAll('.door')].every((d) => d.tagName === 'BUTTON' && d.querySelector('.scene').getAttribute('aria-hidden') === 'true')`));
  check('Tools shows what is on the wheel, so not Forensic, which is hidden at first', (await js(`[...document.querySelectorAll('${door('tools')} .toolrow i')].map((t) => t.textContent).join()`)) === 'Open,Edit,Collage,Compress,Stack');

  await js('window.frames = 0; const real = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.frames++; return real(f); }; 1');
  const inside = ([left, top, width, height], x, y) => [left + width * x, top + height * y];
  const lean = (id) => js(`(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('${door(id)}')).transform); return Math.max(Math.abs(Math.asin(m.m13)), Math.abs(Math.asin(m.m23))) * 180 / Math.PI; })()`);
  await reach('tools', inside(one, 0.97, 0.05));
  const leaning = await lean('tools');
  check('a card leans towards the pointer, by 3 degrees at most', leaning > 2 && leaning <= 3.01, leaning.toFixed(2));
  await reach('tools', inside(one, 0.5, 0.4));
  const swelling = await js(`(() => { const all = [...document.querySelectorAll('${door('tools')} .toolrow i')]; return { hot: all.filter((t) => t.matches('.hot')).map((t) => t.textContent).join(), sizes: all.map((t) => +getComputedStyle(t).scale), name: +getComputedStyle(document.querySelector('${door('tools')} .hot span')).opacity, arrow: +getComputedStyle(document.querySelector('${door('tools')} b .chev')).opacity }; })()`);
  check('Tools: the one under the pointer is pink, says its name and is the largest, its neighbours swell less, and the arrow is there', swelling.hot === 'Collage' && swelling.name === 1 && swelling.arrow === 1 && swelling.sizes[2] > swelling.sizes[1] && swelling.sizes[1] > swelling.sizes[0] && swelling.sizes[0] > 1, JSON.stringify(swelling));
  await shot('files-tools-light');
  await reach('compress', inside(two, 0.9, 0.4));
  const rolls = () => js(`[...document.querySelectorAll('${door('compress')} .bars i')].map((b) => +(+getComputedStyle(b).getPropertyValue('--roll')).toFixed(2)).join()`);
  check('Compress: the four fruit roll after the pointer', (await rolls()) === '1,1,1,1', await rolls());
  await shot('files-compress-light');
  await point(AWAY);
  const before = await js('window.frames');
  await sleep(300);
  const rest = await js(`({ awake: document.querySelectorAll('.door.awake, .door .hot').length, frames: window.frames, sizes: [...document.querySelectorAll('.toolrow i')].map((t) => t.style.scale).join(), moving: document.getAnimations().length })`);
  check('once the pointer has left, everything is back and nothing runs', !rest.awake && rest.frames === before && rest.sizes === '1,1,1,1,1' && !rest.moving && (await rolls()) === '0.5,0.5,0.5,0.5' && (await lean('tools')) < 0.01, JSON.stringify([rest, await rolls()]));

  await js(`window.woken = 0; for (const d of document.querySelectorAll('.door')) new MutationObserver((all) => { window.woken += all.filter((m) => !m.oldValue.includes('awake') && d.matches('.awake')).length; }).observe(d, { attributeFilter: ['class'], attributeOldValue: true }); 1`);
  const [from, to] = [inside(high, 0.1, 0.25), inside(one, 0.9, 0.5)];
  for (let pass = 0; pass < 6; pass++) for (let i = 0; i <= 12; i++) {
    const part = pass % 2 ? 1 - i / 12 : i / 12;
    mouse('mouseMove', [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part]);
    await sleep(12);
  }
  const woken = await js('window.woken');
  check('a pointer that flies over them wakes none, or hardly one on a slow PC', woken <= 3, String(woken));
  await point(AWAY);

  await click(nav('desktop'));
  await titled('>Desktop');
  await calm();
  check('Desktop has the cards Wheel, Stack and Player', (await names()) === 'Wheel,Stack,Player', await names());
  const ring = await box(`${door('wheel')} .dial`);
  const lit = () => js(`[...document.querySelectorAll('${door('wheel')} .seg.hot')].map((s) => s.textContent).join()`);
  const found = [];
  for (const [x, y] of [[0.5, 0.05], [0.95, 0.5], [0.05, 0.4], [0.5, 0.5]]) {
    await reach('wheel', inside(ring, x, y));
    found.push(await lit());
  }
  check('Wheel: the segment in the direction of the pointer lights, and none over the centre', found.join() === 'Focus,Snip,Music,', found.join());
  await reach('wheel', inside(ring, 0.5, 0.05));
  await shot('desktop-wheel-light');
  const turned = () => js(`[...document.querySelectorAll('${door('stack')} .sheet')].map((s) => getComputedStyle(s).rotate).join()`);
  const flat = await turned();
  await reach('stack', inside(await box(door('stack')), 0.5, 0.4));
  check('Stack: the pile fans out', flat === '-9deg,8deg,0deg' && (await turned()) === '-17deg,16deg,0deg', `${flat} then ${await turned()}`);
  await shot('desktop-stack-light');

  console.log('a card grows into its part, and back');
  await click(door('stack'));
  const growing = () => until('the picture to grow', () => js(`document.getAnimations().some((a) => a.effect.pseudoElement === '::view-transition-group(picture)' && a.effect.getTiming().duration === 420)`));
  check('its picture grows in 420 ms', await growing() && (await title()) === 'Desktop>Stack', await title());
  await calm();
  check('after a click with the mouse no focus ring is drawn', await js('document.activeElement === document.querySelector("#page-desktop .up") && !document.activeElement.matches(":focus-visible")'));
  await click('#page-desktop .up');
  await titled('>Desktop');
  await calm();
  check('the page name in the title leads back', await js('!document.querySelector("#page-desktop .home").hidden && document.querySelectorAll("#page-desktop .pane:not([hidden])").length === 0'));
  await click(door('stack'));
  await growing();
  await click(nav('desktop'));
  check('so does the page in the side panel, also while the picture still grows', await titled('>Desktop'));
  await calm();
  await click(door('wheel'));
  await titled('Desktop>Wheel');
  await calm();
  key('Left', ['alt']);
  check('so does Alt with the Left key', await titled('>Desktop'));
  await calm();
  await click(door('wheel'));
  await titled('Desktop>Wheel');
  await js('document.dispatchEvent(new MouseEvent("mouseup", { button: 3, bubbles: true }))');
  check('and the back button of the mouse', await titled('>Desktop'));
  await calm();
  check('no picture keeps its name for the next move', await js('[...document.querySelectorAll("*")].every((n) => !n.style.viewTransitionName)'));
  await js(`(() => { const doors = document.querySelectorAll('#page-desktop .door'); doors[0].click(); doors[1].click(); })()`);
  await titled('Desktop>Stack');
  await calm();
  check('of two quick clicks the second counts', (await title()) === 'Desktop>Stack' && await js('document.querySelectorAll("#page-desktop .pane:not([hidden])").length === 1 && [...document.querySelectorAll("*")].every((n) => !n.style.viewTransitionName)'));
  await shut();
}

async function keyboard() {
  console.log('by keyboard');
  await fresh('dark', 'desktop', 'no-preference');
  check('Tab reaches the first card', await tabTo(door('wheel')));
  await settled();
  const held = await js(`(() => { const d = document.querySelector('${door('wheel')}'); return { awake: d.matches('.awake:focus-visible'), lit: [...d.querySelectorAll('.hot')].map((s) => s.textContent).join(), px: d.style.getPropertyValue('--px') }; })()`);
  check('it has the focus ring and the shadow, its first segment lights, and it does not lean', held.awake && held.lit === 'Focus' && held.px === '0', JSON.stringify(held));
  await shot('desktop-focus-dark');
  key('Enter');
  await titled('Desktop>Wheel');
  await calm();
  check('Enter opens it, and the focus with its ring is on the way back', await js('document.activeElement.matches("#page-desktop .up:focus-visible")'));
  key('Enter');
  await titled('>Desktop');
  await calm();
  check('Enter there goes back, and the focus is on the card again', await js(`document.activeElement === document.querySelector('${door('wheel')}')`));
  key('Tab');
  await settled();
  check('the pile of Stack fans out for the keyboard too', (await js(`getComputedStyle(document.querySelector('${door('stack')} .sheet')).rotate`)) === '-17deg');
  await shut();
}

async function parts() {
  console.log('Wheel and Stack: each setting, its picture and Reset');
  await fresh('light', 'desktop');
  const reset = () => js('(() => { const b = document.querySelector(".page:not([hidden]) .reset"); return getComputedStyle(b).visibility === "visible" ? b.textContent : ""; })()');
  const texts = () => js('[...document.querySelectorAll(".page:not([hidden]) .pane:not([hidden]) :is(.row b, small, p, h2)")].map((n) => n.textContent).join()');
  const choose = async (page, words) => {
    await click(`#page-${page} .pane:not([hidden]) .dd-btn`);
    await until('the list', () => js(`!!document.querySelector('#page-${page} .pane:not([hidden]) .dd-menu:popover-open')`));
    await js(`[...document.querySelectorAll('#page-${page} .pane:not([hidden]) [role="option"]')].find((o) => o.textContent === '${words}').click()`);
  };
  const options = () => js('[...document.querySelectorAll("#page-desktop .pane:not([hidden]) .dd-menu [role=option]")].map((o) => o.textContent).join()');
  await click(door('wheel'));
  await titled('Desktop>Wheel');
  check('Wheel has a list with three ways to open it, and no other words', (await texts()) === '' && (await reset()) === '' && (await options()) === 'Ctrl or Shift twice,Ctrl twice,Shift twice', await options());
  await choose('desktop', 'Shift twice');
  await until('the key to be stored', () => settings().desktopKey === 'shift');
  await until('Reset', async () => (await reset()) === 'Reset Wheel');
  check('the choice is stored and shown', (await js('document.querySelector("#page-desktop .pane:not([hidden]) .dd-btn").textContent')) === 'Shift twice');
  check('another key from the page is refused', (await js('settingsApi.set({ desktopKey: "alt" }).then((s) => s.desktopKey)')) === 'shift');
  await shot('wheel-light');
  const list = '#page-desktop .pane:not([hidden]) .dd';
  const first = await js(`(async () => {
    const menu = document.querySelector('${list}-menu'), row = menu.querySelector('[data-v="both"]'), told = new Promise((r) => menu.addEventListener('toggle', r, { once: true }));
    menu.showPopover({ source: document.querySelector('${list}-btn') });
    row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    await told;
    const lit = document.activeElement.textContent;
    menu.hidePopover();
    return lit;
  })()`);
  check('a pointer that is on a row before the list has settled keeps it', first === 'Ctrl or Shift twice', first);
  await settled();
  await click(`${list}-btn`);
  await until('the list', () => js(`!!document.querySelector('${list}-menu:popover-open')`));
  await point(await middle(`${list}-menu [data-v="both"]`));
  key('Control');
  await settled();
  const rows = await js(`[...document.querySelectorAll('${list}-menu [role="option"]')].map((o) => { const { backgroundColor, boxShadow } = getComputedStyle(o); return { lit: backgroundColor !== 'rgba(0, 0, 0, 0)', pink: boxShadow.includes('232, 77, 111') }; })`);
  check('one row of the open list is lit, the one under the pointer, and nothing round it is pink', rows.map(({ lit }) => +lit).join('') === '100' && !rows.some(({ pink }) => pink) && !(await js(`getComputedStyle(document.querySelector('${list}-btn')).borderColor`)).includes('232, 77, 111'), JSON.stringify(rows));
  await shot('wheel-list-light');
  key('Down');
  await settled();
  check('the arrows go on from there', (await js('document.activeElement.textContent')) === 'Ctrl twice');
  key('Escape');
  await until('the list to shut', () => js(`!document.querySelector('${list}-menu:popover-open')`));
  await click('#page-desktop .pane:not([hidden]) .switch');
  await until('the wheel to be off', () => settings().desktopWheel === false);
  await settled();
  check('the switch turns the wheel off, and the key is kept for when it is on again', settings().desktopKey === 'shift' && await js(`document.querySelector('${list}-btn').disabled && document.querySelector('${list}-btn').textContent === 'Shift twice'`));
  await shot('wheel-off-light');
  await click('#page-desktop .reset');
  await until('the default', () => settings().desktopKey === 'both' && settings().desktopWheel);

  await click('#page-desktop .up');
  await titled('>Desktop');
  await click(door('stack'));
  await titled('Desktop>Stack');
  const pane = '#page-desktop .pane:not([hidden])';
  const looks = () => js(`[...document.querySelectorAll('${pane} .looks button')].map((one) => one.textContent.replace(/3 ?files|3/g, '') + (one.ariaChecked === 'true' ? '*' : '')).join()`);
  check('Stack has its four looks as pictures, and the row Size', (await texts()) === 'Size' && (await looks()) === 'Caption*,Instant photo,Badge,Tray', JSON.stringify([await texts(), await looks()]));
  for (const look of ['photo', 'badge', 'tray']) {
    await click(`${pane} .looks [data-id="${look}"]`);
    check(`a click on the picture stores ${look}`, await until('the look', () => settings().stackLook === look) && await until('the mark', () => js(`document.querySelector('${pane} .looks [data-id="${look}"]').ariaChecked === 'true'`)) && (await reset()) === 'Reset Stack');
  }
  const wide = () => js(`[...document.querySelectorAll('${pane} .looks .pile')].map((one) => Math.round(one.getBoundingClientRect().width)).join()`);
  for (const [size, width] of [['small', 96], ['large', 134], ['medium', 115]]) {
    await click(`${pane} .seg3 [data-id="${size}"]`);
    check(`${size} is stored, and all four pictures have that size`, await until('the size', () => settings().stackSize === size) && await until('the pictures', async () => (await wide()) === Array(4).fill(width).join()), await wide());
    await settled();
    await shot(`stack-${size}-light`);
  }
  await click(`${pane} .seg3 [data-id="large"]`);
  await click(`${pane} .looks [data-id="photo"]`);
  await until('photo', () => settings().stackLook === 'photo' && settings().stackSize === 'large');
  await settled();
  check('another look from the page is refused', (await js('settingsApi.set({ stackLook: "tilted" }).then((s) => s.stackLook)')) === 'photo');
  await click('#page-desktop .up');
  await titled('>Desktop');
  check('its card has the look and the size too', await js(`!!document.querySelector('${door('stack')} .pile.look-photo.large')`));
  await shut();
}

async function sliders() {
  console.log('Compress: one slider each for images, documents, audio and video');
  await fresh('dark', 'files');
  await click(door('compress'));
  await titled('Files>Compress');
  const slider = (which) => `document.querySelector('.slider[data-level="${KEYS[which]}"]')`;
  const state = (which) => js(`({ level: ${slider(which)}.value, text: ${slider(which)}.getAttribute('aria-valuetext'), name: document.getElementById('${KEYS[which]}Name').textContent })`);
  const marks = (which) => js(`(() => { const t = ${slider(which)}.parentElement; return { ticks: t.querySelectorAll('.ticks i').length, past: t.querySelectorAll('.ticks .past').length, at: t.querySelectorAll('.ticks .at').length, bubble: t.querySelector('.bubble').textContent, shown: +getComputedStyle(t.querySelector('.bubble')).opacity, rec: !document.getElementById('${KEYS[which]}Rec').hidden }; })()`);
  const stored = (which, level) => until(`${which} on ${level}`, () => settings()[KEYS[which]] === level);
  const page = await js(`({ labels: [...document.querySelectorAll('.level-head b')].map((b) => b.textContent).join(), ends: [...document.querySelectorAll('.ends')].map((e) => e.textContent).join('|'), more: document.querySelectorAll('#page-files .pane:not([hidden]) :is(small, p, h2, button)').length })`);
  check('four sliders with only their end names under them and no other text or buttons', page.labels === 'Images,Documents,Audio,Video' && page.ends === Array(4).fill('Smallest fileBest quality').join('|') && !page.more, JSON.stringify(page));
  const all = [await state('images'), await state('pdf'), await state('audio'), await state('video')];
  check('with nothing stored all four sliders are on Balanced', JSON.stringify(all) === JSON.stringify(Array(4).fill({ level: '3', text: 'Balanced', name: 'Balanced' })), JSON.stringify(all));
  const balanced = await marks('images');
  check('each slider has five dots on its track, the two before the handle marked, the percentage ready, "Recommended" on Balanced, and the bubble hidden until the slider is used', JSON.stringify(balanced) === JSON.stringify({ ticks: 5, past: 2, at: 1, bubble: qualities.images[2], shown: 0, rec: true }), JSON.stringify(balanced));
  const nameRight = () => js(`document.getElementById('${KEYS.images}Name').getBoundingClientRect().right`);
  const atBalanced = await nameRight();
  check('Tab reaches the first slider', await tabTo(`.slider[data-level="${KEYS.images}"]`));
  key('Left');
  await stored('images', 2);
  const left = await marks('images');
  check('"Recommended" sits before the stop\'s name, so the name keeps its right edge', Math.abs(atBalanced - await nameRight()) < 0.5);
  check('one stop lower the handle shows that stop\'s quality, one dot fewer is past, and "Recommended" goes', JSON.stringify(left) === JSON.stringify({ ticks: 5, past: 1, at: 1, bubble: qualities.images[1], shown: 1, rec: false }), JSON.stringify(left));
  check('one stop up from the left end, the bubble is centred over the handle', await js(`(() => { const t = ${slider('images')}.parentElement; const b = t.querySelector('.bubble').getBoundingClientRect(), h = t.querySelector('.ticks .at').getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - (h.left + h.right) / 2) < 2; })()`));
  check('the Left key on Images names Smaller file, and Documents does not move', (await state('images')).name === 'Smaller file' && settings().compressPdfLevel === 3 && (await state('pdf')).level === '3', JSON.stringify(await state('images')));
  await js(`${slider('images')}.value = 5; ${slider('images')}.dispatchEvent(new Event('input')); 1`);
  getWindow().webContents.send('updates:found', { state: 'available', current: '0.1.0', latest: '0.2.0', installable: true });
  await until('the update', () => js('document.getElementById("page-updates").textContent.includes("0.2.0")'));
  check('an update that is found while the handle is held does not move it', (await state('images')).level === '5', (await state('images')).level);
  key('Home');
  await stored('images', 1);
  check('Home goes to Smallest file', (await state('images')).name === 'Smallest file');
  const edges = (which) => js(`(() => { const t = ${slider(which)}.parentElement; const b = t.querySelector('.bubble').getBoundingClientRect(), s = t.getBoundingClientRect(); return { left: s.left - b.left, right: b.right - s.right, height: b.height }; })()`);
  const low = await edges('images');
  check('at the smallest stop the bubble is as far left as keeps a gap to the page edge, on one line', Math.abs(low.left - 20) < 2 && low.height < 28, JSON.stringify(low));
  await js(`${slider('pdf')}.focus()`);
  key('End');
  await stored('pdf', 5);
  const high = await edges('pdf');
  check('End on Documents goes to Best quality, and Images stays at 1', (await state('pdf')).name === 'Best quality' && settings().compressImageLevel === 1, JSON.stringify(await state('pdf')));
  check('the Documents slider shows the PDF picture quality, and at the far end the bubble is as far right as keeps a gap to the scroll bar', (await marks('pdf')).bubble === qualities.pdf[4] && Math.abs(high.right - 20) < 2 && high.height < 28, JSON.stringify(high));
  await shot('compress-bubble-dark');
  const [width, height] = getWindow().getContentSize();
  getWindow().setContentSize(700, height);
  await until('the narrow window', () => js('innerWidth === 700'));
  await point(await middle(`.slider[data-level="${KEYS.pdf}"]`));
  const moved = await edges('pdf');
  check('in a window made narrower the bubble is still over the handle', Math.abs(moved.right - 20) < 2, JSON.stringify(moved));
  getWindow().setContentSize(width, height);
  await until('the wide window', () => js(`innerWidth === ${width}`));
  for (const which of ['images', 'pdf', 'audio', 'video']) {
    const rect = await js(`(() => { ${slider(which)}.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = ${slider(which)}.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; })()`);
    for (const [fraction, level] of [[0.02, 1], [0.5, 3], [0.98, 5], [0.27, 2]]) {
      await press([rect.x + rect.w * fraction, rect.y]);
      await stored(which, level);
      check(`a click ${Math.round(fraction * 100)}% along the ${which} track chooses level ${level}`, settings()[KEYS[which]] === level && (await state(which)).level === String(level), JSON.stringify(await state(which)));
    }
  }
  check('the Audio slider shows the bit rate it aims at', (await marks('audio')).bubble === qualities.audio[1] && /^about \d+ kbit\/s$/.test(qualities.audio[1]));
  mouse('mouseMove', AWAY);
  check('the Video slider has no bubble, because its encoder setting means nothing to a user', (await marks('video')).bubble === '' && (await js(`getComputedStyle(${slider('video')}.parentElement.querySelector('.bubble')).display`)) === 'none');
  check('after a click, with the pointer moved away, the slider keeps focus', await js(`document.activeElement === ${slider('video')}`));

  // The logo's one green segment sits between 45 and 90 degrees clockwise from the top, so where it is shows how far the handle has turned.
  const green = async () => {
    const [cx, cy] = await js(`(() => { const r = ${slider('images')}.parentElement.querySelector('.ticks .at').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const box = 44, b = (await getWindow().webContents.capturePage({ x: Math.round(cx) - box / 2, y: Math.round(cy) - box / 2, width: box, height: box })).toBitmap();
    const side = Math.sqrt(b.length / 4);
    let x = 0, y = 0;
    for (let i = 0; i < b.length; i += 4) if (b[i + 1] > b[i + 2] + 10 && b[i + 1] > b[i]) { x += ((i / 4) % side) - side / 2; y += Math.floor(i / 4 / side) - side / 2; }
    return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  };
  const near = (angle, want) => Math.abs(((angle - want + 540) % 360) - 180) < 8;
  const at = (n) => 67.5 + 45 * (n - 1);
  await motion('no-preference');
  await js(`${slider('images')}.focus()`);
  await js('document.getElementById("content").scrollTop = 0');
  key('Home');
  await sleep(700);
  const turns = [await green()];
  for (let n = 2; n <= 5; n++) { key('Right'); await sleep(600); turns.push(await green()); }
  check('the handle is the Pomelo fruit, and it turns one of its eight segments for each stop', turns.every((a, i) => near(a, at(i + 1))), turns.map(Math.round).join('|'));
  const pace = (playbackRate) => getWindow().webContents.debugger.sendCommand('Animation.setPlaybackRate', { playbackRate });
  await pace(.05);
  key('Left');
  const during = [];
  const between = await until('the fruit between the two stops', async () => { during.push(await green()); return !near(during.at(-1), at(5)) && !near(during.at(-1), at(4)); });
  await pace(1);
  await sleep(600);
  const settled = await green();
  check('the turn is eased: on its way the fruit passes angles between the two stops, then it settles on the new one', between && near(settled, at(4)), `${during.map(Math.round).join(',')} then ${Math.round(settled)}`);
  await motion('reduce');
  key('Left');
  await sleep(40);
  const still = await green();
  check('with reduced motion it turns at once', near(still, at(3)), String(Math.round(still)));

  slowDown(150);
  await js(`window.seenLevels = []; window.seenTimer = setInterval(() => seenLevels.push(+${slider('images')}.value), 10)`);
  key('Left');
  await sleep(40);
  key('Left');
  await sleep(500);
  const seen = await js('(clearInterval(seenTimer), seenLevels)');
  slowDown(0);
  check('with a store that answers in 150 ms, two quick presses go 3, 2, 1 and the handle never steps back', seen.every((v, i) => !i || v <= seen[i - 1]) && seen.at(-1) === 1 && settings().compressImageLevel === 1, [...new Set(seen)].join());
  await js('document.querySelector("#page-files .reset").click()');
  await until('the defaults', async () => Object.values(KEYS).every((k) => settings()[k] === 3) && (await state('images')).name === 'Balanced');
  check('Reset Compress puts all four back on Balanced at once', (await state('pdf')).name === 'Balanced' && (await state('audio')).name === 'Balanced' && (await state('video')).name === 'Balanced');
  const described = await js(`[...document.querySelectorAll('.slider')].every((s) => { const d = document.getElementById(s.getAttribute('aria-describedby')); return d.hidden && d.textContent === s.closest('.level').title; })`);
  check('each slider is described by the formats it covers, in a hidden span, the same words as its tooltip', described);
  await shut();
}

async function searching() {
  console.log('search');
  await fresh('light');
  const found = () => js(`[...document.querySelectorAll('.page:not([hidden]) .pane:not([hidden]) :is(.row, .level, .arrange):not([hidden])')].map((r) => (r.querySelector('b')?.textContent ?? r.closest('.pane').dataset.words.split(' ').slice(0, 2).join(' '))).join()`);
  const open = () => js(`document.querySelector('${nav('customize')}').getAttribute('aria-expanded')`);
  await search('compress');
  check('"compress" shows the wheel that has it and the part with all its sliders', (await shownPages()) === 'files' && (await found()) === 'Files Tools,Images,Documents,Audio,Video', await found());
  await search('forensic');
  check('"forensic" shows one part, names it in the title and opens the drawer', (await shownPages()) === 'files' && await js('document.querySelector("#page-files h1").textContent') === 'Tools' && (await open()) === 'true', `${await shownPages()} ${await found()}`);
  for (const [q, want] of [['mp3', 'Files Convert,Audio'], ['jpg', 'Files Convert,Images'], ['tsv', 'Files Convert'], ['forensic', 'Files Tools'], ['tools', 'Files Tools'], ['instant photo', 'Size'], ['shift twice', 'Desktop Wheel'], ['desktop', 'Desktop Wheel,Size,Colour,Show new songs']]) {
    await search(q);
    check(`"${q}" finds ${want}`, (await found()) === want, await found());
  }
  await search('forensic');
  await shot('search-light');
  await js(`document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('Esc brings back the section and the drawer as they were', (await shownPages()) === 'general' && (await open()) === 'false');
  await search('mp3');
  await js('document.querySelector("#page-files .up").click()');
  check('the way back from what a search found is the page with its cards', (await title()) === '>Files' && await js('document.getElementById("q").value === "" && !document.querySelector("#page-files .home").hidden && [...document.querySelectorAll("#page-files .level")].every((l) => !l.hidden)'));
  await search('zzzz');
  check('no match says so, and shows no page', (await shownPages()) === '' && await js('!document.getElementById("empty").hidden'));
  await shut();
}

async function looks() {
  console.log('both themes, 640 px and reduced motion');
  for (const theme of ['light', 'dark']) {
    await fresh(theme, 'files');
    const ratio = async (selector) => { const { text, back } = await js(`(() => { ${SEEN} return ink(document.querySelector('${selector}')); })()`); return +contrast(text, back).toFixed(2); };
    await shot(`files-${theme}`);
    await click(door('compress'));
    await titled('Files>Compress');
    mouse('mouseMove', AWAY);
    await js('document.querySelector(".slider").focus()');
    const words = {};
    for (const selector of ['.level-head output', '.ends span', '.bubble', '.rec', '#page-files .up', '#page-files h1']) words[selector] = await ratio(selector);
    check(`${theme}: the title, the way back, the stop's name, the end names, "Recommended" and the bubble are 4.5:1`, Object.values(words).every((r) => r >= 4.5), JSON.stringify(words));
    const spots = await js(`(() => { const t = document.querySelector('.track').getBoundingClientRect(), c = document.getElementById('content').getBoundingClientRect(), m = document.querySelector('.marker').getBoundingClientRect(), a = document.querySelector('.title .chev').getBoundingClientRect();
      return { track: [t.left + t.width * 0.875, t.top + 11], full: [t.left + t.width * 0.12, t.top + 11], page: [t.left + t.width * 0.875, t.top - 20], thumb: [c.right - 5, c.top + 30], gutter: [c.right - 14, c.top + 30], fruit: [t.left + t.width / 2 - 3, t.top + 3.6], tick: [t.right - 0.5, t.top + 6], mark: [m.left + 1, m.top + 9], side: [m.left + 7, m.top + 9] }; })()`);
    const px = {};
    for (const [name, [x, y]] of Object.entries(spots)) { const b = (await getWindow().webContents.capturePage({ x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 })).toBitmap(); px[name] = [b[2], b[1], b[0]]; }
    const against = (a, b) => +contrast(px[a], px[b]).toFixed(2);
    const seen = { track: against('track', 'page'), full: against('full', 'page'), thumb: against('thumb', 'gutter'), fruit: against('fruit', 'page'), tick: against('tick', 'page'), mark: against('mark', 'side') };
    check(`${theme}: the filled track, the fruit, the stop marks and the mark in the side panel are 3:1, the empty track and the scroll bar 1.5:1`, seen.full >= 3 && seen.fruit >= 3 && seen.tick >= 3 && seen.mark >= 3 && seen.track >= 1.5 && seen.thumb >= 1.5, JSON.stringify(seen));
    await shot(`compress-${theme}`);
    await click(nav('desktop'));
    await titled('>Desktop');
    await shot(`desktop-${theme}`);
    await click(door('stack'));
    await titled('Desktop>Stack');
    await shot(`stack-${theme}-caption`);
    await click('#page-desktop .up');
    await titled('>Desktop');
    await click(door('wheel'));
    await titled('Desktop>Wheel');
    await shot(`wheel-${theme}`);
    await shut();
  }

  await fresh('light', 'desktop');
  const ring = await middle(`${door('wheel')} .dial`);
  mouse('mouseMove', [ring[0], ring[1] - 60]);
  await until('the segment', () => js(`!!document.querySelector('${door('wheel')} .hot')`));
  const still = await js(`(() => { const d = document.querySelector('${door('wheel')}'); return { transform: new DOMMatrix(getComputedStyle(d).transform).isIdentity || d.style.getPropertyValue('--px') === '0', running: document.getAnimations().length }; })()`);
  check('with reduced motion the segment lights at once and the card does not lean', still.transform && !still.running, JSON.stringify(still));
  const pile = await middle(door('stack'));
  mouse('mouseMove', pile);
  await until('the shadow', () => js(`!!document.querySelector('${door('stack')}.awake')`));
  check('the pile does not fan out', (await js(`getComputedStyle(document.querySelector('${door('stack')} .sheet')).rotate`)) === '-9deg');
  await press(pile);
  await titled('Desktop>Stack');
  check('and the part is there without a transition', await js('!document.getAnimations().length'));
  await shut();

  await fresh('dark', 'files');
  getWindow().setContentSize(879, 600);
  await until('879 px', () => js('innerWidth === 879'));
  await settled();
  const columns = () => js(`(() => { const grid = [...document.querySelectorAll('.page:not([hidden]) :is(.home, .arrange)')].find((n) => n.checkVisibility()), c = document.getElementById('content'); return getComputedStyle(grid).gridTemplateColumns.split(" ").length === 2 && c.scrollWidth <= c.clientWidth; })()`);
  check('at 879 px, which Windows makes of 880 on a scaled screen, the cards stand in two columns', await columns());
  await click(door('convert'));
  await titled('Files>Convert');
  check('and so do the ring and its tray', await columns());
  await shut();

  const real = screen.getPrimaryDisplay;
  screen.getPrimaryDisplay = () => { const d = real.call(screen); return { ...d, workArea: { ...d.workArea, width: 664 } }; };
  await fresh('dark', 'files');
  const narrow = () => js('({ width: innerWidth, columns: getComputedStyle(document.querySelector(".page:not([hidden]) .home")).gridTemplateColumns.split(" ").length, high: [...new Set([...document.querySelectorAll(".page:not([hidden]) .door")].map((d) => d.offsetHeight))].join(), fits: document.getElementById("content").scrollWidth <= document.getElementById("content").clientWidth })');
  const files = await narrow();
  check('at 640 px the cards stand in one column, all of one height, and nothing scrolls sideways', files.width === 640 && files.columns === 1 && files.high === '212' && files.fits, JSON.stringify(files));
  await shot('narrow-files-dark');
  for (const [page, part, words] of [['files', 'convert', 'Files>Convert'], ['files', 'tools', 'Files>Tools'], ['desktop', 'wheel', 'Desktop>Wheel']]) {
    await click(nav(page));
    await titled(`>${words.split('>')[0]}`);
    await click(door(part));
    await titled(words);
    check(`at 640 px ${words.replace('>', ', ')} fits`, (await narrow()).fits && await js(`(() => { const p = document.querySelector('.pane:not([hidden]) .arrange'), [dial, aside] = [...p.children].map((n) => n.getBoundingClientRect()); return aside.top >= dial.bottom && aside.left === dial.left && aside.width === dial.width; })()`));
    await shot(`narrow-${part}-dark`);
  }
  await shut();
  screen.getPrimaryDisplay = real;
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const run of [drawer, cards, keyboard, parts, sliders, searching, looks]) await run();
  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
