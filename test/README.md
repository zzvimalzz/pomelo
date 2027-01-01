# Tests

Every suite is a plain script that prints `ok` or `FAIL` for each check and exits non-zero if one failed. `test/run.js` is the one list of them: the npm scripts and CI both go through it.

## Running

```bash
npm test                                      # unit, integration and pdf tiers (about 19 min with all engines)
npm run test:ui                               # opens real windows; leave the mouse alone (about 35 min)
node test/run.js --tier=unit                  # about 35 s, one suite at a time per four processors, four at most
node test/run.js --only=jobs,matrix           # suites by name
node test/run.js --changed=origin/staging     # the suites of what this branch changed; add --tier=ui for its windows
node test/run.js --job=picture-editor-1       # the window suites of one CI job
node test/run.js --tier=ui --junit=out.xml    # also write a JUnit report
node test/run.js --timeout=60                 # time limit in seconds for every suite
node test/run.js --tier=pdf --no-skip=LibreOffice   # a skip fails its suite, unless its line names LibreOffice
```

`run.js` kills a suite that runs past its time limit and counts it as failed. It prints a table with the checks that passed, failed and were skipped. A skip is not a pass: a suite that needs an engine you do not have prints `skipped` and the table counts it. With `--no-skip` a suite that skips fails; `--no-skip=LibreOffice,Pandoc` lets through the skips whose line names one of those words, for a run that leaves those engines out on purpose. In GitHub Actions it also writes an `::error` annotation per failed check and a step summary.

A single suite runs on its own too: `node test/unit/jobs/jobs.test.js`, or `npx electron test/integration/conversion/matrix.test.js --only=mp4,pdf` for the conversion matrix.

## In CI

| Set | Runs on | Holds |
|---|---|---|
| Quick CI | A draft pull request, and one into a feature branch | The checks, all unit tests and the suites of what changed |
| Full CI | A pull request into `staging` that is ready, and every push to `staging` or a feature branch | Everything, with every engine, and the real installer |
| Nightly | Every night, on `staging` | The `nightly` tier, and a check of the packages for known vulnerabilities |

Marking a draft as ready starts the full set. `support/changed.js` decides what a change needs: a change in a feature runs the suites of that feature, and one in anything shared, or in a file it does not know, runs everything. `node test/run.js --changed=<branch>` makes the same choice here. `workflows/ci.yml` starts one job for each `job` in `run.js` that has a suite to run, installs every engine in it and does not allow a skip.

## Tiers

| Tier | Runs in | Needs |
|---|---|---|
| `unit` | Node | nothing; the input helper must be built (`npm run build:helper`) |
| `integration` | Electron | LibreOffice, Pandoc and the PDF engine for their conversions (skipped without). `app-start` runs on CI only |
| `pdf` | Node | the Python PDF engine, OCR for the scan check and the background removal model for `cut-out`; Python started here cannot reach the network (see Working offline) |
| `ui` | Electron | the Windows desktop. The suites save screenshots to `test/shots/` |
| `nightly` | Node, Electron for `workspace-large` | network for `real-python`, which downloads the PDF engine pack and installs it for real; the PDF engine and 8 GB free in the temp folder for `large` and `workspace-large` |

The files sit in `unit/<feature>/`, `integration/<area>/` and `ui/`, next to the feature they test by name.

`support/locked-zip.js` has small ZIPs that 7-Zip and Info-ZIP locked. `support/bmp.js` builds 24-bit BMPs and supplies two steghide samples for the worker, window and engine build checks. `support/jpg-messages.js` has small JPGs that OutGuess, both programs called Jsteg and F5 themselves made. `support/forensics-window.js` opens the real Forensic window for the suites that drive it, and measures the contrast of its words. `support/pdf-layout.js` draws the PDFs of the `pdf-layout` suites, converts them and runs the checks that hold for every one; `support/word-xml.js` reads the Word files they check.

## Writing a suite

