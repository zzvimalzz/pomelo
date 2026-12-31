# Forensic

A window that examines pictures, one tab for each. It says what a file holds besides its picture, whether its name fits what it is, and what its details give away. It never changes a picture, never starts what it finds, sends nothing over the network and keeps nothing after the window closes. It writes a file only when the user chooses **Save as…**. It is off until the user switches on **Forensic** in **Settings > Customise**. Then Shift on a picture shows it between Edit and Compress.

## How it works

1. `src/app/drop-flow.js` offers the tool when the setting `forensics` is on and `examines(file)` holds for every dragged file. A drop calls `open(paths)`. A drop after the setting was switched off does nothing. An open window stays until it is closed.
2. `open(paths)` in `index.js` is served one call at a time. It looks only at the size of each file, gives it a random 32-byte token and shows the window at once. At most ten pictures are open, with those that are only compared. The page is told the name, the format and the size, never the path.
3. A tab is examined when it is first shown (`examine` in `ui/forensics.js`). The checks run side by side, and each fills in its part of the panel when it is done. **Checks** is open from the start: a check has a turning ring until its answer is there, then a tick, a dash when it is not for this kind of file, or a red cross when it failed or took too long. The answers come one after the other over the three seconds that the ribbon moves at least, but at once with `prefers-reduced-motion`. A file over 100 MB (`MAX_FILE`) is not read at all.

| Check | Where | What it gives |
|---|---|---|
| Bytes | `readFile` in `scan.js` | The file in one pass, with its MD5, SHA-1 and SHA-256 |
| Details | `readDetails`, the image editor's, handed in by `src/app/main.js` | Every tag that ExifTool reads, what the file is whatever it is called, and the quality and program that the tables of a JPG point to |
| Contents | `findHidden`, the image editor's, and `parts.js` | Where the picture ends, what follows it or stands before its pixels, a second picture stored with it, the video of a moving photo, comments and those that are not text, a second palette in a PNG, parts of a PNG, WebP or GIF that no standard knows, rows of a PNG that its header leaves out, frames of a GIF that reach past the picture, and for how long each frame of a GIF, WebP or PNG is shown |
| Layout | `ui/layout.js`, a worker | The ribbon and the quantization tables |
| Rows | `ui/jpg-rows.js`, in the same worker | Rows of pixels that a JPG holds past its height |
| Strings | `ui/strings.js`, in the same worker | The text in the bytes, what kind each piece is, and the words in one that was encoded |
| Picture | `readImage`, the conversion feature's, in its own process | The pixels, upright and in sRGB |
| Pixels | `ui/pixel-findings.js`, a worker | Whether the lowest bits hold a pattern, whether there is another colour under what is fully clear, and whether the last row says that Steganography PNG hid a file. For a PNG, BMP or TIFF |
| Pixels of an animation | `ui/frame-findings.js`, a worker | Whether a frame has something in it that is too faint to see. For a GIF, WebP or PNG |
| Files inside | binwalk, in a worker (`ui/box.js`) | Files anywhere in the file, such as a ZIP behind other data |
| Lowest bits | zsteg, in the same kind of worker | Text, files, packed data and what OpenStego hid, in the bits 0 to 3 of a PNG or BMP |
| Small picture | `ui/inside.js` | Whether the small picture in the EXIF data shows the same as the picture on show |

4. The bytes and the pixels go to the page in pieces of 16 MiB (`pieceOf` in `src/shared/core/pieces.js`), and the main process lets go of its copy when the page has them. The bytes go on to the two programs, then for a GIF or WebP to the check of its frames, and end there, so a tab keeps what was found and not the file.
5. `ui/findings.js` turns the answers into words. A finding is **Found**, **Worth a look** or **Note**, and says what is in the file, never what that proves. `list` gives the findings and `checks` what each check said. "Nothing found by the first checks" is shown only when every check finished.

**The ribbon** is the whole file in 96 bars, from its first byte to its last. The height is the entropy of the bytes under the bar. The colour says whether they are details, the picture, or something after it. Each part gets at least six bars, so a few bytes after a large picture can still be seen. Choosing a finding dims the other parts. While the picture is examined the ribbon is the progress (`ui/ribbon.js`): its bars move and turn pink up to the share of the checks that are done. That takes at least three seconds, however soon the checks end, and the findings are shown as they come. With `prefers-reduced-motion` nothing moves and there is no such minimum.

**Show in Details** marks the lines a finding is about and scrolls to the first. All the others stay on show. Only the search leaves lines out, and its cross or `Esc` brings them back.

**Strings** lists text of six characters or more, in ASCII and in UTF-16 of either byte order, in the order of the file. Base64 and hexadecimal that turn into readable text show it underneath, and the search and the chips look in that text too. The chips are **Links**, **Paths** (file names as well), **Encoded** and **Flags** (`name{...}`, the way capture-the-flag puzzles write their answers). The list can have half a million rows, so `ui/string-list.js` makes them in blocks of 50 and only near the part on show.

**Show** on hidden rows gives the picture with what its file leaves out, and **Hide** takes it away again (`reveal` in `ui/forensics.js`). The page asks for the bytes again, `ui/whole.js` puts the right size into its copy of them, and Chromium decodes that. The file is not touched. The tools for channels and bits work on the picture as the file gives it, so choosing one hides the rows again. For a GIF, it goes to the frame that is too large and shows all of it. The rows of a JPG are counted by reading its blocks without working out a pixel: a 28 MB photo takes 0.4 s on an i7-10700K, in the worker. A JPG stores whole blocks, so the rows shown can be up to 15 more than the picture had. Fewer rows than one line of blocks are not reported, because an ordinary JPG has them too.

