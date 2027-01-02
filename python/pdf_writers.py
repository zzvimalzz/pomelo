# SPDX-License-Identifier: AGPL-3.0-or-later
"""The blocks of a PDF (pdf_structure.py) written as Markdown, HTML or plain text."""
import base64
import html as htmllib
import os
import re
from urllib.parse import quote

from pdf_structure import GAP, ROMAN

RISKY_IN_LINK = r"[\s()<>\\]"
RISKY_IN_PATH = r"[\s()<>%#\\]"


def md_escape(t):
    t = t.replace("\\", "\\\\")
    for ch in "*_`[]<>|":
        t = t.replace(ch, "\\" + ch)
    return t


def md_address(text, risky):
    return re.sub(risky, lambda m: quote(m.group()), text)


def fence(text, least):
    """More backticks in a row than the text itself has, as the marks round it."""
    return "`" * max([least] + [len(run) + 1 for run in re.findall("`+", text)])


def md_code(text):
    marks = fence(text, 1)
    gap = " " if text[0] == "`" or text[-1] == "`" else ""
    return marks + gap + text + gap + marks


def merge_runs(runs):
    out = []
    for r in runs:
        if out and out[-1][1:5] == r[1:5]:
            out[-1] = (out[-1][0] + r[0],) + out[-1][1:]
        else:
            out.append(r)
    return out


def md_inline(runs, plain_style=False):
    out = ""
    for text, bold, ital, mono, link, *_ in merge_runs(runs):
        if not text.strip():
            out += text
            continue
        lead, core, tail = re.match(r"^(\s*)(.*?)(\s*)$", text, re.S).groups()
        t = md_code(core) if mono else md_escape(core)
        if not plain_style:
            if bold and ital and not mono:
                t = f"***{t}***"
            elif bold and not mono:
                t = f"**{t}**"
            elif ital and not mono:
                t = f"*{t}*"
        if link:
            t = f"[{t}]({md_address(link, RISKY_IN_LINK)})"
        out += lead + t + tail
    return out.replace(GAP, " " + GAP + " ").replace("  ", " ")


def html_inline(runs):
    out = ""
    for text, bold, ital, mono, link, *_ in merge_runs(runs):
        if not text.strip():
            out += htmllib.escape(text)
            continue
        lead, core, tail = re.match(r"^(\s*)(.*?)(\s*)$", text, re.S).groups()
        t = htmllib.escape(core)
        if mono:
            t = f"<code>{t}</code>"
        if bold:
            t = f"<strong>{t}</strong>"
        if ital:
            t = f"<em>{t}</em>"
        if link:
            t = f'<a href="{htmllib.escape(link, quote=True)}">{t}</a>'
        out += htmllib.escape(lead) + t + htmllib.escape(tail)
    return out


def plain_inline(runs):
    return "".join(r[0] for r in runs).replace(GAP, "  ")


def group_lists(blocks):
    out = []
    for b in blocks:
        if b["type"] == "item":
            if out and out[-1]["type"] == "list" and out[-1]["ordered"] == b["ordered"]:
                out[-1]["items"].append(b)
            else:
                out.append({"type": "list", "ordered": b["ordered"], "items": [b]})
        else:
            out.append(b)
    return out


def md_marker(item):
    """Markdown numbers a list with "1." or "1)" only, so any other marker is kept as words, its last sign escaped because Pandoc would start a list there."""
    marker = item["marker"]
    if not item["ordered"]:
        return "-"
    return marker if re.fullmatch(r"\d+[.)]", marker) else f"- {marker[:-1]}\\{marker[-1]}"


def numberings(marker):
    """The types of an HTML list that a marker can be from, each with the marker's place in it, the likeliest first."""
    name = marker.strip("().")
    if name.isdigit():
        return [("1", int(name))]
    letter = [("a", ord(name) - 96)] if len(name) == 1 else []
    roman = [("i", ROMAN.index(name) + 1)] if name in ROMAN else []
    return roman + letter if name == "i" else letter + roman


def html_numbered(items):
    """Items with markers as HTML lists, a new one wherever the numbers do not run on."""
    lists = []
    for it in items:
        signs, can_be = re.sub(r"\w", "", it["marker"]), numberings(it["marker"])
        if not (lists and lists[-1]["signs"] == signs and (lists[-1]["type"], lists[-1]["start"] + len(lists[-1]["items"])) in can_be):
            kind, start = can_be[0]
            lists.append({"signs": signs, "type": kind, "start": start, "items": []})
        look = "" if signs == "." else f' style="list-style-type:\'{it["marker"]} \'"'
        lists[-1]["items"].append(f"<li{look}>{html_inline(it['runs'])}</li>")
    start_of = lambda l: (f' type="{l["type"]}"' if l["type"] != "1" else "") + (f' start="{l["start"]}"' if l["start"] != 1 else "")
    return "".join(f"<ol{start_of(l)}>{''.join(l['items'])}</ol>" for l in lists)


