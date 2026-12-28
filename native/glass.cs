// SPDX-License-Identifier: AGPL-3.0-or-later
// Glass right behind a window of Pomelo's own: Windows' blur with a tint and round corners. It follows that window until it is hidden.
using System;
using System.Drawing;
using System.Runtime.InteropServices;

sealed class Glass {
  const uint EVENT_OBJECT_HIDE = 0x8003, EVENT_OBJECT_REORDER = 0x8004, EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
  const uint GW_HWNDNEXT = 2;
  const int Soft = 180;
  static readonly IntPtr HWND_TOPMOST = (IntPtr)(-1);

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  readonly Action<string> tell;
  readonly EventProc onChange;       // kept in a field so that the GC cannot collect it
  IntPtr hook, order, window;
  Frost frost;
  int margin, radius;

  public Glass(Action<string> tell) {
    this.tell = tell;
    onChange = (a, what, h, part, child, f, g) => {
      if (frost != null && what == EVENT_OBJECT_REORDER && GetWindow(window, GW_HWNDNEXT) != frost.Handle) Place();     // Windows can move the window without its glass
      if (h != window) return;
      if (part != 0 || child != 0) return;
      if (what == EVENT_OBJECT_HIDE) { Off(); tell(""); } else if (what == EVENT_OBJECT_LOCATIONCHANGE) Place();
    };
  }

  public void On(IntPtr target, int margin, int radius, bool dark) {
    Off();
    if (!new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled) { tell(""); return; }
    window = target;
    this.margin = margin;
    this.radius = radius;
    // Strong enough for text of 4.5:1 over any picture: black ink over black needs 52 %, white ink over white 61 %.
    frost = new Frost(1, dark ? Color.FromArgb(158, 18, 18, 22) : Color.FromArgb(138, 255, 255, 255), null);
    frost.Restack(HWND_TOPMOST);       // Windows puts a window that is not on top itself below all that are
    Place();
    hook = SetWinEventHook(EVENT_OBJECT_HIDE, EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, onChange, AppWindows.ProcessOf(window), 0, 0);
    order = SetWinEventHook(EVENT_OBJECT_REORDER, EVENT_OBJECT_REORDER, IntPtr.Zero, onChange, 0, 0, 0);
    frost.Fade(1, Focus.Moves() ? Soft : 0);
    Frost.WhenDrawn(() => { if (frost != null) tell(AppWindows.Id(window)); });
  }

  void Place() {
    float scale = AppWindows.Scale(window);
    Rectangle area = AppWindows.Frame(window);
    area.Inflate(-(int)Math.Round(margin * scale), -(int)Math.Round(margin * scale));
    frost.Place(window, area, 0);
    frost.Round(radius * scale);
  }

  public void Off() {
    if (hook != IntPtr.Zero) { UnhookWinEvent(hook); UnhookWinEvent(order); }
    hook = order = window = IntPtr.Zero;
    if (frost != null) frost.DestroyHandle();
    frost = null;
  }
}
