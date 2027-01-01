// SPDX-License-Identifier: AGPL-3.0-or-later
// Every IPC module is registered against a fake ipcMain, and the channels the preloads use are compared with the channels that got
// a handler: no page can ask for something nobody answers, and nobody listens for a message no page sends.
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const unlockRequests = [];
const drops = [];
const picks = [];
const cards = [];
const fromWheel = [];
const revealed = [];
const sized = [];
const fromSettings = (sender) => sender === 'the settings page';
const registered = { handle: new Set(), on: new Set(), once: new Set() };
const handlers = {};
const ipcMain = Object.fromEntries(['handle', 'on', 'once'].map((kind) => [kind, (channel, fn) => { registered[kind].add(channel); handlers[channel] = fn; }]));
const noop = () => {};
const fakeElectron = {
  ipcMain, dialog: {}, clipboard: {}, shell: {}, screen: {}, BrowserWindow: class {}, app: {},
};
const realLoad = Module._load;
const steps = [];
const fakeInstall = { download: async () => { steps.push('download'); return 'Pomelo-Setup-x64.exe'; }, launch: () => steps.push('launch') };
Module._load = (request, parent, ...rest) => {
  if (request === 'electron') return fakeElectron;
  if (request === './install' && parent?.filename.endsWith('updates.ipc.js')) return fakeInstall;
  return realLoad(request, parent, ...rest);
};

const features = path.join(__dirname, '..', '..', '..', 'src', 'features');
const quiet = { log: noop, sendToSettings: noop };

