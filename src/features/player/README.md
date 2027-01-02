# Player

What is playing in any program, at the edge of the screen. A small black bud grows out of the edge, says each new song, and opens into a player on glass: cover, title, artist, the line of the song, its keys and mute, and beside it a record with the logo of the program. There is one for each program that plays. **Music** on the wheel without a file switches it on and off, and it is back after a restart.

## How it works

`createPlayer` (`index.js`) joins two parts: what plays (`NowPlaying`) and the window (`PlayerWindow`). The app hands in what comes from other features. `media` and the glass are the desktop helper's (`desktop-tools`), which reads the same sessions as the media keys of a keyboard, and `openWindow` opens the window in the process of the wheel's page.

**What plays** (`now-playing.js`) turns the reports of the helper into what is shown. It says when a song is a new one and counts its time between two reports. Of several players it shows the one that began last. When that one is silent for a second and a half, as a video without sound is, and another is heard, it shows the other (`hear`). While the player is open it stays with the one on show, and the user turns to another with the mouse wheel or a dot (`pick`). The logo is the icon of the program's file. Every key is sent with the number of its player, so each is paused and muted by itself. A program that only makes sound, without telling Windows a title, is shown with its icon, its name and its volume.

**Modes.** At rest there is the bud. A new song pours out of the edge as a pill for 3.2 s, but not while Focus is on. A click opens the player, and a click on the record or anywhere else on the screen folds it (`pressedAt`, from the mouse presses that the wheel hears too). In the hand it is a record that can be let go at any edge. The bud is there for as long as Music is on, also when nothing plays: then it is the pale fruit, and a click says **Nothing is playing**.

**The resting tag** (`resting-tag.js`). A visible window costs about 20 MB and some processor time all day. So once the bud has rested for 5 s, the page hands its size and colours over (`sleep`), the helper draws the same bud and moves it with the sound (`native/bud.cs`), and the window is closed. The pointer over that bud, a new song, a pause or another player opens the window again, in about 65 ms. Windows fades in every window that opens, so the page first draws its bud in the shape of the resting one, and the helper takes its own away 0.2 s later (`arrive`, `drawn`). Only then does the bud change or a new song come out. A click or a pull that came first is done then.

**In the black tag.** Dropped within 300 px of the middle of the upper edge, the player becomes a part of the black tag that Focus, Awake and the pin share (`inTag` in `dock.js`, `native/tag.cs`). It is always the last part, and the tag is there for it alone when the other tools are off. The page draws no bud there and hands over at once, so the helper draws the player at rest, open and folded. A new song shows its title and artist in the tag, as Awake shows its words, and no window opens for it. The open player hangs below the tag. When a record is near, the tag opens an empty place for it (`await`), and the fruit comes in as the record goes in behind the tag (`join`). The part moves as other tools come and go, so the helper says where it is (`setSlot`).

**One window for all of them.** Its size never changes, because resizing a transparent window shows for a frame. It is as large as the open player with its shadow, and ends at the edge from which the player hangs (`windowAt`, `originOf` in `dock.js`). `setShape` limits what is drawn and what can be clicked to the part in use. While something shrinks, the shape is the old and the new part together. The window never takes the focus.

**The bud** (`ui/bud.js`) is one path whose size runs after its goal on a spring. Frames are drawn only until the spring is still. Its five segments move with the sound. Paused, it draws in a little and keeps a whole, pale fruit.

**A new song** (`ui/song.js`) turns the bud into a pill as long as its title needs, 132 to 236 px. The cover rolls out of the edge and lays the words down behind it, and rolls back over them. All of it is worked out from where the spring of the bud is, so it cannot get out of step with the ink. When the song changes while the pill is out, the cover turns once and the words change.

**The sound** (`ui/sound.js`) turns the loudness from the helper into what the eye follows: it rises fast, falls slowly, and says where the loudness lies between the quietest and the loudest of the last seconds, because most music is about equally loud all the time. It keeps the last second and a half. `ui/waves.js` draws from it the liquid ring around the record with the star that circles it, and the woven line of the song, where the sound runs back from the place the song is at. The page asks for the loudness only while something plays. When nothing plays, or animations are off in Windows, nothing is drawn again.

**Drawn once** (`ui/surfaces.js`). The card, its shadow, the glow, the record and its label are each drawn once for a song into a canvas without the graphics card, and then only moved, turned or faded. As CSS shadows, gradients and masks they cost about 17 MB more in Chromium's graphics process.

**The line** (`ui/line.js`) glides to the place of the song and follows a pull closely. Over it stands the time under the pointer, and pulling it makes waves. For 2 s after winding it does not believe an old place, which many programs still report.

**A program that fills its screen** makes the bud there smaller, and new songs are not announced. The taskbar is gone then, so a player at that edge goes down to the edge of the screen (`withoutBar`). In the black tag the player keeps its size. On another screen nothing changes.

**Opening.** The window asks the helper for the glass first, which grows from the side of the record, and opens when it is drawn. The page lays a dark, slightly transparent card over it, so white text can be read over anything. The card and everything on it are uncovered together by one clip path, from the record outwards, so nothing on it moves. Without glass (transparency off, or an older Windows) the card is opaque.

