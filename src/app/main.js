// SPDX-License-Identifier: AGPL-3.0-or-later
// Pomelo's entry point (package.json "main"): starts the features and connects them. Features never import each other; what one
// needs from another is handed in here.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, clipboard, nativeTheme, shell, utilityProcess } = require('electron');
const log = require('#shared/node/log');
const { userDataFile } = require('#shared/electron/user-data');

log.setFile(userDataFile('debug.log'));             // first, so everything below can log
const parts = [`before main.js ${Math.round(process.uptime() * 1000)} ms`];
let partStart = Date.now();
process.on('unhandledRejection', (e) => log('unhandled rejection:', e?.code || e?.message));
const timed = (part) => { parts.push(`${part} ${log.took(partStart)}`); partStart = Date.now(); };

const { APP_ROOT, SYSTEM32 } = require('#shared/node/paths');
const conversion = require('../features/conversion');
const { createStore, openSettingsWindow, getSettingsWindow, registerSettingsIpc } = require('../features/settings');
const { InputHelper, Trigger, WheelWindow } = require('../features/gesture');
const { Jobs, Timings, Toast } = require('../features/jobs');
const updates = require('../features/updates');
const engineSetup = require('../features/engine-setup');
const { registerUninstallIpc } = require('../features/uninstall');
const { createWorkspace } = require('../features/pdf-workspace');
const { createEditor } = require('../features/image-editor');
const { createForensics } = require('../features/image-forensics');
const { createStack } = require('../features/stack');
const { createPlayer } = require('../features/player');
const { createTray } = require('./tray');
const { createDropFlow, FILE_TOOLS } = require('./drop-flow');
const { createDesktopWheel, DESKTOP_TOOLS } = require('./desktop-wheel');
const { wheelsForPage } = require('./wheels');
const { createConverter } = require('./converter');
const { createOutputDir, folderName } = require('./output-dir');
const { installShellMenu, removeShellMenu, convertPathsFromArgv, openPathsFromArgv, editPathsFromArgv, createBatcher } = require('./shell-menu');
const { stopAll } = require('./shutdown');
const { anyRunning } = require('#shared/node/process');
timed('modules loaded in');

const cli = engineSetup.parseCommandLine(process.argv);     // --install-engines / --uninstall-engines: run by the installer, no window, no tray
if (!cli && !app.requestSingleInstanceLock()) app.exit(0);
// Windows looks for a program in the current folder before PATH, and Python looks there for modules, so a file planted in the folder
// Pomelo was started from would run. The lock above tells the running Pomelo this folder, so leave it only afterwards.
const startDir = process.cwd();
process.chdir(SYSTEM32);
// A network process would cost about 10 MB for as long as Pomelo sits in the tray, for an update check now and then.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
app.on('window-all-closed', () => { /* tray app: keep running */ });
// Explorer's right-click menu starts Pomelo once per selected file: the primary instance gathers them and opens one wheel.
let flow;
const openWheel = (...args) => { const opened = flow.onOpen(...args); converter.wake(); return opened; };
const wheelFailed = (e) => log('wheel failed to open:', e.message);
const convertBatch = createBatcher(400, (files) => app.whenReady().then(() => openWheel(files, true)).catch(wheelFailed));
const openBatch = createBatcher(400, (files) => app.whenReady().then(() => showPdf(files)));
const editBatch = createBatcher(400, (files) => app.whenReady().then(() => editor.openDropped(files)).catch((e) => log('image window failed:', e.message)));
app.on('second-instance', (_e, argv, cwd) => {
  const files = convertPathsFromArgv(argv);
  const pdfs = openPathsFromArgv(argv, cwd);
  const pictures = editPathsFromArgv(argv, cwd);
  if (pdfs.length) openBatch.add(pdfs);
  else if (pictures.length) editBatch.add(pictures);
  else if (files.length) convertBatch.add(files);
  else openSettings();
});

