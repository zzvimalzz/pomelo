// SPDX-License-Identifier: AGPL-3.0-or-later
// A window that shows what lies behind it through Windows' own blur and a thin tint, and fades in and out. It never takes focus.
using System;
using System.Drawing;
using System.Numerics;
using System.Runtime.InteropServices;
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

  const float X1 = 0.4f, X2 = 0.2f;

  static object queue;
  static Compositor compositor;

  readonly DesktopWindowTarget target;
  readonly ContainerVisual root;
  readonly CompositionRoundedRectangleGeometry tinted;
  readonly Action pressed;

  public Frost(bool dark, bool withoutBlur, Action pressed) {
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
    if (!withoutBlur) Add(compositor.CreateHostBackdropBrush());
    double strength = withoutBlur ? 0.62 : dark ? 0.32 : 0.16;
    var tint = Add(compositor.CreateColorBrush(dark ? Windows.UI.Color.FromArgb((byte)(255 * strength), 22, 22, 28) : Windows.UI.Color.FromArgb((byte)(255 * strength), 255, 255, 255)));
    tinted = compositor.CreateRoundedRectangleGeometry();
    tint.Clip = compositor.CreateGeometricClip(tinted);
  }

  SpriteVisual Add(CompositionBrush brush) {
    var sprite = compositor.CreateSpriteVisual();
    sprite.RelativeSizeAdjustment = Vector2.One;
    sprite.Brush = brush;
    root.Children.InsertAtTop(sprite);
    return sprite;
  }

  public void Place(IntPtr after, Rectangle area, int blurMargin) {
    var whole = Rectangle.Inflate(area, blurMargin, blurMargin);
    tinted.Offset = new Vector2(blurMargin, blurMargin);
    tinted.Size = new Vector2(area.Width, area.Height);
    tinted.CornerRadius = blurMargin == 0 ? Vector2.Zero : new Vector2(8, 8);
    SetWindowPos(Handle, after, whole.X, whole.Y, whole.Width, whole.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  public void RemoveTint() { tinted.Size = Vector2.Zero; }

  public void Restack(IntPtr after) { SetWindowPos(Handle, after, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE); }

  public void Hide() { SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW); }

  public void Show(float opacity) {
    root.StopAnimation("Opacity");
    root.Opacity = opacity;
  }

  public void Fade(float to, int ms) {
    if (ms == 0) { Show(to); return; }
    var frames = compositor.CreateScalarKeyFrameAnimation();
    frames.InsertKeyFrame(1, to, compositor.CreateCubicBezierEasingFunction(new Vector2(X1, 0), new Vector2(X2, 1)));
    frames.Duration = TimeSpan.FromMilliseconds(ms);
    root.StartAnimation("Opacity", frames);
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