- Use `expect(name, ok, extra)` from `support/expect.js`. `run.js` counts the lines it prints, so keep the format.
- Make temp folders with `tmp.dir(prefix)` from `support/tmp.js` and end with `finish()` from `support/finish.js`. `finish` removes them and exits with 1 if a check failed. A leftover `pomelo-*` folder in `%TEMP%` after a run is a bug in the suite.
- Wait for a state with `support/until.js`, not for a time: a fixed wait is too short on a busy CI runner and too long everywhere else.
- Unit suites run side by side, so one must not count or clear what another may have made in the temp folder.
- A suite that decodes images with `sharp` calls `sharp.cache(false)` before `finish()`: libvips keeps the files open, and Windows will not delete an open file.
- Put a plain-Node test under `unit/<feature>/`, and add it to the list in `run.js`. A suite covers the feature its folder is named after; one in `ui/` or `integration/python/` names its `areas`, and a window suite also its CI `job`.

## Routing snapshot

`unit/conversion/routing.snapshot.json` records which engines handle every (from, to) pair, in the order `convertFile` tries them, and what the wheel offers per extension, under nine engine combinations. A routing change shows up as a failing check. If the change is intended, run `node test/unit/conversion/routing.test.js --update` and review the diff.

## Fidelity

`test/fidelity/` scores PDF to Word conversions: `npm run fidelity:samples` draws the sample PDFs, `npm run test:fidelity` converts them, prints the DOCX back to PDF with LibreOffice and compares. `npm run test:fidelity:formats` does the same for the other output formats. `baseline.json` holds the per-sample scores of the last known good state. Needs LibreOffice and the PDF engine.

LibreOffice lays pages out differently from Word. `node test/fidelity/run.js --word [files or folders]` prints each DOCX with Microsoft Word instead (`word-print.ps1`, through COM) and compares the PDF Word makes with the original. Per file it reports the page count, how many pages keep their size, **recall** (the share of the source words that Word prints), **order** (how alike the word sequences are), **visual** (1 minus the mean grey difference per page at 36 dpi) and **xml** (the share of the source words found in the DOCX itself, so lost text shows up without Word), **typing** (how many pages the document grows by when a sentence is typed into its first paragraph of body text) and **log** (the lines the converter wrote for the debug log). Without Word it prints `skip`. Notes:

- Each file gets its own Word with a limit of 120 s. A file that runs over is reported and the batch carries on; only the Word process the script started is stopped, never one you have open. If a Word of yours is already running, leave it as it is.
- `--out <folder>` keeps the converted files, the printed PDFs and the page images in a folder of your choice instead of `test/fidelity/out`.
- `--baseline <file>` saves the report there as well. `--against <file>` compares a run with such a report and prints, file by file, only what got worse or better. A file is known by its folder and its name (`invoices/march`).
- `--counts <file>` compares Word's tables with a count made by hand: `{"invoices/march": {"tables": 2, "continuations": [{"page": 1, "last": "words from the last row on page 1", "next": "words from the first new row on page 2"}]}}`. `tables` may be left out. It reports the number of tables (counted/in Word), **split** (the page breaks a table runs over in the PDF where Word has more than one table) and **break moved** (one table, but Word breaks it after another row).
- Several runs can go side by side, each with its own `--out`. Their times are then not comparable.
- A source PDF with no text layer (a scan) has no recall or order; the other columns still apply.
- If Word shows "Recovered" documents when it starts, open it by hand once, close each with **Don't Save** and quit before running again.
- `python test/fidelity/compare.py --docx-words <original.pdf> <converted.docx>` runs the xml check alone.

`vendor\pyenv\Scripts\python.exe test/fidelity/tagged.py <folders or PDFs>` scores paragraphs, headings and tables on tagged PDFs, whose tags say where each of them is, so any folder of PDFs saved from Word or Google Docs is a test set the converter was never tuned on. Each file is converted as it is and again with its tags taken out; the second run scores the guessing that untagged PDFs get. It prints, per file and in total, the share of tagged paragraphs that are one Word paragraph with the same text, of tagged headings that have a heading style, and of tagged tables (two rows and two columns or more) whose cells are in one Word table.

## Rendering compared with PyMuPDF

