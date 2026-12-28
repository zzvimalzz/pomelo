// SPDX-License-Identifier: AGPL-3.0-or-later
// The black tag at the upper edge of the screen. It holds the icons of Focus and Awake, opens at the one under the pointer, and a click there ends that tool.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Tag : NativeWindow {
  const int WS_POPUP = unchecked((int)0x80000000), WS_EX_TOPMOST = 8, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000;
  const int WM_SETCURSOR = 0x20, WM_MOUSEACTIVATE = 0x21, WM_MOUSEMOVE = 0x200, WM_LBUTTONUP = 0x202, WM_MOUSELEAVE = 0x2A3, MA_NOACTIVATE = 3;
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80, TME_LEAVE = 2, ULW_ALPHA = 2;
  const float Curve = 0.5523f;
  const float RestHalf = 25, RestDepth = 28, OpenDepth = 36, Room = 6, Beside = 12, IconSize = 17, IconsApart = 34, Between = 8, Capital = 9.1f;
  const int Introduced = 2200, Moving = 15, Waiting = 100, OwnTransparency = 0x01FF0000;
  static readonly Color Black = Color.FromArgb(14, 14, 17), Edge = Color.FromArgb(41, 255, 255, 255), Green = Color.FromArgb(76, 208, 138), Pale = Color.FromArgb(196, 255, 255, 255);

  [StructLayout(LayoutKind.Sequential)] struct Pair { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Track { public int Size; public uint Flags; public IntPtr Window; public uint Hover; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr screen, ref Pair at, ref Pair size, IntPtr source, ref Pair from, uint key, ref int blend, uint flags);
  [DllImport("user32.dll")] static extern bool TrackMouseEvent(ref Track track);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr what);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr what);

  readonly Timer timer = new Timer();
  readonly Stopwatch clock = Stopwatch.StartNew();
  readonly Spring depth = new Spring();
  readonly TagPart left = new TagPart(TagPart.FrameIcon()), right = new TagPart(TagPart.CupIcon());
  Point edge;
  float scale = 1;
  int windowLeft, pointer;
  bool over, still;
  long last;

  public Tag() {
    CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED });
    timer.Tick += (s, e) => Step();
  }

  public TagPart ForFocus { get { return left; } }

  public TagPart ForAwake { get { return right; } }

  bool Shown { get { return left.On || right.On; } }

  public void Place(Point at, float zoom) {
    if (at == edge && zoom == scale) return;
    edge = at;
    scale = zoom;
    if (Shown || timer.Enabled) Draw();
  }

  public void Show(TagPart part, bool on) {
    if (on == part.On) return;
    part.On = on;
    still = !Focus.Moves();
    if (on && part.Introduced < 0) part.Introduced = clock.ElapsedMilliseconds;
    if (on) SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
    Start();
  }

  void Start() {
    if (timer.Enabled && timer.Interval == Moving) return;
    last = clock.ElapsedMilliseconds;
    timer.Interval = Moving;
    timer.Start();
  }

  void Step() {
    long now = clock.ElapsedMilliseconds;
    float seconds = Math.Min(now - last, 50) / 1000f;
    last = now;
    TagPart hovered = over ? Under(pointer) : null;
    bool fresh = depth.At == 0, introducing = false, moving = depth.Move(Shown ? 1 : 0, seconds, still);
    foreach (var part in new[] { left, right }) {
      bool introduced = part.On && now - part.Introduced < Introduced;
      introducing |= introduced;
      moving |= part.Open.Move(introduced || (part.On && part == hovered) ? 1 : 0, seconds, still);
      if (Shown) moving |= part.There.Move(part.On ? 1 : 0, seconds, still || fresh);
    }
    if (moving || timer.Interval == Moving) Draw();
    timer.Interval = moving ? Moving : Waiting;
    if (moving || introducing) return;
    timer.Stop();
    if (!Shown) SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW);
  }

  float Together { get { return Whole(left.There.At * right.There.At); } }

  TagPart Under(int x) { return Together > 0.5f ? (x < edge.X ? left : right) : left.On ? left : right; }

  static float Whole(float t) { return Math.Max(0, Math.Min(1, t)); }

  static float Mix(float a, float b, float t) { return a + (b - a) * t; }

  static GraphicsPath Outline(float half, float deep) {
    float fit = Math.Min(1, deep / 22), s = 9 * fit, r = Math.Min(13, deep * 0.55f) * fit;
    var path = new GraphicsPath();
    path.AddBezier(-half - s, -1, -half - s + s * Curve, 0, -half, s - s * Curve, -half, s);
    path.AddBezier(-half, deep - r, -half, deep - r + r * Curve, -half + r - r * Curve, deep, -half + r, deep);
    path.AddBezier(half - r, deep, half - r + r * Curve, deep, half, deep - r + r * Curve, half, deep - r);
    path.AddBezier(half, s, half, s - s * Curve, half + s - s * Curve, 0, half + s, -1);
    path.CloseFigure();
    return path;
  }

  // Side by side the icons stay where they are and each opens outwards, so the pointer never ends up on the other one.
  void Draw() {
    float together = Together, deep = Math.Max(0, depth.At) * Mix(RestDepth, OpenDepth, Math.Max(left.Open.At, right.Open.At));
    float leftGrows = Grows(left), before = leftGrows * together, behind = Grows(right) + leftGrows * (1 - together);
    float middle = (before - behind) / 2 * (1 - together), apart = IconsApart / 2 * together;
    float from = middle - apart - RestHalf - before, to = middle + apart + RestHalf + behind;
    int start = (int)Math.Floor((from - Beside) * scale), end = (int)Math.Ceiling((to + Beside) * scale);
    using (var picture = new Bitmap(end - start, (int)Math.Ceiling((OpenDepth + Room) * scale), PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(picture))
      using (var shape = Outline((to - from) / 2, deep))
      using (var fill = new SolidBrush(Black))
      using (var line = new Pen(Edge, 1)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform(-start, 0);
        g.ScaleTransform(scale, scale);
        using (var centre = new Matrix(1, 0, 0, 1, (from + to) / 2, 0)) shape.Transform(centre);
        g.FillPath(fill, shape);
        g.DrawPath(line, shape);
        g.SetClip(new RectangleF(from, 0, to - from, deep));
        bool outwards = together > 0.5f;
        Draw(g, left, middle - apart, deep / 2, outwards, Math.Abs(2 * together - 1));
        Draw(g, right, middle + apart, deep / 2, false, 1);
      }
      Put(picture, edge.X + start);
    }
  }

  static float Grows(TagPart part) { return part.Open.At * Whole(part.There.At) * (IconSize / 2 + part.Text.Width); }

  static void Draw(Graphics g, TagPart part, float at, float middle, bool wordsFirst, float clear) {
    float there = Whole(part.There.At * 2 - 1), seen = Whole(part.Open.At * 4 - 3) * there * clear;
    var whole = g.Save();
    g.TranslateTransform(at, middle);
    g.ScaleTransform(IconSize / 24, IconSize / 24);
    g.TranslateTransform(-12, -12);
    using (var drawn = new Pen(Color.FromArgb((int)(255 * there), Green), 2) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) g.DrawPath(drawn, part.Icon);
    g.Restore(whole);
    whole = g.Save();
    float beside = IconSize / 2 + Between;
    g.TranslateTransform(at + (wordsFirst ? -beside - part.Text.Width : beside) - part.Text.X, middle - part.Text.Y - Capital / 2);
    using (var green = new SolidBrush(Color.FromArgb((int)(255 * seen), Green))) g.FillPath(green, part.Word);
    if (part.More.PointCount > 0) {
      using (var pale = new SolidBrush(Color.FromArgb((int)(Pale.A * seen), Pale))) g.FillPath(pale, part.More);
      float y = part.Text.Y + Capital / 2;
      using (var bar = new Pen(Color.FromArgb((int)(70 * seen), 255, 255, 255), 1)) g.DrawLine(bar, part.Bar, y - 7, part.Bar, y + 7);
    }
    g.Restore(whole);
  }

  void Put(Bitmap picture, int x) {
    IntPtr dc = CreateCompatibleDC(IntPtr.Zero), bits = picture.GetHbitmap(Color.FromArgb(0)), before = SelectObject(dc, bits);
    windowLeft = x;
    var at = new Pair { X = x, Y = edge.Y };
    var size = new Pair { X = picture.Width, Y = picture.Height };
    var from = new Pair();
    int blend = OwnTransparency;
    UpdateLayeredWindow(Handle, IntPtr.Zero, ref at, ref size, dc, ref from, 0, ref blend, ULW_ALPHA);
    SelectObject(dc, before);
    DeleteObject(bits);
    DeleteDC(dc);
  }

  // A second click must not reach the other tool, which moves under the pointer when the first one leaves.
  void Press() {
    TagPart part = Under(pointer);
    if (part.On && left.There.Speed == 0 && right.There.Speed == 0) part.Pressed();
  }

  void Hover(bool on) {
    if (on && !over) { var track = new Track { Size = Marshal.SizeOf(typeof(Track)), Flags = TME_LEAVE, Window = Handle }; TrackMouseEvent(ref track); }
    over = on;
    Start();
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
    if (m.Msg == WM_SETCURSOR) { Cursor.Current = Cursors.Hand; m.Result = (IntPtr)1; return; }
    if (m.Msg == WM_MOUSEMOVE || m.Msg == WM_LBUTTONUP) pointer = windowLeft + (short)((long)m.LParam & 0xFFFF);
    if (m.Msg == WM_MOUSEMOVE) Hover(true);
    if (m.Msg == WM_MOUSELEAVE) Hover(false);
    if (m.Msg == WM_LBUTTONUP) { Press(); return; }
    base.WndProc(ref m);
  }

}
