// SPDX-License-Identifier: AGPL-3.0-or-later
// Awake: keeps a laptop running with its lid closed, and says so in the tag, which hangs at the main screen while Focus is off.
using System;
using System.Drawing;
using System.Windows.Forms;

sealed class Awake {
  readonly Timer watch = new Timer { Interval = 250 };
  readonly Focus focus;
  readonly Lid lid;
  readonly Tag tag;
  readonly Action<bool> started;
  bool on;

  public Awake(Focus focus, Tag tag, Lid lid, Action<bool> started, Action pressed) {
    this.focus = focus;
    this.tag = tag;
    this.lid = lid;
    this.started = started;
    tag.ForAwake.Pressed = pressed;
    watch.Tick += (s, e) => Watch();
  }

  public void On() {
    if (on) return;
    on = true;
    bool closed = lid != null && Lid.IsThere() && lid.StayOn();
    started(closed);
    tag.ForAwake.Announce("Awake", closed ? "You can close the lid" : "Screen stays on");
    Watch();
    watch.Start();
  }

  public void Off() {
    if (!on) return;
    on = false;
    if (lid != null) lid.Restore();
    watch.Stop();
    tag.Show(tag.ForAwake, false);
  }

  void Watch() {
    Screen screen = Screen.PrimaryScreen;
    if (!focus.IsOn) tag.Place(new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.WorkingArea.Top), AppWindows.Scale(tag.Handle));
    tag.Show(tag.ForAwake, !AppWindows.FillsScreen());
  }
}
