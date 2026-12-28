// SPDX-License-Identifier: AGPL-3.0-or-later
// The tray menu against a fake Electron: its entries, what each one does, and the grey icon while Pomelo is paused.
const path = require('path');
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const picture = (bytes) => ({ bytes, getSize: () => ({ width: 2, height: 1 }), toBitmap: () => Buffer.from(bytes), resize: () => picture(bytes) });
let tray;
class Tray {
  constructor(image) { this.image = image; this.handlers = {}; tray = this; }
  setToolTip() {}
  on(event, fn) { this.handlers[event] = fn; }
  setImage(image) { this.image = image; }
  setContextMenu(menu) { this.menu = menu; }
}
const fakeElectron = {
  Tray,
  Menu: { buildFromTemplate: (template) => template },
  nativeImage: { createFromPath: () => picture([200, 100, 50, 255, 0, 0, 0, 0]), createFromBitmap: (buf, size) => ({ ...picture([...buf]), size }) },
};
const realLoad = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? fakeElectron : realLoad(request, ...rest));
const { createTray } = require(path.join(__dirname, '..', '..', '..', 'src', 'app', 'tray'));
Module._load = realLoad;

const settings = { enabled: true, openAtLogin: false };
const changes = [];
const opened = [];
let quit = 0;
let pdfs = 0;
let pictures = 0;
let focused = false;
const menu = createTray({ icon: 'tray.png', getSettings: () => settings, onChange: (p) => changes.push(p), isFocused: () => focused, onFocusOff: () => { focused = false; }, onOpen: (t) => opened.push(t), onOpenPdf: () => { pdfs++; }, onEditPicture: () => { pictures++; }, onQuit: () => { quit++; } });
menu.refreshMenu();

const labels = () => tray.menu.filter((i) => i.type !== 'separator').map((i) => i.label);
const item = (label) => tray.menu.find((i) => i.label === label);
expect('the menu lists the status, the two switches, Open a PDF, Edit a picture, Settings, the guide, updates and Quit', labels().join('|') === 'Pomelo  ·  Running|Enabled|Start with Windows|Open a PDF…|Edit a picture…|Settings|How Pomelo works|Check for updates|Quit Pomelo', labels().join('|'));
expect('the status line is not clickable', item('Pomelo  ·  Running').enabled === false);
expect('the switches show what is stored', item('Enabled').checked === true && item('Start with Windows').checked === false);

item('Enabled').click({ checked: false });
item('Start with Windows').click({ checked: true });
expect('a switch reports its new value', JSON.stringify(changes) === JSON.stringify([{ enabled: false }, { openAtLogin: true }]), JSON.stringify(changes));

focused = true;
menu.refreshMenu();
expect('Focus has a ticked row while it is on', item('Focus').checked === true);
item('Focus').click({ checked: false });
menu.refreshMenu();
expect('a click on it ends Focus, and the row is gone', !focused && !item('Focus'));

item('Settings').click();
item('How Pomelo works').click();
item('Check for updates').click();
tray.handlers.click();
expect('each entry opens its own section, and a click on the icon opens Settings', JSON.stringify(opened) === JSON.stringify([undefined, { page: 'help' }, { page: 'updates', check: true }, undefined]), JSON.stringify(opened));
item('Open a PDF…').click();
expect('Open a PDF asks the app to choose a PDF and opens no Settings page', pdfs === 1 && opened.length === 4);
item('Edit a picture…').click();
expect('Edit a picture asks the app to choose pictures, and nothing else', pictures === 1 && pdfs === 1 && opened.length === 4);
item('Quit Pomelo').click();
expect('Quit quits', quit === 1);

const normal = tray.image;
settings.enabled = false;
menu.refreshMenu();
const [b, g, r, a] = tray.image.bytes;
expect('paused: the status says so and the icon is a different, grey, see-through picture', labels()[0] === 'Pomelo  ·  Paused' && tray.image !== normal && b === g && g === r && a < 255, JSON.stringify(tray.image.bytes));
settings.enabled = true;
menu.refreshMenu();
expect('running again: the normal icon is back', tray.image === normal);

finish();
