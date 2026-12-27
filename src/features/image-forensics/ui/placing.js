// SPDX-License-Identifier: AGPL-3.0-or-later
// Where a picture stands in its well: a scale and the place of its top left corner, in the pixels of the canvas. Only sums. A classic script that
// adds window.forensicsPlacing.
(() => {
  // The room kept free round the picture, and how much of it stays in the well however far it is dragged.
  const AIR = 28, EDGE = 80;

  // size: { width, height } of the picture. room: { w, h } of the well with d, the pixels of the screen for one of the page, and foot, what is
  // kept free under the picture.
  function fit({ width, height }, { w, h, d, foot }) {
    const scale = Math.max(.001, Math.min(1, (w - 2 * AIR * d) / width, (h - (AIR + foot) * d) / height));
    return { scale, x: (w - width * scale) / 2, y: AIR * d + (h - (AIR + foot) * d - height * scale) / 2 };
  }

  function held({ scale, x, y }, { width, height }, { w, h, d }) {
    const keep = (at, size, room) => Math.min(room - EDGE * d, Math.max(EDGE * d - size, at));
    return { scale, x: keep(x, width * scale, w), y: keep(y, height * scale, h) };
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

  const covers = (area, { x, y, w, h }) => area.x <= x && area.y <= y && area.x + area.w >= x + w && area.y + area.h >= y + h;

  window.forensicsPlacing = { fit, held, inWell, relative, placed, covers };
})();
