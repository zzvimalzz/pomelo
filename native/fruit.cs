// SPDX-License-Identifier: AGPL-3.0-or-later
// Half a pomelo at the edge of the screen whose five segments move with the sound, in the colours of the cover.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;

sealed class Fruit {
  const int Wedges = 5, Kept = 8;
  const float Every = 0.05f, Rise = 0.035f, Fall = 0.15f, Ago = 0.07f;

  readonly float[] past = new float[Kept];
  Color[] colours = { };
  bool plays;
  float high, low, level, time;

  public void Begin() {
    high = low = 0;
    for (int k = 0; k < Kept; k++) past[k] = 0.55f + 0.4f * (float)Math.Sin(k * 1.35f);
    level = past[0];
  }

  public void Look(Color[] colours, bool plays) {
    this.colours = colours;
    this.plays = plays;
  }

  public bool Hear(float loud) {
    if (!plays) return false;
    high = Math.Max(Math.Max(loud, high - (high - low) * 0.012f), 0.002f);
    low = Math.Min(loud, low + (high - low) * 0.02f);
    float part = Math.Max(0, Math.Min((loud - low) / Math.Max(high - low, high * 0.07f), 1)), wanted = 0.08f + 0.92f * (float)Math.Pow(part, 1.3);
    level += (wanted - level) * (1 - (float)Math.Exp(-Every / (wanted > level ? Rise : Fall)));
    time += Every;
    Array.Copy(past, 0, past, 1, Kept - 1);
    past[0] = level;
    return true;
  }

  float LevelOf(int k) {
    if (!plays) return 0.62f;
    float back = Math.Abs(k - 2) * Ago / Every;
    int at = (int)back;
    return 0.16f + (past[at] + (past[at + 1] - past[at]) * (back - at)) * (0.8f + 0.24f * (float)Math.Sin(time * (6 + k * 1.7f) + k * 2));
  }

  Color ColourOf(int k, float seen) {
    float place = ((float)k / Wedges + time * 0.04f) % 1 * colours.Length;
    int at = (int)place;
    float part = place - at;
    Color a = colours[at % colours.Length], b = colours[(at + 1) % colours.Length];
    return Color.FromArgb((int)((plays ? 255 : 153) * seen), (int)(a.R + (b.R - a.R) * part), (int)(a.G + (b.G - a.G) * part), (int)(a.B + (b.B - a.B) * part));
  }

  static GraphicsPath Wedge(float from, float to, float inner, float outer) {
    var path = new GraphicsPath();
    path.AddArc(-outer, -outer - 1, 2 * outer, 2 * outer, from, to - from);
    path.AddArc(-inner, -inner - 1, 2 * inner, 2 * inner, to, from - to);
    path.CloseFigure();
    return path;
  }

  public void Draw(Graphics g, float large, float seen) {
    if (large <= 0 || colours.Length == 0) return;
    for (int k = 0; k < Wedges; k++)
      using (var wedge = Wedge(k * 34 + 7, k * 34 + 37, 5 * large, (8 + 15 * LevelOf(k)) * large))
      using (var colour = new SolidBrush(ColourOf(k, seen))) g.FillPath(colour, wedge);
  }
}
