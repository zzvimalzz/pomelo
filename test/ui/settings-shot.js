// SPDX-License-Identifier: AGPL-3.0-or-later
// Opens the real settings window with sample data: every section in both themes, search, the output folder dropdown, engines,
// update states, uninstall, opening on a section, and the Help page (the animation, the questions and the pictures). Saves screenshots.
//   npx electron test/ui/settings-shot.js
const { app, ipcMain, nativeTheme, clipboard, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const settingsWindow = require('../../src/features/settings/settings.window');
const { registerSettingsIpc } = require('../../src/features/settings/settings.ipc');
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { shownQualities } = require('../../src/features/conversion/catalog/compress-levels');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const asset = (n) => path.join(__dirname, '..', '..', 'assets', n);
const out = path.join(__dirname, '..', 'shots');

const LONG = 'C:\\Users\\someone-with-a-very-long-name\\OneDrive - Contoso Corporation\\Desktop\\Pomelo\\vendor\\pyenv\\Scripts\\python.exe';
const scenarios = {
  'all-ready': { settings: { enabled: true, openAtLogin: false, desktopKey: 'both', stackLook: 'caption', compressImageLevel: 3, compressPdfLevel: 3, compressAudioLevel: 3, compressVideoLevel: 3 }, engines: { soffice: LONG, pandoc: LONG, pdf: LONG, ocr: LONG, heic: LONG, cutout: LONG, ffmpeg: LONG } },
  'none-installed': { settings: { enabled: false, openAtLogin: true, desktopKey: 'off', stackLook: 'photo', compressImageLevel: 3, compressPdfLevel: 3, compressAudioLevel: 3, compressVideoLevel: 3 }, engines: { soffice: null, pandoc: null, pdf: null, ocr: null, heic: null, cutout: null, ffmpeg: null } },
};
scenarios['old-pack'] = { ...scenarios['all-ready'], pending: ['pdf', 'ocr', 'heic'] };
const SECTIONS = ['general', 'appearance', 'customize', 'engines', 'updates', 'help', 'diagnostics', 'about'];
const target = (ext, label, sub, group) => ({ ext, label, sub, group });
const FORMATS = {
  docx: { group: 'doc', targets: [target('pdf', 'PDF', 'Portable doc', 'pdf'), target('md', 'MD', 'Markdown', 'doc'), target('txt', 'TXT', 'Plain text', 'doc'), target('html', 'HTML', 'Web page', 'doc'),
    target('epub', 'EPUB', 'E-book', 'doc'), target('png', 'PNG', 'Image', 'image'), target('jpg', 'JPG', 'Image', 'image'), target('rtf', 'RTF', 'Rich text', 'doc')] },
  xlsx: { group: 'sheet', targets: [target('csv', 'CSV', 'Comma-separated', 'sheet'), target('pdf', 'PDF', 'Portable doc', 'pdf'), target('ods', 'ODS', 'OpenDocument', 'sheet')] },
  png: { group: 'image', targets: [target('jpg', 'JPG', 'Image', 'image'), target('webp', 'WEBP', 'Image', 'image'), target('pdf', 'PDF', 'Portable doc', 'pdf'), target('gif', 'GIF', 'Animated', 'image')] },
};
const COMPOSITOR = new Set(['offset', 'computedOffset', 'easing', 'composite', 'opacity', 'translate', 'scale', 'rotate', 'strokeDashoffset']);

const HISTORY = [
  { version: '0.1.0', date: '09-11-2026', sections: [
    { name: 'Added', items: ['A sidebar, with `Ctrl+F` for search', 'Markup such as <b>x</b> is shown as text'] },
    { name: 'Fixed', items: ['A crash'] },
  ] },
  { version: '0.0.9', date: '03-11-2026', sections: [{ name: 'Changed', items: ['Older change'] }] },
  { version: '0.0.8', date: '02-11-2026', sections: [
    { name: 'Added', items: Array.from({ length: 8 }, (_, i) => `Added thing ${i + 1}`) },
    { name: 'Fixed', items: Array.from({ length: 9 }, (_, i) => `Fixed thing ${i + 1} with a longer headline that fills most of a line of the card`) },
  ] },
  { version: '0.0.7', date: '01-11-2026', sections: [{ name: 'Changed', items: Array.from({ length: 12 }, (_, i) => `Short release item ${i + 1}`) }] },
];
let current = scenarios['all-ready'];
let slowStore = 0;
let nextUpdate = { state: 'unconfigured', current: '0.1.0' };
const downloads = [];
const checks = [];
const opened = [];
shell.openExternal = async (url) => { opened.push(url); };
registerSettingsIpc({
  store: { get: () => { const now = current.settings; return slowStore ? sleep(slowStore).then(() => now) : now; }, set: (patch) => { current = { ...current, settings: { ...current.settings, ...patch } }; return current.settings; } },
  getState: () => ({ compressQualities: shownQualities(), engines: current.engines, pending: current.pending || [], version: '0.1.0', os: 'Windows 10.0.26300 x64' }),
  onChange: (patch) => { if (patch.theme) nativeTheme.themeSource = patch.theme; },
  logPath: () => path.join(out, 'debug.log'),
  describe: (name) => ({ ext: name.split('.').pop(), ...FORMATS[name.split('.').pop()] }),
  history: () => HISTORY,
  allowed: (sender) => sender === settingsWindow.getWindow()?.webContents,
});
const installs = [];
let installOutcome = { ok: true };
let installHold = 0;
let uninstallAnswer = { ok: false };
const uninstalls = [];
ipcMain.handle('engines:install', async (e, key) => {
  installs.push(key);
  const say = (note, fraction) => e.sender.send('engines:progress', { keys: [key], note, progress: { [key]: { note, fraction } } });
  const step = installHold ? 300 : 80;
  say('Pandoc: Downloading 38 MB…');
  await sleep(step);
  say('Downloading Pandoc: 10 of 38 MB…', 0.25);
  await sleep(step);
  say('Unpacking Pandoc…', 0.6);
  await sleep(installHold || step);
  if (installOutcome.ok) current = { ...current, pending: [], engines: { ...current.engines, [key]: `C:/Pomelo/engines/${key}` } };
  return { ...installOutcome, engines: current.engines, pending: current.pending || [] };
});
ipcMain.handle('app:uninstall', async () => { uninstalls.push(1); await sleep(200); return uninstallAnswer; });
ipcMain.handle('updates:check', async () => { checks.push(1); await sleep(250); return nextUpdate; });
ipcMain.handle('updates:download', (_e, url) => { downloads.push(url); return { ok: true }; });
const updateInstalls = [];
let installAnswer = null;
ipcMain.handle('updates:install', (e) => { updateInstalls.push(1); return installAnswer(e); });

const js = (win, code) => win.webContents.executeJavaScript(code);
const shot = async (win, name) => fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());
const fresh = async (scenario, theme, goTo) => {
  nativeTheme.themeSource = theme;
  current = JSON.parse(JSON.stringify(scenarios[scenario]));
  settingsWindow.open(asset, goTo);
  await sleep(1800);
  return settingsWindow.getWindow();
};
const open = (win, id) => js(win, `document.querySelector('.nav[data-v="${id}"]').click()`);
const visiblePage = (win) => js(win, `[...document.querySelectorAll('.page')].filter((p) => !p.hidden).map((p) => p.id.slice(5)).join()`);

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const motion = (value) => settingsWindow.getWindow().webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });

  console.log('the window: size, sidebar, every section in both themes');
  for (const theme of ['light', 'dark']) {
    for (const scenario of Object.keys(scenarios)) {
      const win = await fresh(scenario, theme);
      const size = win.getContentBounds();
      check(`${theme}/${scenario}: the window is 880 x 600 and cannot be resized`, size.width === 880 && size.height === 600 && !win.isResizable() && !win.isMaximizable(), `${size.width} x ${size.height}`);
      const ui = await js(win, `({ nav: [...document.querySelectorAll('.nav')].map((n) => n.dataset.v).join(), groups: [...document.querySelectorAll('.navgroup')].map((g) => g.textContent).join(),
        pages: document.querySelectorAll('.page').length, shown: [...document.querySelectorAll('.page')].filter((p) => !p.hidden).length, current: document.querySelector('.nav[aria-current="page"]').dataset.v,
        pill: document.getElementById('pill').textContent, ver: document.getElementById('ver').textContent, logo: (() => { const i = document.querySelector('.brand img'); return i.complete && i.naturalWidth > 0; })(),
        title: document.querySelector('.page:not([hidden]) h1').textContent, steps: [...document.querySelectorAll('.step > span:last-child')].map((s) => s.textContent).join('|'), tour: [...document.querySelectorAll('.tour-steps li > span:last-child')].map((s) => s.innerHTML).join('|'), general: [...document.querySelectorAll('.step > span:last-child')].map((s) => s.innerHTML).join('|') })`);
      if (theme === 'light' && scenario === 'all-ready') {
        check('eight sections in three groups, General is open', ui.nav === SECTIONS.join() && ui.groups === 'Settings,Help,Advanced' && ui.current === 'general' && ui.shown === 1 && ui.title === 'General', JSON.stringify(ui));
        check('the sidebar shows the status and the version, and the logo is real', ui.pill === 'Running' && ui.ver === 'Version 0.1.0' && ui.logo);
        check('the three steps are on the General page, naming both keys', ui.steps === 'Drag a file|Ctrl to convertShift for tools|Drop on the wheel', ui.steps);
        check('General and the Help animation show the same three steps, from one list', ui.tour === ui.general && ui.general.split('|').length === 3, `${ui.general} / ${ui.tour}`);
      }
      for (const id of SECTIONS) {
        await open(win, id);
        await sleep(id === 'help' ? 1200 : 350);
        const d = await js(win, `({ page: document.querySelector('.page:not([hidden])').id, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cs: document.getElementById('content').scrollWidth, cc: document.getElementById('content').clientWidth })`);
        check(`${theme}/${scenario}: ${id} opens alone and nothing scrolls sideways`, d.page === `page-${id}` && d.sw <= d.cw && d.cs <= d.cc, JSON.stringify(d));
        await shot(win, `settings-${theme}-${scenario}-${id}.png`);
      }
      win.close();
      await sleep(300);
    }
  }

  console.log('settings that switch: Enabled, Start with Windows, the status follows');
  {
    const win = await fresh('all-ready', 'dark');
    await js(win, `(() => { const s = document.querySelector('[data-bind="enabled"]'); s.focus(); s.click(); })()`);
    await sleep(300);
    const ui = await js(win, `({ title: document.getElementById('statusTitle').textContent, pill: document.getElementById('pill').textContent, off: document.getElementById('pill').classList.contains('off') })`);
    check('Enabled off: stored, and the page and the sidebar say Paused', current.settings.enabled === false && ui.title === 'Pomelo is paused' && ui.pill === 'Paused' && ui.off, JSON.stringify(ui));
    const focus = await js(win, `document.activeElement.dataset.bind`);
    check('the switch keeps the focus after it is used', focus === 'enabled', String(focus));
    win.webContents.send('settings:changed', { ...current.settings, enabled: true });
    await sleep(200);
    check('the tray switching Pomelo on is shown at once', (await js(win, `document.getElementById('pill').textContent`)) === 'Running');
    await js(win, `document.querySelector('[data-bind="openAtLogin"]').click()`);
    await sleep(300);
    check('Start with Windows is stored', current.settings.openAtLogin === true);
    win.close();
    await sleep(300);
  }

  console.log('search');
  {
    const win = await fresh('all-ready', 'light');
    const type = async (text) => { await js(win, `(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')); })()`); await sleep(100); };
    const rows = () => js(win, `[...document.querySelectorAll('.page:not([hidden]) .row, .page:not([hidden]) .faq')].filter((r) => !r.hidden).map((r) => r.querySelector('b, .qt').textContent)`);
    await type('log');
    check('"log" finds the log file row, from any section', (await visiblePage(win)) === 'diagnostics' && (await rows()).join() === 'Log file', `${await visiblePage(win)} ${await rows()}`);
    await shot(win, 'settings-search.png');
    await type('upload');
    check('a question is found by its words', (await visiblePage(win)) === 'help' && (await rows()).join() === 'Does Pomelo upload my files?', `${await visiblePage(win)} ${await rows()}`);
    check('the animation is hidden while searching', await js(win, `document.getElementById('tour').hidden`));
    await type('zzzz');
    check('no match says so', (await js(win, `!document.getElementById('empty').hidden && /zzzz/.test(document.getElementById('empty').textContent)`)));
    await js(win, `document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(100);
    check('Esc clears the search and brings the section back', (await visiblePage(win)) === 'general' && (await js(win, `document.getElementById('q').value`)) === '');
    win.close();
    await sleep(300);
  }

  console.log('Save conversions to: a dropdown of at most three choices');
  {
    const win = await fresh('all-ready', 'light');
    const choices = () => js(win, `({ options: [...document.querySelectorAll('#outputMenu [role="option"]')].map((o) => o.textContent), value: document.querySelector('#output span').textContent,
      selected: document.querySelectorAll('#outputMenu [aria-selected="true"]').length, note: document.getElementById('outputNote').hidden ? '' : document.getElementById('outputNote').textContent })`);
    const pick = async (value) => {
      await js(win, `document.getElementById('output').click()`);
      await sleep(60);
      await js(win, `document.querySelector('#outputMenu [data-v="${value}"]').click()`);
      await sleep(400);
      return choices();
    };
    const key = async (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await sleep(60); };
    const menu = () => js(win, `(() => { const m = document.getElementById('outputMenu'); const r = m.getBoundingClientRect();
      return { open: m.matches(':popover-open'), expanded: document.getElementById('output').getAttribute('aria-expanded'), focused: document.activeElement.dataset?.v || document.activeElement.id, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()`);
    const answer = (filePaths) => { dialog.showOpenDialog = async () => (filePaths ? { canceled: false, filePaths } : { canceled: true, filePaths: [] }); };
    let c = await choices();
    check('nothing chosen: Default and Choose folder', c.options.join() === 'Default,Choose folder…' && c.value === 'Default' && c.note === '', JSON.stringify(c));
    answer(['C:\\Users\\Example\\Converted']);
    c = await pick('choose');
    check('a folder was chosen: Default, the folder, Choose folder, with the folder selected', c.options.join() === 'Default,Converted,Choose folder…' && c.value === 'Converted' && c.note === 'C:\\Users\\Example\\Converted', JSON.stringify(c));
    answer(['D:\\Photos']);
    c = await pick('choose');
    check('a second folder replaces the first, still three choices', c.options.join() === 'Default,Photos,Choose folder…' && c.value === 'Photos', JSON.stringify(c));
    answer(null);
    c = await pick('choose');
    check('closing the folder dialog changes nothing', c.options.join() === 'Default,Photos,Choose folder…' && c.value === 'Photos' && c.selected === 1, JSON.stringify(c));
    await js(win, `document.getElementById('output').click()`);
    await sleep(250);
    let m = await menu();
    check('pressing the button opens the list on the chosen item, inside the window', m.open && m.expanded === 'true' && m.focused === 'current' && m.inside, JSON.stringify(m));
    await shot(win, 'settings-output-folder.png');
    await key('Escape');
    m = await menu();
    check('Escape closes it and returns to the button', !m.open && m.expanded === 'false' && m.focused === 'output', JSON.stringify(m));
    await key('Down');
    await key('Down');
    m = await menu();
    check('the arrow keys open it and move through the choices', m.open && m.focused === 'choose', JSON.stringify(m));
    await key('Home');
    await key('Return');
    await sleep(300);
    c = await choices();
    m = await menu();
    check('Enter on Default picks it and closes the list', !m.open && c.value === 'Default' && current.settings.outputDir === '', JSON.stringify([c, m]));
    answer(['D:\\Photos']);
    await pick('choose');
    await js(win, `document.getElementById('output').click()`);
    await sleep(100);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: 600, y: 500, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: 600, y: 500, button: 'left', clickCount: 1 });
    await sleep(100);
    check('a click outside closes it', !(await menu()).open);
    const fonts = await js(win, `({ button: getComputedStyle(document.getElementById('output')).fontFamily, item: getComputedStyle(document.querySelector('#outputMenu [role="option"]')).fontFamily, body: getComputedStyle(document.body).fontFamily })`);
    check('the button and the list use the same font as the rest of the page', fonts.button === fonts.body && fonts.item === fonts.body, JSON.stringify(fonts));
    c = await pick('default');
    check('Default clears the folder and leaves two choices', c.options.join() === 'Default,Choose folder…' && c.value === 'Default' && current.settings.outputDir === '', JSON.stringify(c));
    win.close();
    await sleep(300);
  }

  console.log('appearance: System, Light or Dark');
  {
    const win = await fresh('all-ready', 'dark');
    await open(win, 'appearance');
    const checked = () => js(win, `[...document.querySelectorAll('.tc')].filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.dataset.v).join()`);
    const isDark = () => js(win, `matchMedia('(prefers-color-scheme: dark)').matches`);
    check('with no theme stored, System is the selected option', (await checked()) === 'system', await checked());
    for (const [theme, dark] of [['light', false], ['dark', true]]) {
      await js(win, `document.querySelector('.tc[data-v="${theme}"]').click()`);
      await sleep(400);
      check(`choosing ${theme} stores it, marks only that card and switches the page`, current.settings.theme === theme && (await checked()) === theme && (await isDark()) === dark, `${current.settings.theme} | ${await checked()} | dark: ${await isDark()}`);
      await shot(win, `settings-appearance-${theme}.png`);
    }
    await js(win, `document.querySelector('.tc[data-v="system"]').click()`);
    await sleep(400);
    check('choosing System stores it and marks only that card', current.settings.theme === 'system' && (await checked()) === 'system');
    win.close();
    await sleep(300);
  }

  console.log('customize: one Compress slider for images and one for PDFs');
  {
    const win = await fresh('all-ready', 'dark');
    await open(win, 'customize');
    const KEYS = { images: 'compressImageLevel', pdf: 'compressPdfLevel', audio: 'compressAudioLevel', video: 'compressVideoLevel' };
    const slider = (which) => `document.querySelector('.slider[data-level="${KEYS[which]}"]')`;
    const state = (which) => js(win, `({ level: ${slider(which)}.value, text: ${slider(which)}.getAttribute('aria-valuetext'), name: document.getElementById('${KEYS[which]}Name').textContent })`);
    const key = async (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await sleep(250); };
    const page = await js(win, `({ title: document.querySelector('.page:not([hidden]) h1').textContent, groups: [...document.querySelectorAll('.page:not([hidden]) h2')].map((n) => n.textContent).join(), rows: [...document.querySelectorAll('.page:not([hidden]) .row b')].map((n) => n.textContent).join(),
      sliders: document.querySelectorAll('.slider').length, labels: [...document.querySelectorAll('.level-head b')].map((b) => b.textContent).join(), ends: [...document.querySelectorAll('.ends')].map((e) => e.textContent).join('|'),
      sentences: document.querySelectorAll('.page:not([hidden]) small, .page:not([hidden]) p, .page:not([hidden]) button:not(.dd-btn)').length, nav: document.querySelector('.nav[data-v="customize"] svg path')?.getAttribute('d') })`);
    check('the page is the key of the wheel, the look of the stack, the Forensic switch and four sliders, Images, Documents, Audio and Video, with only their end names under them and no other text or buttons', page.title === 'Customise' && page.groups === 'Desktop,Tools on the wheel,Compress' && page.rows === 'Open the wheel,Stack,Forensic' && page.sliders === 4 && page.labels === 'Images,Documents,Audio,Video' && page.ends === Array(4).fill('Smallest fileBest quality').join('|') && page.sentences === 0, JSON.stringify(page));
    check('its sidebar icon is the wand, not the sliders General uses', page.nav?.startsWith('m21.64 3.64') && !(await js(win, `document.querySelector('.nav[data-v="general"] svg').innerHTML`)).includes('m21.64 3.64'), String(page.nav));
    const list = (label) => `[...document.querySelectorAll('#page-customize .row')].find((r) => r.querySelector('b').textContent === '${label}')`;
    const keys = `[...${list('Open the wheel')}.querySelectorAll('.dd-menu [role="option"]')]`, looks = `[...${list('Stack')}.querySelectorAll('.dd-menu [role="option"]')]`;
    const chosen = (label = 'Open the wheel') => js(win, `${list(label)}.querySelector('.dd-btn').textContent`);
    const choices = await js(win, `${keys}.map((o) => o.textContent).join()`);
    const atFirst = await chosen();
    await js(win, `document.querySelector('#page-customize .dd-btn').click()`);
    await sleep(250);
    await shot(win, 'settings-customize-keys-dark.png');
    await js(win, `${keys}.find((o) => o.textContent === 'Shift twice').click()`);
    await sleep(150);
    check('Open the wheel offers Ctrl or Shift, one of them, or neither, and stores the choice', choices === 'Ctrl or Shift twice,Ctrl twice,Shift twice,Off' && atFirst === 'Ctrl or Shift twice' && current.settings.desktopKey === 'shift' && await chosen() === 'Shift twice', JSON.stringify([choices, atFirst, current.settings.desktopKey]));
    const refused = await js(win, `settingsApi.set({ desktopKey: 'alt' }).then((s) => s.desktopKey)`);
    check('another key from the page is refused', refused === 'shift', refused);
    const looksAtFirst = [await js(win, `${looks}.map((o) => o.textContent).join()`), await chosen('Stack')].join();
    await js(win, `${list('Stack')}.querySelector('.dd-btn').click()`);
    await sleep(250);
    await shot(win, 'settings-customize-stack-dark.png');
    await js(win, `${looks}[1].click()`);
    await sleep(150);
    check('Stack offers its two looks and stores the choice', looksAtFirst === 'Caption,Instant photo,Caption' && current.settings.stackLook === 'photo' && await chosen('Stack') === 'Instant photo', JSON.stringify([looksAtFirst, current.settings.stackLook]));
    const plain = await js(win, `settingsApi.set({ stackLook: 'tilted' }).then((s) => s.stackLook)`);
    check('another look from the page is refused', plain === 'photo', plain);
    const forensic = `document.querySelector('.switch[data-bind="forensics"]')`;
    const wasOff = await js(win, `!${forensic}.checked`);
    await js(win, `${forensic}.click()`);
    await sleep(150);
    check('Forensic is off at first, and its switch stores that it is on', wasOff && current.settings.forensics === true && await js(win, `${forensic}.checked`), String(current.settings.forensics));
    const all = [await state('images'), await state('pdf'), await state('audio'), await state('video')];
    check('with nothing stored all four sliders are on Balanced', JSON.stringify(all) === JSON.stringify(Array(4).fill({ level: '3', text: 'Balanced', name: 'Balanced' })), JSON.stringify(all));
    const marks = (which) => js(win, `(() => { const t = ${slider(which)}.parentElement; return { ticks: t.querySelectorAll('.ticks i').length, past: t.querySelectorAll('.ticks .past').length, at: t.querySelectorAll('.ticks .at').length, bubble: t.querySelector('.bubble').textContent, shown: +getComputedStyle(t.querySelector('.bubble')).opacity, rec: !document.getElementById('${KEYS[which]}Rec').hidden }; })()`);
    const qualities = shownQualities();
    const balanced = await marks('images');
    check('each slider has five dots on its track, the two before the handle marked, the percentage ready, "Recommended" on Balanced, and the bubble hidden until the slider is used', JSON.stringify(balanced) === JSON.stringify({ ticks: 5, past: 2, at: 1, bubble: qualities.images[2], shown: 0, rec: true }), JSON.stringify(balanced));
    const nameRight = () => js(win, `document.getElementById('${KEYS.images}Name').getBoundingClientRect().right`);
    const atBalanced = await nameRight();
    await js(win, `document.getElementById('q').focus()`);
    for (let i = 0; i < 12 && !(await js(win, `document.activeElement === ${slider('images')}`)); i++) await key('Tab');
    await key('Left');
    const left = await marks('images');
    const atSmaller = await nameRight();
    check(`"Recommended" sits before the stop's name, so the name keeps its right edge (${atBalanced} on Balanced, ${atSmaller} one stop lower; it moved 74.5 px before)`, Math.abs(atBalanced - atSmaller) < 0.5);
    check('one stop lower the handle shows that stop\'s quality, one dot fewer is past, and "Recommended" goes', JSON.stringify(left) === JSON.stringify({ ticks: 5, past: 1, at: 1, bubble: qualities.images[1], shown: 1, rec: false }), JSON.stringify(left));
    check('one stop up from the left end, the bubble is centred over the handle', await js(win, `(() => { const t = ${slider('images')}.parentElement; const b = t.querySelector('.bubble').getBoundingClientRect(), h = t.querySelector('.ticks .at').getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - (h.left + h.right) / 2) < 2; })()`));
    await key('Right');
    await key('Left');
    check('the Left key on Images names Smaller file and stores 2, and Documents does not move', (await state('images')).name === 'Smaller file' && current.settings.compressImageLevel === 2 && current.settings.compressPdfLevel === 3 && (await state('pdf')).level === '3', JSON.stringify(await state('images')));
    await key('Home');
    check('Home goes to Smallest file', (await state('images')).name === 'Smallest file' && current.settings.compressImageLevel === 1);
    check('at the smallest stop the bubble is as far left as keeps a gap to the page edge, on one line', await js(win, `(() => { const t = ${slider('images')}.parentElement; const b = t.querySelector('.bubble').getBoundingClientRect(), s = t.getBoundingClientRect(); return Math.abs(b.left - (s.left - 24)) < 2 && b.height < 28; })()`));
    await shot(win, 'settings-customize-dark-1.png');
    await js(win, `${slider('pdf')}.focus()`);
    await key('End');
    check('End on Documents goes to Best quality and stores 5, and Images stays at 1', (await state('pdf')).name === 'Best quality' && current.settings.compressPdfLevel === 5 && current.settings.compressImageLevel === 1, JSON.stringify(await state('pdf')));
    check('the Documents slider shows the PDF picture quality, and at the far end the bubble is as far right as keeps a gap to the page edge', (await marks('pdf')).bubble === qualities.pdf[4] && await js(win, `(() => { const t = ${slider('pdf')}.parentElement; const b = t.querySelector('.bubble').getBoundingClientRect(), s = t.getBoundingClientRect(); return Math.abs(b.right - (s.right + 24)) < 2 && b.height < 28; })()`));
    for (const which of ['images', 'pdf', 'audio', 'video']) {
      const rect = await js(win, `(() => { ${slider(which)}.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = ${slider(which)}.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; })()`);
      for (const [fraction, level] of [[0.02, 1], [0.5, 3], [0.98, 5], [0.27, 2]]) {
        const x = Math.round(rect.x + rect.w * fraction), y = Math.round(rect.y);
        win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
        await sleep(60);
        win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
        await sleep(300);
        check(`a click ${Math.round(fraction * 100)}% along the ${which} track chooses level ${level}`, current.settings[KEYS[which]] === level && (await state(which)).level === String(level), JSON.stringify(await state(which)));
      }
    }
    check('the Audio slider shows the bit rate it aims at, and its last click left it on level 2', (await marks('audio')).bubble === qualities.audio[1] && /^about \d+ kbit\/s$/.test(qualities.audio[1]) && current.settings.compressAudioLevel === 2);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 700, y: 20 });
    await sleep(300);
    check('the Video slider has no bubble, because its encoder setting means nothing to a user (it repeated "Smaller file", the name above the track)', (await marks('video')).bubble === '' && (await js(win, `getComputedStyle(${slider('video')}.parentElement.querySelector('.bubble')).display`)) === 'none' && current.settings.compressVideoLevel === 2);
    check('after a click, with the pointer moved away, the slider keeps focus', await js(win, `document.activeElement === ${slider('video')}`));

    // The logo's one green segment sits between 45 and 90 degrees clockwise from the top, so where it is shows how far the handle has turned.
    const green = async () => {
      const [cx, cy] = await js(win, `(() => { const r = ${slider('images')}.parentElement.querySelector('.ticks .at').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      const box = 44, b = (await win.webContents.capturePage({ x: Math.round(cx) - box / 2, y: Math.round(cy) - box / 2, width: box, height: box })).toBitmap();
      const side = Math.sqrt(b.length / 4);
      let x = 0, y = 0;
      for (let i = 0; i < b.length; i += 4) if (b[i + 1] > b[i + 2] + 10 && b[i + 1] > b[i]) { x += ((i / 4) % side) - side / 2; y += Math.floor(i / 4 / side) - side / 2; }
      return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    };
    const near = (angle, want) => Math.abs(((angle - want + 540) % 360) - 180) < 8;
    const at = (n) => 67.5 + 45 * (n - 1);
    const press = (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); };
    win.webContents.debugger.attach('1.3');
    await motion('no-preference');
    await js(win, `${slider('images')}.focus()`);
    press('Home');
    await sleep(700);
    const turns = [await green()];
    for (let n = 2; n <= 5; n++) { press('Right'); await sleep(600); turns.push(await green()); }
    check('the handle is the Pomelo fruit, and it turns one of its eight segments for each stop', turns.every((a, i) => near(a, at(i + 1))), turns.map(Math.round).join('|'));
    press('Left');
    const during = [];
    for (let i = 0; i < 6; i++) { await sleep(25); during.push(await green()); }
    await sleep(600);
    const settled = await green();
    check('the turn is eased: on its way the fruit passes angles between the two stops, then it settles on the new one', during.some((a) => !near(a, at(5)) && !near(a, at(4))) && near(settled, at(4)), `${during.map(Math.round).join(',')} then ${Math.round(settled)}`);
    await motion('reduce');
    press('Left');
    await sleep(40);
    const still = await green();
    check('with reduced motion it turns at once', near(still, at(3)), String(Math.round(still)));
    await motion('no-preference');

    slowStore = 150;
    await js(win, `window.seenLevels = []; window.seenTimer = setInterval(() => seenLevels.push(+${slider('images')}.value), 10)`);
    press('Left');
    await sleep(40);
    press('Left');
    await sleep(500);
    const seen = await js(win, `(clearInterval(seenTimer), seenLevels)`);
    slowStore = 0;
    check('with a store that answers in 150 ms, two quick presses go 3, 2, 1 and the handle never steps back (it bounced to 2 and back to 1)', seen.every((v, i) => !i || v <= seen[i - 1]) && seen.at(-1) === 1 && current.settings.compressImageLevel === 1, [...new Set(seen)].join());
    await js(win, `(() => { const q = document.getElementById('q'); q.value = 'compress'; q.dispatchEvent(new Event('input')); })()`);
    await sleep(150);
    check('searching for "compress" finds the section', (await visiblePage(win)) === 'customize', await visiblePage(win));
    const described = await js(win, `[...document.querySelectorAll('.slider')].map((s) => { const d = document.getElementById(s.getAttribute('aria-describedby')); return d.hidden && d.textContent === s.closest('.level').title; }).every(Boolean)`);
    check('each slider is described by the formats it covers, in a hidden span, the same words as its tooltip', described);
    for (const [q, want] of [['mp3', 'Audio'], ['jpg', 'Images'], ['video', 'Video']]) {
      await js(win, `(() => { const q = document.getElementById('q'); q.value = '${q}'; q.dispatchEvent(new Event('input')); })()`);
      await sleep(150);
      const shown = await js(win, `[...document.querySelectorAll('.level')].filter((l) => l.offsetParent).map((l) => l.querySelector('b').textContent).join()`);
      check(`searching for "${q}" shows only the ${want} slider (before, "mp3" and "jpg" found nothing and "video" showed all four)`, shown === want, shown);
    }
    win.close();
    await sleep(300);
    for (const look of ['light', 'dark']) {
      const themed = await fresh('all-ready', look);
      await open(themed, 'customize');
      await sleep(300);
      const ink = await js(themed, `(() => { ${SEEN} const style = getComputedStyle(document.documentElement);
        return { card: ink(document.querySelector('.slider')).back, accent: seen(style.getPropertyValue('--accent'), '#fff'), name: ink(document.querySelector('.level-head output')), ends: ink(document.querySelector('.ends span')), bubble: ink(document.querySelector('.bubble')), rec: ink(document.querySelector('.rec')) }; })()`);
      const ratios = { name: +contrast(ink.name.text, ink.name.back).toFixed(2), ends: +contrast(ink.ends.text, ink.ends.back).toFixed(2), accent: +contrast(ink.accent, ink.card).toFixed(2), bubble: +contrast(ink.bubble.text, ink.bubble.back).toFixed(2), rec: +contrast(ink.rec.text, ink.rec.back).toFixed(2) };
      check(`${look}: the stop's name, the end names, "Recommended" and the bubble are 4.5:1, and the filled track stands out from the page by 3:1`, ratios.name >= 4.5 && ratios.ends >= 4.5 && ratios.bubble >= 4.5 && ratios.rec >= 4.5 && ratios.accent >= 3, JSON.stringify(ratios));
      const heads = await js(themed, `(() => { ${SEEN} const tick = document.querySelector('.ticks i:last-child');
        return { group: ink(document.querySelector('#page-customize h2')), side: ink(document.querySelector('.navgroup')), tick: ink(tick).back, page: ink(tick.parentElement).back }; })()`);
      const was = look === 'light' ? { group: 3.84, side: 3.73, tick: 2.14, track: 1.13, thumb: 1.13 } : { group: 6.51, side: 6.30, tick: 3.11, track: 1.26, thumb: 1.26 };
      const now = { group: +contrast(heads.group.text, heads.group.back).toFixed(2), side: +contrast(heads.side.text, heads.side.back).toFixed(2), tick: +contrast(heads.tick, heads.page).toFixed(2) };
      check(`${look}: the group heading and the sidebar's headings are ${now.group}:1 and ${now.side}:1 (were ${was.group} and ${was.side}), the stop marks ${now.tick}:1 against the page (were ${was.tick})`, now.group >= 4.5 && now.side >= 4.5 && now.tick >= 3, JSON.stringify(heads));
      const spots = await js(themed, `(() => { const t = document.querySelector('.track').getBoundingClientRect(), c = document.getElementById('content').getBoundingClientRect();
        return { track: [t.left + t.width * 0.875, t.top + 11], page: [t.left + t.width * 0.875, t.top - 20], thumb: [c.right - 5, c.top + 30], gutter: [c.right - 20, c.top + 30], fruit: [t.left + t.width / 2 - 3, t.top + 3.6] }; })()`);
      const px = {};
      for (const [name, [x, y]] of Object.entries(spots)) { const b = (await themed.webContents.capturePage({ x: Math.round(x), y: Math.round(y), width: 1, height: 1 })).toBitmap(); px[name] = [b[2], b[1], b[0]]; }
      const track = +contrast(px.track, px.page).toFixed(2), thumb = +contrast(px.thumb, px.gutter).toFixed(2);
      check(`${look}: the empty part of a track is ${track}:1 against the page (was ${was.track}), and the scroll bar that says the page goes on is ${thumb}:1 (was ${was.thumb})`, track >= 1.5 && thumb >= 1.5, JSON.stringify(px));
      const fruit = +contrast(px.fruit, px.page).toFixed(2);
      check(`${look}: the pink of the fruit on the handle is ${fruit}:1 against the page (the white handle it replaced had a pink edge)`, fruit >= 3, JSON.stringify(px.fruit));
      check(`${look}: the sidebar scrolls with the same slim bar as the page, not the plain Windows one`, await js(themed, `['nav', 'content'].every((id) => { const n = document.getElementById(id), s = getComputedStyle(n); return n.classList.contains('slimbar') && s.scrollbarColor === 'auto' && s.scrollbarWidth === 'auto'; })`));
      await js(themed, `document.querySelector('.slider').focus()`);
      await sleep(250);
      await shot(themed, `settings-customize-${look}.png`);
      themed.close();
      await sleep(300);
    }
  }

  console.log('engines: Install buttons, live progress, failure');
  {
    const win = await fresh('none-installed', 'dark');
    await open(win, 'engines');
    const rows = () => js(win, `[...document.querySelectorAll('#page-engines .row')].map((r) => ({ name: r.querySelector('b').textContent, chip: r.querySelector('.chip').textContent, button: r.querySelector('button.chip') ? !r.querySelector('button.chip').disabled : null, role: r.querySelector('small').textContent }))`);
    const press = (name) => js(win, `[...document.querySelectorAll('#page-engines .row')].find((r) => r.querySelector('b').textContent === '${name}').querySelector('button').click()`);
    const installable = await js(win, `ENGINES.filter((e) => e.install).map((e) => e.name)`);
    let r = await rows();
    check('missing optional engines say Install, and the meter counts the ready ones', installable.every((n) => r.find((x) => x.name === n).chip === 'Install') && (await js(win, `document.querySelector('#page-engines .group b').textContent`)) === '1 of 8 engines ready');
    check('FFmpeg (ships with Pomelo) is not an Install button', r.find((x) => x.name === 'FFmpeg').button === null);
    check('the meter fills in proportion', await js(win, `Math.abs(parseFloat(document.querySelector('.meter i').style.width) - 100 / 8) < 0.1`));
    await shot(win, 'settings-engines-install.png');
    installHold = 1500;
    await press('Pandoc');
    await sleep(150);
    r = await rows();
    const bar = () => js(win, `(() => { const b = document.getElementById('bar-pandoc'); return b && { busy: b.classList.contains('busy'), width: b.firstElementChild.style.width, now: b.getAttribute('aria-valuenow'), same: b === window.tagged }; })()`);
    check('pressing Install shows Installing with live progress text', r.find((x) => x.name === 'Pandoc').chip === 'Installing…' && /Downloading/.test(r.find((x) => x.name === 'Pandoc').role), r.find((x) => x.name === 'Pandoc').role);
    check('with no figure yet the bar moves instead of showing a number', (await bar())?.busy === true && (await bar()).now === null, JSON.stringify(await bar()));
    check('the other Install buttons wait (one install at a time)', r.filter((x) => x.chip === 'Install').every((x) => x.button === false));
    await js(win, `window.tagged = document.getElementById('bar-pandoc')`);
    await sleep(300);
    r = await rows();
    check('a figure turns the bar into a measure and the chip into its percentage, on the same bar', JSON.stringify(await bar()) === '{"busy":false,"width":"25%","now":"25","same":true}' && r.find((x) => x.name === 'Pandoc').chip === '25%' && /10 of 38 MB/.test(r.find((x) => x.name === 'Pandoc').role), JSON.stringify([await bar(), r.find((x) => x.name === 'Pandoc')]));
    await sleep(300);
    r = await rows();
    check('the next figure moves that bar on, with its note', JSON.stringify(await bar()) === '{"busy":false,"width":"60%","now":"60","same":true}' && r.find((x) => x.name === 'Pandoc').chip === '60%' && r.find((x) => x.name === 'Pandoc').role === 'Unpacking Pandoc…', JSON.stringify([await bar(), r.find((x) => x.name === 'Pandoc')]));
    await shot(win, 'settings-engines-installing.png');
    for (const look of ['light', 'dark']) {
      nativeTheme.themeSource = look;
      await sleep(300);
      const [fill, track] = await js(win, `(() => { ${SEEN} const b = document.getElementById('bar-pandoc'); return [seen(getComputedStyle(b.firstElementChild).backgroundColor), ink(b).back]; })()`);
      const ratio = +contrast(fill, track).toFixed(2);
      check(`${look}: the bar's fill stands out from its track by 3:1 (${ratio})`, ratio >= 3, JSON.stringify({ fill, track }));
    }
    await sleep(1500);
    installHold = 0;
    r = await rows();
    check('when done the engine shows Ready, and the install was asked for once', r.find((x) => x.name === 'Pandoc').chip === 'Ready' && installs.join() === 'pandoc', installs.join());
    installOutcome = { ok: false, message: 'Python could not be installed: No available upgrade found. Install the 64-bit (x64) Python 3.12 from python.org, then try again' };
    await press('PDF engine');
    await sleep(900);
    r = await rows();
    const pdf = r.find((x) => x.name === 'PDF engine');
    check('a failed install shows the reason and a Retry button', pdf.chip === 'Retry' && pdf.role === installOutcome.message, `${pdf.chip} | ${pdf.role}`);
    await shot(win, 'settings-engines-failed.png');
    for (const look of ['light', 'dark']) {
      nativeTheme.themeSource = look;
      await sleep(300);
      const inks = await js(win, `(() => { ${SEEN} return [ink(document.getElementById('ver')), ink(document.querySelector('#page-engines small.bad'))]; })()`);
      const ratios = inks.map((i) => +contrast(i.text, i.back).toFixed(2));
      check(`${look}: the version under the sidebar and the reason an install failed reach 4.5:1 (${ratios.join(', ')})`, ratios.every((n) => n >= 4.5), JSON.stringify(inks));
      const buttons = await js(win, `(() => { ${SEEN}
        const fill = seen(getComputedStyle(document.body).getPropertyValue('--accent-2'));
        return [...document.querySelectorAll('#page-engines button.chip')].map((button) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          const label = range.getBoundingClientRect();
          const frame = button.getBoundingClientRect();
          return { width: frame.width, offset: label.x + label.width / 2 - frame.x - frame.width / 2, fill, ...ink(button) };
        });
      })()`);
      const sizes = await js(win, `[...document.querySelectorAll('#page-engines .chip')].filter((c) => /^(Ready|Install|Retry)$/.test(c.textContent)).map((c) => { const f = c.getBoundingClientRect(); return [c.textContent, f.width, f.height]; })`);
      check(`${look}: Ready, Install and Retry are the same size`, new Set(sizes.map((s) => s[0])).size === 3 && sizes.every((s) => s[1] === sizes[0][1] && s[2] === sizes[0][2]), JSON.stringify(sizes));
      check(`${look}: Install and Retry have equally wide filled buttons, centred labels and readable text`, buttons.length > 1 && buttons.every((b) =>
        b.width === buttons[0].width && Math.abs(b.offset) < 1 && b.back.join() === b.fill.join() && contrast(b.text, b.back) >= 4.5), JSON.stringify(buttons));
    }
    installOutcome = { ok: true };
    win.close();
    await sleep(300);
  }

  console.log('engines: a pack from an older version');
  {
    const win = await fresh('old-pack', 'dark');
    await open(win, 'engines');
    const chips = () => js(win, `Object.fromEntries([...document.querySelectorAll('#page-engines .row')].map((r) => [r.querySelector('b').textContent, r.querySelector('.chip').textContent]))`);
    let c = await chips();
    check('its engines work but offer Retry, the rest stay Ready', ['PDF engine', 'OCR', 'HEIC export'].every((n) => c[n] === 'Retry') && c.LibreOffice === 'Ready' && c.Pandoc === 'Ready', JSON.stringify(c));
    await sleep(600);
    await shot(win, 'settings-engines-old-pack.png');
    win.webContents.send('engines:progress', { keys: ['pdf', 'ocr', 'heic'], note: 'Unpacking the PDF components…' });
    await sleep(300);
    const busy = await chips();
    win.webContents.send('engines:progress', { keys: [], engines: current.engines, pending: current.pending });
    await sleep(300);
    c = await chips();
    check('an install the page did not ask for ends too: Retry comes back after a failure', busy['PDF engine'] === 'Installing…' && c['PDF engine'] === 'Retry', JSON.stringify([busy, c]));
    await js(win, `document.querySelector('#page-engines button.chip[data-v="pdf"]').click()`);
    await sleep(900);
    c = await chips();
    check('once it is installed again they are all Ready', Object.values(c).every((v) => v === 'Ready'), JSON.stringify(c));
    win.close();
    await sleep(300);
  }

  console.log('updates: states and the version line');
  {
    const win = await fresh('all-ready', 'dark');
    await open(win, 'updates');
    const ui = () => js(win, `(() => { const r = document.querySelector('#page-updates .row'); const s = r.querySelector('small'); const b = r.querySelector('button');
      return { version: r.querySelector('b').textContent, status: s ? s.textContent : '', btn: b.textContent, primary: b.classList.contains('primary'), disabled: b.disabled }; })()`);
    const click = () => js(win, `document.querySelector('#page-updates [data-action="update"]').click()`);
    const first = await ui();
    check('before any check: "Version 0.1.0", Check for updates, no status line', first.version === 'Version 0.1.0' && first.btn === 'Check for updates' && first.status === '', JSON.stringify(first));
    for (const [label, update, want] of [
      ['not configured yet', { state: 'unconfigured', current: '0.1.0' }, (u) => /once Pomelo is released/.test(u.status) && u.btn === 'Check for updates'],
      ['up to date', { state: 'uptodate', current: '0.1.0' }, (u) => /up to date/.test(u.status) && u.btn === 'Check again'],
      ['update available', { state: 'available', current: '0.1.0', latest: '0.2.0', url: 'https://github.com/o/r/releases/download/v0.2.0/Pomelo-Setup-0.2.0.exe' }, (u) => /Version 0\.1\.0\s*>\s*Version 0\.2\.0/.test(u.version) && u.btn === 'Download update' && u.primary],
      ['server error', { state: 'error', current: '0.1.0', message: "Couldn't reach the update server. Check your internet connection" }, (u) => u.btn === 'Try again' && /reach the update server/.test(u.status)],
    ]) {
      await js(win, `update = { state: 'idle' }; renderUpdates();`);
      nextUpdate = update;
      await click();
      await sleep(60);
      const during = await ui();
      check(`${label}: shows Checking while waiting`, during.btn === 'Checking…' && during.disabled);
      await sleep(600);
      const after = await ui();
      check(`${label}: [${after.version}] [${after.status}] button "${after.btn}"`, want(after));
      await shot(win, `settings-update-${label.replace(/\W+/g, '-')}.png`);
      if (update.state === 'available') {
        await click();
        await sleep(150);
        check('available: Download update opens the download link', downloads[0] === update.url);
      }
    }
    const installable = { state: 'available', current: '0.1.0', latest: '0.2.0', installable: true, url: 'https://github.com/o/r/releases/download/v0.2.0/Pomelo-Setup-x64.exe' };
    installAnswer = async () => ({ ok: false, message: 'Save or close files with unsaved changes, then try again', fallback: true });
    await js(win, `update = ${JSON.stringify(installable)}; renderUpdates();`);
    await click();
    await sleep(150);
    const blocked = await ui();
    check('an update held back by unsaved changes says what to do, with Try again', blocked.btn === 'Try again' && /Save or close files with unsaved changes, then try again/.test(blocked.status), JSON.stringify(blocked));
    let finishInstall;
    installAnswer = (e) => {
      e.sender.send('updates:progress', { phase: 'download', fraction: 0.42, received: 42 * 1048576, total: 100 * 1048576, left: 9 });
      return new Promise((resolve) => { finishInstall = resolve; });
    };
    await click();
    await sleep(500);
    const downloading = await ui();
    check('one press of Try again starts the download again', updateInstalls.length === 2 && downloading.btn === 'Downloading 42%' && downloading.disabled, JSON.stringify(downloading));
    const fill = await js(win, `(() => { const b = document.querySelector('#page-updates [data-action="update"]'); const f = getComputedStyle(b, '::before');
      return { share: parseFloat(f.width) / b.getBoundingClientRect().width, shown: f.opacity, sheen: getComputedStyle(b, '::after').animationName, still: matchMedia('(prefers-reduced-motion: reduce)').matches, opacity: getComputedStyle(b).opacity }; })()`);
    check('the Downloading button fills from the left as the update downloads, at full strength, with a sheen unless motion is reduced', Math.abs(fill.share - 0.42) < 0.03 && fill.shown === '1' && fill.sheen === (fill.still ? 'none' : 'sheen') && fill.opacity === '1', JSON.stringify(fill));
    await shot(win, 'settings-update-downloading.png');
    const same = await js(win, `(() => { const b = document.querySelector('#page-updates [data-action="update"]'); b.dataset.mark = 'kept'; return true; })()`);
    win.webContents.send('updates:progress', { phase: 'download', fraction: 0.8, received: 80 * 1048576, total: 100 * 1048576, left: 2 });
    await sleep(80);
    const gliding = await js(win, `(() => { const b = document.querySelector('#page-updates [data-action="update"]'); return { kept: b.dataset.mark, share: parseFloat(getComputedStyle(b, '::before').width) / b.getBoundingClientRect().width, label: b.textContent }; })()`);
    check('more progress changes the same button, and the fill glides there instead of jumping', same && gliding.kept === 'kept' && gliding.label === 'Downloading 80%' && gliding.share > 0.42 && gliding.share < 0.79, JSON.stringify(gliding));
    win.webContents.send('updates:progress', { phase: 'download', fraction: 0.05, received: 5 * 1048576, total: 100 * 1048576, left: 240 });
    await sleep(80);
    check('a long wait is told in minutes, as the update window does', (await ui()).status === '5.0 MB of 100 MB · about 4 min left', (await ui()).status);
    win.webContents.send('updates:found', installable);
    win.webContents.send('settings:go', { page: 'updates', check: true });
    await js(win, `(() => { const box = document.querySelector('[data-bind="autoUpdate"]'); for (const on of [false, true]) { box.checked = on; box.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
    await sleep(300);
    const undisturbed = await ui();
    check('an update found meanwhile, or a check asked for, leaves the download on screen', undisturbed.btn === 'Downloading 5%' && undisturbed.disabled, JSON.stringify(undisturbed));
    win.webContents.send('updates:progress', { phase: 'install' });
    await sleep(700);
    const installing = await js(win, `(() => { const b = document.querySelector('#page-updates [data-action="update"]'); return { label: b.textContent, share: parseFloat(getComputedStyle(b, '::before').width) / b.getBoundingClientRect().width, swap: b.firstElementChild.classList.contains('swap') }; })()`);
    check('when the download is in, the full button says Installing, and the label slides in', installing.label === 'Installing…' && installing.share > 0.98 && installing.swap, JSON.stringify(installing));
    await shot(win, 'settings-update-installing.png');
    const look = `(() => { const b = document.querySelector('#page-updates [data-action="update"]'); const f = getComputedStyle(b, '::before');
      return { label: b.textContent, opacity: Number(f.opacity), share: parseFloat(f.width) / b.getBoundingClientRect().width, swap: b.firstElementChild.classList.contains('swap') }; })()`;
    finishInstall({ ok: false, message: 'The download was interrupted' });
    await sleep(120);
    const failing = await js(win, look);
    check('a failed download turns the button into Try again, and the fill fades out instead of vanishing', failing.label === 'Try again' && failing.swap && failing.opacity > 0.05 && failing.opacity < 0.95, JSON.stringify(failing));
    await sleep(500);
    installAnswer = () => new Promise((resolve) => { finishInstall = resolve; });
    await click();
    await sleep(60);
    const again = await js(win, look);
    check('Try again starts the fill from empty, not from where the last one ended', again.label === 'Downloading' && again.share < 0.05, JSON.stringify(again));
    finishInstall({ ok: false, cancelled: true });
    await sleep(150);
    const cancelled = await ui();
    check('a cancelled download goes back to Download update, with no fill', cancelled.btn === 'Download update' && cancelled.primary && !(await js(win, `document.querySelector('#page-updates [data-action="update"]').classList.contains('filling')`)), JSON.stringify(cancelled));
    await js(win, `update = { state: 'error', message: '<b>x</b>' }; renderUpdates();`);
    check('text from outside is shown as text, never as markup', (await js(win, `document.querySelectorAll('#updateControls b').length`)) === 2);
    win.close();
    await sleep(300);
  }

  console.log('updates: the release history');
  {
    const win = await fresh('all-ready', 'dark');
    await open(win, 'updates');
    await sleep(400);
    const h = await js(win, `({ heading: document.querySelector('#history h2').textContent, cards: [...document.querySelectorAll('.release')].map((r) => r.querySelector('.ver').textContent + ':' + r.open).join(),
      when: document.querySelector('.release .when').textContent, installed: [...document.querySelectorAll('.release')].map((r) => !!r.querySelector('.chip')).join(),
      kinds: [...document.querySelectorAll('.release:first-child .kind h3')].map((k) => k.textContent).join(), items: [...document.querySelectorAll('.release:first-child li')].map((li) => li.textContent).join('|'),
      code: document.querySelector('.release:first-child li code')?.textContent, markup: document.querySelectorAll('.release:first-child li b').length, subtext: document.querySelectorAll('.release li span, .release li small, .release li p').length,
      plain: getComputedStyle(document.querySelector('.release:first-child li')).color === getComputedStyle(document.body).color })`);
    check('newest release first and open, the older one folded, with its date written out', h.heading === 'Release history' && h.cards === '0.1.0:true,0.0.9:false,0.0.8:false,0.0.7:false' && h.when === '9 Nov 2026', JSON.stringify(h));
    check('the installed version is marked, and only that one', h.installed === 'true,false,false,false', h.installed);
    check('changes are grouped by kind and each is one line, with no subtext', h.kinds === 'Added,Fixed' && h.items === 'A sidebar, with Ctrl+F for search|Markup such as <b>x</b> is shown as text|A crash' && h.subtext === 0, JSON.stringify(h));
    check('code in a headline is drawn, other markup is shown as text', h.code === 'Ctrl+F' && h.markup === 0, JSON.stringify(h));
    check('a headline is full-strength text', h.plain);
    await shot(win, 'settings-updates-history.png');
    await js(win, `document.querySelectorAll('.release')[1].querySelector('summary').click()`);
    await sleep(300);
    check('opening another release closes the first', (await js(win, `[...document.querySelectorAll('.release')].map((r) => r.open).join()`)) === 'false,true,false,false');
    for (const look of ['dark', 'light']) {
      nativeTheme.themeSource = look;
      await sleep(300);
      await js(win, `document.querySelectorAll('.release')[2].open = true`);
      await sleep(300);
      const long = await js(win, `(() => { const r = document.querySelectorAll('.release')[2]; const s = r.querySelector('.sheet');
        return { shown: r.querySelectorAll('.notes li').length, more: r.querySelector('.more')?.textContent, all: s.querySelectorAll('li').length, kinds: [...s.querySelectorAll('h3')].map((h) => h.textContent).join(),
          whole: [...document.querySelectorAll('.release')].map((x) => x.querySelector('.more') ? 'more' : 'whole:' + x.querySelectorAll('.notes li').length).join(), open: s.open }; })()`);
      check(`${look}: a release of 17 changes shows 10 and Read more, the dialog holds all 17, and releases of 12 or fewer show whole`, long.shown === 10 && long.more === 'Read more…' && long.all === 17 && long.kinds === 'Added,Fixed' && long.whole === 'whole:3,whole:1,more,whole:12' && !long.open, JSON.stringify(long));
      await shot(win, `settings-updates-readmore-${look}.png`);
      const link = await js(win, `(() => { ${SEEN} return ink(document.querySelectorAll('.release')[2].querySelector('.more')); })()`);
      const linkRatio = +contrast(link.text, link.back).toFixed(2);
      check(`${look}: Read more reaches 4.5:1 on the card (${linkRatio})`, linkRatio >= 4.5, JSON.stringify(link));

      await js(win, `(() => { const b = document.querySelectorAll('.release')[2].querySelector('.more'); b.focus(); b.click(); })()`);
      await sleep(500);
      const sheet = await js(win, `(() => { const s = document.querySelector('.sheet[open]'); const pane = s.querySelector('.sheet-scroll');
        const box = s.getBoundingClientRect(); const head = s.querySelector('header');
        return { open: !!s, modal: s.matches(':modal'), title: head.querySelector('.ver').textContent, label: s.getAttribute('aria-label'), focus: document.activeElement.matches('[data-close]'), items: s.querySelectorAll('li').length,
          scrolls: pane.scrollHeight > pane.clientHeight, bar: pane.offsetWidth - pane.clientWidth,
          inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight }; })()`);
      check(`${look}: Read more opens a modal dialog for that release, focus on Close, a scroll pane with the shared slim bar`,
        sheet.open && sheet.modal && sheet.title === '0.0.8' && sheet.label === 'Changes in 0.0.8' && sheet.focus && sheet.items === 17 && sheet.scrolls && sheet.bar === 10 && sheet.inside, JSON.stringify(sheet));
      await shot(win, `settings-updates-dialog-${look}.png`);
      await js(win, `document.querySelector('.sheet[open] .sheet-scroll').scrollTop = 1e6`);
      await sleep(250);
      const end = await js(win, `(() => { const pane = document.querySelector('.sheet[open] .sheet-scroll'); return { atEnd: Math.abs(pane.scrollHeight - pane.clientHeight - pane.scrollTop) < 2, last: [...pane.querySelectorAll('li')].pop().textContent.slice(0, 12) }; })()`);
      check(`${look}: scrolled to the end it shows the last change`, end.atEnd && end.last === 'Fixed thing ', JSON.stringify(end));
      await shot(win, `settings-updates-dialog-end-${look}.png`);
      const edge = await js(win, `(() => { ${SEEN} const s = document.querySelector('.sheet[open]'); const b = getComputedStyle(s);
        return { edge: seen(b.borderTopColor, getComputedStyle(s).backgroundColor), card: seen(b.backgroundColor) }; })()`);
      const ring = +contrast(edge.edge, edge.card).toFixed(2);
      check(`${look}: the dialog's edge is told from its surface (${ring})`, ring >= 1.3, JSON.stringify(edge));

      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await sleep(300);
      const back = await js(win, `({ open: !!document.querySelector('.sheet[open]'), focus: document.activeElement.className })`);
      check(`${look}: Esc closes it and the focus goes back to Read more`, !back.open && back.focus === 'more', JSON.stringify(back));
      await js(win, `(() => { const b = document.querySelectorAll('.release')[2].querySelector('.more'); b.focus(); b.click(); })()`);
      await sleep(400);
      await js(win, `document.querySelector('.sheet[open] [data-close]').click()`);
      await sleep(200);
      check(`${look}: the Close button closes it`, await js(win, `!document.querySelector('.sheet[open]')`));
      await js(win, `(() => { const b = document.querySelectorAll('.release')[2].querySelector('.more'); b.focus(); b.click(); })()`);
      await sleep(400);
      win.webContents.sendInputEvent({ type: 'mouseDown', x: 40, y: 300, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: 40, y: 300, button: 'left', clickCount: 1 });
      await sleep(250);
      check(`${look}: a click outside the dialog closes it`, await js(win, `!document.querySelector('.sheet[open]')`));
      await js(win, `document.querySelectorAll('.release')[2].open = false`);
    }
    await js(win, `(() => { const q = document.getElementById('q'); q.value = 'older change'; q.dispatchEvent(new Event('input')); })()`);
    await sleep(100);
    check('search finds a change inside a release', (await visiblePage(win)) === 'updates' && (await js(win, `[...document.querySelectorAll('.release')].filter((r) => !r.hidden).length`)) === 1);
    win.close();
    await sleep(300);
  }

  console.log('diagnostics and about');
  {
    const win = await fresh('all-ready', 'dark');
    await open(win, 'diagnostics');
    await js(win, `document.getElementById('copyBtn').click()`);
    await sleep(200);
    const text = String(await clipboard.readText());
    check('Copy puts version, Windows and engine info on the clipboard', /Pomelo 0\.1\.0/.test(text) && /Windows 10/.test(text) && /FFmpeg/.test(text) && /LibreOffice/.test(text), JSON.stringify(text.slice(0, 120)));
    check('the folder of the person who uses the PC is not in it', text.includes('%USERPROFILE%') && !/someone-with/.test(text), JSON.stringify(text.slice(-200)));
    check('and the button says Copied', (await js(win, `document.getElementById('copyBtn').textContent`)) === 'Copied');
    await js(win, `document.getElementById('copyBtn').click()`);
    await sleep(2000);
    check('pressed twice, it says Copy again afterwards', (await js(win, `document.getElementById('copyBtn').textContent`)) === 'Copy');
    await open(win, 'about');
    const about = await js(win, `({ version: /Version 0\\.1\\.0/.test(document.querySelector('.about').textContent), link: document.querySelector('#page-about a.btn').href, last: document.querySelector('#page-about .group:last-child').classList.contains('danger') })`);
    check('About shows the version and the licence link, with Uninstall in its own group at the bottom', about.version && about.link === 'https://github.com/zzvimalzz/pomelo#licence' && about.last, JSON.stringify(about));
    await js(win, `document.getElementById('uninstall').click()`);
    await sleep(500);
    const afterCancel = await js(win, `({ disabled: document.getElementById('uninstall').disabled, text: document.getElementById('uninstall').textContent })`);
    check('Uninstall asks the main process; cancelling leaves the button usable', uninstalls.length === 1 && !afterCancel.disabled && afterCancel.text === 'Uninstall');
    uninstallAnswer = { ok: true };
    await js(win, `document.getElementById('uninstall').click()`);
    await sleep(500);
    const afterGo = await js(win, `({ disabled: document.getElementById('uninstall').disabled, text: document.getElementById('uninstall').textContent })`);
    check('confirmed: the button shows Uninstalling until Pomelo quits', afterGo.disabled && afterGo.text === 'Uninstalling', afterGo.text);
    uninstallAnswer = { ok: false };
    win.close();
    await sleep(300);
  }

  console.log('opening on a section, as the tray does');
  {
    const win = await fresh('all-ready', 'dark', { page: 'help' });
    check('opened with a target: that section is showing', (await visiblePage(win)) === 'help');
    settingsWindow.open(asset, { page: 'updates', check: true });
    await sleep(700);
    check('already open: the same window moves to the section and starts an update check', settingsWindow.getWindow() === win && (await visiblePage(win)) === 'updates' && checks.length > 0, `${await visiblePage(win)} ${checks.length}`);
    win.close();
    await sleep(300);
    const before = checks.length;
    const w2 = await fresh('all-ready', 'dark', { page: 'updates', check: true });
    await sleep(600);
    check('a new window opened with check: true checks at once', (await visiblePage(w2)) === 'updates' && checks.length === before + 1, `${checks.length - before}`);
    w2.close();
    await sleep(300);
    nativeTheme.themeSource = 'dark';
    settingsWindow.open(asset);
    settingsWindow.open(asset, { page: 'diagnostics' });
    await sleep(1800);
    check('asked for a section while the window is still loading: it still gets there', (await visiblePage(settingsWindow.getWindow())) === 'diagnostics');
    settingsWindow.getWindow().close();
    await sleep(300);
  }

  console.log('Help: the animation');
  const win = await fresh('all-ready', 'dark', { page: 'help' });
  win.webContents.debugger.attach('1.3');
  await motion('no-preference');
  await sleep(500);
  const at = (t) => js(win, `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ${t * 1000}; })`);
  const read = (selector, prop = 'opacity') => js(win, `+getComputedStyle(document.querySelector('${selector}')).${prop}`);
  const values = (list) => Promise.all(list.map((s) => read(s)));
  const built = await js(win, `({ tiles: document.querySelectorAll('#files .tile').length, segs: document.querySelectorAll('.segs .seg').length, steps: document.querySelectorAll('.tour-steps li').length,
    play: document.getElementById('tour').classList.contains('play'), icons: document.querySelectorAll('#files .tile .picon .badge').length, hot: document.querySelector('.hotseg .label').textContent,
    busy: document.getElementById('toastBusy').textContent, file: document.getElementById('toastFile').textContent, stage: [document.getElementById('stage').offsetWidth, document.getElementById('stage').offsetHeight],
    inside: (() => { const s = document.getElementById('stage').getBoundingClientRect(); const c = document.getElementById('content').getBoundingClientRect(); return s.left >= c.left && s.right <= c.right; })() })`);
  check('four files in the window, a segment for each format, three steps', built.tiles === 4 && built.segs === FORMATS.docx.targets.length && built.steps === 3, JSON.stringify(built));
  check('the files and the wheel use the real icon drawing', built.icons === 4);
  check('the highlighted format, the toast and the new file name the first format', built.hot === 'PDF' && built.busy === 'Converting to PDF' && built.file === 'Report.pdf');
  check('the animation is running, 480 x 270, inside the page', built.play && built.stage.join('x') === '480x270' && built.inside);
  const props = await js(win, `[...new Set(document.getAnimations().flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))))]`);
  check(`only the compositor is asked to animate: ${props.filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)).join(', ')}`, props.every((p) => COMPOSITOR.has(p)), props.join());
  const lengths = await js(win, `[...new Set(document.getAnimations().filter((a) => a.animationName !== 'fold-in' && a.animationName !== 'page-in').map((a) => a.effect.getTiming().duration))]`);
  check('every animation of the timeline lasts the same ten seconds, so they cannot drift apart', lengths.join() === '10000', lengths.join());
  await at(0.5);
  let v = await values(['.wheelbox', '.cursor', '.tour-steps .s1']);
  check('at 0.5 s the cursor is there, the wheel is not, and the first step is coming up', v[0] === 0 && v[1] === 1 && v[2] > 0.5, v.join());
  await at(2.8);
  check('while the file is dragged its tile dims and the dragged icon follows the cursor', (await read('.tile.lift')) < 0.5 && (await read('.ghost')) === 1);
  await at(3.95);
  v = [...await values(['.keycap', '.wheelbox', '.tour-steps .s2']), await js(win, `+getComputedStyle(document.querySelector('.keycap kbd'), '::before').opacity`)];
  check('at 3.95 s the Ctrl key shows, pressed, and the wheel is opening', v[0] === 1 && v[1] > 0 && v[2] > 0.9 && v[3] === 1, v.join());
  await at(5.6);
  const tip = await js(win, `(() => { const c = document.querySelector('.cursor svg').getBoundingClientRect(); const s = document.getElementById('stage').getBoundingClientRect(); return [c.left - s.left + 1, c.top - s.top + 1]; })()`);
  const ghost = await read('.ghost');
  check('at 5.6 s the wheel is open, the first format lit, the cursor on it and the dragged icon see-through', (await read('.wheelbox')) === 1 && (await read('.hotseg')) === 1 && ghost > 0.4 && ghost < 0.8
    && Math.abs(tip[0] - 246) < 3 && Math.abs(tip[1] - 78) < 3, `cursor tip at ${tip.map(Math.round)}, icon ${ghost}`);
  await shot(win, 'settings-help-wheel.png');
  await at(7.2);
  check('at 7.2 s the wheel has gone and the toast shows progress', (await read('.wheelbox')) === 0 && (await read('.toast')) === 1 && (await read('.t1')) === 1 && (await read('.t2')) === 0);
  await at(8.7);
  v = await values(['.t2', '.tick', '.tile.fresh', '.tour-steps .s3']);
  check('at 8.7 s the toast says it is done and the new file is in the window', v[0] === 1 && v[1] === 1 && v[2] === 1 && v[3] > 0.9, v.join());
  await shot(win, 'settings-help-done.png');
  await at(9.995);
  const seam = [await read('.wheelbox'), await read('.toast'), await read('.tile.fresh'), await read('.ghost'), await read('.cursor')];
  await at(0.005);
  const start = [await read('.wheelbox'), await read('.toast'), await read('.tile.fresh'), await read('.ghost'), await read('.cursor')];
  check('the end of the loop and its start look the same, so the restart cannot be seen', seam.every((x) => x === 0) && start.every((x) => x < 0.1), `${seam} | ${start}`);
  const cycle = () => js(win, `(() => { document.querySelector('.wheelbox').dispatchEvent(new AnimationEvent('animationiteration', { animationName: 'wheel' }));
    return { lift: [...document.querySelectorAll('.tile')].findIndex((t) => t.classList.contains('lift')), ghost: document.getElementById('ghostName').textContent, hot: document.querySelector('.hotseg .label').textContent,
      segs: document.querySelectorAll('.segs .seg').length, file: document.getElementById('toastFile').textContent }; })()`);
  let n = await cycle();
  check('the next time round the spreadsheet is picked up, with its own formats and result', n.lift === 1 && n.ghost === 'Budget.xlsx' && n.hot === 'CSV' && n.segs === FORMATS.xlsx.targets.length && n.file === 'Budget.csv', JSON.stringify(n));
  n = await cycle();
  check('then the picture', n.lift === 2 && n.ghost === 'Photo.png' && n.hot === 'JPG' && n.segs === FORMATS.png.targets.length && n.file === 'Photo.jpg', JSON.stringify(n));
  n = await cycle();
  check('and round to the document again', n.lift === 0 && n.ghost === 'Report.docx' && n.hot === 'PDF', JSON.stringify(n));
  await motion('reduce');
  await sleep(500);
  const still = await js(win, `({ running: document.getAnimations().filter((a) => a.animationName !== 'fold-in' && a.animationName !== 'page-in').length, wheel: +getComputedStyle(document.querySelector('.wheelbox')).opacity,
    hot: +getComputedStyle(document.querySelector('.hotseg')).opacity, steps: +getComputedStyle(document.querySelector('.tour-steps .s1')).opacity })`);
  check('with reduced motion nothing moves and the wheel is shown open', still.running === 0 && still.wheel === 1 && still.hot === 1 && still.steps === 1, JSON.stringify(still));
  await shot(win, 'settings-help-reduced.png');
  await motion('no-preference');

  console.log('Help: the questions and the pictures');
  const faq = await js(win, `({ count: document.querySelectorAll('.faq').length, open: document.querySelectorAll('.faq[open]').length, firstOpen: document.querySelector('.faq').open,
    q: [...document.querySelectorAll('.faq > summary .qa')].every((b) => b.textContent === 'Q'), a: [...document.querySelectorAll('.faq .reply .qa')].every((b) => b.textContent === 'A'),
    weight: getComputedStyle(document.querySelector('.faq .qt')).fontWeight, answerWeight: getComputedStyle(document.querySelector('.faq .reply .text > ol li span')).fontWeight,
    tint: getComputedStyle(document.querySelector('.faq .reply')).backgroundColor !== getComputedStyle(document.querySelector('.faq summary')).backgroundColor })`);
  check('nine questions, the first one open, each with a Q on the question and an A on the answer', faq.count === 9 && faq.open === 1 && faq.firstOpen && faq.q && faq.a, JSON.stringify(faq));
  check('the question is bold and the answer is plain text on its own tinted panel', Number(faq.weight) >= 600 && Number(faq.answerWeight) < 600 && faq.tint, JSON.stringify(faq));
  await js(win, `document.getElementById('content').scrollTop = 420`);
  await sleep(200);
  await shot(win, 'settings-help-question.png');
  const within = (inner, outer) => js(win, `(() => { const o = document.querySelector('${outer}').getBoundingClientRect(); return [...document.querySelectorAll('${inner}')].every((e) => { const r = e.getBoundingClientRect();
    return r.width > 0 && r.left >= o.left - 1 && r.right <= o.right + 1; }); })()`);
  const openQuestion = async (i) => { await js(win, `(() => { const d = document.querySelectorAll('.faq')[${i}]; if (!d.open) d.querySelector('summary').click(); })()`); await sleep(350); };
  await openQuestion(1);
  check('opening another closes the first, so only one answer is open', (await js(win, `document.querySelectorAll('.faq[open]').length`)) === 1);
  await openQuestion(2);
  const pair = await js(win, `({ names: [...document.querySelectorAll('#figPair .name')].map((x) => x.textContent), tag: document.querySelector('#figPair .tag').textContent, icons: document.querySelectorAll('#figPair .picon .badge').length })`);
  check('where the files go: the original and the new file, side by side', pair.names.join() === 'Report.docx,Report.pdf' && pair.tag === 'New' && pair.icons === 2 && await within('#figPair .tile', '.faq[open]'), JSON.stringify(pair));
  await js(win, `document.querySelector('.faq[open] [data-action="nav"]').click()`);
  await sleep(300);
  check('and its button goes to General', (await visiblePage(win)) === 'general');
  await open(win, 'help');
  await openQuestion(3);
  const menus = await js(win, `({ menus: document.querySelectorAll('.menus .menu').length, hot: [...document.querySelectorAll('.menus .hot')].map((h) => h.textContent.trim()), logo: document.querySelector('.menus img').complete && document.querySelector('.menus img').naturalWidth > 0 })`);
  check('the right-click answer shows both menus and marks the entries to press', menus.menus === 2 && menus.hot.join() === 'Show more options,Convert with Pomelo' && menus.logo && await within('.menus .menu', '.faq[open]'), JSON.stringify(menus));
  await shot(win, 'settings-help-menu.png');
  await openQuestion(5);
  await js(win, `document.querySelector('.faq[open] [data-action="nav"]').click()`);
  await sleep(300);
  check('a missing format: the button goes to Engines', (await visiblePage(win)) === 'engines');
  await open(win, 'help');
  await openQuestion(6);
  const tray = await js(win, `({ pins: [...document.querySelectorAll('.tray .pin')].map((p) => p.textContent), logo: document.querySelector('.tray .me img').complete && document.querySelector('.tray .me img').naturalWidth > 0 })`);
  check('where is Pomelo: the arrow is marked 1, the Pomelo icon 2', tray.pins.join() === '1,2' && tray.logo && await within('.tray .flyout, .tray .caret, .tray .me', '.tray'), JSON.stringify(tray));
  await shot(win, 'settings-help-tray.png');
  await openQuestion(7);
  check('what can be done with a picture names both tools of the Shift wheel', (await js(win, `[...document.querySelectorAll('.faq[open] .text b')].map((b) => b.textContent).join()`)) === 'Edit,Collage');
  await js(win, `document.querySelector('.faq[open]').scrollIntoView({ block: 'center' })`);
  await sleep(200);
  await shot(win, 'settings-help-picture.png');
  await openQuestion(8);
  await js(win, `document.querySelector('.faq[open]').scrollIntoView({ block: 'center' })`);
  await sleep(200);
  await shot(win, 'settings-help-desktop.png');
  check('without a file: the seven tools of the wheel', (await js(win, `[...document.querySelectorAll('.faq[open] dt')].map((b) => b.textContent).join()`)) === 'Focus,On top,Snip,Colour,Stack,Music,Awake');
  await js(win, `document.querySelector('.faq[open] [data-action="nav"]').click()`);
  await sleep(300);
  check('and its button goes to Customise', (await visiblePage(win)) === 'customize');
  await open(win, 'help');
  await js(win, `document.querySelector('[data-action="website"]').click()`);
  await sleep(300);
  check('the website button opens the Pomelo website, and nothing else', opened.join() === 'https://pomelo.swymble.com', opened.join());
  nativeTheme.themeSource = 'light';
  await sleep(500);
  await open(win, 'help');
  await js(win, `document.getElementById('content').scrollTop = 0`);
  await at(5.6);
  await shot(win, 'settings-help-light.png');
  win.close();

  await sleep(500);
  console.log('a work area narrower than the window: it fits, and no section scrolls sideways');
  {
    const { screen } = require('electron');
    const real = screen.getPrimaryDisplay;
    screen.getPrimaryDisplay = () => { const d = real.call(screen); return { ...d, workArea: { ...d.workArea, width: 664 } }; };
    for (const theme of ['light', 'dark']) {
      const narrow = await fresh('all-ready', theme);
      check(`${theme}: the window is as wide as the work area allows`, narrow.getContentBounds().width === 640, String(narrow.getContentBounds().width));
      for (const id of SECTIONS) {
        await open(narrow, id);
        await sleep(id === 'help' ? 1200 : 350);
        const d = await js(narrow, `({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cs: document.getElementById('content').scrollWidth, cc: document.getElementById('content').clientWidth })`);
        check(`${theme}: ${id} at 640 px scrolls only up and down`, d.sw <= d.cw && d.cs <= d.cc, JSON.stringify(d));
        await shot(narrow, `settings-narrow-${theme}-${id}.png`);
      }
      await open(narrow, 'help');
      await sleep(1200);
      const wide = [];
      for (let i = 0; i < 9; i++) {
        await js(narrow, `(() => { const d = document.querySelectorAll('.faq')[${i}]; if (!d.open) d.querySelector('summary').click(); })()`);
        await sleep(350);
        if (await js(narrow, `document.getElementById('content').scrollWidth > document.getElementById('content').clientWidth`)) wide.push(i + 1);
      }
      check(`${theme}: every Help answer and its picture fit at 640 px`, !wide.length, `too wide: ${wide.join()}`);
      narrow.close();
      await sleep(300);
    }
    screen.getPrimaryDisplay = real;
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
