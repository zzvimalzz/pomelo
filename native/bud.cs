// SPDX-License-Identifier: AGPL-3.0-or-later
// The player at rest: the black bud at the edge of the screen with half a pomelo in it that moves with the sound.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Bud : Layer {
  const int WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_CAPTURECHANGED = 0x215;
  const int Wedges = 5, Kept = 8, Pulled = 4, Room = 3;
  const float Curve = 0.552f, Every = 0.05f, Rise = 0.035f, Fall = 0.15f, Ago = 0.07f;

  [DllImport("user32.dll")] static extern IntPtr SetCapture(IntPtr h);
  [DllImport("user32.dll")] static extern bool ReleaseCapture();

  readonly Action<string> tell;
  readonly float[] past = new float[Kept];
  Point edge, pressedAt;
  Matrix turned = new Matrix();
  float[] size = new float[4];
  Color[] colours = { };
  bool plays, dark, pressed, pulled;
  float scale = 1, high, low, level, time;

  public bool IsOn { get; private set; }

  public Bud(Action<string> tell) { this.tell = tell; }

  public void On(Point at, string side, int[] shape, bool plays, bool dark, Color[] colours) {
    edge = at;
    size = shape.Select(one => (float)one).ToArray();
    this.plays = plays;
    this.dark = dark;
    this.colours = colours;
    turned = side == "right" ? new Matrix(0, 1, -1, 0, 0, 0) : side == "left" ? new Matrix(0, -1, 1, 0, 0, 0) : side == "bottom" ? new Matrix(-1, 0, 0, -1, 0, 0) : new Matrix();
    if (!IsOn) { high = low = 0; for (int k = 0; k < Kept; k++) past[k] = 0.55f + 0.4f * (float)Math.Sin(k * 1.35f); level = past[0]; }
    IsOn = true;
    Draw();
    Reveal(true);
    scale = AppWindows.Scale(Handle);
    Draw();
    tell("drawn");
  }

  public void Off() {
    IsOn = false;
    if (pressed) Clear(); else Reveal(false);
  }

  void Clear() { using (var nothing = new Bitmap(1, 1, PixelFormat.Format32bppPArgb)) Put(nothing, edge.X, edge.Y); }

  public void Hear(float loud) {
    if (!IsOn || !plays) return;
    high = Math.Max(Math.Max(loud, high - (high - low) * 0.012f), 0.002f);
    low = Math.Min(loud, low + (high - low) * 0.02f);
    float part = Math.Max(0, Math.Min((loud - low) / Math.Max(high - low, high * 0.07f), 1)), wanted = 0.08f + 0.92f * (float)Math.Pow(part, 1.3);
    level += (wanted - level) * (1 - (float)Math.Exp(-Every / (wanted > level ? Rise : Fall)));
    time += Every;
    Array.Copy(past, 0, past, 1, Kept - 1);
    past[0] = level;
    Draw();
  }

  float LevelOf(int k) {
    if (!plays) return 0.62f;
    float back = Math.Abs(k - 2) * Ago / Every;
    int at = (int)back;
    return 0.16f + (past[at] + (past[at + 1] - past[at]) * (back - at)) * (0.8f + 0.24f * (float)Math.Sin(time * (6 + k * 1.7f) + k * 2));
  }

  Color ColourOf(int k) {
    float place = ((float)k / Wedges + time * 0.04f) % 1 * colours.Length;
    int at = (int)place;
    float part = place - at;
    Color a = colours[at % colours.Length], b = colours[(at + 1) % colours.Length];
    return Color.FromArgb(plays ? 255 : 153, (int)(a.R + (b.R - a.R) * part), (int)(a.G + (b.G - a.G) * part), (int)(a.B + (b.B - a.B) * part));
  }

  GraphicsPath Outline() {
    float w = size[0], h = size[1], s = Math.Min(size[3], w / 2), r = Math.Max(0, Math.Min(size[2], Math.Min(h, w - s))), q = Curve;
    var path = new GraphicsPath();
    path.AddLine(-h - s, -1, -h - s, 0);
    path.AddBezier(-h - s, 0, -h - s + s * q, 0, -h, s - s * q, -h, s);
    path.AddBezier(-h, w - r, -h, w - r + r * q, -h + r - r * q, w, -h + r, w);
    path.AddBezier(h - r, w, h - r + r * q, w, h, w - r + r * q, h, w - r);
    path.AddBezier(h, s, h, s - s * q, h + s - s * q, 0, h + s, 0);
    path.AddLine(h + s, 0, h + s, -1);
    path.CloseFigure();
    return path;
  }

  static GraphicsPath Wedge(float from, float to, float inner, float outer) {
    var path = new GraphicsPath();
    path.AddArc(-outer, -outer - 1, 2 * outer, 2 * outer, from, to - from);
    path.AddArc(-inner, -inner - 1, 2 * inner, 2 * inner, to, from - to);
    path.CloseFigure();
    return path;
  }

  void Draw() {
    int deep = (int)Math.Ceiling((size[0] + Room) * scale), reach = (int)Math.Ceiling((size[1] + size[3] + Room) * scale);
    var corners = new[] { new PointF(-reach, 0), new PointF(reach, deep) };
    turned.TransformPoints(corners);
    int left = (int)Math.Min(corners[0].X, corners[1].X), top = (int)Math.Min(corners[0].Y, corners[1].Y);
    using (var picture = new Bitmap((int)Math.Abs(corners[0].X - corners[1].X), (int)Math.Abs(corners[0].Y - corners[1].Y), PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(picture))
      using (var shape = Outline())
      using (var fill = new SolidBrush(Black))
      using (var line = new Pen(Edge, 1)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform(-left, -top);
        g.ScaleTransform(scale, scale);
        g.MultiplyTransform(turned);
        g.FillPath(fill, shape);
        if (dark) g.DrawPath(line, shape);
        float large = Math.Max(0, Math.Min((size[0] - 3) / 25, 1.25f));
        for (int k = 0; k < Wedges; k++)
          using (var wedge = Wedge(k * 34 + 7, k * 34 + 37, 5 * large, (8 + 15 * LevelOf(k)) * large))
          using (var colour = new SolidBrush(ColourOf(k))) g.FillPath(colour, wedge);
      }
      Put(picture, edge.X + left, edge.Y + top);
    }
  }

  protected override void Hover() { if (Over && IsOn && !pressed) tell("over"); }

  void Release() {
    if (!pressed) return;
    pressed = false;
    tell(pulled ? "drop" : "click");
    if (!IsOn) Reveal(false);
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_LBUTTONDOWN && IsOn) {
      pressed = true;
      pulled = false;
      pressedAt = Cursor.Position;
      SetCapture(Handle);
    }
    if (m.Msg == WM_MOUSEMOVE && pressed) {
      Point now = Cursor.Position;
      bool first = !pulled && Math.Max(Math.Abs(now.X - pressedAt.X), Math.Abs(now.Y - pressedAt.Y)) >= Pulled * scale;
      if (first) { pulled = true; tell("pull"); } else if (pulled) tell("move");
    }
    if (m.Msg == WM_LBUTTONUP) ReleaseCapture();
    if (m.Msg == WM_CAPTURECHANGED) Release();
    base.WndProc(ref m);
  }
}
