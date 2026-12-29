// SPDX-License-Identifier: AGPL-3.0-or-later
// The windows of other programs: which one is in front, which of them belong to an app, and what that app is called.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

static class AppWindows {
  const uint GW_HWNDNEXT = 2, GW_OWNER = 4, GA_ROOT = 2, PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  const int GWL_STYLE = -16, GWL_EXSTYLE = -20, WS_CAPTION = 0xC00000, WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x8000000;
  const int DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14;
  const int QUNS_BUSY = 2, QUNS_PRESENTATION_MODE = 4;

  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc each, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder text, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint which);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point at, uint which);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out int value, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out RECT value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder text, ref int size);

  public static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }

  public static uint ProcessOf(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }

  public static bool OnTop(IntPtr h) { return (GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0; }

  public static bool IsDesktop(IntPtr h) { string name = ClassOf(h); return name == "Progman" || name == "WorkerW"; }

  // Where another window is chosen: the taskbar with its previews, Alt+Tab and Task View (Windows 11, 10), Start and search.
  static readonly string[] Choosers = { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "TaskListThumbnailWnd", "XamlExplorerHostIslandWindow", "ForegroundStaging", "MultitaskingViewFrame", "Windows.UI.Core.CoreWindow" };

  public static bool IsChooser(IntPtr h) { return Array.IndexOf(Choosers, ClassOf(GetAncestor(h, GA_ROOT))) >= 0; }

  public static bool IsApp(IntPtr h) {
    if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h)) return false;
    if ((GetWindowLong(h, GWL_EXSTYLE) & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)) != 0) return false;
    int cloaked;
    if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return false;
    string name = ClassOf(h);
    if (IsDesktop(h) || name == "Windows.UI.Core.CoreWindow") return false;      // the second is the Start menu, search and the notifications
    return name == "CabinetWClass" || !Path.GetFileName(ExeOf(h)).Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);
  }

  public static IntPtr AppOf(IntPtr h) {
    for (IntPtr owner; (owner = GetWindow(h, GW_OWNER)) != IntPtr.Zero && IsWindowVisible(owner);) h = owner;
    return IsApp(h) ? h : IntPtr.Zero;
  }

  // Between the two is a game that draws the screen by itself.
  public static bool FillsScreen() { int state; return SHQueryUserNotificationState(out state) == 0 && state >= QUNS_BUSY && state <= QUNS_PRESENTATION_MODE; }

  // A maximised window has a caption, also where the taskbar hides itself.
  public static List<Point> FilledScreens() {
    var seen = new List<IntPtr>();
    var filled = new List<Point>();
    for (IntPtr h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero && seen.Count < Screen.AllScreens.Length; h = GetWindow(h, GW_HWNDNEXT)) {
      if (!IsApp(h) || seen.Contains(MonitorFromWindow(h, 2))) continue;
      seen.Add(MonitorFromWindow(h, 2));
      var screen = Screen.FromHandle(h).Bounds;
      if ((GetWindowLong(h, GWL_STYLE) & WS_CAPTION) != WS_CAPTION && Frame(h).Contains(screen)) filled.Add(new Point(screen.X + screen.Width / 2, screen.Y + screen.Height / 2));
    }
    return filled;
  }

  public static IntPtr Front() { return AppOf(GetForegroundWindow()); }

  // The second name is the one of Windows 10. The window of the program itself does not fill the screen.
  static readonly string[] Snippers = { "SnippingTool.exe", "ScreenClippingHost.exe" };

  public static bool IsSnipping() {
    IntPtr h = GetForegroundWindow();
    return h != IntPtr.Zero && Frame(h).Contains(Screen.FromHandle(h).Bounds) && Array.IndexOf(Snippers, Path.GetFileName(ExeOf(h))) >= 0;
  }

  public static IntPtr NextAppUnder(IntPtr h, Point? at) {
    while ((h = GetWindow(h, GW_HWNDNEXT)) != IntPtr.Zero) if ((at == null || Frame(h).Contains(at.Value)) && IsApp(h)) return h;
    return IntPtr.Zero;
  }

  public static Rectangle Frame(IntPtr h) {
    RECT r;
    return DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out r, 16) == 0 ? Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom) : Rectangle.Empty;
  }

  static float ScaleOf(IntPtr monitor) { uint x, y; return GetDpiForMonitor(monitor, 0, out x, out y) == 0 ? x / 96f : 1; }

  public static float Scale(IntPtr h) { return ScaleOf(MonitorFromWindow(h, 2)); }

  public static float ScaleAt(Point at) { return ScaleOf(MonitorFromPoint(at, 2)); }

  // Windows gives the number of a closed window to a new one, so the program goes with it.
  public static string Id(IntPtr h) { return h == IntPtr.Zero ? "" : h.ToInt64() + "." + ProcessOf(h); }

  public static IntPtr Find(string id) {
    string[] p = id.Split('.');
    long number; uint pid;
    if (p.Length != 2 || !long.TryParse(p[0], out number) || !uint.TryParse(p[1], out pid)) return IntPtr.Zero;
    var h = new IntPtr(number);
    return pid != 0 && ProcessOf(h) == pid ? h : IntPtr.Zero;
  }

  public static string ExeOf(IntPtr h) {
    uint pid = ProcessOf(h);
    if (ClassOf(h) == "ApplicationFrameWindow") EnumChildWindows(h, (child, l) => {      // a Store app's frame belongs to Windows, its content to the app
      uint own = ProcessOf(child);
      if (own == pid) return true;
      pid = own;
      return false;
    }, IntPtr.Zero);
    return ExeOf(pid);
  }

  public static string ExeOf(uint pid) {
    IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (process == IntPtr.Zero) return "";
    var sb = new StringBuilder(1024);
    int size = sb.Capacity;
    bool known = QueryFullProcessImageName(process, 0, sb, ref size);
    CloseHandle(process);
    return known ? sb.ToString() : "";
  }

  public static string NameOf(IntPtr h, string exe) {
    if (exe == "" || ClassOf(h) == "ApplicationFrameWindow") {
      var sb = new StringBuilder(256);
      GetWindowText(h, sb, 256);
      string title = sb.ToString();
      return title.Substring(title.LastIndexOf(" - ") + 1).TrimStart('-', ' ');
    }
    return NameOf(exe);
  }

  public static string NameOf(string exe) {
    string name = null;
    try { name = FileVersionInfo.GetVersionInfo(exe).FileDescription; } catch (IOException) { } catch (ArgumentException) { }
    return string.IsNullOrWhiteSpace(name) ? Path.GetFileNameWithoutExtension(exe) : name.Trim();
  }
}
