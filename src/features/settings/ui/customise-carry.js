// SPDX-License-Identifier: AGPL-3.0-or-later
// What the parts of Customise share to hide things and bring them back: the chip that is carried, and the tray with what is hidden.
(() => {
  const { el, icon, reducedMotion } = window.pomeloUi;
  const { svg } = window.pomeloWheelShapes;
  const DRAG_STARTS_AT = 4;

  function drawIcon(name, parent) {
    for (const d of window.pomeloToolIcons[name]) svg('path', { d }, parent);
  }

  function fill(chip, { label, icon: name }) {
    if (name) drawIcon(name, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, chip));
    chip.append(el('span', '', label));
    return chip;
  }

  function lift(item) {
    const chip = fill(el('div', 'carried'), item);
    document.body.append(chip);
    return chip;
  }

  function fly(item, { chip = lift(item), from, to, landed }) {
    const box = chip.getBoundingClientRect(), half = [box.width / 2, box.height / 2];
    const at = ({ x, y }) => `${x - half[0]}px ${y - half[1]}px`;
    const start = from ? at(from) : `${box.left}px ${box.top}px`;
    const end = () => { chip.remove(); landed(); };
    if (reducedMotion()) end();
    else chip.animate([{ translate: start, rotate: chip.style.rotate || '0deg', scale: from ? 0.8 : 1 }, { translate: at(to), rotate: '0deg', scale: 0.88 }],
      { duration: from ? 340 : 230, easing: from ? 'cubic-bezier(.5, 0, .2, 1)' : 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }).onfinish = end;
  }

  function carry(e, item, { begun, moved, ended }) {
    const holder = document.body, events = { pointermove: move, pointerup: () => end(true), lostpointercapture: () => end(false) };
    let chip = null, tilt = 0, lastX = e.clientX;

    function move({ clientX: x, clientY: y }) {
      if (!chip) {
        if (Math.hypot(x - e.clientX, y - e.clientY) < DRAG_STARTS_AT) return;
        chip = lift(item);
        holder.classList.add('carrying');
        begun();
      }
      tilt += (Math.min(Math.max((x - lastX) * 0.9, -9), 9) - tilt) * 0.3;
      lastX = x;
      chip.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
      if (!reducedMotion()) chip.style.rotate = `${tilt.toFixed(1)}deg`;
      moved({ x, y });
    }
    function key(k) {
      if (!chip) return;
      k.preventDefault();
      k.stopPropagation();
      if (k.key === 'Escape') end(false);
    }
    function end(dropped) {
      for (const [name, then] of Object.entries(events)) holder.removeEventListener(name, then);
      window.removeEventListener('keydown', key, true);
      if (holder.hasPointerCapture(e.pointerId)) holder.releasePointerCapture(e.pointerId);
      holder.classList.remove('carrying');
      ended(chip, dropped);
    }
    holder.setPointerCapture(e.pointerId);
    for (const [name, then] of Object.entries(events)) holder.addEventListener(name, then);
    window.addEventListener('keydown', key, true);
  }

  function glide(list, change) {
    const before = [...list.children].map((one) => [one, one.getBoundingClientRect()]);
    change();
    if (reducedMotion()) return;
    for (const [one, was] of before) {
      if (!one.isConnected) continue;
      for (const running of one.getAnimations()) running.cancel();
      const now = one.getBoundingClientRect(), by = now.width / one.offsetWidth;
      if (now.left !== was.left || now.top !== was.top) one.animate([{ translate: `${(was.left - now.left) / by}px ${(was.top - now.top) / by}px` }, { translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
  }

  function tray({ press, show }) {
    const box = el('div', 'bin'), list = el('div', 'bin-list');
    const chipOf = (id) => [...list.children].find((chip) => chip.dataset.id === id);

    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Hidden');
    box.innerHTML = icon('eye-off');
    box.append(list);

    function make(item) {
      const chip = fill(el('button', 'hiddenchip'), item);
      if (!item.icon) chip.insertAdjacentHTML('afterbegin', icon('plus'));
      chip.type = 'button';
      chip.dataset.id = item.id;
      chip.setAttribute('aria-label', `Show ${item.label}`);
      chip.onpointerdown = (e) => { if (e.button === 0) press(e, item.id); };
      chip.onclick = (e) => { if (!e.detail) show(item.id); };
      return chip;
    }

    return {
      el: box,
      near: (on) => box.classList.toggle('near', on),
      hold: (id) => { for (const chip of list.children) chip.classList.toggle('held', chip.dataset.id === id); },
      focus: (id) => chipOf(id)?.focus({ preventScroll: true }),
      spot(id) {
        const { left, top, width, height } = chipOf(id).getBoundingClientRect();
        return { x: left + width / 2, y: top + height / 2 };
      },
      draw: (items) => glide(list, () => list.replaceChildren(...items.map((item) => chipOf(item.id) ?? make(item)))),
    };
  }

  window.pomeloCarry = { carry, drawIcon, fly, glide, tray };
})();
