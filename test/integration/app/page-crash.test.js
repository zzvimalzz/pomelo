// SPDX-License-Identifier: AGPL-3.0-or-later
// Ends the page of each tabbed window while it holds unsaved changes: the window goes, says so once, opens again, and Pomelo can quit.
// Ends that of the progress cards and of Settings too: the cards that were on show come back, and Settings opens again.
// The windows are real and stay hidden.   npx electron test/integration/app/page-crash.test.js
const { app, BrowserWindow, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const sharp = require('sharp');
const conversion = require('../../../src/features/conversion');
const { Jobs, Toast } = require('../../../src/features/jobs');
const { openSettingsWindow, getSettingsWindow } = require('../../../src/features/settings');
const { createForensics } = require('../../../src/features/image-forensics');
const { createWorkspace } = require('../../../src/features/pdf-workspace');
const { expect } = require('../../support/expect');
const { fresh, notices, windowOf, js, sleep, until } = require('../../support/editor-window');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

app.on('window-all-closed', () => {});
BrowserWindow.prototype.show = () => {};
BrowserWindow.prototype.showInactive = () => {};
BrowserWindow.prototype.focus = () => {};
const asset = (n) => path.join(__dirname, '..', '..', '..', 'assets', n);
const LOST = 'Changes that were not saved are lost.';

(async () => {
  await app.whenReady();
  const dir = tmp.dir('page-crash');
  const picture = path.join(dir, 'picture.png');
  await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 40, g: 120, b: 220 } } }).png().toFile(picture);
  const pdf = path.join(dir, 'one.pdf');
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]);
  fs.writeFileSync(pdf, await doc.save());

  const settings = {};
  const shared = { asset, getSettings: () => settings, setSettings: () => {}, notify: (m) => notices.push(m), log: () => {}, solid: true };
  const editor = fresh();
  const workspace = createWorkspace({ ...shared, ...conversion, openExternal: () => {}, copyText: (text) => clipboard.writeText(text), showInFolder: () => {}, hasPdfEngine: () => false, convert: () => {}, signaturesFile: path.join(dir, 'signatures.json') });
  workspace.registerIpc();
  const forensics = createForensics({ ...shared, readImage: conversion.readImage, extOf: conversion.extOf, readDetails: editor.readDetails, findHidden: editor.findHidden, copyText: () => {} });
  forensics.registerIpc();

  const windows = [
    ['the picture editor', editor, picture, async (win) => js(win, 'window.editorApi.state().then(({ images }) => window.editorApi.setDirty(images[0].token, true))'), 'The picture editor closed unexpectedly', LOST],
    ['the PDF window', workspace, pdf, (win) => js(win, 'window.workspaceApi.setUnsaved(true)'), 'The PDF window closed unexpectedly', LOST],
    ['Forensic', forensics, picture, null, 'Forensic closed unexpectedly', 'Open the picture again to go on.'],
  ];
  for (const [name, feature, file, change, title, detail] of windows) {
    console.log(name);
    await feature.open([file]);
    const win = windowOf();
    await until('the page', () => js(win, 'document.readyState === "complete"'));
    if (change) {
      await change(win);
      expect('it holds changes', await until('the change', () => feature.unsaved()));
    }
    win.webContents.forcefullyCrashRenderer();
    await until('the window to go', () => win.isDestroyed(), 5000);
    expect('when its page has crashed the window goes, with nothing left that holds back a quit', win.isDestroyed() && !feature.unsaved?.());
    expect('and one notice says what happened', JSON.stringify(notices) === JSON.stringify([{ title, detail }]), JSON.stringify(notices));
    notices.length = 0;
    await feature.open([file]);
    const again = windowOf();
    expect('the file opens again in a new window', !!again && await until('the new page', () => js(again, 'document.readyState === "complete"')));
    again.close();
    await until('the new window to close', () => again.isDestroyed(), 5000);
    expect('and closing that one as usual says nothing', again.isDestroyed() && notices.length === 0, JSON.stringify(notices));
  }
  console.log('the progress cards');
  const jobs = new Jobs({ convert: () => new Promise(() => {}), formats: conversion.timingFormats });
  const toast = new Toast({ onRemove: (id) => jobs.remove(id), onCancel: (id) => jobs.cancel(id), onClick: (id) => jobs.activate(id) });
  jobs.on('change', (view) => toast.update(view));
  const cards = () => js(toast.win, `[...document.querySelectorAll('.card .title')].map((t) => t.textContent).join()`);
  const both = (now) => now.includes('Converting to WEBP') && now.includes('A notice');
  jobs.addConversion(picture, 'webp', 'WEBP');
  jobs.addInfo({ title: 'A notice', detail: 'It stays until it was read' });
  expect('a job and a notice are on show', await until('the cards', async () => both(await cards())));
  const first = toast.win;
  await sleep(1100);
  first.webContents.forcefullyCrashRenderer();
  await until('the window to go', () => first.isDestroyed(), 5000);
  expect('when their page has crashed both come back in a new one', first.isDestroyed() && await until('the cards again', async () => !!toast.win && both(await cards())));
  const second = toast.win;
  second.webContents.forcefullyCrashRenderer();
  await until('the second window to go', () => second.isDestroyed(), 5000);
  jobs.cancel(jobs.active()[0].id);
  expect('after a crash at once the next change opens it, with what is left', await until('the notice', async () => !!toast.win && await cards() === 'A notice'));
  toast.close();

  console.log('Settings');
  openSettingsWindow(asset, {});
  const page = getSettingsWindow();
  await until('its page', () => !page.webContents.isLoading());
  page.webContents.forcefullyCrashRenderer();
  await until('the window to go', () => page.isDestroyed(), 5000);
  expect('when its page has crashed the window goes', page.isDestroyed() && !getSettingsWindow());
  openSettingsWindow(asset, {});
  expect('and it opens again', await until('the new page', () => js(getSettingsWindow(), 'document.readyState === "complete"')));
  getSettingsWindow().destroy();

  let quit = false;
  app.on('will-quit', (e) => { quit = true; e.preventDefault(); finish(); });
  app.quit();
  await until('the quit', () => quit, 5000);
  if (!quit) { expect('Pomelo quits', false); finish(); }
})().catch((e) => { console.error(e); finish(2); });
