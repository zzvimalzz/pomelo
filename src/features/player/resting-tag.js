// SPDX-License-Identifier: AGPL-3.0-or-later
// The player at rest, drawn by the desktop helper so that its window can be closed: a bud at the edge, or a part of the black tag in the middle of the upper edge.
// The helper draws these as empty boxes.
const EMOJI = /(?![©®™])[\p{Extended_Pictographic}\p{RI}\p{Emoji_Modifier}\ufe0f]\u200d?/gu;
const LONGEST = 80, NEAR = 200;

class RestingTag {
  constructor({ tell, onWake }) {
    Object.assign(this, { tell, onWake });
    this.asked = this.on = this.waits = false;
    this.wants = this.said = this.slot = null;
  }

  place(dock) {
    const { slot } = this;
    return dock.inTag && slot && (this.on || Math.abs(slot.y - dock.y) < 2 && Math.abs(slot.x - dock.x) < NEAR) ? { ...dock, ...slot } : dock;
  }

  ask(look, dock, shape, ...how) {
    this.look = look;
    this.shape = shape;
    this.how = how;
    this.asked = true;
    this.waits = false;
    this.draw(dock);
  }

  draw({ x, y, side, inTag }) { this.tell('tag', 'on', x, y, ...this.shape, inTag ? 'tag' : side, ...this.how); }

  join(dock) {
    if (!this.how) return;
    this.on = true;
    this.waits = false;
    this.draw(dock);
  }

  await(dock) {
    if (this.waits) return;
    this.waits = true;
    this.asked = this.on = false;
    this.tell('tag', 'room', dock.x, dock.y);
  }

  say({ title, detail }, shows) {
    const words = Buffer.from([title, detail].map((one) => [...one.replace(EMOJI, '').replace(/\s+/g, ' ').trim()].slice(0, LONGEST).join('')).join('\n')).toString('base64');
    if (words === this.said && !shows) return;
    this.said = words;
    this.tell('tag', 'says', words, shows ? 'show' : 'keep');
  }

  settle() {
    this.asked = false;
    this.on = true;
  }

  wake(wants) {
    if (!this.on) return;
    this.wants = wants ?? this.wants;
    this.onWake();
  }

  forget() {
    this.look = null;
    this.wake();
  }

  wanted() {
    const { wants } = this;
    this.wants = null;
    return wants;
  }

  off() {
    if (this.asked || this.on || this.waits) this.tell('tag', 'off');
    this.asked = this.on = this.waits = false;
    return this.wanted();
  }
}

module.exports = { RestingTag };
