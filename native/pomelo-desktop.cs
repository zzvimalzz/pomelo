// SPDX-License-Identifier: AGPL-3.0-or-later
// pomelo-desktop: Focus and On top, on the windows of other programs, Awake, and glass behind Pomelo's own. Its commands and events are in src/features/desktop-tools/README.md.
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Pomelo desktop helper")]
[assembly: AssemblyProduct("Pomelo")]
[assembly: AssemblyDescription("Frosts what lies behind the window in use, keeps a chosen window on top and draws glass, for Pomelo.")]

static class PomeloDesktop {
  const int GWLP_HWNDPARENT = -8;
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10;
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

  [DllImport("user32.dll")] static extern IntPtr SetWindowLongPtrW(IntPtr h, int index, IntPtr value);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string kind, string title);

  static StreamWriter output;
  static Focus focus;
  static Glass glass;
  static Awake awake;
  static string kept, laying;

  static void Say(string line) { try { output.WriteLine(line); } catch (IOException) { } }

  static void SayTop(string id, bool on, bool denied) { Say("{\"top\":\"" + id + "\",\"on\":" + (on ? "true" : "false") + ",\"denied\":" + (denied ? "true" : "false") + "}"); }

  static bool SetTop(IntPtr h, bool on) {
    SetWindowPos(h, (IntPtr)(on ? -1 : -2), 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    return AppWindows.OnTop(h) == on;
  }

  static void Keep(string id) {
    IntPtr h = AppWindows.Find(id);
    bool open = h != IntPtr.Zero, done = open && SetTop(h, true);
    string before = kept;
    if (done) kept = id;
    SayTop(id, done, open && !done);
    if (done && before != null && before != id) LetGo(before);
  }

  static void LetGo(string id) {
    IntPtr h = AppWindows.Find(id);
    bool stuck = h != IntPtr.Zero && !SetTop(h, false);
    if (!stuck && kept == id) kept = null;
    SayTop(id, stuck, stuck);
  }

  // A window that belongs to the desktop stays visible at Windows + D, where any other window at the bottom disappears.
  static void Lay(string id) {
    IntPtr h = AppWindows.Find(id), desktop = FindWindowW("Progman", null);
    laying = h != IntPtr.Zero && desktop == IntPtr.Zero ? id : null;
    if (laying != null) return;
    if (h != IntPtr.Zero) {
      SetWindowLongPtrW(h, GWLP_HWNDPARENT, desktop);
      SetWindowPos(h, (IntPtr)1, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    }
    Say("{\"desktop\":\"" + id + "\"}");
  }

  static void PickUp(string id) {
    IntPtr h = AppWindows.Find(id);
    laying = null;
    if (h != IntPtr.Zero) SetWindowLongPtrW(h, GWLP_HWNDPARENT, IntPtr.Zero);
    Say("{\"desktop\":\"" + id + "\"}");
  }

  static void Run(string line) {
    string[] p = line.Trim().Split(' ');
    if (p.Length == 2 && p[0] == "focus" && p[1] == "off") focus.Off(() => { });
    if (p.Length == 2 && p[0] == "glass" && p[1] == "off") glass.Off();
    if (p.Length == 2 && p[0] == "awake" && p[1] == "on") awake.On();
    if (p.Length == 2 && p[0] == "awake" && p[1] == "off") awake.Off();
    int margin, radius;
    if (p.Length == 5 && p[0] == "glass" && int.TryParse(p[2], out margin) && int.TryParse(p[3], out radius) && (p[4] == "light" || p[4] == "dark")) {
      IntPtr h = AppWindows.Find(p[1]);
      if (h != IntPtr.Zero) glass.On(h, margin, radius, p[4] == "dark"); else Say("{\"glass\":\"\"}");
    }
    if (p.Length != 3 || !p[1].All(c => c == '.' || (c >= '0' && c <= '9'))) return;
    if (p[0] == "focus" && (p[2] == "light" || p[2] == "dark")) {
      IntPtr h = AppWindows.Find(p[1]);
      if (AppWindows.IsApp(h)) focus.On(h, p[2] == "dark"); else Say("{\"focus\":\"\"}");
    } else if (p[0] == "top" && p[2] == "on") Keep(p[1]);
    else if (p[0] == "top" && p[2] == "off") LetGo(p[1]);
    else if (p[0] == "desktop" && p[2] == "on") Lay(p[1]);
    else if (p[0] == "desktop" && p[2] == "off") PickUp(p[1]);
  }

  static void End() {
    if (kept != null) LetGo(kept);
    glass.Off();
    awake.Off();
    focus.Off(() => {
      var tagIsGone = new System.Windows.Forms.Timer { Interval = 400, Enabled = true };
      tagIsGone.Tick += (s, e) => Application.ExitThread();
    });
  }

  [STAThread]
  static void Main(string[] args) {
    SetProcessDpiAwarenessContext((IntPtr)(-4));     // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
    var ui = new WindowsFormsSynchronizationContext();
    var tag = new Tag();
    focus = new Focus(tag, id => Say("{\"focus\":\"" + id + "\"}"));
    glass = new Glass(id => Say("{\"glass\":\"" + id + "\"}"));
    Lid lid = args.Length == 1 ? new Lid(args[0]) : null;
    if (lid != null) {
      lid.Restore();
      SystemEvents.SessionEnded += (s, e) => lid.Restore();
    }
    awake = new Awake(focus, tag, lid, runs => Say("{\"lid\":" + (runs ? "true" : "false") + "}"), () => Say("{\"awake\":false}"));
    var closed = new System.Windows.Forms.Timer { Interval = 2000, Enabled = true };
    closed.Tick += (s, e) => { if (kept != null && AppWindows.Find(kept) == IntPtr.Zero) LetGo(kept); if (laying != null) Lay(laying); };
    var reader = new Thread(() => {
      string line;
      while ((line = Console.In.ReadLine()) != null) { string command = line; ui.Post(_ => Run(command), null); }
      ui.Post(_ => End(), null);
    });
    reader.IsBackground = true;
    reader.Start();
    Say("{\"ready\":true}");
    Application.Run();
  }
}
