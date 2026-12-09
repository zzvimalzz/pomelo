# Settings

What the user can set, where it is kept, and the Settings window, which also holds the help for new users.

## How it works

`store.js` keeps the settings in a JSON file whose path the app hands in (`%APPDATA%\Pomelo\settings.json`): `createStore(file)` returns `get()` and `set(patch)`. Missing keys get the defaults, and `set` writes the file at once. There is no Electron in it.

`settings.window.js` opens one fixed window, 880 x 600, narrower or shorter on a primary work area that cannot hold it (24 px less than the work area; the page scrolls inside). Below 770 px the Help animation shrinks to .75, below 650 px to .6, and the steps under it wrap (`help.css`); `settings-shot` checks every section, and every Help answer, at 640 px. Its title bar is part of the page (`titleBarStyle: 'hidden'` with `titleBarOverlay`): the page draws the logo and the search box, and Windows draws the minimise and close buttons over the right-hand end in colours that follow the theme (`setTitleBarOverlay`, called again when the theme changes). `open(asset, target)` takes an optional `{ page, check }`: a new window opens on that section (through the page's query string), an open window is sent `settings:go` (after it has finished loading, and the page keeps the target until it has its state). `check: true` also starts an update check. The tray's "How Pomelo works" and "Check for updates" use it, so does the first start (which opens on Help) and the toast that announces an update (which opens on Updates).

`settings.ipc.js` answers the Settings page and refuses any other (`allowed(sender)`, through `fromWindow` in `src/shared/electron/ipc.js`; the engine install, the uninstaller and the update buttons check the same way): `settings:get` returns the stored settings together with the state other features own (engines, an install in progress, the version, an update that was found, whether this start followed an update), which the app supplies through `getState()`; `settings:set` stores a patch and calls `onChange(patch)` so the app can apply it; `settings:samples` gives the three sample files of the Help animation with the formats each can become (from the app, through `describe(name)`); `settings:history` gives the releases of the release history (the app supplies `history()`; it reads the changelog through the updates feature); `settings:website` opens `https://pomelo.swymble.com` (the address is fixed in the main process). The app sends `settings:changed` when the tray changed a setting, so an open window follows.

The `theme` setting (`system`, `light` or `dark`) is applied in `src/app/main.js` through `nativeTheme.themeSource`, so every page switches through its `prefers-color-scheme` rules. An unknown value falls back to `system`.

## The page

`ui/settings.js` builds everything from one list, `SECTIONS`: each entry has an id, a sidebar label, an icon, a group, a title and a `render` function. The sidebar, the page, the search box and the navigation need nothing else, so a new section is one entry. The sections are General, Appearance, Engines and Updates (group Settings), How Pomelo works (Help), and Diagnostics and About (Advanced). The search box in the title bar filters the rows and questions of every section; Ctrl+F focuses it and Esc clears it.

The Updates section has the version row and the automatic-check switch, then a release history: one folding card per release, newest first and open, marked Installed for the running version, with what changed grouped as Added, Changed, Fixed and so on, each change one line (its headline, with no detail under it; the detail stays in `CHANGELOG.md`). A release of more than 12 changes shows the first 10 and a **Read more…** button, which opens every change in a modal `<dialog>` kept inside the card (so the search still finds them): a header with the version, a scroll pane and a Close button. Esc, Close or a click outside closes it and the focus goes back to the button. The pane uses the shared `slimbar` scroll bar from `controls.css` (a 10 px bar with a thumb and no arrow buttons, also used by the PDF window's lists); it resets `scrollbar-color`, which the page's own scrolling area sets and passes down, because while that applies the browser ignores the bar's rules. The headline is escaped before the few things it uses (code, bold, links reduced to their words) are drawn. The search box finds items inside releases too.

Pages are built once and stay in the document. A change to a setting updates what shows it in place (`sync`), so a switch keeps the focus; only the Engines and Updates sections are drawn again when their state changes. Text that comes from outside (an update message, a folder name, an install error) goes through `esc` before it enters a template.

The Engines section gives **Ready**, **Install** and **Retry** the same size, with a centred label; Install and Retry are filled buttons. Long install errors wrap beside the button without squeezing it.

The Help page (`ui/help.js`, `ui/help.css`) shows an animation of the gesture and seven questions. The animation is built from the same code the real wheel uses (`ui-shared/wheel-shapes.js`, `wheel-glyphs.js`, `wheel-icons.js`) with the formats of this PC, so what it shows is what the wheel would show. Every ten-second loop it moves on to the next sample file. The three steps under it come from `STEPS` in `help.js`, which `window.pomeloHelp.steps` also gives to the General page, so both say the same thing. The motion is CSS only: one loop in `help.css` where every animation has the same length so they cannot drift apart, and only `opacity`, `translate`, `scale`, `rotate` and the ring's `stroke-dashoffset` change. To change the timeline, keep every animation at `10s` and make the last keyframe of each equal its first, or the loop will jump. With reduced motion in Windows the animation stops on a still picture of the open wheel. Each question has a Q badge and a bold title, and its answer sits on its own tinted panel with an A badge; only one is open at a time. Three answers have a picture drawn in HTML and CSS (the original next to its converted file, the two right-click menus, and the tray with its pop-up), so they follow the theme and stay sharp at any scale.

## Files

| File | Role |
|---|---|
| `index.js` | `createStore`, `openSettingsWindow`, `getSettingsWindow`, `registerSettingsIpc` |
| `store.js` | Defaults and the JSON file |
| `settings.window.js`, `settings.ipc.js` | The window and its messages |
| `ui/` | `settings.html`, `settings.css`, `settings.js` (sections, search, state), `help.js`, `help.css` (the Help page), `preload.js`, `logo.png` |

## Contracts

- The keys of `settings.json`: `enabled`, `outputDir`, `openAtLogin`, `advanced`, `theme`, `autoUpdate`, `lastUpdateCheck`, `updateNotified`, `pdfView`, `pdfRecent`, `imageView`. `advanced` is no longer used by the page and stays so the file keeps its shape. `pdfView` is the PDF workspace's own: its window place, the side of the dock and the view it was left in (`features/pdf-workspace/README.md` lists the fields); the Settings page cannot set it. `pdfRecent` is the last ten PDFs the workspace opened, newest first; the Settings page does not show or set it. `imageView` is the image editor's: its window place, whether its panel is open and which panel sections are open (`features/image-editor/README.md`); the Settings page cannot set it.
- IPC channels: `settings:get`, `settings:set`, `settings:choose-output`, `settings:samples`, `settings:history`, `settings:website`, `app:copy`, `app:open-logs` (page to main), `settings:go`, `settings:changed` (main to page).
- The **Save conversions to** dropdown is drawn by the page, not a native `<select>`, so it matches the rest of the window and uses its font; it works with the mouse and with the arrow keys, Home, End, Enter, Space and Esc. It shows Default, the folder in use when there is one, and Choose folder (never more than three; a new folder replaces the old one). `outputDir` is the folder conversions are saved to, `''` for next to the original. It is only stored from the folder dialog behind `settings:choose-output`; `settings:set` drops it unless it is `''`, which clears it.
- `settings:set` keeps only `enabled`, `openAtLogin` and `autoUpdate` (booleans), `theme` (`system`, `light` or `dark`) and `outputDir` (only `''`). Anything else in the patch, including the update checker's keys, is dropped.
- The page keeps the strict Content-Security-Policy, so nothing in it uses an inline style attribute; values that vary (the engine meter) are set through the DOM.
- Class names the wheel's shared styles use (`seg`, `gl`, `label`, `sub`, `plate`, `disc`, `badge`, `picon`) are not used for anything else on these pages.

## Testing

`npx electron test/ui/settings-shot.js` drives the real window with fake state: every section in both themes, search, the dropdown, engines, update states, the release history, uninstall, opening on a section, and the Help page (the animation at fixed moments of its loop by pausing it, the questions and the pictures, reduced motion). It saves screenshots to `test/shots/` (about 2 minutes).
