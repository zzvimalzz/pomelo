# SPDX-License-Identifier: AGPL-3.0-or-later
"""Scanned pages -> real text. A page that is only a picture (a scan, a photographed page) is read with RapidOCR (Apache-2.0,
ONNX models that are installed with the PDF engine, nothing goes online) and written to a copy of the PDF as text at the
places it was found, so every PDF conversion (Word, Markdown, HTML, text, EPUB, Excel, PowerPoint) can use it. A page with a picture
that is no scan stays as it is, and the words of its picture go over it as invisible text.

    path, made = prepare(src, progress)   # made: the path is a temporary copy that the caller deletes

Pages that already have text are copied unchanged. Raises OcrUnavailable when a scan needs the OCR component and it is not installed.
"""
import math
import os
import re
import tempfile

import pymupdf

DPI = 150
MAX_PIXELS = 40_000_000       # an A0 sheet at 150 dpi has 35 million; a page may be 200 inches wide, which would take gigabytes
MIN_CHARS = 25
SCAN_COVER = 0.35
MARGIN = 0.08                # of the height of a page, at its top and foot: a page number or a stamp there says nothing about the rest of the page
BOX_NOISE = 1.5               # degrees; the angle of an OCR box on a short line, measured on lines of a level scan
FAINT = 40                   # print is at least 60 grey levels darker than its paper; the show-through of the other side of a sheet is under 25
SURE = 0.75                  # the recogniser's score; on 134 scanned pages the lines under it were misread, icons or a pen's writing, apart from a few single figures
COPY_ID = "19869de063b97343198a3ff4d0a6116d352c5c375efc0fa08874bb6de8cb2169"
FONT = "PomeloArial"           # a page that is kept may have a font of its own called Arial
JOINED = re.compile(r"(?<=[a-z][.,;!?])(?=[A-Z][a-z])|(?<=[a-z]:)(?=[A-Z])")      # the recogniser often drops the space after a full stop or a colon


class OcrUnavailable(Exception):
    pass


def page_needs_ocr(page):
    """No text worth the name, and a picture over most of the page."""
    if len(re.sub(r"\s", "", page.get_text("text"))) >= MIN_CHARS:
        return False
    r = page.rect
    cover = 0.0
    for info in page.get_image_info():
        b = pymupdf.Rect(info["bbox"]) & r
        if not b.is_empty:
            cover += b.width * b.height
    return cover >= SCAN_COVER * r.width * r.height


def typed_words(page):
    """[(box, word)], the boxes on the page as it is shown, where read_page has its own."""
    return [(pymupdf.Rect(w[:4]) * page.rotation_matrix, w[4]) for w in page.get_text("words")]


def is_scan(page, typed, lines):
    """Whether the words read from a page stand for all that is on it. They do not when it has typed words of its own, or when its picture holds hardly any."""
    top, foot = MARGIN * page.rect.height, (1 - MARGIN) * page.rect.height
    if any(re.search(r"[^\W\d_]", word) and box.y1 >= top and box.y0 <= foot for box, word in typed):
        return False
    return sum(len(re.sub(r"\s", "", l[0])) for l in lines) >= MIN_CHARS


def untyped(typed, lines):
    """The lines that are not the typed text of the page, read once more from its picture."""
    return [l for l in lines if not any((box & l[1:5]).get_area() >= 0.5 * box.get_area() for box, _ in typed)]


_engine = None


def engine():
    global _engine
    if _engine is None:
        try:
            from rapidocr import RapidOCR
        except Exception:
            raise OcrUnavailable("This PDF is a scan and needs the OCR component. Install it in Pomelo: Settings, Engines, OCR")
        _engine = RapidOCR(params={"Global.log_level": "error"})              # the models the package ships: as good on English as its English model, in half the time
    return _engine


def text_font():
    path = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "arial.ttf")
    return path if os.path.exists(path) else None


