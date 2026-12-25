# Forensic

A window that examines pictures, one tab for each. It says what a file holds besides its picture, whether its name fits what it is, and what its details give away. It never changes a picture, never opens what it finds, sends nothing over the network and keeps nothing after the window closes. It writes a file only when the user chooses **Save as…**. It is off until the user switches on **Forensic** in **Settings > Customise**. Then Shift on a picture shows it between Edit and Compress.

## How it works

1. `src/app/drop-flow.js` offers the tool when the setting `forensics` is on and `examines(file)` holds for every dragged file. A drop calls `open(paths)`. A drop after the setting was switched off does nothing. An open window stays until it is closed.
2. `open(paths)` in `index.js` is served one call at a time. It looks only at the size of each file, gives it a random 32-byte token and shows the window at once. At most ten pictures are open. The page is told the name, the format and the size, never the path.
3. A tab is examined when it is first shown (`examine` in `ui/forensics.js`). The checks run side by side, and each fills in its part of the panel when it is done. One that fails or takes too long is named under **Checks**, which then opens by itself. A file over 100 MB (`MAX_FILE`) is not read at all.

| Check | Where | What it gives |
|---|---|---|
| Bytes | `readFile` in `scan.js` | The file in one pass, with its MD5, SHA-1 and SHA-256 |
| Details | `readDetails`, the image editor's, handed in by `src/app/main.js` | Every tag that ExifTool reads, what the file is whatever it is called, and the quality and program that the tables of a JPG point to |
| Contents | `findHidden`, the image editor's, and `png-parts.js` | Where the picture ends, what follows it, comments, parts of a PNG that no standard knows, and rows of pixels the header leaves out |
| Layout | `ui/layout.js`, a worker | The ribbon and the quantization tables |
| Strings | `ui/strings.js`, in the same worker | The text in the bytes, what kind each piece is, and the words in one that was encoded |
| Picture | `readImage`, the conversion feature's, in its own process | The pixels, upright and in sRGB |

4. The bytes and the pixels go to the page in pieces of 16 MiB (`pieceOf` in `src/shared/core/pieces.js`), and the main process lets go of its copy when the page has them. The bytes end with the worker, so a tab keeps the text that was found and not the file.
5. `ui/findings.js` turns the answers into words. A finding is **Found**, **Worth a look** or **Note**, and says what is in the file, never what that proves. `list` gives the findings and `checks` what each check said. "Nothing found" is shown only when every check finished.

**The ribbon** is the whole file in 96 bars, from its first byte to its last. The height is the entropy of the bytes under the bar. The colour says whether they are details, the picture, or something after it. Each part gets at least six bars, so a few bytes after a large picture can still be seen. Choosing a finding dims the other parts.

**Show in Details** marks the lines a finding is about and scrolls to the first. All the others stay on show. Only the search leaves lines out, and its cross or `Esc` brings them back.

**Strings** lists text of six characters or more, in ASCII and in UTF-16 of either byte order, in the order of the file. Base64 and hexadecimal that turn into readable text show it underneath, and the search and the chips look in that text too. The chips are **Links**, **Paths** (file names as well), **Encoded** and **Flags** (`name{...}`, the way capture-the-flag puzzles write their answers). The list can have half a million rows, so `createStrings` in `ui/panel.js` makes them in blocks of 50 and only near the part on show.

**Save as…** on a finding saves what follows the picture, or an unknown part of a PNG. The page sends the token and the name of the part. `save` in `index.js` checks that this was found, asks where with a Save dialog, and `extract` in `scan.js` reads the file again and refuses it when its SHA-256 is no longer the one that was examined. What follows the picture is saved from where it begins (`at` in `hidden.js`): a Samsung phone puts labels before the video of a moving photo, and with them no player opens it. The bytes are written as they are, with the mark that Windows gives a downloaded file (`Zone.Identifier`). The picture itself is refused as the place to save to. A program is offered with the ending `.bin`, so that a double click does not start it.

**The picture** (`ui/picture.js`) is drawn on a canvas as large as the well, not as large as the picture. A copy of at most 2560 pixels is used when the picture is shown smaller than it is. From 150% each pixel is a sharp square.

## Channels, bit planes and the lens

`ui/views.js` has the tools under the picture, the strip of small views over them, and the words behind **What am I looking at?** at the top left of the window, which is there while a view is on.

- **Channels** shows red, green, blue or, for a format with transparency, alpha as shades of grey. The transparency does not dim the other three, so a colour under fully clear pixels shows.
- **Bit planes** shows one of the eight bits of a channel, white where it is set. Bit 0 is the lowest.
- **The lens** shows the view only in a circle round the pointer, with the picture everywhere else. `+`, `-` and the wheel zoom about it.

