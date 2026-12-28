// SPDX-License-Identifier: AGPL-3.0-or-later
// pomelo-desktop: Focus and On top, on the windows of other programs. Its commands and events are in src/features/desktop-tools/README.md.
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Pomelo desktop helper")]
[assembly: AssemblyProduct("Pomelo")]
[assembly: AssemblyDescription("Frosts what lies behind the window in use and keeps a chosen window on top, for Pomelo.")]

static class PomeloDesktop {
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10;
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

  static StreamWriter output;
  static Focus focus;
  static string kept;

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

  static void Run(string line) {
    string[] p = line.Trim().Split(' ');
    if (p.Length == 2 && p[0] == "focus" && p[1] == "off") focus.Off(() => { });
    if (p.Length != 3 || !p[1].All(c => c == '.' || (c >= '0' && c <= '9'))) return;
    if (p[0] == "focus" && (p[2] == "light" || p[2] == "dark")) {
      IntPtr h = AppWindows.Find(p[1]);
      if (AppWindows.IsApp(h)) focus.On(h, p[2] == "dark"); else Say("{\"focus\":\"\"}");
    } else if (p[0] == "top" && p[2] == "on") Keep(p[1]);
    else if (p[0] == "top" && p[2] == "off") LetGo(p[1]);
  }

  static void End() {
    if (kept != null) LetGo(kept);
    focus.Off(() => {
      var tagIsGone = new System.Windows.Forms.Timer { Interval = 400, Enabled = true };
      tagIsGone.Tick += (s, e) => Application.ExitThread();
    });
  }

  [STAThread]
  static void Main() {
    SetProcessDpiAwarenessContext((IntPtr)(-4));     // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
    var ui = new WindowsFormsSynchronizationContext();
    focus = new Focus(id => Say("{\"focus\":\"" + id + "\"}"));
    var closed = new System.Windows.Forms.Timer { Interval = 2000, Enabled = true };
    closed.Tick += (s, e) => { if (kept != null && AppWindows.Find(kept) == IntPtr.Zero) LetGo(kept); };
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