console.log('registering the IPC modules');
require(path.join(features, 'gesture', 'wheel.ipc')).registerWheelIpc({ onLog: (msg) => fromWheel.push(msg), onReady: () => fromWheel.push('ready'), onDrop: (paths, targetId) => drops.push([paths, targetId]), onPick: (targetId) => picks.push(targetId), onCancel: () => fromWheel.push('cancel'), onUnlock: (request) => { unlockRequests.push(request); return { state: 'ok' }; }, onCard: (rect) => cards.push(rect), isWheel: (sender) => sender === 'the wheel page' });
require(path.join(features, 'jobs', 'toast.ipc')).registerToastIpc({ onReady: noop, onReveal: (id) => revealed.push(id), onRemove: noop, onCancel: noop, onClick: noop, onSize: (...size) => sized.push(size.join()), allowed: (sender) => sender === 'the toast page' });
const stored = [];
require(path.join(features, 'settings', 'settings.ipc')).registerSettingsIpc({ store: { get: () => ({}), set: (patch) => stored.push(patch) }, getState: noop, getWheels: noop, onChange: noop, logPath: noop, describe: noop, history: noop, allowed: fromSettings });
const served = [];
const unlocked = [];
const focused = [];
const docks = [];
const opened = [];
const copied = [];
const views = [];
const closed = [];
const dropped = [];
const revisions = [];
require(path.join(features, 'pdf-workspace', 'workspace.ipc')).registerWorkspaceIpc({
  documents: { read: (...args) => { served.push(args); return 'bytes'; }, unlock: (...args) => { unlocked.push(args); } }, state: () => ({ documents: [] }), closeDocument: (token) => closed.push(token), openDropped: (paths) => dropped.push(paths),
  putRevision: (...args) => { revisions.push(['put', ...args]); return { info: {} }; }, apply: (...args) => { revisions.push(['apply', ...args]); return { info: {} }; }, undo: (token) => revisions.push(['undo', token]), redo: (token) => revisions.push(['redo', token]), save: (token) => revisions.push(['save', token]),
  saveAs: (token) => revisions.push(['save-as', token]), convertTargets: (token) => revisions.push(['convert-targets', token]), convert: (...args) => revisions.push(['convert', ...args]), reload: (token) => revisions.push(['reload', token]), closeWindow: () => revisions.push(['close-window']),
  properties: (token) => revisions.push(['properties', token]), details: (token) => revisions.push(['details', token]), rename: (...args) => revisions.push(['rename', ...args]), showInFolder: (token) => revisions.push(['show', token]),
  engine: () => { revisions.push(['engine']); return true; }, installEngine: () => { revisions.push(['install-engine']); return { ok: true }; },
  chooseSources: (kind) => revisions.push(['choose-sources', kind]), dropSources: (paths) => revisions.push(['drop-sources', paths]), unlockSource: (...args) => revisions.push(['unlock-source', ...args]), extract: (...args) => revisions.push(['extract', ...args]),
  setFocus: (on) => focused.push(on), setDock: (side) => docks.push(side), setView: (patch) => views.push(patch), signatures: () => revisions.push(['signatures']), saveSignature: (record) => revisions.push(['save-signature', record]), forgetSignature: (id) => revisions.push(['forget-signature', id]), orderSignatures: (ids) => revisions.push(['order-signatures', ids]), defaultSignature: (id) => revisions.push(['default-signature', id]), setUnsaved: (on) => revisions.push(['unsaved', on]), checkLink: (url) => (url === 'https://ok.test/' ? url : null), openLink: (url) => opened.push(url), copyLink: (url) => copied.push(url), copyLinks: (urls) => { copied.push(urls); return urls.length; }, timings: (times) => revisions.push(['timings', times]), tabMoved: (...numbers) => revisions.push(['tab-moved', ...numbers]), isWorkspace:(sender) => sender === 'the workspace page',
});
const imaged = [];
require(path.join(features, 'image-editor', 'editor.ipc')).registerEditorIpc({
  images: { pixels: (...args) => { imaged.push(['pixels', ...args]); return 'bytes'; }, pixelsDone: (token) => imaged.push(['pixels-done', token]) },
  state: () => ({ images: [] }), closeImage: (token) => imaged.push(['close', token]), openDropped: (paths) => imaged.push(['drop', paths]), addImages: () => imaged.push(['add-images']), showInFolder: (token) => imaged.push(['show', token]),
  reader: { read: (...args) => imaged.push(['read-text', ...args]), copy: (text) => imaged.push(['copy-text', text]), open: (url) => imaged.push(['open-link', url]) }, cutter: { find: (...args) => imaged.push(['cut-out', ...args]), stop: (token) => imaged.push(['stop-cut-out', token]) }, installFor: () => imaged.push(['cut-out', 'token', new Uint8Array(4)], ['stop-cut-out', 'token'], ['install-engine']),
  setView: (patch) => imaged.push(['view', patch]), setFullScreen: (on) => imaged.push(['full-screen', on]), closeWindow: () => imaged.push(['close-window']), timings: (times) => imaged.push(['timings', times]), isEditor:(sender) => sender === 'the editor page',
});
const examined = [];
const examine = (name) => (...args) => { examined.push([name, ...args]); };
require(path.join(features, 'image-forensics', 'forensics.ipc')).registerForensicsIpc({
  ...Object.fromEntries(['state', 'file', 'details', 'carried', 'pixels', 'piece', 'done', 'save', 'close', 'openDropped', 'openDialog', 'copy', 'timings', 'took'].map((name) => [name, examine(name)])), isForensics: (sender) => sender === 'the forensic page',
});
const stacked = [];
const did = (name) => (...args) => { stacked.push([name, ...args]); };
const windowOf = (page, names) => ({ win: { webContents: page }, ...Object.fromEntries(names.map((name) => [name, did(name)])) });
const { registerStackIpc, registerLookIpc } = require(path.join(features, 'stack', 'stack.ipc'));
registerStackIpc({ stack: { remove: did('remove') }, pile: windowOf('the stack page', ['onReady', 'open', 'fold', 'pin', 'empty', 'hold', 'move', 'letGo', 'press', 'drag', 'picture']), look: did('look'), add: did('add'), addPicture: did('addPicture') });
const { registerPlayerIpc, registerCarryIpc } = require(path.join(features, 'player', 'player.ipc'));
const played = [];
const playerDid = (name) => (...args) => { played.push([name, ...args].join(' ')); };
registerPlayerIpc({ ...Object.fromEntries(['onReady', 'open', 'fold', 'hold', 'move', 'letGo', 'drawn', 'sleep', 'ask', 'listen'].map((name) => [name, playerDid(name)])), playing: { pick: playerDid('pick') }, carry: { near: playerDid('near') }, win: { webContents: 'the player page' } });
registerCarryIpc({ ...Object.fromEntries(['begun', 'onShown', 'left', 'landed'].map((name) => [name, playerDid(name)])), win: { webContents: 'the page in the hand' } });
registerLookIpc(windowOf('the look page', ['onReady', 'step', 'act', 'leave', 'picture', 'text', 'read']));
require(path.join(features, 'engine-setup', 'engine-setup.ipc')).registerEngineSetupIpc({ installer: {}, getEngines: noop, allowed: fromSettings, ...quiet });
require(path.join(features, 'updates', 'updates.ipc')).registerUpdatesIpc({ current: '0.0.0', autoCheck: {}, onChecked: noop, isPackaged: false, execPath: '', downloader: {}, stopForUpdate: noop, exit: noop, allowed: fromSettings, ...quiet });
require(path.join(features, 'uninstall', 'uninstall.ipc')).registerUninstallIpc({ installer: {}, getWindow: noop, setLoginItem: noop, isPackaged: false, execPath: '', quit: noop, allowed: fromSettings, log: noop });
Module._load = realLoad;

