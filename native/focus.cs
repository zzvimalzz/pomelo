// SPDX-License-Identifier: AGPL-3.0-or-later
// Focus: the window in use stays sharp and everything behind it is frosted. When another comes to the front, the old one softens in
// its place while the new one clears, and the rest of the frost stays as it is.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Focus {
  const uint EVENT_SYSTEM_FOREGROUND = 3, GW_HWNDNEXT = 2;
  const int Slow = 700, Quick = 150, Margin = 100;
  static readonly IntPtr HWND_TOP = IntPtr.Zero, HWND_TOPMOST = (IntPtr)(-1);

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int what);

  sealed class Bar { public IntPtr Window; public Frost Frost; public Rectangle Area; public bool Clear; }

  readonly Action<string> tell;
  readonly EventProc onFront;        // kept in a field so that the GC cannot collect it
  readonly Timer watch = new Timer { Interval = 100 }, landed = new Timer();
  readonly List<Bar> bars = new List<Bar>();
  IntPtr hook, window, left;
  Rectangle screens;
  Frost frost, leaving, arriving;
  int slow, quick, began;
  bool ending;
  Action after;

  public Focus(Action<string> tell) {
    this.tell = tell;
    onFront = (a, b, h, d, e, f, g) => CameToFront(h);
    watch.Tick += (s, e) => Watch();
    landed.Tick += (s, e) => Land();
  }

  public void On(IntPtr target, bool dark) {
    Land();
    Remove();
    bool moves = SystemInformation.UIEffectsEnabled && new Windows.UI.ViewManagement.UISettings().AnimationsEnabled;
    bool plain = !new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled;
    slow = moves ? Slow : 0;
    quick = moves ? Quick : 0;
    window = target;
    screens = Screens();
    frost = new Frost(dark, plain, Pressed);
    leaving = new Frost(dark, plain, null);
    arriving = new Frost(dark, plain, null);
    frost.Place(Behind(window), Shorter(screens), 0);
    frost.Fade(1, slow);
    foreach (string name in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" })
      for (IntPtr bar = IntPtr.Zero; (bar = FindWindowEx(IntPtr.Zero, bar, name, null)) != IntPtr.Zero;) bars.Add(new Bar { Window = bar, Frost = new Frost(dark, plain, null), Clear = true });
    hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, onFront, 0, 0, 0);
    Watch();
    watch.Start();
    left = IntPtr.Zero;
    Later(slow, () => { });
    tell(AppWindows.Id(window));
  }

  public void Off(Action then) {
    if (ending) { after += then; return; }
    Land();
    if (frost == null) { then(); return; }
    Stop();
    ending = true;
    frost.Fade(0, slow);
    foreach (var bar in bars) bar.Frost.Fade(0, slow);
    tell("");
    Later(slow, () => { Remove(); then(); });
  }

  void Stop() {
    watch.Stop();
    if (hook != IntPtr.Zero) UnhookWinEvent(hook);
    hook = IntPtr.Zero;
    window = IntPtr.Zero;
  }

  void Remove() {
    Stop();
    ending = false;
    if (frost == null) return;
    foreach (var pane in bars.Select(bar => bar.Frost).Concat(new[] { frost, leaving, arriving })) pane.DestroyHandle();
    bars.Clear();
    frost = leaving = arriving = null;
  }

  void Later(int ms, Action what) {
    after = what;
    began = Environment.TickCount;
    if (ms == 0) { Land(); return; }
    landed.Interval = ms;
    landed.Start();
  }

  void Land() {
    landed.Stop();
    var what = after;
    after = null;
    if (what != null) what();
  }

  static Rectangle Screens() { return new Rectangle(GetSystemMetrics(76), GetSystemMetrics(77), GetSystemMetrics(78), GetSystemMetrics(79)); }

  // A window as large as the screen makes Windows report a full-screen app, which would keep notifications and the wheel away.
  static Rectangle Shorter(Rectangle r) { return new Rectangle(r.X, r.Y, r.Width, r.Height - 1); }

  // Windows makes a window that is put behind an always-on-top one always on top as well.
  static IntPtr Behind(IntPtr h) { return AppWindows.OnTop(h) ? HWND_TOP : h; }

  float Done() { return after == null ? 1 : Frost.Eased((Environment.TickCount - began) / (float)slow); }

  void Pass(IntPtr to) {
    float done = Done();
    bool turningOn = left == IntPtr.Zero;
    float stillSoft = turningOn ? 0 : 1 - done, nowSoft = turningOn || to == left ? done : 1;
    Land();
    left = window;
    window = to;
    if (!AppWindows.OnTop(to)) {
      arriving.Show(nowSoft);
      arriving.Place(HWND_TOP, AppWindows.Frame(to), 0);
      arriving.Fade(0, slow);
    }
    if (AppWindows.IsApp(left) && !AppWindows.OnTop(left)) {
      leaving.Show(stillSoft);
      leaving.Place(Behind(to), AppWindows.Frame(left), Margin);
      leaving.Fade(1, slow);
    }
    tell(AppWindows.Id(to));
    Later(slow, Settle);
  }

  void Settle() {
    frost.Restack(Behind(window));
    arriving.Hide();
    leaving.RemoveTint();
    leaving.Restack(Behind(window));
    leaving.Fade(0, quick * 2);
    Later(quick * 2, leaving.Hide);
    began -= slow;
  }

  void CameToFront(IntPtr h) {
    IntPtr app = AppWindows.AppOf(h);
    if (app != IntPtr.Zero && app != window) Pass(app);
    else if (AppWindows.IsDesktop(h)) Off(() => { });
  }

  void Pressed() {
    IntPtr under = AppWindows.NextAppUnder(frost.Handle, Cursor.Position);
    if (under == IntPtr.Zero) Off(() => { }); else SetForegroundWindow(GetLastActivePopup(under));
  }

  void Watch() {
    if (!AppWindows.IsApp(window)) {
      IntPtr next = AppWindows.NextAppUnder(frost.Handle, null);
      if (next == IntPtr.Zero) { Off(() => { }); return; }
      Pass(next);
    } else if (after == null && !AppWindows.OnTop(window) && NextVisible(window) != frost.Handle) frost.Restack(window);
    if (Screens() != screens) {
      screens = Screens();
      frost.Place(Behind(window), Shorter(screens), 0);
    }
    Rectangle inUse = AppWindows.Frame(window);
    foreach (var bar in bars) {
      Rectangle area = AppWindows.Frame(bar.Window);
      if (area != bar.Area) bar.Frost.Place(HWND_TOPMOST, bar.Area = area, 0);
      bool clear = area.Contains(Cursor.Position) || inUse.Contains(area);
      if (clear == bar.Clear) continue;
      bar.Clear = clear;
      bar.Frost.Restack(HWND_TOPMOST);
      bar.Frost.Fade(clear ? 0 : 1, clear ? quick : slow);
    }
  }

  static IntPtr NextVisible(IntPtr h) {
    do h = GetWindow(h, GW_HWNDNEXT); while (h != IntPtr.Zero && !IsWindowVisible(h));
    return h;
  }
}
