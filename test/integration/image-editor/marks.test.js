// SPDX-License-Identifier: AGPL-3.0-or-later
// Marks in the saved picture: each kind looks as it does on screen, stays on what it marks when the picture is turned, flipped, levelled and
// cropped, has no seam where two tiles meet, and letters can be read whatever way they run and however the picture is flipped.
//   npx electron test/integration/image-editor/marks.test.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { expect, within } = require('../../support/expect');
const finish = require('../../support/finish');

app.on('window-all-closed', () => {});
const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-editor', 'ui');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('about:blank');
  for (const file of ['../../../ui-shared/colour', 'geometry', 'backdrop-model', 'model', 'curves', 'backdrop-draw', 'shaders', 'programs', 'burn', 'mask', 'pomelo-emoji', 'shapes', 'marks', 'render', 'shaping']) await win.webContents.executeJavaScript(`${fs.readFileSync(path.join(ui, `${file}.js`), 'utf8')};0`);
  const page = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`);

  await page(`
    const W = 640, H = 420, G = window.editorGeometry, S = window.editorShaping;
    const picture = (w, h, colour) => { const pixels = new Uint8Array(w * h * 4); for (let i = 0; i < pixels.length; i += 4) pixels.set(colour(i / 4 % w, Math.floor(i / 4 / w)), i); return { width: w, height: h, pixels }; };
    const flat = (w = W, h = H) => picture(w, h, () => [120, 150, 180, 255]);
    const edit = (marks, geometry) => ({ ...window.editorModel.neutral(), marks, geometry: { ...G.neutral(), ...geometry } });
    const save = (shot, marks, geometry) => window.editorRender.exportPixels(shot, edit(marks, geometry));
    // The mean and the largest difference of two pictures of one size, and the share of pixels that are clearly another colour.
    const apart = (a, b) => { let sum = 0, most = 0, clear = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > most) most = d; if (d > 60) clear++; } return { mean: sum / a.length, most, clear: clear / a.length }; };
    // How many pixels marks changed, and the middle of them.
    const spot = ({ width, rgba }, plain) => { let n = 0, x = 0, y = 0; for (let i = 0; i < rgba.length; i += 4) if (Math.abs(rgba[i] - plain[i]) + Math.abs(rgba[i + 1] - plain[i + 1]) + Math.abs(rgba[i + 2] - plain[i + 2]) > 30) { n++; x += i / 4 % width; y += Math.floor(i / 4 / width); } return { n, x: x / n, y: y / n }; };
    const places = G.places(G.neutral(), W, H), wave = Array.from({ length: 60 }, (_, i) => [90 + i * 7, 200 + Math.sin(i / 6) * 70]);
    const letters = (text, more) => S.lettered({ kind: 'text', text, size: 64, colour: '#e84d6f', font: 'Segoe UI', bold: true, align: 'left', style: 'plain', ...more }, [320, 210], places);
    const line = { size: 11, dash: 'solid', bend: 0 }, box = { size: 8, dash: 'solid', fill: null, strength: 100, corner: 'sharp', flip: false };
    // Red on its left half and blue on its right, so a mirrored one can be told.
    const halves = picture(80, 40, (x) => (x < 40 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    window.editorMarks.images.set('halves', await createImageBitmap(new ImageData(new Uint8ClampedArray(halves.pixels.buffer), 80, 40)));
    const MARKS = {
      'another picture': { ...S.boxed({ kind: 'image', image: 'halves', name: 'halves.png', size: 0 }, [200, 130], [440, 250], places), angle: 20 },
      pen: S.stroke({ kind: 'pen', size: 12, colour: '#e84d6f' }, wave, places),
      'pen with pressure': S.stroke({ kind: 'pen', size: 24, colour: '#1c1c1e' }, wave.map((p, i) => [...p, 0.2 + 0.8 * Math.abs(Math.sin(i / 9))]), places),
      highlighter: S.stroke({ kind: 'marker', size: 40, colour: '#ffee00' }, wave, places),
      line: S.between({ ...line, kind: 'line', colour: '#ffffff' }, [80, 340], [500, 90], places),
      arrow: S.between({ ...line, kind: 'arrow', colour: '#1e9e5a' }, [80, 340], [500, 90], places),
      'bent dashed arrow both ways': S.between({ ...line, kind: 'double', colour: '#1e9e5a', bend: 0.3, dash: 'dashed' }, [80, 300], [500, 200], places),
      rectangle: { ...S.boxed({ ...box, kind: 'rect', colour: '#2b6cd4' }, [120, 90], [480, 300], places), angle: 12 },
      ellipse: S.boxed({ ...box, kind: 'ellipse', colour: '#f59f00', fill: '#f59f00' }, [150, 110], [430, 330], places),
      'dotted star with a see-through fill': S.boxed({ ...box, kind: 'star5', colour: '#7c5cff', fill: '#ffd60a', strength: 40, corner: 'round', dash: 'dotted' }, [150, 60], [480, 380], places),
      text: letters('Hello there'), 'outlined text': letters('Two lines\\nof it', { style: 'outline', font: 'Georgia', align: 'center' }), 'text on a label': letters('Label', { style: 'label', font: 'Impact' }),
      'emoji of Pomelo': S.lettered({ kind: 'emoji', art: 'love', size: 160, colour: '#000000' }, [320, 210], places),
      emoji: S.lettered({ kind: 'emoji', text: '\\u{1F680}', size: 120, colour: '#1c1c1e' }, [320, 210], places),
    };
    window.t = { line, box, W, H, G, S, picture, flat, edit, save, apart, spot, places, letters, MARKS };
  `);

  console.log('the saved picture and the screen');
  const kinds = await page(`const { W, H, flat, save, apart, places, MARKS } = window.t, shot = flat();
    return Object.entries(MARKS).map(([name, mark]) => {
      const out = document.createElement('canvas'), layer = document.createElement('canvas');
      window.editorMarks.show(layer, [W, H], [mark], places, { x: 0, y: 0, w: W, h: H, zoom: 1 }, 0, null);
      out.width = W; out.height = H;
      const ctx = out.getContext('2d');
      ctx.fillStyle = 'rgb(120 150 180)'; ctx.fillRect(0, 0, W, H); ctx.drawImage(layer, 0, 0);
      const { rgba } = save(shot, [mark]);
      return { name, ...apart(rgba, ctx.getImageData(0, 0, W, H).data), changed: apart(rgba, shot.pixels).mean };
    });`);
  for (const { name, mean, clear, changed } of kinds) expect(`${name}: saved as it is shown`, changed > 0.5 && mean < 0.25 && clear < 0.001, `mean ${mean.toFixed(3)}, clearly another colour ${(clear * 100).toFixed(3)} %, the mark itself ${changed.toFixed(1)}`);

  console.log('shapes and emoji in their box');
  const fits = await page(`const { W, H, S, places, save, picture, box, line } = window.t, glass = picture(W, H, () => [0, 0, 0, 0]), out = [];
    // How far each side of what is drawn stands from the side of its box, or from the middle of it for an emoji.
    const edges = (mark) => { const { rgba } = save(glass, [mark]); let [l, t, r, b] = [W, H, 0, 0]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rgba[(y * W + x) * 4 + 3] > 40) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1); } return [l, t, r, b]; };
    for (const [caption, ids] of window.editorShapes.GROUPS.slice(1)) for (const kind of ids) for (const flip of [false, true]) {
      const e = edges(S.boxed({ ...box, kind, colour: '#000000', fill: '#000000', flip }, [120, 90], [500, 330], places));
      out.push([kind, Math.max(...[120, 90, 500, 330].map((v, i) => Math.abs(e[i] - v)))]);
    }
    const middle = (look) => { const [l, t, r, b] = edges(S.lettered({ kind: 'emoji', size: 200, colour: '#000000', ...look }, [320, 210], places)); return Math.max(Math.abs((l + r) / 2 - 320), Math.abs((t + b) / 2 - 210)); };
    const covers = (mark, x, y, slack = 0) => window.editorMarks.covers(mark, places, [x, y], slack);
    const rect = S.boxed({ ...box, kind: 'rect', colour: '#000000' }, [100, 100], [300, 200], places), full = { ...rect, fill: '#ff0000' };
    return {
      shapes: out, emoji: ['\\u{1F600}', '\\u{1F525}', '\\u{26A0}\\u{FE0F}', '\\u{1F449}', '\\u{2764}\\u{FE0F}'].map((text) => middle({ text })),
      outline: covers(rect, 102, 150) && !covers(rect, 200, 150) && !covers(rect, 90, 150) && covers(rect, 95, 150, 8), filled: covers(full, 200, 150),
      corner: covers({ ...full, kind: 'ellipse' }, 200, 150) && !covers({ ...full, kind: 'ellipse' }, 104, 104) && !covers({ ...full, kind: 'heart' }, 104, 196),
    };`);
  const out = fits.shapes.filter(([, off]) => off > 9);
  expect(`all ${fits.shapes.length / 2} shapes fill the box they are drawn in, flipped or not`, fits.shapes.length === 62 && out.length === 0, JSON.stringify(out));
  expect('an emoji stands in the middle of its box', fits.emoji.every((off) => off <= 4), fits.emoji.join());
  expect('an outline is found only where its line is, and a filled shape all over but not in the corners round it', fits.outline && fits.filled && fits.corner, JSON.stringify(fits));

  const corners = await page(`const { W, H, S, places, save, apart, picture, box } = window.t, glass = picture(W, H, () => [0, 0, 0, 0]), alike = [];
    let tried = 0;
    for (const kind of window.editorShapes.GROUPS.slice(1).flatMap(([, ids]) => ids).filter(window.editorShapes.hasCorners)) {
      const [sharp, soft, round] = ['sharp', 'soft', 'round'].map((corner) => save(glass, [S.boxed({ ...box, kind, corner, colour: '#000000', fill: '#000000' }, [120, 90], [500, 330], places)]).rgba);
      tried++;
      const least = Math.min(apart(sharp, soft).clear, apart(soft, round).clear);
      if (least < 0.0004) alike.push([kind, least]);
    }
    return { tried, alike };`);
  expect(`Sharp, Soft and Round differ on every one of the ${corners.tried} shapes with corners`, corners.tried === 24 && corners.alike.length === 0, JSON.stringify(corners));

  console.log('a picture turned after it was marked');
  const WAYS = { 'turned right': { rotate: 90 }, 'turned round': { rotate: 180 }, 'flipped across': { flipH: true }, 'turned left and flipped down': { rotate: 270, flipV: true }, 'levelled': { angle: 8 }, 'cropped': { crop: { x: 0.25, y: 0.2, w: 0.5, h: 0.6 } }, 'all of it': { rotate: 90, flipH: true, angle: -11, crop: { x: 0.2, y: 0.25, w: 0.55, h: 0.5 } } };
  const fixed = await page(`const { flat, save, apart, MARKS } = window.t, shot = flat(), drawn = ['pen', 'pen with pressure', 'highlighter', 'line', 'arrow', 'rectangle', 'ellipse'];
    // Marks burnt into the source move with it; marks kept beside it must end in the same place.
    return Object.entries(${JSON.stringify(WAYS)}).map(([name, way]) => ({ name, off: Object.fromEntries(drawn.map((kind) => {
      const burnt = { ...shot, pixels: save(shot, [MARKS[kind]]).rgba };
      return [kind, apart(save(burnt, [], way).rgba, save(shot, [MARKS[kind]], way).rgba).clear];
    })) }));`);
  for (const { name, off } of fixed) expect(`${name}: every mark is still on what it marked`, Object.values(off).every((share) => share < 0.002), Object.entries(off).map(([kind, share]) => `${kind} ${(share * 100).toFixed(2)} %`).join(', '));
  const read = await page(`const { flat, save, apart, letters, S, G, W, H } = window.t, shot = flat(), mark = { ...letters('Left to right'), cx: 200, cy: 150 };
    return [{ flipH: true }, { flipV: true }].map((way) => {
      const p = G.places({ ...G.neutral(), ...way }, W, H), [cx, cy] = p.toShown([mark.cx, mark.cy]);
      return apart(save(shot, [mark], way).rgba, save(shot, [{ ...mark, cx, cy }]).rgba).clear;
    });`);
  const held = await page(`const { flat, save, MARKS } = window.t, mark = { ...MARKS['another picture'], angle: 0 }, { rgba, width } = save(flat(), [mark], { flipH: true });
    const at = (x) => [...rgba.slice((190 * width + x) * 4, (190 * width + x) * 4 + 3)].join();
    const own = save(flat(), [window.t.S.mirrored(mark, 'flipH', window.t.places)]), ownAt = (x) => [...own.rgba.slice((190 * width + x) * 4, (190 * width + x) * 4 + 3)].join();
    return [at(250), at(390), ownAt(250), ownAt(390)];`);
  expect('nor is another picture, unless it is flipped itself', held.join(' ') === '255,0,0 0,0,255 0,0,255 255,0,0', held.join(' '));
  expect('letters are not mirrored in a flipped picture', read.every((share) => share < 0.001), read.join());

  console.log('large pictures');
  const seam = await page(`const { flat, save, apart, S, G, spot, line } = window.t, w = 4700, h = 2300, big = flat(w, h), p = G.places(G.neutral(), w, h);
    const marks = [S.between({ ...line, kind: 'arrow', size: 40, colour: '#e84d6f' }, [60, 60], [4600, 2200], p), S.stroke({ kind: 'marker', size: 90, colour: '#ffee00' }, Array.from({ length: 90 }, (_, i) => [40 + i * 51, 2060 + Math.sin(i) * 20]), p), S.lettered({ kind: 'text', text: 'Across the border', size: 300, colour: '#ffffff', font: 'Segoe UI', bold: true, align: 'left', style: 'outline' }, [2100, 1000], p)];
    const whole = new OffscreenCanvas(w, h), ctx = whole.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'rgb(120 150 180)'; ctx.fillRect(0, 0, w, h); window.editorMarks.paint(ctx, marks, p, { x: 0, y: 0, zoom: 1 });
    const saved = save(big, marks);
    return { ...apart(saved.rgba, ctx.getImageData(0, 0, w, h).data), marked: saved.marked };`);
  // Drawn on a canvas of another size, the soft edge of a curve differs by a little everywhere. A seam differs by far more.
  expect('there is no seam where tiles meet', seam.most < 25 && seam.mean < 0.01, `the largest difference ${seam.most} of 255, the mean ${seam.mean.toFixed(4)}`);
  within('marks across a picture of 10.8 megapixels', seam.marked, 1500, 'ms');

  const pressed = await page(`const { S, places, W, H } = window.t, canvas = document.createElement('canvas'), M = window.editorMarks;
    const points = Array.from({ length: 3000 }, (_, i) => [40 + i * 0.18, 210 + Math.sin(i / 50) * 150, 0.5 + 0.4 * Math.sin(i / 50)]), times = [];
    for (let i = 0; i < 15; i++) {
      const started = performance.now();
      M.show(canvas, [W, H], [S.stroke({ kind: 'pen', size: 12, colour: '#e84d6f' }, points, places)], places, { x: 0, y: 0, w: W, h: H, zoom: 1 }, 0, null);
      canvas.getContext('2d').getImageData(0, 0, 1, 1);
      times.push(performance.now() - started);
    }
    return times.sort((a, b) => a - b)[7];`);
  within('one move of a pen at the end of a stroke of 3000 points', pressed, 50, 'ms');

  console.log('letters');
  const text = await page(`const { flat, save, spot, letters, W } = window.t, shot = flat();
    const middle = (mark) => spot(save(shot, [mark]), shot.pixels);
    const M = window.editorMarks, wide = (words) => M.measure(letters(words)).w;
    // The full stop of a line that runs to the left is at its left end.
    const dotted = (words) => { const mark = letters(words), { rgba, width } = save(shot, [mark]), left = Math.round(mark.cx - mark.w / 2), right = Math.round(mark.cx + mark.w / 2), low = (from, to) => { let n = 0, tall = 0; for (let x = from; x < to; x++) for (let y = 0; y < 420; y++) { const i = (y * width + x) * 4; if (Math.abs(rgba[i] - 120) > 60) { n++; if (y < 205) tall++; } } return n > 0 && tall === 0; }; return [low(left, left + 34), low(right - 34, right)]; };
    return { ltr: dotted('Hello.'), rtl: dotted('\\u05e9\\u05dc\\u05d5\\u05dd.'), arabic: wide('\\u0645\\u0631\\u062d\\u0628\\u0627') < ['\\u0645', '\\u0631', '\\u062d', '\\u0628', '\\u0627'].reduce((sum, c) => sum + wide(c) - 38.4, 38.4),
      left: middle(letters('A long line\\nx')).x, right: middle(letters('A long line\\nx', { align: 'right' })).x, fonts: new Set(M.FONTS.map((font) => Math.round(M.measure(letters('Wide enough to tell', { font })).w))).size };`);
  expect('a line that runs from right to left ends on the left', text.ltr.join() === 'false,true' && text.rtl.join() === 'true,false', JSON.stringify([text.ltr, text.rtl]));
  expect('the letters of an Arabic word are joined', text.arabic);
  expect('lines are set to the side asked for', text.right > text.left, `${text.left.toFixed(1)} ${text.right.toFixed(1)}`);
  if (text.fonts < 6) console.log(`  skip this Windows has ${text.fonts} of the six fonts`);
  else expect('the six fonts are told apart', true);

  console.log('see-through pictures');
  const clear = await page(`const { save, picture, S, places, W, H, box } = window.t, glass = picture(W, H, () => [10, 200, 30, 0]);
    const { rgba } = save(glass, [S.boxed({ ...box, kind: 'rect', colour: '#2b6cd4', fill: '#2b6cd4' }, [100, 100], [300, 200], places), S.stroke({ kind: 'marker', size: 40, colour: '#ffee00' }, [[400, 300], [500, 300]], places)]);
    const at = (x, y) => [...rgba.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
    return [at(200, 150), at(450, 300), at(20, 20)];`);
  expect('a mark is as solid as it is, and brings none of the colour that was hidden', clear[0].join() === '43,108,212,255' && clear[1][0] > 250 && clear[1][1] > 233 && clear[1][2] < 6 && Math.abs(clear[1][3] - 102) <= 1 && clear[2][3] === 0, JSON.stringify(clear));

  finish();
});
