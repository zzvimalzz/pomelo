// SPDX-License-Identifier: AGPL-3.0-or-later
// pomelo-desktop: Focus and On top, on the windows of other programs, Awake, the loupe that picks a colour, what is playing, and glass behind Pomelo's own. Its commands and events are in src/features/desktop-tools/README.md.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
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
[assembly: AssemblyDescription("Frosts what lies behind the window in use, keeps a chosen window on top, picks a colour from the screen, says what is playing and draws glass, for Pomelo.")]

static class PomeloDesktop {
  const int GWLP_HWNDPARENT = -8;
  const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10;
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);

  [DllImport("user32.dll")] static extern IntPtr SetWindowLongPtrW(IntPtr h, int index, IntPtr value);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string kind, string title);

  static StreamWriter output;
  static Focus focus;
  static readonly Dictionary<string, Glass> glasses = new Dictionary<string, Glass>();
  static Awake awake;
  static Pin pin;
  static Media media;
  static Loupe loupe;
  static string kept, laying, full = "";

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
    if (done) { kept = id; pin.On(h); }
    SayTop(id, done, open && !done);
    if (done && before != null && before != id) LetGo(before);
  }

  static void LetGo(string id) {
    IntPtr h = AppWindows.Find(id);
    bool stuck = h != IntPtr.Zero && !SetTop(h, false);
    if (!stuck && kept == id) { kept = null; pin.Off(); }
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
    if (p.Length == 2 && p[0] == "awake" && p[1] == "on") awake.On();
    if (p.Length == 2 && p[0] == "awake" && p[1] == "off") awake.Off();
    if (p.Length == 1 && p[0] == "loupe") loupe.On();
    if (p.Length >= 2 && p[0] == "media") RunMedia(p);
    if (p.Length >= 3 && p[0] == "glass") RunGlass(p);
    if (p.Length != 3 || !p[1].All(c => c == '.' || (c >= '0' && c <= '9'))) return;
    if (p[0] == "focus" && (p[2] == "light" || p[2] == "dark")) {
      IntPtr h = AppWindows.Find(p[1]);
      if (AppWindows.IsApp(h)) focus.On(h, p[2] == "dark"); else Say("{\"focus\":\"\"}");
    } else if (p[0] == "top" && p[2] == "on") Keep(p[1]);
    else if (p[0] == "top" && p[2] == "off") LetGo(p[1]);
    else if (p[0] == "desktop" && p[2] == "on") Lay(p[1]);
    else if (p[0] == "desktop" && p[2] == "off") PickUp(p[1]);
  }

  static void SayGlass(string id, bool on) { Say("{\"glass\":\"" + id + "\",\"on\":" + (on ? "true" : "false") + "}"); }

  static void RunGlass(string[] p) {
    IntPtr h = AppWindows.Find(p[1]);
    Glass old;
    if (p.Length == 3) { if (p[2] == "off" && glasses.TryGetValue(p[1], out old)) old.Off(); return; }
    var n = new int[5];
    for (int i = 0; i < n.Length; i++) if (p.Length < 8 || !int.TryParse(p[i + 2], out n[i])) return;
    if (h == IntPtr.Zero) { SayGlass(p[1], false); return; }
    if (glasses.TryGetValue(p[1], out old)) old.End();
    var made = glasses[p[1]] = new Glass(h, new Padding(n[0], n[1], n[2], n[3]), n[4], (glass, on) => SayGlass(glass.Id, on));
    made.On(p[7] == "dark", p.Length > 8 ? p[8] : null);
  }

  static void SayFull() {
    string now = string.Join(",", AppWindows.FilledScreens().Select(at => "[" + at.X + "," + at.Y + "]"));
    if (now == full) return;
    full = now;
    Say("{\"full\":[" + now + "]}");
  }

  static void RunMedia(string[] p) {
    int id, value;
    if (p.Length == 2 && p[1] == "on") media.On();
    if (p.Length == 2 && p[1] == "off") { media.Off(); full = ""; }
    if (p.Length >= 3 && p[1] == "tag") { RunBud(p); return; }
    if (p.Length < 3 || !int.TryParse(p[2], out id)) return;
    if (p.Length == 3 && p[1] == "loud") media.Loud(id);
    else if (p.Length == 3) media.Press(id, p[1]);
    if (p.Length != 4 || !int.TryParse(p[3], out value) || value < 0) return;
    if (p[1] == "seek") media.Seek(id, value);
    if (p[1] == "volume" && value <= 100) media.SetVolume(id, value);
    if (p[1] == "mute") media.Mute(id, value == 1);
  }

  static void RunBud(string[] p) {
    if (p[2] == "off") media.Bud.Off();
    if (p[2] == "says" && p.Length == 5 && media.IsOn) media.Bud.Says(p[3], p[4] == "show");
    int x, y;
    if (p[2] == "room" && p.Length == 5 && media.IsOn && int.TryParse(p[3], out x) && int.TryParse(p[4], out y)) media.Bud.Await(new Point(x, y));
    var n = new int[6];
    var colours = new Color[p.Length - 12 > 0 ? p.Length - 12 : 0];
    if (p[2] != "on" || colours.Length == 0 || !media.IsOn) return;
    for (int i = 0; i < n.Length; i++) if (!int.TryParse(p[i + 3], out n[i])) return;
    for (int i = 0, rgb; i < colours.Length; i++) { if (!int.TryParse(p[i + 12], NumberStyles.HexNumber, null, out rgb)) return; colours[i] = Color.FromArgb(255, Color.FromArgb(rgb)); }
    media.Bud.On(new Point(n[0], n[1]), p[9], n.Skip(2).ToArray(), p[10] == "playing", p[11] == "dark", colours);
  }

  static void End() {
    if (kept != null) LetGo(kept);
    foreach (var glass in glasses.Values) glass.End();
    loupe.End("");
    awake.Off();
    media.Off();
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
    SynchronizationContext.SetSynchronizationContext(ui);
    var tag = new Tag();
    focus = new Focus(tag, id => Say("{\"focus\":\"" + id + "\"}"));
    Lid lid = args.Length == 1 ? new Lid(args[0]) : null;
    if (lid != null) {
      lid.Restore();
      SystemEvents.SessionEnded += (s, e) => lid.Restore();
    }
    awake = new Awake(focus, tag, lid, runs => Say("{\"lid\":" + (runs ? "true" : "false") + "}"), () => Say("{\"awake\":false}"));
    media = new Media(tag, Say);
    pin = new Pin(tag, media.Bud, () => LetGo(kept));
    loupe = new Loupe(what => Say("{\"loupe\":\"" + what + "\"}"));
    // Without this, WinForms opens an error window when a program that plays ends while it is being asked.
    Application.ThreadException += (s, e) => Console.Error.WriteLine(e.Exception);
    var closed = new System.Windows.Forms.Timer { Interval = 2000, Enabled = true };
    closed.Tick += (s, e) => { if (kept != null && AppWindows.Find(kept) == IntPtr.Zero) LetGo(kept); if (laying != null) Lay(laying); if (media.IsOn) SayFull(); };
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
