// SPDX-License-Identifier: AGPL-3.0-or-later
// Which programs make sound right now, how loud each is and its volume in Windows' mixer. Nothing is recorded.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEnumerator {
  void Unused();
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
  void Unused2();
  void RegisterEndpointNotificationCallback(IDeviceEvents client);
  void UnregisterEndpointNotificationCallback(IDeviceEvents client);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice { [PreserveSig] int Activate(ref Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object made); }

[Guid("7991EEC9-7E89-4D85-8390-6C703CEC60C0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEvents {
  void OnDeviceStateChanged([MarshalAs(UnmanagedType.LPWStr)] string id, int state);
  void OnDeviceAdded([MarshalAs(UnmanagedType.LPWStr)] string id);
  void OnDeviceRemoved([MarshalAs(UnmanagedType.LPWStr)] string id);
  void OnDefaultDeviceChanged(int flow, int role, [MarshalAs(UnmanagedType.LPWStr)] string id);
  void OnPropertyValueChanged([MarshalAs(UnmanagedType.LPWStr)] string id, DeviceProperty key);
}
[StructLayout(LayoutKind.Sequential)] struct DeviceProperty { public Guid Set; public int Id; }

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionManager {
  void Unused();
  void Unused2();
  void GetSessionEnumerator(out ISessionList list);
  void RegisterSessionNotification(ISessionCreated client);
  void UnregisterSessionNotification(ISessionCreated client);
}

[Guid("641DD20B-4D41-49CC-ABA3-174B9477BB08"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionCreated { void OnSessionCreated(IntPtr session); }

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionList { void GetCount(out int count); void GetSession(int index, out ISession session); }

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISession {
  [PreserveSig] int GetState(out int state);
  void Unused1(); void Unused2(); void Unused3(); void Unused4(); void Unused5(); void Unused6();
  [PreserveSig] int RegisterAudioSessionNotification(ISessionEvents client);
  [PreserveSig] int UnregisterAudioSessionNotification(ISessionEvents client);
  void Unused7(); void Unused8();
  [PreserveSig] int GetProcessId(out uint process);
  [PreserveSig] int IsSystemSoundsSession();
}

[Guid("24918ACC-64B3-37C1-8CA9-74A66E9957A8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionEvents {
  void OnDisplayNameChanged(IntPtr name, IntPtr by);
  void OnIconPathChanged(IntPtr path, IntPtr by);
  void OnSimpleVolumeChanged(float volume, [MarshalAs(UnmanagedType.Bool)] bool mute, IntPtr by);
  void OnChannelVolumeChanged(int count, IntPtr volumes, int channel, IntPtr by);
  void OnGroupingParamChanged(IntPtr group, IntPtr by);
  void OnStateChanged(int state);
  void OnSessionDisconnected(int reason);
}

[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionVolume {
  [PreserveSig] int SetMasterVolume(float level, IntPtr by);
  [PreserveSig] int GetMasterVolume(out float level);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, IntPtr by);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionMeter { [PreserveSig] int GetPeakValue(out float peak); }

sealed class Sound : ISessionEvents {
  const int Active = 1, Expired = 2;
  readonly ISession session;
  readonly Action changed;

  public readonly string Exe;

  public Sound(ISession session, Action changed) {
    this.session = session;
    this.changed = changed;
    uint process;
    session.GetProcessId(out process);
    Exe = session.IsSystemSoundsSession() == 0 ? "" : AppWindows.ExeOf(process);
    session.RegisterAudioSessionNotification(this);
  }

  int State { get { int state; return session.GetState(out state) == 0 ? state : Expired; } }

  public bool IsActive { get { return State == Active; } }

  public bool IsOver { get { return State == Expired; } }

  public float Peak { get { float peak; return ((ISessionMeter)session).GetPeakValue(out peak) == 0 ? peak : 0; } }

  public float Volume {
    get { float level; return ((ISessionVolume)session).GetMasterVolume(out level) == 0 ? level : 0; }
    set { ((ISessionVolume)session).SetMasterVolume(value, IntPtr.Zero); Muted = false; }
  }

  public bool Muted {
    get { bool mute; return ((ISessionVolume)session).GetMute(out mute) == 0 && mute; }
    set { ((ISessionVolume)session).SetMute(value, IntPtr.Zero); }
  }

  public void LetGo() { session.UnregisterAudioSessionNotification(this); }

  void ISessionEvents.OnDisplayNameChanged(IntPtr name, IntPtr by) { }
  void ISessionEvents.OnIconPathChanged(IntPtr path, IntPtr by) { }
  void ISessionEvents.OnSimpleVolumeChanged(float volume, bool mute, IntPtr by) { changed(); }
  void ISessionEvents.OnChannelVolumeChanged(int count, IntPtr volumes, int channel, IntPtr by) { }
  void ISessionEvents.OnGroupingParamChanged(IntPtr group, IntPtr by) { }
  void ISessionEvents.OnStateChanged(int state) { changed(); }
  void ISessionEvents.OnSessionDisconnected(int reason) { changed(); }
}

sealed class Sounds : ISessionCreated, IDeviceEvents {
  const int Render = 0, Multimedia = 1, AllContexts = 23;
  readonly SynchronizationContext ui = SynchronizationContext.Current;
  readonly IDeviceEnumerator devices = (IDeviceEnumerator)new DeviceEnumerator();
  readonly Action changed;
  List<Sound> all = new List<Sound>();
  ISessionManager manager;

  public Sounds(Action changed) {
    this.changed = changed;
    devices.RegisterEndpointNotificationCallback(this);
    Listen();
  }

  void Listen() {
    LetGo();
    IDevice device;
    object made;
    var id = typeof(ISessionManager).GUID;
    if (devices.GetDefaultAudioEndpoint(Render, Multimedia, out device) != 0 || device.Activate(ref id, AllContexts, IntPtr.Zero, out made) != 0) return;
    manager = (ISessionManager)made;
    manager.RegisterSessionNotification(this);
    ReadAll();
  }

  void ReadAll() {
    foreach (var sound in all) sound.LetGo();
    all = new List<Sound>();
    ISessionList list;
    int count;
    manager.GetSessionEnumerator(out list);
    list.GetCount(out count);
    for (int i = 0; i < count; i++) {
      ISession session;
      list.GetSession(i, out session);
      all.Add(new Sound(session, () => ui.Post(_ => changed(), null)));
    }
  }

  // A program is known to the media keys by a name of its own, which holds that of its .exe or, for a Store app, of its package.
  public List<Sound> Of(string app) { return all.Where(sound => sound.Exe != "" && !sound.IsOver && Belongs(sound.Exe, app)).ToList(); }

  public List<Sound> From(string exe) { return all.Where(sound => sound.Exe == exe && !sound.IsOver).ToList(); }

  static bool Belongs(string exe, string app) {
    string name = Path.GetFileNameWithoutExtension(exe), package = app.Split('_')[0];
    return app.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0 || (app.Contains("!") && exe.IndexOf("\\" + package + "_", StringComparison.OrdinalIgnoreCase) >= 0);
  }

  public List<string> Active { get { return all.Where(sound => sound.Exe != "" && sound.IsActive).Select(sound => sound.Exe).Distinct().ToList(); } }

  public List<Sound> Loudest(List<string> except) {
    var loud = all.Where(sound => sound.Exe != "" && sound.IsActive && !except.Contains(sound.Exe)).OrderByDescending(sound => sound.Peak).FirstOrDefault();
    return loud == null ? new List<Sound>() : From(loud.Exe);
  }

  void LetGo() {
    foreach (var sound in all) sound.LetGo();
    all.Clear();
    if (manager != null) manager.UnregisterSessionNotification(this);
    manager = null;
  }

  public void Off() {
    devices.UnregisterEndpointNotificationCallback(this);
    LetGo();
  }

  void ISessionCreated.OnSessionCreated(IntPtr session) { ui.Post(_ => { if (manager != null) ReadAll(); changed(); }, null); }
  void IDeviceEvents.OnDefaultDeviceChanged(int flow, int role, string id) { if (flow == Render && role == Multimedia) ui.Post(_ => { Listen(); changed(); }, null); }
  void IDeviceEvents.OnDeviceStateChanged(string id, int state) { }
  void IDeviceEvents.OnDeviceAdded(string id) { }
  void IDeviceEvents.OnDeviceRemoved(string id) { }
  void IDeviceEvents.OnPropertyValueChanged(string id, DeviceProperty key) { }
}
