// SPDX-License-Identifier: AGPL-3.0-or-later
// Feeds synthetic input events (what the native input helper would send) through Trigger -> the drop flow -> the wheel window.
//   npx electron test/ui/pipeline.js
const { app } = require('electron');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const convert = require('../../src/features/conversion');
const { Trigger } = require('../../src/features/gesture/trigger');
const { WheelWindow } = require('../../src/features/gesture/wheel.window');
const { createDropFlow } = require('../../src/app/drop-flow');
const { editable } = require('../../src/features/image-editor/limits');

app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const tmp = require('../support/tmp');
const until = require('../support/until');
const { PILL_TEXT } = require('../support/wheel-page');

app.whenReady().then(async () => {
  convert.detectEngines();
  const dir = tmp.dir('pipe');
  const file = path.join(dir, 'report.doc');
  fs.writeFileSync(file, 'x');
  const pdf = path.join(dir, 'report.pdf');
  fs.writeFileSync(pdf, 'x');

  let selection = { files: [file], explorer: true };
  const helper = new EventEmitter();
  helper.down = () => {};
  helper.files = async () => selection;
  let toolsKey = 'shift';
  const overlay = new WheelWindow({ onDrop: (paths, to) => flow.onDrop(paths, to), onUnlock: (request) => flow.onUnlock(request), onUnlockEnd: () => flow.onUnlockEnd(), toolsKey: () => toolsKey });
  overlay.create();
  const opened = [];
  const edited = [];
  const compressed = [];
  const stacked = [];
  let ownDrag = false;
  let fileTools = true;
  const flow = createDropFlow({ conversion: convert, getWheel: () => overlay, getSettings: () => ({ wheels: {}, fileTools }), getJobs: () => ({ addInfo: () => {}, addConversion: (...args) => compressed.push(args.join()) }), openPdfs: (paths) => opened.push(...paths), openImages: (paths) => edited.push(...paths), canEdit: (file) => editable(convert.extOf(file)), openCollage: () => {}, canCollage: () => false, examine: () => {}, canExamine: () => false, putOnStack: (paths) => stacked.push(...paths), fromStack: () => ownDrag, keysSupported: () => true, log: () => {} });
  const trigger = new Trigger(helper, () => toolsKey, () => (ownDrag ? selection.files : []));
  const events = [];
  const wheels = [];
  trigger.on('open', (files, { wheel }) => { events.push('open'); wheels.push(wheel); flow.onOpen(files, false, wheel); });
  trigger.on('switch', (wheel) => { events.push('switch'); wheels.push(wheel); flow.onSwitch(wheel); });
  trigger.on('page', (wheel) => { events.push('page'); flow.onPage(wheel); });
  trigger.on('unsupported', () => events.push('unsupported'));
  trigger.on('release', () => { events.push('release'); overlay.releaseSoon(); });
  trigger.on('cancel', () => { events.push('cancel'); overlay.hide(); });
  trigger.start();
  const send = (...ev) => helper.emit('input', ev);
  await sleep(1500);
  const page = (code) => overlay.win.webContents.executeJavaScript(code);
  const showing = () => page(`document.getElementById('stage').dataset.wheel + ' ' + document.querySelectorAll('.seg').length + ' ' + document.querySelectorAll('.seg.ring').length + ' ' + document.querySelectorAll('#segments .spin').length`);
  const still = () => page(`[...document.querySelectorAll('#segments .spin')].every((s) => !s.getAnimations().length)`);
  const shown = (kind) => until(`the ${kind} wheel`, async () => {
    if (!overlay.win.isVisible()) return false;
    const [now, count] = (await showing()).split(' ');
    return now === kind && +count > 0 && await still();
  });
  const folded = () => until('the wheel to fold away', () => !overlay.win.isVisible());

  console.log('drag a file, tap Ctrl');
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'ctrl');
  await shown('convert');
  check('the wheel opens', events.includes('open') && overlay.win.isVisible() && trigger.state === 'wheel');
  const b = overlay.win.getBounds();
  check('and is 400 wide, with a band above and below the wheel for the pills', b.width === 400 && b.height === 528);
  send('mu'); await folded();
  check('releasing without dropping folds it away', !overlay.win.isVisible() && events.includes('release'));

  console.log('drag a PDF, tap Shift: the Open wheel, and the other key turns it');
  const tools = (ext) => (convert.canConvert(ext, 'compress') ? 3 : 2);
  const shape = (n) => `open ${n} 0 ${n}`;
  const dropEffect = (x, y) => page(`(() => { const e = new Event('dragover', { cancelable: true }); e.clientX = ${x}; e.clientY = ${y + 64}; e.dataTransfer = { dropEffect: '' }; window.dispatchEvent(e); return e.dataTransfer.dropEffect; })()`);
  events.length = 0; wheels.length = 0;
  selection = { files: [pdf], explorer: true };
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await shown('open');
  check('Shift opens the Open wheel (with Stack, and Compress when the PDF engine is there)', wheels.join() === 'open' && overlay.win.isVisible() && (await showing()) === shape(tools('pdf')) && overlay.win.getBounds().width === 400 && overlay.win.getBounds().height === 528, `${wheels} ${await showing()}`);
  check('a drop on the ring is allowed, and the centre refuses', (await dropEffect(200, 80)) === 'copy' && (await dropEffect(200, 200)) === 'none');
  send('kd', 'shift'); await sleep(200);
  check('Shift again does nothing', wheels.join() === 'open' && !events.includes('switch'));
  send('kd', 'ctrl'); await shown('convert');
  const [kind, count, rings, groups] = (await showing()).split(' ');
  check('Ctrl turns it into the conversion wheel, and the old segments are gone', wheels.join() === 'open,convert' && kind === 'convert' && +count > 1 && rings === '0' && groups === count, await showing());
  send('kd', 'shift'); await shown('open');
  check('Shift turns it back', wheels.join() === 'open,convert,open' && (await showing()) === shape(tools('pdf')), await showing());
  await page(`window.pomelo.drop('open', [${JSON.stringify(pdf)}, ${JSON.stringify(file)}])`);
  await sleep(300);
  check('a drop on Open hands the PDFs, and only them, to the PDF workspace', opened.join() === pdf, opened.join());
  send('mu'); await folded();
  check('letting go folds it away', !overlay.win.isVisible());
  if (convert.canConvert('pdf', 'compress')) {
    const shiftOnPdf = async () => { send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await shown('open'); };
    await shiftOnPdf();
    await page(`window.pomelo.drop('compress', [${JSON.stringify(pdf)}, ${JSON.stringify(file)}])`);
    await sleep(500);
    check('a drop on Compress with a file it does not take starts nothing, and the wheel folds', compressed.length === 0 && !overlay.win.isVisible(), compressed.join(' '));
    send('mu'); await sleep(300);
    await shiftOnPdf();
    await page(`window.pomelo.drop('compress', [${JSON.stringify(pdf)}])`);
    await sleep(500);
    check('and with a PDF it starts a compress job', compressed.join() === `${pdf},compress,Compress`, compressed.join(' '));
    send('mu'); await sleep(300);
  }
  compressed.length = 0;
  await page(`window.pomelo.drop('compress', [${JSON.stringify(pdf)}])`);
  await sleep(300);
  check('a drop that arrives after the wheel closed starts nothing', compressed.length === 0, compressed.join(' '));

  console.log('drag a picture, tap Shift: the Edit wheel, and the other key turns it');
  const png = path.join(dir, 'photo.png');
  fs.writeFileSync(png, 'x');
  const pill = () => page(PILL_TEXT);
  selection = { files: [png], explorer: true };
  events.length = 0; wheels.length = 0;
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await shown('open');
  check('Shift opens the Edit wheel (with Stack, and Compress when oxipng is there), and the pill names Ctrl Convert', wheels.join() === 'open' && (await showing()) === shape(tools('png')) && (await pill()) === 'Ctrl Convert', `${wheels} ${await showing()} ${await pill()}`);
  send('kd', 'ctrl'); await shown('convert');
  check('Ctrl turns it into the conversion wheel, and the pill names Shift Tools', (await showing()).startsWith('convert ') && (await pill()) === 'Shift Tools', `${await showing()} ${await pill()}`);
  send('kd', 'shift'); await shown('open');
  await page(`window.pomelo.drop('edit', [${JSON.stringify(png)}, ${JSON.stringify(file)}])`);
  await sleep(300);
  check('a drop on the ring hands the pictures, and only them, to the image editor', edited.join() === png, edited.join());
  send('mu'); await folded();

  console.log('drag a Word file, tap Shift: only Stack');
  selection = { files: [file], explorer: true };
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await shown('open');
  check('Stack is the whole ring', (await showing()) === 'open 1 1 1', await showing());
  await page(`window.pomelo.drop('stack', [${JSON.stringify(file)}])`);
  send('mu'); await folded();
  check('a drop on it puts the file on the stack', stacked.join() === file, stacked.join());

  console.log('the same file dragged from the stack, tap Shift: no wheel, and Ctrl then opens the conversion wheel without naming Shift');
  ownDrag = true;
  selection = { files: [file], explorer: true };
  events.length = 0; wheels.length = 0;
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await sleep(900);
  check('Shift shows no wheel, because it has nothing to do here', !overlay.win.isVisible());
  send('kd', 'ctrl'); await shown('convert');
  check('Ctrl opens the conversion wheel, and a drop on it is taken', overlay.win.isVisible() && (await showing()).startsWith('convert ') && (await dropEffect(200, 80)) === 'copy', await showing());
  check('and its pill does not name Shift, which is of no use here', (await pill()) === 'Ctrl Next', await pill());
  send('kd', 'shift'); await sleep(300);
  check('Shift again changes nothing', (await showing()).startsWith('convert '));
  send('mu'); await folded();
  ownDrag = false;
  selection = { files: [file], explorer: true };

  console.log('the tools turned off in Customise: Shift does nothing, and Ctrl converts as always');
  fileTools = false;
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'shift'); await sleep(900);
  check('Shift shows no wheel', !overlay.win.isVisible());
  send('kd', 'ctrl'); await shown('convert');
  check('Ctrl opens the conversion wheel, and its pill does not name Shift', (await showing()).startsWith('convert ') && !(await pill()).includes('Shift'), await pill());
  send('mu'); await folded();
  fileTools = true;

  console.log('files dropped with a key held, on both wheels and with both settings');
  overlay.win.webContents.debugger.attach('1.3');
  const HELD = { ctrl: 2, shift: 8 }, COPY_LINK_MOVE = 19;
  const dropHeld = async (held) => {
    await page(`window.addEventListener('drop', (e) => { window.took = e.dataTransfer.dropEffect + ' ' + (e.ctrlKey ? 'ctrl' : e.shiftKey ? 'shift' : ''); }, { once: true, capture: true }); 1`);
    const at = { x: 200, y: 145, modifiers: HELD[held], data: { items: [], files: [pdf], dragOperationsMask: COPY_LINK_MOVE } };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await overlay.win.webContents.debugger.sendCommand('Input.dispatchDragEvent', { type, ...at });
    await until('the drop', () => page('window.took'));
    return page('window.took');
  };
  selection = { files: [pdf], explorer: true };
  for (toolsKey of ['shift', 'ctrl']) for (const opens of ['shift', 'ctrl']) {
    const kind = opens === toolsKey ? 'open' : 'convert';
    for (const held of ['shift', 'ctrl']) {
      opened.length = compressed.length = 0;
      send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', opens); await shown(kind);
      await page('window.took = ""');
      const took = await dropHeld(held);
      const taken = await until('the files', () => opened.length + compressed.length === 1);
      check(`tools on ${toolsKey}: ${opens} shows the ${kind} wheel, and a drop with ${held} held is taken as a copy`, took === `copy ${held}` && taken && opened.length === (kind === 'open' ? 1 : 0) && fs.existsSync(pdf), `${took} ${opened} ${compressed}`);
      send('mu'); await folded();
    }
  }

  console.log('the tools on Ctrl');
  selection = { files: [png], explorer: true };
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'ctrl'); await shown('open');
  check('Ctrl shows the tools, and the pill names Shift Convert', (await pill()) === 'Shift Convert', await pill());
  send('kd', 'shift'); await shown('convert');
  check('Shift turns them into the formats, and the pill names Ctrl Tools', (await pill()).includes('Ctrl Tools'), await pill());
  send('mu'); await folded();
  ownDrag = true;
  send('md', '500', '500'); send('mm', '520', '520'); send('kd', 'ctrl'); await shown('open');
  check('so it is for files from the stack', overlay.win.isVisible() && (await pill()) === 'Shift Convert', await pill());
  send('mu'); await folded();
  ownDrag = false;
  fileTools = false;
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'ctrl'); await sleep(900);
  check('with the tools off Ctrl does nothing', !overlay.win.isVisible());
  send('kd', 'shift'); await shown('convert');
  check('and Shift converts', !(await pill()).includes('Ctrl'), await pill());
  send('mu'); await folded();
  fileTools = true;
  toolsKey = 'shift';

  console.log('keys pressed without dragging do nothing');
  events.length = 0;
  send('kd', 'ctrl'); await sleep(200);
  check('no wheel', !events.includes('open') && !overlay.win.isVisible());

  console.log('a small mouse jiggle is not a drag');
  send('md', '500', '500'); send('mm', '503', '502'); send('kd', 'ctrl'); await sleep(200);
  check('no wheel', !events.includes('open')); send('mu');

  console.log('Esc cancels');
  send('md', '500', '500'); send('mm', '530', '530'); await sleep(100); send('kd', 'ctrl'); await sleep(800);
  send('kd', 'esc'); await sleep(500);
  check('the wheel closes', events.includes('cancel') && !overlay.win.isVisible()); send('mu');

  console.log('dragging something Explorer did not give us (a virtual item)');
  events.length = 0;
  selection = { files: [], explorer: true };
  send('md', '500', '500'); send('mm', '530', '530'); await sleep(100); send('kd', 'ctrl'); await sleep(500);
  check("tells the user instead of staying silent ('unsupported')", events.includes('unsupported')); send('mu');

  console.log('dragging in some other app');
  events.length = 0;
  selection = { files: [], explorer: false };
  send('md', '500', '500'); send('mm', '530', '530'); await sleep(100); send('kd', 'ctrl'); await sleep(500);
  check('stays silent', events.length === 0); send('mu');

  console.log('the wheel page crashes, and the next drag still shows a wheel');
  events.length = 0;
  selection = { files: [file], explorer: true };
  overlay.win.webContents.forcefullyCrashRenderer();
  check('the window knows its page is gone', await until('the crash', () => overlay.gone === true));
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'ctrl'); await shown('convert');
  check('the page is loaded again and the wheel opens', overlay.gone === false && overlay.win.isVisible() && (await showing()).startsWith('convert '), await showing());
  send('mu'); await folded();

  console.log('windows beside the wheel');
  const beside = path.join(__dirname, '..', '..', 'src', 'features', 'stack', 'ui', 'stack.html');
  const made = [], openBeside = () => overlay.openBeside(beside, { width: 100, height: 100, level: 'screen-saver', preload: path.join(path.dirname(beside), 'preload.js') }, (win) => made.push(win));
  const processOf = (win) => win.webContents.getOSProcessId(), loaded = (win) => until('its page', () => win.webContents.executeJavaScript(`typeof stack === 'object' && !!document.getElementById('pile')`).catch(() => false));
  openBeside();
  openBeside();
  await until('two windows', () => made.length === 2);
  check('two that are asked for at once both open, in the process of the wheel', await loaded(made[0]) && await loaded(made[1]) && made.every((win) => processOf(win) === processOf(overlay.win)));
  check('the page of the wheel itself can open none', await page(`window.open('about:blank') === null`));
  const before = processOf(overlay.win);
  made[0].destroy();
  await sleep(300);
  check('while one is left the wheel keeps its process', processOf(overlay.win) === before);
  made[1].destroy();
  check('without any it gets a new one', await until('a new process', () => overlay.ready && processOf(overlay.win) !== before) && !overlay.gone);
  send('md', '500', '500'); send('mm', '520', '520'); await sleep(100); send('kd', 'ctrl');
  check('and the wheel opens', await shown('convert'));
  send('mu'); await folded();
  overlay.win.webContents.forcefullyCrashRenderer();
  await until('its page is gone', () => overlay.gone);
  openBeside();
  check('a page that died is loaded again for them', await until('a third window', () => made.length === 3) && await loaded(made[2]));

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
