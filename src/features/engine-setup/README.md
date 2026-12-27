# Engine setup

Installs and removes the optional engines: the PDF, OCR and HEIC components, LibreOffice, Pandoc and background removal. From the Install buttons in Settings, and from the command line for the Windows installer.

## How it works

`packs.js` is the one table of what can be installed: four packs (`python`, `soffice`, `pandoc`, `cutout`) with their label, the engine keys they provide (`pdf`, `pdf2docx`, `ocr`, `heic`, `unlock` all come from `python`), a weight (roughly the seconds an install takes) for the installer's progress bar, and where each comes from (`zip`: an archive's URL, size and checksum), the folder it is unpacked to, the program file that says a copy is there, and its key in `manifest.json`. `needs` names an engine of another pack that a pack cannot work without. `PACK` maps an engine key to its pack.

`installer.js` (`createInstaller`) installs a pack and records what it added in `manifest.json` (`manifest.js`), so uninstalling removes exactly that and never anything the user installed themselves. A pack is current when its private copy is there and the checksum recorded for it equals the one in `packs.js`: `install` leaves a current pack that works alone and reports it done, without downloading anything. Different packs install at the same time; a second install of the same pack is refused. A pack whose `needs` is missing installs that first, or waits for it when it is already being installed, under one progress bar. Each has its own folder under `downloads` in the engines folder, removed when it ends.

Archives are fetched by `fetch-zip.js`: the shared downloader (`#shared/node/download`, GitHub hosts only, size and SHA-256 checked) and then Windows' own `tar.exe`, run from inside the folder with relative names because it cannot open a path with characters outside the system code page. With `--engines-from=<folder>` the archive is copied from that folder instead, under the file name at the end of its URL, and checked the same way; a missing or damaged one fails the install and nothing is downloaded.

