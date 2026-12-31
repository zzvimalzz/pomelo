// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeps a laptop running with its lid closed: closing it does nothing and the PC never sleeps, until the user's own settings are put back.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

public sealed class Lid {
  delegate uint Reader(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, out uint value);
  delegate uint Writer(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, uint value);
  [DllImport("powrprof.dll")] static extern uint PowerReadACValueIndex(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, out uint value);
  [DllImport("powrprof.dll")] static extern uint PowerReadDCValueIndex(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, out uint value);
  [DllImport("powrprof.dll")] static extern uint PowerWriteACValueIndex(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, uint value);
  [DllImport("powrprof.dll")] static extern uint PowerWriteDCValueIndex(IntPtr root, ref Guid scheme, ref Guid group, ref Guid setting, uint value);
  [DllImport("powrprof.dll")] static extern uint PowerGetActiveScheme(IntPtr root, out IntPtr scheme);
  [DllImport("powrprof.dll")] static extern uint PowerSetActiveScheme(IntPtr root, ref Guid scheme);
  [DllImport("powrprof.dll")] static extern bool GetPwrCapabilities(byte[] capabilities);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);

  sealed class Setting {
    public string Name;
    public Guid Group, Id;
    public Reader Read;
    public Writer Write;
  }

  // In both settings 0 is what is wanted: "Do nothing" for the lid and "Never" for sleep.
  const uint StaysOn = 0;
  static readonly Guid Buttons = new Guid("4f971e89-eebd-4455-a8de-9e59040e7347"), LidAction = new Guid("5ca83367-6e45-459f-a27b-476b1d01c936");
  static readonly Guid Sleep = new Guid("238c9fa8-0aad-41ed-83f4-97be242c8f20"), SleepAfter = new Guid("29f6c1db-86da-48c5-9fdb-f2b67b1f44da");
  static readonly Setting[] Settings = {
    new Setting { Name = "lid-plugged", Group = Buttons, Id = LidAction, Read = PowerReadACValueIndex, Write = PowerWriteACValueIndex },
    new Setting { Name = "lid-battery", Group = Buttons, Id = LidAction, Read = PowerReadDCValueIndex, Write = PowerWriteDCValueIndex },
    new Setting { Name = "sleep-plugged", Group = Sleep, Id = SleepAfter, Read = PowerReadACValueIndex, Write = PowerWriteACValueIndex },
    new Setting { Name = "sleep-battery", Group = Sleep, Id = SleepAfter, Read = PowerReadDCValueIndex, Write = PowerWriteDCValueIndex },
  };

  readonly string record;

  public Lid(string record) { this.record = record; }

  public static bool IsThere() {
    var capabilities = new byte[128];
    return GetPwrCapabilities(capabilities) && capabilities[2] != 0;
  }

  public bool StayOn() {
    Restore();
    Guid scheme;
    if (File.Exists(record) || !ActiveScheme(out scheme)) return false;
    var own = new List<string>();
    foreach (Setting setting in Settings) {
      uint value;
      if (!Read(setting, scheme, out value)) return false;
      if (value != StaysOn) own.Add(scheme + " " + setting.Name + " " + value);
    }
    if (own.Count == 0) return true;
    if (!Try(() => Keep(own))) return false;
    bool done = Settings.All(setting => Write(setting, scheme, StaysOn)) && Apply();
    if (!done) Restore();
    return done;
  }

  public void Restore() { if (File.Exists(record)) Try(PutBack); }

  static bool Try(Action work) {
    try { work(); return true; } catch (IOException) { return false; } catch (UnauthorizedAccessException) { return false; }
  }

  void PutBack() {
    bool done = true;
    foreach (string line in File.ReadAllLines(record)) {
      string[] p = line.Split(' ');
      Guid scheme;
      uint own, now;
      if (p.Length != 3 || !Guid.TryParse(p[0], out scheme) || !uint.TryParse(p[2], out own)) continue;
      Setting setting = Settings.FirstOrDefault(s => s.Name == p[1]);
      if (setting == null || !Read(setting, scheme, out now) || now != StaysOn) continue;
      done &= Write(setting, scheme, own);
    }
    if (Apply() && done) File.Delete(record);
  }

  void Keep(List<string> own) {
    Directory.CreateDirectory(Path.GetDirectoryName(record));
    using (var file = new FileStream(record, FileMode.Create))
    using (var writer = new StreamWriter(file)) {
      foreach (string line in own) writer.WriteLine(line);
      writer.Flush();
      file.Flush(true);
    }
  }

  static bool Read(Setting setting, Guid scheme, out uint value) { return setting.Read(IntPtr.Zero, ref scheme, ref setting.Group, ref setting.Id, out value) == 0; }

  static bool Write(Setting setting, Guid scheme, uint value) { return setting.Write(IntPtr.Zero, ref scheme, ref setting.Group, ref setting.Id, value) == 0; }

  static bool ActiveScheme(out Guid scheme) {
    IntPtr found;
    scheme = Guid.Empty;
    if (PowerGetActiveScheme(IntPtr.Zero, out found) != 0) return false;
    scheme = (Guid)Marshal.PtrToStructure(found, typeof(Guid));
    LocalFree(found);
    return true;
  }

  // Windows takes a changed setting of the active plan into use only when the plan is made active again.
  static bool Apply() {
    Guid scheme;
    return ActiveScheme(out scheme) && PowerSetActiveScheme(IntPtr.Zero, ref scheme) == 0;
  }
}
