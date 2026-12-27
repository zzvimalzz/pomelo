// SPDX-License-Identifier: AGPL-3.0-or-later
// The Passphrase section in the Forensic window, including cancellation and saving.
const fs = require('fs');
const { protectedBmp, emptyBmp, message, phrase } = require('../support/bmp');
const { expect: check } = require('../support/expect');
const { js, until, windowOf, hand } = require('../support/editor-window');

module.exports = async function passphrase({ at, start, ready, keep, text, shot, readable, logged }) {
  const field = '.passphrase input', action = '.passphrase .btn';
  const { press, click } = hand(windowOf);
  const page = (code) => js(windowOf(), code);
  const type = (words) => page(`(() => {
    const input = document.querySelector('${field}');
    input.focus();
    input.value = ${JSON.stringify(words)};
    input.dispatchEvent(new Event('input'));
  })()`);
  for (const [theme, bmp] of [['light', protectedBmp], ['dark', emptyBmp]]) {
    fs.writeFileSync(at('parcel.bmp'), bmp);
    await start(theme, ['parcel.bmp'], {}, [900, 600]);
    await ready();
    check('extraction waits for the user', !logged.some((line) => line.includes('extraction')) && await text('.passphrase .tog') === 'Passphrase');
    await click('.passphrase .tog');
    await shot(`${theme}-passphrase`);
    await type('wrong phrase');
    check('the passphrase is masked', await page(`document.activeElement.type === 'password'`));
    await press('Enter');
    check('an incorrect passphrase leaves the field empty for another attempt', await until('the reply', async () => await text('.passphrase .reply') === 'No file found with this passphrase') && await page(`document.querySelector('${field}').value === ''`));
    await shot(`${theme}-no-file`);
    for (const selector of [field, action, '.passphrase .reply']) {
      const ratio = await readable(selector);
      check(`${theme} ${selector} can be read (${ratio.toFixed(1)})`, ratio >= 4.5);
    }
    if (theme === 'light') await type(phrase);
    const stopped = await page(`new Promise((resolve) => {
      const button = document.querySelector('${action}'), Plain = window.Worker;
      window.Worker = class extends Plain {
        postMessage(...sent) {
          window.Worker = Plain;
          super.postMessage(...sent);
          const start = performance.now();
          const busy = button.textContent === 'Stop' && document.querySelector('.reply').textContent === 'Extracting…';
          this.terminate = () => {
            super.terminate();
            resolve(busy && button.textContent === 'Extract' && performance.now() - start < 1000);
          };
          button.click();
        }
      };
      button.click();
    })`);
    check('Stop restores the field in under a second', stopped);
    if (theme === 'light') await type(phrase);
    await click(action);
    check('the file opens with the exact passphrase, including an empty one', await until('the opened file', async () => await text('.finding.open .tt') === 'Opened with a passphrase'));
    await shot(`${theme}-extracted`);
    check('Save as keeps the four bytes', (await keep(0, theme + '.bin')).equals(message));
    check('the log has the time and neither passphrase', logged.some((line) => /extraction finished in \d+ ms/.test(line)) && !logged.some((line) => line.includes(phrase.trim()) || line.includes('wrong phrase')));
  }
};
