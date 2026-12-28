# Stack

A pile of files that floats above every window. Drop files on it from anywhere, then drag them all out in one go: into a folder, an e-mail or the wheel. It opens from **Stack** on the wheel of a drag and on the wheel without a file, and is back after a restart.

## How it works

`createStack` (`index.js`) joins three parts: the list (`Stack`), the pile and its card (`StackWindow`), and the large view of one file (`LookWindow`). The app hands in what comes from other features: the glass, the picture editor, the toast.

**The list** (`stack.js`) keeps paths, not files. It holds up to 100, takes each path once and writes them to `stack.json` at every change. `check()` marks the files that are gone, when the pile is shown and when the card opens. Chromium puts what is dropped from a browser, a mail or a ZIP file in the temp folder and deletes it when Pomelo ends, so files from there are copied into the stack's own folder. A picture that has no file at all is drawn again as PNG by the page and saved there too. Only these copies and pictures, marked `own`, are ever deleted, when they are taken off. `isInside` tells the app that a file lies in that folder, so that what is converted from it goes to Downloads.

**The pile** (`stack.window.js`) is a small window that never takes focus. A click opens it into the card, which does, so that Ctrl + V and Esc reach it. The card always opens round the pile and folds back to it; when it was moved, the pile goes along. A page asks for the picture of a tile when the tile comes into view and drops it when it leaves, and `picture()` makes them one after another, so a hundred photos never lie in memory together. The picture is Windows' own preview, or the icon of the file.

**The glass** behind the card is drawn by the desktop helper (`desktop-tools`), which runs only while the card is open. The card is plain until the helper says that the glass is there, and stays plain when Windows' transparency is off.

**Dragging out.** The page cancels the browser's own drag and asks for `webContents.startDrag`, which offers a copy or a link and never a move. It returns when the drag has ended. Until then timers, messages between processes and the output of helpers work, but no promise settles in the main process: whatever must happen during such a drag cannot wait for one. `carried()` gives the files that are on their way, so that Ctrl and Shift open the wheel for them although Explorer knows of no drag.

**Moving.** The pile moves by its number, the card by its upper edge. The page reports the press, each movement and the release (`hold`, `move`, `letGo`), and the window follows the pointer. `-webkit-app-region: drag` is not used, because it misses a drag that starts fast on something as low as the number. Meanwhile `PutAway` shows a round cross at the bottom of the screen, at the level of the wheel, because Windows would put it behind a full-screen program at a lower one. Let go over it, the stack is put away and keeps its files. `pilePlace` brings the pile back when the screen it was left on is gone.

**The large view** (`look.window.js`) shows pictures and videos as Chromium does, and anything else, or what Chromium cannot show, as Windows' preview or icon. Its session has no network, because the files can come from anywhere.

## Files

| File | Role |
|---|---|
| `index.js` | `createStack`, which returns `add`, `toggle`, `isShown`, `isInside`, `carried` and `setGlass` |
| `stack.js` | The list |
| `places.js` | Where the windows are on the screens, and their sizes. `ui/stack.css` uses the same ones |
| `stack.window.js` | The pile and the card, pictures, dragging out |
| `put-away.window.js` | The cross |
| `look.window.js` | The large view |
| `stack.ipc.js` | The messages of the two pages, each answered to its own window only. A page names a file by its number |
| `ui/` | `stack.*` (pile and card), `incoming.js` (drops and pastes), `look.*`, `put-away.*`, `preload.js` |

## Contracts

- `%APPDATA%\Pomelo\stack.json`: `{ "items": [{ "path", "own" }] }`, oldest first. `own` marks a file the stack made itself.
- `%APPDATA%\Pomelo\stack\`: the stack's own files.
- The setting `stack`: `{ shown, x, y }`. `x` and `y` are missing until the pile has been moved.

The debug log gets `stack shown in`, `stack opened in` and `look shown in`, never the name of a file.

## Testing

- `node test/unit/stack/stack.test.js`: the list, its file and its own folder.
- `node test/unit/stack/places.test.js`: the places on one and two screens.
- `npx electron test/ui/stack-shot.js`: every state of the windows in both themes, about 25 s.
- The glass is part of `test/integration/desktop-tools/desktop-helper.test.js`.

## Known limits

- The stack holds the place of a file, not a copy. A file that is moved or renamed shows **Not found**.
- Windows does not let a program without administrator rights drop files on one that has them.
- A text or a link that is dropped on it is not taken.
