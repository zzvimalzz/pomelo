// SPDX-License-Identifier: AGPL-3.0-or-later
// A live picture of a window, drawn by Windows at the same place and size, that can fade away. Clicks go through it.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

sealed class Mirror : NativeWindow {
  const int WS_POPUP = unchecked((int)0x80000000), WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000;
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80, LWA_ALPHA = 2;
  static readonly IntPtr HWND_NOTOPMOST = (IntPtr)(-2);
  const int AT = 1, OPACITY = 4, VISIBLE = 8;

  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Properties { public int Flags; public RECT At, Part; public byte Opacity; public int Visible, OnlyInside; }
  [DllImport("dwmapi.dll")] static extern int DwmRegisterThumbnail(IntPtr on, IntPtr of, out IntPtr picture);
  [DllImport("dwmapi.dll")] static extern int DwmUnregisterThumbnail(IntPtr picture);
  [DllImport("dwmapi.dll")] static extern int DwmUpdateThumbnailProperties(IntPtr picture, ref Properties properties);
  [DllImport("dwmapi.dll")] static extern int DwmFlush();
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);

  IntPtr picture;
  float seen;
  volatile int fades;

  public Mirror() {
    CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT });
    SetLayeredWindowAttributes(Handle, 0, 255, LWA_ALPHA);
  }

  // The picture leaves out the invisible border of a window, so it goes where the visible frame is.
  public void Show(IntPtr of, IntPtr after) {
    Hide();
    if (DwmRegisterThumbnail(Handle, of, out picture) != 0) return;
    Rectangle frame = AppWindows.Frame(of);
    seen = 1;
    var properties = new Properties { Flags = AT | OPACITY | VISIBLE, At = new RECT { Right = frame.Width, Bottom = frame.Height }, Opacity = 255, Visible = 1 };
    DwmUpdateThumbnailProperties(picture, ref properties);
    SetWindowPos(Handle, after, frame.X, frame.Y, frame.Width, frame.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  public void FadeAway(int ms) {
    int fade = ++fades;
    float from = seen;
    IntPtr of = picture;
    var ui = SynchronizationContext.Current;
    new Thread(() => {
      for (var clock = Stopwatch.StartNew(); fade == fades && clock.ElapsedMilliseconds < ms;) {
        seen = from * (1 - Frost.Eased(clock.ElapsedMilliseconds / (float)ms));
        var properties = new Properties { Flags = OPACITY, Opacity = (byte)(255 * seen) };
        DwmUpdateThumbnailProperties(of, ref properties);
        DwmFlush();
      }
      ui.Post(_ => { if (fade == fades) Hide(); }, null);
    }) { IsBackground = true }.Start();
  }

  public void Hide() {
    fades++;
    SetWindowPos(Handle, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW);
    if (picture != IntPtr.Zero) DwmUnregisterThumbnail(picture);
    picture = IntPtr.Zero;
  }
}