**Colours** come from the cover (`ui/colour.js`): its three liveliest ones, or neighbours of the liveliest when it has fewer, in a circle of 24 steps. Each step is made light enough to have 3:1 on the black bud and on the card over white.

**Pulling.** The page reports the press, each movement and the release. A small window that is moved along is never quite in step with the screen, so in the hand the record is drawn in a window over the whole screen, less its last line, that takes no clicks (`carry.window.js`, `ui/carry.js`), and the player's own shows nothing. Windows fades in every window that opens, for about 0.2 s, so this one opens empty when the pointer comes over the bud or the record (`near`), and closes 1 s after it has left without a pull. The record follows the pointer and leans with its speed. Pulled from the bud, it grows out of it at the size and in the place the bud had, and stays tied to the edge by a neck of ink (`ui/neck.js`) that gets thin, breaks at 88 px and leaves a drop on each end. Near an edge the frame bulges out to meet it, and the two join again. Let go, it flies there with the speed it had and goes in, and the bud springs out at the new place. On its way to another screen the window goes along, after an empty frame. `PutAway` (`src/shared/electron/put-away/`) shows the red cross that switches it off. The pictures in the page are not draggable: Chromium would start a drag of its own and end the pull.

**What the user chose.** In **Settings > Customise > Desktop > Player** they say which controls there are and in which order (`playerKeys`), whether the colours come from the cover or are Pomelo's (`playerColour`), and whether a new song shows itself (`playerSongs`). The page puts the keys into the row in that order (`layKeys`) and hides the rest, so the keyboard does not reach them either. Play is always there. The keys stand together in the middle of the row. The ring round Play is painted on the card, so `surfaces.js` is told where Play stands. An open player follows at once: `draw()` for the controls, `recolour()` for the colours, which the resting bud takes too. Where the parts of the card stand is in `src/ui-shared/player-card.css`, because Settings shows the same card.

## Files

| File | Role |
|---|---|
| `index.js` | `createPlayer`, which returns `toggle`, `isOn`, `lost`, `draw` and `recolour` for a changed setting, and what the app passes on from the helper: `setMedia`, `setCover`, `setLoud`, `setFull`, `setGlass`, `onTag`, `setSlot`, and `pressedAt` for a mouse press |
| `now-playing.js` | What is shown of what Windows says |
| `dock.js` | Where the player is on the screens, and the sizes of its parts. `ui/player.css` uses the same ones |
| `player.window.js` | The window and its modes, the pull |
| `carry.window.js` | The window of the player in the hand |
| `covers.window.js` | The picture of each player: the cover, else the icon of its program |
| `resting-tag.js` | What the helper draws: the bud while the window is closed, and the part in the black tag |
| `player.ipc.js` | The messages of the two pages, answered to their own windows only |
| `ui/` | `player.*` and `carry.*` (the two pages), `bud.js` (the shape at the edge), `song.js` (the pill of a new song), `neck.js` (the ink between the edge and the record in the hand), `record.js` (the record that turns), `line.js` (the line of the song), `surfaces.js` (what is drawn once), `sound.js` (how loud it is and was), `waves.js` (the ring, the star and the line), `colour.js` (the colours of a cover) |

## Contracts

- The setting `player`: `{ shown, side, x, y }`. `side`, `x` and `y` are missing until it has been moved. They are the edge and the point on it.
- The settings `playerKeys` (a list of `shuffle`, `previous`, `play`, `next`, `repeat`, `mute`, `times`, always with `play`), `playerColour` (`cover` or `pomelo`) and `playerSongs`. The app hands them in through `getSettings()`.

The debug log gets `player shown in` and `player opened in`, never a title or the name of a program.

## Testing

- `node test/unit/player/now-playing.test.js`: songs, their time, several players.
- `node test/unit/player/sound.test.js`: how far music, a steady tone and silence move it.
- `node test/unit/player/resting-tag.test.js`: when the helper's bud is asked for and what wakes the player.
- `node test/unit/player/dock.test.js`: every side and corner, a taskbar at each side, two screens, a program that fills one.
- `npx electron test/ui/player-shot.js`: every state at the four sides in both themes, its keys, each control switched off, another order, both colours, several players, the pull and the resting tag, about 80 s.
- What Windows says of a song, the glass and the helper's bud are part of `test/integration/desktop-tools/desktop-helper.test.js`.

## Known limits

- It shows what a program tells Windows. Some give no cover or length, or have no winding, shuffle or repeat; what is missing is left out. Browsers have neither shuffle nor repeat.
- Volume, mute and loudness are those of a program in Windows' mixer, so all windows and tabs of a browser share them. A silent video beside a song in the same browser cannot be told apart.
- A game that draws the screen by itself (exclusive full screen) covers the player.
- While a song plays, the resting bud takes about 1 % of one processor core and 11 MB, and the open player about 10 % and 55 MB, measured on an i7-10700K with Intel graphics.
- It cannot be reached with the keyboard, because it never takes the focus. The media keys do the same.
