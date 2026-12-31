// SPDX-License-Identifier: AGPL-3.0-or-later
// Everything that plays: the programs that Windows' media keys know, and those that only make sound. It is told of changes and does not ask for them.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.Media.Control;

sealed class Media {
  const int LoudEvery = 50, ListenEvery = 1000, SureAfter = 3, SilentAfter = 30;
  const float Silence = 0.0005f;

  readonly Action<string> say;
  readonly SynchronizationContext ui = SynchronizationContext.Current;
  readonly System.Windows.Forms.Timer soon = new System.Windows.Forms.Timer { Interval = 30 }, loud = new System.Windows.Forms.Timer { Interval = LoudEvery }, listen = new System.Windows.Forms.Timer { Interval = ListenEvery };
  readonly TypedEventHandler<GlobalSystemMediaTransportControlsSessionManager, SessionsChangedEventArgs> onSessions;
  readonly Dictionary<string, int> heard = new Dictionary<string, int>();

  GlobalSystemMediaTransportControlsSessionManager manager;
  Sounds sounds;
  List<Player> players = new List<Player>();
  string said;
  int lastId, loudId, heardId, silent;
  float level;

  readonly Tag tag;
  public readonly Bud Bud;

  public bool IsOn { get; private set; }

  public Media(Tag tag, Action<string> say) {
    this.say = say;
    this.tag = tag;
    tag.Slotted = at => { if (IsOn) say("{\"slot\":[" + at.X + "," + at.Y + "]}"); };
    Bud = new Bud(tag, what => say("{\"tag\":\"" + what + "\"}"));
    onSessions = (m, e) => ui.Post(_ => Follow(), null);
    soon.Tick += (s, e) => { soon.Stop(); Tell(); };
    loud.Tick += (s, e) => Measure();
    listen.Tick += (s, e) => Listen();
  }

  public void On() {
    if (IsOn) return;
    IsOn = true;
    tag.TellSlot(true);
    said = null;
    sounds = new Sounds(Later);
    GlobalSystemMediaTransportControlsSessionManager.RequestAsync().Completed = (made, status) => ui.Post(_ => {
      if (!IsOn || status != AsyncStatus.Completed) return;
      manager = made.GetResults();
      manager.SessionsChanged += onSessions;
      Follow();
    }, null);
  }

  public void Off() {
    if (!IsOn) return;
    IsOn = false;
    foreach (var timer in new[] { soon, loud, listen }) timer.Stop();
    if (manager != null) manager.SessionsChanged -= onSessions;
    manager = null;
    foreach (var player in players) player.LetGo();
    players.Clear();
    heard.Clear();
    Bud.Off();
    sounds.Off();
  }

  // Two players of the same program have the same name, so they are told apart by their order.
  void Follow() {
    if (manager == null) return;
    var before = players.Where(player => !player.Only).ToList();
    var current = manager.GetCurrentSession();
    string first = current != null ? current.SourceAppUserModelId : "";
    foreach (var session in manager.GetSessions().OrderByDescending(one => one.SourceAppUserModelId == first).ToList()) {
      string app = session.SourceAppUserModelId;
      var player = before.FirstOrDefault(one => one.App == app);
      if (player != null) before.Remove(player); else players.Add(player = new Player(++lastId, app, false, Later, say));
      player.Follow(session);
    }
    foreach (var gone in before) Drop(gone);
    Later();
  }

  void Drop(Player player) {
    player.LetGo();
    players.Remove(player);
  }

  void Later() { if (IsOn) soon.Start(); }

  void Tell() {
    if (!IsOn || players.Any(player => player.Waits)) return;
    var lines = new List<string>();
    foreach (var player in players.ToList()) {
      try { Match(player); } catch (COMException) { player.Own.Clear(); }      // the program that played has just ended
    }
    var spare = Spare();
    foreach (var player in players.Where(one => one.Only && !spare.Contains(one.App)).ToList()) Drop(player);
    foreach (var gone in heard.Keys.Except(spare).ToList()) heard.Remove(gone);
    listen.Enabled = spare.Any(exe => !players.Any(player => player.Only && player.App == exe));
    foreach (var player in players) {
      try { lines.Add(player.Now()); } catch (COMException) { }
    }
    string line = string.Join(",", lines.Where(one => one != null));
    if (line == said) return;
    said = line;
    say("{\"media\":[" + line + "]}");
  }

  void Match(Player player) {
    player.Own = player.Only ? sounds.From(player.App) : sounds.Of(player.App);
    if (player.Own.Count == 0 && player.Plays) player.Own = sounds.Loudest(players.Where(one => one != player).SelectMany(one => one.Own).Select(sound => sound.Exe).ToList());
  }

  List<string> Spare() {
    var claimed = new List<string>();
    foreach (var player in players.Where(one => !one.Only)) {
      try { if (player.Plays) claimed.AddRange(player.Own.Select(sound => sound.Exe)); } catch (COMException) { }
    }
    return sounds.Active.Except(claimed).ToList();
  }

  // A sound counts once it has lasted, so that a notification is not taken for a player.
  void Listen() {
    foreach (string exe in Spare()) {
      if (players.Any(player => player.Only && player.App == exe)) continue;
      int times;
      heard.TryGetValue(exe, out times);
      heard[exe] = sounds.From(exe).Max(sound => sound.Peak) > Silence ? times + 1 : 0;
      if (heard[exe] < SureAfter) continue;
      players.Add(new Player(++lastId, exe, true, Later, say));
      Later();
    }
  }

  Player Find(int id) { return players.FirstOrDefault(player => player.Id == id); }

  public void Loud(int id) {
    loudId = id;
    heardId = silent = 0;
    loud.Enabled = IsOn && id > 0;
  }

  // A video without a sound must not keep the tag still while music plays, so after a while the other one is heard.
  void Measure() {
    var player = Find(loudId);
    float now = player != null ? player.Peak : 0;
    silent = now > Silence ? 0 : silent + 1;
    if (silent > SilentAfter) {
      var other = players.OrderByDescending(one => one.Peak).FirstOrDefault();
      if (other != null && other.Peak > Silence) { player = other; now = other.Peak; }
    }
    if (player == null) return;
    Bud.Hear(now);
    if (player.Id == heardId && (Bud.IsOn || Math.Abs(now - level) < Silence)) return;
    level = now;
    heardId = player.Id;
    say("{\"loud\":{\"id\":" + player.Id + ",\"level\":" + Player.Number(now) + "}}");
  }

  public void Press(int id, string key) { var player = Find(id); if (player != null) player.Press(key); }

  public void Seek(int id, int seconds) { var player = Find(id); if (player != null) player.Seek(seconds); }

  public void SetVolume(int id, int percent) { var player = Find(id); if (player != null) foreach (var sound in player.Own) sound.Volume = percent / 100f; }

  public void Mute(int id, bool on) { var player = Find(id); if (player != null) foreach (var sound in player.Own) sound.Muted = on; }
}