const asset = (n) => path.join(APP_ROOT, 'assets', n);
const settingsFile = userDataFile('settings.json');
const firstRun = !fs.existsSync(settingsFile);         // checked before the store writes the file: only a new install opens on the Help page
const settings = createStore(settingsFile);
// Conversions run in a process of their own, started by the first one, so the wheel and the toast never wait for them.
const converter = createConverter({
  fork: () => utilityProcess.fork(conversion.workerFile, [], { serviceName: 'Pomelo conversions' }),
  getEngines: conversion.getEngines, print: conversion.htmlToPdf, log,
});
const workspace = createWorkspace({
  asset, getSettings: () => settings.get(), setSettings: (patch) => settings.set(patch), notify: (message) => jobs?.addInfo(message), log,
  openExternal: (url) => shell.openExternal(url), copyText: (text) => clipboard.writeText(text), uniquePath: conversion.uniquePath,
  runPdfTool: conversion.runPdfTool, showInFolder: (file) => shell.showItemInFolder(file),
  hasPdfEngine: () => !!conversion.getEngines().pdf, installEngine: (key, onNote) => setup.run(key, onNote),
  probeLocked: converter.probeLocked, checkPassword: converter.checkPassword, countPages: converter.countPages,
  asPdf: conversion.asPdf, pdfSourceExts: conversion.pdfSourceExts, makePdf: (src, outDir, signal) => converter.convertFile(src, 'pdf', { outDir, signal }),
  targetsFor: (file) => conversion.targetsFor([file]).map((t) => ({ ...t, group: conversion.groupOf(t.ext) })), explainNoTargets: conversion.explainNoTargets,
  convert: (file, to) => jobs.addConversion(file, to, conversion.labelOf(to)), signaturesFile: userDataFile('signatures.json'),
});
const showPdf = (paths) => workspace.open(paths).catch((e) => log('PDF window failed:', e.message));
const editor = createEditor({
  asset, getSettings: () => settings.get(), setSettings: (patch) => settings.set(patch), notify: (message) => jobs?.addInfo(message), log,
  readImage: converter.readImage, writeImage: converter.writeImage, uniquePath: conversion.uniquePath, qualities: conversion.QUALITY, showInFolder: (file) => shell.showItemInFolder(file), extOf: conversion.extOf,
  readPicture: conversion.readPicture, findSubject: conversion.findSubject, openExternal: (url) => shell.openExternal(url), copyText: (text) => clipboard.writeText(text), installEngine: (key, onNote) => setup.run(key, onNote),
});
const showImages = (paths) => editor.open(paths).catch((e) => log('image window failed:', e.message));
const forensics = createForensics({
  asset, getSettings: () => settings.get(), setSettings: (patch) => settings.set(patch), notify: (message) => jobs?.addInfo(message), log,
  readImage: converter.readImage, extOf: conversion.extOf, readDetails: editor.readDetails, findHidden: editor.findHidden, hiddenCodes: conversion.hiddenCodes, copyText: (text) => clipboard.writeText(text),
});
const examine = (paths) => forensics.open(paths).catch((e) => log('forensic window failed:', e.message));
const installer = engineSetup.createInstaller({ redetect: () => conversion.detectEngines() });
let tray, wheel, jobs, trigger, helper, setup, stack, player;

const openSettings = (target) => openSettingsWindow(asset, target);
const sendToSettings = (channel, payload) => getSettingsWindow()?.webContents.send(channel, payload);
const downloader = new updates.Downloader({ asset });
const fromSettings = (sender) => sender === getSettingsWindow()?.webContents;
const fromUpdates = (sender) => fromSettings(sender) || sender === downloader.win?.webContents;
const outputDir = createOutputDir({
  getDir: () => settings.get().outputDir,
  notify: (dir) => jobs?.addInfo({ title: "Can't save to the chosen folder", detail: `${folderName(dir)} is not available, so files are saved next to the original instead.` }),
  instead: (src) => (stack.isInside(src) ? app.getPath('downloads') : undefined),
});

// Looks for a newer version when the user has switched "Check automatically" on, and only says so: the toast opens Settings,
// and the download starts when the user presses the button there.
const autoUpdate = new updates.AutoUpdate({
  getSettings: () => settings.get(),
  setSettings: (patch) => settings.set(patch),
  check: () => updates.check({ current: app.getVersion() }),
  onAvailable: (r) => {
    log('update available:', r.latest);
    sendToSettings('updates:found', r);          // an open Settings window switches to "Download update"
    jobs?.addInfo({ title: `Update your Pomelo to v${r.latest}`, detail: 'Click to open Pomelo and download it.', onClick: () => openSettings({ page: 'updates' }) });
    updateTray();
  },
});
const desktopWheel = createDesktopWheel({ getWheel: () => wheel, getStack: () => stack, getPlayer: () => player, holdKeys: (on) => helper.holdKeys(on), lookAtClipboard: () => helper.clipboard(), getSettings: () => settings.get(), setSettings: (patch) => settings.set(patch), fruit: asset('icon.png'), notify: (message) => jobs?.addInfo(message), onChange: () => { updateTray(); tray?.refreshMenu(); }, log });
const updateTray = () => tray?.setTooltip(desktopWheel.tools.awake ? 'Pomelo: keeping this PC awake' : autoUpdate.available ? `Pomelo: version ${autoUpdate.available.latest} is available` : 'Pomelo');