// A page can clear the output folder but never set one: only the folder dialog stores a path.
const settingsPage = { sender: 'the settings page' };
handlers['settings:set'](settingsPage, { theme: 'dark', outputDir: 'C:/somewhere' });
handlers['settings:set'](settingsPage, { outputDir: '' });
expect('a page cannot choose the output folder, only clear it', stored[0].outputDir === undefined && stored[0].theme === 'dark' && stored[1].outputDir === '', JSON.stringify(stored));
handlers['settings:set'](settingsPage, { enabled: 'yes', theme: 'neon', autoUpdate: true, lastUpdateCheck: 1, constructor: true, toString: true });
handlers['settings:set'](settingsPage, null);
expect('a page can set only its own settings, and only to values they can hold', JSON.stringify(stored.slice(2)) === '[{"autoUpdate":true},{}]', JSON.stringify(stored.slice(2)));
for (const level of [4, 0, 6, 2.5, '3', null]) handlers['settings:set'](settingsPage, { compressImageLevel: level, compressPdfLevel: level, compressAudioLevel: level, compressVideoLevel: level });
expect('the Compress level is kept only as a whole number from 1 to 5', JSON.stringify(stored.slice(4)) === '[{"compressImageLevel":4,"compressPdfLevel":4,"compressAudioLevel":4,"compressVideoLevel":4},{},{},{},{},{}]', JSON.stringify(stored.slice(4)));

const wheels = { tools: { on: ['stack', 'open'], off: ['edit'] } };
handlers['settings:set'](settingsPage, { wheels, forensicsView: { window: null } });
handlers['settings:set'](settingsPage, { wheels: { tools: { on: ['../stack'], off: [] } } });
expect('the wheels can be arranged, and only with plain ids', JSON.stringify(stored.slice(10)) === JSON.stringify([{ wheels }, {}]), JSON.stringify(stored.slice(10)));

// Only the workspace window's own page may ask for a document's bytes.
const refused = (call) => { try { call(); return false; } catch { return true; } };
expect('another page is refused the document state, the bytes and the password', refused(() => handlers['pdfws:state']({ sender: 'another page' })) && refused(() => handlers['pdfws:read']({ sender: 'another page' }, 'token', 0, 10))
  && refused(() => handlers['pdfws:unlock']({ sender: 'another page' }, 'token', 'secret')) && served.length === 0 && unlocked.length === 0);
expect('the workspace page is answered', handlers['pdfws:read']({ sender: 'the workspace page' }, 'token', 0, 10) === 'bytes' && JSON.stringify(served) === '[["token",0,10]]' && handlers['pdfws:state']({ sender: 'the workspace page' }).documents.length === 0);
handlers['pdfws:unlock']({ sender: 'the workspace page' }, 'token', 'secret');
expect('the workspace page can give the password of its document', JSON.stringify(unlocked) === '[["token","secret"]]');

// Only the workspace window's own page may close a tab or hand over a drop.
expect('another page cannot close a document or open files, the workspace page can', refused(() => handlers['pdfws:close']({ sender: 'another page' }, 'token')) && refused(() => handlers['pdfws:drop']({ sender: 'another page' }, ['C:/a.pdf'])) && closed.length === 0 && dropped.length === 0
  && (handlers['pdfws:close']({ sender: 'the workspace page' }, 'token'), handlers['pdfws:drop']({ sender: 'the workspace page' }, ['C:/a.pdf']), JSON.stringify(closed) === '["token"]' && JSON.stringify(dropped) === '[["C:/a.pdf"]]'), JSON.stringify([closed, dropped]));

// Only the workspace window's own page may move the dock; the value is checked where the setting is kept.
expect('another page cannot move the dock, the workspace page can', refused(() => handlers['pdfws:dock']({ sender: 'another page' }, 'left')) && docks.length === 0 && (handlers['pdfws:dock']({ sender: 'the workspace page' }, 'left'), JSON.stringify(docks) === '["left"]'));

