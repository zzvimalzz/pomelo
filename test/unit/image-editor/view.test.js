// SPDX-License-Identifier: AGPL-3.0-or-later
// The view settings of the image editor: only valid fields are kept.   node test/unit/image-editor/view.test.js
const { cleanView } = require('../../../src/features/image-editor/view');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const is = (got, want) => JSON.stringify(got) === JSON.stringify(want);

expect('valid sections and panel are kept', is(cleanView({ sections: ['light', 'curve'], panel: false }), { sections: ['light', 'curve'], panel: false }));
expect('a section listed twice is kept once', is(cleanView({ sections: ['light', 'light'] }), { sections: ['light'] }));
expect('an empty list is valid: every section closed', is(cleanView({ sections: [] }), { sections: [] }));
expect('a section that does not exist spoils the list', is(cleanView({ sections: ['light', 'bogus'], panel: true }), { panel: true }));
expect('panel must be a boolean', is(cleanView({ panel: 'yes' }), {}) && is(cleanView({ panel: 1 }), {}));
expect('a window place and unknown keys are not part of the view', is(cleanView({ window: { x: 1 }, zoom: 3, panel: true }), { panel: true }));
expect('the values kept for the parts of a preset', is(cleanView({ looks: { warm: { temperature: -60, shadowsTint: 12.5 } } }), { looks: { warm: { temperature: -60, shadowsTint: 12.5 } } }));
expect('a value that is not a number in range is dropped, and a look with none left', is(cleanView({ looks: { warm: { temperature: 'hot', tint: 101, vibrance: 8 }, cool: { tint: null }, mono: 5 } }), { looks: { warm: { vibrance: 8 } } }));
expect('names that are not plain words are dropped', is(cleanView({ looks: JSON.parse('{"__proto__":{"tint":1},"a b":{"tint":1},"warm":{"__proto__":2,"tint":1}}') }), { looks: { warm: { tint: 1 } } }));
expect('looks must be an object', is(cleanView({ looks: [1] }), {}) && is(cleanView({ looks: 'warm' }), {}));
expect('anything that is not an object is no view', [null, undefined, 'x', 5, []].every((v) => is(cleanView(v), {})));
finish();
