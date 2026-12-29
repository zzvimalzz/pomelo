# Desktop tools

Focus, On top and Awake: what the wheel does when it is opened without a file. **Focus** keeps the window in use sharp and frosts everything behind it. **On top** keeps a window above the others. **Awake** keeps the screen on and the PC running, also with the lid of a laptop closed, and shows a tag while it does. For Pomelo's own windows it also draws the glass, says what is playing and lays one on the desktop.

## How it works

`src/app/desktop-wheel.js` offers these tools, with **Stack** (`src/features/stack`) and **Music** (`src/features/player`), for the window that was in front when the wheel opened, and calls `DesktopTools`. Awake is a function the app hands in (Electron's `powerSaveBlocker`). The rest, the tag of Awake included, needs `native/bin/pomelo-desktop.exe`, which `DesktopTools` starts at the first use and stops when nothing is on any more, so nothing runs in the tray for them.

A window is named by its number and its process (`1234.56`), because Windows gives the number of a closed window to a new one.

**Focus** (`native/focus.cs`) lays one window over all screens, right behind the window in use. `native/frost.cs` draws it: Windows' own blur of what lies behind, with a thin tint, light or dark as Pomelo's theme. It never takes focus. When another window comes to the front, the frost moves behind it, and in 700 ms the old window softens in its place while the new one clears.

Windows shows a window that comes to the front before it tells other programs, so without a precaution the new one would be sharp for a moment before it is frosted. The **curtain** hides that. It is a second frost above all windows, and in front of it a live picture of the window in use (`native/mirror.cs`), at the same place and pixel for pixel the same. It is drawn when a change may come: at a press on the frost, on the taskbar or on another place where Windows lets you choose a window (`AppWindows.IsChooser`), and when Alt+Tab, Task View, Start or search opens. Windows then changes the windows behind it, and it fades away. It opens again 300 ms after the last sign when nothing changes.

A program that brings itself to the front gives no warning. Its window is clear at once, and only the old one softens. A window that has been seen sharp is never frosted on its way in.

A veil (`native/veil.cs`) lies over the taskbar. It is two windows: the tint, exactly over its place, and above it the blur, which reaches further and thins out towards its end. In this order the edge of the tint is blurred as well. A tint above the blur shows as an outline.

- A click on the frost brings the window under it to the front. With no window there, or a click on the desktop, Focus ends.
- When the window is closed or minimised, the next one gets the focus. With none left, Focus ends.
- The tag at the upper edge of the screen says **Focus**. It is not there while a window fills the screen.
- The taskbar has a veil of its own, whose blur reaches up to 60 px above it, but never over the window in use. It clears while the pointer is over it or a window fills the screen.
- With Windows' animations off everything is instant. With transparency off the frost is a plain, thicker tint.

**Awake** (`native/awake.cs`) says in the same tag: **Awake | You can close the lid** on a laptop, **Awake | Screen stays on** elsewhere. The tag hangs at the main screen, or with Focus at the screen of the window in use. It is not there while a program fills the screen.

**The tag** (`native/tag.cs`) is one black window in the middle of the upper edge for both tools. Each part (`native/tag-part.cs`) shows its words for 2.2 s, draws in to its icon and opens again under the pointer, and a click on it ends that tool. With both on, the icon of Focus is left of the middle and the one of Awake right of it, and each opens outwards, so that no icon moves away from the pointer. While a part comes or goes a click does nothing: the other one is about to move under the pointer.

Closing a lid ends every request to stay awake, so on a laptop the helper changes Windows' own settings (`native/lid.cs`): **When I close the lid** to **Do nothing**, and sleep after a time to **Never**, plugged in and on battery. It writes the user's values to a file before it changes them and puts them back when Awake ends, Pomelo quits or the user signs out. After a crash or a power cut the file is still there: `restoreLid` starts the helper for it at the next start of Pomelo, and the uninstaller does the same before it deletes the file. A value the user has changed in the meantime is left alone. An ordinary account may change these settings. Where a company's policy forbids it, the tag says **Screen stays on**.

**On top** sets Windows' own always-on-top mark. One window has it at a time: choosing another takes it off the first, which is then an ordinary window again.

**Glass** (`native/glass.cs`) is the same blur right behind a window of Pomelo's own, at a given distance from its sides and with round corners. Each window can have one. It follows that window when it moves, changes its size or gets another place among the windows, which Windows changes when a window over it closes, and goes when it is hidden. `glassOn` starts it; the event `glass` says `on: true` once it is drawn, and `false` when Windows' transparency is off.

There are two kinds. The first has a thin, fixed tint for each theme, so a page that puts text on it needs a plate of its own behind the text. The second grows out of its left or right side and fits what is behind it, so that text can stand on it directly. For that `native/tone.cs` looks once at the piece of the screen under the glass, takes black or white ink, whichever needs less tint over the darkest and the lightest place there, and gives the glass only that much tint, 20 to 70 %. Pomelo's own black (`#0e0e11`) is not counted. When another window comes to the front it looks again, now at the strip around the glass, because the glass itself hides the rest. Nothing of the picture is kept.

**What is playing** (`native/media.cs`) is every program that Windows' own media keys could control, each a `Player` (`native/player.cs`) with a number: title, artist, cover, position and which keys the program takes. Windows tells the helper of every change, so it never asks. A program that only makes sound tells Windows nothing. `native/sounds.cs` finds it in the volume mixer, and it counts after 3 s of sound, so that a notification is not taken for a player. The mixer also gives the volume of the program and how loud it is, 20 times a second and only for the player that `media loud` names. No sound is recorded.

**The desktop.** `layOnDesktop` puts one of Pomelo's own windows under all others and makes the window of the desktop its owner. Without that owner Windows + D would hide it. The helper is needed for a moment only, because the owner stays when it ends.

A program that runs as administrator refuses **On top**; the helper says `denied` and the app shows **Can't change this window**. When Pomelo ends, also by a crash, the helper takes the mark off the window and fades the frost. For that it is started `detached`: Windows would end an ordinary child together with its parent.

## Files

| File | Role |
|---|---|
| `index.js` | `DesktopTools` |
| `desktop-tools.js` | What is on, and the client of the helper |
| `native/pomelo-desktop.cs` | The helper: its commands, On top and the clean-up at the end |
| `native/focus.cs` | Focus |
| `native/frost.cs`, `native/mirror.cs`, `native/veil.cs` | One window of blur or tint, the live picture of a window, the frost of the taskbar |
| `native/glass.cs`, `native/tone.cs` | The glass behind a window of Pomelo's own, and the ink and tint that fit what is behind it |
| `native/media.cs`, `native/player.cs`, `native/sounds.cs` | Everything that plays, one player with its song and keys, the programs that make sound and their volume |
| `native/awake.cs` | Awake: the lid, and when its part of the tag is there |
| `native/tag.cs`, `native/tag-part.cs` | The black tag, and what one tool shows in it |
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
| `glass <window> <left> <top> <right> <bottom> <radius> <light\|dark>` | `{"glass":"<window>","on":true,"ink":"<light\|dark>"}` once it is drawn, `"on":false` when there is none or the window was hidden. The first four numbers are its distance from the sides of the window |
| `glass <window> <left> <top> <right> <bottom> <radius> <left\|right> <covered>` | The same. It grows out of that side, where `covered` pixels are under something else, and says its ink again when that changes |
| `glass <window> off` | |
| `media <on\|off>` | After `on`, and with every change: `{"media":[{"id","app","exe","only":false,"volume","muted","playing","title","artist","at","length","previous","next","seek"}]}`, one for each player, with `"only":true` and without the song for a program that only makes sound. `{"cover":{"id","picture":"<base64>"}}` with a new cover, empty when there is none or it is over 1 MB. `{"full":[[x,y]]}` with the middle of each screen that a program fills, in physical pixels |
| `media <play\|previous\|next> <id>`, `media seek <id> <seconds>`, `media volume <id> <0 to 100>`, `media mute <id> <0\|1>` | |
| `media loud <id>` | `{"loud":<0 to 1>}`, up to 20 times a second, until `media loud 0` |
| `awake <on\|off>` | `{"lid":<true\|false>}` after `on`: whether the lid can be closed. `{"awake":false}` when the tag is clicked |
| `desktop <window> <on\|off>` | `{"desktop":"<window>"}` once it lies there or is picked up |
| `top <window> <on\|off>` | `{"top":"<window>","on":true,"denied":false}`, and with `"on":false` when a window that was kept on top is closed or another takes its place |

The helper has no network code. It reads the screen only for the ink of the glass. The debug log gets `focus on in` with the time from the click to the frost, never the name of a program, a window or a song.

## Testing

- `node test/unit/desktop-tools/desktop-tools.test.js`: what is on, and when the helper runs.
- `node test/integration/desktop-tools/lid.test.js`: the real power settings. It changes them, so it runs only on GitHub and prints `skip` elsewhere.
- `node test/unit/app/desktop-wheel.test.js`: what the wheel offers and what a click does.
- `npx electron test/integration/desktop-tools/desktop-helper.test.js`: the helper on windows and a sound of its own, which is too low to hear. It takes the focus for about 10 s, so leave the mouse alone.

A lid that is really closed, a second screen, screens with different scaling and a window that runs as administrator are checked by hand.

## Known limits

- The frost shows what happens behind it, so the graphics chip works when something moves there. Measured on an Intel UHD 630 at 1920 x 1080: 3 to 10 points more with nothing moving in the window behind, 14 with a full-screen video there.
- Windows still sleeps or hibernates when the battery is critically low, also with Awake on.
- With another power plan chosen while Awake is on, the lid does what that plan says.
- After Explorer has crashed, Windows + D hides the window that was laid on the desktop until it is laid there again.
- A window that is on top stays sharp in Focus.
- The ink of the glass does not follow a window that is only moved or scrolled behind it.
- A program that makes sound and tells Windows nothing about it has a name and a volume, but no title and no keys.
- A game that draws the screen by itself, a presentation and any other full-screen program get no wheel.