// Only the workspace window's own page may ask for full screen, and only with a plain true or false.
expect('another page cannot change full screen', refused(() => handlers['pdfws:focus']({ sender: 'another page' }, true)) && focused.length === 0);
for (const on of [true, false, 'yes', 1, undefined]) handlers['pdfws:focus']({ sender: 'the workspace page' }, on);
expect('the workspace page can enter and leave full screen, and anything but true leaves it', JSON.stringify(focused) === '[true,false,false,false,false]', JSON.stringify(focused));

// Only the workspace window's own page may ask about or open a link; what is checked and opened is decided by the functions it is given.
expect('another page cannot change the remembered view, the workspace page can', refused(() => handlers['pdfws:view']({ sender: 'another page' }, { zoom: 1 })) && views.length === 0 && (handlers['pdfws:view']({ sender: 'the workspace page' }, { zoom: 1 }), JSON.stringify(views) === '[{"zoom":1}]'));
expect('another page can neither check, open nor copy a link', refused(() => handlers['pdfws:check-link']({ sender: 'another page' }, 'https://ok.test/')) && refused(() => handlers['pdfws:open-link']({ sender: 'another page' }, 'https://ok.test/'))
  && refused(() => handlers['pdfws:copy-link']({ sender: 'another page' }, 'https://ok.test/')) && opened.length === 0 && copied.length === 0);
handlers['pdfws:copy-link']({ sender: 'the workspace page' }, 'https://ok.test/');
handlers['pdfws:open-link']({ sender: 'the workspace page' }, 'https://ok.test/');
expect('the workspace page can check a link and open one', handlers['pdfws:check-link']({ sender: 'the workspace page' }, 'https://ok.test/') === 'https://ok.test/' && handlers['pdfws:check-link']({ sender: 'the workspace page' }, 'file:///x') === null && JSON.stringify(opened) === '["https://ok.test/"]' && JSON.stringify(copied) === '["https://ok.test/"]');
expect('another page cannot copy a list of links, the workspace page can', refused(() => handlers['pdfws:copy-links']({ sender: 'another page' }, ['https://ok.test/'])) && copied.length === 1 && handlers['pdfws:copy-links']({ sender: 'the workspace page' }, ['a', 'b']) === 2 && JSON.stringify(copied.at(-1)) === '["a","b"]');

// Only the workspace window's own page may change a document's revisions, save it or close the window.
const revisionCalls = [['put-revision', 'token', new Uint8Array(4)], ['apply', 'token', [{ op: 'pages.delete', pages: [1] }]], ['undo', 'token'], ['redo', 'token'], ['save', 'token'], ['save-as', 'token'], ['convert-targets', 'token'], ['convert', 'token', 'docx'], ['reload', 'token'], ['close-window'], ['properties', 'token'], ['details', 'token'], ['rename', 'token', 'New name'], ['show', 'token'], ['engine'], ['install-engine'], ['choose-sources', 'pdf'], ['drop-sources', ['C:/a.pdf']], ['unlock-source', 'id', 'secret'], ['extract', 'token', [1, 2]], ['signatures'], ['save-signature', { png: 'iVBORw0KGgo=' }], ['forget-signature', 'id'], ['order-signatures', ['id']], ['default-signature', 'id'], ['unsaved', true], ['timings', { page: 1 }], ['tab-moved', 300, 17, 3]];
expect('another page cannot put a revision, ask for a change, step through them, save, ask what a document converts to or convert it, reload, close the window, ask about a document, rename it, show it, ask about the PDF engine, install it, choose or drop files to insert, give a password for one, extract pages or touch the signatures kept for next time', revisionCalls.every(([channel, ...args]) => refused(() => handlers[`pdfws:${channel}`]({ sender: 'another page' }, ...args))) && revisions.length === 0);
for (const [channel, ...args] of revisionCalls) handlers[`pdfws:${channel}`]({ sender: 'the workspace page' }, ...args);
expect('the workspace page can', JSON.stringify(revisions.map((r) => r[0])) === '["put","apply","undo","redo","save","save-as","convert-targets","convert","reload","close-window","properties","details","rename","show","engine","install-engine","choose-sources","drop-sources","unlock-source","extract","signatures","save-signature","forget-signature","order-signatures","default-signature","unsaved","timings","tab-moved"]' && revisions[0][1] === 'token' && revisions[0][2].length === 4, JSON.stringify(revisions));

