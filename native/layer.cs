// SPDX-License-Identifier: AGPL-3.0-or-later
// A small window on top of all others that is drawn as one picture with see-through parts, and never takes the focus.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

abstract class Layer : NativeWindow {
  const int WS_POPUP = unchecked((int)0x80000000), WS_EX_TOPMOST = 8, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000;
  const int WM_SETCURSOR = 0x20, WM_MOUSEACTIVATE = 0x21, WM_MOUSEMOVE = 0x200, WM_MOUSELEAVE = 0x2A3, MA_NOACTIVATE = 3;
  const uint GW_HWNDPREV = 3, SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80, TME_LEAVE = 2, ULW_ALPHA = 2;
  const int OwnTransparency = 0x01FF0000;
  protected static readonly Color Black = Color.FromArgb(14, 14, 17), Edge = Color.FromArgb(41, 255, 255, 255);

  [StructLayout(LayoutKind.Sequential)] struct Pair { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Track { public int Size; public uint Flags; public IntPtr Window; public uint Hover; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr screen, ref Pair at, ref Pair size, IntPtr source, ref Pair from, uint key, ref int blend, uint flags);
  [DllImport("user32.dll")] static extern bool TrackMouseEvent(ref Track track);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr what);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr what);

  bool shown;

  protected bool Over { get; private set; }

  protected Layer() { CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED }); }

  protected void Reveal(bool on) {
    shown = on;
    SetWindowPos(Handle, (IntPtr)(-1), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | (on ? SWP_SHOWWINDOW : SWP_HIDEWINDOW));
  }

  protected static IntPtr Before(IntPtr window) { return GetWindow(window, GW_HWNDPREV); }

  // Windows puts a window on top above the others that are, each time it is clicked.
  public void StayAbove(IntPtr window) {
    if (!shown) return;
    while (window != IntPtr.Zero && window != Handle) window = Before(window);
    if (window == IntPtr.Zero) Reveal(true);
  }

  protected void PutUnder(IntPtr above) { SetWindowPos(Handle, above == IntPtr.Zero ? (IntPtr)(-1) : above, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); }

  protected void Put(Bitmap picture, int x, int y) {
    IntPtr dc = CreateCompatibleDC(IntPtr.Zero), bits = picture.GetHbitmap(Color.FromArgb(0)), before = SelectObject(dc, bits);
    var at = new Pair { X = x, Y = y };
    var size = new Pair { X = picture.Width, Y = picture.Height };
    var from = new Pair();
    int blend = OwnTransparency;
    UpdateLayeredWindow(Handle, IntPtr.Zero, ref at, ref size, dc, ref from, 0, ref blend, ULW_ALPHA);
    SelectObject(dc, before);
    DeleteObject(bits);
    DeleteDC(dc);
  }

  protected abstract void Hover();

  void Hover(bool on) {
    if (on && !Over) { var track = new Track { Size = Marshal.SizeOf(typeof(Track)), Flags = TME_LEAVE, Window = Handle }; TrackMouseEvent(ref track); }
    Over = on;
    Hover();
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
    if (m.Msg == WM_SETCURSOR) { Cursor.Current = Cursors.Hand; m.Result = (IntPtr)1; return; }
    if (m.Msg == WM_MOUSEMOVE) Hover(true);
    if (m.Msg == WM_MOUSELEAVE) Hover(false);
    base.WndProc(ref m);
  }
}
