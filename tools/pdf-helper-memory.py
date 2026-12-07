# SPDX-License-Identifier: AGPL-3.0-or-later
"""Dev tool: runs the PDF editing helper on a list of changes in this process and prints the time it took and the most memory the process
held, read from Windows afterwards so the shipped helper carries no measuring code.

  python tools/pdf-helper-memory.py <in.pdf> <out.pdf> <ops.json>

Takes what pdf_edit.py takes, including the password on standard input. Prints the helper's own lines, then one JSON line:
{"seconds": 9.4, "peak_working_set_mb": 321, "peak_private_mb": 320}.
"""
import ctypes
import ctypes.wintypes as wt
import json
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "python"))
import pdf_edit  # noqa: E402


class Counters(ctypes.Structure):
    _fields_ = [("cb", wt.DWORD), ("PageFaultCount", wt.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]


def peaks():
    kernel, psapi = ctypes.WinDLL("kernel32"), ctypes.WinDLL("psapi")
    kernel.GetCurrentProcess.restype = wt.HANDLE
    psapi.GetProcessMemoryInfo.argtypes = [wt.HANDLE, ctypes.POINTER(Counters), wt.DWORD]
    counters = Counters()
    counters.cb = ctypes.sizeof(counters)
    psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb)
    return round(counters.PeakWorkingSetSize / 1048576), round(counters.PeakPagefileUsage / 1048576)


if __name__ == "__main__":
    started = time.time()
    pdf_edit.main(*sys.argv[1:4])
    working_set, private = peaks()
    print(json.dumps({"seconds": round(time.time() - started, 2), "peak_working_set_mb": working_set, "peak_private_mb": private}))