// Only the image editor's own page may ask for a picture's pixels or change its window.
const editorCalls = [['state'], ['pixels', 'token', 0, 4], ['pixels-done', 'token'], ['close', 'token'], ['drop', ['C:/a.png']], ['add-images'], ['show', 'token'], ['read-text', 'token', new Uint8Array(4)], ['copy-text', 'Hello'], ['open-link', 'https://ok.test/'], ['install-engine'], ['view', { panel: true }], ['full-screen', true], ['close-window'], ['timings', { page: 1 }]];
expect('another page cannot ask the editor for anything', editorCalls.every(([channel, ...args]) => refused(() => handlers[`imged:${channel}`]({ sender: 'another page' }, ...args))) && imaged.length === 0);
for (const [channel, ...args] of editorCalls) handlers[`imged:${channel}`]({ sender: 'the editor page' }, ...args);
handlers['imged:full-screen']({ sender: 'the editor page' }, 'yes');
expect('the editor page can, and full screen is only ever on or off', JSON.stringify(imaged.map((c) => c[0])) === '["pixels","pixels-done","close","drop","add-images","show","read-text","copy-text","open-link","cut-out","stop-cut-out","install-engine","view","full-screen","close-window","timings","full-screen"]' && imaged.at(-1)[1] === false && imaged[0][1] === 'token', JSON.stringify(imaged));

// Only the Forensic window's own page may ask for the checks and the bytes of a picture.
const forensicCalls = [['state'], ['file', 'token'], ['details', 'token'], ['carried', 'token'], ['pixels', 'token', 'yes'], ['piece', 'token', 'bytes', 0, 4], ['done', 'token', 'bytes'], ['save', 'token', null], ['close', 'token'], ['drop', ['C:/a.png']], ['open'], ['copy', 'Hello'], ['timings', { page: 1 }], ['took', 'layout', 5, 100]];
expect('another page cannot ask the Forensic window for anything', forensicCalls.every(([channel, ...args]) => refused(() => handlers[`forensics:${channel}`]({ sender: 'another page' }, ...args))) && examined.length === 0);
for (const [channel, ...args] of forensicCalls) handlers[`forensics:${channel}`]({ sender: 'the forensic page' }, ...args);
expect('its own page can', JSON.stringify(examined.map((c) => c[0])) === '["state","file","details","carried","pixels","piece","done","save","close","openDropped","openDialog","copy","timings","took"]' && examined[5].length === 5 && examined[4][2] === false, JSON.stringify(examined));

// Only the stack's own page may add, take off or drag files, and only the large view steps through them.
const ask = (page, calls) => calls.map(([channel, ...args]) => refused(() => handlers[channel]({ sender: page }, ...args)));
const stackCalls = [['stack:ready'], ['stack:add', ['C:/a.png']], ['stack:add-picture', new Uint8Array(4)], ['stack:open'], ['stack:fold'], ['stack:pin'], ['stack:hold'], ['stack:move'], ['stack:let-go'], ['stack:clear'], ['stack:remove', 1], ['stack:press', 2], ['stack:look', 3], ['stack:drag', [1, '2', 3]], ['stack:picture', 4]];
const lookCalls = [['look:ready'], ['look:step', 1], ['look:act'], ['look:close'], ['look:picture', 1], ['look:text', 1], ['look:read', 1, 0, 9]];
for (const page of ['another page', 'the look page']) ask(page, stackCalls);
for (const page of ['another page', 'the stack page']) ask(page, lookCalls);
expect('another page cannot touch the stack or the large view, and neither can do the other\'s work', stacked.length === 0, JSON.stringify(stacked));
ask('the stack page', stackCalls);
ask('the look page', lookCalls);
expect('their own pages can, and only numbers name a file', stacked.length === stackCalls.length + lookCalls.length && JSON.stringify(stacked[13]) === '["drag",[1,3]]', JSON.stringify(stacked));
stacked.length = 0;
ask('the stack page', [['stack:add', 'C:/a.png'], ['stack:remove', 'C:/a.png'], ['stack:remove', -1], ['stack:press', {}], ['stack:look', 1.5], ['stack:drag', 'all'], ['stack:picture', '1']]);
ask('the look page', [['look:step', 5], ['look:step', 'C:/a.png'], ['look:picture', 'C:/a.png'], ['look:text', 'C:/a.png'], ['look:read', 'C:/a.png', 0, 9]]);
expect('anything else is dropped', stacked.length === 0, JSON.stringify(stacked));