**The small picture inside** is found through the `Thumbnail Offset` that ExifTool gives. Both pictures are made 32 x 32 grey points and compared in every position a picture can be turned or flipped to, because a camera held upright stores the small one lying down. Black bars round it are left out. Below .6, where 1 is the same, the card shows the two side by side.

**The pixels** are looked through once the details and the contents are read. The values of a still picture have to be those in the file. Without a colour profile the ones that came for the picture are, and `pixels` in `index.js` says so (`exact`). With one they are read a second time. They go to the worker, and nothing else keeps them. **Show** opens **Bit planes** or **Channels** where there is something to see, for a TIFF on its first page, the only one looked at. 12 megapixels take 0.25 s on an i7-10700K.

**Hidden content** takes a passphrase or none, for pictures you own or have permission to examine. It is there for a JPG or BMP, and nothing in it runs until **Extract** or Enter. Only what was typed is tried, spaces included. The field can stay empty, because no picture tells whether its file has a passphrase, and the answer then speaks of none. While it runs, the light of the first checks passes over the picture, and a bar with what is running, the time and **Stop** takes the place of the field (`ui/job-row.js`). That is to be seen for three seconds, however soon the answer is there, and nothing of the answer is shown or kept before. The bar fills up meanwhile. **Automatic** shares the three seconds between the methods, because most of them are done in milliseconds, and names only those that were tried. The work does not wait for it. With reduced motion there is no such time, and the bar comes only after a second. **Stop** or closing the tab ends it. Showing another tab does not, and the card of the file is there when the user comes back. With its tab still on show, the file opens in the explorer by itself. The files are kept in memory until the tab is closed, 16 MB for one picture (`ui/extraction.js`).

| Method | For | How |
|---|---|---|
| Steghide | JPG, BMP | `extract.wasm` in the box. It gives the name of the file, how it was encrypted and whether it was packed, and a checksum says that the passphrase was right |
| OutGuess | JPG | `ui/outguess.js`. An empty field stands for the key that OutGuess uses when it is given none |
| Jsteg | JPG | `ui/jsteg.js`. It needs no passphrase, so choosing it hides the field. It reads the program of 1993 and the later one of the same name (`lukechampine/jsteg`), whose files begin with a mark |
| F5 | JPG | `ui/f5.js`. An empty field stands for the passphrase that F5 uses when it is given none. It has to shuffle every number of the picture first, which takes most of the time |

**Automatic**, the default under **Method**, takes those that fit the picture one after the other until one gives a file. OutGuess and F5 keep nothing that tells a right passphrase from a wrong one: a wrong one gives nothing in most cases, and noise in a few. So Automatic takes what they give only when it is text or a known kind of file, and **Integrity** in the details says "Not known". The same goes for Jsteg. A file with its mark counts whatever its kind, and without one Automatic leaves what is shorter than 8 bytes, because 8 of 655 ordinary JPGs gave up to 3 bytes that read as text. Choosing the method shows whatever comes out, and what Automatic would have left is **Worth a look** and not **Found**: with Jsteg that is so in a third of ordinary JPGs.

The three readers are our own, written from how the programs work, and run in `ui/jpg-messages.js` with the numbers from `ui/jpg-rows.js`. With a wrong passphrase Automatic takes 3 s for a JPG of 12 megapixels and 8 s for one of 25 on an i7-10700K, and about 155 and 450 MB while it runs: 2 bytes for each number and another 4 for the order of F5. More than 160 million numbers, which is about 1 GB, are not read. The worker is stopped after 30 s and ends with the search.

A passphrase goes to a worker, for steghide as the program's standard input. It stays out of the command line, IPC, logs and files, the field is emptied when the work starts, and its bytes are overwritten after it.

**Deep analysis** holds the checks that take seconds, with a box for each that fits the picture. Nothing in it runs until the user presses its button, which is **Stop** while they run. They run one after the other (`ui/deep.js`), and the picture can be used meanwhile. **Checks** lists them from the start as "Not run yet". This section and Hidden content are there as soon as the picture is, and can be started when the first checks are done. The same light passes over the picture while Deep analysis runs, unless another view is on show. The first finding opens by itself. Stopping or a failure takes no finding away that an earlier run made. While it runs no file is taken out of the same picture, and the other way round.

| Check | For | What it does |
|---|---|---|
| JPEG steganography | JPG | Looks at the numbers the picture is made of, in the order of the file, for the traces of a message written into them one after the other (`ui/jpg-signs.js`). A JPG that is not stored in one run is "Not for this JPG" |
| Extended pixel analysis | PNG, BMP | zsteg in the seven orders that it does not try by itself, such as down the columns. `ui/low-bits.js` puts the first 2,048 pixels of each order into a row, and zsteg reads the bits 0 to 3 of those. About 5 s on an i7-10700K |
| Hidden codes | every picture | `hiddenCodes`, the conversion feature's, on the exact pixels of the first page or frame: QR codes and barcodes in one channel, or in the bits 0 and 1 of a PNG or BMP, that cannot be read in the picture itself. 0.6 s for a small picture, up to 10 s and 1 GB for 24 megapixels, 30 s at most |
| Frame comparison | more than one frame | Whether a frame has pixels that neither of its neighbours has (`ui/frame-findings.js`) |

