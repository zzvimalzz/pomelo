// SPDX-License-Identifier: AGPL-3.0-or-later
// Gesture detector. Hold the left mouse button on a file, drag, then press Ctrl (the conversion wheel) or Shift (the Open wheel).
//   idle -> pressed (left down) -> dragging (moved past threshold, files probed) -> wheel (a key pressed)
// While a wheel shows, the other key turns it into the other wheel, and its own key turns to its next page.
// Input events come from the native input helper (see native/pomelo-input.cs).
const { EventEmitter } = require('events');
const log = require('#shared/node/log');

const DRAG_THRESHOLD_PX = 8;
const KEY_WHEELS = { ctrl: 'convert', shift: 'open' };       // the keys the helper reports, and the wheel each one shows

class Trigger extends EventEmitter {
  constructor(helper, carried = () => []) {
    super();
    this.helper = helper;
    this.carried = carried;
    this.enabled = true;
    this.state = 'idle';
    this.origin = null;
    this.files = null;        // Promise<string[]> once the drag starts
    this.wheel = null;        // 'convert' or 'open': the wheel the last key asked for
    this.shown = false;       // a wheel has been offered for the selection
  }

  setEnabled(on) { this.enabled = on; if (!on) this.reset(); }

  start() {
    this.helper.on('input', (ev) => this.onInput(ev));
    this.helper.on('wheel', (window) => { if (this.enabled && this.state === 'idle') this.emit('desktop', window); });
  }

  onInput([type, a, b]) {
    if (type === 'md') {
      this.state = 'pressed';
      this.origin = { x: +a, y: +b };
      this.files = null;
      this.helper.down(this.origin.x, this.origin.y);
      this.emit('press', this.origin);
    } else if (type === 'held') {
      this.emit('key', a);
    } else if (type === 'mm') {
      if (this.state !== 'pressed' || !this.enabled) return;
      if (Math.hypot(+a - this.origin.x, +b - this.origin.y) < DRAG_THRESHOLD_PX) return;
      this.state = 'dragging';
      log('drag started; asking Explorer for the selection');
      this.files = this.helper.files();   // resolved by the time the key is tapped
    } else if (type === 'kd' && this.enabled) {
      if (a === 'esc' && this.state === 'wheel') { this.reset(); this.emit('cancel'); return; }
      log('key down', a, 'state=' + this.state);
      const wheel = KEY_WHEELS[a];
      if (!wheel) return;
      if (this.state === 'wheel') {
        const own = wheel === this.wheel;
        this.wheel = wheel;
        if (this.shown) this.emit(own ? 'page' : 'switch', wheel);
        return;
      }
      if (this.state !== 'dragging') return;
      this.state = 'wheel';
      this.wheel = wheel;
      const own = this.carried();
      if (own.length) { this.offer(own); return; }     // no promise settles while Pomelo itself drags
      const asked = this.files;
      asked.then(({ files, explorer }) => {
        log('selection:', files.length, 'explorer=' + explorer);
        if (this.state !== 'wheel' || this.files !== asked) return;    // released while we were looking, or this answer is an earlier drag's
        if (files.length) this.offer(files);
        else if (explorer) this.emit('unsupported');   // e.g. a folder: tell the user instead of staying silent
        else this.state = 'dragging';                  // not an Explorer drag; stay quiet
      });
    } else if (type === 'mu') {
      if (['dragging', 'wheel'].includes(this.state)) log('mouse up, state=' + this.state);      // a line for each click would push out the rest
      const wasWheel = this.state === 'wheel';
      this.reset();
      if (wasWheel) this.emit('release');             // the drop event (if any) is delivered by the overlay window
    }
  }

  offer(files) { this.shown = true; this.emit('open', files, { wheel: this.wheel }); }

  reset() { this.state = 'idle'; this.files = null; this.origin = null; this.wheel = null; this.shown = false; }
}

module.exports = { Trigger, KEY_WHEELS };
