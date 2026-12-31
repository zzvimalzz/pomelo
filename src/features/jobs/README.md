# Jobs

Runs conversions in parallel and shows them in the toast in the bottom-right corner: a card per file with a progress ring, or one summary card when more than three are running.

## How it works

`Jobs` (`jobs.js`) takes a `convert(src, to, { onProgress, signal, password })` function and queues one job per file and target, three at a time. A job starts beside others only with 1 GB of memory free (`ROOM`), and a video (`kinds.video`) beside another only with 3 GB for each (`VIDEO_ROOM`); otherwise it waits for one to end. The app hands in one that runs in the conversion process. Each job has an `AbortController`; the X on a card, or on the summary, aborts it. `view()` turns the state into the cards the toast draws; the app sends it to the window on every `change` event. A job whose target is `compress` has words of its own (**Waiting to compress**, **Compressing…**, **Couldn't compress**), and its finished card starts with how much smaller the file is, rounded down (`74% smaller · Saved next to the original · click to show`). A job that finishes with no output means the result was not at least 5% smaller and was removed: its card is an info card, **Already small**. A summary of a batch made only of compress jobs says **Compressing 2/4 files**, then **4 files compressed** (a file that was already small counts as compressed) or **3 compressed · 1 failed**; a batch that mixes compressions and conversions keeps the conversion words. A compress job that fails with an error whose `plainCopy` is `signed` or `pdfa` (the copy would lose a signature or the PDF/A label) turns into an info card that is a button: **name is signed** or **name is a PDF/A file**, then **The compressed copy won't be signed · click to compress anyway**. A click starts the job again with `plainCopy` and a copy of its password, which the failed job keeps until its card goes. Only the stack shows this card: a summary shows the reason. A finished card says where its file went (`savedTo`): **Saved next to the original** when the output sits in its source's folder, **Saved in <folder>** when it went to the output folder chosen in Settings, and **Saved** for a batch split between both.

An info card can carry an `onClick`: the toast then shows it as a button (a pointer, a longer stay) and a click calls `Jobs.activate(id)`. The app uses it for "Update your Pomelo to v...", which opens Settings. With a `colour` (`#rrggbb`) the card shows that colour in place of its icon.

A card has one button, its icon. While a job runs that is the ring with the X that cancels it. On every other card the pointer or the keyboard turns the icon into an X that closes it. A finished card stays for 5.5 s, a notice for 6 s, an error for 9 s, one that can be clicked for 15 s and a copied colour for 3 s. It never goes while the pointer is over it, and stays at least 1.5 s after the pointer has left.

`estimate.js` turns what an engine reports, or the time since the job started, into a progress fraction that never goes backwards, and into "about 40 s left". `Timings` learns how long each kind of conversion takes on this PC (`timings.json`, key `from>to`) and uses that for the estimate; until then `guessMs` gives a first guess. When `timings.json` is there but cannot be read, it is left alone and nothing learned in that run is stored.

The toast window (`toast.window.js`) is a transparent, always-on-top window that never takes focus. `Toast.update` opens it for the first card and closes it with the last one, so its page takes no memory in between. It lies behind the taskbar and what fills the screen; while Focus is on it is lifted (`lift`), because the frost over the taskbar would cover it. The debug log says how long the page took to load. When the page crashes, the window is opened again with the same cards; one that crashes within a second waits for the next change. The window always has room for three cards, because resizing a transparent window shows for a frame. A card is as large as its words need, up to 380 pixels wide and two lines of detail. It comes out of its icon, takes its new size when its words change, and goes back into its icon; a running card never gets narrower, so that the time left does not make it tremble. The page reports the room its cards take (`toast:size`), and `setShape` leaves the rest of the window open to clicks. `toast.ipc.js` has the messages from its page (`ui/`) and answers that page only. Clicking a finished card sends `toast:reveal` with the card's id, and `Toast` shows the file it last sent with that id; the page never names a path.

`addConversion(src, to, label, password)` takes the password of a protected file as a Buffer. The job owns it: it is passed to `convert` and overwritten with zeros when the job ends, fails or is cancelled. It is not part of `view()`, the cards or any message.

## Files

| File | Role |
|---|---|
| `index.js` | `Jobs`, `Timings`, `Toast` |
| `jobs.js` | The queue, the cards, the summary |
| `estimate.js` | Progress and time left, learned timings |
| `toast.window.js`, `toast.ipc.js` | The window and its messages |
| `ui/` | `toast.html`, `toast.css`, `toast.js`, `preload.js` |

## Contracts

- `Jobs` gets `formats = { extOf, kinds }` from the app (the conversion feature's `timingFormats`), because features do not import each other. `extOf` names the format a file is timed under: `photo.JPEG` and `photo.jpg` are one.
- `timings.json` keys have the form `from>to`.
- IPC channels: `toast:view` (to the page), `toast:ready`, `toast:reveal`, `toast:remove`, `toast:cancel`, `toast:click`, `toast:size` (whole pixels, below 1000).

## Testing

`node test/unit/jobs/jobs.test.js` (logic, under a second); `npx electron test/ui/toast-shot.js` (the window and screenshots, about 10 s).
