// SPDX-License-Identifier: AGPL-3.0-or-later
// The options the page sends with the pixels to save: a clean copy, or an error.   node test/unit/image-editor/save-options.test.js
const { check } = require('../../../src/features/image-editor/save-options');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const good = { mode: 'copy', format: 'jpg', quality: 80, longEdge: 1000, width: 4000, height: 3000 };
const threw = (raw) => { try { check(raw); return false; } catch { return true; } };

expect('valid options come back as they are', JSON.stringify(check({ ...good, redacted: true, untouched: false, details: 'place', changes: { title: 'x' }, rendered: 9, marked: 2 })) === JSON.stringify({ ...good, redacted: true, untouched: false, details: 'place', changes: { title: 'x' }, rendered: 9, marked: 2 }));
expect('without a word about the details they are kept as they are', (() => { const c = check(good); return c.details === 'keep' && JSON.stringify(c.changes) === '{}' && c.untouched === false; })());
expect('a change of details that makes no sense is refused', threw({ ...good, details: 'some' }) && threw({ ...good, changes: { Artist: 'x' } }) && threw({ ...good, changes: null }) && threw({ ...good, untouched: 1 }));
expect('a missing quality or long edge is null', (() => { const c = check({ mode: 'replace', format: 'same', width: 3, height: 2 }); return c.quality === null && c.longEdge === null; })());
expect('a field that is not asked for is dropped', !('path' in check({ ...good, path: 'C:\\x' })));
expect('every format the card offers is accepted', ['same', 'jpg', 'png', 'webp', 'avif', 'heic', 'tiff', 'bmp', 'gif', 'pdf'].every((format) => !threw({ ...good, format })));
expect('a format that does not exist is refused', ['svg', 'jxl', 'JPG', '', null, 5].every((format) => threw({ ...good, format })));
expect('so is a mode that does not exist', ['move', '', null].every((mode) => threw({ ...good, mode })));
expect('quality is a whole number from 1 to 100', [0, 101, 1.5, '80', NaN].every((quality) => threw({ ...good, quality })) && [1, 100].every((quality) => !threw({ ...good, quality })));
expect('the long edge is a whole number from 16 up to the picture\'s own long edge', [15, 4001, 1.5, '100'].every((longEdge) => threw({ ...good, longEdge })) && [16, 4000].every((longEdge) => !threw({ ...good, longEdge })));
expect('width and height are whole numbers up to 16384', [0, -1, 16385, 2.5, '3'].every((width) => threw({ ...good, width })) && !threw({ ...good, width: 16384, height: 3000 }));
expect('and a picture of 16384 pixels square is accepted', !threw({ ...good, width: 16384, height: 16384, longEdge: null }));
expect('whether it is redacted is yes or no, and no unless said', ['yes', 1, {}].every((redacted) => threw({ ...good, redacted })) && check({ ...good, redacted: true }).redacted === true && check(good).redacted === false);
expect('the times it took to draw are whole numbers', [-1, 1.5, '12'].every((ms) => threw({ ...good, rendered: ms }) && threw({ ...good, marked: ms })) && check({ ...good, rendered: 12 }).rendered === 12);
expect('anything that is not an object is refused', [null, undefined, 'x', 5].every(threw));
finish();
