// SPDX-License-Identifier: AGPL-3.0-or-later
// How a collage gets from one arrangement to the next: each picture moves, turns and changes shape on its way, new ones come up and those taken out fade. A classic script that
// adds window.editorCollageMotion.
(() => {
  const { MOST, PAGES, hasPage, placesOf } = window.editorCollageModel;
  const { fruit, resized } = window.editorCollageShapes;
  const LONG = 1280;
  const MOVE_MS = 460;
  const FRAME_MS = 34;
  const SMALLER = 0.9;

  const ease = (t) => 1 - (1 - t ** 1.3) ** 4;
  const EASING = `linear(${Array.from({ length: 33 }, (_, i) => ease(i / 32).toFixed(4)).join()})`;
  const mix = (a, b, t) => a + (b - a) * t;
  const mixed = (a, b, t) => Object.fromEntries(Object.keys(b).map((key) => [key, typeof b[key] === 'number' ? mix(a[key], b[key], t) : b[key]]));

  function sceneOf(collage, coming, across = LONG * 0.9) {
    const { cells, due = 0, page, long } = collage, full = hasPage(collage), ratio = full ? PAGES[page] : 1, size = ratio > 1 ? [LONG, LONG / ratio] : [LONG * ratio, LONG];
    const places = full ? placesOf(collage, size, cells.length + Math.max(coming, due)) : fruit(MOST, size, across);
    return { size, long, page: full ? 1 : 0, items: places.map((place, i) => ({ cell: cells[i] ?? null, place, alpha: 1 })) };
  }

  function walked({ points, w, h }) {
    const shares = points.map(([x, y]) => [x / w, y / h]), first = shares.reduce((best, [x, y], i) => (x + y < shares[best][0] + shares[best][1] ? i : best), 0);
    const round = [...shares.slice(first), ...shares.slice(0, first + 1)], along = [0];
    for (let i = 1; i < round.length; i++) along.push(along[i - 1] + Math.hypot(round[i][0] - round[i - 1][0], round[i][1] - round[i - 1][1]));
    return { round, along: along.map((v) => v / along.at(-1)) };
  }
  function matched(...places) {
    const walks = places.map(walked), stops = [...new Set(walks.flatMap(({ along }) => along))].sort((a, b) => a - b).slice(0, -1);
    return walks.map(({ round, along }, n) => {
      let i = 0;
      return stops.map((stop) => {
        while (along[i + 1] <= stop) i++;
        const t = (stop - along[i]) / (along[i + 1] - along[i]);
        return [mix(round[i][0], round[i + 1][0], t) * places[n].w, mix(round[i][1], round[i + 1][1], t) * places[n].h];
      });
    });
  }

  function between(from, to) {
    const left = new Set(from.items), pairs = to.items.map((item, i) => {
      const at = from.items[i], was = item.cell && from.items.find(({ cell }) => cell?.id === item.cell.id), free = at && !at.cell ? at : null;
      const source = was || free;
      left.delete(source);
      const start = source || { place: resized(item.place, at ? 1 : SMALLER), alpha: 0 };
      return { from: { ...start, cell: was?.cell ?? item.cell, alpha: was || !item.cell ? start.alpha : 0 }, to: item };
    });
    for (const item of left) {
      const under = item.cell && to.items[from.items.indexOf(item)]?.cell && to.items.length === from.items.length;
      pairs.push({ from: item, to: under ? item : { ...item, place: resized(item.place, SMALLER), alpha: 0 } });
    }
    const outlines = pairs.map(({ from: a, to: b }) => matched(a.place, b.place));
    return (t) => ({
      size: from.size.map((side, i) => mix(side, to.size[i], t)), long: mix(from.long, to.long, t), page: mix(from.page, to.page, t), lead: from.lead, going: to.items.length,
      items: pairs.map(({ from: a, to: b }, i) => ({
        cell: b.cell && mixed(a.cell, b.cell, t), alpha: mix(a.alpha, b.alpha, t),
        place: { ...mixed(a.place, b.place, t), points: outlines[i][1].map(([x, y], n) => [mix(outlines[i][0][n][0], x, t), mix(outlines[i][0][n][1], y, t)]) },
      })),
    });
  }

  const keyOf = ({ items, size }) => JSON.stringify([size, items.map(({ cell, place: { x, y, w, h, turn } }) => [cell?.id, x, y, w, h, turn])]);
  const moves = (from, to) => keyOf(from) !== keyOf(to);

  function run(from, to, show) {
    const at = between(from, to), began = performance.now();
    let id = 0, last = began, spent = 0, slowest = 0, arrive;
    const done = new Promise((resolve) => { arrive = resolve; });
    function stop() {
      cancelAnimationFrame(id);
      window.editorApi.took('collage moved', performance.now() - began, to.items.length, slowest);
      arrive();
    }
    const end = () => { stop(); show(to); };
    function step(now) {
      slowest = Math.max(slowest, now - last);
      spent += Math.min(Math.max(0, now - last), FRAME_MS);
      last = now;
      const t = spent / MOVE_MS;
      if (t >= 1) { end(); return; }
      show(at(ease(t)));
      id = requestAnimationFrame(step);
    }
    show(at(0));
    id = requestAnimationFrame(step);
    return { done, stop, end };
  }

  window.editorCollageMotion = { LONG, MOVE_MS, EASING, sceneOf, between, moves, run };
})();
