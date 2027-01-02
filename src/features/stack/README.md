# Stack

A pile of files that floats above every window, or lies on the desktop once it is pinned. Drop files on it from anywhere, then drag them all out in one go: into a folder, an e-mail or the wheel. It opens from **Stack** on the wheel of a drag and on the wheel without a file, and is back after a restart.

## How it works

`createStack` (`index.js`) joins three parts: the list (`Stack`), the pile and its card (`StackWindow`), and the large view of one file (`LookWindow`). The app hands in what comes from other features: the glass, the picture editor, the toast, and `openWindow`, which opens the pile in the process of the wheel's page.

**The list** (`stack.js`) keeps paths, not files. It holds up to 100, takes each path once and writes them to `stack.json` at every change. `check()` marks the files that are gone, when the pile is shown and when the card opens. Chromium puts what is dropped from a browser, a mail or a ZIP file in the temp folder and deletes it when Pomelo ends, so files from there are copied into the stack's own folder. A picture that has no file at all is drawn again as PNG by the page and saved there too (`Picture <date>.png`), and so is a snip that the wheel puts on the stack (`Snip <date>.png`). Only these copies and pictures, marked `own`, are ever deleted, when they are taken off. `isInside` tells the app that a file lies in that folder, so that what is converted from it goes to Downloads.

**The pile** (`stack.window.js`) is a small window that never takes focus. The first time it stands in the lower right corner, with room for one notification under it. A click opens it into the card, which does, so that Ctrl + V and Esc reach it. The card always opens round the pile and folds back to it; when it was moved, the pile goes along. It also folds when another window gets the focus (`rest()`), unless that is the large view or files are being dragged out. **Clear** empties the stack and closes it. All its windows are at the level `screen-saver`: at `floating`, Electron puts a window behind the taskbar, and a full-screen program takes the taskbar and that window behind all others.

**Four looks, three sizes.** As `caption`, the number of files stands under the pile. As `photo`, the top file is an instant photo, with the number on the white edge below the picture. As `badge`, the number is a pink disc at the corner, with a short bar under the pile to move it by. As `tray`, the files stand in an open box with the number on its front. An empty stack says **Drop files** in each of them. **Settings > Customise > Desktop > Stack** chooses the look and the size, and an open stack changes at once (`restyle`). The looks are in `src/ui-shared/stack-look.css`, because Settings shows the same piles.

The sizes are in `PILES` (`places.js`). A pile that gets another size keeps its middle, unless it would leave the screen. So the setting holds the corner that a medium pile would have there, whatever size it is (`savedFrom`, `pilePlace`).

**Pinned.** **Pin to desktop**, in the card and on the pile while the pointer is over it, lays the pile under all other windows, on the desktop, at its place (`settle`, with `layOnDesktop` of the desktop helper). It opens in front of them (`rise`) and lies down again when it folds. A file that lands lifts the pile for 2.5 s (`lift`), so that one sees where it went. While it is pinned, **Stack** on the wheel opens it instead of hiding it, because it may be covered. The same buttons take the pin off, and so does emptying the stack.

**Pictures.** A page asks for the picture of a tile when the tile comes into view and drops it when it leaves, and `picture()` makes them one after another, so a hundred photos never lie in memory together. It is Windows' own preview, the first page of a PDF (drawn once by the conversion process and kept while the pile is shown), the icon of a program, or else the wheel's drawing for that kind of file (`ui/picture.js`).

**The glass** behind the card is drawn by the desktop helper (`desktop-tools`), which runs only while the card is open and for a moment when a pinned pile is laid down. The glass is the light rim of the card; the plate inside it carries the text and has a tint of its own, strong enough for 4.5:1 over any picture. The card is plain until the helper says that the glass is there, and stays plain when Windows' transparency is off.

**Dragging out.** The page cancels the browser's own drag and asks for `webContents.startDrag`, which offers a copy or a link and never a move. It returns when the drag has ended. Until then timers, messages between processes and the output of helpers work, but no promise settles in the main process: whatever must happen during such a drag cannot wait for one. `carried()` gives the files that are on their way, so that Ctrl and Shift open the wheel for them although Explorer knows of no drag.

**Moving.** The pile moves by the words under it, or by the whole tile when it is empty, and the card by its upper edge. The page reports the press, each movement and the release (`hold`, `move`, `letGo`), and the window follows the pointer. `-webkit-app-region: drag` is not used, because it misses a drag that starts fast on something as low as those words. Meanwhile `PutAway` (`src/shared/electron/put-away/`) shows a round red cross at the bottom of the screen. Let go over it, the stack is emptied and closed, as with **Clear**. **Stack** on the wheel without a file hides it with its files and brings it back. `pilePlace` brings the pile back when the screen it was left on is gone.

**The large view** (`look.window.js`) shows pictures, videos and sound as Chromium does, the pages of a PDF with pdf.js (`ui/look-pdf.js`, only those near the view are drawn), and the first 256 KB of a text file. Anything else, and what cannot be read, is shown as on its tile. Bytes come by the number of the file and at most 4 MB at a time (`look-file.js`). Its session has no network, because the files can come from anywhere. A click beside it closes it and the card.

## Files

| File | Role |
|---|---|
| `index.js` | `createStack`, which returns `add`, `addPicture`, `toggle`, `isShown`, `isInside`, `carried` and `setGlass` |
| `stack.js` | The list |
| `places.js` | Where the windows are on the screens, and their sizes. `ui/stack.css` and `ui-shared/stack-look.css` use the same ones |
| `stack.window.js` | The pile and the card, pictures, dragging out |
| `look.window.js`, `look-file.js` | The large view, and what it reads of a file |
| `stack.ipc.js` | The messages of the two pages, each answered to its own window only. A page names a file by its number |
| `ui/` | `stack.*` (pile and card), `incoming.js` (drops and pastes), `picture.js` (the picture of a file), `look.*`, `look-pdf.js`, `preload.js` |

## Contracts

- `%APPDATA%\Pomelo\stack.json`: `{ "items": [{ "path", "own" }] }`, oldest first. `own` marks a file the stack made itself.
- `%APPDATA%\Pomelo\stack\`: the stack's own files.
- The setting `stack`: `{ shown, x, y, pinned }`. `x` and `y`, the corner of a medium pile, are missing until the pile has been moved, `pinned` until it has been pinned. The setting `stackLook` is `caption`, `photo`, `badge` or `tray`, and `stackSize` is `small`, `medium` or `large`. The app hands both in as `getLook()`.

The debug log gets `stack shown in`, `stack opened in`, `look shown in` and the time each cover of a PDF took, never the name of a file.

## Testing

- `node test/unit/stack/stack.test.js`: the list, its file and its own folder.
- `node test/unit/stack/places.test.js`: the places on one and two screens, in each size.
- `npx electron test/ui/stack-shot.js`: every state of the windows in both themes, about 30 s.
- The glass is part of `test/integration/desktop-tools/desktop-helper.test.js`.

## Known limits

- The stack holds the place of a file, not a copy. A file that is moved or renamed shows **Not found**.
- Windows does not let a program without administrator rights drop files on one that has them.
- A text or a link that is dropped on it is not taken.
- Word, Excel and PowerPoint files are shown as a drawing, unless Windows has a preview of them. A PDF over 100 MB or with a password has no picture on its tile.
