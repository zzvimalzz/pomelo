// SPDX-License-Identifier: AGPL-3.0-or-later
// The bud while it rests: the desktop helper draws it, so the window of the player can be closed until something is done to it.
class RestingTag {
  constructor({ tell, onWake }) {
    Object.assign(this, { tell, onWake });
    this.asked = this.on = false;
    this.wants = null;
  }

  ask(look, ...how) {
    this.look = look;
    this.shape = how.slice(2, 6);
    this.asked = true;
    this.tell('tag', 'on', ...how);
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

  off() {
    const { wants } = this;
    if (this.asked || this.on) this.tell('tag', 'off');
    this.asked = this.on = false;
    this.wants = null;
    return wants;
  }
}

module.exports = { RestingTag };
