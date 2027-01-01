// SPDX-License-Identifier: AGPL-3.0-or-later
// From the gesture to the wheels and the jobs, against fakes: which wheel a selection gets, what turning it does, and what a drop on
// the Open wheel, the Edit wheel or on a format does.   node test/unit/app/drop-flow.test.js
const { createDropFlow } = require('../../../src/app/drop-flow');
const { extOf, groupOf, labelOf } = require('../../../src/features/conversion/catalog/formats');
const { editable, isCollage } = require('../../../src/features/image-editor/limits');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const calls = [];
const record = (name) => (...args) => calls.push([name, ...args]);
const take = () => calls.splice(0);
const json = (v) => JSON.stringify(v);

let formats = ['pdf', 'docx'];                                                   // what a file can become
const locks = {};                                                                // file -> the kind of lock it has
const passwords = {};                                                            // file -> the password that opens it, or an error to throw
const conversion = {
  extOf, groupOf, labelOf,
  probeLocked: async (file) => locks[file] || null,
  checkPassword: async (file, password) => { const want = passwords[file]; if (want instanceof Error) throw want; return password.toString() === want; },
  targetsFor: (files) => (files.every((f) => extOf(f) === 'zzz') ? [] : formats.map((ext) => ({ id: ext, label: ext.toUpperCase() }))),
  explainNoTargets: (files) => ({ title: `nothing for ${files.length}` }),
  canConvert: (ext, to) => to === 'compress' && ['jpg', 'png', 'gif', 'pdf'].includes(ext),
};
let keys = true;
let wheels = {};
let fileTools = true;
let ownDrag = false;                                                             // the files being dragged come from the stack
const pictures = { canEdit: (file) => editable(extOf(file)), openImages: record('openImages'), canCollage: (files) => isCollage(files.length) && files.every((file) => editable(extOf(file))), openCollage: record('openCollage'), getSettings: () => ({ wheels, fileTools }), canExamine: (file) => ['jpg', 'png', 'gif'].includes(extOf(file)), examine: record('examine'), putOnStack: record('putOnStack'), fromStack: () => ownDrag };
const flow = createDropFlow({
  conversion, log: () => {}, ...pictures,
  getWheel: () => ({ openWheel: record('openWheel'), switchWheel: record('switchWheel'), nextPage: record('nextPage') }),
  getJobs: () => ({ addInfo: record('addInfo'), addConversion: record('addConversion') }),
  openPdfs: record('openPdfs'),
  keysSupported: () => keys,
});
const OPEN = [{ id: 'open', label: 'Open', icon: 'book' }];
const EDIT = [{ id: 'edit', label: 'Edit', icon: 'pencil' }];
const COLLAGE = [{ id: 'collage', label: 'Collage', icon: 'collage' }];
const COMPRESS = [{ id: 'compress', label: 'Compress', icon: 'shrink' }];
const STACK = [{ id: 'stack', label: 'Stack', icon: 'stack' }];
const targets = [{ id: 'pdf', label: 'PDF' }, { id: 'docx', label: 'DOCX' }];

