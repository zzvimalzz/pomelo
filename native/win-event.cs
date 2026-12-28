// SPDX-License-Identifier: AGPL-3.0-or-later
// Windows' own news about windows: which one came to the front, or that a given one moved.
using System;
using System.Runtime.InteropServices;

sealed class WinEvent : IDisposable {
  delegate void Proc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, Proc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);

  readonly Proc proc;        // kept in a field so that the GC cannot collect it
  IntPtr hook;

  public WinEvent(uint what, IntPtr onlyOf, Action<IntPtr> happened) {
    proc = (a, b, h, part, e, f, g) => { if (part == 0) happened(h); };
    hook = SetWinEventHook(what, what, IntPtr.Zero, proc, onlyOf == IntPtr.Zero ? 0 : AppWindows.ProcessOf(onlyOf), 0, 0);
  }

  public void Dispose() {
    if (hook != IntPtr.Zero) UnhookWinEvent(hook);
    hook = IntPtr.Zero;
  }
}