def write_md(blocks, images_dir):
    parts, n = [], 0
    for b in group_lists(blocks):
        t = b["type"]
        if t == "heading":
            parts.append("#" * b["level"] + " " + md_inline(b["runs"], True))
        elif t == "para":
            text = md_inline(b["runs"])
            text = re.sub(r"^(\d+)\.(\s)", r"\1\\.\2", re.sub(r"^([#>+-])(\s)", r"\\\1\2", text))
            parts.append(text)
        elif t == "list":
            parts.append("\n".join(md_marker(it) + " " + md_inline(it["runs"]) for it in b["items"]))
        elif t == "table":
            rows = [[md_escape(c) for c in r] for r in b["rows"]]
            width = max(len(r) for r in rows)
            rows = [r + [""] * (width - len(r)) for r in rows]
            parts.append("\n".join(["| " + " | ".join(rows[0]) + " |", "|" + "---|" * width] + ["| " + " | ".join(r) + " |" for r in rows[1:]]))
        elif t == "code":
            text = "\n".join(b["lines"])
            marks = fence(text, 3)
            parts.append(f"{marks}\n{text}\n{marks}")
        elif t == "image" and images_dir:
            os.makedirs(images_dir, exist_ok=True)
            n += 1
            name = f"image-{n}.{b['ext']}"
            with open(os.path.join(images_dir, name), "wb") as f:
                f.write(b["data"])
            parts.append(f"![Image on page {b['page']}]({md_address(os.path.basename(images_dir), RISKY_IN_PATH)}/{name})")
    return "\n\n".join(parts) + "\n"


def write_html(blocks, title):
    out = []
    for b in group_lists(blocks):
        t = b["type"]
        if t == "heading":
            out.append(f"<h{b['level']}>{html_inline(b['runs'])}</h{b['level']}>")
        elif t == "para":
            out.append(f"<p>{html_inline(b['runs'])}</p>")
        elif t == "list":
            out.append(html_numbered(b["items"]) if b["ordered"] else "<ul>" + "".join(f"<li>{html_inline(i['runs'])}</li>" for i in b["items"]) + "</ul>")
        elif t == "table":
            rows = b["rows"]
            width = max(len(r) for r in rows)
            head = "<tr>" + "".join(f"<th>{htmllib.escape(c)}</th>" for c in rows[0] + [""] * (width - len(rows[0]))) + "</tr>"
            body = "".join("<tr>" + "".join(f"<td>{htmllib.escape(c)}</td>" for c in r + [""] * (width - len(r))) + "</tr>" for r in rows[1:])
            out.append(f"<table>{head}{body}</table>")
        elif t == "code":
            out.append("<pre><code>" + htmllib.escape("\n".join(b["lines"])) + "</code></pre>")
        elif t == "image":
            mime = "image/jpeg" if b["ext"] == "jpg" else "image/png"
            out.append(f'<p><img src="data:{mime};base64,{base64.b64encode(b["data"]).decode()}" alt="Image on page {b["page"]}"/></p>')
    css = ("body{font:16px/1.55 system-ui,'Segoe UI',sans-serif;max-width:46em;margin:2em auto;padding:0 1em;color:#1a1a1a}"
           "h1,h2,h3,h4{line-height:1.25}img{max-width:100%;height:auto}table{border-collapse:collapse;margin:1em 0}"
           "td,th{border:1px solid #bbb;padding:.3em .6em;vertical-align:top}th{background:#f1f1f1;text-align:left}"
           "pre{background:#f5f5f5;padding:.7em;overflow:auto}code{font-family:Consolas,monospace}")
    return ('<!doctype html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"/><title>' + htmllib.escape(title) +
            "</title><style>" + css + "</style></head><body>\n" + "\n".join(out) + "\n</body></html>\n")


def write_txt(blocks):
    parts = []
    for b in group_lists(blocks):
        t = b["type"]
        if t in ("heading", "para"):
            parts.append(plain_inline(b["runs"]))
        elif t == "list":
            parts.append("\n".join(("• " if not it["ordered"] else it["marker"] + " ") + plain_inline(it["runs"]) for it in b["items"]))
        elif t == "table":
            parts.append("\n".join("\t".join(r) for r in b["rows"]))
        elif t == "code":
            parts.append("\n".join(b["lines"]))
    return "\n\n".join(parts) + "\n"
