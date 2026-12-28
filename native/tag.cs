// SPDX-License-Identifier: AGPL-3.0-or-later
// The black tag of Focus. It hangs from the upper edge of the screen, draws in to its icon, opens under the pointer, and a click ends Focus.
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
  const float Stiffness = 230, Damping = 21, Curve = 0.5523f;
  const float RestHalf = 25, RestDepth = 28, OpenDepth = 36, Room = 6, Pad = 17, IconSize = 17, Between = 8, Capital = 9.1f;
  const int Introduced = 2200, Moving = 15, Waiting = 100, OwnTransparency = 0x01FF0000;
  static readonly Color Black = Color.FromArgb(14, 14, 17), Edge = Color.FromArgb(41, 255, 255, 255), Green = Color.FromArgb(76, 208, 138);

  [StructLayout(LayoutKind.Sequential)] struct Pair { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Track { public int Size; public uint Flags; public IntPtr Window; public uint Hover; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr screen, ref Pair at, ref Pair size, IntPtr source, ref Pair from, uint key, ref int blend, uint flags);
  [DllImport("user32.dll")] static extern bool TrackMouseEvent(ref Track track);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr what);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr what);

  sealed class Spring {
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

  readonly Timer timer = new Timer();
  readonly Stopwatch clock = Stopwatch.StartNew();
  readonly Spring depth = new Spring(), open = new Spring();
  readonly GraphicsPath icon = Icon();
  readonly bool still;
  readonly Action pressed;
  Point edge;
  float scale = 1;
  bool shown, over, ends;
  long last, introduced = -1;

  public Tag(bool still, Action pressed) {
    this.still = still;
    this.pressed = pressed;
    CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED });
    timer.Tick += (s, e) => Step();
  }

  public void Place(Point at, float zoom) {
    if (at == edge && zoom == scale) return;
    edge = at;
    scale = zoom;
    if (shown || timer.Enabled) Draw();
  }

  public void Show(bool on) {
    if (on == shown) return;
    shown = on;
    if (on && introduced < 0) introduced = clock.ElapsedMilliseconds;
    if (on) SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
    Start();
  }

  public void Leave() { ends = true; Show(false); Start(); }

  public void Destroy() { timer.Dispose(); DestroyHandle(); }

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
    bool introducing = now - introduced < Introduced;
    bool moving = depth.Move(shown ? 1 : 0, seconds, still) | open.Move(shown && (over || introducing) ? 1 : 0, seconds, still);
    if (moving || timer.Interval == Moving) Draw();
    timer.Interval = moving ? Moving : Waiting;
    if (moving || (shown && introducing)) return;
    timer.Stop();
    if (ends) Destroy();
    else if (!shown) SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW);
  }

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

  void Draw() { using (var picture = Picture()) Put(picture); }

  Bitmap Picture() {
    using (var words = new GraphicsPath())
    using (var family = new FontFamily("Segoe UI Semibold")) {
      words.AddString("Focus", family, 0, 13, PointF.Empty, StringFormat.GenericTypographic);
      RectangleF text = words.GetBounds();
      float openHalf = (Pad * 2 + IconSize + Between + text.Width) / 2, o = open.At, seen = Math.Max(0, Math.Min(1, o * 4 - 3));
      float half = Mix(RestHalf, openHalf, o), deep = Math.Max(0, depth.At) * Mix(RestDepth, OpenDepth, o);
      int width = (int)Math.Ceiling((openHalf + 20) * 2 * scale), height = (int)Math.Ceiling((OpenDepth + Room) * scale);
      var picture = new Bitmap(width, height, PixelFormat.Format32bppPArgb);
      using (var g = Graphics.FromImage(picture))
      using (var shape = Outline(half, deep))
      using (var fill = new SolidBrush(Black))
      using (var line = new Pen(Edge, 1))
      using (var green = new SolidBrush(Color.FromArgb((int)(255 * seen), Green))) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform(width / 2f, 0);
        g.ScaleTransform(scale, scale);
        g.FillPath(fill, shape);
        g.DrawPath(line, shape);
        g.SetClip(new RectangleF(-half, 0, half * 2, deep));
        float middle = deep / 2, at = Mix(0, -openHalf + Pad + IconSize / 2, o);
        var place = g.Save();
        g.TranslateTransform(at, middle);
        g.ScaleTransform(IconSize / 24, IconSize / 24);
        g.TranslateTransform(-12, -12);
        using (var drawn = new Pen(Green, 2) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) g.DrawPath(drawn, icon);
        g.Restore(place);
        g.TranslateTransform(at + IconSize / 2 + Between - text.X, middle - text.Y - Capital / 2);
        g.FillPath(green, words);
      }
      return picture;
    }
  }

  void Put(Bitmap picture) {
    IntPtr dc = CreateCompatibleDC(IntPtr.Zero), bits = picture.GetHbitmap(Color.FromArgb(0)), before = SelectObject(dc, bits);
    var at = new Pair { X = edge.X - picture.Width / 2, Y = edge.Y };
    var size = new Pair { X = picture.Width, Y = picture.Height };
    var from = new Pair();
    int blend = OwnTransparency;
    UpdateLayeredWindow(Handle, IntPtr.Zero, ref at, ref size, dc, ref from, 0, ref blend, ULW_ALPHA);
    SelectObject(dc, before);
    DeleteObject(bits);
    DeleteDC(dc);
  }

  void Hover(bool on) {
    if (on == over) return;
    over = on;
    if (on) { var track = new Track { Size = Marshal.SizeOf(typeof(Track)), Flags = TME_LEAVE, Window = Handle }; TrackMouseEvent(ref track); }
    Start();
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
    if (m.Msg == WM_SETCURSOR) { Cursor.Current = Cursors.Hand; m.Result = (IntPtr)1; return; }
    if (m.Msg == WM_MOUSEMOVE) Hover(true);
    if (m.Msg == WM_MOUSELEAVE) Hover(false);
    if (m.Msg == WM_LBUTTONUP && shown) { pressed(); return; }
    base.WndProc(ref m);
  }

  static GraphicsPath Icon() {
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
