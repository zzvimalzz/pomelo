// SPDX-License-Identifier: AGPL-3.0-or-later
// What one tool shows in the black tag: its icon, its words, and how far they have come in.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;

sealed class Spring {
  const float Stiffness = 230, Damping = 21;
  public float At, Speed;
  public bool Move(float to, float seconds, bool jump) {
    for (float left = seconds; !jump && left > 0; left -= 0.004f) {
      Speed += (Stiffness * (to - At) - Damping * Speed) * Math.Min(left, 0.004f);
      At += Speed * Math.Min(left, 0.004f);
    }
    if (!jump && (Math.Abs(to - At) > 0.002f || Math.Abs(Speed) > 0.02f)) return true;
    At = to;
    Speed = 0;
    return false;
  }
}

sealed class TagPart {
  const float Gap = 21;
  static readonly float Capitals = TopOfCapitals();
  static readonly Color Green = Color.FromArgb(76, 208, 138), Pink = Color.FromArgb(255, 111, 145);
  public readonly Spring There = new Spring(), Open = new Spring(), Filled = new Spring();
  public readonly GraphicsPath Icon, Word = new GraphicsPath(), More = new GraphicsPath();
  public Fruit Fruit;
  public Action Pressed;
  public string[] Next;
  public Color Colour = Green;
  public bool On, Solid, Empty, Leftwards, Shows;
  public long Introduced;
  public RectangleF Text;
  public float Bar, At, From, Extra;

  public TagPart(GraphicsPath icon) { Icon = icon; }

  public void Announce(string word, string more) {
    On = false;
    Introduced = -1;
    Write(word, more);
  }

  public void Write(string word, string more) {
    Bar = 0;
    Word.Reset();
    More.Reset();
    using (var family = new FontFamily("Segoe UI Semibold")) Word.AddString(word, family, 0, 13, PointF.Empty, StringFormat.GenericTypographic);
    Text = Word.GetBounds();
    Text.Y = Capitals;
    if (more == null) return;
    Bar = Text.Right + Gap / 2 + 0.5f;
    using (var family = new FontFamily("Segoe UI")) More.AddString(more, family, 0, 13, new PointF(Text.Right + Gap, 0), StringFormat.GenericTypographic);
    Text.Width = More.GetBounds().Right - Text.X;
  }

  static float TopOfCapitals() {
    using (var family = new FontFamily("Segoe UI Semibold")) using (var path = new GraphicsPath()) {
      path.AddString("H", family, 0, 13, PointF.Empty, StringFormat.GenericTypographic);
      return path.GetBounds().Y;
    }
  }

  static string Cut(string text, string family, float widest) {
    for (int length = text.Length; ; length--) {
      string now = length == text.Length ? text : text.Substring(0, length).TrimEnd() + "\u2026";
      using (var face = new FontFamily(family)) using (var path = new GraphicsPath()) {
        path.AddString(now, face, 0, 13, PointF.Empty, StringFormat.GenericTypographic);
        if (length == 0 || path.GetBounds().Right <= widest) return now;
      }
    }
  }

  public static TagPart OfMusic() { return new TagPart(null) { Colour = Color.White, Extra = 8 }; }

  public void Say(string title, string artist, bool show) {
    Next = new[] { Cut(title, "Segoe UI Semibold", 180), artist == "" ? null : Cut(artist, "Segoe UI", 120) };
    Shows = show;
  }

  public static TagPart OfPin() {
    var part = new TagPart(PinIcon()) { Colour = Pink, Solid = true };
    part.Announce("On top", null);
    return part;
  }

  public static GraphicsPath CupIcon() {
    var path = new GraphicsPath();
    path.AddLines(new[] { new PointF(5, 9), new PointF(16, 9), new PointF(16, 15) });
    path.AddArc(8, 11, 8, 8, 0, 90);
    path.AddArc(5, 11, 8, 8, 90, 90);
    path.CloseFigure();
    path.AddArc(13, 10, 6.5f, 5.5f, -90, 180);
    path.StartFigure();
    path.AddLine(8, 3, 8, 5.5f);
    path.StartFigure();
    path.AddLine(12.5f, 3, 12.5f, 5.5f);
    return path;
  }

  static GraphicsPath PinIcon() {
    var path = new GraphicsPath();
    path.AddLine(12, 17, 12, 22);
    path.StartFigure();
    path.AddPolygon(new[] { new PointF(8.5f, 3), new PointF(15.5f, 3), new PointF(14.5f, 9.5f), new PointF(18, 13), new PointF(18, 16), new PointF(6, 16), new PointF(6, 13), new PointF(9.5f, 9.5f) });
    return path;
  }

  public static GraphicsPath FrameIcon() {
    var path = new GraphicsPath();
    foreach (int[] corner in new[] { new[] { 3, 3, 180, 3, 8 }, new[] { 15, 3, 270, 16, 3 }, new[] { 15, 15, 0, 21, 16 }, new[] { 3, 15, 90, 8, 21 } }) {
      path.StartFigure();
      path.AddLine(corner[3], corner[4], corner[3], corner[4]);
      path.AddArc(corner[0], corner[1], 6, 6, corner[2], 90);
      if (corner[2] == 180) path.AddLine(6, 3, 8, 3);
      if (corner[2] == 270) path.AddLine(21, 6, 21, 8);
      if (corner[2] == 0) path.AddLine(18, 21, 16, 21);
      if (corner[2] == 90) path.AddLine(3, 18, 3, 16);
    }
    path.AddRectangle(new RectangleF(8, 8.5f, 8, 7));
    return path;
  }
}
