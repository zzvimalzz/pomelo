// SPDX-License-Identifier: AGPL-3.0-or-later
// The history of one picture's edits: the five rules that decide what Undo steps through, and when a picture has changes.
//   node test/unit/image-editor/model.test.js
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { editorGeometry: g, editorModel: model } = loadPageScripts('src/features/image-editor/ui/geometry.js', 'src/features/image-editor/ui/backdrop-model.js', 'src/features/image-editor/ui/model.js');
const pushed = (edit) => { const h2 = model.createHistory(); h2.commit(edit, 'x'); return h2; };

const turned = (history, dir) => history.commit({ ...history.current(), geometry: g.rotate(history.current().geometry, dir) }, 'rotate');
const flipped = (history, axis) => history.commit({ ...history.current(), geometry: g.flip(history.current().geometry, axis) }, `flip-${axis}`);
const withGeometry = (rotate) => ({ geometry: { ...g.neutral(), rotate } });

console.log('a new history');
let h = model.createHistory();
expect('nothing to undo or redo, nothing changed, and the picture is neutral', !h.canUndo() && !h.canRedo() && !h.dirty() && h.isNeutral());

console.log('rule 1: a change that equals what is shown does nothing, and keeps redo');
turned(h, 1);
h.undo();
h.commit(model.neutral(), 'rotate');
expect('committing the shown state leaves redo available', h.canRedo() && !h.canUndo());

console.log('rule 2: a change drops what could be redone');
h = model.createHistory();
turned(h, 1);
h.undo();
flipped(h, 'h');
expect('undo then a new change: redo is gone', !h.canRedo() && h.canUndo());

console.log('rule 3: arriving at an earlier state drops the steps in between');
h = model.createHistory();
for (let n = 0; n < 4; n++) turned(h, 1);
expect('rotate right four times: nothing to undo, and the picture is not changed', !h.canUndo() && h.isNeutral() && !h.dirty());
h = model.createHistory();
flipped(h, 'h');
flipped(h, 'h');
expect('flip across twice: nothing to undo', !h.canUndo());
h = model.createHistory();
turned(h, 1);
flipped(h, 'v');
turned(h, -1);
h.commit(model.neutral(), 'reset');
expect('turning, flipping, turning back and then flipping back leaves nothing to undo', !h.canUndo() && h.isNeutral());

console.log('rule 4: the same control again folds into its step');
h = model.createHistory();
h.commit(withGeometry(90), 'rotate');
h.commit(withGeometry(180), 'rotate');
h.undo();
expect('two turns with the same control are one step', h.isNeutral() && !h.canUndo());
h = model.createHistory();
for (const exposure of [0.5, 0.8, 0.9]) h.commit({ ...model.neutral(), exposure }, 'Exposure');
expect('Exposure 0.5, 0.8 and 0.9 in a row are one entry, holding the last', h.current().exposure === 0.9 && (h.undo(), h.isNeutral() && !h.canUndo()));
h = model.createHistory();
h.commit({ ...model.neutral(), exposure: 0.5 }, 'Exposure');
h.commit({ ...model.neutral(), exposure: 0.5, contrast: 3 }, 'Contrast');
h.commit({ ...model.neutral(), exposure: 0.8, contrast: 3 }, 'Exposure');
h.undo();
expect('a different control in between makes a new step', h.current().exposure === 0.5 && h.current().contrast === 3);
h = model.createHistory();
h.commit({ ...model.neutral(), contrast: 20 }, 'Contrast');
h.commit(model.neutral(), 'Contrast');
expect('Contrast 20 and then back to 0: its entry is gone', !h.canUndo() && h.isNeutral());

console.log('rule 5: otherwise a new step, and at most 100');
h = model.createHistory();
for (let n = 1; n <= 150; n++) h.commit({ ...model.neutral(), exposure: n }, `k${n}`);
let steps = 0;
while (h.canUndo()) { h.undo(); steps++; }
expect('a hundred entries are kept', steps === 99, String(steps));

console.log('the adjustments');
const flat = model.neutral();
expect('every adjustment starts at 0, inside a range that holds 0', Object.entries(model.RANGES).every(([key, [low, high]]) => flat[key] === 0 && low <= 0 && high > 0));
const oneWay = ['grain', 'fade', 'sharpen', 'noise'];
expect('Exposure runs from -4 to 4 by hundredths, Grain, Fade, Sharpen and Noise reduction from 0 to 100 and the rest from -100 to 100, by ones', JSON.stringify(model.RANGES.exposure) === '[-4,4,0.01]' && Object.entries(model.RANGES).every(([key, range]) => key === 'exposure' || JSON.stringify(range) === (oneWay.includes(key) ? '[0,100,1]' : '[-100,100,1]')), JSON.stringify(model.RANGES));
expect('a picture with an adjustment is not neutral, and putting it back is', (() => { const edited = model.createHistory(); edited.commit({ ...model.neutral(), saturation: -100 }, 'Saturation'); const was = edited.isNeutral(); edited.commit(model.neutral(), 'Saturation'); return !was && edited.isNeutral(); })());

