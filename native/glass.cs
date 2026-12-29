// SPDX-License-Identifier: AGPL-3.0-or-later
// Glass right behind a window of Pomelo's own: Windows' blur with a tint and round corners. It follows that window until it is hidden.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Glass {
  const uint EVENT_OBJECT_HIDE = 0x8003, EVENT_OBJECT_REORDER = 0x8004, EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
  const uint GW_HWNDNEXT = 2;
  const int Soft = 180, Grows = 520, Shrinks = 460;
  static readonly IntPtr HWND_TOPMOST = (IntPtr)(-1);

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  readonly Action<Glass, bool> tell;
  readonly EventProc onChange;       // kept in a field so that the GC cannot collect it
  readonly IntPtr window;
  readonly Padding inside;
  readonly int radius;
  readonly Timer gone = new Timer { Interval = Shrinks };
  IntPtr[] hooks = { };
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
    onChange = (a, what, h, part, child, f, g) => {
      if (what == EVENT_OBJECT_REORDER && GetWindow(window, GW_HWNDNEXT) != frost.Handle) Place();     // Windows can move the window without its glass
      if (h != window || part != 0 || child != 0) return;
      if (what == EVENT_OBJECT_HIDE) { End(); tell(this, false); } else if (what == EVENT_OBJECT_LOCATIONCHANGE) Place();
    };
  }

  public void On(bool dark, string side) {
    grows = side != null;
    fromLeft = side == "left";
    if (!new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled) { tell(this, false); return; }
    frost = new Frost(1, dark ? Color.FromArgb(70, 60, 60, 68) : Color.FromArgb(90, 255, 255, 255), null);
    frost.Restack(HWND_TOPMOST);       // Windows puts a window that is not on top itself below all that are
    Place();
    hooks = new[] {
      SetWinEventHook(EVENT_OBJECT_HIDE, EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, onChange, AppWindows.ProcessOf(window), 0, 0),
      SetWinEventHook(EVENT_OBJECT_REORDER, EVENT_OBJECT_REORDER, IntPtr.Zero, onChange, 0, 0, 0),
    };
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
    foreach (var hook in hooks) UnhookWinEvent(hook);
    hooks = new IntPtr[] { };
    if (frost != null) frost.DestroyHandle();
    frost = null;
  }
}
