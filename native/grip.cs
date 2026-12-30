// SPDX-License-Identifier: AGPL-3.0-or-later
// A press on the player's tag, which says whether it was a click or a pull. Windows sends the mouse here until the button is up, also from outside.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Grip {
  const int WM_MOUSEMOVE = 0x200, WM_LBUTTONUP = 0x202, WM_CAPTURECHANGED = 0x215, Pulled = 4;
  [DllImport("user32.dll")] static extern IntPtr SetCapture(IntPtr h);
  [DllImport("user32.dll")] static extern bool ReleaseCapture();

  public Action<string> Tell = what => { };
  Point pressedAt;
  bool pulled;

  public bool Holds { get; private set; }

  public void Take(IntPtr window) {
    Holds = true;
    pulled = false;
    pressedAt = Cursor.Position;
    SetCapture(window);
  }

  // True when the button has been let go.
  public bool Follow(int message, float scale) {
    if (!Holds) return false;
    if (message == WM_MOUSEMOVE) {
      Point now = Cursor.Position;
      bool first = !pulled && Math.Max(Math.Abs(now.X - pressedAt.X), Math.Abs(now.Y - pressedAt.Y)) >= Pulled * scale;
      if (first) { pulled = true; Tell("pull"); } else if (pulled) Tell("move");
    }
    if (message == WM_LBUTTONUP) ReleaseCapture();
    if (message != WM_CAPTURECHANGED) return false;
    Holds = false;
    Tell(pulled ? "drop" : "click");
    return true;
  }
}
