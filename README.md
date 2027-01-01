<p align="center">
  <img src="assets/icon.png" alt="Pomelo logo" width="128">
</p>

<h1 align="center">Pomelo</h1>

<p align="center">
  <b>Drag a file. Tap Ctrl or Shift. Drop it.</b><br>
  Convert files, mark up PDFs, edit photos and tidy your desktop on Windows, entirely on your PC.
</p>

<p align="center">
  <a href="https://pomelo.swymble.com"><b>Visit the website</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/zzvimalzz/pomelo/releases/latest">Download</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL v3+" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg"></a>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078d6.svg">
  <img alt="100% offline" src="https://img.shields.io/badge/100%25-offline-2ea44f.svg">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/pdf-window-dark.webp">
    <img src="assets/screenshots/pdf-window-light.webp" alt="The Pomelo PDF window with a highlighted page and the list of its comments" width="820">
  </picture>
</p>

> **Your files never leave your PC.** No account, no upload, no telemetry. Pomelo goes online only to check for updates, to download one, or to install an engine that is missing or out of date.

## How it works

1. **Drag** a file or folder in Explorer or on the desktop.
2. **Tap a key** while you hold the mouse button.
3. **Drop** it on the wheel.

| Tap | The wheel offers |
| --- | --- |
| **Ctrl** | Formats to convert to. The copy is saved next to the original, or in the folder you choose under **Save conversions to** in Settings. The original is never changed |
| **Shift** | Tools: **Open** for a PDF, **Edit** for a picture, **Collage** for two to nine pictures, **Forensic** for a picture once you have dragged it onto the wheel in **Settings > Customise** (it shows what a file holds besides its picture), **Compress** for pictures, PDFs, Word, Excel, PowerPoint, OpenDocument and EPUB files, audio and video, which makes them smaller in their own format, and **Stack**, which keeps files at hand until you drag them out. Compress saves `name.pomelo.ext` next to the original and says how much smaller it is, or that it was already small |

<p align="center">
  <img src="assets/screenshots/wheel.png" alt="The conversion wheel for a PDF" width="250">
  &nbsp;
  <img src="assets/screenshots/wheel-open.png" alt="Shift on a PDF shows Open, Compress and Stack" width="250">
  &nbsp;
  <img src="assets/screenshots/wheel-edit.png" alt="Shift on a picture shows Edit, Compress and Stack" width="250">
</p>

To swap the two keys, choose **Ctrl while dragging** in **Settings > Customise > Files > Tools**.

Or right-click a file: **Convert with Pomelo**, **Open in Pomelo** or **Edit in Pomelo** (on Windows 11, under **Show more options**). **Esc** closes the wheel.

## Without a file

Press **Ctrl** or **Shift** twice, anywhere, and the wheel opens with tools for your desktop. Choose another key in **Settings > Customise**. There you can also drag the tools of both wheels, and the formats for each type of file, into another order, hide the ones you don't use, bring them back, or turn a wheel of tools off.

- **Focus** keeps the window you use sharp and frosts everything behind it.
- **On top** keeps a window above the others and puts a pin on it. Click the pin to let it go.
- **Snip** takes a picture of a part of the screen and puts it on the stack.
- **Colour** copies the code of a colour anywhere on the screen.
- **Stack** holds files, pictures and snips above every window until you drag them out.
- **Music** puts what is playing at the edge of the screen, with its cover, its keys and its volume.
- **Awake** keeps the screen on and the PC running, on a laptop also with the lid closed.

<p align="center">
  <img src="assets/screenshots/wheel-desktop.png" alt="The wheel without a file, with seven tools for the desktop" width="250">
  &nbsp;
  <img src="assets/screenshots/stack.png" alt="The stack, opened, with six files" width="320">
</p>
<p align="center">
  <img src="assets/screenshots/player.png" alt="The player with the cover, the keys and the line of a song" width="430">
</p>

## The PDF window

