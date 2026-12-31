// SPDX-License-Identifier: AGPL-3.0-or-later
// Deep analysis in the real Forensic window: its boxes, starting and stopping it with one button, what it finds and says, two pictures at once and a
// missing engine, in light and dark. Saves screenshots.   npx electron test/ui/forensics-deep-shot.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { dir } = require('../support/tmp');
const { closeAll, windowOf, until, hand } = require('../support/editor-window');
const { contrast } = require('../support/contrast');
const { page, press, text, push } = require('../support/forensics-explorer');
const { openForensics, ready, shot, readable } = require('../support/forensics-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const root = dir('forensics-deep-shot'), at = (name) => path.join(root, name);
const W = 1200, H = 800, FW = 200, FH = 120, FRAMES = 12, ODD = 7;
const FOUND = { kind: 'qr', text: 'javascript:document.title="hit"\n<b>under the \u202ebridge</b>', channel: 2, bit: 0 };

(async () => {
  await app.whenReady();
  let seed = 1, win, forensics, errors, target = null, reader;
  const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
  const grain = Buffer.from(Uint8Array.from({ length: W * H * 3 }, () => 100 + (noise() >> 3))), raw = { raw: { width: W, height: H, channels: 3 } };
  await sharp(grain, raw).png().toFile(at('tiles.png'));
  await sharp(grain, raw).jpeg({ quality: 88 }).toFile(at('field.jpg'));
  const frames = Buffer.concat(Array.from({ length: FRAMES }, (_, frame) => Buffer.from(Uint8Array.from({ length: FW * FH * 3 }, (_v, i) => { const x = Math.floor(i / 3) % FW, y = Math.floor(i / 3 / FW); return x === frame * 9 && y > 110 ? 250 : frame === ODD && x >= 40 && x < 80 && y >= 30 && y < 50 ? 230 : 60; }))));
  await sharp(frames, { raw: { width: FW, height: FH * FRAMES, channels: 3, pageHeight: FH } }).gif({ delay: 80, dither: 0 }).toFile(at('blinker.gif'));
  await sharp(frames.subarray(0, FW * FH * 3), { raw: { width: FW, height: FH, channels: 3 } }).gif().toFile(at('single.gif'));

  const start = async (theme, files, size) => {
    ({ win, forensics, errors } = await openForensics(theme, files.map(at), { notify() {}, log() {}, copyText() {}, choosePictures: async () => [], chooseTarget: async () => target, hiddenCodes: (...what) => reader(...what) }, size));
    await ready();
  };
  // A reader that answers when it is told to, and ends when it is stopped.
  function held() {
    const { promise, resolve, reject } = Promise.withResolvers(), one = { asked: false, stopped: false, answer: resolve };
    reader = (_data, { signal }) => { one.asked = true; signal.addEventListener('abort', () => { one.stopped = true; reject(new Error('stopped')); }); return promise; };
    return one;
  }
  const { click, colourAt } = hand(windowOf), SIGN = '.deeper .sign';
  const name = () => page(`document.querySelector('${SIGN}').getAttribute('aria-label') + (document.querySelector('${SIGN}').disabled ? ' (off)' : '')`);
  const isOpen = () => page(`document.querySelector('.deeper .tog').getAttribute('aria-expanded') === 'true'`);
  const seen = (selector) => page(`!!document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`), said = () => text('.deeper .said'), ended = () => until('the end', async () => (await name()) !== 'Stop');
  const boxes = () => page(`[...document.querySelectorAll('.picks label')].map((n) => n.textContent + (n.firstChild.checked ? '' : ' -') + (n.firstChild.disabled ? ' (off)' : '')).join()`);
  const rows = () => page(`(() => { const all = [...document.querySelectorAll('.folds .sec:last-child .secin > *')], from = all.findIndex((n) => n.textContent === 'Deep analysis'); return all.slice(from + 1).map((n) => n.children[1].textContent + ': ' + n.children[2].textContent).join(); })()`);
  const cards = () => page(`[...document.querySelectorAll('.finding')].map((n) => n.querySelector('.lv').textContent + ': ' + n.querySelector('.tt').textContent).join(' | ')`);
  const still = () => until('the sections', () => page(`!document.getAnimations().some((n) => n.effect.getTiming().iterations !== Infinity)`));
  const only = (...names) => page(`for (const n of document.querySelectorAll('.picks input')) if (n.checked !== ${JSON.stringify(names)}.includes(n.parentElement.textContent)) n.click()`);
  const legible = async (theme, ...selectors) => { for (const selector of selectors) { const ratio = await readable(selector); check(`${theme}: ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5); } };

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a picture with a code in its lowest bits`);
    let code = held();
    await start(theme, ['tiles.png'], [900, 600]);
    check('the section is folded, under what the first look found and over the checks', !(await isOpen()) && (await page(`[...document.querySelectorAll('.folds > .sec')].filter((n) => n.checkVisibility()).map((n) => n.querySelector('.tog').firstChild.textContent + n.querySelector('.tog span')?.textContent).join()`)).startsWith('Deep analysis'), await text('.folds'));
    check('the checks name what has not run, and do not count it', (await rows()) === 'Extended pixel analysis: Not run yet,Hidden codes: Not run yet' && /^Checks\s*\d+ of \d+$/.test(await text('.folds .sec:last-child .tog')), `${await rows()} ${await text('.folds .sec:last-child .tog')}`);
    check('nothing runs by itself', !code.asked && (await name()) === 'Start deep analysis');
    await shot(`${theme}-deep-folded`);
    await click('.deeper .tog');
    await still();
    check('it has a box for each check that fits, all ticked', (await boxes()) === 'Extended pixel analysis,Hidden codes', await boxes());
    await shot(`${theme}-deep-idle`);
    await legible(theme, '.picks span', '.folds .line.later span', '.folds .line.later b');
    await only();
    check('with no box ticked there is nothing to start', (await name()) === 'Start deep analysis (off)');
    await shot(`${theme}-deep-none`);
    const [left, middle] = await page(`(() => { const r = document.querySelector('.picks input').getBoundingClientRect(); return [r.left, r.top + r.height / 2]; })()`);
    const empty = await colourAt([left + 7, middle]), around = await colourAt([left - 3, middle]);
    check('an empty box is as light or dark as what is round it', contrast(empty, around) < 2, `${empty} on ${around}`);
    await only('Hidden codes');
    await click('.deeper .tog');
    await still();
    await click(SIGN);
    await until('the reader', () => code.asked);
    await until('the clock', async () => (await text('.deeper .job small')) === '0:01');
    check('the button starts it folded, opens the section and turns into Stop', (await isOpen()) && (await name()) === 'Stop' && (await text('.deeper .job b')) === 'Hidden codes');
    check('the boxes wait, and the checks say what runs', (await boxes()) === 'Extended pixel analysis - (off),Hidden codes (off)' && (await rows()) === 'Extended pixel analysis: Not run yet,Hidden codes: Running', await rows());
    await still();
    await shot(`${theme}-deep-running`);
    await legible(theme, '.deeper .job b', '.deeper .job small');
    const zoom = () => text('#zoomval'), before = await zoom();
    await press('+');
    check('the light passes over the picture meanwhile', await seen('#sweep'));
    await click('.tool[data-view=bits]');
    check('and not over a view that is looked at', await until('the view', async () => !(await seen('#sweep'))));
    await click('.tool[data-view=picture]');
    check('it is there again with the picture', await until('the light', () => seen('#sweep')));
    check('the picture can be zoomed meanwhile', await until('the zoom', async () => (await zoom()) !== before));
    code.answer([FOUND]);
    await ended();
    check('the light is gone', !(await seen('#sweep')));
    check('the code is a card, open and with the keyboard on it', (await cards()) === 'Found: QR code in Bit 0 of blue' && (await page(`document.activeElement.closest('.finding.open') !== null`)), await cards());
    check('its text is only text, with the signs that cannot be seen', (await text('.finding.open')).includes('“javascript:document.title="hit"␊<b>under the \ufffdbridge</b>”') && (await page(`document.title === 'Pomelo' && !document.querySelector('.finding a, .finding b b')`)), await text('.finding.open'));
    check('the checks count it', (await rows()) === 'Extended pixel analysis: Not run yet,Hidden codes: 1 found' && (await said()) === '');
    await still();
    await shot(`${theme}-deep-found`);
    target = at(`${theme}.txt`);
    await push('Save as…', '.finding.open');
    check('Save as keeps the text as it is', await until('the file', () => fs.existsSync(target) && fs.readFileSync(target, 'utf8') === FOUND.text));
    target = null;

    console.log(`${theme}: Stop, a failure and a missing engine`);
    await start(theme, ['tiles.png'], [900, 600]);
    await click('.deeper .tog');
    await only('Hidden codes');
    code = held();
    await page(`document.querySelector('${SIGN}').focus()`);
    await press('Space');
    await until('the reader', () => code.asked);
    const from = Date.now();
    await press('Space');
    await ended();
    check('the light ends with it', !(await seen('#sweep')));
    check('the same button stops it within a second, and it keeps the keyboard', Date.now() - from < 1000 && code.stopped && (await said()) === 'Cancelled.' && (await page(`document.activeElement === document.querySelector('${SIGN}')`)), await said());
    await shot(`${theme}-deep-cancelled`);
    await legible(theme, '.deeper .said');
    reader = async () => { throw new Error('broken'); };
    await press('Space');
    check('a failure says so in red, and in the checks', await until('the reply', async () => (await said()) === 'Not every check finished.') && (await page(`document.querySelector('.deeper .said').classList.contains('bad')`)) && (await rows()).endsWith('Hidden codes: Could not be read') && (await text('.folds .sec:last-child .tog')).endsWith('1 not finished'), await rows());
    await still();
    await shot(`${theme}-deep-failed`);
    await legible(theme, '.deeper .said');
    reader = async () => { throw Object.assign(new Error('none'), { code: 'NO_ENGINE' }); };
    await press('Space');
    check('without the engine it says what is needed, which is no failure', await until('the reply', async () => (await said()) === 'Hidden codes needs the PDF engine.') && (await rows()).endsWith('Hidden codes: Needs the PDF engine') && !(await text('.folds .sec:last-child .tog')).includes('not finished'), await said());

    console.log(`${theme}: an animation`);
    reader = async () => [];
    await start(theme, ['blinker.gif']);
    await click(SIGN);
    await ended();
    check('the frame that differs is worth a look', (await cards()) === `Worth a look: Frame ${ODD + 1} differs from the others` && (await text('.finding.open')).includes('809 pixels change in this frame alone'), `${await cards()} ${await said()} ${await rows()}`);
    await push('Show', '.finding.open');
    check('Show turns to it', await until('the frame', () => page(`document.getElementById('number').value === '${ODD + 1}'`)));
    await still();
    await shot(`${theme}-deep-frame`);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }

  console.log('while the first look goes on');
  await start('light', ['single.gif']);
  await page(`(() => { window.early = null; new MutationObserver(() => { const ribbon = document.querySelector('.ribbon'); if (ribbon?.ariaBusy !== 'true' || !document.querySelector('.tab.on')?.textContent.includes('field')) return; const [hiding, deeper] = ['.hiding', '.deeper'].map((one) => document.querySelector(one)), go = document.querySelector('.hiding .btn.wide'); if (hiding.checkVisibility() && deeper.checkVisibility()) window.early ??= [document.querySelector('.deeper .sign').disabled, go.disabled].join(); }).observe(document.body, { childList: true, subtree: true, attributes: true }); })()`);
  await forensics.open([at('field.jpg')]);
  check('both sections are there already, and cannot be started yet', await until('the sections', () => page('window.early')) && (await page('window.early')) === 'true,true', await page('window.early'));
  await ready();
  check('they can when it is done', (await name()) === 'Start deep analysis' && !(await page(`document.querySelector('.hiding .btn.wide').disabled`)));

  console.log('two pictures, and one kind of work at a time');
  let code = held();
  await start('light', ['field.jpg']);
  check('a JPG has its own checks', (await rows()) === 'JPEG steganography: Not run yet,Hidden codes: Not run yet', await rows());
  await click('.hiding .tog');
  await page(`(() => { const Plain = window.Worker; window.Worker = class extends Plain { postMessage(...sent) { window.Worker = Plain; window.goOn = () => super.postMessage(...sent); } }; })()`);
  await push('Extract', '.hiding');
  await until('the work', () => page('!!window.goOn'));
  await click(SIGN);
  check('it cannot start while a file is taken out, nor end that', await until('the wait', async () => (await name()) === 'Start deep analysis (off)') && !code.asked);
  await page('goOn()');
  await until('the reply', async () => (await text('.hiding .said')) === 'Nothing found without a passphrase.');
  await click(SIGN);
  await until('the reader', () => code.asked);
  check('and no file is taken out while it runs', await page(`document.querySelector('.hiding .btn.wide').disabled && !document.querySelector('.hiding .job').checkVisibility()`));
  await forensics.open([at('single.gif')]);
  await until('the other picture', async () => (await text('.tab.on')) === 'single.gif');
  await ready();
  check('another picture has a section of its own, folded, with the one check that fits', !(await isOpen()) && (await boxes()) === 'Hidden codes' && (await name()) === 'Start deep analysis', await boxes());
  code.answer([FOUND]);
  await click('.tab');
  check('the first goes on meanwhile, and shows what came out', await until('the card', async () => (await cards()).endsWith('QR code in Bit 0 of blue')), await cards());
  code = held();
  await click(SIGN);
  await until('the reader', () => code.asked);
  await press('W', ['control']);
  check('closing the tab ends the reader', await until('its end', () => code.stopped));
  reader = async () => [];
  await click(SIGN);
  check('nothing found is said in words that claim no more', await until('the reply', async () => (await said()) === 'No hidden content found by these checks.'), await said());
  check('no error in the page', errors.length === 0, errors.join('\n'));
  code = held();
  await click(SIGN);
  await until('the reader', () => code.asked);
  win.close();
  check('and so does closing the window', await until('its end', () => code.stopped));
  await closeAll(forensics);
  finish();
})().catch((e) => { console.error(e); finish(1); });