(async () => {
console.log('the conversion wheel');
flow.onOpen(['C:\\a.pdf']);
let [open] = take();
expect('PDFs get the formats, and the pill that names Shift', open[0] === 'openWheel' && open[1].ext === 'pdf' && json(open[2]) === json(targets) && open[3] === null && json(open[4]) === json({ wheel: 'convert', switchable: true }), json(open));
flow.onOpen(['C:\\a.docx']);
[open] = take();
expect('a document gets the formats, and the pill too, because Shift has Stack for it', open[1].ext === 'docx' && json(open[2]) === json(targets) && json(open[4]) === json({ wheel: 'convert', switchable: true }), json(open));
flow.onOpen(['C:\\a.pdf', 'C:\\b.docx']);
[open] = take();
expect('so does a mix of a PDF and a document', json(open[4]) === json({ wheel: 'convert', switchable: true }), json(open[4]));
keys = false;
flow.onOpen(['C:\\a.pdf']);
[open] = take();
expect('with a helper that cannot report Shift there is no pill', json(open[4]) === json({ wheel: 'convert', switchable: false }), json(open[4]));
keys = true;
flow.onOpen(['C:\\a.pdf'], true);
[open] = take();
expect('from the right-click menu the files are clicked, and there is no pill', json(open[3]) === json(['C:\\a.pdf']) && open[4].switchable === false, json(open));
flow.onOpen(['C:\\a.zzz']);
expect('nothing to convert to: no wheel, and the reason is shown', json(take()) === json([['addInfo', { title: 'nothing for 1' }]]));

flow.onOpen(['C:\\a.jpg', 'C:\\b.PNG']);
[open] = take();
expect('pictures get the formats, and the pill that names Shift', open[0] === 'openWheel' && json(open[2]) === json(targets) && json(open[4]) === json({ wheel: 'convert', switchable: true }), json(open));
flow.onOpen(['C:\\a.jpg', 'C:\\b.pdf']);
[open] = take();
expect('a picture and a PDF together get the pill', open[4].switchable === true, json(open[4]));
flow.onOpen(['C:\\a.jpg', 'C:\\b.docx']);
[open] = take();
expect('and so does a picture with a document', open[4].switchable === true, json(open[4]));
keys = false;
flow.onOpen(['C:\\a.jpg']);
[open] = take();
expect('a helper that cannot report Shift gives pictures no pill either', open[4].switchable === false, json(open[4]));
keys = true;
flow.onOpen(['C:\\a.gif']);
[open] = take();
expect('a lone GIF gets the pill too', open[4].switchable === true, json(open[4]));
flow.onOpen(['C:\\a.jpg'], true);
[open] = take();
expect('from the right-click menu a picture has no pill', open[4].switchable === false && json(open[3]) === json(['C:\\a.jpg']), json(open));

console.log('the Open wheel');
flow.onOpen(['C:\\a.pdf', 'C:\\b.PDF'], false, 'open');
[open] = take();
expect('Shift on PDFs shows Open, Compress and Stack', open[0] === 'openWheel' && json(open[2]) === json([...OPEN, ...COMPRESS, ...STACK]) && open[3] === null && json(open[4]) === json({ wheel: 'open', switchable: true }), json(open));
for (const [what, files] of [['a document', ['C:\\a.docx']], ['a mix', ['C:\\a.pdf', 'C:\\b.docx']], ['a folder', ['C:\\Photos']]]) {
  flow.onOpen(files, false, 'open');
  expect(`Shift on ${what} shows Stack alone`, json(take()[0][2]) === json(STACK));
}
flow.onOpen(['C:\\a.zzz'], false, 'open');
[open] = take();
expect('and on a file nothing handles too, with no pill', json(open[2]) === json(STACK) && open[4].switchable === false, json(open));
ownDrag = true;
flow.onOpen(['C:\\a.docx'], false, 'open');
expect('files that come from the stack are not offered it again, so Shift does nothing', take().length === 0);
flow.onOpen(['C:\\a.docx']);
[open] = take();
expect('and Ctrl shows no pill for them', open[4].switchable === false);
flow.onSwitch('open');
expect('nor does Shift turn that wheel', take().length === 0);
ownDrag = false;

console.log('the Edit wheel');
flow.onOpen(['C:\\a.jpg', 'C:\\b.svg'], false, 'open');
[open] = take();
expect('Shift on pictures Compress cannot take shows the Edit wheel, a pencil and, for two of them, Collage', open[0] === 'openWheel' && json(open[2]) === json([...EDIT, ...COLLAGE, ...STACK]) && open[3] === null && json(open[4]) === json({ wheel: 'open', switchable: true }), json(open));
flow.onOpen(['C:\\a.jpg', 'C:\\b.PNG'], false, 'open');
[open] = take();
expect('Shift on pictures Compress takes shows it as well', json(open[2]) === json([...EDIT, ...COLLAGE, ...COMPRESS, ...STACK]) && json(open[4]) === json({ wheel: 'open', switchable: true }), json(open));
flow.onOpen(['C:\\a.gif'], false, 'open');
[open] = take();
expect('Shift on a GIF shows Compress and Stack', json(open[2]) === json([...COMPRESS, ...STACK]), json(open));
flow.onOpen(['C:\\a.jpg', 'C:\\b.pdf'], false, 'open');
[open] = take();
expect('Shift on a picture and a PDF shows the same two', json(open[2]) === json([...COMPRESS, ...STACK]), json(open));
flow.onOpen(['C:\\a.jpg', 'C:\\b.docx'], false, 'open');
expect('Shift on a picture and a document shows Stack alone', json(take()[0][2]) === json(STACK));

const nine = Array.from({ length: 9 }, (_, i) => `C:\\${i}.jpg`), offers = (files) => { flow.onOpen(files, false, 'open'); return take()[0][2].some(({ id }) => id === 'collage'); };
expect('Collage is for two to nine pictures', !offers(nine.slice(0, 1)) && offers(nine.slice(0, 2)) && offers(nine) && !offers([...nine, 'C:\\9.jpg']));
await flow.onDrop(nine.slice(0, 3), 'collage');
expect('dropped on it they are put together in the image editor, all at once', json(take()) === json([['openCollage', nine.slice(0, 3)]]));
await flow.onDrop(['C:\\a.jpg', 'C:\\b.docx'], 'collage');
await flow.onDrop(['C:\\a.jpg'], 'collage');
expect('a drop the wheel would not have offered it for does nothing', take().length === 0);

console.log('a wheel that cannot open');
{
  let stacked = false;
  const broken = createDropFlow({ conversion, log: () => {}, ...pictures, getWheel: () => ({ openWheel: async () => { throw new Error('no window'); } }), getJobs: () => ({ addInfo: () => {} }), openPdfs: () => {}, keysSupported: () => true, fromStack: () => stacked });
  const told = async (run) => { try { await run(); return ''; } catch (e) { return e.message; } };
  expect('whoever asked for the formats is told', await told(() => broken.onOpen(['C:\\a.pdf'])) === 'no window');
  expect('and for the tools', await told(() => broken.onOpen(['C:\\a.pdf'], false, 'open')) === 'no window');
  stacked = true;
  await broken.onOpen(['C:\\a.docx'], false, 'open');
  expect('and whoever turned to a wheel that was not up yet', await told(() => broken.onSwitch('convert')) === 'no window');
}

console.log('turning the wheel');
flow.onOpen(['C:\\a.pdf'], false, 'open'); take();
flow.onSwitch('convert');
let [turn] = take();
expect('Ctrl turns it into the conversion wheel for the same files', turn[0] === 'switchWheel' && json(turn[1]) === json(targets) && json(turn[2]) === json({ wheel: 'convert', switchable: true }), json(turn));
flow.onSwitch('open');
[turn] = take();
expect('and Shift back', turn[0] === 'switchWheel' && json(turn[1]) === json([...OPEN, ...COMPRESS, ...STACK]) && json(turn[2]) === json({ wheel: 'open', switchable: true }), json(turn));
flow.onOpen(['C:\\a.zzz'], false, 'open'); take();
flow.onSwitch('convert');
expect('with nothing to convert to the wheel stays and the reason is shown', json(take()) === json([['addInfo', { title: 'nothing for 1' }]]));
flow.onOpen(['C:\\a.docx']); take();
flow.onSwitch('open');
[turn] = take();
expect('Shift turns the wheel of a document into Stack', turn[0] === 'switchWheel' && json(turn[1]) === json(STACK), json(turn));
flow.onPage('convert');
expect('the key of the other wheel does not turn its page', take().length === 0);
flow.onPage('open');
expect('but its own does', json(take()) === json([['nextPage']]));
flow.onOpen(['C:\\a.pdf', 'C:\\b.docx']); take();
flow.onSwitch('open');
expect('a mix too', json(take()[0][1]) === json(STACK));
ownDrag = true;
flow.onOpen(['C:\\a.docx'], false, 'open'); take();
flow.onSwitch('convert');
[turn] = take();
expect('Ctrl after a Shift that showed nothing opens the conversion wheel', turn[0] === 'openWheel' && json(turn[2]) === json(targets) && json(turn[4]) === json({ wheel: 'convert', switchable: false }), json(turn));
flow.onSwitch('convert');
expect('and Ctrl after that turns its page', json(take()) === json([['nextPage']]));
flow.onSwitch('open');
expect('and Shift then does nothing', take().length === 0);
ownDrag = false;

flow.onOpen(['C:\\a.jpg'], false, 'open'); take();
flow.onSwitch('convert');
[turn] = take();
expect('Ctrl turns the Edit wheel into the conversion wheel', turn[0] === 'switchWheel' && json(turn[1]) === json(targets) && json(turn[2]) === json({ wheel: 'convert', switchable: true }), json(turn));
flow.onSwitch('open');
[turn] = take();
expect('and Shift turns it back', turn[0] === 'switchWheel' && json(turn[1]) === json([...EDIT, ...COMPRESS, ...STACK]) && json(turn[2]) === json({ wheel: 'open', switchable: true }), json(turn));

console.log('nothing to convert to, but a tool');
formats = [];
flow.onOpen(['C:\\a.pdf'], false, 'open');
[open] = take();
expect('Shift shows the tools with no pill, because Ctrl would only say there is nothing', json(open[2]) === json([...OPEN, ...COMPRESS, ...STACK]) && json(open[4]) === json({ wheel: 'open', switchable: false }), json(open));
flow.onOpen(['C:\\a.pdf']);
expect('Ctrl first shows no wheel and says why', json(take()) === json([['addInfo', { title: 'nothing for 1' }]]));
flow.onSwitch('open');
[turn] = take();
expect('and Shift after it opens the tools wheel, which was sent to a hidden wheel before', turn[0] === 'openWheel' && json(turn[2]) === json([...OPEN, ...COMPRESS, ...STACK]) && json(turn[4]) === json({ wheel: 'open', switchable: false }), json(turn));
formats = ['pdf', 'docx'];

console.log('dropping');
await flow.onDrop(['C:\\a.pdf', 'C:\\b.PDF'], 'open');
expect('PDFs dropped on Open are opened, and are not converted', json(take()) === json([['openPdfs', ['C:\\a.pdf', 'C:\\b.PDF']]]));
await flow.onDrop(['C:\\a.pdf', 'C:\\b.docx', 'C:\\Windows'], 'open');
expect('of a mix only the PDFs are opened', json(take()) === json([['openPdfs', ['C:\\a.pdf']]]));
await flow.onDrop(['C:\\b.docx'], 'open');
expect('files that are not PDFs open nothing', json(take()) === '[]');
await flow.onDrop(['C:\\a.jpg', 'C:\\b.JPEG'], 'edit');
expect('pictures dropped on Edit are opened in the editor, and are not converted', json(take()) === json([['openImages', ['C:\\a.jpg', 'C:\\b.JPEG']]]));
await flow.onDrop(['C:\\a.jpg', 'C:\\b.docx', 'C:\\Windows'], 'edit');
expect('of a mix only the pictures are opened', json(take()) === json([['openImages', ['C:\\a.jpg']]]));
await flow.onDrop(['C:\\b.docx'], 'edit');
expect('files that are not pictures open nothing', json(take()) === '[]');
const FORENSIC = [{ id: 'forensic', label: 'Forensic', icon: 'fingerprint' }];
const tools = (...files) => { flow.onOpen(files, false, 'open'); return json(take()[0]?.[2]); };
expect('Forensic is not on the wheel until it is put there', tools('C:\\a.jpg') === json([...EDIT, ...COMPRESS, ...STACK]));
wheels = { tools: { on: ['open', 'edit', 'collage', 'forensic', 'compress', 'stack'], off: [] } };
expect('put between Collage and Compress it stands there on the next wheel', tools('C:\\a.jpg', 'C:\\b.png') === json([...EDIT, ...COLLAGE, ...FORENSIC, ...COMPRESS, ...STACK]));
expect('and is offered only when every file is a picture it takes', !tools('C:\\a.jpg', 'C:\\b.pdf').includes('forensic') && !tools('C:\\a.pdf').includes('forensic'));
expect('an animation that Edit does not take can still be examined', tools('C:\\a.gif') === json([...FORENSIC, ...COMPRESS, ...STACK]));
await flow.onDrop(['C:\\a.jpg', 'C:\\b.docx', 'C:\\c.png'], 'forensic');
expect('pictures dropped on it are examined, and nothing is converted', json(take()) === json([['examine', ['C:\\a.jpg', 'C:\\c.png']]]));
wheels = { tools: { on: ['stack', 'compress'], off: ['forensic', 'edit'] } };
expect('the tools stand as the user put them, without the hidden ones, and one that is new comes last', tools('C:\\a.jpg', 'C:\\b.png') === json([...STACK, ...COMPRESS, ...COLLAGE]));
wheels = { tools: { on: ['open', 'edit', 'collage', 'compress'], off: ['stack', 'forensic'] } };
expect('files that fit only a hidden tool still get it, and never an empty wheel', tools('C:\\a.exe') === json(STACK));
const shipped = formats;
formats = ['pdf', 'txt', 'md'];
wheels = { docx: { on: ['txt', 'pdf'], off: ['md'] }, png: { on: ['md'], off: [] } };
const offered = (...files) => { flow.onOpen(files); return take()[0][2].map(({ id }) => id).join(); };
expect('a file gets its formats in the order of its type, without the hidden ones', offered('C:\\a.docx') === 'txt,pdf', offered('C:\\a.docx'));
expect('several files go by the first one', offered('C:\\a.docx', 'C:\\b.png') === 'txt,pdf' && offered('C:\\b.png', 'C:\\a.docx') === 'md,pdf,txt');
flow.onOpen(['C:\\a.docx'], false, 'open');
flow.onSwitch('convert');
expect('and so it is when the tools turn into the formats', take().at(-1)[1].map(({ id }) => id).join() === 'txt,pdf');
wheels = { docx: { on: ['gone'], off: formats } };
expect('a file that fits only hidden formats gets those, and never an empty wheel', offered('C:\\a.docx') === formats.join(), offered('C:\\a.docx'));
formats = shipped;
wheels = {};
fileTools = false;
flow.onOpen(['C:\\a.pdf'], false, 'open');
expect('with the tools off, Shift opens nothing', !take().length);
flow.onSwitch('convert');
[open] = take();
expect('Ctrl then opens the formats, without naming Shift', open[0] === 'openWheel' && json(open[2]) === json(targets) && json(open[4]) === json({ wheel: 'convert', switchable: false }), json(open));
flow.onSwitch('open');
expect('and Shift does not turn them into the tools', !take().length);
fileTools = true;
flow.onSwitch('open');
expect('on again, it does at once', take()[0]?.[0] === 'switchWheel');
await flow.onDrop(['C:\\a.jpg', 'C:\\b.docx', 'C:\\Photos'], 'stack');
expect('files and folders dropped on Stack are put on it, and nothing is converted', json(take()) === json([['putOnStack', ['C:\\a.jpg', 'C:\\b.docx', 'C:\\Photos']]]));
const compressing = (...files) => json(files.map((f) => ['addConversion', f, 'compress', 'Compress']));
let probes = 0;
conversion.probeLocked = async (file) => { probes++; return locks[file] || null; };
locks['C:\\locked.pdf'] = 'needed';
flow.onOpen(['C:\\a.jpg', 'C:\\b.pdf'], false, 'open'); take();
const held = await flow.onDrop(['C:\\a.jpg', 'C:\\b.pdf', 'C:\\locked.pdf'], 'compress');
expect('files dropped on Compress that open as they are each start a job, with the word Compress', json(take()) === compressing('C:\\a.jpg', 'C:\\b.pdf'));
expect('only the PDFs are checked for a password, and the protected one is held back with a card whose button says Compress', probes === 2 && held.length === 1 && held[0].kind === 'needed' && held[0].verb === 'Compress' && held[0].name === 'locked.pdf', json(held));
passwords['C:\\locked.pdf'] = 'pw';
expect('a wrong password starts nothing', (await flow.onUnlock({ token: held[0].token, password: 'no', all: false })).state === 'wrong' && calls.length === 0);
const unlocked = await flow.onUnlock({ token: held[0].token, password: 'pw', all: false });
const [started] = take();
expect('the right one starts the compress job with that password', unlocked.state === 'ok' && json(started.slice(0, 4)) === json(['addConversion', 'C:\\locked.pdf', 'compress', 'Compress']) && started[4].toString() === 'pw', json([unlocked, started]));
for (const [what, paths] of [['one Compress does not take', ['C:\\a.jpg', 'C:\\b.docx']], ['a path that is not a string', ['C:\\a.jpg', 5]], ['a relative path', ['a.jpg']], ['an empty list', []], ['no list', null], ['a string', 'C:\\a.jpg']]) {
  await flow.onDrop(paths, 'compress');
  expect(`a drop with ${what} starts nothing`, calls.length === 0, json(calls));
}
flow.onOpen(['C:\\a.jpg']); take();
await flow.onDrop(['C:\\a.jpg'], 'compress');
expect('a drop on Compress while the conversion wheel is showing starts nothing', calls.length === 0, json(calls));
flow.onOpen(['C:\\a.jpg'], true); take();
await flow.onDrop(['C:\\a.jpg'], 'compress');
expect('and so does one after the right-click menu opened a wheel', calls.length === 0, json(calls));
await flow.onDrop(['C:\\a.docx', 'C:\\b.docx'], 'pdf');
expect('a drop on a format still makes one job for each file', json(take()) === json([['addConversion', 'C:\\a.docx', 'pdf', 'PDF'], ['addConversion', 'C:\\b.docx', 'pdf', 'PDF']]));
await flow.onDrop(['C:\\a.docx'], 'epub');
expect('and a format that is not offered is still refused', take().length === 1 && calls.length === 0);

console.log('protected files');
const sent = [];
const jobs = { addInfo: record('addInfo'), addConversion: (file, to, label, password) => { sent.push([file, to, label, password?.toString()]); } };
const wheelState = { asking: false, openWheel: (...args) => calls.push(['openWheel', args[0].name]) };
const lockFlow = createDropFlow({ conversion, log: () => {}, ...pictures, getWheel: () => wheelState, getJobs: () => jobs, openPdfs: () => {}, keysSupported: () => true });
const A = 'C:\\locked-a.docx', B = 'C:\\locked-b.docx', C = 'C:\\locked-c.docx', PLAIN = 'C:\\plain.docx', ODF = 'C:\\locked.odt';
Object.assign(locks, { [A]: 'needed', [B]: 'needed', [C]: 'needed', [ODF]: 'unsupported' });
Object.assign(passwords, { [A]: 'one', [B]: 'one', [C]: 'other' });

let asked = await lockFlow.onDrop([PLAIN, A, B], 'pdf');
expect('the file that is not protected converts at once, the protected ones are handed to the wheel', json(sent) === json([[PLAIN, 'pdf', 'PDF', undefined]]) && asked.length === 2, json(sent));
expect('each is described by a token, its kind, a short name and its format', asked.every((a) => /^[0-9a-f]{32}$/.test(a.token) && a.kind === 'needed' && a.ext === 'docx' && a.group === 'doc' && a.verb === 'Convert') && asked[0].token !== asked[1].token && asked[0].name === 'locked-a.docx', json(asked));
sent.length = 0;

let result = await lockFlow.onUnlock({ token: asked[0].token, password: 'nope', all: false });
expect('a wrong password starts nothing and says so', result.state === 'wrong' && sent.length === 0, json(result));
result = await lockFlow.onUnlock({ token: asked[0].token, password: '', all: false });
expect('an empty password is simply wrong', result.state === 'wrong' && sent.length === 0, json(result));
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: false });
expect('the right one starts the job with that password', result.state === 'ok' && json(result.done) === json([asked[0].token]) && !result.mismatch && json(sent) === json([[A, 'pdf', 'PDF', 'one']]), json([result, sent]));
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: false });
expect('a file that has opened is not asked about again', result.state === 'closed' && sent.length === 1, json(result));
sent.length = 0;

