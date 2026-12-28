// SPDX-License-Identifier: AGPL-3.0-or-later
// Hidden content in the Forensic window: a passphrase, the file that it takes out of the pixels, and the card of that file.
const fs = require('fs');
const { protectedBmp, message, phrase } = require('../support/bmp');
const { expect: check } = require('../support/expect');
const { until, windowOf, hand } = require('../support/editor-window');
const { page, press, text, isOpen, shown, views, turn, push } = require('../support/forensics-explorer');

module.exports = async function hiddenContent({ at, start, open, ready, keep, shot, readable, logged, errors }) {
  const { click, drag } = hand(windowOf);
  const tap = async (selector) => drag([await page(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`)]);
  const type = async (words) => { await page(`document.querySelector('.hiding input').focus()`); if (words) await windowOf().webContents.insertText(words); };
  const said = () => text('.hiding .said'), title = () => text('.finding.open .tt');
  const labels = () => page(`[...document.querySelectorAll('.finding.open nav button')].filter((n) => n.checkVisibility()).map((n) => n.textContent).join()`);
  const whole = () => page(`(() => { const box = document.getElementById('findings'), { left } = box.getBoundingClientRect(), held = document.querySelector('.finding:has(> button:focus-visible)'), css = held && getComputedStyle(held), ring = css ? parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset) : 0; return ring >= 3 && [...document.querySelectorAll('.finding')].every((n) => { const r = n.getBoundingClientRect(); return r.left - ring >= left && r.right + ring <= left + box.clientWidth; }); })()`);
  const legible = async (theme, ...selectors) => { for (const selector of selectors) { const ratio = await readable(selector); check(`${theme}: ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5); } };

  fs.writeFileSync(at('parcel.bmp'), protectedBmp);

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a file hidden with steghide`);
    await start(theme, ['parcel.bmp'], {}, [900, 600]);
    await ready();
    check('nothing runs until the user asks', !logged.some((line) => /extraction|ZIP/.test(line)) && await text('.hiding .tog') === 'Hidden content');
    await click('.hiding .tog');
    check('the cursor is in the field', await until('the cursor', () => page(`document.activeElement.matches('.hiding input[type=password][aria-label=Passphrase]')`)));
    await until('the section', () => page(`document.querySelector('.hiding .fine').getBoundingClientRect().bottom < innerHeight && !document.getAnimations().length`));
    check('the method stands over the field', await page(`document.querySelector('.hiding .dd-btn').textContent + ': ' + [...document.querySelectorAll('.hiding [role=option]')].map((one) => one.textContent).join()`) === 'Automatic: Automatic,Steghide');
    await shot(`${theme}-hidden-content`);
    const list = () => page(`[document.querySelector('.hiding .dd-menu').matches(':popover-open'), document.querySelector('.hiding .dd-btn').ariaExpanded, document.activeElement.textContent].join()`);
    const listed = (what) => until(what, async () => await list() === what);
    await tap('.hiding .dd-btn');
    check('a press on the method opens its list on the chosen one', await listed('true,true,Automatic'), await list());
    check('all of it is in the window, as wide as its button and right under it', await page(`(() => { const [button, menu] = ['.dd-btn', '.dd-menu'].map((one) => document.querySelector('.hiding ' + one).getBoundingClientRect()); return Math.abs(menu.left - button.left) < 1 && Math.abs(menu.right - button.right) < 1 && Math.abs(menu.top - button.bottom - 6) < 1 && menu.bottom < innerHeight; })()`));
    await legible(theme, '.hiding [role=option]', '.hiding [aria-selected=true]');
    await press('Down');
    await press('2');
    check('the arrows move through it, and no key reaches the window behind', await list() === 'true,true,Steghide' && await page(`document.querySelector('.tool[data-view=picture]').classList.contains('on')`), await list());
    await shot(`${theme}-method`);
    await press('Escape');
    check('Escape leaves it as it was', await listed('false,false,Automatic'), await list());
    await press('Down');
    await listed('true,true,Automatic');
    await press('End');
    await press('Enter');
    check('Enter takes the one it is on, and the button says so', await listed('false,false,Steghide') && await page(`document.querySelector('.hiding .dd-btn').ariaLabel`) === 'Method: Steghide', await list());
    await tap('.hiding .dd-btn');
    check('it opens on that one next', await listed('true,true,Steghide'), await list());
    await tap('.hiding .dd-btn');
    check('a second press on the button shuts it', await until('the end of it', async () => (await list()).startsWith('false')), await list());
    await tap('.hiding .dd-btn');
    await listed('true,true,Steghide');
    await tap('.hiding .fine');
    check('so does a press beside it, and the choice stays', await until('the end of it', async () => (await list()).startsWith('false')) && await text('.hiding .dd-btn') === 'Steghide', await list());
    await type('wrong phrase');
    await page(`(() => { const look = () => [...document.querySelector('.hiding .secin').children].filter((n) => !n.matches('.said, .fine') && n.checkVisibility()).map((n) => n.className + n.getBoundingClientRect().top).join(), was = look(); window.moved = 0; (function watch() { if (look() !== was) window.moved++; window.watched = requestAnimationFrame(watch); })(); })()`);
    await press('Enter');
    check('a wrong passphrase says so, and empties the field for the next', await until('the reply', async () => await said() === 'Could not extract with this passphrase.') && await page(`document.activeElement.type === 'password' && document.activeElement.value === ''`));
    check('nothing else is shown for the moment that takes', await page(`(() => { cancelAnimationFrame(window.watched); return window.moved === 0 && !document.querySelector('.hiding input').readOnly; })()`));
    await shot(`${theme}-wrong-passphrase`);
    await legible(theme, '.hiding .said', '.hiding .fine', '.hiding .pick span', '.hiding .dd-btn', '.hiding .btn.wide');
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
    check('the explorer opens by itself with the file, which has no words and is shown as bytes', await until('the explorer', isOpen) && await shown('hidden file') === 'Data · 4 B' && await views() === 'Hex,Details' && await text('.crumbs') === 'parcel.bmp Steghide' && await text('.bytes') === `0000 ${message.toString('hex').match(/../g).join(' ')} · · · ·`, await text('.bytes'));
    await shot(`${theme}-recovered`);
    await turn('Details');
    check('its details say how it was found', /Method Steghide Place Spread over the picture Integrity Verified/.test(await text('.about dl')), await text('.about dl'));
    await push('Close');
    check('its card stays, with the keyboard on it', await title() === 'Hidden file recovered' && await labels() === 'Open,Save as…' && await page(`document.querySelector('.hiding .tog').getAttribute('aria-expanded') === 'false' && document.activeElement.textContent === 'Open'`));
    await page(`document.querySelector('.finding button').focus()`);
    await press('Tab');
    await press('Tab', ['shift']);
    check('the ring round a card is not cut off at either side', await whole());
    await push('Open', '.finding.open');
    check('and opens it again', await shown('hidden file') === 'Data · 4 B');
    await press('Escape');
    check('Save as keeps the four bytes', (await keep(0, `${theme}.bin`)).equals(message));
    check('the log has the time and neither passphrase', logged.some((line) => /extraction finished in \d+ ms/.test(line)) && !logged.some((line) => line.includes(phrase.trim()) || line.includes('wrong phrase')));

    console.log(`${theme}: two pictures`);
    await start(theme, ['parcel.bmp'], {}, [900, 600]);
    await ready();
    await click('.hiding .tog');
    await type(phrase);
    await page(`(() => { const Plain = window.Worker; window.Worker = class extends Plain { postMessage(...sent) { window.Worker = Plain; window.goOn = () => super.postMessage(...sent); } }; })()`);
    await press('Enter');
    await until('the work', () => page(`!!window.goOn`));
    await until('the clock', async () => await text('.job b') === 'Steghide' && await text('.job small') === '0:01');
    await shot(`${theme}-running`);
    await legible(theme, '.job b', '.job small');
    await open(['plain.jpg']);
    await until('the other picture', async () => await text('.tab.on') === 'plain.jpg');
    check('another picture has a field of its own, folded', await page(`document.querySelector('.hiding .tog').getAttribute('aria-expanded') === 'false' && !document.querySelector('.job').checkVisibility()`));
    await page('goOn()');
    await click('.tab');
    check('the first goes on meanwhile, and shows what came out', await until('the card', async () => await title() === 'Hidden file recovered'));
  }
  check('no error in the page', errors().length === 0, errors().join('\n'));
};
