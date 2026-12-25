// SPDX-License-Identifier: AGPL-3.0-or-later
// A cut-out as the editor's own shader draws it, from masks made by hand: what is gone, what is left, the colour of a soft edge, the two brushes, the edge, and undo.
//   npx electron test/integration/image-editor/cut-out.test.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

app.on('window-all-closed', () => {});
const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-editor', 'ui');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('about:blank');
  for (const file of ['geometry', 'backdrop-model', 'model', 'curves', 'backdrop-draw', 'shaders', 'programs', 'burn', 'mask', 'pomelo-emoji', 'shapes', 'marks', 'render']) await win.webContents.executeJavaScript(`${fs.readFileSync(path.join(ui, `${file}.js`), 'utf8')};0`);
  const page = (code) => win.webContents.executeJavaScript(code);
  // A red disc of 100 pixels across in the middle of a blue picture, whose edge is eight pixels wide and holds both colours, as a lens leaves it.
  await page(`
    const W = 400, H = 300, RED = [220, 40, 30], BLUE = [20, 60, 200], M = window.editorModel;
    const share = (x, y) => Math.min(1, Math.max(0, (54 - Math.hypot(x + 0.5 - 200, y + 0.5 - 150)) / 8));
    const pixels = new Uint8Array(W * H * 4), data = new Uint8Array(W * H), half = new Uint8Array(W * H / 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = share(x, y), i = y * W + x; pixels.set([...RED.map((v, n) => v * s + BLUE[n] * (1 - s)), 255], i * 4); data[i] = Math.round(s * 255); }
    for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) half[y * W / 2 + x] = Math.round(share(x * 2 + 0.5, y * 2 + 0.5) * 255);
    const picture = { width: W, height: H, pixels, mask: { width: W, height: H, data } }, small = { ...picture, mask: { width: W / 2, height: H / 2, data: half } };
    const edit = (cutout, more) => ({ ...M.neutral(), cutout: cutout && { strokes: [], edge: 0, ...cutout }, ...more });
    const drawn = (of, how) => window.editorRender.exportPixels(of, how).rgba;
    const at = (rgba, points) => points.map(([x, y]) => [...rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)]);
    const solid = (rgba) => { let n = 0; for (let i = 3; i < rgba.length; i += 4) n += rgba[i]; return n / 255; };
    const stroke = (keep, points, more) => ({ keep, size: 20, softness: 0, points, ...more });
    const canvas = new OffscreenCanvas(W, H);
    0;`);
  const near = (a, b, by = 6) => a.every((v, n) => Math.abs(v - b[n]) <= by);
  const RED = [220, 40, 30], ON_EDGE = [[250, 150], [200, 100], [150, 150]];

  console.log('what is left');
  const look = await page(`(() => { const rgba = drawn(picture, edit({})); return { places: at(rgba, [[200, 150], [20, 20], ...${JSON.stringify(ON_EDGE)}]), hidden: rgba.some((v, i) => i % 4 !== 3 && v && !rgba[i - i % 4 + 3]) }; })()`);
  const [middle, corner, ...edge] = look.places;
  expect('the subject is as it was', near(middle, [...RED, 255], 1), String(middle));
  expect('the background is clear, and its colours are not in the pixels either', corner.join() === '0,0,0,0' && !look.hidden, String(corner));
  expect('the soft edge has the colour of the subject alone', edge.every((c) => c[3] > 90 && c[3] < 165 && near(c.slice(0, 3), RED, 14)), JSON.stringify(edge));
  expect('without a cut-out nothing changes', await page(`drawn(picture, edit(null)).every((v, i) => v === pixels[i])`));
  const areas = await page(`[solid(drawn(picture, edit({}))), solid(drawn(small, edit({})))]`);
  expect('a mask of half the size gives the same outline', Math.abs(areas[0] / areas[1] - 1) < 0.01, areas.join());

  console.log('the brushes and the edge');
  const brushed = await page(`at(drawn(picture, edit({ strokes: [stroke(true, [[40, 40], [100, 40]]), stroke(false, [[180, 150], [220, 150]]), stroke(true, [[200, 150]], { size: 6 })] })), [[70, 40], [70, 60], [185, 150], [200, 150], [200, 180]])`);
  expect('Keep brings back the picture\'s own colour, and only where it went', near(brushed[0], [20, 60, 200, 255], 1) && brushed[1][3] === 0, JSON.stringify(brushed));
  expect('Erase takes away, and a later Keep brings back', brushed[2][3] === 0 && near(brushed[3], [...RED, 255], 1) && brushed[4][3] === 255, JSON.stringify(brushed));
  const soft = await page(`at(drawn(picture, edit({ strokes: [stroke(false, [[190, 150], [210, 150], [190, 150]], { size: 40, softness: 100 })] })), [[200, 150], [200, 160], [200, 169]]).map((c) => c[3])`);
  expect('a soft brush fades to its rim, and is no stronger where it crosses itself', soft[0] < 5 && soft[1] > 90 && soft[1] < 165 && soft[2] > 245, soft.join());
  const moved = await page(`[-8, 0, 8].map((edge) => solid(drawn(picture, edit({ edge }))))`);
  expect('Edge draws the outline in and lets it out', moved[0] < moved[1] * 0.97 && moved[2] > moved[1] * 1.03, moved.join());

  console.log('one renderer through a session');
  const session = await page(`(() => {
    const renderer = window.editorRender.create(canvas), none = [], shown = { ...picture, texture: renderer.upload(picture, none) };
    const now = (cutout, more) => renderer.sample(shown, edit(cutout, more), W).rgba, off = (a, b) => a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0), same = (a, b) => off(a, b) === 0;
    const one = stroke(false, [[180, 130], [210, 160], [230, 140]], { softness: 50 }), two = stroke(true, [[60, 60], [90, 90]]);
    const first = now({});
    for (let n = 1; n <= 3; n++) now({ strokes: [{ ...one, points: one.points.slice(0, n) }] });
    const grown = now({ strokes: [one, two] });
    const out = { grown: off(grown, drawn(picture, edit({ strokes: [one, two] }))), undone: same(now({}), first), off: same(now(null), pixels), again: off(now({ strokes: [one, two] }), grown) };
    renderer.draw(shown, { edit: edit({}), zoom: 1, x: 0, y: 0, flip: true, seen: 0.5 });
    out.seen = at(renderer.read(W, H), [[20, 20], [200, 150]]);
    renderer.release();
    return out;
  })()`);
  expect('a stroke drawn bit by bit is the stroke drawn at once', session.grown <= 2, String(session.grown));
  expect('undo and redo give the same pixels again', session.undone && session.off && session.again <= 2, JSON.stringify(session));
  expect('the removed part can be shown faintly', near(session.seen[0], [20, 60, 200, 128], 2) && session.seen[1][3] === 255, JSON.stringify(session.seen));

  console.log('with a redaction');
  const covers = await page(`(() => {
    const box = (cx, cy, w, h) => ({ kind: 'box', cx, cy, w, h, angle: 0, style: 'solid', colour: '#ffffff' });
    return at(drawn(picture, edit({}, { redact: [box(250, 150, 30, 30), box(60, 60, 30, 30)] })), [[238, 150], [262, 150], [60, 60]]);
  })()`);
  expect('one on the outline stays whole, and one on the background goes with it', covers.slice(0, 2).every((c) => c.join() === '255,255,255,255') && covers[2][3] === 0, JSON.stringify(covers));

  finish();
});
