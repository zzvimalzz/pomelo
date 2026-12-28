// SPDX-License-Identifier: AGPL-3.0-or-later
// The desktop helper on two windows of its own: where the frost lies, that it follows the window in front, and what is left when it ends.
//   npx electron test/integration/desktop-tools/desktop-helper.test.js      (takes the focus for a few seconds)
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { app, BrowserWindow, desktopCapturer, screen } = require('electron');
const { buildCSharp } = require('../../support/csharp');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const until = require('../../support/until');
const { inApp } = require('../../../src/shared/node/paths');

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const stackExe = buildCSharp('window-stack', [path.join(__dirname, '..', '..', 'support', 'window-stack.cs')]);
  const stack = () => spawnSync(stackExe, { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/).map((line) => {
    const [window, pid, top, ...box] = line.split(' ');
    return { window, pid: +pid, top: top === 'top', box: box.map(Number) };
  });
  const click = (w) => spawnSync(stackExe, [w.window], { windowsHide: true });
  const open = (title, x, y, width = 420, height = 300) => {
    const win = new BrowserWindow({ x, y, width, height, title, backgroundColor: '#f4f1ea' });
    return { win, id: win.getNativeWindowHandle().readBigInt64LE().toString() };
  };
  const a = open('Pomelo test A', 80, 80), b = open('Pomelo test B', 420, 260);
  const id = (w) => `${w.id}.${process.pid}`;

  const start = () => {
    const helper = spawn(inApp('native', 'bin', 'pomelo-desktop.exe'), [], { windowsHide: true });
    const said = [];
    let buf = '';
    helper.stdout.setEncoding('utf8').on('data', (d) => { buf += d; const lines = buf.split('\n'); buf = lines.pop(); said.push(...lines.map((l) => JSON.parse(l))); });
    helper.stdin.on('error', () => {});
    let gone = false;
    helper.on('exit', () => { gone = true; });
    helper.on('error', (e) => { console.error(e.message, '(run npm run build:helper)'); finish(2); });
    return { helper, said, tell: (line) => helper.stdin.write(`${line}\n`), end: () => { helper.stdin.end(); return until('the helper ends', () => gone); } };
  };
  const { helper, said, tell, end } = start();
  const last = (key) => said.filter((m) => key in m).at(-1);
  const all = screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds));
  const whole = [Math.min(...all.map((r) => r.x)), Math.min(...all.map((r) => r.y)), Math.max(...all.map((r) => r.x + r.width)), Math.max(...all.map((r) => r.y + r.height))];
  const isWhole = (w) => w.pid === helper.pid && w.box[0] === whole[0] && w.box[1] === whole[1] && w.box[2] === whole[2] - whole[0] && w.box[3] === whole[3] - whole[1] - 1;
  const isFrost = (w) => !w.top && isWhole(w);
  const middle = (w) => w.box[0] + w.box[2] / 2;
  const isTag = (w) => w.pid === helper.pid && w.top && w.box[2] < 400 && w.box[3] < 120;
  const frostIsBehind = (w) => { const list = stack().filter((x) => x.pid !== helper.pid || isFrost(x)), at = list.findIndex((x) => x.window === w.id); return at >= 0 && isFrost(list[at + 1] ?? { box: [] }); };

  console.log('the desktop helper');
  expect('says when it is ready', await until('ready', () => said[0]?.ready === true));
  tell('nonsense');
  tell('focus');
  tell('focus x.y dark');
  tell(`focus ${a.id}.1 dark`);
  tell(`focus ${id(a)} blue`);
  tell(`top ${id(a)} maybe`);
  tell('focus 1.1 dark');
  await until('an answer to the last line', () => said.filter((m) => m.focus === '').length >= 2);
  expect('a line it does not know, and a window that is not there or belongs to another program, change nothing', !stack().some((w) => w.pid === helper.pid) && !stack().find((w) => w.window === a.id).top, JSON.stringify(said));

  console.log('Focus');
  a.win.focus();
  await until('A has the focus', () => a.win.isFocused());
  tell(`focus ${id(a)} dark`);
  expect('it says which window has it', await until('focus', () => last('focus')?.focus === id(a)));
  expect('the frost covers every screen but for one line, right behind the window', await until('the frost', () => frostIsBehind(a)), JSON.stringify(stack().slice(0, 8)));
  expect('and takes no focus', a.win.isFocused());
  b.win.focus();
  expect('another window comes to the front: it follows', await until('focus on B', () => last('focus').focus === id(b)) && await until('the frost behind B', () => frostIsBehind(b)));
  expect('and nothing of the change is left over it', await until('the patches are gone', () => stack().filter((w) => w.pid === helper.pid && !w.top).length === 1));
  a.win.focus();
  b.win.focus();
  a.win.focus();
  expect('there and back in the middle of the change ends at the last one', await until('focus on A', () => last('focus').focus === id(a)) && await until('the frost behind A', () => frostIsBehind(a)));
  b.win.focus();
  await until('the frost behind B', () => last('focus').focus === id(b) && frostIsBehind(b));
  const pointer = screen.getCursorScreenPoint();
  a.win.setPosition(pointer.x - 60, pointer.y - 60);
  click(stack().find(isFrost));
  expect('a click on the frost draws the curtain above every window', await until('the curtain', () => stack().some((w) => w.top && isWhole(w))));
  expect('and brings the window under it to the front', await until('focus on A', () => last('focus').focus === id(a)) && a.win.isFocused());
  await until('the curtain is gone', () => !stack().some((w) => w.top && isWhole(w)));
  a.win.setPosition(80, 80);
  tell(`top ${id(b)} on`);
  await until('B is on top', () => last('top')?.on === true);
  b.win.focus();
  await until('focus on B', () => last('focus').focus === id(b));
  const now = stack(), above = now.slice(0, now.findIndex((w) => w.window === b.id));
  expect('a window on top that comes to the front is not covered', now.some(isFrost) && !above.some((w) => w.pid === helper.pid && w.box[2] > 300 && w.box[3] > 200), JSON.stringify(now.slice(0, 9)));
  tell(`top ${id(b)} off`);
  await until('B is let go', () => last('top').on === false);
  a.win.focus();
  await until('focus on A', () => last('focus').focus === id(a));
  a.win.minimize();
  expect('a window that is minimised hands it on to the next', await until('focus on B', () => last('focus').focus === id(b)));
  b.win.close();
  a.win.restore();
  a.win.focus();
  expect('and so does one that is closed', await until('focus on A', () => last('focus').focus === id(a)));
  const bottom = async () => {
    const { width, height } = screen.getPrimaryDisplay().size;
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } });
    return [...source.thumbnail.crop({ x: Math.round(width / 3), y: height - 10, width: 1, height: 1 }).toBitmap().subarray(0, 3)].join();
  };
  const colour = [0xea, 0xf1, 0xf4].join();
  const before = await bottom();
  a.win.setFullScreen(true);
  expect('a window that fills the screen is clear down to its last lines, where the taskbar was', await until('no frost over it', async () => await bottom() === colour), `${before} ${await bottom()}`);
  a.win.setFullScreen(false);
  await until('the taskbar is back', async () => await bottom() !== colour);
  const main = screen.dipToScreenRect(null, screen.getPrimaryDisplay().bounds);
  const focusTag = () => stack().find((w) => isTag(w) && Math.abs(middle(w) - main.x - main.width / 2) <= 1);
  expect('a tag in the middle of the upper edge says that it is on', await until('the tag', focusTag));
  click(focusTag());
  expect('a click on it ends Focus', await until('no frost', () => last('focus').focus === '' && !stack().some((w) => w.pid === helper.pid)));
  tell(`focus ${id(a)} dark`);
  await until('focus', () => last('focus').focus === id(a));
  tell('focus off');
  expect('off: the frost fades and is gone', await until('no frost', () => last('focus').focus === '' && !stack().some((w) => w.pid === helper.pid)));

  console.log('On top');
  tell(`top ${id(a)} on`);
  expect('the window stays above the others', await until('an answer', () => last('top')?.on === true) && last('top').denied === false && stack().find((w) => w.window === a.id).top);
  tell(`top ${id(a)} off`);
  expect('and no longer', await until('an answer', () => last('top').on === false) && !stack().find((w) => w.window === a.id).top);
  const small = open('Pomelo test small', 180, 160, 260, 160);
  tell(`top ${id(a)} on`);
  await until('an answer', () => last('top').on === true);
  tell(`top ${id(small)} on`);
  expect('only one can be: the next one takes it over', await until('an answer', () => last('top').top === id(a) && last('top').on === false) && stack().find((w) => w.window === small.id).top && !stack().find((w) => w.window === a.id).top);
  small.win.close();
  tell(`top ${id(a)} on`);
  tell(`focus ${id(a)} light`);
  await until('focus', () => last('focus').focus === id(a));
  expect('the frost of a window that is on top is not on top itself', await until('the frost', () => stack().some(isFrost)));

  console.log('awake');
  tell('focus off');
  await until('no focus', () => last('focus').focus === '');
  await until('no tag', () => !stack().some(isTag));
  tell('awake on');
  expect('a tag at the upper edge says that it is on', await until('the tag', focusTag));
  tell(`focus ${id(a)} dark`);
  expect('it makes room for the one of Focus', await until('two tags', () => stack().filter(isTag).length === 2 && focusTag() && stack().filter(isTag).some((w) => middle(w) > main.x + main.width / 2 + 80)));
  tell('focus off');
  await until('the middle again', () => stack().filter(isTag).length === 1 && focusTag());
  click(focusTag());
  expect('a click on it is told', await until('an answer', () => last('awake')?.awake === false));
  tell('awake off');
  expect('and it goes', await until('no tag', () => !stack().some(isTag)));

  console.log('glass');
  tell('focus off');
  await until('no focus', () => last('focus').focus === '');
  const card = new BrowserWindow({ x: 600, y: 420, width: 300, height: 240, frame: false, transparent: true, resizable: false, alwaysOnTop: true, type: 'toolbar' });
  const cardId = card.getNativeWindowHandle().readBigInt64LE().toString(), scale = screen.getPrimaryDisplay().scaleFactor;
  const inside = () => { const b = card.getBounds(); return [b.x + 16, b.y + 16, b.width - 32, b.height - 32].map((n) => Math.round(n * scale)); };
  const isGlass = () => { const list = stack(), at = list.findIndex((w) => w.window === cardId), box = list.slice(at + 1).find((w) => w.pid === helper.pid)?.box; return !!box && box.every((n, i) => Math.abs(n - inside()[i]) <= 2); };
  tell(`glass ${cardId}.${process.pid} 16`);
  tell(`glass ${cardId}.1 16 22 dark`);
  await until('an answer', () => last('glass'));
  expect('a line that is not whole, or a window of another program, gets none', last('glass').glass === '' && !stack().some((w) => w.pid === helper.pid && w.box[2] === inside()[2]), JSON.stringify(last('glass')));
  tell(`glass ${cardId}.${process.pid} 16 22 dark`);
  if (await until('an answer', () => last('glass').glass === `${cardId}.${process.pid}`, 4000)) {
    expect('glass lies right behind the window, inside its margin', await until('the glass', isGlass), JSON.stringify([inside(), stack().slice(0, 6)]));
    card.setPosition(640, 300);
    expect('it moves with the window', await until('the glass', isGlass));
    card.setSize(300, 340);
    expect('and grows with it', await until('the glass', isGlass));
    const over = new BrowserWindow({ x: 300, y: 200, width: 700, height: 500, frame: false, alwaysOnTop: true, type: 'toolbar' });
    over.focus();
    await until('it is in front', () => stack().findIndex((w) => w.window === over.getNativeWindowHandle().readBigInt64LE().toString()) < stack().findIndex((w) => w.window === cardId));
    over.destroy();
    expect('and stays behind it when a window over it closes, which lets Windows lower the card', await until('the glass', isGlass, 3000));
    card.hide();
    expect('a window that is hidden has none, and that is said', await until('an answer', () => last('glass').glass === '') && !stack().some((w) => w.pid === helper.pid && w.box[2] === inside()[2]));
  } else console.log('  skip  the glass: Windows shows no transparency here');
  card.close();

  console.log('its end');
  expect('it ends when Pomelo closes its stdin', await end());
  const left = stack();
  expect('and leaves no frost and no window on top', !left.some((w) => w.pid === helper.pid) && !left.find((w) => w.window === a.id).top);

  const other = start();
  await until('ready', () => other.said.length);
  other.tell(`top ${id(a)} on`);
  await until('an answer', () => other.said.some((m) => m.on === true));
  const c = open('Pomelo test C', 700, 80);
  other.tell(`top ${id(c)} on`);
  await until('an answer', () => other.said.some((m) => m.top === id(c) && m.on === true));
  c.win.close();
  expect('a window on top that is closed is reported', await until('it is told', () => other.said.some((m) => m.top === id(c) && m.on === false)));
  await other.end();
  finish();
}).catch((e) => { console.error(e); finish(2); });