console.log('curves, colour mixer and colour grading');
const base = model.neutral();
expect('a picture starts with straight curves, no colour moved and no grading', JSON.stringify(base.curve) === JSON.stringify({ rgb: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }) && model.BANDS.length === 8 && model.BANDS.every((band) => JSON.stringify(base.mixer[band]) === '{"hue":0,"sat":0,"lum":0}') && model.REGIONS.every((region) => base.grading[region].amount === 0) && base.grading.balance === 0);
expect('the parts of one neutral edit are not shared with another', model.neutral().curve.rgb !== base.curve.rgb && model.neutral().mixer.red !== base.mixer.red);
expect('only the geometry is left out when asking whether an edit is adjusted', !model.adjusted(base) && !model.adjusted({ ...base, geometry: { ...base.geometry, rotate: 90 } }));
expect('a curve point, a mixer move, a grading amount and a balance each make it adjusted', [
  { ...base, curve: { ...base.curve, g: [[0, 0], [0.5, 0.6], [1, 1]] } },
  { ...base, mixer: { ...base.mixer, aqua: { hue: 0, sat: 5, lum: 0 } } },
  { ...base, grading: { ...base.grading, shadows: { hue: 200, amount: 30 } } },
  { ...base, grading: { ...base.grading, balance: -20 } },
].every(model.adjusted));
expect('a curve point makes the picture changed, and taking it out makes it neutral again', (() => { const edited = pushed({ ...base, curve: { ...base.curve, rgb: [[0, 0], [0.5, 0.6], [1, 1]] } }); const was = !edited.isNeutral() && edited.dirty(); edited.commit(base, 'x'); return was && edited.isNeutral(); })());
h = model.createHistory();
for (const hue of [10, 20, 30]) h.commit({ ...base, grading: { ...base.grading, highlights: { hue, amount: 40 } } }, 'grading-highlights');
h.undo();
expect('three drags of one wheel in a row are one step', !h.canUndo() && h.isNeutral());

console.log('presets');
const look = (id, amount, more = {}) => model.effective({ ...base, ...more, preset: { id, amount } });
expect('fifteen looks, in the order they are listed', model.PRESETS.map((p) => p.name).join() === 'Vivid,Bright,Warm,Cool,Golden,Cinematic,Matte,Film,Pastel,Moody,Dramatic,Mono,Noir,Silver,Sepia', model.PRESETS.map((p) => p.name).join());
expect('every look changes something, and only by adjustments that exist', model.PRESETS.every((p) => model.adjusted(look(p.id, 100)) && Object.keys(p.add).every((key) => key in model.RANGES)));
expect('an edit with no preset is drawn as it is', model.effective(base) === base);
expect('every look at an amount of 0 is drawn as no look at all', model.PRESETS.every((p) => !model.adjusted(look(p.id, 0))));
expect('a look is added on top of the user values, by its amount', look('vivid', 50, { contrast: 10 }).contrast === 19 && look('vivid', 100, { contrast: 10 }).contrast === 28);
expect('a sum stops at the end of the range', look('mono', 100, { saturation: -40 }).saturation === -100 && look('sepia', 100, { temperature: 90 }).temperature === 100);
const own = { grading: { ...base.grading, shadows: { hue: 90, amount: 10 } } };
expect('a look tints only the regions the user has not', JSON.stringify([look('cinematic', 50, own).grading.shadows, look('cinematic', 50, own).grading.highlights]) === '[{"hue":90,"amount":10},{"hue":32,"amount":15}]');
expect('the curve of a look goes after the user curves, closer to straight at a lower amount', JSON.stringify(look('film', 100).curve.after) === '[[0,0.06],[0.25,0.24],[0.75,0.8],[1,0.96]]' && Math.abs(look('film', 50).curve.after[0][1] - 0.03) < 1e-9 && look('film', 100).curve.rgb === base.curve.rgb);
const chosen = { ...base, preset: { id: 'cinematic', amount: 100 } };
model.effective(chosen);
expect('drawing a look changes nothing in the edit', JSON.stringify(chosen) === JSON.stringify({ ...base, preset: { id: 'cinematic', amount: 100 } }));