const twelve = Array(12).fill('ff9a3c');
const playerCalls = [['player:ready'], ['player:open'], ['player:fold'], ['player:near', true], ['player:near'], ['player:hold', [36.2, 34, 28, 18]], ['player:move'], ['player:let-go'], ['player:drawn'], ['player:sleep', [28, 30, 24, 16], twelve], ['player:listen', true], ['player:pick', 2], ['player:mute', true], ['player:press', 'next'], ['player:press', 'shuffle'], ['player:press', 'repeat'], ['player:seek', 61.4], ['player:volume', 0.255]];
const carryCalls = [['carry:ready'], ['carry:shown'], ['carry:left'], ['carry:landed']];
ask('another page', [...playerCalls, ...carryCalls]);
ask('the player page', carryCalls);
ask('the page in the hand', playerCalls);
expect('another page cannot touch the player', played.length === 0, played.join());
ask('the player page', playerCalls);
expect('its own can', played.join() === `onReady,open,fold,near true,near false,hold 36.2,34,28,18,move,letGo,drawn,sleep 28,30,24,16 ${twelve},listen true,pick 2,ask mute 1,ask next,ask shuffle,ask repeat,ask seek 61,ask volume 26`, played.join());
played.length = 0;
ask('the page in the hand', carryCalls);
expect('nor the page in the hand more than its own part', played.join() === 'begun,onShown,left,landed', played.join());
played.length = 0;
ask('the player page', [['player:press', 'off'], ['player:press', 'volume 5'], ['player:press'], ['player:seek', -1], ['player:seek', '5'], ['player:seek', Infinity], ['player:volume', 2], ['player:volume', null], ['player:volume', '1'], ['player:volume', NaN], ['player:sleep'], ['player:hold'], ['player:hold', [36, 34, 28, '18']], ['player:hold', [36, 34, 28, 300]], ['player:hold', [36, NaN, 28, 18]], ['player:sleep', [28, 30, 24], twelve], ['player:sleep', [28, 30, 24, '16 off'], twelve], ['player:sleep', [28, 30, 24, 16], ['a b', ...twelve.slice(1)]], ['player:sleep', [28, 30, 24, 16], [...twelve, 'ffffff']]]);
expect('no other key, place, volume or tag gets through', played.length === 0, played.join());

// Only the wheel page may send a password, and only in the one shape the card uses.
const unlockBad = [['another page', { token: 't', password: 'p', all: false }], ['the wheel page', null], ['the wheel page', { token: 1, password: 'p', all: false }], ['the wheel page', { token: 't', password: 5, all: false }], ['the wheel page', { token: 't', password: 'p', all: 'yes' }]];
expect('the password channel refuses another page and anything but a token, a string and a flag', unlockBad.every(([sender, request]) => refused(() => handlers['wheel:unlock']({ sender }, request))) && unlockRequests.length === 0);
expect('and passes on a well-formed request without the extra fields it was given', handlers['wheel:unlock']({ sender: 'the wheel page' }, { token: 't', password: 'p', all: true, path: 'C:/x' }).state === 'ok' && JSON.stringify(unlockRequests) === '[{"token":"t","password":"p","all":true}]');

for (const sender of ['another page', 'the wheel page']) for (const [channel, ...args] of [['overlay:log', `from ${sender}`], ['overlay:ready'], ['wheel:cancel']]) handlers[channel]({ sender }, ...args);
expect('only the wheel page can write to the log, say that it is ready or close the wheel', fromWheel.join() === 'from the wheel page,ready,cancel', fromWheel.join());

// Only the wheel page may drop files on a segment or click one.
handlers['wheel:drop']({ sender: 'another page' }, { targetId: 'compress', paths: ['C:/a.jpg'] });
handlers['wheel:pick']({ sender: 'another page' }, 'compress');
expect('another page cannot drop files on the wheel or click a segment', drops.length === 0 && picks.length === 0, JSON.stringify([drops, picks]));
handlers['wheel:drop']({ sender: 'the wheel page' }, { targetId: 'compress', paths: ['C:/a.jpg'] });
handlers['wheel:drop']({ sender: 'the wheel page' }, null);
handlers['wheel:pick']({ sender: 'the wheel page' }, 'compress');
expect('the wheel page can, and a request with nothing in it passes on no paths', JSON.stringify(drops) === '[[["C:/a.jpg"],"compress"],[null,null]]' && JSON.stringify(picks) === '["compress"]', JSON.stringify([drops, picks]));

