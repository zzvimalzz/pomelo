# UI shared

What the wheel, toast, settings, downloader, PDF, image editor and Forensic pages have in common. The pages are classic scripts under a strict Content-Security-Policy (`'self'` only), and files in this folder load with a plain `<link>` or `<script src="../ui-shared/...">`.

| File | Role |
|---|---|
| `tokens.css` | Accent, text, ok and error colours, the divider line, the font stack, the surface colours (`--bg`, `--chrome`, `--side`, `--card`, `--raise`), the muted, hover and off tints, `--ok-bg`, `--lift`, `--ease`, and their dark-mode values. Load it before the page's own CSS; a page that needs another value sets it in its own `:root` |
| `controls.css` | The reset, `small`, `.muted`, `kbd`, the focus ring, the `.i` icon size, the title bar (`.titlebar`, `.brand`, `.search`, `.controls`) and `.btn` with its `primary` and `danger` variants, and `.slimbar`, a 10 px scroll bar with a thumb and no arrow buttons for a list that scrolls. Load it after `tokens.css` and before the page's own CSS |
| `dom.js` | `window.pomeloUi.el(tag, cls, text)` makes an element; `window.pomeloUi.addressParts(url)` splits an address into its site, the rest and the name of its icon; `window.pomeloUi.times()` gives when the page began to load and when each of its `performance.mark`s was made, in milliseconds since 1970, for the line a window writes to the debug log; `fileSize(n)`, `degrees({ lat, lon })` and `detailGroup(group)` put a size, a position and ExifTool's name for a group of details into words |
| `icons.js` | `window.pomeloUi.icon(name)` returns the markup of a line icon (`sliders`, `palette`, `cpu`, `refresh`, `activity`, `info`, `external`, `copy`, `file`, `check`, `ban`, `comment`, `lock`, `eye`, `eye-off`, `help`, `left`, `right`, `minus`, `plus`, `expand`, `shrink`, `panel`, `compare`, `image`, `layers`, `qr` and the tools of the markup docks), drawn at the `.i` size. Load it after `dom.js` |
| `window.css` | The look of a window with a glass title row: the window colours and spacing tokens (`--solid`, `--well`, `--bar`, `--dock`, `--field*`, `--accent-soft`, `--accent-ink` and more, with dark values), `.window`, `.titlerow`, the name line, `.tabs` and `.tab`, `.ib` buttons, `.body`, `.panel` and `.inner`, the small button `.sm`, the `.seg3` switch, `.sidehead`, `.scanline`, `.scrolly` with its scroll bar, the card (`.veil`, `.card`, `.uhead`, `.badge`, `.spin`), the tools of a dock (`.tool`), their bar of choices (`.optbar`) and the box of a menu (`.menu`). Load it after the other style sheets and before the page's own |
| `number-field.js` | `window.pomeloUi.numberField({ label, min, max, value, onInput })` returns `{ el, input, set(n) }`: a whole-number field with its own minus and plus buttons instead of the browser's spin arrows (ArrowUp and ArrowDown step by 1, PageUp, PageDown and Shift by 10). Its look is the `.numfield` rules at the end of `controls.css`, which use the `--field*` tokens of `window.css` |
| `tabs.js` | `window.pomeloTabs.create(strip)` draws a row of tabs in the element `strip` and returns `{ render(docs, active), bind({ select, close }) }`; it handles the click, the keys and the scrolling of a long row |
| `card.js` | `window.pomeloCard`: `frame(host)` puts a card over a veil inside `host` and makes everything round it inert, returning `{ box, close }`; `loop(e, stops)` keeps Tab inside the card; `isOpen()` says whether a card is up; `link(host, address, { copy, back })` asks **Open this link?** with the whole address; `engine(host, heading, { install, back })` offers to install the PDF engine and shows how far it is |
| `side-panel.js` | `window.pomeloSidePanel.create(panel, { button, closer, group, shut, hidden })` makes a `.panel` slide open and shut and returns `{ isOpen, set, still, escape }`. It hides what the panel holds once it is shut, sets up the cross, and keeps one panel of a `group` open at a time |
| `section.js` | `window.pomeloSection.create(title, { open, toggled })` makes a section that folds and returns `{ el, head, toggle, inner, isOpen }` |
| `histogram.js` | `window.pomeloHistogram.create(canvas)` draws the histogram of a small copy of a picture with `show(rgba)`; `smoothed(bins)` evens out its bins |
| `markup-bar.js` | `window.pomeloMarkupBar`: the parts of the bar of choices of a markup tool. `group`, `radio`, `option` and `action` make its groups and buttons, `arrows` moves the focus among them with the arrow keys, `colours({ set, name, label, current, none, pick, redraw })` makes a row of three colours with **More colours**, from the palettes `HIGHLIGHT` and `INK` (`none` adds a first button for no colour); `panelUp()` and `closePanel()` are for that panel. Its look (`.optbar`, `.sw`, `.palette`) and that of the tool buttons (`.tool`) are in `window.css`. Load it after `icons.js` |
| `wheel-shapes.js` | `window.pomeloWheelShapes`: the wheel's size and radii, `segmentPath(mid, step)`, `ringPath()` (one target that fills the whole ring), `pt` and `svg(tag, attrs, parent)` for SVG elements |
| `wheel-look.css` | How segments, the plate and the centre disc look, with the wheel's light and dark colours |
| `wheel-glyphs.js` | `window.pomeloGlyphs`: the small white picture of every format Pomelo reads |
| `wheel-icons.js`, `wheel-icons.css` | `window.pomeloIcons.draw(el, parent, info, cx, cy)` draws the file or folder icon of a format (put `picon` on the parent group); `addDefs` adds the gradient it needs |

This folder holds only what two or more pages use.

## Testing

`npm run test:ui` loads every page. Screenshots go to `test/shots/`.
