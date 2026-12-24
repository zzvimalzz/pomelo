# App

The entry point and the wiring. `main.js` (package.json `"main"`) creates every feature and hands each one what it needs from the others. Features never import each other, so every link between them is made here.

## How it works

1. `main.js` points the debug log at `%APPDATA%\Pomelo\debug.log` before anything else (a file that reaches 1 MB becomes `debug.1.log`, and so on up to `debug.4.log`, so nothing is wiped; an update never touches them, and the Windows uninstaller copies them to `%LOCALAPPDATA%\Pomelo\logs\<date and time>` before it removes the settings folder), then checks the command line. `--install-engines=` and `--uninstall-engines` run the installer's headless work (`engine-setup`) and exit; no window, no tray, no single-instance lock.
2. Otherwise it takes the single-instance lock, and once Electron is ready: writes the default settings, detects the engines, starts the input helper, creates the wheel window, the job list with its toast, the gesture trigger and the tray, and registers each feature's IPC (including the PDF workspace's, whose window code stays unloaded until a PDF is opened).
3. It applies the settings (enabled, "Start with Windows"), starts the automatic update check if it is on, finishes an in-app update (`--updated`: downloads the engine packs the new version changes, then reports how it went), writes `ready` to the log (followed by how long the start took and a `start-up parts:` line with the time of each part; how long each engine took to detect is logged as it happens), and opens Settings unless `--hidden` was given; after an in-app update it opens on the Updates page. When no settings file existed yet (a new install) Settings opens on the Help page. It also writes the right-click menu entries when they are missing or belong to another version or another Pomelo; run from source, the entry starts Electron with this folder.

## Files

| File | Role |
|---|---|
| `main.js` | Start-up order, command line, the connections between features |
| `converter.js` | The app's side of the conversion process (`conversion/worker.js`): `createConverter` starts it on the first request, sends each one and settles it with the answer, prints the pages it asks for and writes its log lines. It forwards a cancel, fails what was running when the process dies, and starts a new one for the next request. `busy()` says whether anything is in it, which holds back an update; `stop()` ends it with the programs it started |
| `drop-flow.js` | From the gesture to the jobs: `onOpen(files, pick, wheel)` offers the conversion wheel (or, for Shift, the tools from `toolsFor`: Open when every file is a PDF, Edit when every file opens in the editor, Forensic when it is switched on and every file is a picture it examines, then Compress when `canConvert(ext, 'compress')` holds for every file) or, for the conversion wheel, explains why there is none (`explainNoTargets`); Shift does nothing for files with no tool; `onSwitch(wheel)` turns the wheel on show into the other one, or opens that wheel when the first key showed none; the tools wheel names Ctrl only when `targetsFor` has something for the files; `onDrop(paths, to)` makes one job per file, opens the PDFs among the files when `to` is `open`, or the pictures among them in the image editor when `to` is `edit`. A drop on `compress` goes through the same password check as a drop on a format (a protected PDF is held back, and its card says Compress), only while the tools wheel is showing and only when `paths` is a non-empty list of absolute paths that Compress takes; anything else is logged and ignored. `describeSelection` builds what the wheel shows in its centre |
| `shell-menu.js` | The right-click entries "Convert with Pomelo", for `.pdf` files only "Open in Pomelo" (`--open=%1`), and for pictures the image editor opens "Edit in Pomelo" (`--edit=%1`): writes and removes their registry keys (current user only), reads the `--convert` path Explorer passes, and gathers one selection's starts into a batch. `openPathsFromArgv` and `editPathsFromArgv` read the `--open` and `--edit` paths |
| `output-dir.js` | `createOutputDir`: the folder from Settings while it still works, otherwise next to the original; tells the user once when it stops working |
| `tray.js` | Tray icon (grey while paused), tooltip and menu: status, Enabled, Start with Windows, Open a PDF…, Edit a picture…, Settings, How Pomelo works, Check for updates, Quit |
| `shutdown.js` | `stopAll(helper, converter)`: stops the input helper, the conversion process and every converter program, at quit and before an update |

## Contracts

- Command-line switches: `--install-engines=`, `--uninstall-engines`, `--progress-file=`, `--hidden`, `--updated[=version]`, `--open=<path>`, which shows a PDF in the PDF workspace (a relative path starts from the folder the command was run in; a start with it opens no Settings window), `--edit=<path>`, which does the same for a picture in the image editor (anything the editor does not open gets its `Images only` notice), and `--convert=<path>`, which the right-click menu starts Pomelo with (the path is part of the switch, because Electron moves switches in front of other arguments when it hands a second start to the running Pomelo). A running Pomelo gathers the `--convert` starts of one selection for 400 ms and opens one wheel, and the `--open` or `--edit` starts of one selection for 400 ms and opens them as tabs of the PDF window or the image editor. The menu's version mark ends in `open|edit`, so a menu written before either entry existed is written again.
- The log line `ready` appears once everything is wired; `test/integration/app/start.test.js` waits for it.
- `app.setLoginItemSettings` is called with `--hidden` (and the app folder when run from source).
- `main.js` makes the Windows system folder its current folder once it has the single-instance lock, so nothing it starts looks for programs or Python modules in the folder of the start. Take a relative path in a switch from `startDir`, not from `process.cwd()`.

## Testing

`node test/integration/app/start.test.js` starts the app and waits for `ready`. It skips on a developer PC, because starting Pomelo rewrites the "Start with Windows" entry of the Electron app that runs; CI runs it, and `--i-understand` runs it here. The windows themselves are covered by `npm run test:ui`.
