// SPDX-License-Identifier: AGPL-3.0-or-later
// The keys of a wheel opened without a file: the double tap that asks for it, and the few keys held back from other programs while it is up.
// Any other key ends the hold, because then the user is typing.
using System;

sealed class DoubleTap {
  const int HeldMs = 300, ApartMs = 400;
  string held, tapped;
  int pressedAt;

  public volatile string Keys = "off";

  public void Break() { held = tapped = null; }

  public bool EndsSecondTap(string name, bool press, int now) {
    if (Keys != name && !(Keys == "both" && (name == "ctrl" || name == "shift"))) { Break(); return false; }
    if (press) {
      if (held != null || (tapped != null && (tapped != name || now - pressedAt > ApartMs))) Break();
      held = name;
      pressedAt = now;
      return false;
    }
    if (held != name || now - pressedAt > HeldMs) { Break(); return false; }
    bool second = tapped != null;
    held = null;
    tapped = second ? null : name;
    return second;
  }
}

sealed class KeyGrab {
  const int LongestMs = 10000;
  readonly bool[] taken = new bool[256], passed = new bool[256];
  volatile bool on;
  int since;

  public void Start(int now) { since = now; on = true; }
  public void Stop() { on = false; }

  static string NameOf(int vk) {
    switch (vk) {
      case 0x25: return "ArrowLeft";
      case 0x26: return "ArrowUp";
      case 0x27: return "ArrowRight";
      case 0x28: return "ArrowDown";
      case 0x24: return "Home";
      case 0x23: return "End";
      case 0x0D: return "Enter";
      case 0x20: return "Space";
      case 0x1B: return "Escape";
      default: return null;
    }
  }

  public bool HoldsBack(int vk, bool press, bool modified, int now, out string report) {
    report = null;
    if (!press) {
      bool ours = taken[vk];
      taken[vk] = passed[vk] = false;
      return ours;
    }
    if (taken[vk]) return true;
    if (on && now - since > LongestMs) on = false;
    if (!on || passed[vk]) { passed[vk] = true; return false; }
    report = modified ? null : NameOf(vk);
    if (report != null) { taken[vk] = true; return true; }
    on = false;
    passed[vk] = true;
    report = "Other";
    return false;
  }
}
