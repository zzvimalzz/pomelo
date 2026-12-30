// SPDX-License-Identifier: AGPL-3.0-or-later
// One program that plays: its song, cover and keys as Windows' media keys know them, or only its sound when it tells Windows nothing.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;

sealed class Player {
  const int LargestCover = 1024 * 1024, WidestCover = 4096;

  readonly SynchronizationContext ui = SynchronizationContext.Current;
  readonly Action changed;
  readonly Action<string> say;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, MediaPropertiesChangedEventArgs> onSong;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, PlaybackInfoChangedEventArgs> onState;
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, TimelinePropertiesChangedEventArgs> onTime;

  GlobalSystemMediaTransportControlsSession session;
  GlobalSystemMediaTransportControlsSessionMediaProperties song;
  string cover;

  public readonly int Id;
  public readonly string App;
  public readonly bool Only;
  public List<Sound> Own = new List<Sound>();

  // Its title has been asked for and is not known yet.
  public bool Waits { get; private set; }

  public Player(int id, string app, bool only, Action changed, Action<string> say) {
    Id = id;
    App = app;
    Only = only;
    Waits = !only;
    this.changed = changed;
    this.say = say;
    onSong = (s, e) => ui.Post(_ => ReadSong(), null);
    onState = (s, e) => ui.Post(_ => changed(), null);
    onTime = (s, e) => ui.Post(_ => changed(), null);
    if (only) TellCover("");
  }

  public void Follow(GlobalSystemMediaTransportControlsSession next) {
    LetGo();
    session = next;
    session.MediaPropertiesChanged += onSong;
    session.PlaybackInfoChanged += onState;
    session.TimelinePropertiesChanged += onTime;
    ReadSong();
  }

  public void LetGo() {
    if (session == null) return;
    session.MediaPropertiesChanged -= onSong;
    session.PlaybackInfoChanged -= onState;
    session.TimelinePropertiesChanged -= onTime;
    session = null;
  }

  void ReadSong() {
    var asked = session;
    if (asked == null) return;
    asked.TryGetMediaPropertiesAsync().Completed = (made, status) => ui.Post(_ => {
      if (session != asked) return;
      Waits = false;
      changed();
      if (status != AsyncStatus.Completed) return;
      song = made.GetResults();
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
      // A file of a few KB can hold a picture that takes gigabytes once it is drawn.
      BitmapDecoder.CreateAsync(stream).Completed = (known, ended) => ui.Post(__ => {
        if (song != asked) return;
        if (ended == AsyncStatus.Completed && Math.Max(known.GetResults().PixelWidth, known.GetResults().PixelHeight) <= WidestCover) PassOn(stream, asked); else TellCover("");
      }, null);
    }, null);
  }

  void PassOn(IRandomAccessStream stream, GlobalSystemMediaTransportControlsSessionMediaProperties asked) {
    uint size = (uint)stream.Size;
    stream.Seek(0);
    stream.ReadAsync(new Windows.Storage.Streams.Buffer(size), size, InputStreamOptions.None).Completed = (read, ended) => ui.Post(_ => {
      if (song != asked || ended != AsyncStatus.Completed) return;
      var bytes = new byte[read.GetResults().Length];
      DataReader.FromBuffer(read.GetResults()).ReadBytes(bytes);
      stream.Dispose();
      TellCover(Convert.ToBase64String(bytes));
    }, null);
  }

  void TellCover(string bytes) {
    if (bytes == cover) return;
    cover = bytes;
    say("{\"cover\":{\"id\":" + Id + ",\"picture\":\"" + bytes + "\"}}");
  }

  // Null, without an error, once the program has ended.
  GlobalSystemMediaTransportControlsSessionPlaybackInfo State { get { return session != null ? session.GetPlaybackInfo() : null; } }

  public bool Plays { get { var state = State; return Only || state != null && state.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; } }

  public float Peak { get { return Own.Count > 0 ? Own.Max(sound => sound.Peak) : 0; } }

  public string Now() {
    string exe = Only ? App : Own.Count > 0 ? Own[0].Exe : "";
    string program = "{\"id\":" + Id + ",\"app\":" + Quote(exe != "" ? AppWindows.NameOf(exe) : "") + ",\"exe\":" + Quote(exe) + ",\"only\":" + Bool(Only) + ",\"volume\":" + (Own.Count > 0 ? Number(Own.Max(sound => sound.Volume)) : "null")
      + ",\"muted\":" + Bool(Own.Count > 0 && Own.All(sound => sound.Muted));
    if (Only) return program + ",\"playing\":true}";
    var state = State;
    var time = session != null ? session.GetTimelineProperties() : null;
    if (song == null || state == null || time == null || state.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Closed) return null;
    bool playing = Plays;
    if (!playing && song.Title == "") return null;
    var keys = state.Controls;
    double length = (time.EndTime - time.StartTime).TotalSeconds, at = (time.Position - time.StartTime).TotalSeconds;
    if (playing && length > 0) at = Math.Min(length, at + Math.Max(0, (DateTimeOffset.Now - time.LastUpdatedTime).TotalSeconds));
    return program + ",\"title\":" + Quote(song.Title) + ",\"artist\":" + Quote(song.Artist) + ",\"playing\":" + Bool(playing) + ",\"at\":" + Number(at) + ",\"length\":" + Number(length)
      + ",\"previous\":" + Bool(keys.IsPreviousEnabled) + ",\"next\":" + Bool(keys.IsNextEnabled) + ",\"seek\":" + Bool(keys.IsPlaybackPositionEnabled && length > 0)
      + ",\"shuffle\":" + (keys.IsShuffleEnabled ? Bool(state.IsShuffleActive == true) : "null") + ",\"repeat\":" + (keys.IsRepeatEnabled ? "\"" + (state.AutoRepeatMode ?? MediaPlaybackAutoRepeatMode.None).ToString().ToLowerInvariant() + "\"" : "null") + "}";
  }

  static string Bool(bool value) { return value ? "true" : "false"; }

  public static string Number(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

  static string Quote(string text) {
    var made = new StringBuilder("\"");
    foreach (char c in text) made.Append(c == '"' || c == '\\' ? "\\" + c : c < ' ' || char.IsSurrogate(c) ? "\\u" + ((int)c).ToString("x4") : c.ToString());
    return made.Append('"').ToString();
  }

  public void Press(string key) {
    var state = State;
    if (state == null) return;
    if (key == "play") { var sent = session.TryTogglePlayPauseAsync(); }
    if (key == "next") { var sent = session.TrySkipNextAsync(); }
    if (key == "previous") { var sent = session.TrySkipPreviousAsync(); }
    if (key == "shuffle") { var sent = session.TryChangeShuffleActiveAsync(state.IsShuffleActive != true); }
    if (key == "repeat") { var sent = session.TryChangeAutoRepeatModeAsync(After(state.AutoRepeatMode)); }
  }

  static MediaPlaybackAutoRepeatMode After(MediaPlaybackAutoRepeatMode? mode) {
    return mode == MediaPlaybackAutoRepeatMode.List ? MediaPlaybackAutoRepeatMode.Track : mode == MediaPlaybackAutoRepeatMode.Track ? MediaPlaybackAutoRepeatMode.None : MediaPlaybackAutoRepeatMode.List;
  }

  public void Seek(double seconds) {
    if (session == null) return;
    var sent = session.TryChangePlaybackPositionAsync((session.GetTimelineProperties().StartTime + TimeSpan.FromSeconds(seconds)).Ticks);
  }
}
