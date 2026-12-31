# Shared code

Helpers that more than one part of the app needs, split by what they may depend on. They hold no feature logic.

| Folder | May use | Files |
|---|---|---|
| `core/` | nothing | `text.js`: `middleEllipsis`, `capitalize`, `escapeHtml`, `badName`; `file-kind.js`: `kindOf`; `colours.js`: `recentColours`, `keepRecentColour`; `bounds.js`: `startBounds`, `MIN`, `TITLE_ROW`, `crossPlace`, `isOver`; `links.js`: `linkTarget`; `pieces.js`: `PIECE`, `pieceOf`; `gif.js`: `gifBlocks`; `spellings.js`: `PICTURE_ALIASES`, `spellings`; `refusals.js`: `whyNotRead`, `WHY_NOT_SAVED`; `queue.js`: `oneAtATime`; `leaving.js`: `createLeaving`; `stored-view.js`: `rememberView` |
| `node/` | Node built-ins and `core/` | `paths.js`, `which.js`, `fs.js`, `process.js`, `line-process.js`, `download.js` |
| `electron/` | Electron | `windows.js`, `ipc.js`, `user-data.js`, `put-away/` |

`tools/check-boundaries.js` fails `npm run check` on imports that break these rules. Code outside `shared/` imports it as `require('#shared/node/fs')`; the alias is the `imports` field of `package.json`.

## Files

