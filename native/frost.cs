// SPDX-License-Identifier: AGPL-3.0-or-later
// A window that shows what lies behind it through Windows' own blur, a thin tint or both, and fades in and out. It never takes focus.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Windows.UI.Composition;
using Windows.UI.Composition.Desktop;

sealed class Frost : NativeWindow {
  const int WS_POPUP = unchecked((int)0x80000000), WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOREDIRECTIONBITMAP = 0x200000, WS_EX_NOACTIVATE = 0x8000000;
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80, LWA_ALPHA = 2;
  const int WM_SETCURSOR = 0x20, WM_MOUSEACTIVATE = 0x21, WM_LBUTTONDOWN = 0x201, MA_NOACTIVATE = 3, DWMWA_USE_HOSTBACKDROPBRUSH = 17;

  [StructLayout(LayoutKind.Sequential)] struct QueueOptions { public int Size, Thread, Apartment; }
  [ComImport, Guid("29E691FA-4567-4DCA-B319-D0F207EB6807"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ICompositorDesktopInterop { void CreateDesktopWindowTarget(IntPtr hwnd, bool topmost, out IntPtr target); }
  [DllImport("CoreMessaging.dll")] static extern int CreateDispatcherQueueController(QueueOptions options, [MarshalAs(UnmanagedType.IUnknown)] out object controller);
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attribute, ref int value, int size);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);

  const float X1 = 0.4f, X2 = 0.2f, Solid = 0.4f;

  static object queue;
  static Compositor compositor;

  readonly DesktopWindowTarget target;
  readonly ContainerVisual root;
  readonly List<SpriteVisual> blurs = new List<SpriteVisual>();
  readonly List<ContainerVisual> sides = new List<ContainerVisual>();
  readonly Action pressed;
  Rectangle place;

  public Frost(int steps, Color tint, Action pressed) {
    this.pressed = pressed;
    if (compositor == null) {
      Marshal.ThrowExceptionForHR(CreateDispatcherQueueController(new QueueOptions { Size = 12, Thread = 2, Apartment = 2 }, out queue));
      compositor = new Compositor();
    }
    CreateHandle(new CreateParams { Style = WS_POPUP, ExStyle = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_NOREDIRECTIONBITMAP | (pressed == null ? WS_EX_LAYERED | WS_EX_TRANSPARENT : 0) });
    if (pressed == null) SetLayeredWindowAttributes(Handle, 0, 255, LWA_ALPHA);
    int on = 1;
    DwmSetWindowAttribute(Handle, DWMWA_USE_HOSTBACKDROPBRUSH, ref on, 4);
    IntPtr made;
    ((ICompositorDesktopInterop)(object)compositor).CreateDesktopWindowTarget(Handle, false, out made);
    target = (DesktopWindowTarget)Marshal.GetObjectForIUnknown(made);
    Marshal.Release(made);
    root = compositor.CreateContainerVisual();
    root.RelativeSizeAdjustment = Vector2.One;
    root.Opacity = 0;
    target.Root = root;
    for (int side = 0; side < (pressed == null ? 1 : 5); side++) sides.Add(Filled(steps, tint));
    Whole();
  }

  ContainerVisual Filled(int steps, Color tint) {
    var side = compositor.CreateContainerVisual();
    side.RelativeSizeAdjustment = Vector2.One;
    root.Children.InsertAtTop(side);
    float covered = 0;
    for (int i = 1; i <= steps; i++) {
      float part = i / (float)steps, cover = part * part * (3 - 2 * part);
      var sprite = Add(side, compositor.CreateHostBackdropBrush());
      sprite.Opacity = (cover - covered) / (1 - covered);
      covered = cover;
      blurs.Add(sprite);
    }
    Add(side, compositor.CreateColorBrush(Windows.UI.Color.FromArgb(tint.A, tint.R, tint.G, tint.B)));
    return side;
  }

