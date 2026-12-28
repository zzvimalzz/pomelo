// SPDX-License-Identifier: AGPL-3.0-or-later
// On top: the chosen windows stay above all others, a smaller one above a larger one, each with a tag that lets go of it.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class OnTop {
  const uint EVENT_SYSTEM_FOREGROUND = 3, EVENT_OBJECT_LOCATIONCHANGE = 0x800B, GW_HWNDPREV = 3, SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10;
  const int FromRight = 200, TagHeight = 34, Rested = 180;
  static readonly IntPtr HWND_TOPMOST = (IntPtr)(-1), HWND_NOTOPMOST = (IntPtr)(-2);

  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  sealed class Kept { public string Id; public IntPtr Window; public Tag Tag; public WinEvent Moves; public Rectangle Frame; public long MovedAt = -Rested; }

  readonly Action<string, bool, bool> tell;
  readonly List<Kept> all = new List<Kept>();
  readonly Timer watch = new Timer { Interval = 100 };
  readonly Stopwatch clock = Stopwatch.StartNew();
  WinEvent fronts;

  public OnTop(Action<string, bool, bool> tell) {
    this.tell = tell;
    watch.Tick += (s, e) => Watch();
  }

  static bool Set(IntPtr h, bool on) {
    SetWindowPos(h, on ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    return AppWindows.OnTop(h) == on;
  }

  public void Keep(string id) {
    IntPtr h = AppWindows.Find(id);
    bool open = h != IntPtr.Zero, done = open && Set(h, true);
    if (done && all.All(k => k.Id != id)) {
      var kept = new Kept { Id = id, Window = h, Tag = new Tag("On top", Tag.PinIcon(), !Focus.Moves(), () => LetGo(id)) };
      kept.Moves = new WinEvent(EVENT_OBJECT_LOCATIONCHANGE, h, moved => { if (moved == h) Moved(kept); });
      all.Add(kept);
      if (fronts == null) fronts = new WinEvent(EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, Raise);
      Raise(h);
      Watch();
      watch.Start();
    }
    tell(id, done, open && !done);
  }

  public void LetGo(string id) {
    IntPtr h = AppWindows.Find(id);
    bool stuck = h != IntPtr.Zero && !Set(h, false);
    if (!stuck) Forget(all.FirstOrDefault(k => k.Id == id));
    tell(id, stuck, stuck);
  }

  public void LetGoOfAll() { foreach (var kept in all.ToArray()) LetGo(kept.Id); }

  void Forget(Kept kept) {
    if (kept == null) return;
    kept.Moves.Dispose();
    kept.Tag.Leave();
    all.Remove(kept);
    if (all.Count > 0) return;
    watch.Stop();
    fronts.Dispose();
    fronts = null;
  }

  static long Size(Kept kept) { var f = AppWindows.Frame(kept.Window); return (long)f.Width * f.Height; }

  void Raise(IntPtr h) {
    var front = all.FirstOrDefault(k => k.Window == h);
    if (front == null) return;
    foreach (var smaller in all.Where(k => k != front && Size(k) < Size(front)).OrderByDescending(Size)) Set(smaller.Window, true);
    foreach (var kept in all) StackTag(kept);
  }

  static void StackTag(Kept kept) {
    IntPtr above = GetWindow(kept.Window, GW_HWNDPREV);
    if (above != kept.Tag.Handle) SetWindowPos(kept.Tag.Handle, above == IntPtr.Zero ? HWND_TOPMOST : above, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
  }

  void Moved(Kept kept) {
    Rectangle now = AppWindows.Frame(kept.Window);
    if (now == kept.Frame || !AppWindows.IsApp(kept.Window)) return;
    kept.Frame = now;
    kept.MovedAt = clock.ElapsedMilliseconds;
    kept.Tag.Show(false);
    PlaceTag(kept);
  }

  static void PlaceTag(Kept kept) {
    float scale = AppWindows.Scale(kept.Window);
    Rectangle f = kept.Frame;
    bool noRoom = f.Top - Screen.FromHandle(kept.Window).Bounds.Top < TagHeight * scale;
    kept.Tag.Place(new Point(Math.Max(f.Left + f.Width / 2, f.Right - (int)(FromRight * scale)), f.Top), noRoom, scale);
  }

  void Watch() {
    foreach (var kept in all.ToArray()) {
      if (AppWindows.Find(kept.Id) == IntPtr.Zero || !AppWindows.OnTop(kept.Window)) {
        Forget(kept);
        tell(kept.Id, false, false);
        continue;
      }
      bool seen = AppWindows.IsApp(kept.Window);
      if (seen) {
        kept.Frame = AppWindows.Frame(kept.Window);
        PlaceTag(kept);
        StackTag(kept);
      }
      kept.Tag.Show(seen && clock.ElapsedMilliseconds - kept.MovedAt >= Rested && !kept.Frame.Contains(Screen.FromHandle(kept.Window).Bounds));
    }
  }
}
