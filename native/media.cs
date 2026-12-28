// SPDX-License-Identifier: AGPL-3.0-or-later
// What is playing: what Windows' media keys would control, or else a program that only makes sound. It is told of changes and does not ask for them.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

sealed class Media {
  const int LargestCover = 1024 * 1024, LoudEvery = 66, ListenEvery = 1000, SureAfter = 3;
  const float Silence = 0.0005f;

  readonly Action<string> say;
  readonly SynchronizationContext ui = SynchronizationContext.Current;
  readonly System.Windows.Forms.Timer soon = new System.Windows.Forms.Timer { Interval = 30 }, loud = new System.Windows.Forms.Timer { Interval = LoudEvery }, listen = new System.Windows.Forms.Timer { Interval = ListenEvery };
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSessionManager, CurrentSessionChangedEventArgs> onSession;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, MediaPropertiesChangedEventArgs> onSong;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, PlaybackInfoChangedEventArgs> onState;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, TimelinePropertiesChangedEventArgs> onTime;

  GlobalSystemMediaTransportControlsSessionManager manager;
  GlobalSystemMediaTransportControlsSession session;
  GlobalSystemMediaTransportControlsSessionMediaProperties song;
  Sounds sounds;
  List<Sound> own = new List<Sound>();
  string said, only, cover;
  int heard;
  float level;

  public bool IsOn { get; private set; }

  public Media(Action<string> say) {
    this.say = say;
    onSession = (m, e) => ui.Post(_ => Follow(), null);
    onSong = (s, e) => ui.Post(_ => ReadSong(), null);
    onState = (s, e) => ui.Post(_ => Later(), null);
    onTime = (s, e) => ui.Post(_ => Later(), null);
    soon.Tick += (s, e) => { soon.Stop(); Tell(); };
    loud.Tick += (s, e) => Measure();
    listen.Tick += (s, e) => Listen();
  }

  public void On() {
    if (IsOn) return;
    IsOn = true;
    said = cover = null;
    sounds = new Sounds(Later);
    GlobalSystemMediaTransportControlsSessionManager.RequestAsync().Completed = (made, status) => ui.Post(_ => {
      if (!IsOn || status != AsyncStatus.Completed) return;
      manager = made.GetResults();
      manager.CurrentSessionChanged += onSession;
      Follow();
    }, null);
  }

  public void Off() {
    if (!IsOn) return;
    IsOn = false;
    foreach (var timer in new[] { soon, loud, listen }) timer.Stop();
    if (manager != null) manager.CurrentSessionChanged -= onSession;
    manager = null;
    Leave();
    sounds.Off();
    own.Clear();
  }

  void Leave() {
    if (session != null) {
      session.MediaPropertiesChanged -= onSong;
      session.PlaybackInfoChanged -= onState;
      session.TimelinePropertiesChanged -= onTime;
    }
    session = null;
    song = null;
  }

  void Follow() {
    if (manager == null) return;
    Leave();
    session = manager.GetCurrentSession();
    if (session != null) {
      session.MediaPropertiesChanged += onSong;
      session.PlaybackInfoChanged += onState;
      session.TimelinePropertiesChanged += onTime;
    }
    ReadSong();
  }

  void ReadSong() {
    var asked = session;
    if (asked == null) { Later(); return; }
    asked.TryGetMediaPropertiesAsync().Completed = (made, status) => ui.Post(_ => {
      if (session != asked || status != AsyncStatus.Completed) return;
      song = made.GetResults();
      Tell();
      ReadCover(song.Thumbnail);
    }, null);
  }

  void ReadCover(IRandomAccessStreamReference picture) {
    var asked = song;
    if (picture == null) { TellCover(""); return; }
    picture.OpenReadAsync().Completed = (opened, status) => ui.Post(_ => {
      if (song != asked || status != AsyncStatus.Completed) return;
      var stream = opened.GetResults();
      if (stream.Size == 0 || stream.Size > LargestCover) { TellCover(""); return; }
      uint size = (uint)stream.Size;
      stream.ReadAsync(new Windows.Storage.Streams.Buffer(size), size, InputStreamOptions.None).Completed = (read, ended) => ui.Post(__ => {
        if (song != asked || ended != AsyncStatus.Completed) return;
        var bytes = new byte[read.GetResults().Length];
        DataReader.FromBuffer(read.GetResults()).ReadBytes(bytes);
        stream.Dispose();
        TellCover(Convert.ToBase64String(bytes));
      }, null);
    }, null);
  }