`npx electron tools/pdf-render-compare.js <folder of PDFs>` opens each file in the real PDF window, then prints per file how long the first page took to appear (window included), how long pages reached by scrolling took to be drawn at 100 % (the first ten that were not drawn already), and, for the first 100 pages, the time pdf.js and PyMuPDF each take to draw a page at 100 dpi and the similarity of the two pictures (1 minus the mean grey difference). It exits 1 when a page is below 0.97 or a file does not open. It needs the PDF engine in `vendor\pyenv` (`npm run setup:pdf`), opens a window while it runs, and times are only fair when no other program is busy and the window is not covered. Draw your own PDFs, or point it at a folder you keep outside the repository; nothing it reads is copied. `render-compare` in the `pdf` tier checks the Python half on a PDF it draws.

## Large PDFs

`large` and `workspace-large` (tier `nightly`, so never part of a default run) make PDFs of about 100 MB, 500 MB and 1 GB in the temp folder with `support/large-pdf.py`, each with big pictures (`-img`) and with many pages (`-txt`), plus a locked and a signed copy of the 500 MB one, and delete them afterwards. The same seed gives the same bytes. Each prints a figure for every step and fails when one is over its budget; the budgets are the tables at the top of each file. Both skip without the PDF engine or without 8 GB free. Name the files to run only some of them:

```bash
node test/run.js --only=large                                      # the document store and the editing helper, in Node (about 15 min)
node test/integration/pdf-workspace/large.test.js L100-img L500-img-locked
npx electron test/ui/workspace-large.js L500-img                   # the window: opens one and leaves the mouse alone
```

`large` takes the time to mark, turn and delete pages and to save, the peak memory of the helper, the size of the session folder and how much the main process grows. `workspace-large` takes what the page and its renderer cost: the first page, the bytes read, memory, jumping, scrolling, thumbnails, searching and closing the tab. For the 500 MB many-page file it also opens a copy whose `startxref` is wrong, which pdf.js rebuilds with only some of its pages, and checks that the window offers the repair and that Repair shows every page. Memory figures are only fair on a PC that is not busy with something else. `python tools/pdf-helper-memory.py <in.pdf> <out.pdf> <ops.json>` runs the helper on a list of changes and prints the most memory it held; `large` uses it, and it works on any file. `workspace-size` (unit tier) fails when the workspace's code and helpers, as the package carries them, come to 1 MB.

## Working offline

`workspace-offline` (tier `ui`, skipped without the PDF engine) starts Electron with `--proxy-server=http://127.0.0.1:9` and `--host-resolver-rules="MAP * ~NOTFOUND"` and uses every function of the PDF window on a PDF it draws, from opening and finding to signing, page changes, Save, Convert and repairing a damaged file. It records the requests of every session with `webRequest`, and those of the page and its pdf.js worker through the DevTools protocol, because `webRequest` does not see what a worker fetches. It fails on any `http`, `https`, `ws`, `wss` or `ftp` request, when pdf.js did not load a cMap, the ICC profile or a wasm file from `node_modules/pdfjs-dist`, and when a Python helper tried the network.

The Python check is `support/no-network/sitecustomize.py`. Python loads it from `PYTHONPATH` at start; its audit hook refuses `socket.connect`, `socket.getaddrinfo`, `socket.gethostbyname`, `socket.sendto` and `urllib.Request` and writes each attempt to the file named by `POMELO_NETWORK_LOG`. `run.js` sets both for every suite of the `pdf` tier and counts the suite as failed when that file is not empty. A helper started with `-I` ignores `PYTHONPATH` and is not covered.

```bash
node test/run.js --only=workspace-offline
npx electron test/ui/workspace-offline.js
```

## Things that trip people up

- Some editors set `ELECTRON_RUN_AS_NODE=1`, which makes Electron behave as Node. `run.js` removes it for the Electron suites; do it yourself when starting one by hand.
- `overlay-shot` switches off Chromium's window-occlusion check; without it a window covered by another app cannot be captured.
- `tools/installer-e2e.ps1` installs and uninstalls Pomelo for real, prints how long install, update and uninstall take, and downloads the latest release to update it to the new build. It runs only on a CI runner, or with `-IUnderstand`.