console.log('the parts of a preset');
const named = (id) => model.PRESETS.find((p) => p.id === id);
const withParts = (id, values, amount = 100) => model.effective({ ...base, preset: { id, amount, values } });
expect('every part of every look has a name and a range that holds its value', model.PRESETS.every((p) => model.tuning(p).every(({ label, value, range }) => !!label && value >= range[0] && value <= range[1])));
expect('a look with tints has their strength among its parts', model.tuning(named('cinematic')).map((p) => p.label).join() === 'Contrast,Saturation,Shadows tint,Highlights tint');
expect('a value of the user takes the place of the look\'s', withParts('warm', { temperature: -40 }).temperature === -40 && withParts('warm', { temperature: -40 }).vibrance === 8);
expect('and is scaled by the strength like the rest', withParts('warm', { temperature: -40 }, 50).temperature === -20);
expect('the strength of a tint can be changed, its hue stays', withParts('golden', { highlightsTint: 80 }).grading.highlights.amount === 80 && withParts('golden', { highlightsTint: 80 }).grading.highlights.hue === 42);
expect('a value out of range stops at the end', withParts('warm', { temperature: 5000 }).temperature === 100);
expect('only the look\'s own parts with a number are kept', JSON.stringify(model.cleanValues(named('warm'), { temperature: 3, contrast: 9, tint: '5', vibrance: NaN, constructor: 1 })) === '{"temperature":3}');
expect('no values at all are the look\'s own', JSON.stringify(model.cleanValues(named('warm'), undefined)) === '{}' && withParts('warm', null).temperature === 28);
h = pushed(chosen);
expect('a chosen look makes the picture changed', h.dirty() && !h.isNeutral());

console.log('redactions');
const hidden = { ...base, redact: [{ kind: 'box', cx: 5, cy: 5, w: 4, h: 4, angle: 0, style: 'solid', colour: '#17171a' }] };
expect('they are a change, but not an adjustment', JSON.stringify(hidden) !== JSON.stringify(model.neutral()) && !model.adjusted(hidden));
expect('Copy edits leaves them on their own picture, and Paste edits keeps the ones there', !model.copy(hidden).includes('redact') && JSON.stringify(model.paste(hidden, model.copy(base))) === JSON.stringify(hidden));
const drawn = model.createHistory();
drawn.commit(hidden, null, true);
drawn.commit(model.neutral(), null, true);
drawn.undo();
expect('one that is drawn and deleted comes back with Undo', JSON.stringify(drawn.current()) === JSON.stringify(hidden));

console.log('a cut-out');
const cut = { ...base, cutout: { strokes: [], edge: 0 } };
expect('it is a change, but not an adjustment', JSON.stringify(cut) !== JSON.stringify(model.neutral()) && !model.adjusted(cut));
expect('Copy edits and a look leave it on its own picture', !model.copy(cut).includes('cutout') && !('cutout' in model.cleanLook(cut)) && JSON.stringify(model.paste(cut, model.copy(base))) === JSON.stringify(cut));

console.log('a backdrop');
const backed = { ...base, backdrop: { ...base.backdrop, fill: { kind: 'blur' }, pad: 12, at: [0.5, 0] } };
expect('it is a change and part of a look, but not an adjustment', JSON.stringify(backed) !== JSON.stringify(model.neutral()) && !model.adjusted(backed) && model.hasLook(backed) && !model.hasLook(base));
expect('Copy edits carries all of it to another picture', JSON.stringify(model.paste(base, model.copy(backed)).backdrop) === JSON.stringify(backed.backdrop));
expect('a look keeps it without the place, which belongs to the picture', model.cleanLook(backed).backdrop.pad === 12 && model.cleanLook(backed).backdrop.at.join() === '0,0');

console.log('copy and paste edits');
const from = { ...base, exposure: 1, preset: { id: 'warm', amount: 40 }, geometry: g.rotate(g.neutral(), 1) };
const onto = { ...base, contrast: 30, geometry: g.flip(g.neutral(), 'h') };
const taken = model.copy(from);
const pasted = model.paste(onto, taken);
expect('the geometry is not copied', !('geometry' in JSON.parse(taken)) && from.geometry.rotate === 90);
expect('pasting replaces everything else', pasted.exposure === 1 && pasted.contrast === 0 && pasted.preset.id === 'warm' && pasted.preset.amount === 40);
expect('and leaves the geometry of the picture pasted on', JSON.stringify(pasted.geometry) === JSON.stringify(onto.geometry));
pasted.preset.amount = 5;
expect('changing what was pasted does not change what was copied', model.paste(onto, taken).preset.amount === 40);
expect('pasting a copy back onto its own picture is no change', JSON.stringify(model.paste(from, model.copy(from))) === JSON.stringify(from));

