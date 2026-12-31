// SPDX-License-Identifier: AGPL-3.0-or-later
// What Windows reports of the windows of other programs. The window is zero when only a part of it is meant.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

sealed class WindowEvents {
  public const uint Foreground = 3, Show = 0x8002, Hide = 0x8003, Reorder = 0x8004, LocationChange = 0x800B, Cloaked = 0x8017, Uncloaked = 0x8018;

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);

  readonly EventProc proc;       // kept in a field so that the GC cannot collect it
  readonly List<IntPtr> hooks = new List<IntPtr>();

  public WindowEvents(Action<uint, IntPtr> happened) { proc = (a, what, h, part, child, b, c) => happened(what, part == 0 && child == 0 ? h : IntPtr.Zero); }

  public void Listen(uint from, uint to, uint process) { hooks.Add(SetWinEventHook(from, to, IntPtr.Zero, proc, process, 0, 0)); }

  public void Stop() {
    foreach (var hook in hooks) UnhookWinEvent(hook);
    hooks.Clear();
  }
}
