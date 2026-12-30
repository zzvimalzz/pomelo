// SPDX-License-Identifier: AGPL-3.0-or-later
// The pin on the window that is kept on top: a black tag that grows out of its upper edge. It goes where the window goes, flies to the next one that is kept on top, and into the tag of Focus and Awake where the two would meet.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Pin : Layer {
  const uint GW_HWNDPREV = 3;
  const int WM_LBUTTONUP = 0x202;
  const int Introduced = 2200, Moving = 15, Waiting = 100, WindowMoves = 220, Shortest = 280, Longest = 620;
  const float Disc = 13.5f, Reach = 22, Room = 5, Above = 72, Near = 340, Falls = 44, Rise = 46, Tilt = 40;
  enum Doing { Away, Leaving, Flying, There, Closing }

  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);

  readonly Tag tag;
  readonly Action pressed;
  readonly Timer timer = new Timer();
  readonly Stopwatch clock = Stopwatch.StartNew();
  readonly WindowEvents events;
  readonly Spring depth = new Spring(), size = new Spring(), lean = new Spring();
  readonly TagPart part = TagPart.OfPin();
  Doing doing = Doing.Away;
  IntPtr window;
  Rectangle frame;
  Point edge;
  PointF at, from;
  float scale = 1, rises;
  bool seen, inside, joined, still;
  long last, since;
  int takes;

  public Pin(Tag tag, Action pressed) {
    this.tag = tag;
    this.pressed = pressed;
    events = new WindowEvents((what, h) => { if (what == WindowEvents.Reorder) Restack(); else if (h == window) Look(); });
    part.There.Move(1, 0, true);
    tag.ForPin.Pressed = pressed;
    tag.Opens = Become;
    tag.Moved = () => { if (doing == Doing.There && inside) Start(); };
    timer.Tick += (s, e) => Step();
  }

  public void On(IntPtr target) {
    if (target == window) return;
    events.Stop();
    events.Listen(WindowEvents.Show, WindowEvents.LocationChange, AppWindows.ProcessOf(target));
    events.Listen(WindowEvents.Cloaked, WindowEvents.Uncloaked, AppWindows.ProcessOf(target));
    events.Listen(WindowEvents.Reorder, WindowEvents.Reorder, 0);
    window = target;
    frame = AppWindows.Frame(target);
    seen = AppWindows.IsApp(target);
    still = !Focus.Moves();
    part.Introduced = -1;
    if (doing == Doing.Away) since = clock.ElapsedMilliseconds; else doing = Doing.Leaving;
    Start();
  }

  public void Off() {
    events.Stop();
    window = IntPtr.Zero;
    tag.Show(tag.ForPin, false);
    if (doing == Doing.Away) return;
    doing = doing != Doing.There ? Doing.Leaving : joined ? Doing.Away : Doing.Closing;
    Start();
  }

  void Start() {
    if (timer.Enabled && timer.Interval == Moving) return;
    last = clock.ElapsedMilliseconds;
    timer.Interval = Moving;
    timer.Start();
  }

  // Windows shows the way of a window that is maximised, snapped or restored, but gives its new place at once.
  void Look() {
    bool before = seen;
    Rectangle old = frame;
    seen = AppWindows.IsApp(window);
    if (seen) frame = AppWindows.Frame(window);
    if (before == seen && frame == old) return;
    bool jumps = frame.Size != old.Size && Control.MouseButtons == MouseButtons.None;
    if (!seen || !before || (jumps && !(joined && doing == Doing.There))) {
      tag.Show(tag.ForPin, false);
      Reveal(false);
      doing = Doing.Away;
      since = clock.ElapsedMilliseconds + (still ? 0 : WindowMoves);
      Start();
    } else if (doing == Doing.There) {
      if (!joined && inside != Inside()) doing = Doing.Leaving; else Settle();
      Start();
      if (!joined) Draw();
    }
  }

  void Restack() {
    if (doing != Doing.There || joined) return;
    IntPtr above = GetWindow(window, GW_HWNDPREV);
    if (above != Handle) PutUnder(above);
  }

  bool Inside() { return frame.Top - Screen.FromHandle(window).Bounds.Top < Above * AppWindows.Scale(window); }

  void Settle() {
    scale = AppWindows.Scale(window);
    inside = Inside();
    edge = new Point(frame.X + frame.Width / 2, Math.Max(frame.Top, Screen.FromHandle(window).Bounds.Top));
    at = joined ? tag.PinAt : new PointF(edge.X - Grows / 2 * scale, edge.Y + Way * Deep / 2 * scale);
  }

  float Way { get { return inside ? 1 : -1; } }

  float Deep { get { return Tag.RestDepth + (Tag.OpenDepth - Tag.RestDepth) * part.Open.At; } }

  float Grows { get { return Tag.Grows(part); } }

  bool IsAtTheTag() { return Math.Abs(edge.X - tag.Middle.X) <= 1 && edge.Y == tag.Middle.Y; }

  // It joins where the two touch, and leaves by the place of the window alone: a tag that opens and closes must not send it to and fro.
  bool Joins() {
    if (!inside || Math.Abs(edge.X - tag.Middle.X) > Near * scale || Math.Abs(edge.Y - tag.Middle.Y) > Above * scale) return false;
    if (joined) return tag.InUse || IsAtTheTag();
    float half = (Tag.RestHalf + Tag.Beside + Grows / 2) * scale;
    return tag.InUse && tag.Area.IntersectsWith(new Rectangle((int)(edge.X - half), edge.Y, (int)(2 * half), (int)(Tag.OpenDepth * scale)));
  }

  void Become() {
    if (doing != Doing.There || !inside || !IsAtTheTag()) return;
    joined = true;
    tag.Take(part.Open.At);
    Reveal(false);
  }

  void BeItself() {
    joined = false;
    depth.Move(1, 0, true);
    part.Open.Move(tag.ForPin.Open.At, 0, true);
    Settle();
    Draw();
    Reveal(true);
    Restack();
    tag.GiveBack();
  }

  void Aim() {
    Settle();
    if (!joined) tag.SeatPin(edge.X > tag.Middle.X + 1);
    joined = Joins();
    Settle();
  }

  void Fly(PointF start, float rise) {
    from = start;
    depth.Move(0, 0, true);
    Aim();
    float x = at.X - from.X, y = at.Y - from.Y;
    takes = (int)Math.Min(Shortest + Math.Sqrt(x * x + y * y) / scale * 0.3, Longest);
    rises = joined ? 0 : rise * Math.Min(1, (takes - Shortest) / 150f + 0.3f);
    since = clock.ElapsedMilliseconds;
    doing = Doing.Flying;
    tag.ForPin.Empty = true;
    tag.ForPin.Introduced = 0;
    tag.Show(tag.ForPin, joined);
    at = from;
    Draw();
    Reveal(true);
  }

  void FlyOn(float time) {
    Settle();
    float part = time * time * (3 - 2 * time), up = rises * scale * (float)Math.Sin(time * Math.PI);
    at = new PointF(from.X + (at.X - from.X) * part, from.Y + (at.Y - from.Y) * part - up);
  }

  void Step() {
    long now = clock.ElapsedMilliseconds;
    float seconds = timer.Interval == Waiting ? 0 : Math.Min(now - last, 50) / 1000f;
    last = now;
    bool wanted = window != IntPtr.Zero && seen;
    if (doing == Doing.Away) {
      if (!wanted) { timer.Stop(); return; }
      if (now < since) return;
      size.Move(0, 0, true);
      part.Open.Move(0, 0, true);
      lean.Move(1, 0, true);
      joined = false;
      Aim();
      Fly(new PointF(at.X, at.Y - Falls * scale), 0);
    } else if (doing == Doing.There) {
      Settle();
      if (Joins() != joined) { if (joined) Fly(at, 0); else { doing = Doing.Leaving; Reveal(true); } }
      else if (joined && tag.HoldsOnlyThePin) BeItself();
      else if (joined) { timer.Stop(); return; }
    }
    bool there = doing == Doing.There, introducing = there && now - part.Introduced < Introduced;
    bool moving = depth.Move(there ? 1 : 0, seconds, still);
    moving |= size.Move(wanted || doing == Doing.Closing ? 1 : 0, seconds, still);
    moving |= lean.Move(there || doing == Doing.Closing || (joined && doing == Doing.Flying) ? 0 : 1, seconds, still);
    moving |= part.Open.Move(introducing || (there && Over) ? 1 : 0, seconds, still);
    if (doing == Doing.Leaving && wanted && depth.At < 0.15f) Fly(at, Rise);
    else if (doing == Doing.Leaving && !wanted && size.At < 0.05f) { Hide(); return; }
    if (doing == Doing.Closing) {
      if (depth.At <= 0) { Hide(); return; }
      at.Y = edge.Y + Way * depth.At * Deep / 2 * scale;
    }
    if (doing == Doing.Flying) {
      FlyOn(still ? 1 : Math.Min(1, (float)(now - since) / takes));
      if (still || now - since >= takes) Land(now);
    } else if (there) {
      Settle();
      if (moving) timer.Interval = Moving; else if (introducing) timer.Interval = Waiting; else timer.Stop();
    }
    if (doing != Doing.There || !joined) Draw();
  }

  void Land(long now) {
    if (Joins() != joined) { Fly(at, 0); return; }
    doing = Doing.There;
    bool introduce = part.Introduced < 0;
    if (introduce) part.Introduced = joined ? 0 : now;
    if (!joined) { Restack(); return; }
    tag.Fill(tag.ForPin, introduce);
    Reveal(false);
  }

  void Hide() {
    doing = Doing.Away;
    Reveal(false);
    timer.Stop();
  }

  void Draw() {
    float deep = Math.Max(0, depth.At) * Deep, half = Tag.RestHalf + Grows / 2, shown = Math.Max(0.01f, size.At), disc = deep < Deep - 0.5f && doing != Doing.Closing ? Disc * shown : 0;
    float x = (at.X - edge.X) / scale, y = (at.Y - edge.Y) / scale;
    RectangleF room = new RectangleF(-half - Tag.Beside, inside ? 0 : -Tag.OpenDepth - Room, 2 * (half + Tag.Beside), Tag.OpenDepth + Room), box = new RectangleF(x - Reach, y - Reach, 2 * Reach, 2 * Reach);
    if (doing == Doing.There) box = room; else if (deep > 0) box = RectangleF.Union(box, room);
    var area = Rectangle.FromLTRB((int)Math.Floor(box.Left * scale), (int)Math.Floor(box.Top * scale), (int)Math.Ceiling(box.Right * scale), (int)Math.Ceiling(box.Bottom * scale));
    using (var picture = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(picture))
      using (var fill = new SolidBrush(Black))
      using (var line = new Pen(Edge, 1)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform(-area.X, -area.Y);
        g.ScaleTransform(scale, scale);
        if (disc > 0) using (var ring = new Pen(Color.FromArgb((int)(Edge.A * Tag.Whole(lean.At)), Edge), 1)) {
          g.FillEllipse(fill, x - disc, y - disc, 2 * disc, 2 * disc);
          g.DrawEllipse(ring, x - disc, y - disc, 2 * disc, 2 * disc);
        }
        if (deep > 0.5f) using (var shape = Tag.Outline(half, deep)) using (var place = new Matrix(1, 0, 0, Way, 0, 0)) using (var round = new GraphicsPath()) {
          shape.Transform(place);
          g.SetClip(room);
          g.FillPath(fill, shape);
          round.AddEllipse(x - disc, y - disc, 2 * disc, 2 * disc);
          g.SetClip(round, CombineMode.Exclude);
          g.DrawPath(line, shape);
          g.ResetClip();
        }
        if (doing == Doing.There) g.SetClip(new RectangleF(-half, -2 * Tag.OpenDepth, 2 * half, 4 * Tag.OpenDepth));
        if (doing == Doing.Closing) g.SetClip(new RectangleF(-half, Math.Min(0, Way * deep), 2 * half, deep));
        g.TranslateTransform(x, y);
        g.ScaleTransform(shown, shown);
        Tag.Draw(g, part, 0, 0, false, lean.At * Tilt);
      }
      Put(picture, edge.X + area.X, edge.Y + area.Y);
    }
  }

  protected override void Hover() { if (doing == Doing.There) Start(); }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_LBUTTONUP) { if (doing == Doing.There) pressed(); return; }
    base.WndProc(ref m);
  }
}
