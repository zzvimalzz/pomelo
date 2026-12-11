# Conversion

Turns one file into another format, next to the original or, when `convertFile` is given an `outDir`, into that folder. The rest of the app uses only `index.js`: `uniquePath` (a path that does not exist yet, which the app hands to the PDF window), `detectEngines`, `getEngines`, `targetsFor` (what the wheel offers), `canConvert`, `convertFile`, `countPages` (a PDF's page count, for the PDF window), `readImage` and `writeImage` (for the image editor), `htmlToPdf` and `workerFile` (for the conversion process), `plansFor`, `explainNoTargets`, the format helpers `extOf`, `groupOf` and `labelOf`, and `timingFormats` (what the jobs feature needs, handed to it by the app).

## How it works

1. **Catalog** (`catalog/formats.js`). Which extensions exist, their groups, aliases (`jpeg` is `jpg`), the wheel order per source format, and the labels. `extsInGroup`, `OFFICE`, `VIDEO_SOURCES` and `AUDIO_SOURCES` are the lists the engines derive theirs from; add a format here first.
2. **Engines map** (`engines/registry.js`). `detectEngines()` asks each engine that needs a program or a Python environment for its `detect()`, and merges the answers into one map: `soffice`, `pandoc`, `pdf`, `ocr`, `unlock` (a Python that has PyMuPDF and msoffcrypto-tool), `heic`, `ffmpeg`, `sevenZip`, each a path or `null`.
3. **Routing** (`routing/plans.js`). `plansFor(from, to, engines)` returns the plans in the order to try them. A plan is one engine, or two with an intermediate format (`CHAINS`). It is a pure function of the engines map, so `test/unit/conversion/routing.test.js` can run it under any combination.
4. **Running** (`routing/run-plan.js`). `convertFile` tries the plans in order inside a conversion context (`engine-kit/context.js`). A failed attempt deletes its own output and the next plan runs; the first error is the one reported. Cancelling the `signal` kills the helper programs and deletes partial output.

5. **Protected files** (`engine-kit/lock.js`). `probeLocked(file)` says whether a file cannot be read as it is, and `checkPassword(file, password)` whether a password opens it; `convertFile(src, to, { password })` converts it. The password is a Buffer and goes to the program on standard input, never on a command line. A PDF or Office file is decrypted by `python/unlock.py` (PyMuPDF, msoffcrypto-tool) into a temporary copy that the plans then read and that is removed afterwards; a zip or 7z gets the password in the conversion's context and 7-Zip reads it on stdin. A PDF is protected when pdf.js asks for a password (a file with only an owner password opens freely and converts as before); an Office file when it is an OLE container where a docx, xlsx or pptx should be a zip; a zip or 7z when `7za l -slt` says `Encrypted = +`. OpenDocument files with a password and RAR are recognised as `unsupported`. The probe never rejects and gives up after 4 s. Without the password the engines fail with a `PasswordError` (`engine-kit/context.js`, kinds `needed`, `wrong`, `unsupported`, `engine`, `ascii`) instead of waiting.

6. **The conversion process** (`worker.js`). The app does not convert in its main process, which draws the wheel and the toast. It starts `worker.js` as an Electron utility process on the first request and calls `convertFile`, `readImage`, `writeImage`, `probeLocked`, `checkPassword` and `countPages` in it through `src/app/converter.js`, so none of `sharp`, `pdf-lib`, `docx`, `xlsx`, `@napi-rs/canvas` or pdf.js is ever loaded in the main process. Printing HTML to PDF needs a window, so `htmlToPdf` in the worker sends the page back to the main process, which prints it.

## Files

| Path | Role |
|---|---|
| `index.js` | The public API |
| `worker.js` | The conversion process: answers the app's requests |
| `catalog/` | `formats.js`; `explain.js` is the reason shown when the wheel has nothing to offer |
| `routing/` | `plans.js`, `run-plan.js` |
| `engine-kit/` | What every engine uses: `context.js` (cancel signal, password, `CancelledError`, `PasswordError`), `lock.js` (protected files), `seven-zip.js` (7-Zip with a password on stdin), `outputs.js` (`uniquePath`, which also keeps a name it gave out from being given again until that conversion ends, so two files of the same name converted into one folder at once do not overwrite each other; `assertProduced`, `removeOutputs`, `releaseOutputs`), `run.js` (cancellable process run), `python.js` (`findPython`, `forgetPythons`, `runHelper`), `progress.js` (`scaled`) |
| `engines/<name>/` | One folder per engine; `index.js` exports `{ name, supports, run }` and, if it needs something installed, `detect()` |
| `lib/` | Code that engines share and that is no engine: `html.js`, `print-pdf.js`, `text-blocks.js`, `pptx.js`, `pdfjs.js`, `epub.js`, `mime.js`, `image-input.js` |

Engines and what they do:

| Folder | `name` in logs and snapshots | Handles |
|---|---|---|
| `builtin/` | `pure` | Documents, spreadsheets, images and PDFs with no Office and no extra program (`documents.js`, `legacy-doc.js`, `spreadsheets.js`, `images.js`, `pdf.js`). A BMP is read with `@napi-rs/canvas`, because libvips has no BMP reader. `images.js` also exports `readImage(file, { maxPixels, maxEdge })`, which decodes a still picture to upright sRGB RGBA for the image editor and refuses an animated one (`ANIMATED`) or one over the limits (`TOO_LARGE`). A picture becomes a PDF page in `imageToPdf`: a JPEG that is sRGB or grey, has no rotation tag and no other colour profile is embedded as it is, anything else goes in as raw sRGB pixels packed with `zlib.deflate` (plus an `SMask` for transparency), because pdf-lib's own PNG decoder takes seconds on a photo |
| `libreoffice/` | `libreoffice` | Office formats at full fidelity; `profiles.js` lends private LibreOffice profiles (their folder URL is `profileUrl` in `src/shared/node/paths.js`) |
| `pandoc/` | `pandoc` | Markup conversions |
| `pdf-python/` | `pdf-hifi` | PDF to Word, Excel, slides, Markdown, HTML, text and EPUB through PyMuPDF (`to-pptx.js`, `to-xlsx.js`), with OCR for scans |
| `heic-python/` | `heic` | Writing HEIC through pillow-heif |
| `ffmpeg/` | `ffmpeg` | Video and audio. FFmpeg is `native/bin/ffmpeg.exe`, or one on `PATH`. It is started with `-protocol_whitelist file`, so a playlist or another file that points at an address cannot make it go online |
| `archive/` | `archive` | ZIP, 7Z, TAR, GZIP and RAR (input only), and folders. Before it unpacks anything it reads the archive's listing and refuses one with more than 100,000 entries, or one whose contents would leave less than 1 GB free in the temporary folder; a GZIP stream is counted as it is unpacked against the same room. 7-Zip is `native/bin/7za.exe` |
| `subtitle/` | `subtitle` | SRT and VTT |

## Rules

- Code in `engines/<x>/` imports only `engine-kit`, `lib`, `catalog` and `shared`, never another engine. `lib/` never imports `engines/` or `routing/`. `npm run check` fails on a break (`tools/check-boundaries.js`).
- `electron` is required only inside a function, and only in the adapter `lib/print-pdf.js`. `test/integration/conversion/pdf-layout.test.js` and `pdf-formats.test.js` load this code under plain Node.
- Heavy libraries (`sharp`, `docx`, `xlsx`, `pptxgenjs` and so on) are required inside the function that uses them, so start-up stays fast.
- The engine `name` strings and the engines-map keys appear in `routing.snapshot.json`, in logs and in the settings window. Changing one is a visible change.

## Contracts

- Messages between `worker.js` and `src/app/converter.js`. To the worker: `{ id, op, args, engines }`, `{ cancel: id }` and `{ printed: number, error }`. From it: `{ id, progress }`, then `{ id, value }` or `{ id, error: { name, message, code, kind, pixels, edge } }`; `{ log: line }`; and `{ print: number, html, out, options }`. The worker refuses an `op` it does not list and a path that is not absolute.
- The Python helpers' arguments, the `POMELO_PROGRESS` lines, `OK` and exit codes 1, 2 and 3 (`runHelper` and the scripts in `python/`).
- `runPdfTool(script, args, { src, onProgress, signal, secrets })` (`index.js`) runs `python/pdf_edit.py`, `pdf_margin.py` or `pdf_info.py` with the PDF engine for the PDF window, outside a conversion. It rejects with `The PDF engine is not installed` (code `NO_ENGINE`) when there is none, and with `CancelledError` when `signal` aborts, which kills the process. `secrets` is written to the helper's standard input as one line of JSON (`{}` when there is none) and never goes in an argument or the environment.
- `settings:get` returns the engines map with the keys above.
- Error messages shown to the user (tests assert on them).

## Testing

`node test/run.js --tier=unit` (routing snapshot, registry), `--tier=integration` (the full matrix of conversions, edge cases, and `conversion-process`, which starts the conversion process for real), `--tier=pdf` (needs the PDF engine). See `test/README.md`.

## Known limits

- Passwords of zip and 7z archives can only use ASCII: 7-Zip reads standard input in the console's code page, so other characters would not reach it unchanged, and the card says so. Passwords of PDF and Office files can use any character.
- An archive with a password and an encrypted file name list is recognised, but its password can only be checked on the archive as a whole.
- RAR and OpenDocument passwords are not supported. Encrypted .doc, .xls and .ppt files go through msoffcrypto-tool, which opens the RC4 and XOR kinds; .ppt is partial there. They have not been tried against files made by Office itself.

- `detectEngines()` is synchronous and takes a few ms. For a virtual environment (Pomelo's own and `vendor/pyenv`) it reads the packages from `Lib\site-packages` without starting Python, after checking that the Python in `pyvenv.cfg` is still there; any other Python is run once and asked with `importlib.util.find_spec`. Neither way imports a package, so a Python whose packages cannot load (a missing Visual C++ runtime) is still reported as having them, and a conversion then fails with the import error. The installer's own check catches that when the engine is installed.
- A heavy library (`pdf-lib`, `docx`, `xlsx`, `sharp` and the like) is required inside the function that uses it, so none is loaded when Pomelo starts; `test/unit/conversion/registry.test.js` fails if one is.
- `engines.pdf` prefers a Python that also has RapidOCR, so two environments on one PC (an older one without OCR, a newer one with) agree about OCR; `engines.heic` is found separately and can point at another environment.