asked = await lockFlow.onDrop([A, B, C], 'pdf');
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: true });
expect('with "same for all" the password is tried on the rest and opens those it fits', result.state === 'ok' && json(result.done) === json([asked[0].token, asked[1].token]) && result.mismatch === true && json(sent.map((s) => s[0])) === json([A, B]) && sent.every((s) => s[3] === 'one'), json([result, sent]));
sent.length = 0;
result = await lockFlow.onUnlock({ token: asked[2].token, password: 'other', all: true });
expect('the one it did not fit takes its own, and then nothing is left', result.state === 'ok' && result.mismatch === false && json(sent) === json([[C, 'pdf', 'PDF', 'other']]), json([result, sent]));
sent.length = 0;

asked = await lockFlow.onDrop([ODF, A], 'pdf');
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'anything', all: false });
expect('a protection that is not supported is not given passwords', asked[0].kind === 'unsupported' && result.state === 'closed' && sent.length === 0, json([asked, result]));

passwords[A] = Object.assign(new Error("Archive passwords can't have accented or non-Latin characters"), { kind: 'ascii' });
asked = await lockFlow.onDrop([A], 'pdf');
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'p\u00e4ssw\u00f6rd', all: false });
expect('a password the engine cannot take is wrong, with the reason', result.state === 'wrong' && /accented/.test(result.message), json(result));
passwords[A] = new Error('This file is damaged');
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'x', all: false });
expect('a file that cannot be opened at all is reported, and dropped from the list', result.state === 'cannot' && result.token === asked[0].token && result.message === 'This file is damaged', json(result));
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'x', all: false });
expect('and not asked about again', result.state === 'closed', json(result));
passwords[A] = 'one';

