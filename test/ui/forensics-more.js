// SPDX-License-Identifier: AGPL-3.0-or-later
// More and Compare in the Forensic window: the views that fit a picture, stopping a slow one, and other pictures beside the one on show, how
// much of each differs, moving two together and closing them again.
const fs = require('fs');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const { until, windowOf, hand, sleep } = require('../support/editor-window');
const { page, text } = require('../support/forensics-explorer');

const W = 480, H = 320;

module.exports = async function moreAndCompare({ at, start, open, ready, shot, readable, logged, errors }) {
  const { press, click, mouse } = hand(windowOf);
  const shown = (selector) => page(`!!document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`);
  const tool = () => page(`document.querySelector('#tools .on').textContent`), chosen = () => page(`document.querySelector('#strip [aria-checked="true"]')?.textContent`);
  const views = () => page(`[...document.querySelectorAll('#strip .th')].map((n) => n.textContent).join()`);
  const drawn = (what, more = {}) => until(what, async () => logged.some((line) => line.startsWith(`forensic: ${what}`)) || null).then(() => sleep(more.ms ?? 150));
  const tabs = () => page(`[...document.querySelectorAll('.tab')].map((n) => n.title + (n.classList.contains('on') ? '*' : '')).join() || document.getElementById('name').textContent + '*'`);
  const pile = () => page(`[...document.querySelectorAll('.other .th')].map((n) => n.getAttribute('aria-label') + (n.getAttribute('aria-checked') === 'true' ? '*' : '')).join(' | ')`);
  const said = async (what, list) => check(what, !!await until(what, async () => (await pile()) === list), await pile());
  const names = () => page(`[...document.querySelectorAll('.whose')].filter((n) => n.checkVisibility()).map((n) => [...n.children].map((one) => one.textContent).join(' ')).join(' | ')`);
  const brightest = () => page(`(() => { const c = document.getElementById('canvas'), d = devicePixelRatio, u = document.getElementById('under').getBoundingClientRect(), r = c.getBoundingClientRect(), { data } = c.getContext('2d').getImageData((u.left - r.left) * d + 2, (u.top - r.top) * d + 2, u.width * d - 4, u.height * d - 4); let most = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > most) most = data[i]; return most; })()`);
  const both = () => page(`(() => ['under', 'beneath'].map((id) => { const one = document.getElementById(id), r = one.getBoundingClientRect(), w = one.parentElement.getBoundingClientRect(); return [r.left - w.left, r.top - w.top, r.width].map(Math.round).join(); }))()`);
  const inside = (...ids) => page(`(() => { const w = document.getElementById('well').getBoundingClientRect(); return ${JSON.stringify(ids)}.every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width && r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom; }); })()`);
  const legible = async (theme, ...selectors) => { for (const selector of selectors) { const ratio = await readable(selector); check(`${theme}: ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5); } };

  const base = Buffer.from(Uint8Array.from({ length: W * H * 4 }, (_, i) => { const x = (i >> 2) % W, y = Math.floor((i >> 2) / W); return [60 + x / 4, 90 + y / 4, 120 + (x * 7 + y * 13) % 9, 255][i % 4]; }));
  const save = (name, change = () => {}, width = W) => { const copy = Buffer.from(base); change(copy); return sharp(copy, { raw: { width: W, height: H, channels: 4 } }).resize(width).png().toFile(at(name)); };
  await save('one.png');
  fs.copyFileSync(at('one.png'), at('one-again.png'));
  await save('one-dot.png', (copy) => { copy[(200 * W + 300) * 4]++; });
  await save('one-part.png', (copy) => { for (let i = 0; i < W * H / 5; i++) copy[i * 4 + 1]++; });
  await save('one-glass.png', (copy) => { for (let i = 0; i < 900; i++) copy[i * 4 + 3] = 254; });
  await save('one-small.png', undefined, 240);
  await sharp(base, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().png({ palette: true, colours: 16 }).toFile(at('listed.png'));
  fs.writeFileSync(at('one-torn.png'), 'no picture');

  for (const [theme, size] of [['light', [1240, 820]], ['dark', [900, 600]]]) {
    console.log(`${theme}: more views`);
    await start(theme, ['listed.png'], {}, size);
    await ready();
    await press('8');
    await drawn('small views');
    check('More has the views that fit the picture, and the first is on', await tool() === 'More' && await views() === 'Palette,Smaller,Repeats,Faint yellow' && await chosen() === 'Palette', await views());
    check('its values were read from the file', logged.some((line) => /^forensic: stored values read in \d+ ms: 153600$/.test(line)));
    await press('Right');
    check('the right arrow goes on, and the left one back round to the last', await chosen() === 'Smaller' && (await press('Left'), await press('Left'), await chosen()) === 'Faint yellow', await chosen());
    await click('#what');
    check('its words say what it cannot tell', /^Faint yellow Yellow too faint to see[^]+Warm paper/.test(await text('#how')), await text('#how'));
    await shot(`${theme}-more`);
    await legible(theme, '#strip .th[aria-checked="true"]', '#strip .th[aria-checked="false"]');
    check('the strip and the tools are inside the picture area', await inside('strip', 'pill'));

    console.log(`${theme}: the frames in one`);
    await start(theme, ['five.webp'], {}, size);
    await ready();
    await page(`(() => { const Plain = Worker; window.Worker = class extends Plain { postMessage(what, ...more) { if (!what.mix || !window.held) super.postMessage(what, ...more); } }; window.held = true; })()`);
    await press('8');
    await until('the view', async () => await chosen() === 'On white');
    check('an animation with transparency has the most views, and they fit', await views() === 'On white,On black,Average,Brightest,Smaller,Repeats,Faint yellow' && await inside('strip', 'pill'), await views());
    await page(`[...document.querySelectorAll('#strip .th')].find((n) => n.title === 'Average').click()`);
    const line = await until('the line', () => page(`(() => { const line = document.querySelector('#strip .scanline'); return line?.checkVisibility() && getComputedStyle(line).opacity === '1'; })()`));
    check('while the frames are read a line moves, and the view before stays', !!line && await chosen() === 'Average' && await shown('#canvas'));
    await shot(`${theme}-frames-wait`);
    await press('Escape');
    check('Escape stops it and shows the picture', await tool() === 'Picture' && !await shown('#strip'));
    await page(`window.held = false`);
    await press('8');
    await page(`[...document.querySelectorAll('#strip .th')].find((n) => n.title === 'Brightest').click()`);
    check('and it can be asked for again', !!await until('the frames', async () => logged.some((one) => /^forensic: frames mixed in \d+ ms: 5$/.test(one))) && await chosen() === 'Brightest');
    await shot(`${theme}-brightest`);

    console.log(`${theme}: compare`);
    await start(theme, ['one.png'], {}, size);
    await ready();
    await press('7');
    check('without another picture there is a place for one', await tool() === 'Compare' && (await text('#empty')).startsWith('Drop a picture to compare') && !await shown('#strip') && !await shown('#others .inner') && !await shown('#what'));
    await shot(`${theme}-compare-alone`);
    await legible(theme, '#empty span', '.whose span');
    await open(['one-again.png']);
    await said('a copy is the same', 'one-again.png, The same*');
    check('one that is opened now comes beside the picture', await tabs() === 'one.png*,one-again.png' && await names() === 'one.png 480 × 320 | one-again.png 480 × 320', `${await tabs()} ${await names()}`);
    await open(['one-dot.png', 'one-part.png', 'one-glass.png', 'one-small.png', 'one-torn.png', 'large.tif']);
    await said('each says how much of it differs, and one that is too large is left out', "one-again.png, The same | one-dot.png, 1 pixel differs | one-part.png, 20 % differs | one-glass.png, 900 pixels differ | one-small.png, Different size | one-torn.png, Can't be shown*");
    check('one that cannot be shown says so in its place', (await text('#empty')) === "Can't be shown" && !await shown('#strip') && await names() === 'one.png 480 × 320 | one-torn.png ', `${await text('#empty')} ${await names()}`);
    await press('Up');
    await until('the small one', async () => (await names()).includes('one-small.png 240 × 160'));
    check('the up arrow goes to the one before, and another size has no difference', (await pile()).includes('Different size*') && !await shown('#strip'));
    await shot(`${theme}-compare-size`);
    check('the tools, the list and the names are inside', await inside('pill') && await page(`[...document.querySelectorAll('.whose, #others')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }) && document.documentElement.scrollWidth <= innerWidth`));
    await legible(theme, '.other .th[aria-checked="false"] small', '.other .th[aria-checked="false"] span', '.other .th[aria-checked="true"] small');

    const [x, y] = await page(`(() => { const r = document.getElementById('twin').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 3]; })()`);
    const before = await both();
    windowOf().webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaY: 300, deltaX: 0, canScroll: true });
    await sleep(300);
    const zoomed = await both(), wide = (one) => Number(one.split(',')[2]);
    check('zooming in one zooms both, whatever their sizes', wide(zoomed[0]) > wide(before[0]) * 1.5 && Math.abs(wide(zoomed[0]) / wide(before[0]) - wide(zoomed[1]) / wide(before[1])) < .03, `${JSON.stringify(before)} ${JSON.stringify(zoomed)}`);
    for (const [type, dx] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 30], ['mouseMove', 60], ['mouseUp', 60]]) { mouse(type, [x + dx, y + dx / 2], type === 'mouseMove' && dx > 0); await sleep(30); }
    const moved = await both(), leftOf = (one) => Number(one.split(',')[0]);
    check('dragging one drags both', leftOf(moved[0]) > leftOf(zoomed[0]) + 20 && leftOf(moved[1]) > leftOf(zoomed[1]) + 20, `${JSON.stringify(zoomed)} ${JSON.stringify(moved)}`);
    await shot(`${theme}-compare-zoomed`);
    await press('0');

    await page(`document.querySelectorAll('.other .th')[1].click()`);
    await until('the switch', () => shown('#strip'));
    await sleep(300);
    const fitted = await both();
    check('pictures of one size stand at the same height, as large as each other', fitted[0] === fitted[1], JSON.stringify(fitted));
    await page(`document.querySelectorAll('#strip button')[1].click()`);
    check('Difference shows a single pixel, also when the picture is smaller than it is', !!await until('the pixel', async () => (await names()) === 'one.png and one-dot.png 1 pixel differs' && (await brightest()) > 120), `${await names()} ${await brightest()}`);
    check('the lens is there for it', !await page(`document.getElementById('lens').disabled`) && await shown('#what'));
    await shot(`${theme}-difference`);
    await press('Up');
    check('of the same picture it is black', !!await until('black', async () => (await names()) === 'one.png and one-again.png The same' && (await brightest()) === 0), `${await names()} ${await brightest()}`);
    await press('Up');
    await until('the last', async () => (await pile()).includes("Can't be shown*"));
    await press('Up');
    check('one of another size is shown beside it', (await pile()).includes('Different size*') && await names() === 'one.png 480 × 320 | one-small.png 240 × 160', await names());

    console.log(`${theme}: closing what was compared`);
    await press('Delete');
    await said('Delete closes the chosen one and goes to the next', "one-again.png, The same | one-dot.png, 1 pixel differs | one-part.png, 20 % differs | one-glass.png, 900 pixels differ | one-torn.png, Can't be shown*");
    check('its tab is gone, and the file stays', !(await tabs()).includes('one-small.png') && (await tabs()).includes('one.png*') && fs.existsSync(at('one-small.png')), await tabs());
    await page(`document.querySelectorAll('.off')[2].click()`);
    await said('the cross closes its own and leaves the chosen one', "one-again.png, The same | one-dot.png, 1 pixel differs | one-glass.png, 900 pixels differ | one-torn.png, Can't be shown*");
    await press('Up');
    await press('Up');
    await page(`[...document.querySelectorAll('.tab')].find((n) => n.title === 'one-glass.png').click()`);
    await ready();
    check('another tab stays in Compare, beside the one that was left', !!await until('the one before', async () => /one\.png, 900 pixels differ\*/.test(await pile())) && await tool() === 'Compare' && (await tabs()).includes('one-glass.png*'), `${await tabs()} ${await pile()}`);
    const win = windowOf(), drags = win.webContents.debugger, lit = () => page(`document.getElementById('well').classList.contains('over')`);
    try { drags.attach(); } catch { /* attached already */ }
    const drag = async (...types) => { for (const type of types) await drags.sendCommand('Input.dispatchDragEvent', { type, x: 500, y: 300, data: { items: [], files: [at('one-dropped.png')], dragOperationsMask: 1 } }); };
    fs.copyFileSync(at('one.png'), at('one-dropped.png'));
    await drag('dragEnter', 'dragOver');
    check('a file held over the window lights the place it can go', !!await until('the light', lit));
    await shot(`${theme}-compare-drop`);
    await drag('dragCancel');
    check('and no longer when it is taken away', !!await until('the light to go', async () => !await lit()));
    const listed = (await pile()).split(' | ').length;
    await drag('dragEnter', 'dragOver', 'drop');
    check('one that is dropped joins the others and is chosen', !!await until('the dropped one', async () => /one-dropped\.png, .*\*$/.test(await pile())) && (await pile()).split(' | ').length === listed + 1 && !await lit(), await pile());
    await press('Delete');
    for (let left = 4; left; left--) await press('Delete');
    check('the picture on show cannot be taken out, however often', (await tabs()).replace(',large.tif', '') === 'one-glass.png*' && await shown('#empty') && !!await until('the list to shut', async () => !await shown('#others .inner')), await tabs());
    check('nothing of the closed ones stays behind', !await shown('#beneath'));
    await press('1');
    check('Picture ends it', !await shown('#empty') && !await shown('.whose') && await page(`document.getElementById('stage').clientWidth === document.getElementById('well').clientWidth`));
    check('no error in the page', errors().length === 0, errors().join('\n'));
  }

  console.log('as many pictures as can be open');
  const many = Array.from({ length: 9 }, (_, i) => `many-${i}.png`);
  for (const [i, name] of many.entries()) await save(name, (copy) => { for (let n = 0; n < i; n++) copy[n * 4]++; });
  await start('light', [...many, 'one.png'], {}, [900, 600]);
  await ready();
  await press('7');
  await until('all of them', async () => (await pile()).split(' | ').every((one) => /same|differs?\*?$/.test(one)) || null);
  const list = (await pile()).split(' | ');
  check('each has its own number', list.length === 9 && list[0] === 'many-0.png, The same*' && list.slice(2).every((one, i) => one === `many-${i + 2}.png, ${i + 2} pixels differ`), list.join());
  await press('Up');
  check('the arrow brings the chosen one into view', await page(`(() => { const r = document.querySelector('.other:has([aria-checked="true"])').getBoundingClientRect(), p = document.getElementById('pile').getBoundingClientRect(); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1; })()`) && (await pile()).endsWith('8 pixels differ*'));
  await shot('light-compare-many');
};
