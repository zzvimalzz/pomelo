// SPDX-License-Identifier: AGPL-3.0-or-later
// Glass right behind a window of Pomelo's own: Windows' blur with a tint and round corners. It follows that window until it is hidden.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Glass {
  const uint EVENT_SYSTEM_FOREGROUND = 3, EVENT_OBJECT_HIDE = 0x8003, EVENT_OBJECT_REORDER = 0x8004, EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
  const uint GW_HWNDNEXT = 2;
  const int Soft = 180, Grows = 520, Shrinks = 460, Drawn = 350, Rim = 14;
  static readonly IntPtr HWND_TOPMOST = (IntPtr)(-1);

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  readonly Action<Glass, string> tell;
  readonly EventProc onChange;       // kept in a field so that the GC cannot collect it
  readonly IntPtr window;
  readonly Padding inside;
  readonly int radius;
  readonly Timer look = new Timer { Interval = Drawn }, gone = new Timer { Interval = Shrinks };
  IntPtr[] hooks = { };
  Frost frost;
  bool grows, fromLeft;

  public readonly string Id;

  // tell gets the ink that can be read on the glass, or null when there is none.
  public Glass(IntPtr window, Padding inside, int radius, Action<Glass, string> tell) {
    this.window = window;
    this.inside = inside;
    this.radius = radius;
    this.tell = tell;
    Id = AppWindows.Id(window);
    look.Tick += (s, e) => { look.Stop(); Fit(Tone.Around(Area(), Px(Rim))); };
    gone.Tick += (s, e) => End();
    onChange = (a, what, h, part, child, f, g) => {
      if (what == EVENT_OBJECT_REORDER && GetWindow(window, GW_HWNDNEXT) != frost.Handle) Place();     // Windows can move the window without its glass
      if (what == EVENT_SYSTEM_FOREGROUND && grows) { look.Stop(); look.Start(); }
      if (h != window || part != 0 || child != 0) return;
      if (what == EVENT_OBJECT_HIDE) { End(); tell(this, null); } else if (what == EVENT_OBJECT_LOCATIONCHANGE) Place();
    };
  }

  public void On(bool dark) { Show(new Tone(!dark, dark ? Color.FromArgb(70, 60, 60, 68) : Color.FromArgb(90, 255, 255, 255))); }

  // It grows out of one side, where `covered` pixels are under something else, and takes the tint that what lies behind it needs.
  public void Grow(bool fromLeft, int covered) {
    grows = true;
    this.fromLeft = fromLeft;
    var area = Area();
    area.Width -= Px(covered);
    if (fromLeft) area.X += Px(covered);
    Show(Tone.Behind(area));
  }

  void Show(Tone tone) {
    if (!new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled) { tell(this, null); return; }
    frost = new Frost(1, tone.Tint, null);
    frost.Restack(HWND_TOPMOST);       // Windows puts a window that is not on top itself below all that are
    Place();
    hooks = new[] {
      SetWinEventHook(EVENT_OBJECT_HIDE, EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, onChange, AppWindows.ProcessOf(window), 0, 0),
      SetWinEventHook(EVENT_OBJECT_REORDER, EVENT_OBJECT_REORDER, IntPtr.Zero, onChange, 0, 0, 0),
      SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, onChange, 0, 0, 0),
    };
    if (grows) { frost.Show(1); if (Focus.Moves()) frost.Stretch(fromLeft, true, Grows); } else frost.Fade(1, Focus.Moves() ? Soft : 0);
    Frost.WhenDrawn(() => { if (frost != null) tell(this, tone.Ink); });
  }

  void Fit(Tone tone) {
    if (frost == null || gone.Enabled) return;
    frost.Tint(tone.Tint);
    tell(this, tone.Ink);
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
    look.Stop();
    gone.Stop();
    foreach (var hook in hooks) UnhookWinEvent(hook);
    hooks = new IntPtr[] { };
    if (frost != null) frost.DestroyHandle();
    frost = null;
  }
}