const box = { x: 20, y: 30, width: 336, height: 200 };
for (const [sender, rect] of [['another page', box], ['the wheel page', undefined], ['the wheel page', 'big'], ['the wheel page', { ...box, width: 'wide' }], ['the wheel page', { ...box, y: NaN }], ['the wheel page', { x: 1, y: 2 }]]) handlers['wheel:card']({ sender }, rect);
handlers['wheel:card']({ sender: 'the wheel page' }, { ...box, extra: 'x' });
handlers['wheel:card']({ sender: 'the wheel page' }, null);
// Settings, the updater and the toast answer their own windows only, so a PDF or any other page cannot reach them.
const before = stored.length;
expect('another page is refused the settings, the wheels, an engine install, the uninstaller and the updater', ['settings:get', 'settings:wheels', 'settings:set', 'engines:install', 'app:uninstall', 'updates:check', 'updates:install']
  .every((c) => refused(() => handlers[c]({ sender: 'another page' }, { theme: 'dark', wheels: {} }))) && stored.length === before);
handlers['toast:reveal']({ sender: 'another page' }, 'job1');
handlers['toast:reveal']({ sender: 'the toast page' }, 'job2');
for (const size of [[180, 56], [0, 56], ['180', 56], [180], [180, 5600], [NaN, 56], [18.5, 56]]) handlers['toast:size']({ sender: 'the toast page' }, ...size);
expect('and says how much room its cards take, in whole pixels', sized.join() === '180,56', sized.join());
expect('the toast reveals a card by its id, and only when the toast page asks', JSON.stringify(revealed) === '["job2"]', JSON.stringify(revealed));
expect('only the wheel page can say where the card is, as four numbers or as none, and nothing else is passed on', JSON.stringify(cards) === JSON.stringify([box, null]), JSON.stringify(cards));

// What each preload sends to the main process, with ipcRenderer invoke or send
const asked = new Set();
const listened = new Set();
for (const preload of fs.readdirSync(features).flatMap((dir) => ['preload.js', 'carry-preload.js'].map((name) => path.join(features, dir, 'ui', name)))) {
  if (!fs.existsSync(preload)) continue;
  const src = fs.readFileSync(preload, 'utf8');
  for (const m of src.matchAll(/ipcRenderer\.(?:invoke|send)\(\s*'([^']+)'/g)) asked.add(m[1]);
  for (const m of src.matchAll(/ipcRenderer\.on\(\s*'([^']+)'/g)) listened.add(m[1]);
}
const handled = new Set([...registered.handle, ...registered.on, ...registered.once]);
const missing = [...asked].filter((c) => !handled.has(c));
const orphaned = [...handled].filter((c) => !asked.has(c));

expect(`every channel a page sends has a handler (${asked.size} channels)`, missing.length === 0, missing.join(', '));
expect('every handler answers a channel some page sends', orphaned.length === 0, orphaned.join(', '));
expect('invoke channels are handled with handle, so the page gets an answer', ['settings:get', 'settings:set', 'wheel:unlock', 'pdfws:state', 'pdfws:read', 'pdfws:unlock', 'pdfws:focus', 'pdfws:dock', 'pdfws:view', 'pdfws:recent-colours', 'pdfws:check-link', 'pdfws:open-link', 'pdfws:copy-link', 'pdfws:copy-links', 'pdfws:put-revision', 'pdfws:apply', 'pdfws:undo', 'pdfws:redo', 'pdfws:save', 'pdfws:save-as', 'pdfws:reload', 'pdfws:close-window', 'pdfws:properties', 'pdfws:details', 'pdfws:rename', 'pdfws:show', 'pdfws:engine', 'pdfws:install-engine', 'pdfws:choose-sources', 'pdfws:drop-sources', 'pdfws:unlock-source', 'pdfws:extract', 'pdfws:split-plan', 'pdfws:split', 'engines:install', 'app:uninstall', 'updates:check', 'updates:download', 'updates:install'].every((c) => registered.handle.has(c)));

// What the main process sends to a page, with webContents.send or the sendToSettings helper, anywhere under src.
const sent = new Set();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []));
for (const f of walk(path.join(features, '..'))) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:webContents\.send|sendToSettings)\(\s*'([^']+)'/g)) sent.add(m[1]);
}
const unsent = [...listened].filter((c) => !sent.has(c));
expect(`every message a page listens for is sent by the main process (${listened.size} channels)`, unsent.length === 0, unsent.join(', '));

