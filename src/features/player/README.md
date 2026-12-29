# Player

What is playing in any program, at the edge of the screen. A small black bud grows out of the edge, says each new song, and opens into a player on glass: cover, title, artist, the line of the song, its keys and mute, and beside it a record with the logo of the program. There is one for each program that plays. **Music** on the wheel without a file switches it on and off, and it is back after a restart.

## How it works

`createPlayer` (`index.js`) joins two parts: what plays (`NowPlaying`) and the window (`PlayerWindow`). The app hands in what comes from other features. `media` and the glass are the desktop helper's (`desktop-tools`), which reads the same sessions as the media keys of a keyboard, and `openWindow` opens the window in the process of the wheel's page.

**What plays** (`now-playing.js`) turns the reports of the helper into what is shown. It says when a song is a new one, counts its time between two reports, and lets the player go a minute after the last sound. Of several players it shows the one that began last. While the player is open it stays with the one on show, and the user turns to another with the mouse wheel or a dot (`pick`). The logo is the icon of the program's file. Every key is sent with the number of its player, so each is paused and muted by itself. A program that only makes sound, without telling Windows a title, is shown with its icon, its name and its volume.

**Modes.** At rest there is the bud. A new song pours out of the edge as a pill for 3.2 s, but not while Focus is on. A click opens the player, a click on the record folds it. In the hand it is a ball that can be let go at any edge. The window opens at the first sound and closes when nothing has played for a minute, so with music on and silence only the helper runs.

**One window for all of them.** Its size never changes, because resizing a transparent window shows for a frame. The point on the edge from which the player hangs is its middle (`dock.js`), so half of it is beyond the edge. `setShape` limits what is drawn and what can be clicked to the part in use. While something shrinks, the shape is the old and the new part together. The window never takes the focus.

**The bud** (`ui/bud.js`) is one path whose size runs after its goal on a spring. Frames are drawn only until the spring is still. Its five segments move with the sound, 12 times a second. Paused, it draws in a little and keeps a whole, pale fruit.

**The sound** (`ui/sound.js`) turns the loudness from the helper into what the eye follows: it rises fast, falls slowly, and says where the loudness lies between the quietest and the loudest of the last seconds, because most music is about equally loud all the time. It keeps the last second and a half. `ui/waves.js` draws from it the liquid ring around the record with the star that circles it, and the woven line of the song, where the sound runs back from the place the song is at. The page asks for the loudness only while something plays. When nothing plays, or animations are off in Windows, nothing is drawn again.

**A program that fills its screen** makes the bud there smaller, and new songs are not announced. The taskbar is gone then, so a player at that edge goes down to the edge of the screen (`withoutBar`). On another screen nothing changes.

**Opening.** The window asks the helper for the glass first, which grows from the side of the record, and opens when it is drawn. The page lays a dark, slightly transparent card over it, so white text can be read over anything. Without glass (transparency off, or an older Windows) the card is opaque.

**Colours** come from the cover (`ui/colour.js`): its three liveliest ones, or neighbours of the liveliest when it has fewer, in a circle of 24 steps. Each step is made light enough to have 3:1 on the black bud and on the card over white.

**Pulling.** The page reports the press, each movement and the release, and the window follows the pointer. Near an edge the frame bulges out to meet the ball. Let go, the window flies to the edge, the page draws nothing for a frame, and the window goes to its new place, where the bud springs out. `PutAway` (`src/shared/electron/put-away/`) shows the red cross that switches it off. The pictures in the page are not draggable: Chromium would start a drag of its own and end the pull.

## Files

| File | Role |
|---|---|
| `index.js` | `createPlayer`, which returns `toggle`, `isOn`, `lost` and what the app passes on from the helper: `setMedia`, `setCover`, `setLoud`, `setFull`, `setGlass` |
| `now-playing.js` | What is shown of what Windows says |
| `dock.js` | Where the player is on the screens, and the sizes of its parts. `ui/player.css` uses the same ones |
| `player.window.js` | The window and its modes, the pull |
| `player.ipc.js` | The messages of the page, answered to its own window only |
| `ui/` | `player.*` (the page), `bud.js` (the shape at the edge), `sound.js` (how loud it is and was), `waves.js` (the ring, the star and the line), `colour.js` (the colours of a cover), `preload.js` |

## Contracts

- The setting `player`: `{ shown, side, x, y }`. `side`, `x` and `y` are missing until it has been moved. They are the edge and the point on it.

The debug log gets `player shown in` and `player opened in`, never a title or the name of a program.

## Testing

- `node test/unit/player/now-playing.test.js`: songs, their time, several players, silence.
- `node test/unit/player/sound.test.js`: how far music, a steady tone and silence move it.
- `node test/unit/player/dock.test.js`: every side and corner, a taskbar at each side, two screens, a program that fills one.
- `npx electron test/ui/player-shot.js`: every state at the four sides in both themes, its keys, several players and the pull, about 40 s.
- What Windows says of a song and the glass are part of `test/integration/desktop-tools/desktop-helper.test.js`.

## Known limits

- It shows what a program tells Windows. Some give no cover or length, or have no winding, shuffle or repeat; what is missing is left out. Browsers have neither shuffle nor repeat.
- Volume and mute are those of a program in Windows' mixer, so all windows and tabs of a browser share them.
- A game that draws the screen by itself (exclusive full screen) covers the player.
- While a song plays, the bud takes about 4 % of one processor core, and the open player about 9 %, measured on an i7-10700K with Intel graphics.
- It cannot be reached with the keyboard, because it never takes the focus. The media keys do the same.
