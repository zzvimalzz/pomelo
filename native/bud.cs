// SPDX-License-Identifier: AGPL-3.0-or-later
// The player at rest: the black bud at the edge of the screen with half a pomelo in it that moves with the sound, or a part of the black tag.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Text;
using System.Windows.Forms;

sealed class Bud : Layer {
  const int WM_LBUTTONDOWN = 0x201, Room = 3;
  const float Curve = 0.552f;

  readonly Tag tag;
  readonly Action<string> tell;
  readonly Grip grip = new Grip();
  readonly Fruit fruit = new Fruit();
  Point edge;
  Matrix turned = new Matrix();
  float[] size = new float[4];
  bool dark, inTag;
  float scale = 1;

  public bool IsOn { get; private set; }

  public Bud(Tag tag, Action<string> tell) {
    this.tag = tag;
    this.tell = tell;
    grip.Tell = tell;
    tag.Hold(fruit, tell);
  }

  public void On(Point at, string side, int[] shape, bool plays, bool dark, Color[] colours) {
    if (!IsOn) fruit.Begin();
    fruit.Look(colours, plays);
    if (IsOn && inTag != (side == "tag")) Off();
    IsOn = true;
    inTag = side == "tag";
    if (inTag) { tag.HangMusic(at, false); tell("drawn"); return; }
    edge = at;
    size = shape.Select(one => (float)one).ToArray();
    this.dark = dark;
    turned = side == "right" ? new Matrix(0, 1, -1, 0, 0, 0) : side == "left" ? new Matrix(0, -1, 1, 0, 0, 0) : side == "bottom" ? new Matrix(-1, 0, 0, -1, 0, 0) : new Matrix();
    Draw();
    Reveal(true);
    scale = AppWindows.Scale(Handle);
    Draw();
    tell("drawn");
  }

  public void Await(Point at) {
    if (IsOn && !inTag) Off();
    IsOn = inTag = true;
    tag.HangMusic(at, true);
  }

  public void Off() {
    if (!IsOn) return;
    IsOn = false;
    if (inTag) tag.LetMusicGo(); else if (grip.Holds) Clear(); else Reveal(false);
  }

  void Clear() { using (var nothing = new Bitmap(1, 1, PixelFormat.Format32bppPArgb)) Put(nothing, edge.X, edge.Y); }

  public void Says(string coded, bool show) {
    string[] words;
    try { words = Encoding.UTF8.GetString(Convert.FromBase64String(coded)).Split('\n'); } catch (FormatException) { return; }
    if (words.Length == 2) tag.Say(words[0], words[1], show);
  }

  public void Hear(float loud) { if (IsOn && fruit.Hear(loud)) { if (inTag) tag.Redraw(); else Draw(); } }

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
        fruit.Draw(g, Math.Max(0, Math.Min((size[0] - 3) / 25, 1.25f)), 1);
      }
      Put(picture, edge.X + left, edge.Y + top);
    }
  }

  protected override void Hover() { if (Over && IsOn && !grip.Holds) tell("over"); }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_LBUTTONDOWN && IsOn) grip.Take(Handle);
    if (grip.Follow(m.Msg, scale) && !IsOn) Reveal(false);
    base.WndProc(ref m);
  }
}
