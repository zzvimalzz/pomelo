// SPDX-License-Identifier: AGPL-3.0-or-later
// Files that are taken out in the Forensic window: Hidden content with its passphrase, the Open button of a ZIP, and the card of what came out.
const crypto = require('crypto');
const fs = require('fs');
const JSZip = require('jszip');
const sharp = require('sharp');
const { protectedBmp, message, phrase } = require('../support/bmp');
const locked = require('../support/locked-zip');
const { expect: check } = require('../support/expect');
const { js, until, windowOf, hand } = require('../support/editor-window');

const PAGE = '<script>document.title = 1</script><b>bold</b>';
const LONG = `${'long name '.repeat(20)}.txt`;

module.exports = async function hiddenContent({ at, start, open, ready, keep, text, shot, readable, logged, copied, errors }) {
  const { press, click } = hand(windowOf);
  const page = (code) => js(windowOf(), code);
  const type = async (words) => { await page(`document.querySelector('.hiding input').focus()`); if (words) await windowOf().webContents.insertText(words); };
  const said = () => text('.hiding .said'), title = () => text('.finding.open .tt');
  const button = (label, from = '.finding.open') => page(`[...document.querySelectorAll('${from} button')].find((n) => n.checkVisibility() && (n.textContent || n.getAttribute('aria-label')) === ${JSON.stringify(label)})?.click()`);
  const labels = () => page(`[...document.querySelectorAll('.finding.open nav button')].filter((n) => n.checkVisibility()).map((n) => n.textContent).join()`);
  const facts = () => page(`Object.fromEntries([...document.querySelectorAll('.finding.open .facts > div')].map((n) => [n.children[0].textContent, n.children[1].textContent]))`);
  const texts = () => page(`[...document.querySelectorAll('.finding .ds')].map((n) => n.textContent)`);
  const fits = () => page(`[...document.querySelectorAll('.finding.open .view, .finding.open .look, #findings')].every((n) => n.scrollWidth <= n.clientWidth)`);
  const whole = () => page(`(() => { const box = document.getElementById('findings'), { left } = box.getBoundingClientRect(), held = document.querySelector('.finding:has(> button:focus-visible)'), css = held && getComputedStyle(held), ring = css ? parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset) : 0; return ring >= 3 && [...document.querySelectorAll('.finding')].every((n) => { const r = n.getBoundingClientRect(); return r.left - ring >= left && r.right + ring <= left + box.clientWidth; }); })()`);
  const legible = async (theme, ...selectors) => { for (const selector of selectors) { const ratio = await readable(selector); check(`${theme}: ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5); } };

  const zip = new JSZip().file('page.html', PAGE).file(LONG, 'x'.repeat(70000)).file('..\\up.exe', Buffer.from('MZ\x90\0\x03', 'latin1'));
  const plain = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), photo = fs.readFileSync(at('plain.jpg'));
  fs.writeFileSync(at('parcel.bmp'), protectedBmp);
  const small = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#c83c5a' } }).png().toBuffer();
  fs.writeFileSync(at('sealed.jpg'), Buffer.concat([photo, locked.aes256]));
  fs.writeFileSync(at('sealed.png'), Buffer.concat([small, locked.aes256]));
  fs.writeFileSync(at('packed.png'), Buffer.concat([small, plain]));
  fs.writeFileSync(at('torn.png'), Buffer.concat([small, plain.subarray(0, -40)]));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a file hidden with steghide`);
    await start(theme, ['parcel.bmp'], {}, [900, 600]);
    await ready();
    check('nothing runs until the user asks', !logged.some((line) => /extraction|ZIP/.test(line)) && await text('.hiding .tog') === 'Hidden content');
    await click('.hiding .tog');
    check('the cursor is in the field', await until('the cursor', () => page(`document.activeElement.matches('.hiding input[type=password][aria-label=Passphrase]')`)));
    await until('the section', () => page(`document.querySelector('.hiding .fine').getBoundingClientRect().bottom < innerHeight && !document.getAnimations().length`));
    await shot(`${theme}-hidden-content`);
    await type('wrong phrase');
    await page(`(() => { const look = () => [...document.querySelector('.hiding .secin').children].filter((n) => !n.matches('.said, .fine') && n.checkVisibility()).map((n) => n.className + n.getBoundingClientRect().top).join(), was = look(); window.moved = 0; (function watch() { if (look() !== was) window.moved++; window.watched = requestAnimationFrame(watch); })(); })()`);
    await press('Enter');
    check('a wrong passphrase says so, and empties the field for the next', await until('the reply', async () => await said() === 'Could not extract with this passphrase.') && await page(`document.activeElement.type === 'password' && document.activeElement.value === ''`));
    check('nothing else is shown for the moment that takes', await page(`(() => { cancelAnimationFrame(window.watched); return window.moved === 0 && !document.querySelector('.hiding input').readOnly; })()`));
    await shot(`${theme}-wrong-passphrase`);
    await legible(theme, '.hiding .said', '.hiding .fine', '.hiding .pick span', '.hiding select', '.hiding .btn.wide');
    await type(phrase);
    const stopped = await page(`new Promise((resolve) => {
      const Plain = window.Worker;
      window.Worker = class extends Plain {
        postMessage(...sent) {
          window.Worker = Plain;
          const job = document.querySelector('.job'), stop = job.querySelector('button');
          const shown = () => {
            if (!job.checkVisibility()) return setTimeout(shown, 5);
            const busy = document.activeElement === stop && stop.title === 'Stop' && !document.querySelector('.hiding input').checkVisibility(), start = performance.now();
            stop.click();
            const wait = () => (document.querySelector('.hiding .said').textContent === 'Cancelled.' ? resolve(busy && performance.now() - start < 1000) : setTimeout(wait, 5));
            wait();
          };
          shown();
        }
      };
      [...document.querySelectorAll('.hiding button')].find((n) => n.textContent === 'Extract').click();
    })`);
    check('Stop has the focus while it runs, and ends it in under a second', stopped);
    check('the checks say it was cancelled', await page(`[...document.querySelectorAll('.folds .line')].some((n) => n.textContent === 'SteghideCancelled')`));
    await type(phrase);
    await press('Enter');
    check('the file has a card, which opens', await until('the card', async () => await title() === 'Hidden file recovered') && await page(`document.querySelector('.hiding .tog').getAttribute('aria-expanded') === 'false' && document.activeElement === document.querySelector('.finding button')`));
    check('the ring round a card is not cut off at either side', await whole());
    check('without words in it the bytes are shown, and Text is off', await text('.finding.open .view') === `0000 ${message.toString('hex').match(/../g).join(' ').padEnd(23)} ....` && await page(`document.querySelector('.finding.open .seg3 button').disabled`) && await labels() === 'Save as…', JSON.stringify(await text('.finding.open .view')));
    check('Save as keeps the four bytes', (await keep(0, `${theme}.bin`)).equals(message));
    check('the log has the time and neither passphrase', logged.some((line) => /extraction finished in \d+ ms/.test(line)) && !logged.some((line) => line.includes(phrase.trim()) || line.includes('wrong phrase')));

    console.log(`${theme}: a locked ZIP`);
    for (const name of ['sealed.jpg', 'sealed.png']) {
      await start(theme, [name], {}, [900, 600]);
      await ready();
      check('its card says what it needs', (await texts())[0].endsWith(', needs a passphrase'), (await texts())[0]);
      if (await title() === null) await click('.finding button');
      await button('Open');
      check('Open leads to the field', await until('the cursor', () => page(`document.activeElement.matches('.hiding input') && document.activeElement.checkVisibility()`)));
      check('the method can be chosen only where there are two', await page(`document.querySelector('.hiding .pick').checkVisibility()`) === name.endsWith('jpg'));
      await until('the section', () => page(`!document.getAnimations().length`));
      await shot(`${theme}-asks-${name.slice(-3)}`);
      await type(locked.phrase);
      await press('Enter');
      check('one passphrase opens it', await until('the card', async () => await title() === 'Hidden file recovered') && (await texts()).at(-1) === '2 files, opened with the passphrase', (await texts()).join(' | '));
    }
    check('a ZIP in it can only be saved', await labels() === 'Save as…' && /^inner.zip/.test(await text('.finding.open .file b')), await labels());
    await click('.finding:nth-child(2) button');
    await until('the text', async () => await text('.finding.open .view') === locked.letter);
    await until('the card', () => page(`!document.getAnimations().length`));
    await shot(`${theme}-recovered`);
    await legible(theme, '.finding.open .lv', '.finding.open .lv span', '.finding.open .file b', '.finding.open .file span', '.finding.open .view', '.finding.open .facts span', '.finding.open .facts b', '.finding.open .facts b.sum');
    check('its lock is said', (await facts()).Encryption === 'AES-256' && (await facts()).Integrity === 'Verified');
    await button('Copy text');
    check('its text can be copied', await until('the copy', () => copied().at(-1) === locked.letter) && (await labels()).startsWith('Copied'));
    await button('Hex');
    await until('the bytes', () => page(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`));
    check('its bytes fit', (await text('.finding.open .view')).startsWith('0000 54 68 65 20 75 70 70 65 The uppe\n0008 ') && await fits() && await labels() === 'Save as…');
    await shot(`${theme}-hex`);
    await button('Details');
    const all = await facts(), sum = (name) => crypto.createHash(name).update(locked.letter).digest('hex');
    check('and its details and sums are right', all.MD5 === sum('md5') && all['SHA-1'] === sum('sha1') && all['SHA-256'] === sum('sha256') && all.Method === 'ZIP' && all.Packed === 'Yes' && all.Place === 'After the picture' && all['Exact size'] === `${locked.letter.length} bytes` && await fits(), JSON.stringify(all));
    await shot(`${theme}-details`);
    await button('Copy SHA-256');
    check('each can be copied', await until('the sum', () => copied().at(-1) === sum('sha256')));

    console.log(`${theme}: a ZIP that is not locked`);
    await start(theme, ['packed.png'], {}, [900, 600]);
    await ready();
    check('there is no passphrase to ask for', !(await page(`document.querySelector('.hiding').checkVisibility()`)));
    if (await title() === null) await click('.finding button');
    await button('Open');
    check('one click opens it', await until('the card', async () => await title() === 'Hidden file recovered') && (await texts()).at(-1) === '3 files', (await texts()).join(' | '));
    check('a web page in it is shown as text', await text('.finding.open .view') === PAGE && await page(`document.title === 'Pomelo'`));
    await click('.finding:nth-child(2) button');
    await until('the long one', async () => /^long name/.test(await text('.finding.open .file b')));
    check('a long text says how much of it is shown, and a long name fits', await text('.finding.open .cut') === 'The first 64 KB of 70 KB' && (await text('.finding.open .view')).length === 64000 && await fits(), await text('.finding.open .cut'));
    await shot(`${theme}-long`);
    await legible(theme, '.finding.open .cut');
    for (const zoom of [1.25, 1.5]) {
      windowOf().webContents.setZoomFactor(zoom);
      await until('the size', () => page(`Math.abs(devicePixelRatio - ${zoom}) < .01 || devicePixelRatio > 1`));
      await button('Hex');
      check(`the bytes fit at ${zoom * 100} %`, await fits());
      await shot(`${theme}-zoom-${zoom * 100}`);
    }
    windowOf().webContents.setZoomFactor(1);
    check('a program is saved with an ending that does not start it, and into no other folder', (await keep(2, 'up.exe.bin')).equals(Buffer.from('MZ\x90\0\x03', 'latin1')));

    await start(theme, ['torn.png'], {}, [900, 600]);
    await ready();
    if (await title() === null) await click('.finding button');
    await page(`[...document.querySelectorAll('.finding.open nav button')].find((n) => n.textContent === 'Open').focus()`);
    await press('Space');
    check('one that is cut off says so on its card, and can still be saved', await until('the reason', async () => await text('.finding.open [role=status]') === "This ZIP is damaged and can't be opened.") && await labels() === 'Save as…' && await page(`document.activeElement === document.querySelector('.finding.open button')`), await labels());
    await legible(theme, '.finding.open .said');
    await shot(`${theme}-torn`);

    console.log(`${theme}: two pictures`);
    await start(theme, ['sealed.jpg'], {}, [900, 600]);
    await ready();
    await click('.hiding .tog');
    await type(locked.phrase);
    await page(`(() => { const Plain = window.Worker; window.Worker = class extends Plain { postMessage(...sent) { window.Worker = Plain; window.goOn = () => super.postMessage(...sent); } }; })()`);
    await press('Enter');
    await until('the work', () => page(`!!window.goOn`));
    await until('the clock', async () => await text('.job b') === 'ZIP' && await text('.job small') === '0:01');
    await shot(`${theme}-running`);
    await legible(theme, '.job b', '.job small');
    await open(['parcel.bmp']);
    await ready();
    check('another picture has a field of its own, folded', await page(`document.querySelector('.hiding .tog').getAttribute('aria-expanded') === 'false' && !document.querySelector('.job').checkVisibility()`));
    await page('goOn()');
    await click('.tab');
    check('the first goes on meanwhile, and shows what came out', await until('the card', async () => await title() === 'Hidden file recovered'));
  }
  check('no error in the page', errors().length === 0, errors().join('\n'));
};
