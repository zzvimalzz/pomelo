// SPDX-License-Identifier: AGPL-3.0-or-later
// Picks a colour from the screen: a still picture of all screens lies over them, and beside the pointer a loupe shows its pixels and the code of the one in the middle.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed class Loupe : NativeWindow {
  const int WS_POPUP = unchecked((int)0x80000000), WS_EX_TOPMOST = 8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x8000000;
  const int WM_PAINT = 0xF, WM_ERASEBKGND = 0x14, WM_SETCURSOR = 0x20, WM_MOUSEACTIVATE = 0x21, WM_DISPLAYCHANGE = 0x7E, MA_NOACTIVATE = 3;
  const int WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONUP = 0x205, WM_HOTKEY = 0x312;
  const uint SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40;
  const int Cells = 11, Cell = 12, Round = Cells * Cell, Ring = 9, Rim = 2, Shade = 14, Away = 26, PillWide = 92, PillHigh = 30;
  const int Half = Round / 2 + Ring + Rim, Side = 2 * (Half + Shade), High = Side + PillHigh / 2, Settles = 90, Grows = 170, Frame = 15;
  static readonly Color Black = Color.FromArgb(14, 14, 17);
  static readonly Keys[] Held = { Keys.Escape, Keys.Enter, Keys.Space, Keys.Left, Keys.Up, Keys.Right, Keys.Down };

  [StructLayout(LayoutKind.Sequential)] struct IconInfo { public bool IsIcon; public int X, Y; public IntPtr Mask, Colour; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool ValidateRect(IntPtr h, IntPtr area);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint with, uint key);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon, out IconInfo info);
  [DllImport("user32.dll")] static extern IntPtr CreateIconIndirect(ref IconInfo info);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr what);
  [DllImport("dwmapi.dll")] static extern int DwmFlush();

  readonly Action<string> tell;
  readonly Timer moves = new Timer { Interval = Frame };
  Rectangle all, drawn;
  Bitmap still;
  BufferedGraphicsContext frames;
  Cursor pointer;
  IntPtr pointerIcon;
  Point shown;
  PointF beside;
  float scale, grown;
  int last;
  bool pressed, animated;

  public Loupe(Action<string> tell) {
    this.tell = tell;
    moves.Tick += (s, e) => Move();
  }

  public void On() {
    if (still != null) return;
    // The wheel has just gone. Two frames later the screen shows it.
    DwmFlush();
    DwmFlush();
    all = SystemInformation.VirtualScreen;
    still = new Bitmap(all.Width, all.Height, PixelFormat.Format32bppRgb);
    using (var g = Graphics.FromImage(still)) g.CopyFromScreen(all.Location, Point.Empty, all.Size);
    CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, X = all.X, Y = all.Y, Width = all.Width, Height = all.Height });
    frames = new BufferedGraphicsContext();
    animated = Focus.Moves();
    grown = animated ? 0 : 1;
    pressed = false;
    drawn = Rectangle.Empty;
    scale = 0;
    MakePointer();
    for (int k = 0; k < Held.Length; k++) RegisterHotKey(Handle, k, 0, (uint)Held[k]);
    SetWindowPos(Handle, (IntPtr)(-1), all.X, all.Y, all.Width, all.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    last = Environment.TickCount;
    beside = Goal(Pointer);
    Draw();
    moves.Start();
    tell("open");
  }

  public void End(string answer) {
    if (still == null) return;
    moves.Stop();
    for (int k = 0; k < Held.Length; k++) UnregisterHotKey(Handle, k);
    DestroyHandle();
    still.Dispose();
    frames.Dispose();
    still = null;
    pointer.Dispose();
    DestroyIcon(pointerIcon);
    tell(answer);
  }

  Point Pointer { get { Point at = Cursor.Position; return new Point(Math.Max(0, Math.Min(at.X - all.X, all.Width - 1)), Math.Max(0, Math.Min(at.Y - all.Y, all.Height - 1))); } }

  string Code(Point at) { Color c = still.GetPixel(at.X, at.Y); return "#" + c.R.ToString("x2") + c.G.ToString("x2") + c.B.ToString("x2"); }

  PointF Goal(Point at) {
    var screen = Screen.FromPoint(new Point(at.X + all.X, at.Y + all.Y)).Bounds;
    float far = (Half * 0.72f + Away) * scale, room = far + (Half + Shade) * scale;
    return new PointF(at.X + all.X + room > screen.Right ? -far : far, at.Y + all.Y - room < screen.Top ? far : -far);
  }

  void Move() {
    int now = Environment.TickCount, ms = Math.Max(1, Math.Min(now - last, 60));
    last = now;
    Point at = Pointer;
    PointF goal = Goal(at);
    if (at == shown && grown == 1 && Math.Abs(goal.X - beside.X) + Math.Abs(goal.Y - beside.Y) < 0.5f) return;
    float part = animated ? 1 - (float)Math.Exp(-(double)ms / Settles) : 1;
    beside = new PointF(beside.X + (goal.X - beside.X) * part, beside.Y + (goal.Y - beside.Y) * part);
    grown = Math.Min(1, grown + (float)ms / Grows);
    Draw();
  }

  void Draw() {
    Point at = shown = Pointer;
    float now = AppWindows.ScaleAt(new Point(at.X + all.X, at.Y + all.Y));
    if (now != scale) { scale = now; beside = Goal(at); }
    var middle = new PointF(at.X + beside.X, at.Y + beside.Y);
    var area = Rectangle.Round(new RectangleF(middle.X - Side * scale / 2, middle.Y - Side * scale / 2, Side * scale, High * scale));
    var changed = drawn.IsEmpty ? area : Rectangle.Union(drawn, area);
    using (var screen = Graphics.FromHwnd(Handle)) using (var frame = frames.Allocate(screen, changed)) {
      var g = frame.Graphics;
      Lay(g, changed);
      float size = 1 - (float)Math.Pow(1 - grown, 3);
      g.TranslateTransform(middle.X, middle.Y);
      g.ScaleTransform(scale * (0.7f + 0.3f * size), scale * (0.7f + 0.3f * size));
      DrawLoupe(g, at);
      frame.Render();
    }
    drawn = area;
  }

  void Lay(Graphics g, Rectangle part) {
    g.CompositingMode = CompositingMode.SourceCopy;
    g.DrawImage(still, part, part, GraphicsUnit.Pixel);
    g.CompositingMode = CompositingMode.SourceOver;
  }

  static void Disk(Graphics g, Color colour, float radius, float down = 0) { using (var fill = new SolidBrush(colour)) g.FillEllipse(fill, -radius, down - radius, 2 * radius, 2 * radius); }

  void DrawLoupe(Graphics g, Point at) {
    const float round = Round / 2f;
    Color colour = still.GetPixel(at.X, at.Y);
    g.SmoothingMode = SmoothingMode.AntiAlias;
    for (int k = Shade; k > 0; k -= 2) Disk(g, Color.FromArgb(9, 0, 0, 0), Half + k - 3, 4);
    Disk(g, Black, Half);
    Disk(g, Color.White, Half - 0.75f);
    Disk(g, colour, Half - Rim);
    Disk(g, Black, round + 1);
    using (var inside = new GraphicsPath()) {
      inside.AddEllipse(-round, -round, Round, Round);
      var state = g.Save();
      g.SetClip(inside);
      g.InterpolationMode = InterpolationMode.NearestNeighbor;
      g.PixelOffsetMode = PixelOffsetMode.Half;
      g.DrawImage(still, new RectangleF(-round, -round, Round, Round), new RectangleF(at.X - Cells / 2, at.Y - Cells / 2, Cells, Cells), GraphicsUnit.Pixel);
      g.PixelOffsetMode = PixelOffsetMode.Default;
      g.SmoothingMode = SmoothingMode.None;
      using (var line = new Pen(Color.FromArgb(34, 128, 128, 128), 1)) for (int k = 1; k < Cells; k++) { float x = k * Cell - round; g.DrawLine(line, x, -round, x, round); g.DrawLine(line, -round, x, round, x); }
      g.Restore(state);
    }
    using (var dark = new Pen(Black, 1.5f)) using (var light = new Pen(Color.White, 1.5f)) {
      g.DrawRectangle(dark, -Cell / 2f - 2, -Cell / 2f - 2, Cell + 4, Cell + 4);
      g.DrawRectangle(light, -Cell / 2f - 0.5f, -Cell / 2f - 0.5f, Cell + 1, Cell + 1);
    }
    var pill = new RectangleF(-PillWide / 2f, Half - PillHigh / 2f - 2, PillWide, PillHigh);
    using (var shape = new GraphicsPath()) using (var fill = new SolidBrush(Black)) using (var edge = new Pen(Color.FromArgb(70, 255, 255, 255), 1)) using (var font = new Font("Segoe UI Semibold", 15, GraphicsUnit.Pixel)) using (var middle = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
      shape.AddArc(pill.X, pill.Y, PillHigh, PillHigh, 90, 180);
      shape.AddArc(pill.Right - PillHigh, pill.Y, PillHigh, PillHigh, 270, 180);
      shape.CloseFigure();
      g.FillPath(fill, shape);
      g.DrawPath(edge, shape);
      g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
      g.DrawString(Code(at).ToUpperInvariant(), font, Brushes.White, pill, middle);
    }
  }

  // The pointer of Windows is black or turns what is under it round, so on grey it cannot be seen. This one is white with a dark edge and leaves the pixel free.
  void MakePointer() {
    float size = AppWindows.ScaleAt(Cursor.Position);
    int wide = 2 * (int)Math.Round(16 * size) + 1, middle = wide / 2;
    using (var cross = new Bitmap(wide, wide, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(cross))
        foreach (var pen in new[] { new Pen(Color.FromArgb(210, Black), 3 * size), new Pen(Color.White, 1.4f * size) })
          using (pen) {
            float less = pen.Color.A == 255 ? size : 0, from = 4 * size + less, until = 15 * size - less;
            foreach (int way in new[] { -1, 1 }) { g.DrawLine(pen, middle + way * from, middle, middle + way * until, middle); g.DrawLine(pen, middle, middle + way * from, middle, middle + way * until); }
          }
      IntPtr icon = cross.GetHicon();
      IconInfo info;
      GetIconInfo(icon, out info);
      info.IsIcon = false;
      info.X = info.Y = middle;
      pointerIcon = CreateIconIndirect(ref info);
      DeleteObject(info.Mask);
      DeleteObject(info.Colour);
      DestroyIcon(icon);
    }
    pointer = new Cursor(pointerIcon);
  }

  void Press(Keys key) {
    if (key == Keys.Escape) End("");
    else if (key == Keys.Enter || key == Keys.Space) End(Code(Pointer));
    else Cursor.Position = Cursor.Position + (key == Keys.Left ? new Size(-1, 0) : key == Keys.Right ? new Size(1, 0) : key == Keys.Up ? new Size(0, -1) : new Size(0, 1));
  }

  protected override void WndProc(ref Message m) {
    if (still != null) switch (m.Msg) {
      case WM_ERASEBKGND: m.Result = (IntPtr)1; return;
      case WM_MOUSEACTIVATE: m.Result = (IntPtr)MA_NOACTIVATE; return;
      case WM_SETCURSOR: Cursor.Current = pointer; m.Result = (IntPtr)1; return;
      case WM_PAINT:
        ValidateRect(Handle, IntPtr.Zero);
        using (var g = Graphics.FromHwnd(Handle)) Lay(g, new Rectangle(Point.Empty, all.Size));
        Draw();
        return;
      case WM_MOUSEMOVE: Move(); break;
      case WM_LBUTTONDOWN: pressed = true; break;
      case WM_LBUTTONUP: if (pressed) { End(Code(Pointer)); return; } break;
      case WM_RBUTTONUP: case WM_DISPLAYCHANGE: End(""); return;
      case WM_HOTKEY: Press(Held[(int)m.WParam]); return;
    }
    base.WndProc(ref m);
  }
}
