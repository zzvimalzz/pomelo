# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Report it privately through GitHub:

<https://github.com/zzvimalzz/pomelo/security/advisories/new>

Include what you found, how to reproduce it, and the Pomelo version (Settings > Updates shows it). You will get an answer as soon as a maintainer can look at it, and we will credit you in the fix unless you prefer otherwise.

## What Pomelo does with your input

Knowing the design helps when judging what is and is not a vulnerability:

- **Global input hook.** `native/pomelo-input.cs` (built as `pomelo-input.exe` with `wheel-keys.cs` and `app-windows.cs`) installs a Windows low-level mouse/keyboard hook. It reports the left mouse button, the mouse position while that button is held, and the trigger key (Ctrl, Alt or Shift) and Esc while that button is held. It also reports that Ctrl or Shift was pressed twice, with the number, program and name of the window in front (**Settings > Customise > Open the wheel** turns that off). While the wheel opened that way is up, for 10 seconds at most, it holds back the arrow keys, Home, End, Enter, Space and Esc from other programs and reports those; any other key goes to its program and is reported only as "Other". It stores and logs nothing and has no network access. Those three files are the whole implementation.
- **Windows of other programs.** `native/pomelo-desktop.cs` (built as `pomelo-desktop.exe`) runs only while Focus is on, a window is kept on top, Awake or Music is on or the stack is open, and for a moment when the stack is pinned to the desktop. It lays a frosted window behind the one in use or behind the stack, and sets or clears Windows' always-on-top mark on a window you chose. On a laptop, Awake sets what closing the lid does to "Do nothing" and sleep to "Never" in your power plan; your own settings are kept in `%APPDATA%\Pomelo\lid.txt` and put back when Awake ends, at the next start after a crash, or when Pomelo is uninstalled. While you switch windows, Windows draws a live copy of the one in use for it on the screen; the helper cannot read that picture. While Music is on, Windows tells it the title, artist, cover and position of what is playing and which programs make sound, and it can press play, pause, next and previous, wind and set the volume, as the media keys and the volume mixer do. Nothing is recorded, kept or written to the log. When the player opens, and when another window comes to the front behind it, the helper looks once at the piece of the screen behind the player to choose black or white text, and keeps nothing of it. Otherwise it reads nothing from those windows. It does not run as administrator and has no network access.
- **Offline by design.** Files are converted on your machine. The conversion process, the PDF print window and Pandoc are blocked from fetching remote resources. The print window loads only pictures, fonts and style sheets, from this PC or from the network share the document is on. The only network requests Pomelo itself makes are the update check and download and the engine downloads. The check runs when you click **Check for updates** or, if you turn it on, once a day; an update is downloaded only when you ask for it; an engine is downloaded when you click **Install** or **Retry**, or after an update that changes it. Each engine archive is checked against a SHA-256 fixed in the app.
- **Helper programs.** LibreOffice, Pandoc, FFmpeg, 7-Zip, ExifTool and the Python PDF tools run as separate processes with the file you chose as input. A program or Python module lying next to a document, or in the folder Pomelo was started from, is not run. Archives are checked after extraction so they cannot write outside their target folder.

Reports about weaknesses in these areas are especially welcome.

## Supported versions

Until 1.0, only the latest release receives security fixes.