All of them replace their folder through `replace-folder.js`. The copy in place is set aside as `<folder>.previous` (refused with the pack's in-use message while a conversion holds it) and put back if the install fails. Renaming it to `<folder>.discard` commits the new copy; only then is the checksum recorded and the old copy deleted. A `.previous` found at the next install means the last one was cut off, so it replaces whatever is in the folder.

- **python** (`python-env.js`): downloads the PDF engine pack (below), checks its size and SHA-256 against `packs.js`, unpacks it, moves its Python to `pyenv\python`, builds the environment `pyenv` from that Python, installs the pack's wheels with `pip install --no-index` (nothing comes from PyPI) and checks they import. It needs no Python, winget or administrator rights on the PC. A pack built from another `python/requirements.txt` than the one that ships is refused. The environment is built where it stays, because a venv holds absolute paths and cannot be moved. An environment an older Pomelo built from a system Python keeps working, and a Python it added with winget stays on the manifest. The OCR models come with the RapidOCR package, so nothing more is downloaded.
- **soffice** (`libreoffice.js`): downloads the LibreOffice pack (below) pinned in `packs.js`, unpacks it to `libreoffice` in the engines folder and converts a small text file with the first private profile (`warmUp`): that builds the profile and has Windows scan LibreOffice's files during the install instead of during the first conversion. A failure there is logged and does not fail the install. Nothing is installed, so no administrator rights and no winget. The download must hold `program\soffice.exe`, or it is refused.
- **pandoc** (`installer.js`): downloads the official release archive pinned in `packs.js` (version, size, SHA-256) and unpacks it to `pandoc` in the engines folder. No winget and no administrator rights. A Pandoc or Python that an older Pomelo installed with winget stays on the manifest and is uninstalled with winget; nothing is installed with winget any more.
- **cutout** (`installer.js`): downloads the background removal pack (below) and unpacks it to `cutout`, like Pandoc. It is a model, not a program: it runs on the Python of the `python` pack, which it needs.

`installer.pending()` lists the packs to fetch again after an update: those Pomelo set up that are not current. A 0.2.0 install recorded no checksums, so its `pyenv` and `soffice` flags, and a `pandoc` folder, count. A pack that was never installed, or that has since been removed, is not listed. The app installs the listed packs on the first start after an in-app update (`updates/post-update.js`), and Settings shows **Retry** for their engines until they are current. Nothing is downloaded on an ordinary start.

`cli.js` is the headless side: `--install-engines=pdf,soffice,pandoc,cutout` installs the packs at the same time, one that needs another after it, with one bar over all of them that names those still working, `--uninstall-engines` removes everything, including the right-click menu entries, `--progress-file=` keeps a small file the installer's wizard polls, `--engines-from=` takes the archives from a folder (see above). `Pomelo-Setup-x64.exe` carries the four archives and, after copying the app, runs `--install-engines=pdf,soffice,pandoc,cutout --engines-from=<its temporary folder>` (or the subset `/ENGINES=` names); `Pomelo-Update-x64.exe` carries none and runs no engine step. A current pack takes no share of the bar. The Windows installer exits with 1 when an engine it set out to install failed, and with 0 otherwise (`GetCustomSetupExitCode` in `installer/pomelo.iss`). `engine-setup.ipc.js` handles the Install button, keeps track of the installs in progress with the latest note and figure of each pack (`getInstalling().progress` has them per engine key, for the bars in Settings), and offers the same install as `run(key, onNote)` to the app.

## The PDF engine pack

`tools/build-engine-pack.ps1` builds `pomelo-pdf-engine-x64.zip`:

| In the zip | What it is |
|---|---|
| `python\` | The official Python 3.12 from NuGet, plus the Visual C++ runtime files its packages need and a clean Windows does not have |
| `wheels\` | Every package in `python/requirements.txt` and what they depend on |
| `requirements.txt`, `pack.json` | What it was built from |
| `LICENSES\` | The licence texts |

The script installs from the finished zip and reads a sample PDF before it writes `SHA256SUMS.txt`. A tag `pdf-engine-N` runs it in `.github/workflows/engine-pack.yml` and publishes the result as a prerelease, which the app's update check ignores.

To change a package: edit `python/requirements.txt`, make `tools/requirements.lock` again with the `uv` command at its top (it keeps the versions already in the file; `--upgrade-package <name>` moves one), update `tools/make-notices.js`, publish the next `pdf-engine-N`, and put its URL, SHA-256, size and the new `requirementsSha256` in `packs.js`. `installer.test.js` fails while the pin and the file disagree.

## The LibreOffice pack

`tools/build-libreoffice-pack.ps1` builds `pomelo-libreoffice-x64.zip` from the official MSI, pinned by version and SHA-256 in the script, and unpacks it with `msiexec /a` (no installation). It then removes what a conversion never uses (`$unused` in the script: help, other languages and their icons, clip art, templates, macros, LibreOffice's own Python), which takes it from about 1.1 GB to 580 MB, and copies the Visual C++ runtime from `System64` next to `soffice.exe`. Before removing anything more, convert the same documents with and without it and compare the pages: HTML files, for one, change font without `share/template/common/internal`.

| In the zip | What it is |
|---|---|
| `program\`, `share\`, `presets\`, `Fonts\`, `System\`, `System64\` | The pruned LibreOffice, as it is installed to `libreoffice` |
| `LICENSE.html`, `license.txt`, `NOTICE`, `CREDITS.fodt` | LibreOffice's own licence texts |
| `LICENSES\` | The note on the Visual C++ runtime and where LibreOffice's source is |

The script unpacks the finished zip and converts a sample HTML file before it writes `SHA256SUMS.txt`. A tag `libreoffice-engine-N` runs it in `.github/workflows/engine-pack.yml` as a prerelease. To change the version: edit `$version` and `$msiSha256` in the script (the addresses follow `$version`), publish the next tag, and put the URL, SHA-256 and size in `packs.js`.

## The background removal pack

`tools/build-cut-out-pack.py` builds `pomelo-cut-out.zip` from the published ONNX file of BiRefNet_lite, pinned by address and SHA-256 in the script. As published the model needs 6 GB of memory. The script puts ONNX Runtime's own deformable convolution in place of the exported one, works constants out in advance and stores the weights in half precision: 1.5 GB of memory, 101 MB on the disk, and a mask that differs by at most 0.001.

| In the zip | What it is |
|---|---|
| `model.onnx` | The model |
| `LICENSE.txt`, `NOTICE.txt` | Its MIT licence, and where it comes from and what was changed |

The script compares the masks of both models before it writes `SHA256SUMS.txt`, which takes 7 GB of free memory. A tag `cut-out-engine-N` runs it in `.github/workflows/engine-pack.yml` as a prerelease. To change the model: edit the script and `python/cut_out.py`, publish the next tag, and put the URL, SHA-256 and size in `packs.js`. When running from source, `vendor/cutout/model.onnx` is used as well.

## Files

| File | Role |
|---|---|
| `index.js` | `createInstaller`, `parseCommandLine`, `runCommandLine`, `fileProgress`, `registerEngineSetupIpc` |
| `packs.js` | Labels, keys, weights, where each pack comes from |
| `fetch-zip.js` | Download an archive, check it, unpack it |
| `installer.js` | `install`, `uninstall`, `installed`, `pending`, `current` |
| `replace-folder.js` | Swap a pack's folder, and put the old copy back after a failed or cut-off install |
| `manifest.js` | `manifest.json`. Recording a pack fails when the file is there but cannot be read, so what it already lists is not lost |
| `python-env.js`, `libreoffice.js` | The PDF engine and LibreOffice installs (those of Pandoc and background removal are in `installer.js`) |
| `cli.js`, `engine-setup.ipc.js` | Command line and Settings messages |

## Contracts

- Command-line switches `--install-engines=`, `--uninstall-engines`, `--progress-file=`, `--engines-from=`; exit code 0 or 1; the progress file format.
- `manifest.json`: `{ "winget": [{ "id", "name" }], "pyenv": bool, "soffice": bool, "packs": { "<pack id>": "<SHA-256>" } }`. Older versions and the Windows uninstaller read the first three.
- The engines folder is `%LOCALAPPDATA%\Pomelo\engines` (`pyenv`, with its own Python in `pyenv\python`, `libreoffice`, `pandoc`, `cutout`, `lo-profile-N`, `manifest.json`).
- The Python packages are in `python/requirements.txt`, with their hashes in `tools/requirements.lock`, which `npm run setup:pdf` installs from. Both are checked against `THIRD_PARTY_NOTICES.md` by `tools/make-notices.js`.
- IPC channels: `engines:install`, `engines:progress`.

## Testing

`node test/unit/engine-setup/installer.test.js` and `cli.test.js` use a fake command runner: nothing is installed. `node test/run.js --tier=nightly` builds the Python environment for real (downloads the pack, about 160 MB). CI installs the PDF engine through `--install-engines=pdf` before the PDF tests.
