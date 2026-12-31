// SPDX-License-Identifier: AGPL-3.0-or-later
// The black tag at the upper edge of the screen: the icons of Focus and Awake, the pin of a window that reaches it, and the player when it rests there.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Windows.Forms;

sealed class Tag : Layer {
  const int WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202;
  const float Curve = 0.5523f;
  public const float RestHalf = 25, RestDepth = 28, OpenDepth = 36, Beside = 12;
  const float Room = 6, IconSize = 17, IconsApart = 34, Between = 8, Capital = 9.1f;
  const int Introduced = 2200, Moving = 15, Waiting = 100;
  static readonly Color Pale = Color.FromArgb(196, 255, 255, 255);

  readonly Timer timer = new Timer();
  readonly Grip grip = new Grip();
  readonly Stopwatch clock = Stopwatch.StartNew();
  readonly Spring depth = new Spring();
  readonly TagPart pin = TagPart.OfPin(), focus = new TagPart(TagPart.FrameIcon()), awake = new TagPart(TagPart.CupIcon()), music = TagPart.OfMusic();
  TagPart[] parts;
  Point edge, slot;
  Point? home;
  float scale = 1;
  int windowLeft, pointer;
  bool still, overMusic;
  long last;

  public Action Opens = () => { }, Moved = () => { };
  public Action<Point> Slotted = at => { };

  public Rectangle Area { get; private set; }

  public Tag() {
    SeatPin(false);
    timer.Tick += (s, e) => Step();
  }

  public TagPart ForPin { get { return pin; } }

  public TagPart ForFocus { get { return focus; } }

  public TagPart ForAwake { get { return awake; } }

  public bool InUse { get { return focus.On || awake.On || music.On; } }

  public bool HoldsOnlyThePin { get { return !InUse && focus.There.At == 0 && awake.There.At == 0 && music.There.At == 0 && !(pin.Leftwards && pin.Open.At != 0); } }

  public Point Middle { get { return edge; } }

  public PointF PinAt { get { return new PointF(edge.X + pin.At * scale, edge.Y + Deep / 2 * scale); } }

  public void Hold(Fruit fruit, Action<string> tell) {
    music.Fruit = fruit;
    grip.Tell = tell;
  }