asked = await lockFlow.onDrop([A], 'pdf');
lockFlow.onUnlockEnd();
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: false });
expect('a card that was closed gets nothing started', result.state === 'closed' && sent.length === 0, json(result));
asked = await lockFlow.onDrop([A], 'pdf');
const pending = lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: false });
lockFlow.onUnlockEnd();
result = await pending;
expect('and neither does one closed while the password was being checked', result.state === 'closed' && sent.length === 0, json(result));
asked = await lockFlow.onDrop([A], 'pdf');
await lockFlow.onDrop([PLAIN], 'pdf');
result = await lockFlow.onUnlock({ token: asked[0].token, password: 'one', all: false });
expect('a new drop replaces the files that were waiting', result.state === 'closed', json(result));

console.log('a new wheel while the card is open');
take();
await lockFlow.onDrop([A], 'pdf');
wheelState.asking = true;
await lockFlow.onOpen([B], false, 'convert');
expect('Ctrl on a file that needs a password opens the wheel too, which takes the card away', take()[0][0] === 'openWheel');
await lockFlow.onOpen([PLAIN], false, 'convert');
expect('and on one that does not', take()[0][0] === 'openWheel');
await lockFlow.onOpen([B], false, 'open');
expect('so does Shift, for Stack', take()[0][0] === 'openWheel');
await lockFlow.onOpen([B], true, 'convert');
expect('and so does a pick from the right-click menu', take()[0][0] === 'openWheel');
wheelState.asking = false;
lockFlow.onUnlockEnd();

console.log('a card nobody used');
{
  const infos = [];
  const quiet = createDropFlow({ conversion, log: () => {}, ...pictures, getWheel: () => wheelState, getJobs: () => ({ addInfo: (m) => infos.push(m), addConversion: () => {} }), openPdfs: () => {}, keysSupported: () => true });
  quiet.onExpire();
  expect('with nothing waiting there is nothing to say', infos.length === 0);
  await quiet.onDrop([A], 'pdf');
  quiet.onExpire();
  expect('a card with one file closing on its own says which file was left alone', json(infos) === json([{ title: 'Password prompt closed', detail: 'locked-a.docx was left alone.' }]), json(infos));
  infos.length = 0;
  await quiet.onDrop([A, B, C], 'pdf');
  quiet.onExpire();
  expect('and with several, how many', infos[0]?.detail === '3 files was left alone.', json(infos));
}

finish();
})();