Drop a PDF on **Open**, choose **Open in Pomelo** from Explorer, or pick **Open a PDF…** in the tray menu.

- **Read.** Tabs, thumbnails, bookmarks, search with a list of every hit, links that ask before they open, focus reading, two pages side by side, and sepia, dark or custom page colours.
- **Mark up.** Highlight, underline, strike through, draw, type, comment and erase, with a searchable list of every comment.
- **Forms and signatures.** Fill in forms and place a typed, drawn or picture signature. This is a picture of a signature, not a certificate signature. Pomelo asks before it changes a signed PDF.
- **Pages.** Turn, move, delete, insert, extract, split and add files, with undo.
- **Clean up.** Repair a damaged file, flatten markup, edit the title and author, and remove hidden information.
- **Convert** the open document to any format Pomelo can make from it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/pdf-pages-dark.webp">
    <img src="assets/screenshots/pdf-pages-light.webp" alt="The page grid of the PDF window with two pages selected" width="820">
  </picture>
</p>

Reading, highlighting and drawing work without any extra download. Changing pages, comments, clean-up and repair use the optional PDF engine, which Pomelo offers to install when you first need it. Details are in the [PDF window notes](src/features/pdf-workspace/README.md).

## The image editor

Drop a picture on **Edit**, choose **Edit in Pomelo** from Explorer, or pick **Edit a picture…** in the tray menu. Up to ten pictures open as tabs.

- **Light and colour** with a histogram, **curves**, a **colour mixer** and **colour grading**.
- **Effects and detail:** clarity, dehaze, vignette, grain, fade, sharpening and noise reduction.
- **Crop and straighten**, rotate and flip.
- **Markup:** pen, highlighter, straight and bent arrows, shapes, text and emoji.
- **Redact** names, faces and numbers with a box or a brush. What was under it is not in the saved file.
- **Layers** for everything you put on a picture, other images included.
- **Remove the background** in one click, and touch up the edge with two brushes.
- **Backdrop:** a colour, a gradient, a blur or an image of your own behind the picture, with rounded corners and a shadow.
- **Collage** of two to nine pictures, in grids whose lines you can drag, as slices or as prints.
- **Text and codes:** select and copy the words in a picture, and see what a QR code or barcode holds.
- **Info:** see, change or remove the date, the place, the camera and the other details saved in a picture.
- **Fifteen looks** shown on your own picture, looks you save yourself, and copy and paste of edits between pictures.
- **Save** over the file or as a copy in JPG, PNG, WebP, AVIF, HEIC, TIFF, BMP, GIF or PDF. Hold **Compare** to see the original.

<p align="center">
  <img src="assets/screenshots/editor-adjust.webp" alt="The image editor with a lake photograph and its light and colour sliders" width="820">
</p>
<p align="center">
  <img src="assets/screenshots/editor-presets.webp" alt="The image editor's preset looks" width="820">
</p>

It opens PNG, JPG, WebP, AVIF, TIFF, BMP, HEIC and SVG, up to 16,384 pixels on a side. Details are in the [image editor notes](src/features/image-editor/README.md).

## Conversions

<table>
  <tr>
    <td align="center"><img src="assets/screenshots/wheel-docs.png" alt="Wheel for a Word document" width="300"></td>
    <td align="center"><img src="assets/screenshots/wheel-video.png" alt="Wheel for a video" width="300"></td>
  </tr>
  <tr>
    <td align="center"><img src="assets/screenshots/toasts.png" alt="Several conversions running" width="300"></td>
    <td align="center"><img src="assets/screenshots/toast-done.png" alt="Finished conversions" width="300"></td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/settings-dark.png">
        <img src="assets/screenshots/settings-light.png" alt="The Pomelo settings window" width="560">
      </picture>
    </td>
  </tr>
</table>

## Install

