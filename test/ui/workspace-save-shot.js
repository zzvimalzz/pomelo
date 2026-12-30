// SPDX-License-Identifier: AGPL-3.0-or-later
// Changing a PDF in its window: saving, converting, hidden information, forms and signatures, and a big file. Saves screenshots.
const { app, BrowserWindow, dialog, nativeImage, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { PDFDocument, PDFName, PDFString } = require('pdf-lib');
const { detectEngines, targetsFor } = require('../../src/features/conversion');
const { expect: check, failed } = require('../support/expect');
const signed = require('../support/signed-pdf');
const finish = require('../support/finish');
const { until, press } = require('../support/workspace-page');
const { sleep, root, notices, converted, fresh, js, shot, inkContrast, makePdf, openAndWait, makeCommentsPdf, closeAndWait, clickPagesButton, typeInto } = require('../support/workspace-suite');

// One page with a field of each kind a person fills in, and a field the file says it calculates.
async function makeFormPdf(name) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const at = (y, height = 22, x = 60, width = 220) => ({ x, y, width, height });
  form.createTextField('name').addToPage(page, at(720));
  form.createCheckBox('agree').addToPage(page, at(670, 22, 60, 22));
  const colour = form.createRadioGroup('colour');
  colour.addOptionToPage('Red', page, at(630, 22, 60, 22));
  colour.addOptionToPage('Blue', page, at(630, 22, 100, 22));
  const size = form.createDropdown('size');
  size.addOptions(['Small', 'Large']);
  size.select('Small');
  size.addToPage(page, at(590));
  const fruit = form.createOptionList('fruit');
  fruit.addOptions(['Apple', 'Banana', 'Cherry']);
  fruit.addToPage(page, at(500, 70));
  const total = form.createTextField('total');
  total.addToPage(page, at(450));
  total.acroField.dict.set(PDFName.of('AA'), doc.context.obj({ C: { S: 'JavaScript', JS: PDFString.of('event.value = 1;') } }));
  form.acroForm.dict.set(PDFName.of('CO'), doc.context.obj([total.ref]));
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

app.whenReady().then(async () => {
  console.log('saving: changes, the Save button and the questions about them');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    const file = await makePdf(`Save-${theme}.pdf`, 2);
    const original = fs.readFileSync(file);
    const edited = Buffer.concat([original, Buffer.from('\n% edited\n%%EOF\n')]);
    const editedAgain = Buffer.concat([edited, Buffer.from('% edited again\n%%EOF\n')]);
    const workspace = fresh();
    const win = await openAndWait(workspace, file);
    const token = (await js(win, `workspaceApi.state()`)).documents[0].token;
    const put = (bytes) => js(win, `workspaceApi.putRevision(${JSON.stringify(token)}, Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (c) => c.charCodeAt(0)))`);
    const state = () => js(win, `({ dot: !document.getElementById('docdot').hidden, button: !document.getElementById('savebtn').hidden, title: document.getElementById('savebtn').title, saved: document.getElementById('docsaved').classList.contains('on') ? document.getElementById('docsaved').textContent : '',
      card: document.querySelector('.veil h3')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join(), note: document.querySelector('.veil .note')?.textContent ?? '', pages: document.querySelectorAll('.page canvas').length })`);
    let st = await state();
    check(`${theme}: a document with no changes shows no dot and no Save button`, !st.dot && !st.button && st.card === '', JSON.stringify(st));
    check(`${theme}: and the app is told nothing is left to save`, workspace.unsaved() === false);

    await put(edited);
    await until('the Save button', async () => (await state()).button);
    st = await state();
    check(`${theme}: a change shows the dot after the name and the Save button, and the file on disk is as it was`, st.dot && st.button && st.title === 'Save (Ctrl+S)' && fs.readFileSync(file).equals(original), JSON.stringify(st));
    check(`${theme}: and the app is told there are changes to save`, workspace.unsaved() === true);

    await press(win, 's', ['control']);
    await until('the question', async () => (await state()).card !== '');
    st = await state();
    check(`${theme}: the first Save over a file asks once whether to replace it`, st.card === 'Replace the original?' && st.buttons === 'Cancel,Save a copy,Replace' && st.note === `Save over Save-${theme}.pdf, or keep it as it is and save a copy.` && fs.readFileSync(file).equals(original), JSON.stringify(st));
    await shot(win, `workspace-replace-${theme}.png`);
    await press(win, 'Escape');
    st = await state();
    check(`${theme}: Esc answers no: nothing is written and the changes are still there`, st.card === '' && st.dot && fs.readFileSync(file).equals(original), JSON.stringify(st));

    await press(win, 's', ['control']);
    await until('the question', async () => (await state()).card !== '');
    await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Replace').click()`);
    // Windows PowerShell does the replacing, and its first start on a hosted runner has taken over 20 s.
    await until('the save', async () => !(await state()).button, 90000);
    st = await state();
    check(`${theme}: Replace saves over the file, the dot and the button go and Saved shows`, fs.readFileSync(file).equals(edited) && !st.dot && !st.button && st.saved === 'Saved' && st.card === '', JSON.stringify(st));
    await shot(win, `workspace-saved-${theme}.png`);
    check(`${theme}: no program is left holding a temporary file`, fs.readdirSync(root).filter((n) => n.endsWith('.tmp')).length === 0);

    await put(editedAgain);
    await until('the Save button', async () => (await state()).button);
    await press(win, 's', ['control']);
    await until('the save', async () => !(await state()).button);
    check(`${theme}: the second Save does not ask again`, fs.readFileSync(file).equals(editedAgain) && (await state()).card === '');

    const undone = await js(win, `workspaceApi.undo(${JSON.stringify(token)})`);
    await until('the page drawn again', async () => (await state()).pages > 0 && (await state()).button);
    st = await state();
    check(`${theme}: undo gives back the earlier version, is a change to save, and the pages are drawn again`, undone.info.size === edited.length && st.button && st.pages > 0, JSON.stringify([undone, st]));
    await js(win, `workspaceApi.redo(${JSON.stringify(token)})`);
    await until('nothing to save and the pages drawn', async () => { const now = await state(); return !now.button && now.pages > 0; });

    await put(edited);
    await until('the Save button', async () => (await state()).button);

    win.close();
    await until('the question', async () => !win.isDestroyed() && (await state()).card !== '');
    st = await state();
    check(`${theme}: closing the window with changes asks first, and the window stays`, !win.isDestroyed() && st.card === `Save changes to Save-${theme}.pdf?` && st.buttons === "Cancel,Don't save,Save", JSON.stringify(st));
    await shot(win, `workspace-close-${theme}.png`);
    await press(win, 'Escape');
    check(`${theme}: Esc cancels, nothing is closed and nothing is written`, !win.isDestroyed() && (await state()).dot && fs.readFileSync(file).equals(editedAgain));
    win.close();
    await until('the question', async () => (await state()).card !== '');
    await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === "Don't save").click()`);
    await until('the window gone', () => win.isDestroyed());
    check(`${theme}: Don't save closes the window and leaves the file as it was`, win.isDestroyed() && fs.readFileSync(file).equals(editedAgain) && BrowserWindow.getAllWindows().length === 0);
  }

  console.log('saving a copy: it opens in place of the document');
  {
    const realSave = dialog.showSaveDialog;
    const answerWith = (target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); };
    const names = (win) => js(win, `workspaceApi.state()`).then((state) => state.documents.map((d) => d.name).join('|'));
    const tokenOf = async (win, name) => (await js(win, `workspaceApi.state()`)).documents.find((d) => d.name === name).token;
    const edit = (win, token, bytes) => js(win, `workspaceApi.putRevision(${JSON.stringify(token)}, Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (c) => c.charCodeAt(0)))`);
    const buttons = (win) => js(win, `({ save: !document.getElementById('savebtn').hidden, dot: !document.getElementById('docdot').hidden, tabs: document.querySelectorAll('#tabs .tab').length })`);
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const file = await makePdf(`Copy-source-${theme}.pdf`, 2);
      const other = await makePdf(`Copy-other-${theme}.pdf`, 1);
      const original = fs.readFileSync(file);
      const edited = Buffer.concat([original, Buffer.from('\n% edited\n%%EOF\n')]);
      const workspace = fresh();
      const win = await openAndWait(workspace, other);
      await workspace.open([file]);
      await until('both documents', async () => (await names(win)) === `Copy-other-${theme}.pdf|Copy-source-${theme}.pdf`);
      await edit(win, await tokenOf(win, `Copy-source-${theme}.pdf`), edited);
      await until('the Save button', async () => (await buttons(win)).save);
      const copy = path.join(root, `Copy-of-${theme}.pdf`);
      answerWith(copy);
      await press(win, 'S', ['control', 'shift']);
      await until('the copy open', async () => (await names(win)) === `Copy-other-${theme}.pdf|Copy-of-${theme}.pdf`);
      await until('the copy shown', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
      const now = await buttons(win);
      check(`${theme}: Ctrl+Shift+S writes the copy, opens it in a tab of its own and closes the document it came from`, fs.readFileSync(copy).equals(edited) && fs.readFileSync(file).equals(original) && (await names(win)) === `Copy-other-${theme}.pdf|Copy-of-${theme}.pdf` && now.tabs === 2, JSON.stringify([await names(win), now]));
      check(`${theme}: the copy is shown, with nothing to save, and the window says its name`, win.getTitle() === `Copy-of-${theme}.pdf - Pomelo` && !now.save && !now.dot, JSON.stringify([win.getTitle(), now]));
      await closeAndWait(win);

      const alone = await makePdf(`Copy-alone-${theme}.pdf`, 1);
      const second = await openAndWait(fresh(), alone);
      await edit(second, await tokenOf(second, `Copy-alone-${theme}.pdf`), Buffer.concat([fs.readFileSync(alone), Buffer.from('\n% edited\n%%EOF\n')]));
      await until('the Save button', async () => (await buttons(second)).save);
      const lone = path.join(root, `Copy-lone-${theme}.pdf`);
      answerWith(lone);
      await press(second, 'S', ['control', 'shift']);
      await until('the copy open', async () => (await names(second)) === `Copy-lone-${theme}.pdf`);
      check(`${theme}: with the one document in the window the copy takes its place and the window stays`, !second.isDestroyed() && fs.existsSync(lone) && fs.readFileSync(lone).length > 0, JSON.stringify(await names(second)));
      await closeAndWait(second);

      const first = await makePdf(`Copy-first-${theme}.pdf`, 1);
      const target = await makePdf(`Copy-target-${theme}.pdf`, 3);
      const workspaceTwo = fresh();
      const third = await openAndWait(workspaceTwo, first);
      await workspaceTwo.open([target]);
      await until('both documents', async () => (await names(third)).split('|').length === 2);
      const wrote = Buffer.concat([fs.readFileSync(first), Buffer.from('\n% mine\n%%EOF\n')]);
      await js(third, `document.querySelector('#tabs .tab').click()`);
      await until('the first tab', async () => third.getTitle() === `Copy-first-${theme}.pdf - Pomelo`);
      await edit(third, await tokenOf(third, `Copy-first-${theme}.pdf`), wrote);
      await until('the Save button', async () => (await buttons(third)).save);
      answerWith(target);
      await press(third, 'S', ['control', 'shift']);
      await until('the document closed', async () => (await names(third)) === `Copy-target-${theme}.pdf`);
      await until('the target shown again', () => js(third, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
      check(`${theme}: a copy saved over a file that is open in another tab shows that file as it is now, in that tab`, fs.readFileSync(target).equals(wrote) && third.getTitle() === `Copy-target-${theme}.pdf - Pomelo` && !(await buttons(third)).save, JSON.stringify([await names(third), third.getTitle()]));
      const mine = await makePdf(`Copy-mine-${theme}.pdf`, 1);
      await workspaceTwo.open([mine]);
      await until('both documents', async () => (await names(third)).split('|').length === 2);
      const unsaved = Buffer.concat([fs.readFileSync(target), Buffer.from('\n% not saved\n%%EOF\n')]);
      await edit(third, await tokenOf(third, `Copy-target-${theme}.pdf`), unsaved);
      const before = fs.readFileSync(target);
      notices.length = 0;
      await press(third, 'S', ['control', 'shift']);
      await until('the notice', () => notices.length > 0);
      const kept = (await js(third, `workspaceApi.state()`)).documents.find((d) => d.name === `Copy-target-${theme}.pdf`);
      check(`${theme}: a copy is not saved over a file whose tab has changes, and it says why`, fs.readFileSync(target).equals(before) && kept?.dirty && notices[0]?.detail === `Copy-target-${theme}.pdf has changes in another tab. Save it there first.`, JSON.stringify([notices, kept]));
      third.destroy();
      await until('the window gone', () => third.isDestroyed());

      const closing = await makePdf(`Copy-closing-${theme}.pdf`, 1);
      const fourth = await openAndWait(fresh(), closing);
      await edit(fourth, await tokenOf(fourth, `Copy-closing-${theme}.pdf`), Buffer.concat([fs.readFileSync(closing), Buffer.from('\n% edited\n%%EOF\n')]));
      const later = path.join(root, `Copy-closing-saved-${theme}.pdf`);
      answerWith(later);
      fourth.close();
      await until('the question', () => js(fourth, `!!document.querySelector('.veil h3')`));
      await js(fourth, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Save').click()`);
      await until('the replace question', () => js(fourth, `document.querySelector('.veil h3')?.textContent === 'Replace the original?'`));
      await js(fourth, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Save a copy').click()`);
      await until('the window gone', () => fourth.isDestroyed());
      check(`${theme}: a copy saved while the window is closing is written and the window closes, with nothing opened`, fs.existsSync(later) && BrowserWindow.getAllWindows().length === 0);
    }
    dialog.showSaveDialog = realSave;
    nativeTheme.themeSource = 'light';
  }

  console.log('convert: the More menu, the formats card and the question about changes');
  {
    const realSave = dialog.showSaveDialog;
    const formats = [{ id: 'docx', ext: 'docx', group: 'doc', label: 'DOCX' }, { id: 'png', ext: 'png', group: 'image', label: 'PNG' }, { id: 'txt', ext: 'txt', group: 'doc', label: 'TXT' }];
    const moreItems = (win) => js(win, `[...document.querySelectorAll('.moregroup .menu .mi')].map((b) => b.textContent)`);
    const card = (win) => js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .formats button, .veil .row button')].map((b) => b.querySelector('small')?.textContent ?? b.textContent).join(), icons: document.querySelectorAll('.veil .formats .cicon .badge').length })`);
    const openMore = (win) => js(win, `document.querySelector('.moregroup .tool').click()`);
    const pickMore = (win, text) => js(win, `[...document.querySelectorAll('.moregroup .menu .mi')].find((b) => b.textContent.startsWith(${JSON.stringify(text)})).click()`);
    const pickCard = (win, text) => js(win, `[...document.querySelectorAll('.veil button')].find((b) => b.firstChild.textContent === ${JSON.stringify(text)}).click()`);
    const put = (win, token, bytes) => js(win, `workspaceApi.putRevision(${JSON.stringify(token)}, Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (c) => c.charCodeAt(0)))`);
    const startConvert = async (win, format) => {
      await openMore(win);
      await pickMore(win, 'Convert to');
      await until('the card', async () => (await card(win)).title !== '');
      if (format) await pickCard(win, format);
    };
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const file = await makePdf(`Convert-${theme}.pdf`, 2);
      const original = fs.readFileSync(file);
      const edited = Buffer.concat([original, Buffer.from('\n% edited\n%%EOF\n')]);
      converted.length = 0;
      const win = await openAndWait(fresh({ targetsFor: () => formats }), file);
      const token = (await js(win, `workspaceApi.state()`)).documents[0].token;
      check(`${theme}: the dock has a More button, closed, with its menu hidden`, await js(win, `(() => { const b = document.querySelector('.moregroup .tool'); return b.title === 'More' && b.getAttribute('aria-expanded') === 'false' && document.querySelector('.moregroup .menu').hidden; })()`));
      await openMore(win);
      check(`${theme}: More lists Convert to…, Flatten annotations… and Save a copy with its shortcut and nothing else`, JSON.stringify(await moreItems(win)) === JSON.stringify(['Convert to…›', 'Flatten annotations…', 'Save a copyCtrl+Shift+S']), JSON.stringify(await moreItems(win)));
      await sleep(700);
      await shot(win, `workspace-more-${theme}.png`);
      await press(win, 'Escape');
      check(`${theme}: Esc closes the More menu`, await js(win, `document.querySelector('.moregroup .menu').hidden`));
      await openMore(win);
      await js(win, `document.querySelector('.zoom').click()`);
      check(`${theme}: opening the View menu closes the More menu`, await js(win, `document.querySelector('.moregroup .menu').hidden && !document.querySelector('.zoomgroup .menu').hidden`));
      await js(win, `document.querySelector('.zoom').click()`);

      await startConvert(win);
      let now = await card(win);
      check(`${theme}: Convert to… opens a card with the formats the wheel offers, each drawn as its file icon with its name below, and Cancel`, now.title === 'Convert to' && now.buttons === 'DOCX,PNG,TXT,Cancel' && now.icons === 3, JSON.stringify(now));
      await sleep(700);
      await shot(win, `workspace-convert-${theme}.png`);
      await press(win, 'Escape');
      check(`${theme}: Esc closes the card and nothing is converted`, (await card(win)).title === '' && converted.length === 0);

      await startConvert(win, 'PNG');
      await until('the job', () => converted.length === 1, 3000);
      check(`${theme}: choosing a format converts the file as it is, with no question when nothing has changed`, JSON.stringify(converted) === JSON.stringify([[file, 'png']]) && (await card(win)).title === '', JSON.stringify(converted));
      await js(win, `workspaceApi.convert(${JSON.stringify(token)}, 'exe')`);
      await sleep(200);
      check(`${theme}: a format the wheel does not offer for the file starts nothing`, converted.length === 1);

      await put(win, token, edited);
      await until('the Save button', () => js(win, `!document.getElementById('savebtn').hidden`));
      await startConvert(win, 'DOCX');
      await until('the question', async () => (await card(win)).title === 'Save your changes before converting?');
      now = await card(win);
      check(`${theme}: a changed document asks to save first, with Cancel, Save a copy and Save`, now.buttons === 'Cancel,Save a copy,Save', JSON.stringify(now));
      await sleep(700);
      await shot(win, `workspace-convert-save-${theme}.png`);
      await pickCard(win, 'Cancel');
      await sleep(200);
      check(`${theme}: Cancel converts nothing and writes nothing`, converted.length === 1 && fs.readFileSync(file).equals(original) && (await card(win)).title === '');

      const copy = path.join(root, `Convert-copy-${theme}.pdf`);
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
      await startConvert(win, 'DOCX');
      await until('the question', async () => (await card(win)).title === 'Save your changes before converting?');
      await pickCard(win, 'Save a copy');
      await until('the job', () => converted.length === 2, 8000);
      check(`${theme}: Save a copy writes the copy, leaves the file as it was and converts the copy`, JSON.stringify(converted[1]) === JSON.stringify([copy, 'docx']) && fs.readFileSync(copy).equals(edited) && fs.readFileSync(file).equals(original), JSON.stringify(converted));
      await closeAndWait(win);

      const second = await openAndWait(fresh({ targetsFor: () => formats }), file);
      await put(second, (await js(second, `workspaceApi.state()`)).documents[0].token, edited);
      await until('the Save button', () => js(second, `!document.getElementById('savebtn').hidden`));
      await startConvert(second, 'TXT');
      await until('the question', async () => (await card(second)).title === 'Save your changes before converting?');
      await pickCard(second, 'Save');
      await until('the replace question', async () => (await card(second)).title === 'Replace the original?');
      await pickCard(second, 'Replace');
      await until('the job', () => converted.length === 3, 8000);
      check(`${theme}: Save replaces the file and then converts it`, JSON.stringify(converted[2]) === JSON.stringify([file, 'txt']) && fs.readFileSync(file).equals(edited), JSON.stringify(converted));
      await closeAndWait(second);
    }
    dialog.showSaveDialog = realSave;
    nativeTheme.themeSource = 'light';

    const plain = await makePdf('Convert-none.pdf', 1);
    notices.length = 0;
    const none = await openAndWait(fresh({ targetsFor: () => [], explainNoTargets: () => ({ title: 'No converter available for .pdf files', detail: 'Open Pomelo settings to see which engines to add.' }) }), plain);
    await openMore(none);
    await pickMore(none, 'Convert to');
    await sleep(500);
    check("with nothing to convert to, Convert to… shows the wheel's explanation in the corner and no card", (await card(none)).title === '' && notices.length === 1 && notices[0].title === 'No converter available for .pdf files', JSON.stringify([notices, await card(none)]));
    await closeAndWait(none);

    notices.length = 0;
    const real = await openAndWait(fresh(), plain);
    const expected = targetsFor([plain]).map((t) => t.label);
    await openMore(real);
    await pickMore(real, 'Convert to');
    await until('the card or the notice', async () => (await card(real)).title !== '' || notices.length > 0, 5000);
    const offered = (await card(real)).buttons.split(',').filter((text) => text && text !== 'Cancel');
    check('the card offers what the wheel offers for the same file under the engines installed here, in the same order, or its explanation when there are none', JSON.stringify(offered) === JSON.stringify(expected) && notices.length === (expected.length ? 0 : 1), JSON.stringify([offered, expected, notices]));
    await closeAndWait(real);
    notices.length = 0;
  }

  {
    const file = await makePdf('Save-and-close.pdf', 1);
    const original = fs.readFileSync(file);
    const edited = Buffer.concat([original, Buffer.from('\n% edited\n%%EOF\n')]);
    const win = await openAndWait(fresh(), file);
    const token = (await js(win, `workspaceApi.state()`)).documents[0].token;
    await js(win, `workspaceApi.putRevision(${JSON.stringify(token)}, Uint8Array.from(atob(${JSON.stringify(edited.toString('base64'))}), (c) => c.charCodeAt(0)))`);
    win.close();
    await until('the question', () => js(win, `!!document.querySelector('.veil h3')`));
    await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Save').click()`);
    await until('the replace question', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Replace the original?'`));
    await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Replace').click()`);
    await until('the window gone', () => win.isDestroyed());
    check('Save in the question about closing saves the file and then closes the window', win.isDestroyed() && fs.readFileSync(file).equals(edited));

    const other = await makePdf('Changed-elsewhere.pdf', 1);
    const copyOf = fs.readFileSync(other);
    const second = await openAndWait(fresh(), other);
    const key = (await js(second, `workspaceApi.state()`)).documents[0].token;
    await js(second, `workspaceApi.putRevision(${JSON.stringify(key)}, Uint8Array.from(atob(${JSON.stringify(Buffer.concat([copyOf, Buffer.from('\n% mine\n%%EOF\n')]).toString('base64'))}), (c) => c.charCodeAt(0)))`);
    const theirs = Buffer.concat([copyOf, Buffer.from('\n% theirs, written by another program\n%%EOF\n')]);
    fs.writeFileSync(other, theirs);
    await press(second, 's', ['control']);
    await until('the question', () => js(second, `!!document.querySelector('.veil h3')`));
    await js(second, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Replace').click()`);
    await until('the changed question', () => js(second, `document.querySelector('.veil h3')?.textContent.endsWith('changed by another program.')`));
    const ask = await js(second, `({ title: document.querySelector('.veil h3').textContent, buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join() })`);
    check('a file another program changed is not saved over: the page says so and offers Cancel, Reload and Save a copy', ask.title === 'Changed-elsewhere.pdf was changed by another program.' && ask.buttons === 'Cancel,Reload,Save a copy' && fs.readFileSync(other).equals(theirs), JSON.stringify(ask));
    await js(second, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Reload').click()`);
    await until('the change gone', async () => !(await js(second, `!document.getElementById('savebtn').hidden`)));
    check('Reload forgets the changes and the file is as the other program left it', fs.readFileSync(other).equals(theirs) && !(await js(second, `!document.getElementById('savebtn').hidden`)));
    await closeAndWait(second);
  }

  console.log('a save that fails, and closing with several documents');
  {
    const card = (win) => js(win, `document.querySelector('.veil h3')?.textContent ?? ''`);
    const answer = (win, text) => js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
    const asked = (win, title) => until(title, async () => (await card(win)) === title, 5000);
    const typed = (win, text) => js(win, `(() => { const f = document.querySelector('.textWidgetAnnotation input[name="name"]'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const edit = async (win, file) => {
      const token = (await js(win, `workspaceApi.state()`)).documents.find((d) => d.name === path.basename(file)).token;
      const bytes = Buffer.concat([fs.readFileSync(file), Buffer.from('\n% edited\n%%EOF\n')]).toString('base64');
      await js(win, `workspaceApi.putRevision(${JSON.stringify(token)}, Uint8Array.from(atob(${JSON.stringify(bytes)}), (c) => c.charCodeAt(0)))`);
    };
    const { writeFile, copyFile } = fs.promises;
    const refuse = () => Promise.reject(Object.assign(new Error("EIO: i/o error, open 'C:\\\\Users\\\\me\\\\x.pdf'"), { code: 'EIO' }));
    notices.length = 0;

    const form = await makeFormPdf('Form-refused.pdf');
    const before = fs.readFileSync(form);
    const win = await openAndWait(fresh({ hasPdfEngine: () => false }), form);
    await until('the form', () => js(win, `!!document.querySelector('.textWidgetAnnotation input[name="name"]')`));
    await typed(win, 'Mina');
    await until('the Save button', () => js(win, `!document.getElementById('savebtn').hidden`));
    fs.promises.writeFile = (to, ...rest) => (/revision-/.test(String(to)) ? refuse() : writeFile(to, ...rest));
    win.close();
    await asked(win, 'Save changes to Form-refused.pdf?');
    await answer(win, 'Save');
    await until('the notice', () => notices.length > 0, 5000);
    check('without the PDF engine, a version that cannot be written says so in the corner, with no path in it', JSON.stringify(notices) === JSON.stringify([{ title: "Can't make this change", detail: 'The new version could not be written.' }]), JSON.stringify(notices));
    fs.promises.writeFile = writeFile;
    notices.length = 0;
    win.close();
    check('the window stays with its changes, and closing it asks again', await asked(win, 'Save changes to Form-refused.pdf?') && fs.readFileSync(form).equals(before));
    await answer(win, 'Save');
    await asked(win, 'Replace the original?');
    fs.promises.copyFile = (from, to, ...rest) => (/\.tmp$/.test(String(to)) ? refuse() : copyFile(from, to, ...rest));
    await answer(win, 'Replace');
    await until('the notice', () => notices.length > 0, 5000);
    fs.promises.copyFile = copyFile;
    check('a file that cannot be written says so too, and is as it was', JSON.stringify(notices) === JSON.stringify([{ title: "Can't save", detail: 'The file could not be written.' }]) && fs.readFileSync(form).equals(before), JSON.stringify(notices));
    win.close();
    check('and closing asks once more', await asked(win, 'Save changes to Form-refused.pdf?'));
    await answer(win, "Don't save");
    await until('the window gone', () => win.isDestroyed());

    const gone = await makePdf('Gone.pdf', 1);
    const second = await openAndWait(fresh(), gone);
    await edit(second, gone);
    await until('the Save button', () => js(second, `!document.getElementById('savebtn').hidden`));
    fs.rmSync(gone);
    notices.length = 0;
    await press(second, 's', ['control']);
    await asked(second, 'Replace the original?');
    await answer(second, 'Replace');
    await asked(second, 'Gone.pdf was changed by another program.');
    await answer(second, 'Reload');
    await until('the notice', () => notices.length > 0, 5000);
    check('Reload of a file that is gone says so and keeps the document with its changes', JSON.stringify(notices) === JSON.stringify([{ title: "Can't open this file", detail: 'The file is no longer there.' }]) && await js(second, `!document.getElementById('savebtn').hidden && document.querySelectorAll('.page canvas').length > 0`), JSON.stringify(notices));
    await closeAndWait(second);
    await answer(second, "Don't save");
    await until('the window gone', () => second.isDestroyed());

    const first = await makePdf('Closing-first.pdf', 1);
    const last = await makeFormPdf('Closing-form.pdf');
    const workspace = fresh({ hasPdfEngine: () => false });
    const third = await openAndWait(workspace, first);
    await edit(third, first);
    await workspace.open([last]);
    await until('the form', () => js(third, `!!document.querySelector('.textWidgetAnnotation input[name="name"]')`));
    await typed(third, 'Mina');
    await until('two documents with changes', () => js(third, `document.querySelectorAll('#tabs .tab').length === 2 && !document.getElementById('savebtn').hidden`));
    // Writing what was typed takes a moment here, in which the question must wait.
    fs.promises.writeFile = async (to, ...rest) => { if (/revision-/.test(String(to))) await sleep(1000); return writeFile(to, ...rest); };
    third.close();
    await asked(third, 'Save changes to Closing-first.pdf?');
    check('closing with changes in several documents shows each one before it asks about it', third.getTitle() === 'Closing-first.pdf - Pomelo', third.getTitle());
    fs.promises.writeFile = writeFile;
    await answer(third, "Don't save");
    await asked(third, 'Save changes to Closing-form.pdf?');
    check('and the next one too', third.getTitle() === 'Closing-form.pdf - Pomelo', third.getTitle());
    await answer(third, "Don't save");
    await until('the window gone', () => third.isDestroyed());
    check('and then closes', third.isDestroyed());
    if (!third.isDestroyed()) third.destroy();
  }

  console.log('flattening annotations');
  {
    const realSave = dialog.showSaveDialog;
    const pickFlatten = async (win) => {
      await js(win, `document.querySelector('.moregroup .tool').click()`);
      await js(win, `[...document.querySelectorAll('.moregroup .menu .mi')].find((b) => b.textContent === 'Flatten annotations…').click()`);
      await until('the card', () => js(win, `!!document.querySelector('.veil h3')`));
    };
    const asked = (win) => js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', note: document.querySelector('.veil .note')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join() })`);
    const answer = (win, text) => js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
    const state = (win) => js(win, `({ markers: document.querySelectorAll('.cmark').length, save: !document.getElementById('savebtn').hidden, drawn: !!document.querySelector('.page[data-loaded="true"] canvas') })`);
    const settled = (win, markers, save) => until(`${markers} markers`, async () => { const now = await state(win); return now.markers === markers && now.save === save && now.drawn; });
    const annotationsIn = async (file) => (await PDFDocument.load(fs.readFileSync(file))).getPage(0).node.Annots()?.size() ?? 0;

    const unequipped = await openAndWait(fresh({ solid: true, hasPdfEngine: () => false }), await makeCommentsPdf('Flatten-none.pdf'));
    await pickFlatten(unequipped);
    const offer = await asked(unequipped);
    check('without the PDF engine, Flatten annotations… offers to install it', offer.title === 'Editing needs the PDF engine' && offer.buttons === 'Not now,Install', JSON.stringify(offer));
    await answer(unequipped, 'Not now');
    await sleep(300);
    check('and Not now leaves the document as it was', (await asked(unequipped)).title === '' && !(await state(unequipped)).save);
    await closeAndWait(unequipped);

    if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
    else {
      for (const theme of ['light', 'dark']) {
        nativeTheme.themeSource = theme;
        const file = await makeCommentsPdf(`Flatten-${theme}.pdf`);
        const original = fs.readFileSync(file);
        notices.length = 0;
        const win = await openAndWait(fresh({ solid: true }), file);
        await settled(win, 3, false);
        await pickFlatten(win);
        const card = await asked(win);
        check(`${theme}: Flatten annotations… asks first, saying what becomes of the marks and the comments`, card.title === 'Flatten all annotations?' && card.note === 'Highlights, drawings and text boxes become part of the pages and can no longer be edited. Comments are removed. You can undo this until you save.' && card.buttons === 'Cancel,Flatten', JSON.stringify(card));
        await sleep(700);
        await shot(win, `workspace-flatten-${theme}.png`);
        await answer(win, 'Cancel');
        await sleep(400);
        check(`${theme}: Cancel changes nothing`, (await state(win)).markers === 3 && !(await state(win)).save);

        await js(win, `document.querySelector('.cmark').click()`);
        await js(win, `document.querySelector('.ccard .cok').click()`);
        await js(win, `document.querySelector('.ccard textarea').value = 'Typed just before flattening'`);
        await pickFlatten(win);
        await answer(win, 'Flatten');
        await settled(win, 0, true);
        await sleep(700);
        await shot(win, `workspace-flattened-${theme}.png`);
        check(`${theme}: Flatten takes every comment, also one still being typed, and leaves an unsaved change`, (await state(win)).markers === 0 && (await state(win)).save && notices.length === 0 && fs.readFileSync(file).equals(original), JSON.stringify([await state(win), notices]));
        await js(win, `document.querySelector('.editpill button').click()`);
        await settled(win, 3, false);
        check(`${theme}: Undo brings the annotations back`, (await state(win)).markers === 3, JSON.stringify(await state(win)));
        await js(win, `document.querySelectorAll('.editpill button')[1].click()`);
        await settled(win, 0, true);
        await press(win, 's', ['control']);
        await until('the replace question', async () => (await asked(win)).title === 'Replace the original?');
        await answer(win, 'Replace');
        await until('saved', async () => !(await state(win)).save);
        check(`${theme}: the saved file holds no annotation`, (await annotationsIn(file)) === 0, String(await annotationsIn(file)));

        await pickFlatten(win);
        await answer(win, 'Flatten');
        await until('the notice', () => notices.length > 0);
        check(`${theme}: with nothing left to flatten the corner of the screen says so, and nothing changes`, notices.length === 1 && notices[0].title === "Can't make this change" && notices[0].detail === 'There are no annotations to flatten' && !(await state(win)).save, JSON.stringify(notices));
        notices.length = 0;
        await closeAndWait(win);
      }
      nativeTheme.themeSource = 'light';

      const win = await openAndWait(fresh({ solid: true }), await makeCommentsPdf('Flatten-grid.pdf'));
      await settled(win, 3, false);
      await press(win, 'p');
      await until('the grid', () => js(win, `document.querySelectorAll('.pgrid .cell canvas').length === 2`));
      await pickFlatten(win);
      await answer(win, 'Flatten');
      await until('the change', async () => (await state(win)).save);
      await sleep(900);
      const grid = await js(win, `({ up: !!document.querySelector('.pgrid')?.offsetParent, cells: document.querySelectorAll('.pgrid .cell canvas').length, dock: !document.querySelector('.dockwrap').hidden })`);
      check('flattening from the Pages grid leaves the grid up with the dock', grid.up && grid.cells === 2 && grid.dock && notices.length === 0, JSON.stringify([grid, notices]));
      await press(win, 'Escape');
      await settled(win, 0, true);
      check('and the pages read afterwards have no marker', (await state(win)).markers === 0);
      win.destroy();
    }
    dialog.showSaveDialog = realSave;
    notices.length = 0;
  }

  console.log('removing hidden information');
  if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
  else {
    const realSave = dialog.showSaveDialog;
    const makeHiddenPdf = async (name) => {
      const file = await makeCommentsPdf(name);
      const doc = await PDFDocument.load(fs.readFileSync(file));
      doc.setTitle('Hidden title');
      await doc.attach(Buffer.from('kept inside the file'), 'inside.txt', { mimeType: 'text/plain' });
      fs.writeFileSync(file, await doc.save());
      return file;
    };
    const asked = (win) => js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', note: document.querySelector('.veil .note')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join(), disabled: [...document.querySelectorAll('.veil .row button')].map((b) => b.disabled).join(), boxes: [...document.querySelectorAll('.veil .chk')].map((l) => l.textContent + ':' + l.querySelector('input').checked).join() })`);
    const answer = (win, text) => js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
    const state = (win) => js(win, `({ markers: document.querySelectorAll('.cmark').length, save: !document.getElementById('savebtn').hidden, drawn: !!document.querySelector('.page[data-loaded="true"] canvas') })`);
    const settled = (win, markers, save) => until(`${markers} markers`, async () => { const now = await state(win); return now.markers === markers && now.save === save && now.drawn; });
    const openRemove = async (win) => {
      await js(win, `[...document.querySelectorAll('#docbody .pillbtn')].find((b) => b.textContent === 'Remove…').click()`);
      await until('the card', () => js(win, `!!document.querySelector('.veil h3')`));
    };
    const tick = (win, label) => js(win, `[...document.querySelectorAll('.veil .chk')].find((l) => l.textContent === ${JSON.stringify(label)}).click()`);

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const file = await makeHiddenPdf(`Hidden-${theme}.pdf`);
      const win = await openAndWait(fresh({ solid: true }), file);
      await settled(win, 3, false);
      await press(win, 'd', ['control']);
      await until('the facts', () => js(win, `[...document.querySelectorAll('#docbody h4')].some((h) => h.textContent === 'Security')`));
      await sleep(600);
      const row = await js(win, `(() => { const s = [...document.querySelectorAll('#docbody section')].find((c) => c.querySelector('h4').textContent === 'Security'); const b = s.querySelector('.pillbtn'); const rect = b.getBoundingClientRect(); const label = b.parentElement.previousElementSibling; return { label: label.textContent, text: b.textContent, left: Math.round(rect.left - s.querySelector('.facts > span:nth-child(2)').getBoundingClientRect().left), middle: Math.abs((label.getBoundingClientRect().top + label.getBoundingClientRect().bottom) / 2 - (rect.top + rect.bottom) / 2), fill: getComputedStyle(b).backgroundColor, ink: getComputedStyle(b).color }; })()`);
      check(`${theme}: the Security card ends with a Hidden information row whose Remove… button starts where the other values do and is level with the middle of its label`, row.label === 'Hidden information' && row.text === 'Remove…' && row.left === 0 && row.middle < 1, JSON.stringify(row));
      check(`${theme}: the Remove… button is filled with Pomelo's button colour and has white text, so it stands out from the card in both themes`, row.fill === 'rgb(191, 47, 79)' && row.ink === 'rgb(255, 255, 255)', JSON.stringify(row));
      await openRemove(win);
      await sleep(700);
      const card = await asked(win);
      check(`${theme}: Remove… asks what to remove, with six boxes in order and the first four ticked`, card.title === 'Remove hidden information' && card.note === 'Removes information kept inside the file. Text and pictures on the pages stay.' && card.boxes === 'Document information:true,Attachments:true,Scripts:true,Thumbnails:true,Comments:false,Hidden text:false' && card.buttons === 'Cancel,Remove' && card.disabled === 'false,false', JSON.stringify(card));
      await shot(win, `workspace-hidden-${theme}.png`);
      for (const label of ['Document information', 'Attachments', 'Scripts', 'Thumbnails']) await tick(win, label);
      check(`${theme}: with nothing ticked Remove cannot be pressed`, (await asked(win)).disabled === 'false,true', JSON.stringify(await asked(win)));
      await press(win, 'Escape');
      await sleep(400);
      check(`${theme}: Esc closes the card and changes nothing`, (await asked(win)).title === '' && !(await state(win)).save);
      await js(win, `document.getElementById('docbody').scrollTop = document.getElementById('docbody').scrollHeight`);
      await sleep(500);
      await shot(win, `workspace-security-${theme}.png`);

      await openRemove(win);
      await answer(win, 'Remove');
      await sleep(1200);
      await settled(win, 3, true);
      check(`${theme}: Remove with the defaults makes an unsaved change and leaves the comments`, (await state(win)).markers === 3 && (await state(win)).save, JSON.stringify(await state(win)));
      await press(win, 's', ['control']);
      await until('the replace question', async () => (await asked(win)).title === 'Replace the original?');
      await answer(win, 'Replace');
      await until('saved', async () => !(await state(win)).save);
      const saved = await PDFDocument.load(fs.readFileSync(file));
      const bytes = fs.readFileSync(file).toString('latin1');
      check(`${theme}: the saved file has neither the title nor the attached file`, saved.getPageCount() === 2 && !bytes.includes('Hidden title') && !bytes.includes('inside.txt') && !bytes.includes('kept inside the file'));

      await openRemove(win);
      for (const label of ['Document information', 'Attachments', 'Scripts', 'Thumbnails', 'Comments']) await tick(win, label);
      await answer(win, 'Remove');
      await settled(win, 0, true);
      check(`${theme}: ticking only Comments takes every comment marker away`, (await state(win)).markers === 0);
      win.destroy();
    }
    nativeTheme.themeSource = 'light';
    dialog.showSaveDialog = realSave;
    notices.length = 0;
  }

  console.log('filling in a form and signed documents');
  if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
  else {
    const realSave = dialog.showSaveDialog;
    const card = (win) => js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', note: document.querySelector('.veil .note')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join(), focused: document.activeElement.closest('.veil') ? document.activeElement.textContent : '' })`);
    const asked = (win, title) => until(title, async () => (await card(win)).title === title);
    const answer = async (win, text) => { await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`); await sleep(400); };
    const state = (win) => js(win, `({ save: !document.getElementById('savebtn').hidden, notes: [...document.querySelectorAll('.docnote span')].map((n) => n.textContent), tool: document.body.dataset.tool ?? '',
      undo: !document.querySelectorAll('.editpill button')[0].disabled, redo: !document.querySelectorAll('.editpill button')[1].disabled, clear: !document.querySelectorAll('.editpill button')[2].disabled })`);
    const field = (name, n = 0) => `document.querySelectorAll('.annotationLayer [name="${name}"]')[${n}]`;
    const ready = (win, name = 'name') => until(`the field ${name}`, () => js(win, `!!${field(name)} && !!document.querySelector('.page[data-loaded="true"] canvas')`));
    const clickField = async (win, name, n = 0) => {
      const at = await js(win, `(() => { const r = ${field(name, n)}.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
      await sleep(300);
    };
    const pick = (win, name, ...values) => js(win, `(() => { const s = ${field(name)}; for (const o of s.options) o.selected = ${JSON.stringify(values)}.includes(o.value); s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const filledIn = async (file) => {
      const form = (await PDFDocument.load(fs.readFileSync(file))).getForm();
      return JSON.stringify([form.getTextField('name').getText() ?? '', form.getCheckBox('agree').isChecked(), form.getRadioGroup('colour').getSelected() ?? '', form.getDropdown('size').getSelected().join(), form.getOptionList('fruit').getSelected().join()]);
    };
    const CALCULATES = 'Some fields in this form calculate values. Pomelo does not run scripts in documents, so those fields are not updated.';
    const ADDS = 'This document is signed. Pomelo adds your changes after the signed part, so what you replace or delete can still be found in the file. It does not check signatures.';
    const WARNS = 'This document is signed. PDF readers may report it as changed after signing. Continue?';
    const FORBIDS = 'The signer did not allow this kind of change. PDF readers will report the signature as broken by it. Continue?';
    const REWRITES = 'This change rewrites the whole file. The signatures in it will no longer match the document.';

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const file = await makeFormPdf(`Form-${theme}.pdf`);
      const empty = await filledIn(file);
      notices.length = 0;
      const win = await openAndWait(fresh({ solid: true }), file);
      await ready(win);
      check(`${theme}: a form opens with nothing to save`, !(await state(win)).save && (await state(win)).notes.length === 0, JSON.stringify(await state(win)));
      await press(win, 'v');
      await clickField(win, 'name');
      check(`${theme}: a field can be clicked while the Select tool is in hand`, await js(win, `document.activeElement === ${field('name')}`), await js(win, 'document.activeElement.outerHTML.slice(0, 200)'));
      await typeInto(win, 'Ahd');
      let now = await state(win);
      check(`${theme}: letters typed into it are text, not shortcuts, and leave something to save and to undo, and no markup to clear`, (await js(win, `${field('name')}.value`)) === 'Ahd' && now.tool === 'select' && now.save && now.undo && !now.clear, JSON.stringify(now));
      check(`${theme}: a form with calculated fields says once that no script runs`, now.notes.length === 1 && now.notes[0] === CALCULATES, JSON.stringify(now.notes));
      await js(win, 'document.activeElement.blur()');
      await press(win, 'Escape');
      await clickField(win, 'agree');
      await clickField(win, 'colour', 1);
      await pick(win, 'size', 'Large');
      await pick(win, 'fruit', 'Banana');
      await sleep(900);
      await shot(win, `workspace-form-${theme}.png`);
      const line = await inkContrast(win, '.docnote span');
      check(`${theme}: the line of information can be read`, line.ratio >= 4.5, JSON.stringify(line));
      await js(win, `document.querySelector('.docnote button').click()`);
      const asks = Number(/([\d.]+) Tf/.exec((await PDFDocument.load(fs.readFileSync(file))).getForm().getOptionList('fruit').acroField.getDefaultAppearance())[1]);
      const row = await js(win, `(() => { const s = ${field('fruit')}; const r = s.options[1].getBoundingClientRect(); return { size: parseFloat(getComputedStyle(s).fontSize) / (s.closest('.page').clientWidth / 595), x: r.right - 12, y: r.top + r.height / 2, width: innerWidth }; })()`);
      const capture = await win.webContents.capturePage();
      const k = capture.getSize().width / row.width;
      const [blue, green, red] = capture.toBitmap().subarray((Math.round(row.y * k) * capture.getSize().width + Math.round(row.x * k)) * 4);
      check(`${theme}: a list box has the text size the file asks, and its chosen row stays light blue when the list is left`, Math.abs(row.size - asks) < 0.1 && Math.abs(red - 153) < 8 && Math.abs(green - 193) < 8 && Math.abs(blue - 218) < 8, JSON.stringify({ asks, size: row.size, colour: [red, green, blue] }));
      await press(win, 'd', ['control']);
      await until('the facts', () => js(win, `[...document.querySelectorAll('#docbody h4')].some((h) => h.textContent === 'Security')`));
      await sleep(600);
      const spilled = await js(win, `[...document.querySelectorAll('#docbody .facts > span')].filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent)`);
      check(`${theme}: a long word in the Document panel wraps inside its card`, spilled.length === 0, JSON.stringify(spilled));
      await press(win, 'd', ['control']);
      await sleep(900);
      await press(win, 's', ['control']);
      await asked(win, 'Replace the original?');
      await sleep(500);
      // Read from the picture of the window: a field that is drawn over a card is not hit by a pointer while the card is open.
      const shared = await js(win, `(() => { const c = document.querySelector('.veil h3').parentElement.getBoundingClientRect(); const points = [];
        for (const s of document.querySelectorAll('.annotationLayer section')) { const f = s.getBoundingClientRect(); for (let y = Math.max(f.top, c.top) + 3; y < Math.min(f.bottom, c.bottom) - 3; y += 2) for (let x = Math.max(f.left, c.left) + 3; x < Math.min(f.right, c.right) - 3; x += 2) points.push([x, y]); }
        return { points, width: innerWidth }; })()`);
      const picture = await win.webContents.capturePage();
      const zoom = picture.getSize().width / shared.width;
      const pixels = picture.toBitmap();
      const tinted = shared.points.filter(([x, y]) => { const [b, , r] = pixels.subarray((Math.round(y * zoom) * picture.getSize().width + Math.round(x * zoom)) * 4); return r > 150 && b - r > 15; }).length;
      check(`${theme}: a card over a form is drawn above its fields`, shared.points.length > 50 && tinted === 0, `${shared.points.length} ${tinted}`);
      await shot(win, `workspace-form-card-${theme}.png`);
      await answer(win, 'Replace');
      await until('saved', async () => !(await state(win)).save);
      const saved = await filledIn(file);
      check(`${theme}: Save writes every value where another reader finds it`, saved === '["Ahd",true,"Blue","Large","Banana"]' && notices.length === 0, `${empty} ${saved} ${JSON.stringify(notices)}`);
      await ready(win);
      await sleep(900);
      const shownAgain = await js(win, `[${field('name')}.value, ${field('agree')}.checked, ${field('colour', 1)}.checked, ${field('size')}.value, ${field('fruit')}.value].join()`);
      check(`${theme}: the window shows them after reading the saved file, and does not say the line again`, shownAgain === 'Ahd,true,true,Large,Banana' && (await state(win)).notes.length === 0 && !(await state(win)).save, `${shownAgain} ${JSON.stringify(await state(win))}`);
      await clickField(win, 'name');
      await press(win, 'a', ['control']);
      await typeInto(win, 'Zed');
      await js(win, 'document.activeElement.blur()');
      await js(win, `document.querySelectorAll('.editpill button')[0].click()`);
      await until('undone', async () => (await state(win)).redo && !(await state(win)).save);
      await ready(win);
      await sleep(700);
      check(`${theme}: Undo takes back what was typed and not yet saved`, (await js(win, `${field('name')}.value`)) === 'Ahd', await js(win, `${field('name')}.value`));
      await js(win, `document.querySelectorAll('.editpill button')[1].click()`);
      await until('redone', async () => (await state(win)).save);
      await ready(win);
      await sleep(700);
      check(`${theme}: and Redo brings it back`, (await js(win, `${field('name')}.value`)) === 'Zed', await js(win, `${field('name')}.value`));
      await js(win, 'document.activeElement.blur()');
      await press(win, 'd');
      await sleep(400);
      const below = await js(win, `(() => { const r = ${field('total')}.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.bottom + 120) }; })()`);
      const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
      const tap = async (x, y) => { mouse('mouseMove', x, y); mouse('mouseDown', x, y); mouse('mouseUp', x, y); await sleep(400); };
      mouse('mouseDown', below.x, below.y);
      for (let i = 1; i <= 8; i++) { mouse('mouseMove', below.x + i * 20, below.y); await sleep(30); }
      mouse('mouseUp', below.x + 160, below.y);
      await sleep(300);
      await press(win, 'v');
      await sleep(500);
      const picked = () => js(win, `document.querySelectorAll('.inkEditor.selectedEditor').length`);
      await tap(below.x + 80, below.y);
      const on = await picked();
      await tap(below.x + 80, below.y + 100);
      const off = await picked();
      await clickField(win, 'name');
      check(`${theme}: with Select on a page with fields, a mark is picked by a click, let go by a click on the paper, and a field is still clicked`, on === 1 && off === 0 && (await js(win, `document.activeElement === ${field('name')}`)), JSON.stringify({ on, off }));
      win.destroy();
    }

    const unsigned = signed.makeForm(detectEngines().pdf, path.join(root, 'Unsigned-form.pdf'));
    const signedFile = (name, options) => { const file = path.join(root, `${name}.pdf`); fs.writeFileSync(file, signed.sign(unsigned, options)); return file; };
    const holds = (file, before) => { const bytes = fs.readFileSync(file); return bytes.length > before.length && bytes.subarray(0, before.length).equals(before) && signed.check(bytes).every((row) => row.verifies); };
    const typeName = async (win) => { await ready(win); await clickField(win, 'name'); await typeInto(win, 'Ada'); };

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const approved = signedFile(`Approved-${theme}`);
      const first = fs.readFileSync(approved);
      let win = await openAndWait(fresh({ solid: true }), approved);
      await typeName(win);
      await press(win, 's', ['control']);
      await asked(win, 'Replace the original?');
      let now = await state(win);
      check(`${theme}: filling a signed form is not asked about, and says that it adds after the signed part`, now.notes.length === 1 && now.notes[0] === ADDS, JSON.stringify(now));
      await answer(win, 'Replace');
      await until('saved', async () => !(await state(win)).save);
      await sleep(900);
      await shot(win, `workspace-signed-note-${theme}.png`);
      check(`${theme}: the saved file keeps the signed bytes and the signature still verifies`, holds(approved, first));
      win.destroy();

      const sealed = signedFile(`Certified-${theme}`, { certify: 1 });
      const second = fs.readFileSync(sealed);
      win = await openAndWait(fresh({ solid: true }), sealed);
      await typeName(win);
      await press(win, 's', ['control']);
      await asked(win, 'Signed document');
      let seen = await card(win);
      await sleep(700);
      await shot(win, `workspace-signed-forbidden-${theme}.png`);
      check(`${theme}: a change the signer did not allow says so and offers Cancel and Continue`, seen.note === FORBIDS && seen.buttons === 'Cancel,Continue', JSON.stringify(seen));
      await answer(win, 'Cancel');
      check(`${theme}: Cancel writes nothing and keeps what was typed`, (await state(win)).save && fs.readFileSync(sealed).equals(second) && (await js(win, `${field('name')}.value`)) === 'Ada' && (await card(win)).title === '', JSON.stringify(await card(win)));
      await press(win, 's', ['control']);
      await asked(win, 'Signed document');
      await answer(win, 'Continue');
      await asked(win, 'Replace the original?');
      await answer(win, 'Replace');
      await until('saved', async () => !(await state(win)).save);
      check(`${theme}: Continue adds the change after the signed part`, holds(sealed, second) && (await state(win)).notes.length === 0, JSON.stringify(await state(win)));
      win.destroy();

      const cut = signedFile(`Rewritten-${theme}`);
      const third = fs.readFileSync(cut);
      const copy = path.join(root, `Rewritten-copy-${theme}.pdf`);
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
      const grid = (win) => js(win, `document.querySelectorAll('.pgrid .cell').length`);
      const deletePage = async (win) => {
        await until('the grid', () => js(win, `document.querySelectorAll('.pgrid .cell canvas').length === 2`));
        await js(win, `document.querySelectorAll('.pgrid .cell')[1].click()`);
        await press(win, 'Delete');
        await asked(win, 'Signed document');
      };
      win = await openAndWait(fresh({ solid: true }), cut);
      await ready(win);
      await press(win, 'p');
      await deletePage(win);
      seen = await card(win);
      await sleep(700);
      await shot(win, `workspace-signed-rewrite-${theme}.png`);
      check(`${theme}: deleting a page asks, with Save a copy as the button in hand`, seen.note === REWRITES && seen.buttons === 'Cancel,Change this file,Save a copy' && seen.focused === 'Save a copy', JSON.stringify(seen));
      await answer(win, 'Cancel');
      await sleep(600);
      check(`${theme}: Cancel leaves both pages and nothing to save`, (await grid(win)) === 2 && !(await state(win)).save, String(await grid(win)));
      dialog.showSaveDialog = async () => ({ canceled: true });
      await deletePage(win);
      await answer(win, 'Save a copy');
      await until('the page back', async () => (await grid(win)) === 2 && !(await state(win)).save);
      await sleep(900);
      check(`${theme}: Save a copy with no name chosen takes the change back and writes no file`, (await grid(win)) === 2 && fs.readFileSync(cut).equals(third) && !fs.existsSync(copy), String(await grid(win)));
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
      await deletePage(win);
      await answer(win, 'Change this file');
      await until('the change', async () => (await state(win)).save);
      await sleep(900);
      await press(win, 's', ['control']);
      await asked(win, 'Signed document');
      seen = await card(win);
      check(`${theme}: saving over the original after a rewrite asks again, with Save a copy as the button in hand`, seen.note === REWRITES && seen.focused === 'Save a copy' && fs.readFileSync(cut).equals(third), JSON.stringify(seen));
      await answer(win, 'Change this file');
      await until('saved', async () => !(await state(win)).save);
      check(`${theme}: agreed to, the file is rewritten and its signature no longer verifies`, !fs.readFileSync(cut).subarray(0, third.length).equals(third) && signed.check(fs.readFileSync(cut)).some((row) => !row.verifies));
      win.destroy();

      fs.writeFileSync(cut, third);
      win = await openAndWait(fresh({ solid: true }), cut);
      await ready(win);
      await press(win, 'p');
      await deletePage(win);
      await answer(win, 'Save a copy');
      await until('the copy', () => js(win, `document.getElementById('docname').textContent === ${JSON.stringify(path.basename(copy))}`));
      await sleep(900);
      const pages = fs.existsSync(copy) ? (await PDFDocument.load(fs.readFileSync(copy))).getPageCount() : 0;
      check(`${theme}: Save a copy puts the change in a new file, opens it, and leaves the signed one untouched`, pages === 1 && fs.readFileSync(cut).equals(third) && !(await state(win)).save, `${pages} ${JSON.stringify([await state(win), notices])}`);
      win.destroy();
      dialog.showSaveDialog = realSave;
    }
    nativeTheme.themeSource = 'light';

    const bare = signedFile('No-engine');
    const fourth = fs.readFileSync(bare);
    const win = await openAndWait(fresh({ solid: true, hasPdfEngine: () => false }), bare);
    await typeName(win);
    await press(win, 's', ['control']);
    await asked(win, 'Signed document');
    const seen = await card(win);
    check('without the PDF engine any signature gets the warning', seen.note === WARNS && seen.buttons === 'Cancel,Continue', JSON.stringify(seen));
    await answer(win, 'Continue');
    await asked(win, 'Replace the original?');
    await answer(win, 'Replace');
    await until('saved', async () => !(await state(win)).save);
    check('and pdf.js adds the value after the signed part', holds(bare, fourth));
    win.destroy();
    notices.length = 0;
  }

  console.log('signing: a signature typed, drawn or taken from a picture, kept in the Signatures panel and placed on a page');
  if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
  else {
    const asked = (win) => js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', tabs: [...document.querySelectorAll('.sigcard .seg3 button')].map((b) => b.textContent).join(), buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join(), use: document.querySelector('.sigcard .row .primary')?.disabled, keep: document.querySelector('.sigkeep')?.textContent ?? '', kept: document.querySelector('.sigkeep input')?.checked, keepHidden: document.querySelector('.sigkeep')?.hidden, keepOff: document.querySelector('.sigkeep input')?.disabled, keepTitle: document.querySelector('.sigkeep')?.title ?? '', field: document.querySelector('.sigcard input.fld')?.value })`);
    const bar = (win) => js(win, `(() => { const b = [...document.querySelectorAll('.optbar')].find((x) => !x.querySelector('.selchip')); return { shown: !b.hidden, text: b.textContent.trim(), tool: workspaceAnnotate.tool(), panel: [...b.querySelectorAll('.opt')].find((x) => x.textContent === 'Signatures')?.getAttribute('aria-pressed') }; })()`);
    const barButton = (win, text) => js(win, `[...document.querySelectorAll('.optbar .opt')].find((b) => b.textContent === ${JSON.stringify(text)} || b.title === ${JSON.stringify(text)}).click()`);
    const cardButton = (win, text) => js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
    const keptState = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { signatures: [], default: null });
    const kept = (file) => keptState(file).signatures;
    const stampsIn = async (file) => { const page = (await PDFDocument.load(fs.readFileSync(file))).getPage(0); return (page.node.Annots()?.asArray() ?? []).map((ref) => page.doc.context.lookup(ref).get(PDFName.of('Subtype'))?.toString()).filter((s) => s === '/Stamp').length; };
    const typeName = (win, text) => js(win, `(() => { const f = document.querySelector('.sigcard input.fld'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); })()`);
    const pageBox = (win) => js(win, `(() => { const r = document.querySelector('.page').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
    const stampCount = (win) => js(win, `document.querySelectorAll('.stampEditor').length`);
    const stampBox = (win) => js(win, `(() => { const e = [...document.querySelectorAll('.stampEditor')].pop(); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, selected: e.classList.contains('selectedEditor') }; })()`);
    const mouse = (win, type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    const tap = async (win, x, y) => { mouse(win, 'mouseMove', x, y); mouse(win, 'mouseDown', x, y); mouse(win, 'mouseUp', x, y); await sleep(500); };
    const savedState = (win) => js(win, `({ save: !document.getElementById('savebtn').hidden, drawn: !!document.querySelector('.page[data-loaded="true"] canvas') })`);
    const sheet = (win) => js(win, `(() => { const s = document.getElementById('sigpanel'); const r = s.getBoundingClientRect(); const w = document.querySelector('.well').getBoundingClientRect(); const e = document.querySelector('.sigempty'); const says = document.getElementById('sigsays'); return { open: s.classList.contains('open'), beside: Math.round(r.left - w.right), width: Math.round(r.width), says: says.hidden ? '' : says.textContent, empty: e.hidden ? '' : e.textContent, rows: [...s.querySelectorAll('.sigrow')].map((row) => ({ id: row.dataset.id, name: row.querySelector('.signame').value, badge: !!row.querySelector('.sigbadge'), armed: row.classList.contains('armed'), star: row.querySelector('.sigstar').getAttribute('aria-pressed') })) }; })()`);
    const part = (win, row, name) => js(win, `document.querySelectorAll('.sigrow')[${row}].querySelector('[data-part="${name}"]').click()`);
    const centre = (win, row, name) => js(win, `(() => { const r = document.querySelectorAll('.sigrow')[${row}].querySelector('[data-part="${name}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const rows = async (win, count) => { await until(`${count} signatures`, async () => (await sheet(win)).rows.length === count); return sheet(win); };
    const opening = async (win) => { await js(win, `document.querySelector('.sigadd').click()`); await until('the card', async () => !!(await asked(win)).title); await sleep(300); };
    const add = async (win, text, count) => { await opening(win); await typeName(win, text); await cardButton(win, 'Use'); await until(`signature ${count} ready to place`, async () => { const list = (await sheet(win)).rows; return list.length === count && list.at(-1).armed; }); return sheet(win); };
    const names = (s) => s.rows.map((r) => r.name).join('|');
    const ids = (file) => kept(file).map((s) => s.id);
    const drag = async (win, from, to, cancel = false) => {
      const a = await centre(win, from, 'grip');
      const b = await centre(win, to, 'grip');
      const end = b.y + (to < from ? -22 : 22);
      mouse(win, 'mouseMove', a.x, a.y);
      mouse(win, 'mouseDown', a.x, a.y);
      for (let i = 1; i <= 12; i++) { mouse(win, 'mouseMove', a.x, a.y + ((end - a.y) * i) / 12); await sleep(30); }
      const mid = await js(win, `(async () => { const rows = [...document.querySelectorAll('.sigrow')]; await Promise.all(rows.flatMap((r) => r.getAnimations().map((a) => a.finished))); return { lifted: document.querySelectorAll('.sigrow.held').length, order: rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((r) => r.dataset.id) }; })()`);
      if (cancel) await press(win, 'Escape');
      mouse(win, 'mouseUp', a.x, end);
      await sleep(500);
      return mid;
    };
    const background = (win) => js(win, `[...document.querySelectorAll('.sigrow')].map((r) => getComputedStyle(r).backgroundColor)`);

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const store = path.join(root, `Signatures-${theme}.json`);
      const file = await makePdf(`Sign-${theme}.pdf`, 1);
      const workspace = fresh({ solid: true, signaturesFile: store });
      const win = await openAndWait(workspace, file);
      const tool = await js(win, `(() => { const b = document.querySelector('.dock .tool[aria-label="Sign"]'); return { title: b?.title, after: b?.previousElementSibling?.getAttribute('aria-label') }; })()`);
      check(`${theme}: the dock has a Sign tool after Comment, with its shortcut`, tool.title === 'Sign (S)' && tool.after === 'Comment', JSON.stringify(tool));

      await press(win, 's');
      await sleep(700);
      let now = await bar(win);
      let panel = await sheet(win);
      check(`${theme}: S turns Sign on and the Signatures panel slides in on the right beside the document, empty, with the bar only saying what to do`, now.tool === 'sign' && now.text === 'Add a signatureSignaturesCancel' && now.panel === 'true' && panel.open && panel.beside >= 0 && panel.beside <= 12 && panel.width >= 300 && panel.width <= 320 && panel.rows.length === 0 && panel.empty === 'No signatures yet. The first one you add becomes your default.', JSON.stringify([now, panel]));
      await shot(win, `workspace-sign-panel-empty-${theme}.png`);
      const emptyInk = await inkContrast(win, '.sigempty');
      check(`${theme}: the empty panel's text reads against it (${emptyInk.ratio.toFixed(1)}:1)`, emptyInk.ratio >= 4.5, emptyInk.ratio.toFixed(2));

      await opening(win);
      let card = await asked(win);
      check(`${theme}: Add signature opens the New signature card with Type, Draw and Picture, keeping the signature unless told not to, and Use waits for a name`, card.title === 'New signature' && card.tabs === 'Type,Draw,Picture' && card.buttons === 'Cancel,Use' && card.use === true && card.keep === 'Keep on this PC for next time' && card.kept === true, JSON.stringify(card));
      await shot(win, `workspace-sign-card-${theme}.png`);
      const keepInk = await inkContrast(win, '.sigkeep');
      check(`${theme}: its text reads against the card (${keepInk.ratio.toFixed(1)}:1)`, keepInk.ratio >= 4.5, keepInk.ratio.toFixed(2));
      await press(win, 'Escape');
      await sleep(300);
      panel = await sheet(win);
      check(`${theme}: Esc closes the card and keeps nothing, and the panel stays`, !(await asked(win)).title && kept(store).length === 0 && panel.open && (await bar(win)).tool === 'sign');

      await opening(win);
      await typeName(win, 'Ada Lovelace');
      await js(win, `document.querySelectorAll('.sigface')[1].click()`);
      card = await asked(win);
      check(`${theme}: a typed name can be used`, card.use === false, JSON.stringify(card));
      await cardButton(win, 'Use');
      panel = await rows(win, 1);
      now = await bar(win);
      check(`${theme}: the first signature added is called Signature 1, is the default, and is ready to place`, panel.rows[0].name === 'Signature 1' && panel.rows[0].badge && panel.rows[0].armed && panel.rows[0].star === 'true' && keptState(store).default === panel.rows[0].id && now.text === 'Click the page to place itSignaturesCancel', JSON.stringify([panel, now]));
      check(`${theme}: it is kept on this PC as a picture with its text and handwriting`, kept(store).length === 1 && /^iVBORw0KGgo/.test(kept(store)[0].png) && kept(store)[0].text === 'Ada Lovelace' && kept(store)[0].kind === 'type', JSON.stringify(kept(store).map((k) => [k.kind, k.text, k.face])));
      await shot(win, `workspace-sign-chosen-${theme}.png`);

      const page = await pageBox(win);
      await tap(win, page.x + page.width / 2, page.y + page.height * 0.4);
      await until('the picture', async () => !!(await stampBox(win)));
      await sleep(600);
      const placed = await stampBox(win);
      const scale = page.width / 595;
      const settled = await pageBox(win);
      check(`${theme}: a click places it centred there, 180 points wide, selected, with Select on`, placed && Math.abs(placed.width / scale - 180) < 3 && Math.abs(placed.x + placed.width / 2 - (settled.x + settled.width / 2)) < 3 && placed.selected && (await bar(win)).tool === 'select', JSON.stringify([placed, page, settled]));
      check(`${theme}: placing it puts the panel away`, !(await sheet(win)).open && (await js(win, `document.getElementById('siginner').hidden`)));
      check(`${theme}: the document shows a change to save`, (await savedState(win)).save);
      check(`${theme}: and the app is told before the signature is written`, await until('the app to know', () => workspace.unsaved() === true));
      const noAlt = await js(win, `getComputedStyle(document.querySelector('.stampEditor .editToolbar .altText')).display`);
      check(`${theme}: the picture's toolbar has no Alt text button`, noAlt === 'none', noAlt);
      await shot(win, `workspace-sign-placed-${theme}.png`);

      win.close();
      await sleep(700);
      const closing = win.isDestroyed() ? null : await js(win, `({ title: document.querySelector('.veil h3')?.textContent ?? '', buttons: [...document.querySelectorAll('.veil .row button')].map((b) => b.textContent).join() })`);
      check(`${theme}: closing the window with a signature on the page asks to save first, and the window stays`, closing?.title === `Save changes to Sign-${theme}.pdf?` && closing.buttons === "Cancel,Don't save,Save", JSON.stringify(closing));
      if (closing) await cardButton(win, 'Cancel');
      await sleep(300);
      check(`${theme}: Cancel keeps the signature on the page`, !win.isDestroyed() && (await stampCount(win)) === 1 && (await savedState(win)).save);

      await js(win, `document.querySelector('.stampEditor').focus()`);
      mouse(win, 'mouseMove', placed.x + placed.width / 2, placed.y + placed.height / 2);
      mouse(win, 'mouseDown', placed.x + placed.width / 2, placed.y + placed.height / 2);
      for (let i = 1; i <= 6; i++) { mouse(win, 'mouseMove', placed.x + placed.width / 2 + i * 10, placed.y + placed.height / 2 + i * 5); await sleep(30); }
      mouse(win, 'mouseUp', placed.x + placed.width / 2 + 60, placed.y + placed.height / 2 + 30);
      await sleep(400);
      const moved = await stampBox(win);
      check(`${theme}: it can be dragged to another place`, moved && Math.abs(moved.x - placed.x - 60) < 4 && Math.abs(moved.y - placed.y - 30) < 4, JSON.stringify([placed, moved]));

      await press(win, 's', ['control']);
      await until('the replace question', async () => (await asked(win)).title === 'Replace the original?');
      await cardButton(win, 'Replace');
      await until('saved', async () => !(await savedState(win)).save);
      check(`${theme}: Save writes the signature into the file as a picture`, (await stampsIn(file)) === 1, String(await stampsIn(file)));

      await press(win, 's');
      await sleep(700);
      now = await bar(win);
      panel = await sheet(win);
      check(`${theme}: the next time Sign is on, the panel lists it and the default is ready to place`, panel.open && panel.rows.length === 1 && panel.rows[0].armed && now.text === 'Click the page to place itSignaturesCancel', JSON.stringify([panel, now]));
      await shot(win, `workspace-sign-kept-${theme}.png`);
      const again = await pageBox(win);
      await tap(win, again.x + again.width / 2, again.y + again.height * 0.7);
      await until('the picture', async () => (await stampCount(win)) === 2);
      check(`${theme}: and it places in one click`, (await savedState(win)).save && (await stampBox(win)).selected);
      await press(win, 'z', ['control']);
      await sleep(500);
      check(`${theme}: Undo takes it off the page again`, (await stampCount(win)) === 1 && !(await savedState(win)).save);

      await press(win, 's');
      await sleep(700);
      await add(win, 'Grace Hopper', 2);
      panel = await add(win, 'Alan Turing', 3);
      const first = ids(store)[0];
      check(`${theme}: more can be added: they follow in order, the first stays the default, and the one just added is ready to place`, names(panel) === 'Signature 1|Signature 2|Signature 3' && panel.rows.map((r) => r.badge).join() === 'true,false,false' && panel.rows.map((r) => r.armed).join() === 'false,false,true' && keptState(store).default === first, JSON.stringify([panel, keptState(store).default]));
      const badge = await js(win, `(() => { const b = document.querySelector('.sigbadge'); const s = getComputedStyle(b); const lum = (c) => c.match(/[0-9.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, n) => a + v * [0.2126, 0.7152, 0.0722][n], 0); const [x, y] = [lum(s.color), lum(s.backgroundColor)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); })()`);
      const ink = { name: await inkContrast(win, '.sigrow:nth-child(2) .signame'), title: await inkContrast(win, '#sigpanel h3'), starOn: await inkContrast(win, '.sigrow:nth-child(1) .sigstar'), starOff: await inkContrast(win, '.sigrow:nth-child(2) .sigstar'), trash: await inkContrast(win, '.sigrow:nth-child(2) .sigdelete') };
      check(`${theme}: names, the title and the Default badge read (${ink.name.ratio.toFixed(1)}, ${ink.title.ratio.toFixed(1)}, ${badge.toFixed(1)}:1) and the buttons show against the row (${ink.starOn.ratio.toFixed(1)}, ${ink.starOff.ratio.toFixed(1)}, ${ink.trash.ratio.toFixed(1)}:1)`, ink.name.ratio >= 4.5 && ink.title.ratio >= 4.5 && badge >= 4.5 && Math.min(ink.starOn.ratio, ink.starOff.ratio, ink.trash.ratio) >= 3, JSON.stringify(Object.fromEntries(Object.entries(ink).map(([k, v]) => [k, v.ratio]))));
      const over = await centre(win, 0, 'tile');
      win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(over.x), y: Math.round(over.y) });
      await sleep(250);
      const [hovered, idle, current] = await background(win);
      check(`${theme}: the row under the pointer, the one ready to place and the others each look different`, hovered !== idle && current !== idle && hovered !== current, JSON.stringify([hovered, idle, current]));
      await shot(win, `workspace-sign-panel-${theme}.png`);

      await js(win, `(() => { const f = document.querySelectorAll('.signame')[1]; f.focus(); f.value = '  Contracts '; f.dispatchEvent(new Event('change')); })()`);
      await until('the new name', async () => kept(store)[1].name === 'Contracts');
      panel = await sheet(win);
      check(`${theme}: a signature can be renamed, and the name is kept without its spaces`, names(panel) === 'Signature 1|Contracts|Signature 3' && kept(store)[1].name === 'Contracts' && kept(store).length === 3, JSON.stringify([names(panel), kept(store).map((s) => s.name)]));
      await js(win, `(() => { const f = document.querySelectorAll('.signame')[1]; f.focus(); f.value = '   '; f.dispatchEvent(new Event('change')); })()`);
      const rename = (row, text) => js(win, `(() => { const f = document.querySelectorAll('.signame')[${row}]; f.focus(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change')); })()`);
      const field = (row) => js(win, `(() => { const f = document.querySelectorAll('.signame')[${row}]; return { value: f.value, invalid: f.getAttribute('aria-invalid') }; })()`);
      await rename(1, '   ');
      await until('the sentence', async () => (await sheet(win)).says !== '');
      panel = await sheet(win);
      let shown = await field(1);
      check(`${theme}: a name cannot be emptied: the old one comes back with a sentence that says why`, shown.value === 'Contracts' && shown.invalid === 'true' && panel.says === 'Give the signature a name' && kept(store)[1].name === 'Contracts', JSON.stringify([shown, panel.says]));
      await rename(2, 'CONTRACTS');
      await until('the duplicate sentence', async () => (await sheet(win)).says.startsWith('Another'));
      panel = await sheet(win);
      shown = await field(2);
      check(`${theme}: a name another signature has is refused whatever its case, and nothing is written`, panel.says === 'Another signature is already called "CONTRACTS"' && shown.value === 'Signature 3' && shown.invalid === 'true' && kept(store)[2].name === 'Signature 3' && names(panel) === 'Signature 1|Contracts|Signature 3', JSON.stringify([panel.says, shown, kept(store).map((s) => s.name)]));
      await rename(2, 'x'.repeat(41));
      await sleep(300);
      check(`${theme}: a name that is too long cannot be typed`, (await field(2)).value.length <= 40 && kept(store)[2].name === 'Signature 3');
      const says = await inkContrast(win, '#sigsays');
      await shot(win, `workspace-sign-name-error-${theme}.png`);
      check(`${theme}: the sentence reads against its box (${says.ratio.toFixed(1)}:1)`, says.ratio >= 4.5, says.ratio.toFixed(2));
      await rename(1, 'contracts');
      await until('the own name taken in another case', async () => kept(store)[1].name === 'contracts');
      check(`${theme}: its own name in another case is allowed, and the sentence goes`, (await sheet(win)).says === '' && (await field(1)).invalid === null, JSON.stringify(await sheet(win)));
      await rename(1, 'Contracts');
      await until('the name back', async () => kept(store)[1].name === 'Contracts');

      await part(win, 1, 'star');
      await until('the new default', async () => keptState(store).default === ids(store)[1]);
      panel = await sheet(win);
      check(`${theme}: another can be made the default, and only it carries the badge`, panel.rows.map((r) => r.badge).join() === 'false,true,false' && panel.rows.map((r) => r.star).join() === 'false,true,false', JSON.stringify(panel.rows));
      await part(win, 0, 'tile');
      await until('the signature chosen', async () => (await sheet(win)).rows[0].armed);
      panel = await sheet(win);
      check(`${theme}: choosing a signature makes it the one to place, without changing the default`, panel.rows.map((r) => r.armed).join() === 'true,false,false' && keptState(store).default === ids(store)[1] && (await bar(win)).text === 'Click the page to place itSignaturesCancel', JSON.stringify(panel.rows));

      const before = ids(store);
      const mid = await drag(win, 2, 0);
      check(`${theme}: a signature is lifted by its grip and the others make room while it moves`, mid.lifted === 1 && mid.order[0] === before[2], JSON.stringify([mid, before]));
      check(`${theme}: dropped, the new order is kept and so is the default`, ids(store).join() === [before[2], before[0], before[1]].join() && keptState(store).default === before[1], JSON.stringify([ids(store), before]));
      panel = await sheet(win);
      check(`${theme}: and the panel shows it, with nothing left lifted`, panel.rows.map((r) => r.id).join() === ids(store).join() && (await js(win, `document.querySelectorAll('.sigrow.held').length`)) === 0);

      const order = ids(store);
      await drag(win, 2, 0, true);
      panel = await sheet(win);
      check(`${theme}: Esc while dragging puts it back and leaves the panel open`, panel.open && panel.rows.map((r) => r.id).join() === order.join() && ids(store).join() === order.join() && (await js(win, `[...document.querySelectorAll('.sigrow')].every((r) => !r.style.transform && !r.classList.contains('held'))`)), JSON.stringify([panel.rows.map((r) => r.id), order]));

      await js(win, `document.querySelectorAll('.sigrow')[0].querySelector('[data-part="grip"]').focus()`);
      await press(win, 'Down');
      await sleep(300);
      const keyed = await js(win, `({ id: document.activeElement.closest('.sigrow')?.dataset.id, part: document.activeElement.dataset.part })`);
      check(`${theme}: Down on a grip moves its signature one place on, and the focus stays on it`, ids(store).join() === [before[0], before[2], before[1]].join() && keyed.id === before[2] && keyed.part === 'grip', JSON.stringify([ids(store), keyed]));

      const target = (await sheet(win)).rows.findIndex((r) => r.name === 'Signature 3');
      const typed = kept(store)[target];
      await part(win, target, 'edit');
      await until('the card', async () => !!(await asked(win)).title);
      card = await asked(win);
      check(`${theme}: Edit opens the card on the way it was made, with its text, Save and no keep box`, card.title === 'Edit signature' && card.buttons === 'Cancel,Save' && card.keepHidden === true && card.field === 'Alan Turing' && card.use === false, JSON.stringify(card));
      await typeName(win, 'A. Turing');
      await cardButton(win, 'Save');
      await until('the new picture', async () => kept(store)[target]?.png !== typed.png);
      const after = kept(store)[target];
      check(`${theme}: saving replaces the picture where it stood, with its id, name and place unchanged`, after.id === typed.id && after.name === 'Signature 3' && after.text === 'A. Turing' && ids(store).join() === [before[0], before[2], before[1]].join() && keptState(store).default === before[1], JSON.stringify([after.id, after.name, after.text, ids(store)]));

      await part(win, 2, 'delete');
      await rows(win, 2);
      check(`${theme}: deleting the default makes the first that is left the default`, ids(store).length === 2 && !ids(store).includes(before[1]) && keptState(store).default === ids(store)[0] && (await sheet(win)).rows[0].badge, JSON.stringify([ids(store), keptState(store).default]));

      await part(win, 0, 'tile');
      await opening(win);
      await js(win, `document.querySelector('.sigkeep input').click()`);
      await typeName(win, 'Once only');
      await cardButton(win, 'Use');
      await until('the card to close', async () => !(await asked(win)).title);
      await sleep(400);
      panel = await sheet(win);
      check(`${theme}: a signature made without keeping it is placed once and is not listed`, kept(store).length === 2 && panel.rows.length === 2 && panel.rows.every((r) => !r.armed) && (await bar(win)).text === 'Click the page to place itSignaturesCancel', JSON.stringify([panel.rows, await bar(win)]));

      await barButton(win, 'Signatures');
      await sleep(600);
      now = await bar(win);
      check(`${theme}: Signatures puts the panel away and leaves Sign on`, !(await sheet(win)).open && now.tool === 'sign' && now.panel === 'false', JSON.stringify([await sheet(win), now]));
      await barButton(win, 'Signatures');
      await sleep(600);
      check(`${theme}: the Signatures button in the bar brings it back`, (await sheet(win)).open && (await bar(win)).panel === 'true');
      await js(win, `document.getElementById('docbtn').click()`);
      await sleep(600);
      const others = () => js(win, `({ doc: document.getElementById('docpanel').classList.contains('open'), links: document.getElementById('hitpanel').classList.contains('open') })`);
      check(`${theme}: opening Document info puts the Signatures panel away, and Sign stays on`, !(await sheet(win)).open && (await others()).doc && (await bar(win)).tool === 'sign');
      await barButton(win, 'Signatures');
      await sleep(600);
      check(`${theme}: and Signatures puts Document info away: only one panel on the right at a time`, (await sheet(win)).open && !(await others()).doc);
      await js(win, `document.getElementById('linksbtn').click()`);
      await sleep(600);
      check(`${theme}: Links does the same`, !(await sheet(win)).open && (await others()).links);
      await js(win, `document.getElementById('linksbtn').click()`);
      await sleep(600);
      await barButton(win, 'Signatures');
      await sleep(600);
      await press(win, 'Escape');
      await sleep(600);
      check(`${theme}: Esc puts Sign down and the panel with it`, (await bar(win)).tool === null && !(await sheet(win)).open);

      await press(win, 's');
      await sleep(700);
      for (let left = 2; left > 0; left--) { await part(win, 0, 'delete'); await rows(win, left - 1); }
      panel = await sheet(win);
      check(`${theme}: deleting the last ones leaves the panel empty again and the file with none`, panel.rows.length === 0 && panel.empty.startsWith('No signatures yet') && JSON.stringify(keptState(store)) === '{"signatures":[],"default":null}' && (await bar(win)).text === 'Add a signatureSignaturesCancel', JSON.stringify([panel, keptState(store)]));
      await press(win, 'Escape');
      await closeAndWait(win);
    }
    nativeTheme.themeSource = 'light';

    {
      const store = path.join(root, 'Signatures-draw.json');
      const win = await openAndWait(fresh({ solid: true, signaturesFile: store }), await makePdf('Sign-draw.pdf', 1));
      await press(win, 's');
      await sleep(500);
      await opening(win);
      await js(win, `document.querySelector('.sigcard button[data-tab="draw"]').click()`);
      await sleep(300);
      const pad = await js(win, `(() => { const r = document.querySelector('.sigpad').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, use: document.querySelector('.sigcard .row .primary').disabled }; })()`);
      check('the Draw tab has a pad, and Use waits for a stroke', pad.width > 200 && pad.height > 100 && pad.use === true, JSON.stringify(pad));
      mouse(win, 'mouseMove', pad.x + 30, pad.y + 90);
      mouse(win, 'mouseDown', pad.x + 30, pad.y + 90);
      for (let i = 1; i <= 20; i++) { mouse(win, 'mouseMove', pad.x + 30 + i * 12, pad.y + 90 - Math.sin(i / 2) * 40); await sleep(15); }
      mouse(win, 'mouseUp', pad.x + 270, pad.y + 60);
      await sleep(300);
      check('a stroke on the pad makes it usable, and Clear takes it away again', (await asked(win)).use === false);
      await js(win, `document.querySelector('.sigclear').click()`);
      check('Clear empties the pad', (await asked(win)).use === true);
      mouse(win, 'mouseMove', pad.x + 30, pad.y + 90);
      mouse(win, 'mouseDown', pad.x + 30, pad.y + 90);
      for (let i = 1; i <= 20; i++) { mouse(win, 'mouseMove', pad.x + 30 + i * 12, pad.y + 90 - Math.sin(i / 2) * 40); await sleep(15); }
      mouse(win, 'mouseUp', pad.x + 270, pad.y + 60);
      await sleep(300);
      await shot(win, 'workspace-sign-draw.png');
      await js(win, `document.querySelector('.sigkeep input').click()`);
      await cardButton(win, 'Use');
      await until('the hint', async () => (await bar(win)).text.startsWith('Click the page'));
      check('a drawn signature is used, and is not kept when the box is unticked', kept(store).length === 0 && (await bar(win)).text === 'Click the page to place itSignaturesCancel' && (await sheet(win)).rows.length === 0);
      await barButton(win, 'Cancel');
      await sleep(300);
      check('Cancel puts the tool down', (await bar(win)).tool === null);
      await closeAndWait(win);
    }

    {
      const store = path.join(root, 'Signatures-draw-kept.json');
      const win = await openAndWait(fresh({ solid: true, signaturesFile: store }), await makePdf('Sign-draw-kept.pdf', 1));
      await press(win, 's');
      await sleep(500);
      await opening(win);
      await js(win, `document.querySelector('.sigcard button[data-tab="draw"]').click()`);
      await sleep(300);
      const pad = await js(win, `(() => { const r = document.querySelector('.sigpad').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
      mouse(win, 'mouseMove', pad.x + 30, pad.y + 90);
      mouse(win, 'mouseDown', pad.x + 30, pad.y + 90);
      for (let i = 1; i <= 20; i++) { mouse(win, 'mouseMove', pad.x + 30 + i * 12, pad.y + 90 - Math.sin(i / 2) * 40); await sleep(15); }
      mouse(win, 'mouseUp', pad.x + 270, pad.y + 60);
      await sleep(300);
      await cardButton(win, 'Use');
      const panel = await rows(win, 1);
      check('a drawing is named by its place, kept as a drawing and is the default', panel.rows[0].name === 'Signature 1' && kept(store)[0].kind === 'draw' && kept(store)[0].text === undefined && panel.rows[0].badge, JSON.stringify([panel.rows, kept(store).map((s) => s.kind)]));
      await part(win, 0, 'edit');
      await until('the card', async () => !!(await asked(win)).title);
      await sleep(500);
      const edit = await js(win, `(() => { const pad = document.querySelector('.sigpad'); const d = pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data; let ink = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) ink++; return { title: document.querySelector('.veil h3').textContent, drawing: document.querySelector('.sigcard button[data-tab="draw"]').getAttribute('aria-checked'), ink, use: document.querySelector('.sigcard .row .primary').disabled }; })()`);
      check('Edit opens a drawing on the Draw tab with its ink on the pad, ready to save', edit.title === 'Edit signature' && edit.drawing === 'true' && edit.ink > 500 && edit.use === false, JSON.stringify(edit));
      await press(win, 'Escape');
      await sleep(300);
      check('Esc leaves it as it was', kept(store).length === 1 && !(await asked(win)).title);
      await closeAndWait(win);
    }

    {
      const store = path.join(root, 'Signatures-picture.json');
      const win = await openAndWait(fresh({ solid: true, signaturesFile: store }), await makePdf('Sign-picture.pdf', 1));
      await press(win, 's');
      await sleep(500);
      await opening(win);
      await js(win, `document.querySelector('.sigcard button[data-tab="picture"]').click()`);
      await sleep(300);
      const zone = await js(win, `({ text: document.querySelector('.sigdrop').textContent, use: document.querySelector('.sigcard .row .primary').disabled, drops: document.querySelector('.sigdrop').hasAttribute('data-drops') })`);
      check('the Picture tab asks for a PNG or JPG, and Use waits for one', zone.text === 'Drop a PNG or JPG here, or click to choose one' && zone.use === true && zone.drops, JSON.stringify(zone));
      await js(win, `(async () => { const c = new OffscreenCanvas(240, 120); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 240, 120); x.strokeStyle = '#000'; x.lineWidth = 12; x.strokeRect(20, 20, 200, 80); const dt = new DataTransfer(); dt.items.add(new File([await c.convertToBlob({ type: 'image/png' })], 'ring.png', { type: 'image/png' })); const input = document.querySelector('.sigcard input[type="file"]'); input.files = dt.files; input.dispatchEvent(new Event('change')); })()`);
      await until('the preview', () => js(win, `!document.querySelector('.sigshown').hidden`));
      await shot(win, 'workspace-sign-picture.png');
      await cardButton(win, 'Use');
      await until('the hint', async () => (await bar(win)).text.startsWith('Click the page'));
      const pixels = await js(win, `(async () => { const { signatures: [{ png }] } = await workspaceApi.signatures(); const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))])); const c = new OffscreenCanvas(bitmap.width, bitmap.height); const x = c.getContext('2d'); x.drawImage(bitmap, 0, 0); const alpha = (px, py) => x.getImageData(px, py, 1, 1).data[3]; return { width: bitmap.width / 4, height: bitmap.height / 4, middle: alpha(bitmap.width >> 1, bitmap.height >> 1), edge: alpha(2, bitmap.height >> 1) }; })()`);
      check('a picture keeps its ink, loses its white paper, is cut to the ink and fits 180 by 72 points', pixels.middle === 0 && pixels.edge === 255 && pixels.width <= 180 && pixels.height <= 72 && (pixels.width === 180 || pixels.height === 72), JSON.stringify(pixels));
      await closeAndWait(win);
    }

    {
      const store = path.join(root, 'Signatures-full.json');
      const pixels = Buffer.alloc(60 * 20 * 4);
      for (let x = 5; x < 55; x++) pixels.set([40, 30, 30, 255], (10 * 60 + x) * 4);
      const png = nativeImage.createFromBitmap(pixels, { width: 60, height: 20 }).toPNG().toString('base64');
      fs.writeFileSync(store, JSON.stringify({ signatures: Array.from({ length: 10 }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), name: `Signature ${i + 1}`, png })), default: '0000000000000000' }));
      const win = await openAndWait(fresh({ solid: true, signaturesFile: store }), await makePdf('Sign-full.pdf', 1));
      await press(win, 's');
      await sleep(700);
      const panel = await rows(win, 10);
      const scrolls = await js(win, `(() => { const l = document.querySelector('.siglist'); return l.scrollHeight > l.clientHeight && getComputedStyle(l).overflowY === 'auto'; })()`);
      check('ten signatures are listed and the list scrolls inside the panel', panel.rows.length === 10 && scrolls, JSON.stringify(panel.rows.length));
      await opening(win);
      let card = await asked(win);
      check('with ten kept the card cannot keep another, and says why', card.kept === false && card.keepOff === true && card.keepTitle === 'Ten signatures are kept. Delete one to keep another.', JSON.stringify(card));
      await press(win, 'Escape');
      await sleep(300);
      await part(win, 9, 'delete');
      await rows(win, 9);
      await opening(win);
      card = await asked(win);
      check('once one is deleted it can keep one again', card.kept === true && card.keepOff === false, JSON.stringify(card));
      await press(win, 'Escape');
      await closeAndWait(win);
    }

    {
      const store = path.join(root, 'Signatures-none.json');
      const file = await makePdf('Sign-none.pdf', 1);
      const win = await openAndWait(fresh({ solid: true, signaturesFile: store, hasPdfEngine: () => false }), file);
      await press(win, 's');
      await sleep(500);
      await opening(win);
      await typeName(win, 'Grace Hopper');
      await cardButton(win, 'Use');
      await until('the hint', async () => (await bar(win)).text.startsWith('Click the page'));
      const page = await pageBox(win);
      await tap(win, page.x + page.width / 2, page.y + page.height * 0.4);
      await until('the picture', async () => !!(await stampBox(win)));
      await press(win, 's', ['control']);
      await until('the replace question', async () => (await asked(win)).title === 'Replace the original?');
      await cardButton(win, 'Replace');
      await until('saved', async () => !(await savedState(win)).save);
      check('without the PDF engine pdf.js writes the signature itself', (await stampsIn(file)) === 1, String(await stampsIn(file)));
      await closeAndWait(win);
    }
    notices.length = 0;
  }

  console.log('a big file costs nothing until it is read');
  {
    const big = await makePdf('Big.pdf', 3000, { extraBytes: 40 * 1048576 });
    const size = fs.statSync(big).size;
    const workspace = fresh();
    const win = await openAndWait(workspace, big);
    await sleep(500);
    const first = workspace.served();
    const canvases = await js(win, `document.querySelectorAll('.page canvas').length`);
    check(`opening ${Math.round(size / 1048576)} MB with 3 000 pages serves under 4 MB to draw the first page (${(first / 1048576).toFixed(2)} MB)`, first > 0 && first < 4 * 1048576, String(first));
    check('the document has 3 000 pages and fewer than 20 of them are drawn', (await js(win, `document.querySelectorAll('.page').length`)) === 3000 && canvases > 0 && canvases < 20, String(canvases));
    await sleep(5000);
    check('five idle seconds later nothing more has been read', workspace.served() === first, `${first} -> ${workspace.served()}`);
    const reach = await js(win, `document.querySelectorAll('.page')[50].getBoundingClientRect().top - document.getElementById('scroller').getBoundingClientRect().top + document.getElementById('scroller').scrollTop`);
    for (let step = 1; step <= 10; step++) { await js(win, `document.getElementById('scroller').scrollTop = ${(reach * step) / 10}`); await sleep(250); }
    await sleep(1500);
    const scrolled = await js(win, `({ canvases: document.querySelectorAll('.page canvas').length, page: workspaceViewer.viewer.currentPageNumber })`);
    check('after scrolling 50 pages the view is at page 51, fewer than 20 pages are drawn and under 5 % of the file was read', scrolled.page === 51 && scrolled.canvases > 0 && scrolled.canvases < 20 && workspace.served() < size * 0.05, `${JSON.stringify(scrolled)} ${workspace.served()} of ${size}`);
    await clickPagesButton(win);
    const panel = () => js(win, `({ canvases: document.querySelectorAll('.thumb canvas').length, entries: document.querySelectorAll('.thumb').length, kept: workspaceSidebar.thumbs.kept(), pages: document.querySelectorAll('.page canvas').length })`);
    let walk = await panel();
    check('the panel opens on the page in view with 3 000 entries and only the few in view drawn', walk.entries === 3000 && walk.canvases > 0 && walk.canvases < 30 && walk.kept <= walk.canvases + 20, JSON.stringify(walk));
    for (let step = 0; step < 160 && walk.kept < 300; step++) {
      await js(win, `document.getElementById('thumbs').scrollTop += 1500`);
      await sleep(450);
      walk = await panel();
    }
    for (let step = 0; step < 10; step++) { await js(win, `document.getElementById('thumbs').scrollTop += 1500`); await sleep(450); }
    walk = await panel();
    check('scrolling through hundreds of pages fills the thumbnail cache to 300 and no further, with fewer than 30 drawn at a time', walk.kept === 300 && walk.canvases > 0 && walk.canvases < 30, JSON.stringify(walk));
    check('the pages of the main view stay under 20 drawn while the panel is busy', walk.pages > 0 && walk.pages < 20, JSON.stringify(walk));
    await js(win, `document.getElementById('thumbs').scrollTop = document.getElementById('thumbs').scrollHeight`);
    check('the last page is drawn when the panel reaches the end', await until('the last thumbnail', () => js(win, `!!document.querySelector('.thumb[data-n="3000"] canvas')`)));
    await js(win, `document.querySelector('.thumb[data-n="3000"]').click()`);
    await sleep(800);
    check('and a click on it goes to page 3 000', (await js(win, `workspaceViewer.viewer.currentPageNumber`)) === 3000);
    await closeAndWait(win);
    check('closing the window closes the file', workspace.served() === 0 && (() => { try { fs.rmSync(big); return true; } catch { return false; } })());
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