  void TellCover(string bytes) {
    if (bytes == cover) return;
    cover = bytes;
    say("{\"cover\":\"" + bytes + "\"}");
  }

  void Later() { if (IsOn) soon.Start(); }

  void Tell() {
    if (!IsOn) return;
    string line;
    try { line = Now(); } catch (COMException) { line = "null"; }      // the program that played has just ended
    if (line == said) return;
    said = line;
    say("{\"media\":" + line + "}");
  }

  string Now() {
    // Both are null, without an error, once the program has ended.
    var state = session != null ? session.GetPlaybackInfo() : null;
    var time = session != null ? session.GetTimelineProperties() : null;
    bool known = song != null && state != null && time != null, playing = known && state.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
    bool sound = !playing && sounds.AnyActive;
    listen.Enabled = sound;
    if (!sound) { heard = 0; only = null; }
    if (only != null) {
      own = sounds.From(only);
      return "{\"app\":" + Quote(AppWindows.NameOf(only)) + ",\"exe\":" + Quote(only) + ",\"only\":true,\"playing\":true," + Volume() + "}";
    }
    if (!known) { own.Clear(); return "null"; }
    own = sounds.Of(session.SourceAppUserModelId);
    if (own.Count == 0 && playing) own = sounds.Loudest();
    var keys = state.Controls;
    double length = (time.EndTime - time.StartTime).TotalSeconds, at = (time.Position - time.StartTime).TotalSeconds;
    if (playing && length > 0) at = Math.Min(length, at + Math.Max(0, (DateTimeOffset.Now - time.LastUpdatedTime).TotalSeconds));
    return "{\"app\":" + Quote(own.Count > 0 ? AppWindows.NameOf(own[0].Exe) : "") + ",\"exe\":" + Quote(own.Count > 0 ? own[0].Exe : "")
      + ",\"title\":" + Quote(song.Title) + ",\"artist\":" + Quote(song.Artist) + ",\"only\":false,\"playing\":" + Bool(playing)
      + ",\"at\":" + Number(at) + ",\"length\":" + Number(length) + ",\"previous\":" + Bool(keys.IsPreviousEnabled) + ",\"next\":" + Bool(keys.IsNextEnabled)
      + ",\"seek\":" + Bool(keys.IsPlaybackPositionEnabled && length > 0) + "," + Volume() + "}";
  }

  string Volume() { return "\"volume\":" + (own.Count > 0 ? Number(own.Max(sound => sound.Volume)) : "null"); }

  static string Bool(bool value) { return value ? "true" : "false"; }

  static string Number(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

  static string Quote(string text) {
    var made = new StringBuilder("\"");
    foreach (char c in text) made.Append(c == '"' || c == '\\' ? "\\" + c : c < ' ' || char.IsSurrogate(c) ? "\\u" + ((int)c).ToString("x4") : c.ToString());
    return made.Append('"').ToString();
  }

  // A sound counts once it has lasted, so that a notification is not taken for a player.
  void Listen() {
    if (only != null) return;
    var loudest = sounds.Loudest();
    heard = loudest.Count > 0 && loudest.Max(sound => sound.Peak) > Silence ? heard + 1 : 0;
    if (heard < SureAfter) return;
    only = loudest[0].Exe;
    Tell();
    TellCover("");
  }

  public void Loud(bool wanted) { if (IsOn) loud.Enabled = wanted; }

  void Measure() {
    float now = own.Count > 0 ? own.Max(sound => sound.Peak) : 0;
    if (Math.Abs(now - level) < 0.02f) return;
    level = now;
    say("{\"loud\":" + Number(now) + "}");
  }

  public void Press(string key) {
    if (session == null) return;
    var sent = key == "play" ? session.TryTogglePlayPauseAsync() : key == "next" ? session.TrySkipNextAsync() : key == "previous" ? session.TrySkipPreviousAsync() : null;
  }

  public void Seek(double seconds) {
    if (session == null) return;
    var sent = session.TryChangePlaybackPositionAsync((session.GetTimelineProperties().StartTime + TimeSpan.FromSeconds(seconds)).Ticks);
  }

  public void SetVolume(int percent) { foreach (var sound in own) sound.Volume = percent / 100f; }
}
