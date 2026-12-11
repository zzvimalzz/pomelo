# Engine setup

Installs and removes the optional engines: the PDF, OCR and HEIC components, LibreOffice and Pandoc. From the Install buttons in Settings, and from the command line for the Windows installer.

## How it works

`packs.js` is the one table of what can be installed: three packs (`python`, `soffice`, `pandoc`) with their label, the engine keys they provide (`pdf`, `pdf2docx`, `ocr`, `heic`, `unlock` all come from `python`), a weight (roughly the seconds an install takes) for the installer's progress bar, and where each comes from (an archive's URL and checksum, or a winget id). `PACK` maps an engine key to its pack.

`installer.js` (`createInstaller`) installs a pack and records what it added in `manifest.json` (`manifest.js`), so uninstalling removes exactly that and never anything the user installed themselves. Different packs install at the same time; a second install of the same pack is refused. Each has its own folder under `downloads` in the engines folder, removed when it ends.

Archives are fetched by `fetch-zip.js`: the shared downloader (`#shared/node/download`, GitHub hosts only, size and SHA-256 checked) and then Windows' own `tar.exe`, run from inside the folder with relative names because it cannot open a path with characters outside the system code page.

- **python** (`python-env.js`): downloads the PDF engine pack (below), checks its size and SHA-256 against `packs.js`, unpacks it, moves its Python to `pyenv\python`, builds the environment `pyenv` from that Python, installs the pack's wheels with `pip install --no-index` (nothing comes from PyPI) and checks they import. It needs no Python, winget or administrator rights on the PC. A pack built from another `python/requirements.txt` than the one that ships is refused. A rebuild first renames the working environment to `pyenv.previous` (refused while a conversion holds it, with **The PDF components are in use**), puts it back if the install fails, and deletes it once the new one works; a `pyenv.previous` left by a rebuild that was cut off is restored at the next install. An environment an older Pomelo built from a system Python keeps working, and a Python it added with winget stays on the manifest. The OCR models come with the RapidOCR package, so nothing more is downloaded.
- **soffice** (`libreoffice.js`): `winget download` of the official MSI (hash-checked), unpacked with `msiexec /a` into `libreoffice`, then pruned of what a conversion never uses (`UNUSED`: help, other languages and their icons, clip art, templates, macros, LibreOffice's own Python), which takes it from about 1.07 GB to 580 MB. Before removing anything more, convert the same documents with and without it and compare the pages: HTML files, for one, change font without `share/template/common/internal`. Nothing is installed, so no administrator rights. The last step converts a small text file with the first private profile (`warmUp`): that builds the profile and has Windows scan LibreOffice's files during the install instead of during the first conversion. A failure there is logged and does not fail the install.
- **pandoc** (`installer.js`): downloads the official release archive pinned in `packs.js` (version, size, SHA-256) and unpacks it to `pandoc` in the engines folder. No winget and no administrator rights. A Pandoc that an older Pomelo installed with winget stays on the manifest and is uninstalled with winget.

LibreOffice is the one download still made with winget. Every winget call goes through `runWinget` (`winget.js`). When winget cannot be started at all, which is how a Windows account that has not registered the App Installer yet looks, it registers it once with `Add-AppxPackage -RegisterByFamilyName` and tries again; if that fails too, the error is "Windows Package Manager (winget) is not available on this PC".

`installer.pending(engines)` is for an update that adds an engine to a pack that is already there: when Pomelo built the PDF environment and the engines map finds PDF but not OCR, it names the missing engine so the app can install it (the install rebuilds the whole pack). An environment that is not Pomelo's, or is not there at all, gives nothing.

`cli.js` is the headless side: `--install-engines=pdf,soffice,pandoc` installs the packs at the same time, with one bar over all of them that names those still working, `--uninstall-engines` removes everything, including the right-click menu entries, `--progress-file=` keeps a small file the installer's wizard polls. The Windows installer exits with 1 when an engine it was asked to install (`/ENGINES=`) failed, and with 0 otherwise (`GetCustomSetupExitCode` in `installer/pomelo.iss`). `engine-setup.ipc.js` handles the Install button, keeps track of the installs in progress, and offers the same install as `run(key, onNote)` to the app.

## The PDF engine pack

`tools/build-engine-pack.ps1` builds `pomelo-pdf-engine-x64.zip`:

| In the zip | What it is |
|---|---|
| `python\` | The official Python 3.12 from NuGet, plus the Visual C++ runtime files its packages need and a clean Windows does not have |
| `wheels\` | Every package in `python/requirements.txt` and what they depend on |
| `requirements.txt`, `pack.json` | What it was built from |
| `LICENSES\` | The licence texts |

The script installs from the finished zip and reads a sample PDF before it writes `SHA256SUMS.txt`. A tag `pdf-engine-N` runs it in `.github/workflows/engine-pack.yml` and publishes the result as a prerelease, which the app's update check ignores.

To change a package: edit `python/requirements.txt`, update `tools/make-notices.js`, publish the next `pdf-engine-N`, and put its URL, SHA-256, size and the new `requirementsSha256` in `packs.js`. `installer.test.js` fails while the pin and the file disagree.

## Files

| File | Role |
|---|---|
| `index.js` | `createInstaller`, `parseCommandLine`, `runCommandLine`, `fileProgress`, `registerEngineSetupIpc` |
| `packs.js` | Labels, keys, weights, where each pack comes from |
| `fetch-zip.js` | Download an archive, check it, unpack it |
| `installer.js` | `install`, `uninstall`, `installed` |
| `manifest.js` | `manifest.json` |
| `python-env.js`, `libreoffice.js` | The PDF engine and LibreOffice installs (Pandoc's is in `installer.js`) |
| `winget.js` | Calling winget |
| `cli.js`, `engine-setup.ipc.js` | Command line and Settings messages |

## Contracts

- Command-line switches `--install-engines=`, `--uninstall-engines`, `--progress-file=`; exit code 0 or 1; the progress file format.
- `manifest.json`: `{ "winget": [{ "id", "name" }], "pyenv": bool, "soffice": bool }`. Older versions and the Windows uninstaller read it.
- The engines folder is `%LOCALAPPDATA%\Pomelo\engines` (`pyenv`, with its own Python in `pyenv\python`, `libreoffice`, `pandoc`, `lo-profile-N`, `manifest.json`).
- The Python packages are in `python/requirements.txt`, also read by `npm run setup:pdf` and checked against `THIRD_PARTY_NOTICES.md` by `tools/make-notices.js`.
- IPC channels: `engines:install`, `engines:progress`.

## Testing

`node test/unit/engine-setup/installer.test.js` and `cli.test.js` use a fake command runner: nothing is installed. `node test/run.js --tier=nightly` builds the Python environment for real (downloads the pack, about 160 MB). CI installs the PDF engine through `--install-engines=pdf` before the PDF tests.