1. The first view of a picture asks `pixels(token, exact)` for the values as they are in the file: `readImage` then leaves out the colour profile, whose conversion to sRGB changes the low bits. The picture is still turned upright, which moves the values and changes none, so that a view lies exactly over the picture. A file that changed since it was opened is refused with a notice.
2. The exact pixels go to a worker (`ui/planes.js`) and nothing else keeps them. There is one worker at a time, for the tab on show. It ends when another tab is shown, and a tab always starts as **Picture**.
3. The worker draws the whole view at most 2560 pixels wide, each point the mean of the pixels under it. One pass over the pixels counts four bits at once, and the counts of a channel are kept, so going from bit to bit does not read the pixels again.
4. When the zoom needs more than that, `picture.js` asks for the part in the well, with a quarter of its size more on each side to drag into.

Measured on 12 megapixels with an i7-10700K: the first view after 0.3 s, then about 30 ms from bit to bit, and 40 ms at 100%.

## When something is worth a look

A finding that turns up in ordinary pictures teaches people to ignore findings, so each rule was tried on 677 of them. 2.1% had a finding above a Note.

- **Saved again after it was taken**: the file has the date it was taken, and was written more than a minute later or names an editor (`EDITORS`).
- **Encoded text in a detail**: base64 or hexadecimal of at least 16 characters that turns into readable text, also in the text of a PNG.
- **Unusually long text in a detail**: over 1,000 characters, outside the details that are meant for long text (`WORDY`).
- The video of a moving photo, a comment and a place are Notes.

## Files

| File | Role |
|---|---|
| `index.js` | The open pictures, their tokens, the window, what the page may ask, and saving |
| `scan.js` | The checks that need the file, and taking something out of it. Each check logs how long it took. No Electron |
| `png-parts.js` | Unknown parts, what they hold, and hidden rows of a PNG. No Electron |
| `forensics.window.js`, `forensics.ipc.js` | The window with its Open and Save dialogs; the channels `forensics:*`, which refuse any other page |
| `ui/forensics.js` | The tabs, the checks of a tab, the keys |
| `ui/findings.js` | The words. No DOM, so it runs under plain Node in tests |
| `ui/layout.js` | The worker that reads the bytes. It answers twice, so the strings do not hold up the ribbon |
| `ui/strings.js` | Finding and decoding text. The worker and `ui/findings.js` use it |
| `ui/panel.js` | The panel with Findings, Details and Strings |
| `ui/picture.js` | The picture with its zoom, the view laid over it and the lens |
| `ui/views.js` | The tools, the strip and the words of the views |
| `ui/planes.js` | The worker that draws a channel or a bit from the exact pixels |

## Contracts

- Settings: `forensics` (a boolean, off by default) and `forensicsView.window` (where the window was last).
- A tab is dragged to another place in the row (`src/ui-shared/reorder.js`).
- Keys: `1` to `3` choose the view, `L` the lens, the left and right arrows the bit. `0` fits the picture, `+` and `-` zoom, `Ctrl+O` opens, `Ctrl+W` closes the tab.
- The debug log gets times, sizes and counts. It never gets a file name or text from a file.
- Text from a file goes into the page only as `textContent`.

## Testing

- `node test/run.js --only=forensics-scan,forensics-strings,forensics-findings,forensics-planes` takes about 20 s. `forensics-scan` needs `native/bin/exiftool`.
- `npx electron test/ui/forensics-shot.js` drives the real window through every state in both themes and saves screenshots in `test/shots/`. It takes about a minute.

## Known limits

- A message mixed into the pixels makes no finding. **Bit planes** and **Channels** can show it.
- Of a picture with 16 bits a channel, the views show the upper eight. A BMP with partly clear pixels can lose low bits, because it is read through a canvas.
- Strings finds letters of the Latin alphabet without accents. Text in other scripts is not listed.
- The list of strings ends after 500,000 or 16 million letters and says so. Pictures stored as plain pixels, such as a large BMP, can reach that, and their pixels can look like flags by chance.
- A file saved to a drive that is not NTFS, such as most USB sticks, does not get the mark of a downloaded file.
- Unknown parts are looked for only in a PNG. For the others, **Parts of the file** says "Not for JPG".
- Hidden rows of a PNG cannot be saved.
- An animated picture is not shown, because `readImage` refuses it. Its details and hashes are.
- The parts of a TIFF and a GIF are not followed, so **After the picture** says "Not for TIFF". A BMP that does not give its own size is not followed either.
- The rows of an interlaced PNG are not counted.
