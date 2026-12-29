// SPDX-License-Identifier: AGPL-3.0-or-later
// How loud it is now and was a moment ago, smoothed for the eye. A classic script: it adds window.pomeloSound.
window.pomeloSound = (() => {
  const EVERY = 33, KEPT = 48, RISE = 45, FALL = 190, WAKE = 260;
  const clamp = (v) => Math.max(0, Math.min(v, 1));

  let loudest = 0.02, usual = 0, wanted = 0, level = 0, energy = 0, time = 0, since = 0, past = new Array(KEPT).fill(0);

  return {
    // Music stays near its loudest, so what lies above the usual counts most: that is the beat.
    hear(loud) {
      loudest = Math.max(loud, loudest * 0.995, 0.02);
      const now = loud / loudest;
      usual += (now - usual) * 0.08;
      wanted = clamp(0.16 + now * 0.38 + (now - usual) * 1.9);
    },
    quiet() { wanted = 0.16; loudest = 0.02; usual = 0; },
    step(ms, plays) {
      energy += ((plays ? 1 : 0) - energy) * (1 - Math.exp(-ms / WAKE));
      level += (wanted - level) * (1 - Math.exp(-ms / (wanted > level ? RISE : FALL)));
      time += ms / 1000;
      for (since += ms; since >= EVERY; since -= EVERY) past = [level, ...past.slice(0, KEPT - 1)];
      if (!plays && energy < 0.01) energy = 0;
      return plays || energy > 0;
    },
    hold(plays) {
      energy = plays ? 1 : 0;
      level = 0.6;
      past = past.map((_, k) => 0.55 + 0.4 * Math.sin(k * 0.9));
    },
    get time() { return time; },
    get level() { return level * energy; },
    get energy() { return energy; },
    ago(ms) {
      const at = Math.min((ms + since) / EVERY, KEPT - 2), k = Math.floor(at), newer = k ? past[k - 1] : level;
      return (newer + (past[k] - newer) * (at - k)) * energy;
    },
  };
})();
