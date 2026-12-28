# Desktop tools

Focus, On top and Awake: what the wheel does when it is opened without a file. **Focus** keeps the window in use sharp and frosts everything behind it. **On top** keeps a window above the others. **Awake** keeps the screen on and the PC from going to sleep, and shows a tag while it does. It also draws the glass behind a window of Pomelo's own.

## How it works

`src/app/desktop-wheel.js` offers these tools, with **Stack** (`src/features/stack`), for the window that was in front when the wheel opened, and calls `DesktopTools`. Awake is a function the app hands in (Electron's `powerSaveBlocker`). The rest, the tag of Awake included, needs `native/bin/pomelo-desktop.exe`, which `DesktopTools` starts at the first use and stops when nothing is on any more, so nothing runs in the tray for them.

A window is named by its number and its process (`1234.56`), because Windows gives the number of a closed window to a new one.

**Focus** (`native/focus.cs`) lays one window over all screens, right behind the window in use. `native/frost.cs` draws it: Windows' own blur of what lies behind, with a thin tint, light or dark as Pomelo's theme. It never takes focus. When another window comes to the front, the frost moves behind it, and in 700 ms the old window softens in its place while the new one clears.

Windows shows a window that comes to the front before it tells other programs, so without a precaution the new one would be sharp for a moment before it is frosted. The **curtain** hides that. It is a second frost above all windows, and in front of it a live picture of the window in use (`native/mirror.cs`), at the same place and pixel for pixel the same. It is drawn when a change may come: at a press on the frost, on the taskbar or on another place where Windows lets you choose a window (`AppWindows.IsChooser`), and when Alt+Tab, Task View, Start or search opens. Windows then changes the windows behind it, and it fades away. It opens again 300 ms after the last sign when nothing changes.

A program that brings itself to the front gives no warning. Its window is clear at once, and only the old one softens. A window that has been seen sharp is never frosted on its way in.

A veil (`native/veil.cs`) lies over the taskbar. It is two windows: the tint, exactly over its place, and above it the blur, which reaches further and thins out towards its end. In this order the edge of the tint is blurred as well. A tint above the blur shows as an outline.

- A click on the frost brings the window under it to the front. With no window there, or a click on the desktop, Focus ends.
- When the window is closed or minimised, the next one gets the focus. With none left, Focus ends.
- A black tag in the middle of the upper edge says **Focus**. After 2.2 s it draws in to its icon and opens again under the pointer. A click on it ends Focus. It is not there while a window fills the screen.
- The taskbar has a veil of its own, whose blur reaches up to 60 px above it, but never over the window in use. It clears while the pointer is over it or a window fills the screen.
- With Windows' animations off everything is instant. With transparency off the frost is a plain, thicker tint.

**Awake** hangs a tag like the one of Focus at the upper edge of the main screen (`native/awake.cs`): **Awake | Screen stays on**. A click on it ends Awake. It moves aside for the tag of Focus and is not there while a program fills the screen. A laptop can still go to sleep when its lid is closed.

**On top** sets Windows' own always-on-top mark. One window has it at a time: choosing another takes it off the first, which is then an ordinary window again.

**Glass** (`native/glass.cs`) is the same blur right behind one window of Pomelo's own, inside its margin and with round corners. It follows that window when it moves, changes its size or gets another place among the windows, which Windows changes when a window over it closes, and goes when it is hidden. The tint is a thin, fixed one for each theme. The helper does not read the screen, so a page that puts text on the glass needs a plate of its own behind it. `glassOn` starts it; the event `glass` says `true` once it is drawn, and `false` when Windows' transparency is off.

A program that runs as administrator refuses **On top**; the helper says `denied` and the app shows **Can't change this window**. When Pomelo ends, also by a crash, the helper takes the mark off the window and fades the frost. For that it is started `detached`: Windows would end an ordinary child together with its parent.

## Files

| File | Role |
|---|---|
| `index.js` | `DesktopTools` |
| `desktop-tools.js` | What is on, and the client of the helper |
| `native/pomelo-desktop.cs` | The helper: its commands, On top and the clean-up at the end |
| `native/focus.cs` | Focus |
| `native/frost.cs`, `native/mirror.cs`, `native/veil.cs` | One window of blur or tint, the live picture of a window, the frost of the taskbar |
| `native/glass.cs` | The glass behind a window of Pomelo's own |
| `native/tag.cs`, `native/awake.cs` | The black tag of Focus and Awake, and when the one of Awake is there |
| `native/app-windows.cs` | Which windows belong to an app, and what it is called. The input helper uses it too |

## Contracts

`pomelo-desktop.exe` reads one command a line and ignores what it does not know. It ends when its stdin closes.

| Command | Answer |
|---|---|
| | `{"ready":true}` once, at the start |
| `focus <window> <light\|dark>` | `{"focus":"<window>"}`, and again with each window that gets the focus |
| `focus off` | `{"focus":""}`, also when Focus ends by itself or the window is not there |
| `glass <window> <margin> <radius> <light\|dark>` | `{"glass":"<window>"}` once it is drawn, `{"glass":""}` when there is none or the window was hidden |
| `glass off` | |
| `awake <on\|off>` | `{"awake":false}` when the tag is clicked |
| `top <window> <on\|off>` | `{"top":"<window>","on":true,"denied":false}`, and with `"on":false` when a window that was kept on top is closed or another takes its place |

The helper has no network code and reads nothing from the windows. The debug log gets `focus on in` with the time from the click to the frost, never the name of a program or a window.

## Testing

- `node test/unit/desktop-tools/desktop-tools.test.js`: what is on, and when the helper runs.
- `node test/unit/app/desktop-wheel.test.js`: what the wheel offers and what a click does.
- `npx electron test/integration/desktop-tools/desktop-helper.test.js`: the helper on windows of its own. It takes the focus for about 8 s, so leave the mouse alone.

A second screen, screens with different scaling and a window that runs as administrator are checked by hand.

## Known limits

- The frost shows what happens behind it, so the graphics chip works when something moves there. Measured on an Intel UHD 630 at 1920 x 1080: 3 to 10 points more with nothing moving in the window behind, 14 with a full-screen video there.
- A window that is on top stays sharp in Focus.
- A game that draws the screen by itself, a presentation and any other full-screen program get no wheel.