Hidden codes needs the PDF engine and says so without it, which is not a failure. `codes.js` runs one search for each picture. **Stop**, closing the tab or closing the window ends the Python program. What a code says is only text: it is never a link, characters that cannot be seen are shown as signs, and **Save as…** keeps them. At most 100 codes of 4,096 characters are taken.

**Open** on a card shows what is in a ZIP, or the file that came out of the pixels, in the explorer below.

**The box** (`ui/box.js`) runs binwalk, zsteg and the extraction part of stegseek as WebAssembly, in a worker of the sandboxed page. A program gets the picture, for zsteg also Ruby's own files, in memory and can only read them. It has no way to a file of the PC, the network or another program, because `box.js` answers only the calls for files, a clock, random numbers and an end. It is stopped at 1 GB of memory, which `tools/build-forensic-tools.py` writes into the program, at 8 MB of output (16 MB for an extraction), and after 20 s (binwalk) or 30 s (zsteg or extraction). Closing the tab stops it as well. The two automatic tools run one after the other once the other checks are done (`look` in `ui/byte-checks.js`), and the picture can be used meanwhile. binwalk takes about 10 ms for most pictures, zsteg about 0.7 s.

zsteg looks at the first 256 bytes of each kind of bits, which are in the first 2,048 pixels, but would load the whole picture for them: 345 MB for 12 megapixels. `ui/first-rows.js` therefore makes it a small picture of those rows, from the same bytes and with the same colours, and zsteg needs about 60 MB for a picture of any size. The rows of an interlaced PNG are spread over the whole file, so that one is unpacked piece by piece.

What the programs print is filtered in `ui/byte-checks.js`. Of binwalk's answers `filesIn` keeps the kinds of files somebody might hide, when binwalk is at least fairly sure and no other check has named that place. Of zsteg's `bitsIn` keeps a text that reads like one, a file by its first bytes, and packed data that opens.

`tools/build-forensic-tools.py` makes the programs on Linux from pinned sources and compares their answers with those of the originals. `tools/fetch-tools.js` puts them in `native/bin/forensic`.

**Save as…** on a finding saves what follows the picture or stands before its pixels, a second picture stored with it, the small picture inside, or an unknown part. The page sends the token and the `id` of what to save, or for what the sandboxed programs found its place in the file or the bytes themselves (at most 16 MB, of a kind in `FOUND_BY_PAGE`). `save` in `index.js` checks that `offers` or `handed` in `scan.js` has it, asks where with a Save dialog, and `extract` in `scan.js` reads the file again and refuses it when its SHA-256 is no longer the one that was examined. What follows the picture is saved from where it begins (`at` in `hidden.js`): a Samsung phone puts labels before the video of a moving photo, and with them no player opens it. The bytes are written as they are, with the mark that Windows gives a downloaded file (`Zone.Identifier`). The picture itself is refused as the place to save to. A file out of a ZIP is offered under the last part of its own name, without the characters that Windows refuses or that turn letters round (`saved-name.js`). A program gets the ending `.bin`, so that a double click does not start it.

**The picture** (`ui/picture.js`) is drawn on a canvas as large as the well, not as large as the picture. A copy of at most 2560 pixels is used when the picture is shown smaller than it is. From 150% each pixel is a sharp square. A frame that takes the place of another is drawn without the graphics card (`drawAnother`), because Chromium keeps up to 300 MB of the bitmaps the card has drawn, also after the window is closed.

## The file explorer

**Open** puts a card over the window (`ui/explorer.js`) with the files at the left and the chosen one at the right, so they can be read without being saved. It works for a ZIP wherever it was found: after the picture, before its pixels, in an unknown part, in the lowest bits or anywhere in the file. `take` in `ui/byte-checks.js` gets its bytes, for a place in the file through `found` in `index.js`, which reads and checks the file as **Save as…** does.

1. `ui/unzip.js`, a worker, reads the list at the end of the ZIP and stays until the card is closed. It takes out one file at a time, when it is chosen, with Chromium's `DecompressionStream`: stored and deflated files, not locked, locked in the old way (ZipCrypto) or with AES. The ZIP is hostile input, so each size and place in it is compared with its length, and unpacking stops at the size the list gives. A file of up to 16 MB comes whole, and its checksum is compared before anything is shown. Of a larger one, up to 1 GB, the page asks for pieces of 1 MB (`piece`). A packed file can only be read from its start, so a reader goes on where it stopped, and going back starts again. `ui/contents.js` keeps the last eight pieces, so a file of 700 MB takes no more memory than one of 16 MB. `ui/opened-zip.js` is the page's side of that worker. When a ZIP cannot be opened its card says why, and **Save as…** still gives the ZIP.
2. `ui/explorer-list.js` shows the files in their folders, as a list or as tiles with a small picture of each. Over 12 files there is a search. At most 10,000 files are listed. `ui/roll.js` makes only the rows near the part on show. The strip over them (`ui/explorer-strip.js`) is the ZIP from its first byte to its last, with the place of the chosen file in pink and the entropy of its bytes as the height.
3. `ui/explorer-file.js` shows the chosen file. `ui/describe.js` says what it is by its first bytes, not by its name. The last file that was chosen wins when an earlier one is still being unpacked.
4. A locked file has a field for its passphrase, and nowhere else is a ZIP's passphrase asked for. One that opens a file is tried on the others, so a ZIP with one passphrase asks once. It is let go when the card is closed.
5. A ZIP in the ZIP opens in the same card, however deep it is. The list shows the files of the ZIP one is in. Opening another ZIP closes those below it. The path at the top leads back to each, and the button beside it copies the path down to the chosen file. A ZIP that holds nothing but another ZIP is passed through, fifty at a time, and such a chain is listed as one tree with lines (`tree` in `ui/explorer.js`, `ties` in `ui/explorer-list.js`). A deep tree moves to the left as it is scrolled down, so its names stay readable. The one on show and its neighbours keep their worker. The others give it up and hold only their bytes and passphrases until they are needed (`rest` in `ui/opened-zip.js`). Together they may take 256 MB.