Download **Pomelo-Setup-x64.exe** from the [latest release](https://github.com/zzvimalzz/pomelo/releases/latest) and run it. It needs no administrator rights and no internet connection, and takes two short screens:

1. **Where to install.** The default is per-user (`%LOCALAPPDATA%\Programs\Pomelo`).
2. **Shortcuts.** A desktop shortcut and "Start Pomelo with Windows", then **Install**.

The installer is about 640 MB because it carries the four [engines](#optional-engines), and installs them after the program files with a progress bar. Pomelo takes about 560 MB once installed, and the engines add about 450 MB (PDF, OCR and HEIC), 600 MB (LibreOffice), 250 MB (Pandoc) and 100 MB (background removal).

Every release lists the SHA-256 checksum of its files. Early releases may not be code-signed yet, in which case Windows SmartScreen can show "Windows protected your PC": check the checksum, then choose **More info > Run anyway**. Uninstall from Windows Settings > Apps, or from Pomelo's own Settings > About. Both remove only what Pomelo installed.

Prefer to build it yourself? See [Build from source](#build-from-source).

## What converts to what

The wheel shows 8 targets at a time. For a file with more, tap **Ctrl** again to turn to the next page.

| Kind | Inputs | Targets |
| --- | --- | --- |
| Images | JPG PNG WEBP HEIC TIFF AVIF BMP GIF SVG | JPG PNG WEBP HEIC TIFF AVIF BMP GIF PDF (SVG is input only; animated GIF and WebP keep their animation when converted to each other) |
| Video | MP4 MOV MKV WEBM AVI WMV M4V MPG FLV | MP4 MOV MKV WEBM AVI WMV, GIF (whole clip, frame rate and size scale down for longer clips, up to 5 minutes), MP3 (audio only) |
| Audio | MP3 WAV OGG M4A FLAC OPUS AIFF WMA AAC | MP3 WAV OGG M4A FLAC OPUS AIFF WMA |
| PDF | PDF | DOCX PPTX XLSX (one sheet per page) PNG/JPG (every page) TXT MD EPUB HTML DOC |
| Documents | DOCX DOC RTF ODT MD TXT HTML EPUB | PDF DOCX MD TXT HTML EPUB RTF DOC ODT, PNG/JPG (every page) |
| Slides | PPTX PPT | PDF PNG JPG PPT/PPTX |
| Spreadsheets | XLSX XLS ODS CSV TSV | XLSX XLS ODS CSV TSV HTML JSON PDF |
| Subtitles | SRT VTT | SRT VTT TXT |
| Archives | ZIP 7Z TAR GZ (tar.gz or single file) RAR | FOLDER (extract next to the archive), ZIP 7Z TAR GZ (RAR is input only) |
| Folders | any folder | ZIP 7Z TAR GZ (tar.gz) |

**PDF to Word is always editable.** Every page is rebuilt as the document someone would have typed: real paragraphs with their indents, alignment and line spacing, real bullet and numbered lists, real Word tables (ruled ones, and side-by-side blocks such as columns or a header with an address as borderless tables), shaded boxes, hyperlinks, underline and highlight, fonts, sizes and colours, and the same page size and page count. Only what is a picture in the PDF (photos, logos, charts, shapes, gradients) stays a picture, in line with the text or behind it. Text that sits on a picture (a title over a photo) is a positioned paragraph that you can still retype. **Scanned PDFs** are read with OCR first (RapidOCR, offline) and come out as real text too; every PDF conversion benefits, not only Word. In Word, a page that is one full-page scan keeps its look as the scan's picture, and the recognised words sit behind it as hidden text: search and copy find them, and Word shows them when hidden text is switched on (File > Options > Display). A PDF cannot say how its lines wrapped or which font you have, so a page can break differently when the fonts it uses are not installed on the PC that opens the Word file.

**Choose DOCX over DOC.** DOC is the older Word format. Pomelo makes it by converting the DOCX again with LibreOffice, and that step loses some of the layout: positioned text boxes, pictures behind text and page breaks can move, so a page may run onto the next one or text may drop out. Pick DOC only for a program that cannot open DOCX.

**PDF to Markdown, HTML, text and EPUB** read the PDF once and agree: all of the text in reading order (columns one after the other, a title and its date on one line), headings, bullet and numbered lists, tables, links, bold and italic, code, and pictures (saved next to the Markdown, embedded in HTML and EPUB). Headers, footers and page numbers that repeat on every page are left out. **PDF to Excel** makes one sheet per page with everything the page says, from top to bottom: ruled tables as they are drawn, tables without rules by their columns, and any other line as a row. **PDF to PowerPoint** puts text boxes at the original places on a picture of everything else, links kept.

Not supported: Apple Pages (`.pages`) and RTFD, because Apple's own software is the only thing that can write them reliably. RAR is input only: creating RAR needs WinRAR's closed-source compressor.

## Privacy and security

- **On your device.** Files are converted, read and edited locally and nothing is uploaded. There is no telemetry and no account.
- **No remote fetches while working.** The PDF window, the image editor, the conversion process, the PDF print window and Pandoc are blocked from loading remote resources, so a document that links to an online image does not make a request. LibreOffice can still fetch linked content in some Office files.
- **Network use is your choice.** The only requests Pomelo makes itself are installing an engine from Settings and the update check, which runs when you click **Check for updates** or, only if you turn it on, once a day (**Check automatically**, off by default; it only tells you, the download starts when you press the button, and goes straight to GitHub; an engine that the new version changes is downloaded as part of the update).
- **No keylogging.** Pomelo notices a drag, and Ctrl or Shift pressed twice, with a Windows input hook in a small helper, `pomelo-input.exe` ([source](native/pomelo-input.cs), no network code). It reports the left mouse button, the mouse position and Ctrl, Shift and Esc while that button is held, and that Ctrl or Shift was pressed twice, with the program in front. While the wheel you opened that way is up, at most 10 seconds, its own keys (arrows, Home, End, Enter, Space, Esc) go to it instead of to that program. Which other keys you press is never reported, and no key is stored or logged. During a **Snip** it also says that the clipboard has changed, not what is on it.

Found a vulnerability? Please report it privately, see [SECURITY.md](SECURITY.md).

## Optional engines

Pomelo works out of the box for images, video, audio, archives, subtitles, EPUB, Markdown/HTML/TXT, CSV/XLSX and basic DOCX/PDF, and for reading PDFs and editing pictures. Optional engines add fidelity, and background removal in the image editor. The installer puts all of them in place. In **Settings > Engines**, anything not installed shows an **Install** button. The PDF engine, OCR and HEIC export share one private Python environment in `%LOCALAPPDATA%\Pomelo\engines`, installed from an archive on this repository's releases page; your PC needs no Python of its own. LibreOffice (an archive built from its official installer, on the same page), Pandoc (its official release) and the background removal model (on the same page as well) are unpacked into that same folder, with no administrator permission and no extra shortcuts. Pomelo remembers what it installed, so **Uninstall** removes only that. Engines you installed yourself are detected automatically (PATH, standard install folders, or a `vendor/` folder) and never removed.

<details>
<summary>Install the engines from a terminal</summary>

```bash
winget install TheDocumentFoundation.LibreOffice   # Office formats, high-fidelity PDF export, PDF to editable PPTX
winget install JohnMacFarlane.Pandoc               # Markdown / HTML / RTF / ODT / EPUB quality
npm run setup:pdf                                  # developer setup: PDF to Word/Excel/Markdown/slides, OCR and HEIC export in vendor/pyenv (needs a standard x64 Python 3.12 or 3.13)
```

</details>

<details>
<summary>Engines and licences (all open source)</summary>

| Engine | Licence | Role |
| --- | --- | --- |
| Built-in JS: SheetJS, mammoth, marked, turndown, docx, html-to-docx, pdf.js, pdf-lib, sharp, heic-convert, JSZip, word-extractor, pptxgenjs | Apache-2.0 / MIT / BSD / ISC (heic-convert bundles LGPL libheif) | Always on: PDF, DOCX, XLSX/XLS/ODS, CSV/TSV, MD, HTML, TXT, EPUB, images, subtitles |
| [FFmpeg](https://ffmpeg.org) 9.1, gyan.dev essentials build | GPL-3.0-or-later build, separate process | All video and audio, with progress |
| [7-Zip](https://www.7-zip.org) 26.06, `7za` from 7-Zip Extra | LGPL, separate process | ZIP, 7Z and TAR, including accented and CJK file names |
| [ExifTool](https://exiftool.org) 13.71 with its own Perl | GPL-1.0-or-later or Artistic-1.0-Perl, separate process | Reading and changing the details in pictures (date, location, title) |
| [binwalk](https://github.com/ReFirmLabs/binwalk) 3.1.0 and [zsteg](https://github.com/zed-0xff/zsteg) 0.2.14, as WebAssembly | MIT, in the sandboxed page of Forensic | Finding files and hidden text in a picture |
| [stegseek](https://github.com/RickdeJager/stegseek) 0.6, its extractor as WebAssembly | GPL-2.0-or-later, in the sandboxed page of Forensic | Taking out a file with the passphrase you enter |
| Windows `tar.exe` (libarchive) | BSD | Reading RAR |
| [LibreOffice](https://www.libreoffice.org) (optional) | MPL-2.0 | DOC/DOCX/RTF/ODT/XLS/XLSX/ODS/PPT/PPTX to PDF and between each other; the fallback for PDF to PPTX and for PDF to DOC/ODT/RTF |
| [Pandoc](https://pandoc.org) (optional) | GPL-2.0-or-later, separate process | Markdown / HTML / RTF / ODT / DOCX / EPUB |
| [python-docx](https://github.com/python-openxml/python-docx) (optional, Python) | MIT | Writes the Word file for PDF to DOCX (`python/pdf_flow/`) |
| [RapidOCR](https://github.com/RapidAI/RapidOCR) with ONNX Runtime (optional, Python) | Apache-2.0 / MIT | Reads scanned PDF pages (`python/pdf_ocr.py`); its PP-OCR models are fetched once when the engine is installed |
| [BiRefNet_lite](https://github.com/ZhengPeng7/BiRefNet) with ONNX Runtime (optional, Python) | MIT | Finds the subject of a picture when its background is removed (`python/cut_out.py`) |
| [PyMuPDF](https://pymupdf.readthedocs.io) (optional, Python) | AGPL-3.0-or-later or Artifex commercial; separate process | Reads every PDF: PDF to Word (`python/pdf_flow/`), PowerPoint, Markdown, HTML, text, EPUB and Excel (`python/pdf_to_text.py`, `pdf_structure.py`, `pdf_layout.py`, `pdf_to_tables.py`, `pdf_grid.py`). Makes the PDF window's page, comment and clean-up changes (`python/pdf_edit.py`) |
| [msoffcrypto-tool](https://github.com/nolze/msoffcrypto-tool) (optional, Python) | MIT | Opens password-protected Word, Excel and PowerPoint files (`python/unlock.py`) |
| [pillow-heif](https://github.com/bigcat88/pillow_heif) (optional, Python) | BSD-3 (bundles libheif and the GPL x265 encoder) | Writing HEIC. Reading HEIC works without it |

Engine order per conversion lives in `src/features/conversion/routing/plans.js`; if one engine fails, the next is tried.

</details>

## Updates

Settings shows your version, a **Check for updates** button and a **Check automatically** switch. Below them, **Release history** lists the main changes of every version, read from the changelog that ships with Pomelo. If a newer version exists the button becomes **Download update** (with **Check automatically** on, a toast tells you and opens Settings when clicked). A small **Pomelo Downloader** window then shows the stage and the percentage while Pomelo downloads the update from the latest [GitHub release](https://github.com/zzvimalzz/pomelo/releases) itself (the app without the engines, so it is much smaller than the installer), checks it against the SHA-256 published with the release, installs it quietly over the current copy and starts again: no browser, no installer window. You can minimise the window; **Cancel** stops the download. Windows cannot replace a running program, so Pomelo closes for a few seconds while the files are swapped and reopens by itself (with Settings open again if it was). If the new version changes an engine that Pomelo installed, Pomelo downloads that one again after it restarts; if that fails, the old engine keeps working and Settings shows **Retry**. A download that does not match its checksum is discarded and nothing is installed. Your settings and engines are untouched. If a release has no checksum, or you run Pomelo from source, the button opens the download page instead. Forks can point it at their own releases in `package.json`:

```json
"pomelo": { "updateRepo": "owner/name" }
```

(or `"updateFeed": "https://example.com/latest.json"` with `{ "version": "1.2.0", "url": "https://..." }`.)

## Known limits

- Only drags that start in File Explorer or on the desktop are detected, and not from windows running as administrator.
- The PDF window does not retype text that is already in a PDF. Its text boxes use three standard fonts, and no script in a document runs, so calculated form fields keep their old value.
- The image editor does not open GIFs or animations, or pictures over 16,384 pixels on a side. A saved collage is one picture, and what you draw or write cannot be moved once the file is closed.
- OCR reads Latin-script text (English and similar languages) in scans; a scanned page keeps its look in Word as a picture behind the recognised text.
- Some symbol-font glyphs in a PDF stay as pictures in the Word file.
- PDF to Word needs the PDF engine; without it a basic rebuild of headings and paragraphs is used.
- Without the optional engines: `.doc` input is text-only, and `.ppt/.pptx` cannot be converted.
- RAR: no encrypted or multi-part archives.
- Large files are processed in memory by the built-in engines.

## Build from source

Requirements: Windows 10/11 and Node 20+.

```bash
git clone https://github.com/zzvimalzz/pomelo.git
cd pomelo
npm install
npm start
```

`npm install` also downloads FFmpeg, 7-Zip, oxipng, ExifTool, binwalk, zsteg and the stegseek extractor into `native/bin` and checks each against its published SHA-256 (`tools/fetch-tools.js`). `npm start` first compiles the two small helpers in `native/` with the C# compiler that ships with Windows, so nothing else needs installing. The app lives in the tray; Settings opens on every manual start.

To build the installer yourself (needs [Inno Setup 6](https://jrsoftware.org/isinfo.php)):

```bash
npm run package            # dist/Pomelo-win32-x64: the app with its own Electron, packed in one archive; fails if a library is missing from it
npm run build:installer    # dist/installer/Pomelo-Setup-x64.exe and Pomelo-Update-x64.exe
```

The build downloads the engine packs named in `src/features/engine-setup/packs.js` (about 400 MB, checked against their SHA-256) to put them in the first file. The second holds the app alone and is what Pomelo's own updater downloads.

## Contributing and tests

See [CONTRIBUTING.md](CONTRIBUTING.md). In short:

```bash
npm run check      # ESLint, unused-code scan, and a check that no private notes are tracked
npm test           # job logic, input helper, updater, routing snapshot, full conversion matrix, edge cases
npm run test:ui    # wheel, toast, settings, PDF window and image editor (also writes screenshots to test/shots)
npm run fidelity:samples && npm run test:fidelity   # PDF to Word: convert, print back to PDF, score against the original (needs the engines)
```

Dev tools in `tools/`: `build-helper.js` (compiles the input helper), `package.js` and `build-installer.js` (release build), `pdf-inspect.mjs` (what is inside a PDF), `render-docx.sh` (DOCX to images, to eyeball fidelity), `make-notices.js` (regenerates the third-party list), `py-licenses.py`, `unused-exports.js`, `check-boundaries.js`, `check-public.js`.

## Licence

Pomelo is free software under the **GNU Affero General Public License v3.0 or later** ([LICENSE](LICENSE)). It builds on many open-source projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Contributors keep their copyright and agree to the [Contributor Licence Agreement](CLA.md).
