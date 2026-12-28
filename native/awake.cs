// SPDX-License-Identifier: AGPL-3.0-or-later
// Awake: keeps a laptop running with its lid closed, and the tag that says so. It hangs at the main screen, beside the one of Focus, and is not there while a program fills the screen.
using System;
using System.Drawing;
using System.Windows.Forms;

sealed class Awake {
  readonly Timer watch = new Timer { Interval = 250 };
  readonly Focus focus;
  readonly Lid lid;
  readonly Action<bool> started;
  readonly Action pressed;
  Tag tag;

  public Awake(Focus focus, Lid lid, Action<bool> started, Action pressed) {
    this.focus = focus;
    this.lid = lid;
    this.started = started;
    this.pressed = pressed;
    watch.Tick += (s, e) => Watch();
  }

  public void On() {
    if (tag != null) return;
    bool closed = lid != null && Lid.IsThere() && lid.StayOn();
    started(closed);
    tag = new Tag("Awake", closed ? "You can close the lid" : "Screen stays on", Tag.CupIcon(), !Focus.Moves(), pressed);
    Watch();
    watch.Start();
  }

  public void Off() {
    if (tag == null) return;
    if (lid != null) lid.Restore();
    watch.Stop();
    tag.Leave();
    tag = null;
  }

  void Watch() {
    Screen screen = Screen.PrimaryScreen;
    tag.Aside(focus.HasTagOn(screen));
    tag.Place(new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.WorkingArea.Top), AppWindows.Scale(tag.Handle));
    tag.Show(!AppWindows.FillsScreen());
  }
}
