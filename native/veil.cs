// SPDX-License-Identifier: AGPL-3.0-or-later
// The frost of one place on the screen: a tint exactly over it, and above the tint a blur that softens its edge into what is around it.
using System;
using System.Drawing;
using System.Linq;

sealed class Veil {
  readonly Frost tint, blur;
  readonly Frost[] panes;

  public Veil(int steps, Color colour) {
    tint = new Frost(0, colour, null);
    blur = steps > 0 ? new Frost(steps, Color.Transparent, null) : null;
    panes = new[] { tint, blur }.Where(pane => pane != null).ToArray();
  }

  public void Place(IntPtr after, Rectangle area, int margin) {
    if (blur != null) blur.Place(after, area, margin);
    tint.Place(blur == null ? after : blur.Handle, area, 0);
  }

  public void Restack(IntPtr after) { foreach (var pane in panes) pane.Restack(after); }
  public void Show(float opacity) { foreach (var pane in panes) pane.Show(opacity); }
  public void Fade(float to, int ms) { foreach (var pane in panes) pane.Fade(to, ms); }
  public void Hide() { foreach (var pane in panes) pane.Hide(); }
  public void Destroy() { foreach (var pane in panes) pane.DestroyHandle(); }
}