// Login starts are silent (tray only). Running from source, Windows must be told which app folder to open.
const setLoginItem = (openAtLogin) => app.setLoginItemSettings({ openAtLogin, args: [...(app.isPackaged ? [] : [app.getAppPath()]), '--hidden'] });

function applySettings() {
  const s = settings.get();
  trigger.setEnabled(s.enabled);
  helper.setTap(s.enabled && s.desktopWheel ? s.desktopKey : 'off');
  nativeTheme.themeSource = ['light', 'dark'].includes(s.theme) ? s.theme : 'system';
  setLoginItem(s.openAtLogin);
  tray?.refreshMenu();
}

timed('features created in');

app.whenReady().then(async () => {
  timed('Electron ready after');
  if (cli) {
    const say = (line) => { console.log(line); log('cli:', line); };
    const code = await engineSetup.runCommandLine(cli, { installer, setLoginItem, removeShellMenu: () => removeShellMenu({ exts: conversion.sourceExts }), say, progress: engineSetup.fileProgress(cli.progressFile) });
    setTimeout(() => app.exit(code), 500);                  // lets the last lines of output reach a pipe before the process ends
    return;
  }
  const wheelIsNew = !firstRun && settings.isNew('desktopKey');
  settings.set({}); // materialise defaults
  log(`--- started v${app.getVersion()} build ${log.build.slice(0, 12)} on ${new Date().toISOString().slice(0, 10)}`);
  const detectStart = Date.now();
  conversion.detectEngines();
  log('engines detected in', log.took(detectStart));
  timed('engines');

  helper = new InputHelper();
  helper.start();
  timed('input helper');

  flow = createDropFlow({ conversion: { ...conversion, probeLocked: converter.probeLocked, checkPassword: converter.checkPassword }, getWheel: () => wheel, getJobs: () => jobs, openPdfs: showPdf, openImages: showImages, canEdit: editor.editable, openCollage: editor.openCollage, canCollage: editor.canCollage, examine, canExamine: forensics.examines, putOnStack: (paths) => stack.add(paths), fromStack: () => stack.carried().length > 0, getSettings: settings.get, keysSupported: () => helper.keysSupported, log });
  wheel = new WheelWindow({ onDrop: flow.onDrop, onUnlock: flow.onUnlock, onUnlockEnd: flow.onUnlockEnd, onExpire: flow.onExpire, icon: asset('icon.png') });
  wheel.create();
  const LEVEL_KEY = { image: 'compressImageLevel', audio: 'compressAudioLevel', video: 'compressVideoLevel' };
  const compressLevel = (src) => settings.get()[LEVEL_KEY[conversion.groupOf(path.extname(src).slice(1).toLowerCase())] ?? 'compressPdfLevel'];
  jobs = new Jobs({
    formats: conversion.timingFormats,
    timings: new Timings(userDataFile('timings.json')),
    convert: (src, to, opts) => converter.convertFile(src, to, { ...opts, outDir: outputDir(src), level: compressLevel(src) }).catch((e) => { log('convert failed:', path.extname(src), e.message); throw e; }),
  });
  const toast = new Toast({ onRemove: (id) => jobs.remove(id), onCancel: (id) => jobs.cancel(id), onClick: (id) => jobs.activate(id), isFocused: () => desktopWheel.tools.focused });
  jobs.on('change', (view) => toast.update(view));
  timed('wheel window');

  const { tools } = desktopWheel;
  stack = createStack({
    openWindow: (...window) => wheel.openBeside(...window),
    file: userDataFile('stack.json'), dir: userDataFile('stack'), temp: os.tmpdir(), uniquePath: conversion.uniquePath, icon: asset('icon.png'),
    getSaved: () => settings.get().stack, getLook: () => { const { stackLook: look, stackSize: size } = settings.get(); return { look, size }; }, save: (patch) => settings.set({ stack: { ...settings.get().stack, ...patch } }), notify: (message) => jobs.addInfo(message), log,
    glass: { on: (...place) => tools.glassOn(...place), off: (window) => tools.glassOff(window) }, layOnDesktop: (window, on) => tools.layOnDesktop(window, on),
    kindOf: (file) => { const ext = conversion.extOf(file); return { ext, group: conversion.groupOf(ext) }; }, coverOf: converter.coverOf, canEdit: editor.editable,
    open: (file) => { if (editor.editable(file)) showImages([file]); else if (conversion.extOf(file) === 'pdf') showPdf([file]); else shell.openPath(file); },
  });
  timed('stack');
  player = createPlayer({
    openWindow: (...window) => wheel.openBeside(...window), fruit: asset('icon.png'), isFocused: () => tools.focused,
    getSettings: settings.get, getSaved: () => settings.get().player, save: (patch) => settings.set({ player: { ...settings.get().player, ...patch } }),
    glass: { on: (...place) => tools.glassOn(...place), off: (window) => tools.glassOff(window) }, media: { on: (on) => tools.setMusic(on), tell: (...what) => tools.tellMusic(...what) },
  });
  tools.on('glass', (glass) => { stack.setGlass(glass); player.setGlass(glass); });
  tools.on('media', (players) => player.setMedia(players));
  tools.on('cover', (cover) => player.setCover(cover));
  tools.on('loud', (loud) => player.setLoud(loud));
  tools.on('tag', (what) => player.onTag(what));
  tools.on('slot', (point) => player.setSlot(point));
  tools.on('full', (filled) => player.setFull(filled));
  tools.on('music-lost', () => player.lost());
  timed('player');

  trigger = new Trigger(helper, () => stack.carried());
  trigger.on('open', (files, { wheel: kind }) => openWheel(files, false, kind).catch(wheelFailed));
  trigger.on('desktop', (window) => desktopWheel.onOpen(window).catch(wheelFailed));
  trigger.on('key', (key) => wheel.pressKey(key));
  trigger.on('press', (point) => { wheel.pressAt(point); player.pressedAt(point); });
  trigger.on('switch', (kind) => flow.onSwitch(kind).catch(wheelFailed));
  trigger.on('page', flow.onPage);
  trigger.on('unsupported', () => jobs.addInfo({ title: 'Nothing to convert here', detail: 'Drag a file or folder from Explorer or the desktop.' }));
  trigger.on('release', () => wheel.releaseSoon());
  trigger.on('cancel', () => { if (!wheel.asking) wheel.hide(); });
  trigger.start();

  tray = createTray({
    icon: asset('tray.png'), getSettings: () => settings.get(), isFocused: () => desktopWheel.tools.focused, onFocusOff: () => desktopWheel.tools.focusOff(), onOpen: openSettings, onOpenPdf: () => workspace.openDialog().catch((e) => log('PDF window failed:', e.message)),
    onEditPicture: () => editor.openDialog().catch((e) => log('image window failed:', e.message)), onQuit: () => app.quit(),
    onChange: (patch) => { settings.set(patch); applySettings(); sendToSettings('settings:changed', settings.get()); },
  });
  timed('tray');

  workspace.registerIpc();
  workspace.sweepSessions();
  editor.registerIpc();
  forensics.registerIpc();
  forensics.sweep();
  setup = engineSetup.registerEngineSetupIpc({ installer, getEngines: conversion.getEngines, sendToSettings, allowed: fromSettings, log });
  let justUpdated = updates.updatedStart(process.argv, app.getVersion());      // Settings says so the first time it opens, not every time
  registerSettingsIpc({
    store: settings, allowed: fromSettings,
    getState: () => {
      const updated = justUpdated;
      justUpdated = false;
      return { engines: conversion.getEngines(), installing: setup.getInstalling(), pending: setup.getPending(), version: app.getVersion(), os: `Windows ${process.getSystemVersion()} ${process.arch}`, update: autoUpdate.available, updated, compressQualities: conversion.shownQualities(), fileTypes: conversion.fileTypes() };
    },
    onChange: (patch) => { applySettings(); if ('autoUpdate' in patch) autoUpdate.apply(); if ('stackLook' in patch || 'stackSize' in patch) stack.restyle(); if ('playerKeys' in patch) player.draw(); if ('playerColour' in patch) player.recolour(); },
    getWheels: () => wheelsForPage({ ...conversion.allTargets(), tools: FILE_TOOLS, desktop: DESKTOP_TOOLS }, settings.get().wheels),
    logPath: log.path,
    history: () => updates.readChangelog(path.join(APP_ROOT, 'CHANGELOG.md')),
    describe: (name) => {
      const ext = conversion.extOf(name);
      return { ext, group: conversion.groupOf(ext), targets: conversion.targetsFor([name]).map((t) => ({ ext: t.ext, label: t.label, sub: t.sub, group: conversion.groupOf(t.ext) })) };
    },
  });
  registerUninstallIpc({ installer, getWindow: getSettingsWindow, setLoginItem, removeShellMenu: () => removeShellMenu({ exts: conversion.sourceExts }), isPackaged: app.isPackaged, execPath: process.execPath, quit: () => app.quit(), allowed: fromSettings, log });
  updates.registerUpdatesIpc({
    current: app.getVersion(), autoCheck: autoUpdate, onChecked: updateTray, isPackaged: app.isPackaged, execPath: process.execPath,
    sendToSettings, downloader, unsaved: () => editor.unsaved() || workspace.unsaved(),
    busy: () => jobs.active().length > 0 || !!setup.getInstalling() || anyRunning() || converter.busy() || editor.busy() || workspace.busy(),
    closeEditors: async () => (await Promise.all([editor.closeIfSaved(), workspace.closeIfSaved()])).every(Boolean), stopForUpdate: () => stopAll(helper, converter, desktopWheel.tools), exit: (code) => app.exit(code), allowed: fromUpdates, log,
  });

  timed('IPC');

  applySettings();
  autoUpdate.apply();
  if (wheelIsNew && settings.get().enabled) jobs.addInfo({ title: 'Press Ctrl or Shift twice', detail: 'The wheel now opens anywhere.' });
  timed('settings applied');
  installShellMenu({ exe: process.execPath, launch: app.isPackaged ? [] : [app.getAppPath()], version: app.getVersion(), exts: conversion.sourceExts, editExts: conversion.sourceExts.filter((ext) => editor.editable(`x.${ext}`)) })
    .then((written) => { if (written) log('right-click menu entries written'); })
    .catch((e) => log('right-click menu not written:', e.message));
  const toConvert = convertPathsFromArgv(process.argv);
  if (toConvert.length) convertBatch.add(toConvert);
  const toOpen = openPathsFromArgv(process.argv, startDir);
  if (toOpen.length) openBatch.add(toOpen);
  const toEdit = editPathsFromArgv(process.argv, startDir);
  if (toEdit.length) editBatch.add(toEdit);
  // started again by an in-app update: bring the engines to what the new version pins, then say it is done
  updates.reportUpdate({
    argv: process.argv, current: app.getVersion(), notify: (m) => jobs.addInfo(m), cleanup: updates.cleanup, log, ui: downloader,
    engines: { missing: installer.pending, add: setup.run },
  }).catch((e) => log('update follow-up failed:', e.message));
  timed('right-click menu and the rest');
  log('ready');
  log('startup took', `${Math.round(process.uptime() * 1000)} ms`, 'from the start of the process');
  log('start-up parts:', parts.join(', '));
  let tick = Date.now();   // a window that opens slowly is usually a main process held up by other work; this logs how long and when
  setInterval(() => { const late = Date.now() - tick - 500; tick = Date.now(); if (late > 1000) log('main process was blocked for', `${late} ms`); }, 500).unref();
  // Show the window on every manual launch so there is always a visible way in; login starts stay in the tray. An update that landed
  // opens it on Updates even with --hidden, which versions before this one still pass, so the user sees what changed.
  if ((!process.argv.includes('--hidden') || justUpdated) && !toConvert.length && !toOpen.length && !toEdit.length) {
    openSettings(firstRun ? { page: 'help' } : justUpdated ? { page: 'updates' } : undefined);
  }
});

app.on('will-quit', () => { stopAll(helper, converter, desktopWheel.tools); workspace.closeAll(); workspace.dropSessions(); editor.closeAll(); forensics.closeAll(); });
