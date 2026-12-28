// SPDX-License-Identifier: AGPL-3.0-or-later
// Where a picture stands in its well: a scale and the place of its top left corner, in the pixels of the canvas. Only sums. A classic script that
// adds window.forensicsPlacing.
(() => {
  // The room kept free round the picture, and how much of it stays in the well however far it is dragged.
  const AIR = 28, EDGE = 80;
  // Between two pictures of a grid. A place has half of it beside its picture.
  const GAP = 16;

  // size: { width, height } of the picture. room: { w, h } of the well with d, the pixels of the screen for one of the page, and foot, what is
  // kept free under the picture. side: what is kept free beside it.
  function fit({ width, height }, { w, h, d, foot, side = AIR }) {
    const scale = Math.max(.001, Math.min(1, (w - 2 * side * d) / width, (h - (AIR + foot) * d) / height));
    return { scale, x: (w - width * scale) / 2, y: AIR * d + (h - (AIR + foot) * d - height * scale) / 2 };
  }

  // whole: beside others, where it has only a part of the well, all of it stays there, or it fills that part when it is larger.
  function held({ scale, x, y }, { width, height }, { w, h, d, foot, side = AIR, whole }) {
    const keep = (at, size, room, before, after) => {
      const [one, other] = whole ? [before * d, room - after * d - size] : [EDGE * d - size, room - EDGE * d];
      return Math.min(Math.max(one, other), Math.max(Math.min(one, other), at));
    };
    return { scale, x: keep(x, width * scale, w, side, side), y: keep(y, height * scale, h, AIR, foot) };
  }

  // The pixels of the picture that are in the well.
  function inWell({ scale, x, y }, { width, height }, { w, h }) {
    const left = Math.max(0, Math.floor(-x / scale)), top = Math.max(0, Math.floor(-y / scale));
    return { x: left, y: top, w: Math.min(width, Math.ceil((w - x) / scale)) - left, h: Math.min(height, Math.ceil((h - y) / scale)) - top };
  }

  // The same place for a picture of another size, in a well of the same size: as many times larger than when it fits, about the same point.
  function relative(view, size, room) {
    const whole = fit(size, room), [x, y] = [whole.x + size.width * whole.scale / 2, whole.y + size.height * whole.scale / 2];
    return { zoom: view.scale / whole.scale, across: (x - view.x) / (size.width * view.scale), down: (y - view.y) / (size.height * view.scale) };
  }
  function placed({ zoom, across, down }, size, room) {
    const whole = fit(size, room), scale = whole.scale * zoom;
    return { scale, x: whole.x + size.width * (whole.scale / 2 - across * scale), y: whole.y + size.height * (whole.scale / 2 - down * scale) };
  }

  // The places of pictures in a room of w x h, in as many columns as make them largest. ratios: the width of each for a height of 1.
  function grid(ratios, w, h) {
    const n = ratios.length, inside = w - GAP;
    let best = { area: -1 };
    for (let across = Math.min(2, n); across <= n; across++) {
      const width = inside / across, height = h / Math.ceil(n / across), wide = Math.max(1, width - GAP), high = Math.max(1, height - AIR - GAP / 2);
      const area = ratios.reduce((sum, ratio) => sum + Math.min(wide, high * ratio) ** 2 / ratio, 0);
      if (area > best.area) best = { area, across, width, height };
    }
    const { across, width, height } = best;
    return ratios.map((_, i) => {
      const row = Math.floor(i / across), empty = across - Math.min(across, n - row * across);
      return { left: GAP * 3 / 4 + (i % across + empty / 2) * width, top: row * height, width: width - GAP / 2, height: height - GAP / 2 };
    });
  }

  const covers = (area, { x, y, w, h }) => area.x <= x && area.y <= y && area.x + area.w >= x + w && area.y + area.h >= y + h;

  window.forensicsPlacing = { fit, held, inWell, relative, placed, grid, covers, IN_GRID: { foot: 0, side: GAP / 4 } };
})();