  SpriteVisual Add(ContainerVisual to, CompositionBrush brush) {
    var sprite = compositor.CreateSpriteVisual();
    sprite.Brush = brush;
    sprite.RelativeSizeAdjustment = Vector2.One;
    to.Children.InsertAtTop(sprite);
    return sprite;
  }

  // Each piece is drawn whole and then cut: Windows blurs a smaller one differently at its edge, and the seams would show.
  public void GrowOver(Rectangle hole, float from, int ms) {
    hole.Intersect(place);
    int left = hole.Left - place.Left, top = hole.Top - place.Top, right = place.Right - hole.Right, bottom = place.Bottom - hole.Bottom;
    sides[0].Clip = compositor.CreateInsetClip(0, 0, 0, place.Height - top);
    sides[1].Clip = compositor.CreateInsetClip(0, place.Height - bottom, 0, 0);
    sides[2].Clip = compositor.CreateInsetClip(0, top, place.Width - left, bottom);
    sides[3].Clip = compositor.CreateInsetClip(place.Width - right, top, 0, bottom);
    sides[4].Clip = compositor.CreateInsetClip(left, top, right, bottom);
    foreach (var side in sides) side.IsVisible = true;
    Show(sides[4], from);
    Fade(sides[4], 1, ms);
  }

  public void Whole() {
    for (int i = 0; i < sides.Count; i++) sides[i].IsVisible = i == 0;
    sides[0].Clip = null;
  }

  public void Place(IntPtr after, Rectangle area, int margin) {
    var whole = Rectangle.Intersect(Rectangle.Inflate(area, margin, margin), SystemInformation.VirtualScreen);
    for (int i = 0; i < blurs.Count; i++) {
      float reach = margin * (1 - (1 - Solid) * (i + 1) / blurs.Count);
      float left = area.X - reach - whole.X, top = area.Y - reach - whole.Y;
      blurs[i].Offset = new Vector3(left, top, 0);
      blurs[i].Size = new Vector2(area.Right + reach - whole.Right - left, area.Bottom + reach - whole.Bottom - top);
    }
    place = whole;
    SetWindowPos(Handle, after, whole.X, whole.Y, whole.Width, whole.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  public void Restack(IntPtr after) { SetWindowPos(Handle, after, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); }

  public void Hide() { SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW); }

  // Windows moves a window at once but shows what was drawn in it a frame later.
  public static void WhenDrawn(Action then) {
    var ui = SynchronizationContext.Current;
    compositor.RequestCommitAsync().Completed = (a, b) => ui.Post(_ => then(), null);
  }

  public void Show(float opacity) { Show(root, opacity); }
  public void Fade(float to, int ms) { Fade(root, to, ms); }

  static void Show(Visual what, float opacity) {
    what.StopAnimation("Opacity");
    what.Opacity = opacity;
  }

  static void Fade(Visual what, float to, int ms) {
    if (ms == 0) { Show(what, to); return; }
    var frames = compositor.CreateScalarKeyFrameAnimation();
    frames.InsertKeyFrame(1, to, compositor.CreateCubicBezierEasingFunction(new Vector2(X1, 0), new Vector2(X2, 1)));
    frames.Duration = TimeSpan.FromMilliseconds(ms);
    what.StartAnimation("Opacity", frames);
  }

  public static float Eased(float time) {
    float low = 0, high = 1;
    for (int i = 0; i < 20; i++) {
      float t = (low + high) / 2;
      if (3 * t * (1 - t) * (1 - t) * X1 + 3 * t * t * (1 - t) * X2 + t * t * t < time) low = t; else high = t;
    }
    return low * low * (3 - 2 * low);
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
    if (m.Msg == WM_SETCURSOR) { Cursor.Current = Cursors.Default; m.Result = (IntPtr)1; return; }
    if (m.Msg == WM_LBUTTONDOWN && pressed != null) pressed();
    base.WndProc(ref m);
  }
}