// An update restarts Pomelo, which asks nothing about changes that are not saved: it must stop for them, and close the editors before the installer runs.
const UNSAVED = 'Save or close files with unsaved changes, then try again';
const installWith = (deps) => {
  steps.length = 0;
  require(path.join(features, 'updates', 'updates.ipc')).registerUpdatesIpc({ current: '0.0.0', autoCheck: { available: { installable: true } }, isPackaged: true, execPath: '',
    downloader: { show: () => steps.push('show'), update: noop, close: noop }, stopForUpdate: () => steps.push('stop'), exit: noop, busy: () => false, allowed: fromSettings, ...quiet, ...deps });
  return handlers['updates:install']({ sender: 'the settings page' });
};
(async () => {
  let r = await installWith({ unsaved: () => true, closeEditors: async () => { steps.push('close'); return true; } });
  expect('an update does not start while there are unsaved changes', r.ok === false && r.message === UNSAVED && steps.length === 0, JSON.stringify({ r, steps }));

  let asked = 0;
  r = await installWith({ unsaved: () => ++asked > 1, closeEditors: async () => { steps.push('close'); return true; } });
  expect('a change made during the download stops the installer, and no window is closed', r.ok === false && r.message === UNSAVED && steps.join() === 'download,show', JSON.stringify({ r, steps }));

  r = await installWith({ unsaved: () => false, busy: () => true, closeEditors: async () => { steps.push('close'); return true; } });
  expect('an update does not start while a conversion or an install is working', r.ok === false && r.message === 'Wait for conversions, installs and changes in progress to finish, then try again' && steps.length === 0, JSON.stringify({ r, steps }));

  let checks = 0;
  r = await installWith({ unsaved: () => false, busy: () => ++checks > 1, closeEditors: async () => { steps.push('close'); return true; } });
  expect('work started during the download stops the installer, and no window is closed', r.ok === false && /Wait for conversions/.test(r.message) && steps.join() === 'download,show', JSON.stringify({ r, steps }));

  r = await installWith({ unsaved: () => false, closeEditors: async () => { steps.push('close'); return false; } });
  expect('a window that would not close stops the installer', r.ok === false && r.message === UNSAVED && !steps.includes('launch'), JSON.stringify({ r, steps }));

  r = await installWith({ unsaved: () => false, sendToSettings: (_channel, state) => { if (state.fraction === 0) steps.push('told'); }, closeEditors: async () => { await new Promise((done) => setTimeout(done, 20)); steps.push('close'); return true; } });
  expect('Settings is told and the download starts before the Downloader window is made', steps.join().startsWith('told,download,show'), steps.join());
  expect('the PDF and picture windows are closed before the installer starts', r.ok === true && steps.join() === 'told,download,show,close,launch,stop', JSON.stringify({ r, steps }));

  const started = {};
  const sent = [];
  const setup = require(path.join(features, 'engine-setup', 'engine-setup.ipc')).registerEngineSetupIpc({
    installer: { pending: () => [{ key: 'pdf', keys: ['pdf', 'ocr'] }], install: (key, note) => new Promise((resolve) => { started[key] = { note, resolve }; }) },
    getEngines: noop, allowed: fromSettings, log: noop, sendToSettings: (_channel, installing) => sent.push(installing),
  });
  const pdf = setup.run('pdf');
  const pandoc = setup.run('pandoc');
  started.pdf.note('Creating a private Python environment…', 0.6);
  started.pdf.note('Checking the components…');
  const both = setup.getInstalling();
  expect('two engines install at once, and Settings is told which', both.keys.includes('ocr') && both.keys.includes('pandoc') && both.note === 'Installing the PDF components and Pandoc…', JSON.stringify(both));
  expect('each engine has the note and figure of its own pack, and a note with no figure keeps the last one', both.progress.ocr.fraction === 0.6 && both.progress.pdf.note === 'Checking the components…' && both.progress.pandoc.fraction === undefined && both.progress.pandoc.note === 'Starting…', JSON.stringify(both.progress));
  started.pandoc.resolve({ ok: true });
  await pandoc;
  expect('when one is done, Settings shows the other\'s own progress again', sent.at(-1).note === 'Checking the components…' && !sent.at(-1).keys.includes('pandoc'), JSON.stringify(sent.at(-1)));
  started.pdf.resolve({ ok: true });
  const done = await pdf;
  expect('the answer says which engines are still on an older pack', done.pending.join() === 'pdf,ocr', JSON.stringify(done));
  expect('and nothing is left installing', setup.getInstalling() === null);
  expect('Settings is told when the last one ends, with what is still on an older pack', sent.at(-1).keys.length === 0 && 'engines' in sent.at(-1) && sent.at(-1).pending.join() === 'pdf,ocr', JSON.stringify(sent.at(-1)));
  finish();
})();
