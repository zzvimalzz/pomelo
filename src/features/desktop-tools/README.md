# Desktop tools

Focus, On top and Awake: what the wheel does when it is opened without a file. **Focus** keeps the window in use sharp and frosts everything behind it. **On top** keeps a window above the others. **Awake** keeps the screen on and the PC from going to sleep.

## How it works

`src/app/desktop-wheel.js` offers the three tools for the window that was in front when the wheel opened, and calls `DesktopTools`. Awake is a function the app hands in (Electron's `powerSaveBlocker`). Focus and On top need `native/bin/pomelo-desktop.exe`, which `DesktopTools` starts at the first use and stops when Focus is off and no window is kept on top, so nothing runs in the tray for them.

A window is named by its number and its process (`1234.56`), because Windows gives the number of a closed window to a new one.

**Focus** (`native/focus.cs`) lays one window over all screens, right behind the window in use. `native/frost.cs` draws it: Windows' own blur of what lies behind, with a thin tint, light or dark as Pomelo's theme. It never takes focus. When another window comes to the front, the frost moves behind it with a hole where the old window is, and grows over that hole in 700 ms while a veil over the new window fades out with the same curve: one softens as the other clears. The grown frost is the same picture as the whole one, so nothing jumps at the end. A switch during that time goes on from what is on the screen.

The hole is drawn before the frost moves (`Frost.WhenDrawn`), because Windows moves a window one frame before it shows what was drawn in it.

A veil (`native/veil.cs`) is two windows: the tint, exactly over its place, and above it the blur, which reaches further and thins out towards its end. In this order the edge of the tint is blurred as well. A tint above the blur shows as an outline.

- A click on the frost brings the window under it to the front. With no window there, or a click on the desktop, Focus ends.
- When the window is closed or minimised, the next one gets the focus. With none left, Focus ends.
- A black tag in the middle of the upper edge says **Focus**. After 2.2 s it draws in to its icon and opens again under the pointer. A click on it ends Focus. It is not there while a window fills the screen.
- The taskbar has a veil of its own, whose blur reaches up to 60 px above it, but never over the window in use. It clears while the pointer is over it or a window fills the screen.
- With Windows' animations off everything is instant. With transparency off the frost is a plain, thicker tint.

**On top** (`native/on-top.cs`) sets Windows' own always-on-top mark. When one of these windows is clicked, the smaller ones are put above it again, so a large one never hides a small one. Each has a tag at its upper edge, above the window or, without room there, inside it; a click on the tag lets go of the window. The tag is away while the window moves.

A program that runs as administrator refuses it; the helper says `denied` and the app shows **Can't change this window**. When Pomelo ends, also by a crash, the helper takes the mark off every window it set it on and fades the frost. For that it is started `detached`: Windows would end an ordinary child together with its parent.

## Files

| File | Role |
|---|---|
| `index.js` | `DesktopTools` |
| `desktop-tools.js` | What is on, and the client of the helper |
| `native/pomelo-desktop.cs` | The helper: its commands and the clean-up at the end |
| `native/focus.cs`, `native/on-top.cs` | Focus and On top |
| `native/veil.cs`, `native/frost.cs` | The frost of one place, and one window of blur or tint |
| `native/tag.cs` | The black tag |
| `native/win-event.cs` | What Windows tells about windows that move or come to the front |
| `native/app-windows.cs` | Which windows belong to an app, and what it is called. The input helper uses it too |

## Contracts

`pomelo-desktop.exe` reads one command a line and ignores what it does not know. It ends when its stdin closes.

| Command | Answer |
|---|---|
| | `{"ready":true}` once, at the start |
| `focus <window> <light\|dark>` | `{"focus":"<window>"}`, and again with each window that gets the focus |
| `focus off` | `{"focus":""}`, also when Focus ends by itself or the window is not there |
| `top <window> <on\|off>` | `{"top":"<window>","on":true,"denied":false}`, and with `"on":false` when a window that was kept on top is closed or let go by its tag |

The helper has no network code and reads nothing from the windows. The debug log gets `focus on in` with the time from the click to the frost, never the name of a program or a window.

## Testing

- `node test/unit/desktop-tools/desktop-tools.test.js`: what is on, and when the helper runs.
- `node test/unit/app/desktop-wheel.test.js`: what the wheel offers and what a click does.
- `npx electron test/integration/desktop-tools/desktop-helper.test.js`: the helper on windows of its own. It takes the focus for about 8 s, so leave the mouse alone.

A second screen, screens with different scaling and a window that runs as administrator are checked by hand.

## Known limits

- The frost shows what happens behind it, so the graphics chip works when something moves there. Measured on an Intel UHD 630 at 1920 x 1080: 3 to 10 points more with nothing moving in the window behind, 14 with a full-screen video there.
- Windows shows a window that comes to the front before it tells the helper. That window can be seen clear for one or two frames before its veil is there.
- A window that is on top stays sharp in Focus.
- A game that draws the screen by itself, a presentation and any other full-screen program get no wheel.
