# Player

What is playing in any program, at the edge of the screen. A small black bud grows out of the edge, says each new song, and opens into a player on glass: cover, title, artist, the line of the song, back, pause, next and the volume. **Music** on the wheel without a file switches it on and off, and it is back after a restart.

## How it works

`createPlayer` (`index.js`) joins two parts: what plays (`NowPlaying`) and the window (`PlayerWindow`). The app hands in what comes from other features. `media` and the glass are the desktop helper's (`desktop-tools`), which reads the same sessions as the media keys of a keyboard, and `openWindow` opens the window in the process of the wheel's page.

**What plays** (`now-playing.js`) turns the reports of the helper into what is shown. It says when a song is a new one, counts its time between two reports, and lets the player go a minute after the last sound. A program that only makes sound, without telling Windows a title, is shown with its icon, its name and its volume.

**Modes.** At rest there is the bud. A new song pours out of the edge as a pill for 3.2 s, but not while Focus is on. A click opens the player, a click on the cover folds it. In the hand it is a ball that can be let go at any edge. The window opens at the first sound and closes when nothing has played for a minute, so with music on and silence only the helper runs.

**One window for all of them.** Its size never changes, because resizing a transparent window shows for a frame. The point on the edge from which the player hangs is its middle (`dock.js`), so half of it is beyond the edge. `setShape` limits what is drawn and what can be clicked to the part in use. While something shrinks, the shape is the old and the new part together. The window never takes the focus.

**The bud** (`ui/bud.js`) is one path whose size runs after its goal on a spring. Frames are drawn only until the spring is still. Its segments are the loudness of the sound. They move for a new song, under the pointer and while the player is open. At rest they stand still, because moving them all the time takes 2 to 3 % of a processor core.

**Opening.** The window asks the helper for the glass first, which grows from the side of the ball and answers with the ink that can be read on it. The page opens with that answer. Without glass (transparency off, or an older Windows) it has a plain surface in the theme's colours.

**Colours** come from the cover (`ui/colour.js`): the liveliest one, made light or dark enough to have 3:1 on black and on the glass at its hardest.

**Pulling.** The page reports the press, each movement and the release, and the window follows the pointer. Near an edge the frame bulges out to meet the ball. Let go, the window flies to the edge, the page draws nothing for a frame, and the window goes to its new place, where the bud springs out. `PutAway` (`src/shared/electron/put-away/`) shows the red cross that switches it off. The pictures in the page are not draggable: Chromium would start a drag of its own and end the pull.

## Files

| File | Role |
|---|---|
| `index.js` | `createPlayer`, which returns `toggle`, `isOn`, `lost` and what the app passes on from the helper: `setMedia`, `setCover`, `setLoud`, `setFull`, `setGlass` |
| `now-playing.js` | What is shown of what Windows says |
| `dock.js` | Where the player is on the screens, and the sizes of its parts. `ui/player.css` uses the same ones |
| `player.window.js` | The window and its modes, the pull |
| `player.ipc.js` | The messages of the page, answered to its own window only |
| `ui/` | `player.*` (the page), `bud.js` (the shape at the edge), `colour.js` (the colour of a cover), `preload.js` |

## Contracts

- The setting `player`: `{ shown, side, x, y }`. `side`, `x` and `y` are missing until it has been moved. They are the edge and the point on it.

The debug log gets `player shown in` and `player opened in`, never a title or the name of a program.

## Testing

- `node test/unit/player/now-playing.test.js`: songs, their time, silence.
- `node test/unit/player/dock.test.js`: every side and corner, a taskbar at each side, two screens.
- `npx electron test/ui/player-shot.js`: every state at the four sides in both themes, its keys and the pull, about 20 s.
- What Windows says of a song and the glass are part of `test/integration/desktop-tools/desktop-helper.test.js`.

## Known limits

- It shows what a program tells Windows. Some give no cover, no length, or do not take winding; what is missing is left out.
- A browser has one volume for all its tabs.
- With two screens, a program that fills one of them hides the player on both.
- It cannot be reached with the keyboard, because it never takes the focus. The media keys do the same.
