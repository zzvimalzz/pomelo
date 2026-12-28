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
  const int Slow = 700, Quick = 150, Margin = 100, BarMargin = 60;
  static readonly IntPtr HWND_TOP = IntPtr.Zero, HWND_TOPMOST = (IntPtr)(-1);

  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int what);

  sealed class Bar { public IntPtr Window; public Veil Veil; public Rectangle Area; public int Margin; public bool Clear; }

  readonly Action<string> tell;
  readonly Timer watch = new Timer { Interval = 100 }, landed = new Timer();
  readonly List<Bar> bars = new List<Bar>();
  WinEvent fronts;
  Tag tag;
  IntPtr window, left;
  Rectangle screens;
  Frost frost;
  Veil arriving;
  int slow, quick, began;
  bool ending;
  Action after;

  public Focus(Action<string> tell) {
    this.tell = tell;
    watch.Tick += (s, e) => Watch();
    landed.Tick += (s, e) => Land();
  }

  public static bool Moves() { return SystemInformation.UIEffectsEnabled && new Windows.UI.ViewManagement.UISettings().AnimationsEnabled; }

  public void On(IntPtr target, bool dark) {
    Land();
    Remove();
    bool moves = Moves();
    bool plain = !new Windows.UI.ViewManagement.UISettings().AdvancedEffectsEnabled;
    slow = moves ? Slow : 0;
    quick = moves ? Quick : 0;
    window = target;
    screens = Screens();
    int strength = (int)(255 * (plain ? 0.62 : dark ? 0.32 : 0.16));
    Color tint = dark ? Color.FromArgb(strength, 22, 22, 28) : Color.FromArgb(strength, 255, 255, 255);
    frost = new Frost(plain ? 0 : 1, tint, Pressed);
    arriving = new Veil(plain ? 0 : 8, tint);
    arriving.Show(1);
    frost.Place(Behind(window), Shorter(screens), 0);
    frost.Fade(1, slow);
    foreach (string name in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" })
      for (IntPtr bar = IntPtr.Zero; (bar = FindWindowEx(IntPtr.Zero, bar, name, null)) != IntPtr.Zero;) bars.Add(new Bar { Window = bar, Veil = new Veil(plain ? 0 : 3, tint), Clear = true });
    fronts = new WinEvent(EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, CameToFront);
    tag = new Tag("Focus", Tag.FocusIcon(), !moves, () => Off(() => { }));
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
    foreach (var bar in bars) bar.Veil.Fade(0, slow);
    tag.Leave();
    tell("");
    Later(slow, () => { Remove(); then(); });
  }

  void Stop() {
    watch.Stop();
    if (fronts != null) fronts.Dispose();
    fronts = null;
    window = IntPtr.Zero;
  }

  void Remove() {
    Stop();
    ending = false;
    if (frost == null) return;
    frost.DestroyHandle();
    tag.Destroy();
    foreach (var veil in bars.Select(bar => bar.Veil).Concat(new[] { arriving })) veil.Destroy();
    bars.Clear();
    frost = null;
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
      arriving.Place(HWND_TOP, AppWindows.Frame(to), Margin);
      arriving.Show(nowSoft);
      arriving.Fade(0, slow);
    }
    if (AppWindows.IsApp(left) && !AppWindows.OnTop(left)) frost.GrowOver(AppWindows.Frame(left), stillSoft, slow);
    Frost.WhenDrawn(() => { if (window == to) frost.Restack(Behind(to)); });
    tell(AppWindows.Id(to));
    Later(slow, () => { frost.Whole(); arriving.Hide(); arriving.Show(1); });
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
    Screen screen = Screen.FromHandle(window);
    tag.Place(new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.WorkingArea.Top), true, AppWindows.Scale(window));
    tag.Show(!inUse.Contains(screen.Bounds));
    foreach (var bar in bars) {
      Rectangle area = AppWindows.Frame(bar.Window);
      int margin = Math.Max(0, Math.Min(BarMargin, Gap(area, inUse)));
      if (area != bar.Area || margin != bar.Margin) bar.Veil.Place(HWND_TOPMOST, bar.Area = area, bar.Margin = margin);
      bool clear = area.Contains(Cursor.Position) || inUse.Contains(area);
      if (clear == bar.Clear) continue;
      bar.Clear = clear;
      bar.Veil.Restack(HWND_TOPMOST);
      bar.Veil.Fade(clear ? 0 : 1, clear ? quick : slow);
    }
  }

  static int Gap(Rectangle a, Rectangle b) { return Math.Max(Math.Max(a.Left - b.Right, b.Left - a.Right), Math.Max(a.Top - b.Bottom, b.Top - a.Bottom)); }

  static IntPtr NextVisible(IntPtr h) {
    do h = GetWindow(h, GW_HWNDNEXT); while (h != IntPtr.Zero && !IsWindowVisible(h));
    return h;
  }
}
