// SPDX-License-Identifier: AGPL-3.0-or-later
// The pages of a wheel that is edited, each a small wheel with as many segments as the page has.
(() => {
  const { el } = window.pomeloUi;
  const { MOST, svg, segmentPath, ringPath } = window.pomeloWheelShapes;
  const REACH = 8;

  function picture(segments) {
    const wheel = svg('svg', { viewBox: '40 40 320 320', 'aria-hidden': 'true' }), step = 360 / segments;
    for (let i = 0; i < segments; i++) svg('path', { d: segments > 1 ? segmentPath(i * step - 90, step) : ringPath(), 'fill-rule': 'evenodd' }, wheel);
    return wheel;
  }

  function create(turnTo) {
    const box = el('div', 'wheelpages');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Pages');

    function make(_, page) {
      const button = el('button');
      button.type = 'button';
      button.onclick = () => turnTo(page);
      return button;
    }

    return {
      el: box,
      draw(total, page) {
        const pages = Math.ceil(total / MOST);
        box.hidden = pages < 2;
        if (box.children.length !== pages) box.replaceChildren(...Array.from({ length: pages }, make));
        [...box.children].forEach((button, i) => {
          const segments = String(Math.min(MOST, total - i * MOST));
          button.setAttribute('aria-label', `Page ${i + 1} of ${pages}`);
          button.setAttribute('aria-current', String(i === page));
          if (button.dataset.segments === segments) return;
          button.dataset.segments = segments;
          button.replaceChildren(picture(Number(segments)));
        });
      },
      at({ x, y }) {
        if (box.hidden) return -1;
        return [...box.children].findIndex((button) => {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          return x > left - REACH && x < right + REACH && y > top - REACH && y < bottom + REACH;
        });
      },
      near: (page) => [...box.children].forEach((button, i) => button.classList.toggle('near', i === page)),
    };
  }

  window.pomeloWheelPages = { create };
})();