def lean(angles, noise=0.0):
    """-> (the slant the lines of a scan share, in degrees, and whether the page is a photograph). A flat scan is slanted by a degree or so, all its lines alike; a page
    slanted by 2 degrees or more, or a quarter of whose lines are more than a degree off the rest (a curled page, a phone's perspective), is a photograph. `noise` is how
    far the angles may be off by themselves: the boxes of an OCR engine are off by up to 1.5 degrees on short lines."""
    a = sorted(angles)
    if not a:
        return 0.0, False
    mid = a[len(a) // 2]
    off = sum(abs(x - mid) > 1.0 + noise for x in a)                              # a stamp or a title may be set at a slant, but not a quarter of the lines
    return (mid if abs(mid) < 2 else 0.0), abs(mid) >= 2 or off >= max(3, len(a) / 4)


def contrast(gray, box):
    """How far the ink in a box of pixels lies from the paper round it, in grey levels: dark ink on light paper, or light letters on a dark ground."""
    x0, y0, x1, y1 = (int(v) for v in box)
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(gray.width, x1), min(gray.height, y1)
    step = max(2, int(math.sqrt(max(0, x1 - x0) * max(0, y1 - y0) / 10000)))
    grey = gray.samples                                     # a property that copies the whole picture each time it is read
    seen = sorted(grey[y * gray.width + x] for y in range(y0, y1, step) for x in range(x0, x1, step))
    return max(seen[int(len(seen) * 0.8)] - seen[int(len(seen) * 0.03)], seen[int(len(seen) * 0.97)] - seen[int(len(seen) * 0.2)]) if seen else 0


def seen(result, gray):
    """[(text, its four corners, how sure the engine is of it)] in pixels, for the lines that stand out from what is round them. The text runs from the first corner to
    the second."""
    if result is None or result.txts is None or result.boxes is None:
        return []
    found = []
    for txt, box, score in zip(result.txts, result.boxes, result.scores):
        txt = JOINED.sub(" ", (txt or "").strip())
        score = 1.0 if score is None else float(score)
        if not txt or score < 0.45:
            continue
        box = [(float(p[0]), float(p[1])) for p in box]
        xs, ys = zip(*box)
        if contrast(gray, (min(xs), min(ys), max(xs), max(ys))) >= FAINT:
            found.append((txt, box, score))
    return found


def read_page(page, guesses):
    """[(text, x0, y0, x1, y1, shown)] in points, for the text found on a scanned page. A line that is not shown is slanted against the others (a stamp), the recogniser
    is not sure of it (a signature, a smudged line), or the page is a photograph: its words are kept, but are not to be printed over the picture. Without `guesses`,
    what the recogniser is not sure of is left out, unless it is a figure."""
    dpi = min(DPI, int(72 * math.sqrt(MAX_PIXELS / (page.rect.width * page.rect.height))))
    pix = page.get_pixmap(dpi=dpi, alpha=False)
    lines = seen(engine()(pix.tobytes("png")), pymupdf.Pixmap(pymupdf.csGRAY, pix))
    k = 72.0 / dpi
    found = []
    for txt, box, score in lines:
        if score < SURE and not guesses and not re.search(r"\d", txt):
            continue
        xs, ys = zip(*box)
        along, across = math.dist(box[0], box[1]), math.dist(box[1], box[2])
        angle = math.degrees(math.atan2(box[1][1] - box[0][1], box[1][0] - box[0][0])) if along >= 4 * across else None
        found.append((txt, min(xs) * k, min(ys) * k, max(xs) * k, max(ys) * k, angle, score >= SURE))
    tilt, photo = lean([f[5] for f in found if f[5] is not None], BOX_NOISE)
    return [f[:5] + (not photo and f[6] and (f[5] is None or abs(f[5] - tilt) <= 1.5 + BOX_NOISE),) for f in found]


def write_lines(out, new, lines, font_file, font):
    if font_file:
        xref = new.insert_font(fontname=FONT, fontfile=font_file)
        cmap = int(out.xref_get_key(xref, "ToUnicode")[1].split()[0])
        pair = b"<%04x> <00a0>" % font.has_glyph(32)      # Arial draws both spaces with one glyph, and this map would read every space back as non-breaking
        out.update_stream(cmap, out.xref_stream(cmap).replace(pair, pair[:-5] + b"0020>"))
    for txt, x0, y0, x1, y1, shown in lines:
        h = max(2.0, y1 - y0)
        size_h = h * 0.88
        size = size_h
        if font is not None:
            w1 = font.text_length(txt, fontsize=1)
            if w1 > 0:
                size = min(max((x1 - x0) / w1, 0.6 * size_h), 1.25 * size_h)
        size = max(4.0, size)
        at = pymupdf.Point(x0, y1 - 0.2 * size) * new.derotation_matrix
        look = {"fontsize": size, "color": (0, 0, 0), "render_mode": 0 if shown else 3, "rotate": new.rotation}
        try:
            new.insert_text(at, txt, fontname=FONT if font_file else "helv", **look)
        except Exception:
            new.insert_text(at, txt.encode("latin-1", "replace").decode("latin-1"), fontname="helv", **look)


def mend_count(doc):
    """Put right the number of pages that a PDF states when it is more than MuPDF believes. -> whether it was"""
    try:
        len(doc)
        return False
    except RuntimeError:
        tree = int(doc.xref_get_key(doc.pdf_catalog(), "Pages")[1].split()[0])
        doc.xref_set_key(tree, "Count", str(sum(doc.xref_get_key(xref, "Type")[1] == "/Page" for xref in range(1, doc.xref_length()))))
        return True


def save_copy(doc):
    fd, path = tempfile.mkstemp(prefix="pomelo-ocr-" + COPY_ID[:8] + "-", suffix=".pdf")
    os.close(fd)
    try:
        doc.save(path, garbage=3, deflate=True)
    except Exception:
        os.remove(path)
        raise
    return path, True


def prepare(src, progress=lambda f: None, whole=False):
    """whole: every page that is read becomes its words alone, for a caller that lays the picture of the page behind them itself."""
    doc = pymupdf.open(src)
    if doc.needs_pass:
        raise RuntimeError("This PDF is password-protected. Remove the password and try again")
    mended = doc.is_pdf and mend_count(doc)
    if not doc.is_pdf or not len(doc):                        # PyMuPDF also opens a web page or a picture that is named .pdf
        raise ValueError("not a PDF")
    scans = [i for i in range(len(doc)) if page_needs_ocr(doc[i])]
    if not scans:
        return save_copy(doc) if mended else (src, False)
    engine()                                                  # fail early, before any page is read
    font_file = text_font()
    font = pymupdf.Font(fontfile=font_file) if font_file else None
    out = pymupdf.open()
    for i in range(len(doc)):
        progress(i / len(doc))
        lines = []
        if i in scans:
            page = doc[i]
            typed, lines = typed_words(page), read_page(page, whole)
            if whole or is_scan(page, typed, lines):
                write_lines(out, out.new_page(width=page.rect.width, height=page.rect.height), lines, font_file, font)
                continue
            lines = [l[:5] + (False,) for l in untyped(typed, lines)]
        out.insert_pdf(doc, from_page=i, to_page=i)
        if lines:
            out[-1].wrap_contents()
            write_lines(out, out[-1], lines, font_file, font)
    return save_copy(out)
