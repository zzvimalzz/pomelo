# Desktop tools

Focus, On top, Snip, Colour and Awake: what the wheel does when it is opened without a file. **Focus** keeps the window in use sharp and frosts everything behind it. **On top** keeps a window above the others and puts a pin on it. **Snip** puts a piece of the screen on the stack. **Colour** copies the code of a colour on the screen. **Awake** keeps the screen on and the PC running, also with the lid of a laptop closed, and shows a tag while it does. For Pomelo's own windows it also draws the glass, says what is playing and lays one on the desktop.

## How it works

`src/app/desktop-wheel.js` offers these tools, with **Stack** (`src/features/stack`) and **Music** (`src/features/player`), for the window that was in front when the wheel opened, and calls `DesktopTools`. Awake is a function the app hands in (Electron's `powerSaveBlocker`). Focus, On top, Colour and the tag of Awake need `native/bin/pomelo-desktop.exe`, which `DesktopTools` starts at the first use and stops when nothing is on any more, so nothing runs in the tray for them.

A window is named by its number and its process (`1234.56`), because Windows gives the number of a closed window to a new one.

**Focus** (`native/focus.cs`) lays one window over all screens, right behind the window in use. `native/frost.cs` draws it: Windows' own blur of what lies behind, with a thin tint, light or dark as Pomelo's theme. It never takes focus. When another window comes to the front, the frost moves behind it, and in 700 ms the old window softens in its place while the new one clears.

Windows shows a window that comes to the front before it tells other programs, so without a precaution the new one would be sharp for a moment before it is frosted. The **curtain** hides that. It is a second frost above all windows, and in front of it a live picture of the window in use (`native/mirror.cs`), at the same place and pixel for pixel the same. It is drawn when a change may come: at a press on the frost, on the taskbar or on another place where Windows lets you choose a window (`AppWindows.IsChooser`), and when Alt+Tab, Task View, Start or search opens. Windows then changes the windows behind it, and it fades away. It opens again 300 ms after the last sign when nothing changes.

A program that brings itself to the front gives no warning. Its window is clear at once, and only the old one softens. A window that has been seen sharp is never frosted on its way in.

A veil (`native/veil.cs`) lies over the taskbar. It is two windows: the tint, exactly over its place, and above it the blur, which reaches further and thins out towards its end. In this order the edge of the tint is blurred as well. A tint above the blur shows as an outline.

- A click on the frost brings the window under it to the front. With no window there, or a click on the desktop, Focus ends.
- When the window is closed or minimised, the next one gets the focus. With none left, Focus ends.
- The tag at the upper edge of the screen says **Focus**. It is not there while a window fills the screen.
- The taskbar has a veil of its own, whose blur reaches up to 60 px above it, but never over the window in use. It clears while the pointer is over it or a window fills the screen. The taskbar can put itself above its veil when such a window closes, so the helper checks the order and puts the veil back.
- With Windows' animations off everything is instant. With transparency off, and on Windows 10, which has no such blur for a program like this, the frost is a plain, thicker tint.

**Awake** (`native/awake.cs`) says in the same tag: **Awake | You can close the lid** on a laptop, **Awake | Screen stays on** elsewhere. The tag hangs at the main screen, or with Focus at the screen of the window in use. It is not there while a program fills the screen.

**The tag** (`native/tag.cs`) is one black window in the middle of the upper edge for both tools, the pin and the player. Each part (`native/tag-part.cs`) shows its words for 2.2 s, draws in to its icon and opens again under the pointer, and a click on it ends that tool. With several on, the first one opens to the left and the others to the right, so that no icon moves away from the pointer. Words that are open stay on their side until they have closed, also when a part comes or goes. While a part comes or goes a click does nothing: another one is about to move under the pointer.

Closing a lid ends every request to stay awake, so on a laptop the helper changes Windows' own settings (`native/lid.cs`): **When I close the lid** to **Do nothing**, and sleep after a time to **Never**, plugged in and on battery. It writes the user's values to a file before it changes them and puts them back when Awake ends, Pomelo quits or the user signs out. After a crash or a power cut the file is still there: `restoreLid` starts the helper for it at the next start of Pomelo, and the uninstaller does the same before it deletes the file. A value the user has changed in the meantime is left alone. An ordinary account may change these settings. Where a company's policy forbids it, the tag says **Screen stays on**.

**On top** sets Windows' own always-on-top mark. One window has it at a time: choosing another takes it off the first, which is then an ordinary window again.

**Music in the tag.** The player has its part at the right end when it was dropped there (`src/features/player`): the same fruit in the same colours as its bud (`native/fruit.cs`), and a press on it is a click or a pull (`native/grip.cs`). The tag then hangs at the screen of the player. While a record is near, the part is an empty place and the tag has no outline, so that it runs together with the ink of the record.

**The pin** (`native/pin.cs`) shows which window that is. It is a tag like the one of Focus and Awake, but it belongs to the window: it stands in the middle of its upper edge, goes where the window goes and lies right above it, so a window that covers the one covers the other. It says **On top** for 2.2 s, draws in to its icon and opens again under the pointer. A click lets the window go. It is pink and its icon is filled, so it is a little easier to find than the green ones.

- When another window takes over, the pin comes loose, flies there and grows out of the new edge.
- Near the top of the screen there is no room above the window, so the pin hangs from the edge instead. That is also where it is on a maximised window and on one that fills the screen.
- Where it would touch the tag of Focus and Awake, the pin becomes a part of that tag and stays pink. It flies in and out, takes its place at the side it comes from, and leaves when the tag goes or the window is more than 340 px beside the middle of the tag or no longer near the upper edge of the screen. Only the place of the window decides that. The width of the tag must not: it changes with the pointer, and the pin would swing to and fro.
- On a maximised window the pin already hangs where the tag appears. `Tag.Take` turns the one into the other without a flight, and `Tag.GiveBack` gives the pin its own window back when nothing else is left in the tag.
- Windows puts a window on top above the others that are, each time it is clicked. `StayAbove` (`native/layer.cs`) then puts the tag and the bud of the player above it again.
- A window that is minimised or on another desktop has no pin until it is back. Windows gives the new place of a window that is maximised or restored before it shows the way there, so the pin waits 220 ms for it.
- With Windows' animations off it is there at once and does not fly.

**Snip** (`snip.js`) opens Windows' own snipping (`ms-screenclip:`), which puts a PNG on the clipboard. The input helper says how often the clipboard has changed and whether the snipping is in front, and `takeSnip` asks it ten times a second. The first picture after a change is the snip. It waits as long as the snipping is on the screen and 2 s longer, so a picture that is copied after a cancelled snip is not taken for one. The snip stays on the clipboard too.

**Colour** (`native/loupe.cs`) lays a still picture of all screens over them, so nothing moves under the pointer and no window can lie between it and the colour. Beside the pointer a loupe shows 11 by 11 pixels, twelve times as large, with a ring in the colour of the middle one and its code. A click, Enter or Space takes it, the arrow keys go one pixel on, and a right click, Esc or a change of the screens ends it. The window never takes the focus, so the program below keeps it; the keys are registered with Windows while the loupe is there. Each frame is drawn in memory first and shown in one step.

Both wait until the wheel has folded, so that it is not in the picture.

**Glass** (`native/glass.cs`) is the same blur right behind a window of Pomelo's own, at a given distance from its sides and with round corners. Each window can have one. It follows that window when it moves, changes its size or gets another place among the windows, which Windows changes when a window over it closes, and goes when it is hidden. `glassOn` starts it; the event `glass` says `on: true` once it is drawn, and `false` when Windows' transparency is off.

It has a thin, fixed tint, light or dark, so a page that puts text on it needs a surface of its own under the text. With a side given it grows out of that side and draws back into it.

**What is playing** (`native/media.cs`) is every program that Windows' own media keys could control, each a `Player` (`native/player.cs`) with a number: title, artist, cover, position and which keys the program takes. Windows tells the helper of every change, so it never asks. A program that only makes sound tells Windows nothing. `native/sounds.cs` finds it in the volume mixer, and it counts after 3 s of sound, so that a notification is not taken for a player. The mixer also gives the volume of the program and how loud it is, 20 times a second and only for the player that `media loud` names. When that one has been silent for a second and a half and another is not, it is the other's loudness that is told. No sound is recorded.

**The player at rest** (`native/bud.cs`) is the bud at the edge of the screen, drawn here so that the window of the player can be closed. It moves with the loudness, which is then not sent any more, and says what the pointer does to it. It, the pin and the tag of Focus and Awake are each a `Layer` (`native/layer.cs`), a small window that never takes the focus.

**The desktop.** `layOnDesktop` puts one of Pomelo's own windows under all others and makes the window of the desktop its owner. Without that owner Windows + D would hide it. The helper is needed for a moment only, because the owner stays when it ends.

A program that runs as administrator refuses **On top**; the helper says `denied` and the app shows **Can't change this window**. When Pomelo ends, also by a crash, the helper takes the mark off the window and fades the frost. For that it is started `detached`: Windows would end an ordinary child together with its parent.

## Files

| File | Role |
|---|---|
| `index.js` | `DesktopTools`, `takeSnip` |
| `desktop-tools.js` | What is on, and the client of the helper |
| `snip.js` | Opens the snipping of Windows and waits for its picture |
| `native/loupe.cs` | The loupe of Colour |
| `native/pomelo-desktop.cs` | The helper: its commands, On top and the clean-up at the end |
| `native/focus.cs` | Focus |
| `native/frost.cs`, `native/mirror.cs`, `native/veil.cs` | One window of blur or tint, the live picture of a window, the frost of the taskbar |
| `native/glass.cs` | The glass behind a window of Pomelo's own |
| `native/layer.cs`, `native/bud.cs` | A small window on top that never takes the focus, and the player at rest |
| `native/media.cs`, `native/player.cs`, `native/sounds.cs` | Everything that plays, one player with its song and keys, the programs that make sound and their volume |
| `native/awake.cs` | Awake: the lid, and when its part of the tag is there |
| `native/tag.cs`, `native/tag-part.cs` | The black tag, and what one tool shows in it |
| `native/fruit.cs`, `native/grip.cs` | The fruit that moves with the sound, and a press on it: a click or a pull. For the bud and the tag |
| `native/pin.cs` | The pin on the window that is on top |
| `native/window-events.cs` | What Windows reports of the windows of other programs, for Focus, the pin and glass |
| `native/lid.cs` | The lid and sleep settings of Windows, and the file with the user's own |
| `native/app-windows.cs` | Which windows belong to an app, and what it is called. The input helper uses it too |

## Contracts

`pomelo-desktop.exe [file]` puts back the lid settings that the file holds when it starts, and keeps them there while Awake is on. Without a file it leaves the lid alone. The app gives it `%APPDATA%\Pomelo\lid.txt`, one `<plan> <lid-plugged|lid-battery|sleep-plugged|sleep-battery> <value>` a line; the uninstaller relies on that name too.

It reads one command a line and ignores what it does not know. It ends when its stdin closes.

| Command | Answer |
|---|---|
| | `{"ready":true}` once, at the start |
| `focus <window> <light\|dark>` | `{"focus":"<window>"}`, and again with each window that gets the focus |
| `focus off` | `{"focus":""}`, also when Focus ends by itself or the window is not there |
| `glass <window> <left> <top> <right> <bottom> <radius> <light\|dark> [left\|right]` | `{"glass":"<window>","on":true}` once it is drawn, `"on":false` when there is none or the window was hidden. The first four numbers are its distance from the sides of the window. With `left` or `right` it grows out of that side |
| `glass <window> off` | |
| `media <on\|off>` | After `on`, and with every change: `{"media":[{"id","app","exe","only":false,"volume","muted","playing","title","artist","at","length","previous","next","seek","shuffle","repeat"}]}`, one for each player, with `"only":true` and without the song for a program that only makes sound. `{"cover":{"id","picture":"<base64>"}}` with a new cover, empty when there is none, or it is over 1 MB or 4096 pixels wide or high. `{"full":[[x,y]]}` with the middle of each screen that a program fills, in physical pixels. `shuffle` is `true` or `false`, `repeat` is `none`, `list` or `track`, and both are `null` for a program that has none |
| `media <play\|previous\|next\|shuffle\|repeat> <id>`, `media seek <id> <seconds>`, `media volume <id> <0 to 100>`, `media mute <id> <0\|1>` | |
| `media loud <id>` | `{"loud":{"id","level":<0 to 1>}}`, up to 20 times a second, until `media loud 0`. `id` is another player while the one asked for is silent |
| `media tag on <x> <y> <depth> <half> <corner> <shoulder> <left\|right\|top\|bottom> <playing\|paused> <light\|dark> <colour>…` | `{"tag":"drawn"}` once the bud is there, then `over`, `click`, and for a pull `pull`, `move` and `drop`. The point is in physical pixels, the sizes are at 100 %, a colour is `rrggbb` |
| `media tag on <x> <y> … tag …` | The same as a part of the black tag, at the screen of that point |
| `media tag room <x> <y>` | An empty place for it in the black tag, until `on` or `off` |
| `media tag says <words> <show\|keep>` | The song that the part shows under the pointer, and with `show` at once: title and artist on two lines, UTF-8 as base64 |
| `media tag off` | |
| | `{"slot":[x,y]}` after `media on` and when the part moves: where its middle is on the edge, in physical pixels |
| `loupe` | `{"loupe":"open"}` once it is there, then `{"loupe":"#2f7fd6"}`, or `{"loupe":""}` when nothing was chosen |
| `awake <on\|off>` | `{"lid":<true\|false>}` after `on`: whether the lid can be closed. `{"awake":false}` when the tag is clicked |
| `desktop <window> <on\|off>` | `{"desktop":"<window>"}` once it lies there or is picked up |
| `top <window> <on\|off>` | `{"top":"<window>","on":true,"denied":false}`, and with `"on":false` when a window that was kept on top is closed, another takes its place or its pin is clicked |

The helper has no network code. The debug log gets `focus on in` with the time from the click to the frost, and `loupe shown in`, never the name of a program, a window or a song, nor a colour.

## Testing

- `node test/unit/desktop-tools/desktop-tools.test.js`: what is on, and when the helper runs.
- `node test/unit/desktop-tools/snip.test.js`: which picture on the clipboard is the snip, and when the waiting ends.
- `node test/integration/desktop-tools/lid.test.js`: the real power settings. It changes them, so it runs only on GitHub and prints `skip` elsewhere.
- `node test/unit/app/desktop-wheel.test.js`: what the wheel offers and what a click does.
- `npx electron test/integration/desktop-tools/desktop-helper.test.js`: the helper on windows and a sound of its own, which is too low to hear. It takes the focus for about 10 s, so leave the mouse alone.

A lid that is really closed, a second screen, screens with different scaling and a window that runs as administrator are checked by hand, and so is Snip, which needs a real mouse on the real screen.

## Known limits

- The frost shows what happens behind it, so the graphics chip works when something moves there. Measured on an Intel UHD 630 at 1920 x 1080: 3 to 10 points more with nothing moving in the window behind, 14 with a full-screen video there.
- Windows still sleeps or hibernates when the battery is critically low, also with Awake on.
- With another power plan chosen while Awake is on, the lid does what that plan says.
- After Explorer has crashed, Windows + D hides the window that was laid on the desktop until it is laid there again.
- A window that is on top stays sharp in Focus.
- A game that draws the screen by itself shows no pin.
- Snip takes what Windows' snipping puts on the clipboard. With **Automatically copy changes** switched off in the Snipping Tool, or for a video, nothing lands on the stack.
- Windows shows its own notification after a snip, which can cover the stack in its first place for a few seconds.
- A program that makes sound and tells Windows nothing about it has a name and a volume, but no title and no keys.
- A game that draws the screen by itself, a presentation and any other full-screen program get no wheel.
