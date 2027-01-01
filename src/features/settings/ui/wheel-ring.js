// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel as an editor: what is on it is dragged to another place, off it and back on, and everything glides there on springs.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const { CX, CY, R_OUT, R_IN, MOST, svg, pt, segmentPath, ringPath } = window.pomeloWheelShapes;
  const { carry, drawIcon, fly, tray: createTray } = window.pomeloCarry;
  const PULL = 210, BRAKE = 24, TICK = 0.008;
  const TURN = 34, TURNS_AFTER = 500;
  const VIEW_FROM = 30, VIEW_SIZE = 340;
  const POINTED = [R_IN - 4, R_OUT + 16], CARRIED = [34, 196];
  const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

  function base(cls) {
    const wheel = svg('svg', { class: `dial ${cls}`, viewBox: `${VIEW_FROM} ${VIEW_FROM} ${VIEW_SIZE} ${VIEW_SIZE}` });
    svg('circle', { class: 'plate', cx: CX, cy: CY, r: 170 }, wheel);
    const segments = svg('g', {}, wheel);
    svg('circle', { class: 'disc', cx: CX, cy: CY, r: R_IN - 8 }, wheel);
    const middle = svg('g', { class: 'middle' }, wheel);
    svg('image', { href: 'logo.png', x: CX - 26, y: CY - 26, width: 52, height: 52 }, middle);
    return { wheel, segments, middle };
  }

  function segment({ label, icon }, parent) {
    const node = svg('g', { class: 'seg' }, parent), face = svg('path', { class: 'face', 'fill-rule': 'evenodd' }, node), words = svg('g', {}, node);
    if (icon) drawIcon(icon, svg('g', { class: 'ticon', transform: 'translate(-11 -20) scale(.92)' }, words));
    svg('text', { class: 'label', y: icon ? 20 : 6 }, words).textContent = label;
    return { node, face, words };
  }

  function place({ node, face, words }, mid, step) {
    const [x, y] = pt((R_OUT + R_IN) / 2, mid), [outX, outY] = pt(7, mid);
    face.setAttribute('d', step > 359 ? ringPath() : segmentPath(mid, step));
    words.setAttribute('transform', `translate(${x} ${y})`);
    node.style.setProperty('--out-x', `${outX - CX}px`);
    node.style.setProperty('--out-y', `${outY - CY}px`);
  }

  function small(items) {
    const { wheel, segments } = base('small'), step = 360 / items.length;
    items.forEach((item, i) => place(segment(item, segments), i * step - 90, step));
    return wheel;
  }

  function segmentAt(wheel, { x, y }, count, [from, to]) {
    const box = wheel.getBoundingClientRect(), dx = x - box.left - box.width / 2, dy = y - box.top - box.height / 2, r = Math.hypot(dx, dy) * VIEW_SIZE / box.width;
    const turn = (Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360;
    return r < from || r > to ? -1 : Math.round(turn / (360 / count)) % count;
  }

  function create(changed, ...above) {
    const { wheel, segments, middle } = base('large'), said = el('p', 'said'), name = svg('text', { class: 'name', x: CX, y: CY + 35 }, wheel);
    const tray = createTray({ press, show: (id) => { toggle(id); focus(id); } });
    const items = new Map(), parts = new Map();
    const box = el('section', 'group arrange'), holder = el('div', 'holder'), aside = el('div', 'aside'), dots = el('button', 'dots');
    let on = [], off = [], page = 0, drawn = 0, hot = null, gap = null, carried = false, turning = 0, frame = 0, last = 0;
    const pages = () => Math.ceil(on.length / MOST), pageOf = (id) => Math.floor(on.indexOf(id) / MOST);
    const shown = () => on.slice(page * MOST, (page + 1) * MOST);

    wheel.setAttribute('role', 'listbox');
    said.setAttribute('role', 'status');
    dots.type = 'button';
    dots.onclick = turn;
    holder.append(wheel, dots);
    aside.append(...above, tray.el);
    box.append(holder, aside, said);

    function make(id, mid, step) {
      const part = segment(items.get(id), segments), minus = svg('g', { class: 'minus' });
      part.node.dataset.id = id;
      part.node.setAttribute('role', 'option');
      part.node.setAttribute('aria-label', items.get(id).label);
      part.outline = svg('path', { class: 'outline', 'fill-rule': 'evenodd' });
      part.face.after(part.outline);
      svg('circle', { r: 12 }, minus);
      svg('path', { d: 'M-5 0H5' }, minus);
      minus.onclick = () => toggle(id);
      part.node.append(minus);
      return Object.assign(part, { minus, now: { mid, step, size: 0.7, seen: 0 }, speed: { mid: 0, step: 0, size: 0, seen: 0 } });
    }

    function turn() {
      page = (page + 1) % pages();
      setHot(null);
      lay();
    }

    function leave({ node }, way) {
      delete node.dataset.id;
      if (!way || reducedMotion()) { node.remove(); return; }
      node.animate({ opacity: 0, rotate: `${-TURN * way}deg`, scale: 0.84 }, { duration: 200, easing: 'cubic-bezier(.4, 0, .7, .2)', fill: 'forwards' }).onfinish = () => node.remove();
    }

    function lay(wanted = document.activeElement?.dataset.id) {
      page = Math.min(page, pages() - 1);
      const list = shown(), step = 360 / list.length, stop = list.includes(wanted) ? wanted : list[0], way = Math.sign(page - drawn);
      drawn = page;
      for (const [id, part] of parts) if (!list.includes(id)) { parts.delete(id); leave(part, way); }
      list.forEach((id, i) => {
        const mid = i * step - 90;
        if (!parts.has(id)) parts.set(id, make(id, mid + way * TURN, step));
        const part = parts.get(id), nearest = mid + 360 * Math.round((part.now.mid - mid) / 360);
        part.to = { mid: nearest, step, size: 1, seen: 1 };
        part.node.classList.toggle('gap', id === gap);
        part.node.setAttribute('tabindex', id === stop ? 0 : -1);
        part.node.setAttribute('aria-posinset', page * MOST + i + 1);
        part.node.setAttribute('aria-setsize', on.length);
      });
      dots.hidden = pages() < 2;
      dots.setAttribute('aria-label', `Page ${page + 1} of ${pages()}`);
      if (dots.children.length !== pages()) dots.replaceChildren(...Array.from({ length: pages() }, () => el('i')));
      [...dots.children].forEach((dot, i) => dot.classList.toggle('at', i === page));
      tray.draw(off.map((id) => items.get(id)));
      tray.hold(gap);
      if (reducedMotion()) rest();
      else if (!frame) { last = performance.now(); frame = requestAnimationFrame(run); }
    }

    function rest() {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const part of parts.values()) { part.now = { ...part.to }; part.speed = { mid: 0, step: 0, size: 0, seen: 0 }; draw(part); }
    }

    function run(time) {
      let moving = false;
      const since = Math.min(Math.max(time - last, 0) / 1000, 0.048), ticks = Math.ceil(since / TICK), tick = since / ticks;
      last = time;
      for (const { now, to, speed } of parts.values()) for (const key of Object.keys(to)) {
        for (let i = 0; i < ticks; i++) {
          speed[key] += ((to[key] - now[key]) * PULL - speed[key] * BRAKE) * tick;
          now[key] += speed[key] * tick;
        }
        moving ||= Math.abs(to[key] - now[key]) > 0.01 || Math.abs(speed[key]) > 0.05;
      }
      if (!moving) { rest(); return; }
      parts.forEach(draw);
      frame = requestAnimationFrame(run);
    }

    function draw(part) {
      const { mid, step, size, seen } = part.now, [x, y] = pt(R_OUT - 3, mid);
      place(part, mid, step);
      part.outline.setAttribute('d', part.face.getAttribute('d'));
      part.minus.setAttribute('transform', `translate(${x} ${y})`);
      part.node.style.scale = size;
      part.node.style.opacity = Math.min(Math.max(seen, 0), 1);
    }

    function setHot(id) {
      if (id === hot) return;
      parts.get(hot)?.node.classList.remove('hot');
      hot = id;
      parts.get(hot)?.node.classList.add('hot');
      if (hot) name.textContent = items.get(hot).words ?? items.get(hot).label;
      wheel.classList.toggle('named', !!hot);
    }

    function spot(id) {
      if (off.includes(id)) return tray.spot(id);
      const box = wheel.getBoundingClientRect(), [x, y] = pt((R_OUT + R_IN) / 2, parts.get(id).to.mid);
      return { x: box.left + (x - VIEW_FROM) * box.width / VIEW_SIZE, y: box.top + (y - VIEW_FROM) * box.width / VIEW_SIZE };
    }

    const without = (ids, id) => ids.filter((one) => one !== id);
    function shake(id) {
      if (!reducedMotion()) parts.get(id).words.animate([{ translate: '0' }, { translate: '-5px' }, { translate: '5px' }, { translate: '-3px' }, { translate: '0' }], { duration: 320 });
    }
    function done(id) {
      const { label } = items.get(id);
      said.textContent = on.includes(id) ? `${label}, place ${on.indexOf(id) + 1} of ${on.length}` : `${label} hidden`;
      changed({ on, off });
    }
    const focus = (id) => { if (off.includes(id)) tray.focus(id); else parts.get(id).node.focus(); };
    function land(id, how, refused) {
      const landed = () => {
        if (gap !== id) return;
        gap = null;
        lay();
        if (refused) shake(id);
        if (document.activeElement === document.body) focus(id);
      };
      gap = id;
      if (on.includes(id)) page = pageOf(id);
      lay();
      fly(items.get(id), { ...how, to: spot(id), landed });
    }

    function toggle(id) {
      if (on.length === 1 && on[0] === id) { shake(id); return; }
      const from = spot(id);
      setHot(null);
      if (on.includes(id)) { on = without(on, id); off = [...off, id]; } else { off = without(off, id); on = [...on, id]; }
      land(id, { from });
      done(id);
    }

    function stopTurning() {
      clearTimeout(turning);
      turning = 0;
    }
    function overDots({ x, y }) {
      const { left, right, top, bottom } = dots.getBoundingClientRect();
      return !dots.hidden && x > left - 14 && x < right + 14 && y > top - 8 && y < bottom + 14;
    }

    function press(e, id) {
      if (id === gap) return;
      const before = on, rest = without(on, id);
      let at = 0;
      carry(e, items.get(id), {
        begun() { setHot(null); gap = id; carried = true; lay(); },
        moved(point) {
          const first = page * MOST, over = overDots(point);
          dots.classList.toggle('near', over);
          if (over) { turning ||= setTimeout(() => { turning = 0; turn(); }, TURNS_AFTER); return; }
          stopTurning();
          at = segmentAt(wheel, point, Math.min(MOST, rest.length + 1 - first), CARRIED);
          tray.el.classList.toggle('near', at < 0 && rest.length > 0);
          const next = at < 0 ? rest : rest.toSpliced(first + at, 0, id);
          if (!next.length || next.join() === on.join()) return;
          on = next;
          lay();
        },
        ended(chip, dropped) {
          stopTurning();
          dots.classList.remove('near');
          tray.el.classList.remove('near');
          if (!chip) { if (dropped && off.includes(id)) toggle(id); return; }
          carried = false;
          if (!dropped) on = before;
          off = on.includes(id) ? without(off, id) : [...without(off, id), id];
          land(id, { chip }, dropped && at < 0 && !rest.length);
          if (dropped && on.join() !== before.join()) done(id);
        },
      });
    }

    wheel.onpointermove = (e) => { if (!gap) setHot(shown()[segmentAt(wheel, { x: e.clientX, y: e.clientY }, shown().length, POINTED)] ?? null); };
    wheel.onpointerleave = () => setHot(wheel.querySelector('.seg:focus-visible')?.dataset.id ?? null);
    wheel.onpointerdown = (e) => {
      const id = e.target.closest('.seg')?.dataset.id;
      if (id && e.button === 0 && !e.target.closest('.minus')) press(e, id);
    };
    wheel.addEventListener('focusin', ({ target }) => { if (target.matches(':focus-visible')) setHot(target.dataset.id); });
    wheel.addEventListener('focusout', ({ target }) => { if (target.dataset.id === hot) setHot(null); });
    function goTo(id) {
      page = pageOf(id);
      lay(id);
      focus(id);
    }
    wheel.onkeydown = (e) => {
      const { id } = e.target.dataset, at = on.indexOf(id), hides = ['Delete', 'Backspace'].includes(e.key);
      if (at < 0 || e.altKey || !(hides || e.key in STEP)) return;
      const to = (at + STEP[e.key] + on.length) % on.length;
      e.preventDefault();
      if (hides) {
        toggle(id);
        focus(on[Math.min(at, on.length - 1)]);
      } else if (e.ctrlKey) {
        on = without(on, id).toSpliced(to, 0, id);
        goTo(id);
        done(id);
      } else goTo(on[to]);
    };

    return {
      box, aside, wheel,
      show(next, title, file) {
        const ids = (list) => list.map(({ id }) => id), first = !parts.size, other = title !== wheel.getAttribute('aria-label');
        if (carried || (!first && !other && ids(next.on).join() === on.join() && ids(next.off).join() === off.join())) return;
        if (other) {
          setHot(null);
          page = drawn = 0;
          wheel.setAttribute('aria-label', title);
          if (file) { middle.replaceChildren(); window.pomeloIcons.draw(svg, svg('g', { class: 'picon' }, middle), file, CX, CY + 16); }
        }
        for (const item of [...next.on, ...next.off]) items.set(item.id, item);
        [on, off] = [ids(next.on), ids(next.off)];
        gap = null;
        lay();
        if (first) rest();
      },
      arrive(from) {
        if (reducedMotion()) return;
        const to = wheel.getBoundingClientRect(), by = VIEW_SIZE / to.width;
        const x = (from.left + from.width / 2 - to.left - to.width / 2) * by, y = (from.top + from.height / 2 - to.top - to.height / 2) * by;
        middle.firstElementChild.animate([{ translate: `${x}px ${y}px`, scale: 0.68 }, { translate: `${x * 0.5}px ${y * 0.72}px`, scale: 1.12, offset: 0.45 }, { translate: '0 0', scale: 1 }], { duration: 460, easing: 'cubic-bezier(.3, .7, .2, 1)' });
      },
    };
  }

  window.pomeloRing = { create, small, segmentAt };
})();
