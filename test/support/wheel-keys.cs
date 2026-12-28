// SPDX-License-Identifier: AGPL-3.0-or-later
// Plays key presses to native/wheel-keys.cs, one a line, and says what each one led to.
using System;

static class WheelKeysTest {
  static void Main() {
    var tap = new DoubleTap();
    var grab = new KeyGrab();
    string line;
    while ((line = Console.ReadLine()) != null) {
      string[] p = line.Split(' ');
      if (p[0] == "tap") { tap = new DoubleTap { Keys = p[1] }; Console.WriteLine("ok"); }
      else if (p[0] == "break") { tap.Break(); Console.WriteLine("ok"); }
      else if (p[0] == "key") Console.WriteLine(tap.EndsSecondTap(p[1] == "other" ? null : p[1], p[2] == "down", int.Parse(p[3])) ? "twice" : "-");
      else if (p[0] == "grab") { if (p[1] == "off") grab.Stop(); else grab.Start(int.Parse(p[1])); Console.WriteLine("ok"); }
      else if (p[0] == "press") {
        string report;
        bool held = grab.HoldsBack(Convert.ToInt32(p[1], 16), p[2] == "down", p.Length > 4, int.Parse(p[3]), out report);
        Console.WriteLine((held ? "held" : "passed") + " " + (report ?? "-"));
      }
    }
  }
}
