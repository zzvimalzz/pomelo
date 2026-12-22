# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reading the pages of a long PDF in other processes, ahead of the one that writes the Word file."""

import ctypes
import multiprocessing
import os
import threading
from concurrent.futures import ProcessPoolExecutor

LONG = 200                                # pages; in a shorter PDF the start of the processes costs most of what they save
MOST = 4                                  # writing a page takes about a quarter of the time of reading it, so more readers would wait for the writer
READER = 200 << 20                        # the memory a reader takes, besides the file


def free_memory():
    status = (ctypes.c_ulonglong * 8)(64)                                 # MEMORYSTATUSEX: its size, then the memory of the PC, then what is free of it
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status))
    return status[2]


def readers(src, pages):
    """How many processes read the PDF ahead: 0 for a short one, or when half of the free memory or of the processor does not hold two."""
    count = min(MOST, os.cpu_count() // 2, free_memory() // 2 // (READER + os.path.getsize(src)))
    return count if pages >= LONG and count >= 2 else 0


def begin(start, args):
    # a time limit ends the writer alone, and a reader would then wait for its next page for ever
    threading.Thread(target=lambda: (multiprocessing.parent_process().join(), os._exit(1)), daemon=True).start()
    start(*args)


def read_ahead(count, pages, start, args, read):
    """Yields read(page number) for each page in order, from `count` processes that each began with start(*args). None for a page they could not read, whatever the
    reason: the caller then reads it itself, and finds the same fault if it is the page's."""
    if not count:
        yield from [None] * pages
        return
    os.environ["PYTHONSAFEPATH"] = "1"        # a reader starts as "python -c", which would import a multiprocessing.py from the folder Pomelo was started in
    with ProcessPoolExecutor(count, initializer=begin, initargs=(start, args)) as pool:
        waiting = {}
        for pno in range(pages):
            try:
                for p in range(pno, min(pages, pno + 8 * count)):         # so that a slow writer does not leave thousands of read pages in memory
                    if p not in waiting:
                        waiting[p] = pool.submit(read, p)
                page = waiting.pop(pno).result()
            except Exception:
                page = None
            yield page
