# Updates

Looks for a newer version of Pomelo, and installs it from inside the app when the user presses the button, with a small window ("Pomelo Downloader") that shows the progress. Nothing here runs unless the user clicks "Check for updates" or has switched on "Check automatically" (off by default); Pomelo makes no other network request of its own.

## How it works

1. **Check** (`check.js`). `check({ current })` asks the release feed: GitHub `releases/latest` for the repository in `package.json` (`pomelo.updateRepo`), or the JSON feed in `pomelo.updateFeed`. It returns `{ state: 'unconfigured' | 'uptodate' | 'available' | 'error', ... }`. For a GitHub release it picks `Pomelo-Update-x64.exe` (the app without the engine packs) when the release has it, else the first `setup...exe` (the full installer, which is also what 0.2.0 and a release without an update file get), and that asset's own published SHA-256 `digest` and size. The update file has no "setup" in its name, so 0.2.0's updater never takes it. No Electron here: the fetch function and the running version are arguments.
2. **Automatic check** (`auto-check.js`). `AutoUpdate` schedules a check shortly after start and then once a day, retries after two hours when offline, and tells the app once per version. One check is planned at a time: switching the setting off and on plans it anew. It only tells; it never downloads. The app turns that into a toast ("Update your Pomelo to v...") that opens Settings when clicked, where the Download button is showing.
3. **Install** (`install.js`, started from `updates.ipc.js`). Pressing the button starts the download and then opens the Downloader window (in that order, because making a window can take seconds on a slow PC; the log says `update: window shown after`), unless a conversion, an engine install, another helper program, or a change to a PDF or a save of a picture is still running (`busy`, which says **Wait for conversions, installs and changes in progress to finish, then try again**) or something open has unsaved changes (`unsaved`): then Settings says **Save or close files with unsaved changes, then try again**, and **Try again** starts the download again in one press. In Settings the **Downloading** button fills from the left as the file arrives; `paintUpdate` in `settings/ui/settings.js` changes that one button in place rather than redrawing it, so the CSS transitions can glide. Once the file is in, both checks run again and the app closes the PDF and picture windows (`closeEditors`), each only if nothing in it has changes; the installer starts only once both are gone, so nothing can be edited while Pomelo hands over. `download` fetches the installer with the shared downloader (`src/shared/node/download.js`), which follows redirects by hand so every hop is checked against `url-policy.js` (https, GitHub's hosts or the feed's own host), and throws the file away unless its size and SHA-256 match; Cancel stops it. `launch` runs the installer with `/SILENT /SUPPRESSMSGBOXES /NORESTART /TASKS=` (no questions, but the installer's own progress window, because Pomelo has quit by then and copying the files can take a couple of minutes on a slow PC) and starts Pomelo again with `--updated=<version>`, never with `--hidden`. The installer's log is `%TEMP%\pomelo-update.log`. A release without a published checksum is not installed from here; the browser download page opens instead.
4. **Hand-over.** Windows cannot replace a running program, so Pomelo exits about a second and a half after saying "Installing". It passes its process id as `/WAITPID`, and the installer waits for that process to end before it looks for a running copy to stop. The command runs under `cmd` (which has to outlive Pomelo), so it must not contain a console program: Windows opens a visible window for each one.
5. **Release history** (`changelog.js`). `readChangelog(file)` reads the `CHANGELOG.md` that ships with the app (`tools/package.js` leaves it in) and returns `[{ version, date, sections: [{ name, items: [headline] }] }]`, newest first, for the history under Updates in Settings. It follows the layout of the changelog (`## [x.y.z] - DD-MM-YYYY`, `### Added`, `- **Headline.** detail`) and keeps only each item's headline, the bold lead (an item without one gives its first sentence). The detail stays in the changelog for developers. It leaves out Unreleased and the `### Internal` section, drops a release that has nothing else, and gives an empty list when the file is missing. Nothing is fetched: a new release's notes appear because its installer carries the changelog. Nothing is written twice: put a bold headline on every item, in words a user understands, and file developer-only changes under `### Internal`. `test/unit/updates/changelog.test.js` reads the real file and fails when an item has no bold headline or the reader can no longer follow the layout.
6. **After** (`post-update.js`). A start with `--updated` says whether the new version is the one that was wanted and deletes the downloaded installer. When it landed, the engine packs Pomelo installed that are not the ones this version pins (`createInstaller().pending`, see `engine-setup`) are downloaded again in the Downloader window, which closes itself when they are in; if one fails, the update stays and Settings offers **Retry**. Then a toast says "Pomelo is now on version ...". `main.js` opens Settings on the Updates page for a start that followed an update, which is also where the page says Pomelo has just been updated. Only packs Pomelo installed are touched, and only after an update the user started; an engine that was never installed, or was removed, is not added.

## Files

| File | Role |
|---|---|
| `index.js` | `check`, `readChangelog`, `AutoUpdate`, `cleanup`, `reportUpdate`, `registerUpdatesIpc` |
| `check.js` | The release check, version comparison, `openDownload` |
| `auto-check.js` | The scheduler |
| `changelog.js` | `parseChangelog`, `readChangelog`: the changelog as releases |
| `install.js` | Download, verify, launch |
| `downloader.window.js` | The Pomelo Downloader window |
| `ui/` | The Downloader's page: `downloader.html`, `downloader.css`, `downloader.js`, `preload.js` |
| `url-policy.js` | `allowedUrl` |
| `post-update.js` | After the restart: update engines, then the notice |
| `updates.ipc.js` | The update buttons of Settings and the Downloader |

## Contracts

- The silent-install command line in `installCommand` (including `/WAITPID`, which `installer/pomelo.iss` reads), and the release asset names `Pomelo-Setup-x64.exe` (any `setup...exe` is accepted) and `Pomelo-Update-x64.exe`. Neither name may match the other's rule: 0.2.0 takes the first asset with "setup" in its name.
- GitHub `releases/latest`, the asset `digest`, and `POMELO_UPDATE_FEED` (tests only: a local feed, plain http allowed to that host).
- `--updated[=version]`.
- IPC channels: `updates:check`, `updates:download`, `updates:install`, `updates:cancel`, `updates:close`, `updates:ready`; `updates:progress` and `updates:found` go to Settings, `updates:state` to the Downloader.

## Known limits

`compareVersions` ranks a pre-release equal to its release (`1.0.0-beta.1` equals `1.0.0`). The test records it as the current behaviour.

## Testing

`node test/unit/updates/check.test.js`, `auto-check.test.js`, `install.test.js` and `post-update.test.js` (local servers and fakes, about a second together); `npx electron test/ui/downloader-shot.js` opens the real Downloader window in every state and saves screenshots (about 15 s). The in-place update itself, with the installer waiting for Pomelo to exit, is exercised only by CI's installer test and by hand.