  public void GoHome() {
    if (focus.On) return;
    Screen screen = home != null ? Screen.FromPoint(home.Value) : Screen.PrimaryScreen;
    Place(new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.WorkingArea.Top), AppWindows.Scale(Handle));
  }

  public void HangMusic(Point at, bool empty) {
    home = at;
    music.Empty = empty;
    GoHome();
    Show(music, true);
    Reveal(true);
    Draw();
    GoHome();
    Start();
  }

  public void LetMusicGo() {
    home = null;
    Show(music, false);
  }

  public void Say(string title, string artist, bool show) {
    music.Say(title, artist, show);
    Start();
  }

  public void Redraw() { if (!timer.Enabled || timer.Interval == Waiting) Draw(); }

  public void TellSlot(bool again) {
    var now = new Point(edge.X + (int)(parts.Count(part => part.On && part != music) * IconsApart / 2 * scale), edge.Y);
    if (now == slot && !again) return;
    slot = now;
    Slotted(now);
  }

  public void Place(Point at, float zoom) {
    if (at == edge && zoom == scale) return;
    edge = at;
    scale = zoom;
    TellSlot(false);
    if (InUse || pin.On || timer.Enabled) Draw();
  }

  public void Show(TagPart part, bool on) {
    if (on == part.On) return;
    if (on && depth.At == 0) Opens();
    part.On = on;
    still = !Focus.Moves();
    if (on && part.Introduced < 0) part.Introduced = clock.ElapsedMilliseconds;
    if (on) Reveal(true);
    TellSlot(false);
    Start();
  }

  public void SeatPin(bool last) {
    if (pin.There.At == 0 || depth.At == 0) parts = last ? new[] { focus, awake, pin, music } : new[] { pin, focus, awake, music };
  }

  public void Fill(TagPart part, bool introduce) {
    part.Empty = false;
    if (introduce) part.Introduced = clock.ElapsedMilliseconds;
    Draw();
    Start();
  }

  // The tag of a pin in the middle of the upper edge looks the same, so it can become this one unseen, and this one that again.
  public void Take(float open) {
    SeatPin(false);
    foreach (var part in parts) part.There.Move(part == pin ? 1 : 0, 0, true);
    depth.Move(1, 0, true);
    pin.Open.Move(open, 0, true);
    pin.Introduced = 0;
    pin.Leftwards = false;
    pin.On = true;
    Fill(pin, false);
    Reveal(true);
  }

  public void GiveBack() {
    pin.On = false;
    depth.Move(0, 0, true);
    timer.Stop();
    Close();
  }

  void Close() {
    if (!grip.Holds) Reveal(false);
    Area = Rectangle.Empty;
    Moved();
  }

  void Start() {
    if (timer.Enabled && timer.Interval == Moving) return;
    last = clock.ElapsedMilliseconds;
    timer.Interval = Moving;
    timer.Start();
  }

  void Step() {
    long now = clock.ElapsedMilliseconds;
    float seconds = timer.Interval == Waiting ? 0 : Math.Min(now - last, 50) / 1000f;
    last = now;
    TagPart hovered = Over ? Under(pointer) : null;
    bool shown = InUse || pin.On, fresh = depth.At == 0, introducing = false, moving = depth.Move(shown ? 1 : 0, seconds, still);
    if (overMusic != (hovered == music)) { overMusic = !overMusic; if (overMusic) grip.Tell("over"); }
    foreach (var part in parts) {
      if (part.Next != null && part.Open.At == 0) {
        part.Write(part.Next[0], part.Next[1]);
        if (part.Shows) part.Introduced = now;
        part.Next = null;
      }
      bool introduced = part.On && now - part.Introduced < Introduced;
      introducing |= introduced;
      if (part.Open.At == 0) part.Leftwards = part == parts.FirstOrDefault(one => one.On) && parts.Count(one => one.On) > 1;
      moving |= part.Open.Move(part.Next == null && !part.Empty && (introduced || (part.On && part == hovered)) ? 1 : 0, seconds, still);
      if (shown) moving |= part.There.Move(part.On ? 1 : 0, seconds, still || fresh);
      moving |= part.Filled.Move(part.Empty ? 0 : 1, seconds, still);
    }
    Draw();
    timer.Interval = moving ? Moving : Waiting;
    if (moving || introducing) return;
    timer.Stop();
    if (!shown) Close();
  }

  float Deep { get { return Math.Max(0, depth.At) * Mix(RestDepth, OpenDepth, parts.Max(part => part.Open.At)); } }

  TagPart Under(int x) { return parts.LastOrDefault(part => part.On && x >= edge.X + part.From * scale) ?? parts.FirstOrDefault(part => part.On); }

  public static float Whole(float t) { return Math.Max(0, Math.Min(1, t)); }

  static float Mix(float a, float b, float t) { return a + (b - a) * t; }

  public static GraphicsPath Outline(float half, float deep) {
    float fit = Math.Min(1, deep / 22), s = 9 * fit, r = Math.Min(13, deep * 0.55f) * fit;
    var path = new GraphicsPath();
    path.AddBezier(-half - s, -1, -half - s + s * Curve, 0, -half, s - s * Curve, -half, s);
    path.AddBezier(-half, deep - r, -half, deep - r + r * Curve, -half + r - r * Curve, deep, -half + r, deep);
    path.AddBezier(half - r, deep, half - r + r * Curve, deep, half, deep - r + r * Curve, half, deep - r);
    path.AddBezier(half, s, half, s - s * Curve, half + s - s * Curve, 0, half + s, -1);
    path.CloseFigure();
    return path;
  }

  // The first of several icons opens to the left and the others to the right, so the pointer never ends up on another one.
  RectangleF Arrange() {
    float before = parts.Sum(part => part.Leftwards ? Grows(part) : 0), wide = parts.Sum(part => Grows(part)), extra = parts.Sum(part => ExtraOf(part));
    float others = Math.Max(0, parts.Sum(part => Whole(part.There.At)) - 1);
    float from = (before - wide / 2) * (1 - Whole(others)) - others * IconsApart / 2 - RestHalf - extra - before, x = from + RestHalf;
    foreach (var part in parts) {
      part.From = x - IconsApart / 2;
      x += ExtraOf(part);
      part.At = x + (part.Leftwards ? Grows(part) : 0);
      x += Grows(part) + ExtraOf(part) + IconsApart * Whole(part.There.At);
    }
    return new RectangleF(from, 0, 2 * (RestHalf + extra) + others * IconsApart + wide, Deep);
  }

  static float ExtraOf(TagPart part) { return part.Extra * Whole(part.There.At); }

  void Draw() {
    RectangleF body = Arrange();
    int start = (int)Math.Floor((body.Left - Beside) * scale), end = (int)Math.Ceiling((body.Right + Beside) * scale);
    using (var picture = new Bitmap(end - start, (int)Math.Ceiling((OpenDepth + Room) * scale), PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(picture))
      using (var shape = Outline(body.Width / 2, body.Height))
      using (var fill = new SolidBrush(Black))
      using (var line = new Pen(Color.FromArgb((int)(Edge.A * Whole(1 - music.There.At * (1 - music.Filled.At))), Edge), 1)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform(-start, 0);
        g.ScaleTransform(scale, scale);
        using (var centre = new Matrix(1, 0, 0, 1, body.Left + body.Width / 2, 0)) shape.Transform(centre);
        g.FillPath(fill, shape);
        g.DrawPath(line, shape);
        g.SetClip(body);
        g.TranslateTransform(music.At, 0);
        music.Fruit.Draw(g, Whole(music.There.At), Whole(music.There.At * 2 - 1) * Whole(music.Filled.At));
        g.TranslateTransform(-music.At, 0);
        foreach (var part in parts) if (!part.Empty) Draw(g, part, part.At, body.Height / 2, part.Leftwards);
      }
      windowLeft = edge.X + start;
      Put(picture, windowLeft, edge.Y);
    }
    Area = new Rectangle((int)(edge.X + body.Left * scale), edge.Y, (int)(body.Width * scale), (int)(body.Height * scale));
    Moved();
  }

  public static float Grows(TagPart part) { return part.Open.At * Whole(part.There.At) * (IconSize / 2 + part.Text.Width); }

  public static void Draw(Graphics g, TagPart part, float at, float middle, bool wordsFirst, float lean = 0) {
    float there = Whole(part.There.At * 2 - 1), seen = Whole(part.Open.At * 4 - 3) * there;
    var whole = g.Save();
    if (part.Icon != null) DrawIcon(g, part, at, middle, lean, there);
    g.Restore(whole);
    whole = g.Save();
    float beside = IconSize / 2 + part.Extra + Between;
    g.TranslateTransform(at + (wordsFirst ? -beside - part.Text.Width : beside) - part.Text.X, middle - part.Text.Y - Capital / 2);
    using (var green = new SolidBrush(Color.FromArgb((int)(255 * seen), part.Colour))) g.FillPath(green, part.Word);
    if (part.More.PointCount > 0) {
      using (var pale = new SolidBrush(Color.FromArgb((int)(Pale.A * seen), Pale))) g.FillPath(pale, part.More);
      float y = part.Text.Y + Capital / 2;
      using (var bar = new Pen(Color.FromArgb((int)(70 * seen), 255, 255, 255), 1)) g.DrawLine(bar, part.Bar, y - 7, part.Bar, y + 7);
    }
    g.Restore(whole);
  }

  static void DrawIcon(Graphics g, TagPart part, float at, float middle, float lean, float there) {
    g.TranslateTransform(at, middle);
    g.RotateTransform(lean);
    g.ScaleTransform(IconSize / 24, IconSize / 24);
    g.TranslateTransform(-12, -12);
    using (var drawn = new Pen(Color.FromArgb((int)(255 * there), part.Colour), 2) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) {
      g.DrawPath(drawn, part.Icon);
      if (part.Solid) g.FillPath(drawn.Brush, part.Icon);
    }
  }

  // A second click must not reach another tool, which moves under the pointer when the first one leaves.
  void Press() {
    TagPart part = Under(pointer);
    if (part != null && parts.All(one => one.There.Speed == 0)) part.Pressed();
  }

  protected override void Hover() { Start(); }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEMOVE || m.Msg == WM_LBUTTONDOWN || m.Msg == WM_LBUTTONUP) pointer = windowLeft + (short)((long)m.LParam & 0xFFFF);
    if (m.Msg == WM_LBUTTONDOWN && music.On && Under(pointer) == music) grip.Take(Handle);
    bool held = grip.Holds;
    if (held && grip.Follow(m.Msg, scale) && depth.At == 0) Reveal(false);
    if (m.Msg == WM_LBUTTONUP && !held) { Press(); return; }
    base.WndProc(ref m);
  }
}
