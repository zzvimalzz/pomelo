// SPDX-License-Identifier: AGPL-3.0-or-later
// Focus: the window in use stays sharp and everything behind it is frosted. When another comes to the front, the old one softens in
// its place while the new one clears. The curtain hides the moment in which Windows changes them.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Focus {
  const uint EVENT_SYSTEM_FOREGROUND = 3, GW_HWNDNEXT = 2, GW_HWNDPREV = 3;
  const int Slow = 700, Quick = 150, Closing = 80, Grace = 300, Resting = 100, Alert = 15, BarMargin = 60;
  static readonly IntPtr HWND_TOP = IntPtr.Zero, HWND_TOPMOST = (IntPtr)(-1);

  delegate void EventProc(IntPtr hook, uint what, IntPtr h, int part, int child, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, EventProc proc, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point at);
  [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int what);

  sealed class Bar { public IntPtr Window; public Veil Veil; public Rectangle Area; public int Margin; public bool Clear; }

  readonly Action<string> tell;
  readonly Tag tag;
  readonly Timer watch = new Timer { Interval = Resting }, landed = new Timer();
  readonly List<Bar> bars = new List<Bar>();
  readonly EventProc onFront;       // kept in a field so that the GC cannot collect it
  IntPtr hook;
  IntPtr window;
  Rectangle screens;
  Frost frost, curtain;
  Mirror mirror;
  int slow, quick, passed, chosen;
  bool drawn, ending;
  Action after;

  public Focus(Tag tag, Action<string> tell) {
    this.tag = tag;
    this.tell = tell;
    tag.ForFocus.Pressed = () => Off(() => { });
    onFront = (a, b, h, part, e, f, g) => CameToFront(h);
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
    curtain = new Frost(plain ? 0 : 1, tint, null);
    mirror = new Mirror();
    drawn = false;
    frost.Place(Behind(window), Shorter(screens), 0);
    frost.Fade(1, slow);
    passed = chosen = Environment.TickCount;
    foreach (string name in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" })
      for (IntPtr bar = IntPtr.Zero; (bar = FindWindowEx(IntPtr.Zero, bar, name, null)) != IntPtr.Zero;) bars.Add(new Bar { Window = bar, Veil = new Veil(plain ? 0 : 3, tint), Clear = true });
    hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, onFront, 0, 0, 0);
    tag.ForFocus.Announce("Focus", null);
    Watch();
    watch.Start();
    tell(AppWindows.Id(window));
  }

  public void Off(Action then) {
    if (ending) { after += then; return; }
    Land();
    if (frost == null) { then(); return; }
    Stop();
    ending = true;
    mirror.Hide();
    curtain.Fade(0, quick);
    frost.Fade(0, slow);
    foreach (var bar in bars) bar.Veil.Fade(0, slow);
    tag.Show(tag.ForFocus, false);
    tell("");
    Later(slow, () => { Remove(); then(); });
  }

  public bool IsOn { get { return window != IntPtr.Zero; } }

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
    frost.DestroyHandle();
    curtain.DestroyHandle();
    mirror.Hide();
    mirror.DestroyHandle();
    foreach (var bar in bars) bar.Veil.Destroy();
    bars.Clear();
    frost = null;
  }

  void Later(int ms, Action what) {
    after = what;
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

  // Windows makes a window always on top when it is put behind one that is, unless that is the lowest of them.
  static IntPtr Behind(IntPtr h) { return AppWindows.OnTop(h) ? HWND_TOP : h; }

  IntPtr LowestOnTop() {
    IntPtr last = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Shell_TrayWnd", null);
    for (IntPtr h = last; h != IntPtr.Zero && AppWindows.OnTop(h); h = GetWindow(h, GW_HWNDNEXT)) if (h != curtain.Handle) last = h;
    return last;
  }

  // Windows shows a window that comes to the front before it tells other programs, so the curtain has to be up by then.
  void Draw(int ms) {
    if (drawn) return;
    drawn = true;
    curtain.Restack(HWND_TOPMOST);   // put behind the lowest one alone, it would not be on top
    curtain.Place(LowestOnTop(), Shorter(screens), 0);
    if (!Opening() && !AppWindows.OnTop(window)) mirror.Show(window, GetWindow(curtain.Handle, GW_HWNDPREV));
    curtain.Fade(1, ms);
  }

  bool Opening() { return Environment.TickCount - passed < slow; }

  void Open(int ms) {
    drawn = false;
    curtain.Fade(0, ms);
    mirror.FadeAway(ms);
  }

  void Pass(IntPtr to) {
    bool late = !drawn && AppWindows.IsApp(window) && !AppWindows.OnTop(window);
    if (late) mirror.Show(window, Behind(to));
    window = to;
    frost.Restack(late ? mirror.Handle : Behind(to));
    Open(slow);
    passed = Environment.TickCount;
    tell(AppWindows.Id(to));
  }

  void CameToFront(IntPtr h) {
    IntPtr app = AppWindows.AppOf(h);
    if (app != IntPtr.Zero && app != window) Pass(app);
    else if (AppWindows.IsDesktop(h)) Off(() => { });
    else Watch();
  }

  void Pressed() {
    IntPtr under = AppWindows.NextAppUnder(frost.Handle, Cursor.Position);
    if (under == IntPtr.Zero) { Off(() => { }); return; }
    chosen = Environment.TickCount;
    Draw(0);
    Frost.WhenDrawn(() => SetForegroundWindow(GetLastActivePopup(under)));
  }

  void Watch() {
    if (!AppWindows.IsApp(window)) {
      IntPtr below = AppWindows.NextAppUnder(frost.Handle, null);
      if (below == IntPtr.Zero) { Off(() => { }); return; }
      Pass(below);
    }
    IntPtr next = NextVisible(AppWindows.OnTop(window) ? LowestOnTop() : window);
    if ((next == mirror.Handle ? NextVisible(next) : next) != frost.Handle) frost.Restack(Behind(window));
    bool overChooser = AppWindows.IsChooser(WindowFromPoint(Cursor.Position));
    watch.Interval = overChooser ? Alert : Resting;
    int now = Environment.TickCount;
    bool choosing = AppWindows.IsChooser(GetForegroundWindow()) || (overChooser && Control.MouseButtons == MouseButtons.Left);
    if (choosing && now - passed > Quick) chosen = now;
    if (chosen - passed > 0 && now - chosen < Grace) Draw(slow == 0 ? 0 : Closing);
    else if (drawn) Open(quick);
    else if (!Opening() && now - chosen > 2 * Grace && IsWindowVisible(curtain.Handle)) curtain.Hide();
    if (Screens() != screens) {
      screens = Screens();
      frost.Place(Behind(window), Shorter(screens), 0);
    }
    Rectangle inUse = AppWindows.Frame(window);
    Screen screen = Screen.FromHandle(window);
    tag.Place(new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.WorkingArea.Top), AppWindows.Scale(window));
    tag.Show(tag.ForFocus, !inUse.Contains(screen.Bounds));
    foreach (var bar in bars) {
      Rectangle area = AppWindows.Frame(bar.Window);
      int margin = Math.Max(0, Math.Min(BarMargin, Gap(area, inUse)));
      if (area != bar.Area || margin != bar.Margin) bar.Veil.Place(HWND_TOPMOST, bar.Area = area, bar.Margin = margin);
      bool clear = area.Contains(Cursor.Position) || inUse.Contains(area);
      // The taskbar goes above the veil when a program that filled the screen, such as Windows' snipping, has closed.
      if (clear == bar.Clear && (clear || IsOver(bar.Veil.Lowest, bar.Window))) continue;
      bar.Clear = clear;
      bar.Veil.Restack(HWND_TOPMOST);
      bar.Veil.Fade(clear ? 0 : 1, clear ? quick : slow);
    }
  }

  static bool IsOver(IntPtr upper, IntPtr lower) {
    while (upper != IntPtr.Zero && upper != lower) upper = GetWindow(upper, GW_HWNDNEXT);
    return upper == lower;
  }

  static int Gap(Rectangle a, Rectangle b) { return Math.Max(Math.Max(a.Left - b.Right, b.Left - a.Right), Math.Max(a.Top - b.Bottom, b.Top - a.Bottom)); }

  static IntPtr NextVisible(IntPtr h) {
    do h = GetWindow(h, GW_HWNDNEXT); while (h != IntPtr.Zero && !IsWindowVisible(h));
    return h;
  }
}