console.log('looks');
const full = { ...model.neutral(), exposure: 1.5, grading: { ...model.neutral().grading, shadows: { hue: 200, amount: 30 }, balance: -20 }, curve: { ...model.neutral().curve, g: [[0, 0.1], [0.5, 0.6], [1, 1]] }, mixer: { ...model.neutral().mixer, aqua: { hue: 5, sat: -5, lum: 9 } }, preset: { id: 'warm', amount: 60, values: { tint: 9 } } };
const lookOf = JSON.stringify(model.cleanLook(full));
expect('a look is everything an edit does to the colours', lookOf === model.copy(full), lookOf);
expect('and nothing that belongs to the picture', !['geometry', 'redact', 'marks'].some((k) => k in model.cleanLook({ ...full, geometry: { rotate: 90 }, redact: [{}], marks: [{}] })));
expect('a look read back is the same', JSON.stringify(model.cleanLook(JSON.parse(lookOf))) === lookOf);
expect('numbers are kept in range', model.cleanLook({ exposure: 99, grain: -5 }).exposure === 4 && model.cleanLook({ grain: -5 }).grain === 0 && model.cleanLook({ grading: { shadows: { hue: 999, amount: 999 } } }).grading.shadows.hue === 360);
expect('what makes no sense is neutral', [null, undefined, 5, 'x', [], { exposure: 'x', grading: 5, curve: { rgb: 'x', r: [[0, 0]], g: [[0, 0], [0.5], [1, 1]], b: [[0, 0], [0.6, 1], [0.4, 0], [1, 1]] }, mixer: { red: null }, preset: { id: 'bogus' } }, { curve: { rgb: [[0, 0], [0.5, NaN], [1, 1]], r: Array.from({ length: 9 }, (_, n) => [n / 8, 0.5]) } }].every((raw) => !model.adjusted({ ...model.neutral(), ...model.cleanLook(raw) })));
expect('and a look of its own with nothing in it is seen as one', !model.hasLook(model.cleanLook({ temperature: 'hot' })) && model.hasLook(model.cleanLook({ temperature: 5 })) && model.hasLook(model.cleanLook({ backdrop: { pad: 5 } })));
expect('two looks share nothing', (() => { const raw = JSON.parse(lookOf), a = model.cleanLook(raw); a.curve.g[1][1] = 0; return raw.curve.g[1][1] === 0.6; })());

console.log('changes');
h = model.createHistory();
turned(h, 1);
expect('a change makes the picture changed', h.dirty() && !h.isNeutral());
h.markSaved(h.current());
expect('saving makes it unchanged again', !h.dirty());
h.undo();
expect('undoing after a save makes it changed: the file has the edit', h.dirty() && h.isNeutral());
h.redo();
expect('redo to the saved state makes it unchanged', !h.dirty());
console.log('details');
const d = model.createHistory();
const noted = (details, key) => d.commit({ ...d.current(), details }, key);
noted({ title: 'a' }, 'details-title');
noted({ title: 'ab' }, 'details-title');
expect('what is typed in one field is one step, and it is a change to save that leaves the picture as it was', d.dirty() && d.isNeutral() && d.onlyDetails() && (d.undo(), !d.dirty()) && (d.redo(), d.current().details.title === 'ab'));
d.commit({ ...d.current(), exposure: 1 }, 'exposure');
expect('with another change it is no longer the details alone', !d.onlyDetails() && !d.isNeutral());
noted({ title: 'ab', place: null }, null);
d.undo();
d.markSaved(d.current());
expect('once saved, the details are in the file and leave the history, and the rest stays', !d.dirty() && JSON.stringify(d.current().details) === '{}' && d.current().exposure === 1 && d.onlyDetails());
d.redo();
expect('with no empty step in its place', !d.canRedo() && (d.undo(), d.isNeutral()) && !d.canUndo() && d.dirty() && !d.onlyDetails());
console.log('a change made while the picture is being saved');
const s = model.createHistory();
s.commit({ ...s.current(), exposure: 1 });
let sent = s.current();
s.commit({ ...s.current(), contrast: 1 });
s.markSaved(sent);
expect('it is still a change to save, and undoing it leads to what the file holds', s.dirty() && (s.undo(), !s.dirty()));
s.redo();
sent = s.current();
s.undo();
s.markSaved(sent);
expect('so is a step back', s.dirty() && (s.redo(), !s.dirty()));
const typed = (details) => s.commit({ ...s.current(), details }, 'details-title');
typed({ title: 'a', rating: 3 });
sent = s.current();
typed({ title: 'ab', rating: 3 });
s.markSaved(sent);
expect('of the details only those changed since the save began are left to save', s.dirty() && s.onlyDetails() && JSON.stringify(s.current().details) === '{"title":"ab"}', JSON.stringify(s.current().details));
s.markSaved(s.current());
expect('and saving those leaves nothing', !s.dirty() && JSON.stringify(s.current().details) === '{}');

expect('Copy edits leaves them behind, and Paste keeps those of the picture', !('details' in JSON.parse(model.copy({ ...model.neutral(), details: { title: 'x' } }))) && model.paste({ ...model.neutral(), details: { title: 'mine' } }, model.copy(model.neutral())).details.title === 'mine');

finish();