| File | Role |
|---|---|
| `node/paths.js` | `APP_ROOT`, `SYSTEM32` for the programs that come with Windows, `inApp()`, `scriptPath()` for the Python scripts, `vendorRoots()`, `enginesRoot()` and `pyenvPython()`. `bundled()` is the one place that points a path inside `app.asar` at its unpacked copy, which other programs need; `inApp()` and `scriptPath()` go through it |
| `node/which.js` | `where(name)` looks on PATH; `findExe(name, subdirs)` looks in `vendor/`, the engines folder and the usual install folders first |
| `node/fs.js` | `withTempFile(ext, fn)` and `withTempDir(fn)` remove what they hand out when `fn` ends or throws; `makeTempDir(tag)` makes a folder the caller removes itself and `sweepTempDirs(tag, unwanted)` removes the folders of that tag for which `unwanted(pid, ageMs)` is true (the process that made it, and how long ago it was last changed), with `sweepLeftDirs(tag)` for those of a Pomelo that is gone and `dropOwnDirs(tag)` for this one's own; `readText` decodes UTF-8, UTF-16 and Windows-1252, and `decodeText(bytes, onlyStart)` does so for bytes that are read already; `readJson(file)` gives `{}` when there is no file yet or when it is damaged (a copy is kept as `<name>.damaged`) and throws when the file is there but cannot be read, so the caller does not write over it; `writeWhole(file, text)` writes a small file beside the old one, flushes it and renames it, so a crash or a full disk leaves the old text (about 2 ms, against 0.3 ms for writing in place); `driveOf(file)` is its drive or network share, for a message; `keyOf(file)` is the same text for every spelling of one path; `freeBytes(dir)` is the free space of its drive and `FREE_MARGIN` what Pomelo leaves of it; `dirBytes`; `removeDirReliably` and `renameReliably` retry while Windows holds a folder; `fileIdentity(file)` and `sameFile(a, b)` say whether a path is still the file it was; `keepDownloadMark(src, written)` gives a new file, or every file in a folder, the downloaded-file mark `src` has, keeping each date and read-only flag, and throws when it cannot; `replaceFile(src, target, expected)` puts a copy of `src` in place of `target` through `File.Replace`, keeping permissions and the downloaded-file mark (`prepare()` can make the file to put there while the replacement gets ready), or resolves `{ stop }` (`changed`, `read-only`, `no-space`, `locked`) with `target` untouched; `sleep` |
| `node/process.js` | `isRunning(pid)` says whether a process is still there; `runCapture` resolves with stdout and rejects with the program's last meaningful line; `runStatus` never throws and resolves `{ code, out }` (`env` adds variables for the child, `cwd` sets its folder, `input` is a promise of its standard input). At its `timeout` each stops the program with everything that started; the error of `runCapture` then has `exitCode` null. `track` and `killAll` keep a list of every child so quitting Pomelo stops them, and `killTreeNow(pid)` ends one with everything it started; `killOnAbort` ties a child to an `AbortSignal`; `lastMeaningfulLine` and `parsePercent` read program output |
| `node/line-process.js` | `LineProcess(exe, options)`: a helper program that is spoken to in lines (`options` are those of `spawn`, and `args` its arguments). `start()`, `send(line)` once it has said it is ready, and `stop()`, which closes its stdin so that it ends by itself. It emits `ready`, `message` (a line of JSON), `line` (any other, split into words) and `gone`. A line of JSON that cannot be read is dropped, and so is one of over 2 MB |
| `node/download.js` | `download({ url, sha256, size, dir, name, allowed })` keeps a file only when it is the one expected: every redirect hop passes `allowed`, and size and SHA-256 must match. Its `signal` also ends a download that waits for the disk. `githubUrl(url)` allows GitHub and its storage hosts. The updater and the engine installs use it |
| `core/bounds.js` | `startBounds(saved, workAreas)` says where an app window opens: the place it was saved in the last 24 hours if at least 100 px of its title row is still on a screen, otherwise 1200 x 800 in the middle of the main screen; `MIN` is the smallest size, 900 x 600, and `TITLE_ROW` the height of the title row. `crossPlace(workArea)` and `isOver(point, cross)` are for the cross |
| `core/colours.js` | `recentColours(kept, added)`: the last seven colours chosen, newest first; `keepRecentColour({ getSettings, setSettings }, added)` keeps them in the settings, for every window |
| `core/gif.js` | `gifBlocks(data)` goes through a GIF and gives each frame's place and size, each extension with its bytes, and last where the file ends. It throws a `RangeError` on a file that is cut off |
| `core/leaving.js` | `createLeaving({ unsaved, ask })` for a window whose page asks about changes before it closes: `watch(win)` holds the close back while `unsaved()` is true and calls `ask(win)`, `leave()` closes it, and `leaveIfSaved()` closes it only when nothing would be lost and resolves whether it is gone |
| `core/links.js` | `linkTarget(url)`: the web or mail address a link in a file may open, as the URL parser reads it, or `null` |
| `electron/windows.js` | `createAppWindow({ asset, solid, saved, onBounds, onGone, partition, preload, page })` makes a resizable window whose title row is part of the page (acrylic on Windows 11 or opaque with `solid`, caption buttons that follow the theme, a session that blocks the network and refuses every permission, saved place reported after a 400 ms pause) and loads `page`. When the page's process crashes it calls `onGone()` and destroys the window, which could not be closed otherwise if it asks its page first; `lockNavigation(win)` (a page never navigates away or opens a window), `createFloatingWindow` for the wheel and the toast (`type: 'toolbar'` keeps it out of Alt+Tab), `floatingFrom(host)` for floating windows that share the process of `host`'s page, `blockNetwork(session)`; `chrome()` gives the title row's colours in the theme in use |
| `electron/put-away/put-away.window.js` | `PutAway`: the round red cross at the bottom of the screen while a floating window is moved. `show(workArea)`, `follow()` with every movement, and `hide()`, which says whether the pointer was let go on it |
| `electron/ipc.js` | `fromWindow(allowed)` gives the `handle` and `on` of `ipcMain` for channels that answer only the pages `allowed(sender)` accepts |
| `core/pieces.js` | `pieceOf(data, begin, end)`: a copy of part of a large buffer for a page that asks for it, at most `PIECE` (16 MiB) at a time |
| `core/file-kind.js` | `kindOf(data)`: what kind of file some bytes are, from how they begin, or `null` |
| `core/queue.js` | `oneAtATime(fn)`: the same function, except that each call waits for the ones before it, also when one failed |
| `core/refusals.js` | What a window says when a file cannot be read (`whyNotRead(error)`) or saved (`WHY_NOT_SAVED`, by the `stop` of `replaceFile`) |
| `core/spellings.js` | `PICTURE_ALIASES` (`jpeg` is `jpg`) and `spellings(format)`, every ending of a format |
| `core/stored-view.js` | `rememberView(settings, key, clean, patch)` keeps how a window was left, and writes only what is valid and has changed |
| `core/text.js` | Text helpers; `badName(name)` says whether Windows refuses a file name |

## Contracts

- `enginesRoot()` is `%LOCALAPPDATA%\Pomelo\engines`. The installer and the uninstaller find the engines there.
- `runStatus` reports a program that cannot start as `code: -1` with the reason in `out` (the installer tests for `ENOENT`).

## Testing

`node test/run.js --tier=unit` covers all of it (`paths`, `fs-process`, `line-process` and `text` suites). `paths` also checks that every file Pomelo ships exists when run from source.
