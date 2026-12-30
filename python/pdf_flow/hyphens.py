# SPDX-License-Identifier: AGPL-3.0-or-later
"""Which words that end a line at a hyphen are spelled with it (high-quality), and which were only broken there (infor-mation)."""

import re

TENS = {"twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"}
UNITS = {"one", "two", "three", "four", "five", "six", "seven", "eight", "nine"}
ENDS = re.compile(r"((?:[^\W\d_]+-)*)([^\W\d_]+)-$")
WORD = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")


class Hyphens:
    """What the text of a document says about its hyphens."""

    def __init__(self, texts=()):
        self.spelled, self.words, broken, after = set(), set(), [], False
        for text in texts:
            text = text.strip()
            end, start = ENDS.search(text), re.match(r"[^\W\d_]+", text) if after else None
            if start and text[0].islower():
                broken.append((after, start.group().lower()))
            for w in WORD.findall(text[start.end() if start else 0:end.start() if end else len(text)].lower()):
                parts = w.split("-")
                self.words.update(parts)
                self.spelled.update(map("-".join, zip(parts, parts[1:])))
            after = end and end.group(2).lower()
        joined = sum(a + b in self.words for a, b in broken)
        unknown = sum(not (a + b in self.words or f"{a}-{b}" in self.spelled or {a, b} <= self.words) for a, b in broken)
        self.breaks = joined >= 2 or joined + unknown >= max(3, 0.015 * len(texts))

    def kept(self, text, following):
        """True when the hyphen at the end of a line belongs to the word that goes on in the line that follows."""
        end, start = ENDS.search(text.rstrip()), re.match(r"[^\W\d_]+", following)
        if not end or not start:
            return False
        a, b = end.group(2).lower(), start.group().lower()
        if f"{a}-{b}" in self.spelled or a in TENS and b in UNITS:
            return True
        return a + b not in self.words and (not self.breaks or a in self.words and (b in self.words or bool(end.group(1))))
