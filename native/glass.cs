// SPDX-License-Identifier: AGPL-3.0-or-later
// Glass right behind a window of Pomelo's own: Windows' blur with a tint and round corners. It follows that window until it is hidden.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Glass {
  const uint GW_HWNDNEXT = 2;
  const int Soft = 180, Grows = 540, Shrinks = 320;
  static readonly IntPtr HWND_TOPMOST = (IntPtr)(-1);

  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  readonly Action<Glass, bool> tell;
  readonly WindowEvents events;
  readonly IntPtr window;
  readonly Padding inside;
  readonly int radius;
  readonly Timer gone = new Timer { Interval = Shrinks };
  Frost frost;
  bool grows, fromLeft;

  public readonly string Id;

  public Glass(IntPtr window, Padding inside, int radius, Action<Glass, bool> tell) {
    this.window = window;
    this.inside = inside;
    this.radius = radius;
    this.tell = tell;
    Id = AppWindows.Id(window);
    gone.Tick += (s, e) => End();
    events = new WindowEvents((what, h) => {
      if (what == WindowEvents.Reorder && GetWindow(window, GW_HWNDNEXT) != frost.Handle) Place();     // Windows can move the window without its glass
      if (h != window) return;
      if (what == WindowEvents.Hide) { End(); tell(this, false); } else if (what == WindowEvents.LocationChange) Place();
    });
  }

  public void On(bool dark, string side) {
    grows = side != null;
    fromLeft = side == "left";
    if (!new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled) { tell(this, false); return; }
    frost = new Frost(1, dark ? Color.FromArgb(70, 60, 60, 68) : Color.FromArgb(90, 255, 255, 255), null);
    frost.Restack(HWND_TOPMOST);       // Windows puts a window that is not on top itself below all that are
    Place();
    events.Listen(WindowEvents.Hide, WindowEvents.LocationChange, AppWindows.ProcessOf(window));
    events.Listen(WindowEvents.Reorder, WindowEvents.Reorder, 0);
    if (grows) { frost.Show(1); if (Focus.Moves()) frost.Stretch(fromLeft, true, Grows); } else frost.Fade(1, Focus.Moves() ? Soft : 0);
    Frost.WhenDrawn(() => { if (frost != null) tell(this, true); });
  }

  int Px(int length) { return (int)Math.Round(length * AppWindows.Scale(window)); }

  Rectangle Area() {
    var frame = AppWindows.Frame(window);
    return Rectangle.FromLTRB(frame.Left + Px(inside.Left), frame.Top + Px(inside.Top), frame.Right - Px(inside.Right), frame.Bottom - Px(inside.Bottom));
  }

  void Place() {
    frost.Place(window, Area(), 0);
    frost.Round(Px(radius));
  }

  public void Off() {
    if (frost == null || gone.Enabled) return;
    if (!grows || !Focus.Moves()) { End(); return; }
    frost.Stretch(fromLeft, false, Shrinks);
    gone.Start();
  }

  public void End() {
    gone.Stop();
    events.Stop();
    if (frost != null) frost.DestroyHandle();
    frost = null;
  }
}
