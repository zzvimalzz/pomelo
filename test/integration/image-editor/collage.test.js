// SPDX-License-Identifier: AGPL-3.0-or-later
// A collage as the page paints it: every layout against its formula, the smaller size against the full one, corners, a zoomed cell, redactions, what a save,
// an undo and a quick second change get, and the parts of its pictures that are read from their files.
//   npx electron test/integration/image-editor/collage.test.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');
const { readImage } = require('../../../src/features/conversion');

app.on('window-all-closed', () => {});
const off = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-editor', 'ui');

app.whenReady().then(async () => {
  console.log('a part of a picture');
  const turned = path.join(dir('collage'), 'turned.png');
  const ramp = Buffer.alloc(300 * 200 * 3);
  for (let y = 0, i = 0; y < 200; y++) for (let x = 0; x < 300; x++, i += 3) ramp.set([Math.round(x * 255 / 299), Math.round(y * 255 / 199), 60], i);
  const wrong = [];
  for (const orientation of [1, 2, 3, 6, 8]) {
    await sharp(ramp, { raw: { width: 300, height: 200, channels: 3 } }).withMetadata({ orientation }).png().toFile(turned);
    const whole = await readImage(turned, { maxEdge: 1000 });
    for (const part of [{ most: 15000 }, { k: 0.5, x: 40, y: 60, w: 100, h: 80 }, { k: 3, x: -20, y: 150, w: 90, h: 900 }]) {
      const { data, width, height, cut } = await readImage(turned, { maxEdge: 1000, part }), { of } = cut;
      let most = 0;
      for (const [u, v] of [[0.1, 0.1], [0.5, 0.4], [0.9, 0.8]]) {
        const x = Math.floor(u * width), y = Math.floor(v * height), at = [of.x + (x + 0.5) * of.w / width, of.y + (y + 0.5) * of.h / height].map(Math.floor);
        for (let c = 0; c < 4; c++) most = Math.max(most, Math.abs(data[(y * width + x) * 4 + c] - whole.data[(at[1] * whole.width + at[0]) * 4 + c]));
      }
      const inside = of.x >= 0 && of.y >= 0 && of.x + of.w <= whole.width + 0.01 && of.y + of.h <= whole.height + 0.01;
      if (most > 4 || !inside || cut.width !== whole.width || cut.height !== whole.height || (part.most && width * height > part.most * 1.02)) wrong.push([orientation, part, most, width, height, cut]);
    }
  }
  expect('it shows what it says, whichever way the camera was held', wrong.length === 0, JSON.stringify(wrong.slice(0, 3)));

  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('about:blank');
  const page = (code) => win.webContents.executeJavaScript(code);
  await page('window.renewed = 0; window.logged = []; window.editorView = { renew: () => { renewed++; } }; window.editorApi = { took: (...told) => logged.push(told) }; 0');
  for (const file of ['geometry', 'backdrop-model', 'model', 'curves', 'backdrop-draw', 'shaders', 'programs', 'outline', 'collage-shapes', 'collage-layouts', 'collage-model', 'burn', 'mask', 'pomelo-emoji', 'shapes', 'marks', 'render', 'collage-motion', 'collage-frames', 'collage-patterns', 'collage-paint']) await page(`${fs.readFileSync(path.join(ui, `${file}.js`), 'utf8')};0`);
  await page(`
    const M = window.editorModel, C = window.editorCollageModel, P = window.editorCollagePaint;
    const plain = (width, height, colour) => { const pixels = new Uint8Array(width * height * 4); for (let i = 0; i < pixels.length; i += 4) pixels.set([...colour, 255], i); return { width, height, pixels }; };
    const ramp = (width, height) => { const pixels = new Uint8Array(width * height * 4); for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) pixels.set([Math.round(255 * x / (width - 1)), Math.round(255 * y / (height - 1)), 60, 255], i); return { width, height, pixels }; };
    const INKS = Array.from({ length: 9 }, (_, i) => [20 + i * 25, 240 - i * 25, (i * 90) % 256]);
    async function open(pictures, change = {}) {
      const sources = new Map(), collage = { ...C.start(pictures.map(({ width, height }, i) => ({ id: 'p' + i, width, height }))), ...change };
      for (const [i, picture] of pictures.entries()) sources.set('p' + i, await P.prepare(picture));
      const history = M.createHistory(collage), tab = { sources, history, edit: history.current(), found: {}, mask: null, known: new Map() };
      P.follow(tab, true);
      // The canvas of a draft is used again for the next one.
      const { width, height, pixels: small } = tab.draft;
      return Object.assign(tab, { first: { width, height, pixels: small } });
    }
    const set = (tab, change, settled = true) => { tab.edit = C.arranged(tab.edit, { ...tab.edit.collage, ...change }); P.follow(tab, settled); };
    const at = ({ width, pixels }, x, y) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    const off = ${off};
    0;`);

  console.log('every layout');
  const layouts = await page(`(async () => {
    const wrong = [];
    for (const [n, all] of Object.entries(C.LAYOUTS)) for (const [i, boxes] of all.entries()) {
      const tab = await open(INKS.slice(0, n).map((ink) => plain(400, 300, ink)), { layout: i, boxes, corners: 0, colour: '#0a141e' }), { draft } = tab;
      await tab.painting;
      const size = [tab.width, tab.height], k = draft.width / tab.width;
      C.placesOf(tab.edit.collage, size).forEach((r, c) => {
        for (const [x, y] of [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + r.h - 2], [r.x + (r.w >> 1), r.y + (r.h >> 1)]]) if (off(at(tab, x, y), [...INKS[c], 255]) > 1) wrong.push([n, i, c, 'full', at(tab, x, y)]);
        const middle = [(r.x + r.w / 2) * k, (r.y + r.h / 2) * k].map(Math.floor);
        if (off(at(draft, ...middle), [...INKS[c], 255]) > 1) wrong.push([n, i, c, 'draft', at(draft, ...middle)]);
        if (off(at(tab, r.x - 2, r.y + 5), [10, 20, 30, 255]) || off(at(tab, r.x + 5, r.y - 2), [10, 20, 30, 255])) wrong.push([n, i, c, 'gap']);
      });
      P.forget(tab);
    }
    return wrong;
  })()`);
  expect('each picture is in its cell with the page colour round it, from two to nine, at once and in full', layouts.length === 0, JSON.stringify(layouts.slice(0, 6)));

  const kinds = await page(`(async () => {
    const wrong = [];
    await Promise.all(Object.keys(C.KINDS).flatMap((kind) => [2, 5, 9].map(async (n) => {
      const tab = await open(INKS.slice(0, n).map((ink) => plain(400, 300, ink)), { layout: kind, boxes: null, colour: '#0a141e', long: 900 }), draft = tab.first;
      await tab.painting;
      const size = [tab.width, tab.height], k = draft.width / tab.width, places = C.placesOf(tab.edit.collage, size);
      places.forEach(({ x, y, w, h, paper }, c) => {
        const middle = [x + w / 2, y + h / 2];
        // The cards of a fan lie over each other.
        if (kind === 'fan' && c < n - 1) return;
        if (off(at(tab, ...middle.map(Math.floor)), [...INKS[c], 255]) > 1) wrong.push([kind, n, c, 'full', at(tab, ...middle.map(Math.floor))]);
        if (off(at(draft, ...middle.map((v) => Math.floor(v * k))), [...INKS[c], 255]) > 1) wrong.push([kind, n, c, 'draft']);
        if (paper && off(at(tab, Math.floor(middle[0]), Math.floor(y + h + paper * 1.6)), [255, 255, 255, 255]) > 6) wrong.push([kind, n, c, 'paper', at(tab, Math.floor(middle[0]), Math.floor(y + h + paper * 1.6))]);
      });
      if (off(at(tab, 2, 2), [10, 20, 30, 255]) || !tab.pixels.every((v, i) => i % 4 !== 3 || v === 255)) wrong.push([kind, n, 'page']);
      P.forget(tab);
    })));
    return wrong;
  })()`);
  expect('so is each in a layout of shapes, and on the paper of a print', kinds.length === 0, JSON.stringify(kinds.slice(0, 6)));

  console.log('frames and pages');
  const framed = await page(`(async () => {
    const own = new OffscreenCanvas(60, 40), ink = own.getContext('2d'), wrong = [], F = window.editorCollageFrames, T = window.editorCollagePatterns;
    ink.fillStyle = '#00ff00';
    ink.fillRect(0, 0, 60, 6);
    window.editorBackdropDraw.pictures.set('mine', own);
    const smooth = ({ width, height, pixels }, k) => { const out = []; for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) { const sum = [0, 0, 0]; let n = 0; for (let v = Math.floor(y * height / 6); v < Math.floor((y + 1) * height / 6); v += k) for (let u = Math.floor(x * width / 9); u < Math.floor((x + 1) * width / 9); u += k) { const i = (v * width + u) * 4; for (let c = 0; c < 3; c++) sum[c] += pixels[i + c]; n++; } out.push(...sum.map((all) => all / n)); } return out; };
    const alike = (told, tab, draft) => { const far = Math.max(...smooth(draft, 1).map((v, i) => Math.abs(v - smooth(tab, 2)[i]))); if (far > 7) wrong.push([...told, 'draft', far]); if (!tab.pixels.every((v, i) => i % 4 !== 3 || v === 255)) wrong.push([...told, 'holes']); };
    const inks = INKS.slice(0, 3).map((colour) => plain(400, 300, colour));
    await Promise.all(F.NAMES.flatMap((frame) => [0, 'prints', 'puzzle', 'fan'].map(async (kind) => {
      const tab = await open(inks, { layout: kind, boxes: kind === 0 ? C.LAYOUTS[3][0] : null, frame, tint: '#fffc00', width: 20, ownFrame: 'mine', long: 900 }), draft = tab.first;
      await tab.painting;
      const places = C.placesOf(tab.edit.collage, [tab.width, tab.height]), last = places.at(-1), middle = [last.x + last.w / 2, last.y + last.h / 2].map(Math.floor);
      if (off(at(tab, ...middle), [...INKS[2], 255]) > 1) wrong.push([frame, kind, 'picture', at(tab, ...middle)]);
      if (kind === 0) {
        const [first] = places, edge = at(tab, first.x + Math.floor(first.w / 2), first.y + 10).slice(0, 3), bare = off(edge, INKS[0]) <= 1;
        if (bare !== ['none', 'lifted', 'doodle'].includes(frame) && frame !== 'doodle') wrong.push([frame, 'edge', edge]);
        if (F.tinted(frame) && frame !== 'tape' && off(edge, [255, 252, 0]) > 3) wrong.push([frame, 'tint', edge]);
        if (frame === 'own' && off(edge, [0, 255, 0]) > 3) wrong.push([frame, 'own', edge]);
      }
      alike([frame, kind], tab, draft);
      P.forget(tab);
    })));
    await Promise.all(T.NAMES.map(async (pattern) => {
      const tab = await open(inks, { gap: 40, pattern, colour: '#ffe5bf', ownPage: 'mine', long: 900 }), draft = tab.first;
      await tab.painting;
      const plainPage = C.placesOf(tab.edit.collage, [tab.width, tab.height])[0].x, row = Array.from({ length: tab.width }, (_, x) => at(tab, x, plainPage >> 1).join());
      if ((new Set(row).size === 1) !== ['plain', 'own'].includes(pattern)) wrong.push([pattern, 'row', new Set(row).size]);
      if (pattern === 'own' && row[5] !== '0,255,0,255') wrong.push([pattern, row[5]]);
      alike([pattern], tab, draft);
      P.forget(tab);
    }));
    return wrong;
  })()`);
  expect('every frame leaves its picture in sight, in the colour that was chosen, and looks the same at once and in full; so does every page', framed.length === 0, JSON.stringify(framed.slice(0, 8)));

  console.log('the part that is seen');
  const parts = await page(`(async () => {
    const pictures = [ramp(1200, 800), ramp(800, 1200)], tab = await open(pictures, { gap: 0, corners: 0, cells: [{ id: 'p0', x: 0.2, y: 0.5, zoom: 1 }, { id: 'p1', x: 0.7, y: 0.4, zoom: 2.5 }] });
    await tab.painting;
    let most = 0;
    C.placesOf(tab.edit.collage, [tab.width, tab.height]).forEach((r, c) => {
      const seen = C.seenIn(tab.edit.collage.cells[c], r, pictures[c]);
      for (const u of [0.05, 0.3, 0.5, 0.8, 0.95]) for (const v of [0.05, 0.4, 0.9]) {
        const got = at(tab, Math.floor(r.x + u * r.w), Math.floor(r.y + v * r.h)), want = [255 * (seen.x + u * seen.w) / pictures[c].width, 255 * (seen.y + v * seen.h) / pictures[c].height, 60, 255];
        most = Math.max(most, off(got, want));
      }
    });
    return { most, size: [tab.width, tab.height] };
  })()`);
  expect('a moved and a zoomed cell show the part of the picture they say', parts.most <= 2.5, JSON.stringify(parts));

  const corners = await page(`(async () => {
    const tab = await open([plain(900, 900, [200, 30, 30]), plain(900, 900, [30, 30, 200])], { corners: 100, gap: 20, colour: '#ffffff' });
    await tab.painting;
    const [r] = C.placesOf(tab.edit.collage, [tab.width, tab.height]);
    return { corner: at(tab, r.x + 2, r.y + 2), side: at(tab, r.x + 1, r.y + (r.h >> 1)), opaque: tab.pixels.every((v, i) => i % 4 !== 3 || v === 255) };
  })()`);
  expect('round corners show the page, and nothing is see-through', corners.corner.join() === '255,255,255,255' && off(corners.side, [200, 30, 30, 255]) <= 2 && corners.opaque, JSON.stringify(corners));

  console.log('while it is being changed');
  const change = await page(`(async () => {
    const tab = await open([plain(900, 600, [200, 30, 30]), plain(900, 600, [30, 30, 200])]);
    const first = { draft: !!tab.draft, pixels: !!tab.pixels };
    await tab.painting;
    const done = { draft: !!tab.draft, pixels: tab.pixels?.length === tab.width * tab.height * 4 }, start = tab.edit;
    set(tab, { gap: 40 }, false);
    const moving = { draft: !!tab.draft, pixels: !!tab.pixels };
    tab.edit = start;
    P.follow(tab, false);
    const back = { draft: !!tab.draft };
    logged.length = 0;
    tab.found.plain = { lines: 'of the first' };
    tab.mask = { of: 'the first' };
    set(tab, { gap: 10 });
    const early = tab.painting;
    const lost = [Object.keys(tab.found).length, tab.mask];
    set(tab, { gap: 0, corners: 0, page: '1:1' });
    await early;
    const last = { size: [tab.width, tab.height], pixels: tab.pixels?.length, corner: at(tab, 0, 0), painted: logged.filter(([what]) => what === 'collage painted').length };
    tab.edit = start;
    P.follow(tab, true);
    return { first, done, moving, back, lost, last, found: tab.found.plain?.lines, mask: tab.mask?.of };
  })()`);
  expect('it is there at once in a smaller size, and then in full', change.first.draft && !change.first.pixels && !change.done.draft && change.done.pixels, JSON.stringify(change));
  expect('a drag shows the smaller size and keeps the pixels until it is let go; back where it began they are shown again', change.moving.draft && change.moving.pixels && !change.back.draft);
  expect('who waits for one that was changed again gets the newest, and only that was painted', change.last.size.join() === '1800,1800' && change.last.pixels === 1800 * 1800 * 4 && off(change.last.corner, [200, 30, 30, 255]) <= 1 && change.last.painted === 1, JSON.stringify(change.last));
  expect('what was found in the picture goes with it, and is there again after undo', change.lost[0] === 0 && change.lost[1] === null && change.found === 'of the first' && change.mask === 'the first', JSON.stringify(change));

  console.log('pictures that are held smaller than they are');
  const read = await page(`(async () => {
    const whole = [ramp(1600, 1200), ramp(1600, 1200)], asked = [], gone = { now: false };
    const all = { x: 0, y: 0, w: 1600, h: 1200 }, tab = { found: {}, mask: null, known: new Map(), sources: new Map() }, collage = { ...C.start(whole.map(({ width, height }, i) => ({ id: 'p' + i, width, height }))), gap: 0, corners: 0, long: 900 };
    for (const [i, picture] of whole.entries()) tab.sources.set('p' + i, await P.prepare(picture, { held: await P.takeFrom(picture, all, 0.25), quick: true, cut: async (box, k) => { asked.push({ i, k }); return gone.now ? null : P.takeFrom(picture, box, k); } }));
    const history = M.createHistory(collage);
    tab.edit = history.current();
    P.follow(tab, true);
    await tab.painting;
    const wrong = (pixels) => {
      const picture = pixels ? { width: tab.width, height: tab.height, pixels } : tab.draft ?? tab;
      let most = 0;
      C.placesOf(tab.edit.collage, [picture.width, picture.height]).forEach((r, c) => {
        const seen = C.seenIn(tab.edit.collage.cells[c], r, whole[c]);
        for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) most = Math.max(most, off(at(picture, Math.floor(r.x + u * r.w), Math.floor(r.y + v * r.h)), [255 * (seen.x + u * seen.w) / 1600, 255 * (seen.y + v * seen.h) / 1200, 60, 255]));
      });
      return most;
    };
    const first = { asked: asked.length, wrong: wrong() };
    set(tab, { gap: 2 });
    await tab.painting;
    const again = asked.length;
    const [a, b] = tab.edit.collage.cells;
    set(tab, { cells: [{ ...a, x: 0.8, y: 0.3, zoom: 1.5 }, b] });
    await tab.painting;
    const zoomed = { asked: asked.slice(again).map(({ i }) => i).join(), wrong: wrong() };
    asked.length = 0;
    const pixels = await P.allOf(tab, true), saved = { asked: asked.length, wrong: wrong(pixels) };
    gone.now = true;
    set(tab, { cells: [{ ...a, x: 0.1, y: 0.9, zoom: 2 }, b] });
    await tab.painting;
    const lost = { wrong: wrong(), saved: wrong(await P.allOf(tab, true)) };
    return { first, again, zoomed, saved, lost };
  })()`);
  expect('each is read again when it is seen more closely, and not for a small change', read.first.asked === 2 && read.first.wrong <= 3 && read.again === 2 && read.zoomed.asked === '0' && read.zoomed.wrong <= 3, JSON.stringify(read));
  expect('a save reads each at the size it is seen in', read.saved.asked === 2 && read.saved.wrong <= 3, JSON.stringify(read.saved));
  expect('one that cannot be read any more is painted from what there is', read.lost.wrong <= 4 && read.lost.saved <= 4, JSON.stringify(read.lost));

  console.log('a collage larger than a screen');
  const large = await page(`(async () => {
    const tab = await open([plain(3000, 2000, [200, 30, 30]), plain(3000, 2000, [30, 30, 200])], { gap: 0, corners: 0 }), size = [tab.width, tab.height];
    await tab.painting;
    const screen = { pixels: !!tab.pixels, side: Math.max(tab.draft.width, tab.draft.height), colour: at(tab.draft, 5, 5) };
    const all = await P.allOf(tab), whole = { long: all.length === size[0] * size[1] * 4, colour: at({ width: size[0], pixels: all }, 5, 5), kept: !!tab.pixels };
    P.look(tab, 2560 / Math.max(...size));
    const same = !!tab.draft;
    P.look(tab, 1);
    await tab.painting;
    const close = { pixels: tab.pixels?.length === size[0] * size[1] * 4, draft: !!tab.draft };
    const grain = await open([plain(3000, 2000, [200, 30, 30]), plain(3000, 2000, [30, 30, 200])]);
    grain.edit = { ...grain.edit, grain: 20 };
    P.look(grain, 0.1);
    await grain.painting;
    return { screen, whole, same, close, grain: !!grain.pixels };
  })()`);
  expect('it is painted as large as a screen, and in full for a save without keeping that', !large.screen.pixels && large.screen.side === 2560 && off(large.screen.colour, [200, 30, 30, 255]) <= 1 && large.whole.long && !large.whole.kept && off(large.whole.colour, [200, 30, 30, 255]) <= 1, JSON.stringify(large));
  expect('and in full when it is seen more closely, or has grain', large.same && large.close.pixels && !large.close.draft && large.grain, JSON.stringify(large));

  console.log('redactions');
  const hidden = await page(`(async () => {
    const tab = await open([plain(900, 600, [200, 30, 30]), plain(900, 600, [30, 30, 200])], { gap: 0, corners: 0 }), r = window.editorRender.create(new OffscreenCanvas(100, 100));
    tab.edit = { ...tab.edit, redact: [{ kind: 'box', style: 'solid', colour: '#000000', cx: tab.width / 4, cy: tab.height / 2, w: tab.width / 4, h: tab.height / 4, angle: 0 }] };
    const seen = (picture) => { const texture = r.upload(picture, picture.edit.redact), { width, height, rgba } = r.sample({ ...picture, texture }, picture.edit, 200); r.drop(texture); return { covered: at({ width, pixels: rgba }, width >> 2, height >> 1), beside: at({ width, pixels: rgba }, width >> 2, 5) }; };
    const small = seen(tab);
    await tab.painting;
    const full = seen(tab);
    r.release();
    return { small, full };
  })()`);
  expect('they cover the same place in the smaller size as in full', [hidden.small, hidden.full].every(({ covered, beside }) => covered.slice(0, 3).every((v) => v <= 2) && off(beside, [200, 30, 30, 255]) <= 2), JSON.stringify(hidden));
  finish();
}).catch((e) => { console.error(e); finish(2); });
