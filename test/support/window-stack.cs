// SPDX-License-Identifier: AGPL-3.0-or-later
// The visible windows of the screen from the front to the back, one a line: number, process, always on top or not, and its box.
// With a number, and how far from its left edge, it clicks that window instead. With a number alone it puts that window above all others.
using System;
using System.Runtime.InteropServices;

static class WindowStack {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc each, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint what, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

  static void Main(string[] args) {
    if (args.Length == 2) { foreach (uint button in new uint[] { 0x201, 0x202 }) PostMessage(new IntPtr(long.Parse(args[0])), button, IntPtr.Zero, new IntPtr(int.Parse(args[1]))); return; }
    if (args.Length == 1) { SetWindowPos(new IntPtr(long.Parse(args[0])), (IntPtr)(-1), 0, 0, 0, 0, 0x13); return; }
    SetProcessDpiAwarenessContext((IntPtr)(-4));
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      RECT r; uint pid;
      GetWindowRect(h, out r);
      GetWindowThreadProcessId(h, out pid);
      Console.WriteLine(h.ToInt64() + " " + pid + " " + ((GetWindowLong(h, -20) & 8) != 0 ? "top" : "normal") + " " + r.Left + " " + r.Top + " " + (r.Right - r.Left) + " " + (r.Bottom - r.Top));
      return true;
    }, IntPtr.Zero);
  }
}