| Kind | What is shown |
|---|---|
| Text | Always as text, 256 KB a page, with the page number under it. **Copy text** takes all of it, or the page on show when the file is over 16 MB |
| Web page | The page without anything that runs, loads or leads away, and its source under **Text** |
| Picture | The picture, up to 50 megapixels. A JPG, PNG or BMP larger than the screen is drawn from a copy of that size, because Chromium keeps large pictures in memory after they are closed. **Examine** opens it in a tab of its own |
| PDF | Its pages, drawn by pdf.js, those in view only. Links and forms do nothing |
| Sound | A player. A WAV or MP3 shows its wave, however long it is |
| Anything else | Its bytes. A program is marked **Never run** |

Every file but a ZIP also has **Hex**, the whole file in lines of 16 bytes, and **Details**: its kind, exact size and folder, the ZIP it is in and how it is encrypted there, whether its checksum is right, and its MD5, SHA-1 and SHA-256.

**A web page** (`ui/sealed-page.js`) is parsed without running, and only the elements and attributes on a list are copied into a sealed frame. The frame has no `allow-scripts`, and a rule of its own that allows nothing but styles and pictures that are in the page itself. An address in a link is dropped, so a click leads nowhere. What gets past the copying is stopped by the frame, and what gets past the frame by the window's session, which is offline. Chromium writes "Applying inline style violates" to the console for each style that is parsed. The styles are applied afterwards.

**A sound** gets a wave only when it is a WAV or MP3, because the length that another format claims need not be true: a FLAC of 10 KB that claimed one second unpacked to 700 MB. For the same reason a WAV that holds compressed sound gets none. The sound is unpacked in slices one after the other, and the wave grows in from its start as they come, behind a low ripple. Over 7 MB each of its 220 bars is a sample of 32 KB (`whole` in `ui/sound-wave.js`), so two hours take about a second. An MP3 with a changing bit rate says in its `Xing` header where each hundredth of its time begins, and the bars follow that. The wave is dragged to move through the sound. Over 90 seconds there is a second wave under it, of the part that is played, which is dragged like a tape (`ui/sound.js`).

**A large file** that is saved, examined or hashed goes to the main process piece by piece (`pour` in `index.js`, `pour.js`) and is never whole in memory. **Save as…** writes it under another name in the same folder and puts it in place once its checksum is right, so a file that was there survives a damaged one. A long one shows how far it is on its button, which stops it (`ui/explorer-save.js`), and goes on while other files are looked at. Closing the explorer ends it. A file over 1 GB is not opened, but it can be saved in this way. Before anything is written the drive must have room for the size the ZIP gives. **Details** makes the hashes of a large file when it is opened. A picture, sound, PDF or ZIP over 100 MB is not shown as what it is, because Chromium needs all of it at once.

**Examine** hands the picture over in the same way, at most 100 MB, and the main process checks by the first bytes that it is one. It is written to a folder in the temp folder, because ExifTool and the tools work on files, and the picture gets a tab like any other. The folder goes when its tab or the window is closed. `sweep`, called at the start of Pomelo, removes those that a crash left behind. The same picture twice shows the tab that is there.

## Frames and pages

An animated GIF, WebP or PNG and a TIFF with several pages have a panel at the left (`ui/frames.js`) with a small picture of each frame or page. The wheel, the scroll bar or a drag scrolls through them, and a click goes to one. A click on the number over them selects it, and another one with `Enter` goes there. With the focus on the panel the arrow keys, `Page Up`, `Page Down`, `Home` and `End` work as well. **Play** shows the frames with the times in the file, and the panel follows as long as the frame on show is in view. A time of a hundredth of a second or less is played as a tenth, as browsers do. The pages of a TIFF are not played.

1. The first frame or page comes from `pixels(token, exact, page)`, as any picture does. `readImage` gives one page of several only when it is asked for one by its number. The picture editor does not ask, so it goes on refusing them.
2. When another frame is asked for, the page gets the bytes of the file again and hands them to a worker (`ui/frame-reader.js`), where Chromium's `ImageDecoder` decodes one frame at a time. It ends when another tab is shown. A page of a TIFF comes from the main process. Each worker holds the whole file: `ImageDecoder` makes a copy of bytes that are not handed over to it, also of shared ones. It also keeps every frame it decodes, unless they are asked for in order from the first, so the reader decodes the first frame before the second.
3. Each frame is given as it is shown, with what the frames before it leave standing. The old one is freed when the next is in its place, and while one is on its way only the last that was asked for is remembered (`goTo` in `ui/forensics.js`).
4. A decoder that goes back starts again from the first frame, so the small pictures have a worker of their own and never hold up what is played. Of an animation with up to 120 frames (`SHORT` in `ui/frames.js`) all of them are made once, those in view first, and kept, and the worker ends. Of a longer one, and of the pages of a TIFF, only those in view and a page of the panel further on are made, one at a time, and those over 30 places away are let go. The worker of a longer one stays, because opening it again would make the next scroll wait. A GIF with 54,028 frames of 60 x 60 pixels shows any part of the panel after 0.3 s and goes to any frame in 0.4 s, on an i7-10700K.
5. The view that is on, the lens, the zoom and the histogram go along to the next frame. The exact values of a frame come from the same worker. Chromium changes the colour of pixels that are not solid, so a frame of a WebP that has any is read by the main process instead (`exact` in `ui/pictures.js`). That decodes every frame before it: 1 s for the hundredth of 1000 x 1000 pixels.

