// SPDX-License-Identifier: AGPL-3.0-or-later
// More and Compare in the Forensic window: the views that fit a picture, stopping a slow one, and other pictures beside the one on show, how
// much of each differs, moving them together, taking them out and examining one.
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
  const places = () => page(`[...document.querySelectorAll('.under')].filter((n) => n.checkVisibility()).map((one) => { const r = one.getBoundingClientRect(), w = one.parentElement.getBoundingClientRect(); return [r.left - w.left, r.top - w.top, r.width].map(Math.round).join(); })`);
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
    check('without another picture there is a place for one', await tool() === 'Compare' && (await text('#empty')).startsWith('Drop pictures to compare') && !await shown('#strip') && !await shown('#others .inner') && !await shown('#what'));
    await shot(`${theme}-compare-alone`);
    await legible(theme, '#empty span', '.whose span');
    await open(['one-again.png']);
    await said('a copy is the same', 'one-again.png, The same*');
    check('one that is opened now comes beside the picture and gets no tab', await tabs() === 'one.png*' && await names() === 'one.png 480 × 320 | one-again.png 480 × 320', `${await tabs()} ${await names()}`);
    await open(['one-torn.png', 'large.tif']);
    await said('several that are opened at once are all chosen, and what cannot be shown says why', "All, 3 pictures* | one-again.png, The same | one-torn.png, Can't be shown | large.tif, Over 100 MB");
    check('only what can be shown stands beside it', await names() === 'one.png 480 × 320 | one-again.png 480 × 320', await names());
    await press('Up');
    check('the arrows go on from the last to the first, and one that cannot be shown says so in its place', (await text('#empty')) === 'Over 100 MB' && !await shown('#strip') && (await pile()).endsWith('large.tif, Over 100 MB*'), `${await text('#empty')} ${await pile()}`);
    await press('Delete');
    await press('Delete');
    await said('Delete takes out the chosen one and goes to the next, and All goes with the last but one', 'one-again.png, The same*');
    check('the files stay', fs.existsSync(at('large.tif')) && fs.existsSync(at('one-torn.png')));
    await open(['one-dot.png', 'one-part.png', 'one-glass.png', 'one-small.png']);
    await said('each says how much of it differs', 'All, 5 pictures* | one-again.png, The same | one-dot.png, 1 pixel differs | one-part.png, 20 % differs | one-glass.png, 900 pixels differ | one-small.png, Different size');
    check('all of them stand in the well, each under its name', !!await until('the pictures', async () => (await places()).length === 6) && await names() === 'one.png | one-again.png | one-dot.png | one-part.png | one-glass.png | one-small.png' && await page(`(() => { const w = document.getElementById('well').getBoundingClientRect(), pill = document.getElementById('strip').getBoundingClientRect(), all = [...document.querySelectorAll('.under')].map((n) => n.getBoundingClientRect()), names = [...document.querySelectorAll('.whose')].map((n) => n.getBoundingClientRect()); return all.every((r, i) => r.left >= w.left && r.right <= w.right && r.bottom <= pill.top && names[i].top >= w.top && names[i].bottom <= r.top && all.every((s, j) => i === j || r.right <= s.left || s.right <= r.left || r.bottom <= s.top || s.bottom <= r.top)); })()`), `${await names()} ${await places()}`);
    check('the tools, the list and the names are inside', await inside('pill', 'strip') && await page(`[...document.querySelectorAll('.whose, #others')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }) && document.documentElement.scrollWidth <= innerWidth`));
    await shot(`${theme}-compare-all`);
    await legible(theme, '.other .th[aria-checked="false"] small', '.other .th[aria-checked="false"] span', '.other .th[aria-checked="true"] small', '.whose b');

    const middle = () => page(`(() => { const r = [...document.querySelectorAll('.half')].at(-1).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`), wide = (one) => Number(one.split(',')[2]), leftOf = (one) => Number(one.split(',')[0]);
    const together = async (what) => {
      const [x, y] = await middle(), before = await places();
      windowOf().webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaY: 300, deltaX: 0, canScroll: true });
      await sleep(300);
      const zoomed = await places(), grown = zoomed.map((one, i) => wide(one) / wide(before[i]));
      check(`zooming in one zooms ${what}, whatever their sizes`, grown[0] > 1.5 && grown.every((k) => Math.abs(k - grown[0]) < .04), `${JSON.stringify(before)} ${JSON.stringify(zoomed)}`);
      for (const [type, dx] of [['mouseMove', 0], ['mouseDown', 0], ['mouseMove', 30], ['mouseMove', 60], ['mouseUp', 60]]) { mouse(type, [x + dx, y + dx / 2], type === 'mouseMove' && dx > 0); await sleep(30); }
      const moved = await places();
      check(`dragging one drags ${what}`, moved.every((one, i) => leftOf(one) > leftOf(zoomed[i]) + 15), `${JSON.stringify(zoomed)} ${JSON.stringify(moved)}`);
      await shot(`${theme}-compare-zoomed-${moved.length}`);
      await press('0');
    };
    await together('all');

    await page(`document.querySelectorAll('#strip button')[1].click()`);
    check('Difference shows what differs in any of them, and says how many it can show', !!await until('all in one', async () => (await names()) === 'one.png and 4 of 5 others 20 % differs' && (await brightest()) === 255), `${await names()} ${await brightest()}`);
    await shot(`${theme}-difference-all`);
    await press('Down');
    check('of the same picture it is black', !!await until('black', async () => (await names()) === 'one.png and one-again.png The same' && (await brightest()) === 0), `${await names()} ${await brightest()}`);
    await press('Down');
    check('a single pixel shows, also when the picture is smaller than it is', !!await until('the pixel', async () => (await names()) === 'one.png and one-dot.png 1 pixel differs' && (await brightest()) > 120), `${await names()} ${await brightest()}`);
    check('the lens is there for it', !await page(`document.getElementById('lens').disabled`) && await shown('#what'));
    await shot(`${theme}-difference`);
    await press('Up');
    await press('Up');
    await press('Up');
    check('one of another size is shown beside it', !!await until('the small one', async () => (await names()) === 'one.png 480 × 320 | one-small.png 240 × 160') && (await pile()).endsWith('Different size*') && !await shown('#strip'), await names());
    await shot(`${theme}-compare-size`);
    await together('both');
    await page(`document.querySelectorAll('.other .th')[2].click()`);
    await until('the switch', () => shown('#strip'));
    await sleep(300);
    const fitted = await places();
    check('pictures of one size stand at the same height, as large as each other', fitted.length === 2 && fitted[0] === fitted[1], JSON.stringify(fitted));

    console.log(`${theme}: taking pictures out, and examining one`);
    await page(`document.querySelectorAll('.off:not(.look)')[2].click()`);
    await said('the cross takes out its own and leaves the chosen one', 'All, 4 pictures | one-again.png, The same | one-dot.png, 1 pixel differs* | one-glass.png, 900 pixels differ | one-small.png, Different size');
    await page(`document.querySelectorAll('.off.look')[2].click()`);
    await ready();
    check('Examine shows it in a tab of its own', await tool() === 'Picture' && await tabs() === 'one.png,one-glass.png*' && !await shown('#others .inner') && (await places()).length === 1, `${await tool()} ${await tabs()}`);
    await press('7');
    await said('Compare opens with all, and the picture from before is one of them', 'All, 4 pictures* | one.png, 900 pixels differ | one-again.png, 900 pixels differ | one-dot.png, 901 pixels differ | one-small.png, Different size');
    await page(`document.querySelectorAll('.off:not(.look)')[0].click()`);
    await until('the shorter list', async () => (await pile()).startsWith('All, 3 pictures* | one-again.png'));
    check('the cross of one with a tab closes no tab', await tabs() === 'one.png,one-glass.png*' && !(await pile()).includes('one.png,'), `${await tabs()} ${await pile()}`);
    await open(['one.png']);
    check('opened again it is back', !!await until('it', async () => (await pile()).startsWith('All, 4 pictures* | one.png, 900 pixels differ')) && await tabs() === 'one.png,one-glass.png*', await pile());
    await page(`document.querySelectorAll('.other .th')[2].click()`);
    await page(`document.querySelector('.tab').click()`);
    await ready();
    check('another tab stays in Compare, with the same one beside it', !!await until('it', async () => (await pile()).includes('one-again.png, The same*')) && await tool() === 'Compare' && await names() === 'one.png 480 × 320 | one-again.png 480 × 320', `${await pile()} ${await names()}`);

    const win = windowOf(), drags = win.webContents.debugger, lit = () => page(`document.getElementById('well').classList.contains('over')`);
    try { drags.attach(); } catch { /* attached already */ }
    const drag = async (files, ...types) => { for (const type of types) await drags.sendCommand('Input.dispatchDragEvent', { type, x: 500, y: 300, data: { items: [], files: files.map(at), dragOperationsMask: 1 } }); };
    for (const name of ['one-dropped.png', 'one-also.png']) fs.copyFileSync(at('one.png'), at(name));
    await drag(['one-dropped.png'], 'dragEnter', 'dragOver');
    check('a file held over the window lights the place it can go', !!await until('the light', lit));
    await shot(`${theme}-compare-drop`);
    await drag(['one-dropped.png'], 'dragCancel');
    check('and no longer when it is taken away', !!await until('the light to go', async () => !await lit()));
    const listed = (await pile()).split(' | ').length;
    await drag(['one-dropped.png'], 'dragEnter', 'dragOver', 'drop');
    check('one that is dropped joins the others and is chosen', !!await until('the dropped one', async () => /one-dropped\.png, .*\*$/.test(await pile())) && (await pile()).split(' | ').length === listed + 1 && !await lit(), await pile());
    await press('Up');
    for (let step = listed; step > 1; step--) await press('Up');
    check('the arrows reach All', (await pile()).startsWith(`All, ${listed} pictures*`), await pile());
    await drag(['one-also.png'], 'dragEnter', 'dragOver', 'drop');
    check('one that is dropped then is added to all', !!await until('it', async () => (await pile()).startsWith(`All, ${listed + 1} pictures*`)) && (await pile()).includes('one-also.png') && await tabs() === 'one.png*,one-glass.png', await pile());
    await press('Delete');
    check('All cannot be taken out', (await pile()).startsWith(`All, ${listed + 1} pictures*`));
    await press('Down');
    for (let left = listed + 2; left; left--) await press('Delete');
    check('nor can the picture on show, however often', await tabs() === 'one.png*,one-glass.png' && await shown('#empty') && !!await until('the list to shut', async () => !await shown('#others .inner')), await tabs());
    check('nothing of the others stays behind', (await places()).length === 1 && await page(`document.querySelectorAll('.half').length`) === 1);
    await press('1');
    check('Picture ends it', !await shown('#empty') && !await shown('.whose') && await page(`document.getElementById('stage').clientWidth === document.getElementById('well').clientWidth`));
    await press('7');
    await open(['one-dot.png']);
    await until('it beside', async () => (await pile()).includes('one-dot.png'));
    for (let left = 2; left; left--) await press('w', ['control']);
    check('closing the last tab closes what was only compared, and the next picture starts as one', await page(`forensicsApi.state().then(({ pictures }) => pictures.length)`) === 0 && (await open(['one.png']), await ready(), await tool()) === 'Picture', await tabs());
    check('no error in the page', errors().length === 0, errors().join('\n'));
  }

  console.log('as many pictures as can be open');
  const many = Array.from({ length: 9 }, (_, i) => `many-${i}.png`);
  for (const [i, name] of many.entries()) await save(name, (copy) => { for (let n = 0; n < i; n++) copy[n * 4]++; });
  await start('light', [...many, 'one.png'], {}, [900, 600]);
  await ready();
  await press('7');
  await until('all of them', async () => (await pile()).split(' | ').slice(1).every((one) => /same|differs?\*?$/.test(one)) || null);
  const [all, ...list] = (await pile()).split(' | ');
  check('there is no place for more, and all are chosen', all === 'All, 9 pictures*' && (await text('#pile')).endsWith('8 pixels differ'), await text('#pile'));
  check('ten pictures fit in the smallest window', !!await until('ten', async () => (await places()).length === 10) && (await places()).every((one) => Number(one.split(',')[2]) >= 60), String(await places()));
  await shot('light-compare-ten');
  check('each has its own number', list.length === 9 && list[0] === 'many-0.png, The same' && list.slice(2).every((one, i) => one === `many-${i + 2}.png, ${i + 2} pixels differ`), list.join());
  await press('Up');
  check('the arrow brings the chosen one into view', await page(`(() => { const r = document.querySelector('.other:has([aria-checked="true"])').getBoundingClientRect(), p = document.getElementById('pile').getBoundingClientRect(); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1; })()`) && (await pile()).endsWith('8 pixels differ*'));
  await shot('light-compare-many');
};
