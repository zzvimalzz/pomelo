// SPDX-License-Identifier: AGPL-3.0-or-later
// The ink and the tint of glass: black or white, whichever can be read over the darkest and the lightest place behind it with less tint.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

sealed class Tone {
  const int Block = 16, OwnBlack = 0x0E0E11, Lift = 26;
  const float Least = 0.2f, Most = 0.7f, Dark = 0.2f;

  readonly bool darkInk;
  public readonly Color Tint;

  public Tone(bool darkInk, Color tint) {
    this.darkInk = darkInk;
    Tint = tint;
  }

  public string Ink { get { return darkInk ? "dark" : "light"; } }

  static Tone Over(float darkest, float lightest) {
    if (lightest < Dark) return new Tone(false, Color.FromArgb(Lift, 255, 255, 255));
    float black = Clamp(1 - 0.36f / Math.Max(lightest, 0.01f)), white = Clamp((0.75f - darkest) / Math.Max(1 - darkest, 0.01f));
    return white <= black ? new Tone(true, Color.FromArgb((int)(white * 255), 255, 255, 255)) : new Tone(false, Color.FromArgb((int)(black * 255), 16, 16, 20));
  }

  static float Clamp(float tint) { return Math.Max(Least, Math.Min(tint, Most)); }

  public static Tone Behind(Rectangle area) { return Read(area, Rectangle.Empty); }

  // What is on the glass itself cannot be told from what is behind it, so a second look takes a strip around it, beyond the shadow of the glass.
  public static Tone Around(Rectangle area, int shadow, int rim) { return Read(Rectangle.Inflate(area, shadow + rim, shadow + rim), Rectangle.Inflate(area, shadow, shadow)); }

  static Tone Read(Rectangle area, Rectangle without) {
    area.Intersect(System.Windows.Forms.SystemInformation.VirtualScreen);
    if (area.IsEmpty) return Over(0, 1);
    var pixels = new int[area.Width * area.Height];
    using (var picture = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppRgb)) {
      try { using (var to = Graphics.FromImage(picture)) to.CopyFromScreen(area.Location, Point.Empty, area.Size); }
      catch (System.ComponentModel.Win32Exception) { return Over(0, 1); }      // the screen is locked
      var data = picture.LockBits(new Rectangle(Point.Empty, area.Size), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
      Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
      picture.UnlockBits(data);
    }
    without.Offset(-area.X, -area.Y);
    float darkest = 1, lightest = 0;
    for (int top = 0; top < area.Height; top += Block) for (int left = 0; left < area.Width; left += Block) {
      float sum = 0;
      int count = 0;
      for (int y = top; y < Math.Min(top + Block, area.Height); y++) for (int x = left; x < Math.Min(left + Block, area.Width); x++) {
        int pixel = pixels[y * area.Width + x] & 0xFFFFFF;
        if (pixel == OwnBlack || without.Contains(x, y)) continue;
        sum += 0.3f * (pixel >> 16) + 0.59f * (pixel >> 8 & 255) + 0.11f * (pixel & 255);
        count++;
      }
      if (count == 0) continue;
      darkest = Math.Min(darkest, sum / count / 255);
      lightest = Math.Max(lightest, sum / count / 255);
    }
    return Over(Math.Min(darkest, lightest), lightest);
  }
}