## The video of a photo

A phone can save a photo with a second or two of video. The bar over the tools (`ui/movie.js`) plays it in the place of the photo, and at its end the photo is back. The bar belongs to the photo, so a view hides it.

- Samsung and Google put the video behind the picture, or in an `mpvd` box of a HEIC (`boxesEnd` in the image editor's `hidden.js`).
- An iPhone keeps it in a `.MOV` beside the picture. `liveOf` in `scan.js` looks for one with the name of the picture in the same folder, and takes it only when both have the same `Content Identifier`. The user opened only the picture, so the page is told the name of the `.MOV` and gets its bytes when **Play** is chosen.

`video` in `index.js` gives the bytes like those of the picture, at most 100 MB. The page plays them from memory, which is why `media-src` in `ui/forensics.html` allows `blob:`.

## The views and the lens

`ui/views.js` has the tools under the picture, the strip of small views over them, and the words behind **What am I looking at?** at the top left of the window, which is there while a view is on.

- **Channels** shows red, green, blue or, for a format with transparency, alpha as shades of grey. The transparency does not dim the other three, so a colour under fully clear pixels shows.
- **Bit planes** shows one of the eight bits of a channel, white where it is set. Bit 0 is the lowest.
- **Error levels** shows what changes when the picture is saved as a JPG of quality 90, 20 times stronger. It is for a JPG only, and its tool is not there for anything else.
- **Noise** shows how far the brightness of each pixel is from the middle one of the nine round it, 12 times stronger.
- **Spectrum** shows how much of each repeating pattern is in the picture (`ui/spectrum.js`), the slow ones in the middle. It takes the middle 1024 x 1024 pixels, with the edges faded out, and is always that size. White is what one point in a thousand reaches, so faint dots show in a plain picture too.
- **Compare** and **More** have views of their own, described below.
- **The lens** shows the view only in a circle round the pointer, with the picture everywhere else. `+`, `-` and the wheel zoom about it. It is off for the spectrum, which does not lie over the picture but stands in its place (`stand` in `ui/picture.js`).

1. The first view of a picture asks `pixels(token, exact)` for the values as they are in the file: `readImage` then leaves out the colour profile, whose conversion to sRGB changes the low bits. The picture is still turned upright, which moves the values and changes none, so that a view lies exactly over the picture. A file that changed since it was opened is refused with a notice.
2. The exact pixels go to a worker (`ui/planes.js`) and nothing else keeps them. There is one worker at a time, for the tab on show. It ends when another tab is shown, and a tab always starts as **Picture**.
3. The worker draws the whole view at most 2560 pixels wide, each point the mean of the pixels under it. One pass over the pixels counts four bits at once, and the counts of a channel are kept, so going from bit to bit does not read the pixels again. Error levels and noise are worked out in bands of 1024 rows, so a second picture is never whole in memory.
4. When the zoom needs more than that, `picture.js` asks for the part in the well, with a quarter of its size more on each side to drag into. For error levels that part is saved with one more block of the JPG round it, which gives the same values as saving the whole picture.

### More

`ui/more.js` has the table of these views, their words and which of them fit a picture. `ui/more-planes.js` draws them, in the worker of `planes.js`. The strip has a small view of each, and those that are slow to get come last.

| View | For | What it shows |
|---|---|---|
| Palette | A PNG with a palette | The number of each colour as grey, up to the highest number in use |
| Lower 8 bits | A PNG with 16 bits a channel | The lower byte of each value |
| On white, On black | Transparency | The picture laid on that colour |
| Average | An animation | The mean of all frames, from its darkest value to its brightest |
| Brightest | An animation | The highest value of each point in any frame |
| Smaller | Every picture | One pixel out of every 2 to 8 in both directions. The step is the smallest one at which the same pixel of each square stands out from the rest, more than twice as far as usual. Without one it is every second pixel |
| Repeats | Every picture | The picture minus itself, moved sideways by the shift that leaves the least, from 16 pixels to a third of the width |
| Faint yellow | Every picture | How far blue is below the lower of red and green, 12 times stronger, dark on white |

- Chromium gives the colours of a palette and eight bits of 16, so `ui/png-rows.js`, a worker, unpacks the rows of the file itself. Width, height and depth have to be those of the picture on show, and unpacking stops at the length they lead to. An interlaced PNG, and one that has to be turned upright, do not have these two views.
- Average and Brightest come from `ui/frame-reader.js`, which adds up one frame at a time. In a file that is cut off, the frames before the break count. A line moves under the strip meanwhile, and `Esc` or another tool stops it.

### Compare

`ui/compare.js` compares the picture on show with others. The panel at the left, in the place of the frames, lists the other tabs with what is said about each: **The same**, **1 pixel differs**, **2,310 pixels differ**, from one per cent on **15 % differs**, or **Different size**. Transparency counts too.

- A picture that is dropped or opened while Compare is on joins the list without a tab. One that is dropped alone is chosen, several are shown together. The button with the fingerprint, **Examine**, gives it a tab. Its file in the main process is let go when it is taken out or the last tab closes.
- The cross on a picture, or `Delete`, takes it out of the list. A tab stays open, and dropping its file puts it back. The picture on show has no cross.
- **All** is at the top from two others on, and is what Compare opens with. The eye on a picture leaves it out of All, side by side and in the difference, until it is pressed again or Compare is closed. One other picture has to stay.
- **Side by side** (`ui/beside.js`) shows two halves, or all the pictures in a grid with as many columns as make them largest (`grid` in `ui/placing.js`). Each has a `forensicsPicture` of its own. The one that is moved tells the others its zoom against its own fit and the point in the middle, so pictures of different sizes move together as well. A picture that is smaller than its place stays whole inside it, and a larger one keeps it filled (`held` in `ui/placing.js`).
- The pictures beside it are first decoded as copies of the size they are shown in. When one is zoomed past its copy, the picture itself is read. In a grid all of them together have at most 48 megapixels.
- The canvases beside it are drawn without the graphics card while the well has under two megapixels, because Chromium keeps a second copy of every picture that the card has drawn.
- **Difference** is there for pictures of the same size. It shows how far the furthest value of each pixel is from the other picture, stretched to the largest there is. For all of them each is stretched by itself and the strongest is shown, so a faint one stays visible beside a strong one. The words over it say how many were used, as in **a.png and 3 of 4 others**. When it is drawn smaller each point shows the furthest pixel under it and not the mean, or a single pixel would vanish.
- The others are read one after the other. The exact pixels of each go to the worker of the views, which counts what differs and lets them go. It keeps one difference, a byte for each pixel.

Measured on 12 megapixels with an i7-10700K: the first view after 0.3 s, then about 30 ms from bit to bit, and 40 ms at 100%. Error levels take about 0.8 s, noise 0.4 s and the spectrum 0.3 s. A view under More takes about 0.4 s. The first picture to compare with takes 0.5 s, each further one 0.2 s and the difference 40 ms. The window then takes up to 0.7 GB with four pictures of that size, and 0.9 GB with ten of them zoomed in together.

## When something is worth a look

A finding that turns up in ordinary pictures teaches people to ignore findings, so each rule was tried on 677 of them. 2.1% had a finding above a Note.

- **Saved again after it was taken**: the file has the date it was taken, and was written more than a minute later or names an editor (`EDITORS`).
- **Encoded text in a detail**: base64 or hexadecimal of at least 16 characters that turns into readable text, also in the text of a PNG.
- **Characters that can't be seen**: at least 8 in a row in a detail. An emoji flag has up to 6.
- **The small picture inside differs**: 75 pictures had one. 74 came to .74 or more, and one that showed another crop to .05.
- **A frame too short to see**: on show at most a quarter as long as the middle one, when that is 0.1 s or more. None of 222 animated pictures had one.
- **A pattern in the lowest bits**: in squares of 32 x 32 pixels, one of the bits 0 to 2 is in order while the bit over it is noise. At least 8 such squares, or 4 when they are a tenth of the picture. Of 838 PNG, BMP and TIFF files one had it, a scanned poster. A picture with a palette is not looked at, because the numbers of its colours mean nothing.
- **A pattern too faint to see**: where the frame before and the one after are the same, the frame differs from them by at most 2 in each channel, everywhere by the same step, in at least 200 pixels, and at most a quarter of the frames have any. None of 231 animated pictures had it. In a still picture there is nothing to compare with, and smooth shading looks the same.
- **Colour under the clear parts** is a Note: more than 1,000 fully clear pixels, over 8 pixels away from anything that can be seen, have another colour than most. One picture of the 838 had it.
- **Frame times that spell text**: at least 8 frames, each on show for as many hundredths of a second as the code of a letter, and half of the times different. None of the 222 had that either.
- **Another picture stored with it**: the list that a phone puts in its JPG names a full picture. Its previews and gain maps are left out.
- **Files inside** and what is **in the lowest bits**: the two programs were run on 512 ordinary pictures, 263 of them PNG or BMP, and none had a finding.
- **JPEG steganography**: of the numbers other than 0 and 1 in the blocks, those that differ only in the lowest bit are as frequent as each other, among the first 800 and among the first 1,600 (chi-square, p over .01 at both). None of 134 ordinary JPGs had it. A message of 200 bytes or more that was written in the way of Jsteg has it.
- **Extended pixel analysis**: so many orders make up more texts by chance, so a text needs two words, or 24 letters. None of 247 ordinary pictures had one.
- **Hidden codes**: a barcode counts only when it is read as the same one at one and a half times the size, because the rows of a table can be read as one. None of 184 ordinary pictures had a code after that.
- **A frame that differs from the others**: at least 16 pixels that the frames before and after agree on and this one does not have, in at most one of eight frames. The first and the last frame are left out. None of 14 ordinary animations and 12 pieces of film had it.
- Hidden rows, unknown parts and what stands before the pixels were looked for in 362 GIFs, 272 WebPs, 944 JPGs, 8 BMPs and 6 TIFFs that nobody had hidden anything in, and none was found.
- **Unusually long text in a detail**: over 1,000 characters, outside the details that are meant for long text (`WORDY`).
- The video of a moving photo, that a photo was taken as a Live Photo, a comment and a place are Notes. Comments that are not text are worth a look.

## Files

| File | Role |
|---|---|
| `index.js` | The open pictures, their tokens, the window, what the page may ask, and saving |
| `saved-name.js` | What a file is called when it is saved. No Electron |
| `scan.js` | The checks that need the file, taking something out of it, and what kind of file came out. Each check logs how long it took. No Electron |
| `parts.js` | Unknown parts of a PNG, WebP or GIF, what they hold, for how long each frame is shown, and the rows or columns that a PNG or a GIF leaves out. No Electron |
| `forensics.window.js`, `forensics.ipc.js` | The window with its Open and Save dialogs; the channels `forensics:*`, which refuse any other page |
| `ui/forensics.js` | The tabs, the checks of a tab, the keys |
| `ui/findings.js` | The words. No DOM, so it runs under plain Node in tests |
| `ui/ribbon.js` | The ribbon, also as the progress of the checks |
| `ui/layout.js` | The worker that reads the bytes. It answers bit by bit, so the rows and the strings do not hold up the ribbon, and hands the bytes back last |
| `ui/jpg-rows.js` | How a JPG is built, the numbers in its blocks, and counting its rows. For three workers |
| `ui/inside.js` | Comparing the small picture inside with the one on show |
| `ui/pixel-checks.js` | The checks that need the pixels, and ending what takes too long |
| `ui/pixel-findings.js`, `ui/frame-findings.js` | The workers that look through the pixels of a still picture and of an animation |
| `ui/box.js` | The worker that runs a WebAssembly program with nothing but the files it is given |
| `ui/byte-checks.js` | Starting `layout.js` and the sandboxed programs, ending what takes too long, and which of their answers count |
| `ui/first-rows.js` | The small picture of the first rows, which is all zsteg looks at |
| `ui/png-parts.js`, `ui/png-rows.js` | Taking a PNG apart and unpacking its rows, and the worker that reads its palette numbers and lower bytes |
| `ui/low-bits.js` | The worker that reads the pixels in any order, for what was found in the lowest bits and for Extended pixel analysis |
| `ui/whole.js` | Decoding a picture with what its file leaves out |
| `ui/strings.js` | Finding and decoding text. The worker and `ui/findings.js` use it |
| `ui/panel.js`, `ui/lines.js`, `ui/string-list.js` | The panel with Findings and Details, a line of it, and its list of strings |
| `ui/finding-card.js` | The card of one finding and its buttons |
| `codes.js` | One search for hidden codes for each picture, and ending it. No Electron |
| `ui/deep.js`, `ui/deep-analysis.js` | Running the checks of Deep analysis and what each said, without a DOM; and its section |
| `ui/jpg-signs.js` | The worker that looks for the traces of a message in the numbers of a JPG |
| `ui/job-row.js` | The row that says what is running and for how long |
| `ui/extraction.js` | Taking a file out with one method after the other, and the files that are kept. No DOM |
| `ui/jpg-messages.js`, `ui/outguess.js`, `ui/jsteg.js`, `ui/f5.js` | The worker that takes out what OutGuess, Jsteg or F5 hid in the numbers of a JPG, and the three readers |
| `ui/hidden-content.js` | The Hidden content section: the field, Stop and what it answers |
| `ui/explorer.js`, `ui/explorer.css` | The card of the explorer, the path into ZIPs in ZIPs, and closing it |
| `ui/explorer-list.js`, `ui/explorer-strip.js` | The files as a list or tiles with the search, and the strip over them |
| `ui/explorer-file.js`, `ui/previews.js` | The chosen file with its views, and its picture or pages |
| `ui/sound.js`, `ui/sound-wave.js` | Playing a sound, and its wave with the time line |
| `ui/explorer-save.js` | The button that saves a file, shows how far it is and stops it |
| `ui/sealed-page.js` | A web page without anything that could run, load or lead away |
| `ui/describe.js` | What kind a file is and which views fit it |
| `ui/roll.js` | A list of any length that makes only the rows near the part on show |
| `ui/opened-zip.js`, `ui/mixed.js` | The page's side of the worker with a ZIP, and the entropy of bytes |
| `ui/contents.js`, `pour.js` | The contents of a file of a ZIP, in pieces when it is large, and what takes those pieces in the main process |
| `ui/unzip.js`, `ui/aes.js` | The worker that lists a ZIP and takes out its files, and AES, which Chromium has only in a counting order that ZIPs do not use |
| `ui/fetch.js` | Getting the bytes, the pixels and what was found from the main process, piece by piece |
| `ui/pictures.js` | Decoding what a tab shows: the picture, a frame, a small copy, the exact values |
| `ui/picture.js`, `ui/placing.js` | The picture with its zoom, the view laid over it and the lens, and the sums of where it stands |
| `ui/views.js` | The tools, the strip and the words of the views |
| `ui/more.js`, `ui/more-planes.js` | Which views More has and what they read from the file, and drawing them and the difference |
| `ui/compare.js`, `ui/beside.js` | The list of the pictures to compare with and how much of each differs, and those pictures beside the one on show |
| `ui/frames.js`, `ui/frame-reader.js` | The panel with the frames and pages, with playing them, and the worker that decodes a frame |
| `ui/movie.js` | The bar that plays the video of a photo |
| `ui/worker.js` | Keeps a worker that answers questions about one picture or ZIP. The workers for layout and for the sandboxed programs are started in `ui/byte-checks.js` |
| `ui/planes.js`, `ui/spectrum.js` | The worker that draws a view from the exact pixels |

## Contracts

- Settings: `forensics` (a boolean, off by default) and `forensicsView.window` (where the window was last).
- A tab is dragged to another place in the row (`src/ui-shared/reorder.js`).
- Keys: `1` to `8` choose the view, `L` the lens, the left and right arrows the bit or the view under More. In Compare the up and down arrows choose the other picture, or all, and `Delete` takes it out. `0` fits the picture, `+` and `-` zoom, `Space` plays the frames or the video, `,` and `.` go to the frame before and the next, `Ctrl+O` opens, `Ctrl+W` closes the tab.
- The debug log gets times, sizes and counts. It never gets a file name or text from a file.
- Text from a file goes into the page only as `textContent`. The one exception is a web page, in its sealed frame.
- In the explorer the arrow keys, `Home` and `End` choose a file, left and right fold a folder, `Enter` opens a ZIP, `Space` plays a sound and `Esc` closes. In a sound left and right move by five seconds, or a twentieth of a short one, `Page Up` and `Page Down` by a minute, and `Home` and `End` to its ends.
- Pictures that were opened with **Examine** are in `pomelo-*.forensic.d` in the temp folder while their tab is open.

## Testing

- `node test/run.js --only=forensics-scan,forensics-strings,forensics-findings,forensics-planes,forensics-more,forensics-pixel-findings,forensics-frame-findings,forensics-unzip,forensics-pour,forensics-explorer,forensics-extraction,forensics-jpg-messages,forensics-deep,forensics-box` takes about 45 s. `forensics-scan` needs `native/bin/exiftool`, `forensics-box` `native/bin/forensic`.
- `npx electron test/ui/forensics-shot.js` drives the real window through every state in both themes and saves screenshots in `test/shots/`. It takes about seven minutes. `npx electron test/ui/forensics-deep-shot.js` does the same for Deep analysis, with a reader of its own in place of the engine, in about a minute.
- `node test/integration/python/read-picture.test.js` looks for hidden codes with the real reader, and needs the PDF engine.

## Known limits

- An automatic check can miss a message that is encrypted or spread evenly over the lowest bits. It also misses text one step brighter than what is round it in a still picture, which smooth shading looks like too. **Bit planes** can show the second.
- JPEG steganography sees only a message that was written from the start of the picture. One that is spread over it, as steghide and newer programs do, or a short one leaves no such traces.
- Frame comparison finds nothing in an animation where something moves in every frame, because then every frame has pixels of its own.
- Hidden codes does not read a tilted barcode, nor every one of several barcodes in one picture. Of a TIFF or an animation it reads the first page or frame.
- Error levels, noise and the spectrum make no finding. What they show has ordinary causes as well, which **What am I looking at?** names.
- The pixels of a still WebP or GIF, and those of the later pages of a TIFF, are not looked through for a finding. An animation is looked through only for what is too faint to see, and for 30 s at most. A GIF with 54,028 frames takes 11 s on an i7-10700K.
- The video of many phones is HEVC, which Chromium plays only with the help of the graphics card. Without it the window says that the video can't be played here.
- Of a picture with 16 bits a channel, the views show the upper eight, except Lower 8 bits. A BMP with partly clear pixels can lose low bits, because it is read through a canvas.
- In a grid of large pictures, those beside the one on show get less sharp when they are zoomed in far. Choosing one of them shows its exact pixels.
- Palette and Lower 8 bits are for a PNG only. A file is open once, so comparing a picture with itself needs a copy of it.
- Strings finds letters of the Latin alphabet without accents. Text in other scripts is not listed.
- The list of strings ends after 500,000 or 16 million letters and says so. Pictures stored as plain pixels, such as a large BMP, can reach that, and their pixels can look like flags by chance.
- A file saved to a drive that is not NTFS, such as most USB sticks, does not get the mark of a downloaded file.
- Unknown parts are looked for in a PNG, a WebP and a GIF. For a TIFF, HEIC or AVIF, **Parts of the file** says "Not for TIFF".
- binwalk does not look inside a picture that is whole, so a file in an unknown part of a PNG is shown only as that part. A cut-off BZIP2 file at the very end keeps it busy until it is stopped.
- What was found in the lowest bits column by column from the bottom, or in a PNG with 16 bits a channel, cannot be saved.
- Hidden rows can be shown and not saved.
- A file over 1 GB in a ZIP can be saved, not opened.
- A TIFF or HEIC in a ZIP is not shown by the explorer, because Chromium does not decode it. **Examine** opens it.
- A web page in the explorer has no pictures from other files of its ZIP.
- A ZIP that is packed with something else than Deflate, such as Deflate64, BZIP2 or LZMA, is not opened, nor is one in several parts.
- binwalk does not know a ZIP that is locked with AES. One that comes right after the picture or in an unknown part is found without it. With other bytes before it, it is shown as unknown data and can only be saved.
- In a ZIP that is locked in the old way, a wrong passphrase looks the same as a file that is damaged.
- OutGuess, Jsteg and F5 are read from a JPG that is stored in one run, not from a progressive one. What OutGuess wrote with its error correction (`-e`) comes out as noise.
- Nothing can tell that a picture holds a file of steghide, OutGuess or F5 when the passphrase is not known.
- The rows of a progressive JPG and of an interlaced PNG are not counted. **Parts of the file** says "Not for this JPG".
- A damaged JPG can seem to hold more rows than it says, because its pixels are read wrongly after the damage.
- A first frame of a GIF that is larger than the picture makes no finding, because programs that show it make the picture larger for it.
- A small picture that shows only part of the picture, and looks much like the whole of it, is taken for the same.
- An animated PNG with partly clear pixels can lose low bits in the views, because its frames are read by Chromium only.
- A still picture that an animated PNG keeps for programs that cannot play it is not shown when it is not one of the frames.
- A BMP that does not give its own size is not followed.
