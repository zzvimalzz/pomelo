// SPDX-License-Identifier: AGPL-3.0-or-later
// A backdrop as the editor's own shader draws it: the room, the fills, the corners, the light on the edge and the shadows against their formulas, the screen against the
// file, and every style on pictures of odd shapes.
//   npx electron test/integration/image-editor/backdrop.test.js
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
  for (const file of ['geometry', 'backdrop-model', 'model', 'curves', 'backdrop-draw', 'shaders', 'programs', 'burn', 'mask', 'pomelo-emoji', 'shapes', 'marks', 'render', 'shaping']) await win.webContents.executeJavaScript(`${fs.readFileSync(path.join(ui, `${file}.js`), 'utf8')};0`);
  const page = (code) => win.webContents.executeJavaScript(code);
  await page(`
    const M = window.editorModel, B = window.editorBackdropModel, D = window.editorBackdropDraw;
    const make = (width, height, colour) => { const pixels = new Uint8Array(width * height * 4); for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) pixels.set([...colour(x, y), 255], i); return { width, height, pixels }; };
    const masked = (picture, share) => ({ ...picture, mask: { width: picture.width, height: picture.height, data: Uint8Array.from({ length: picture.width * picture.height }, (_, i) => Math.round(255 * share(i % picture.width, Math.floor(i / picture.width)))) } });
    const edit = (backdrop, more) => ({ ...M.neutral(), backdrop: { ...B.NONE, ...backdrop }, ...more });
    const drawn = (picture, backdrop, more) => window.editorRender.exportPixels(picture, edit(backdrop, more));
    const at = ({ width, rgba }, x, y) => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    const colour = (value) => ({ kind: 'colour', value }), gradient = (value) => ({ kind: 'gradient', value });
    const photo = make(400, 300, (x, y) => [x % 256, y % 256, (x + y) % 256]), white = make(400, 300, () => [255, 255, 255]);
    const out = { strokes: [], edge: 0 };
    // The most two pictures differ in one value, over the pixels the test keeps.
    const off = (a, b, keep = () => true) => { let most = 0; for (let i = 0; i < a.rgba.length; i++) if (keep((i >> 2) % a.width, Math.floor((i >> 2) / a.width))) most = Math.max(most, Math.abs(a.rgba[i] - b.rgba[i])); return most; };
    0;`);

  console.log('the room and the fills');
  const room = await page(`(() => {
    const o = drawn(photo, { fill: colour('#12a0f3'), pad: 10 }); let wrong = 0;
    for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) { const c = at(o, x, y), inside = x >= 30 && y >= 30 && x < 430 && y < 330, want = inside ? at({ width: 400, rgba: photo.pixels }, x - 30, y - 30) : [18, 160, 243, 255]; if (c.join() !== want.join()) wrong++; }
    return { size: [o.width, o.height], wrong };
  })()`);
  expect('a plain colour is that colour, and the picture in it is as it was, pixel for pixel', room.size.join() === '460,360' && room.wrong === 0, JSON.stringify(room));
  const clear = await page(`(() => { const o = drawn(photo, { pad: 10 }); return [at(o, 5, 5), at(o, 30, 30)]; })()`);
  expect('without a fill the room is clear', clear[0].join() === '0,0,0,0' && clear[1].join() === '0,0,0,255', JSON.stringify(clear));
  const gradient = await page(`(() => { const o = drawn(photo, { fill: gradient('ember'), pad: 40, page: '16:9' }); return [at(o, 0, o.height - 1), at(o, o.width - 1, o.height - 1), at(o, o.width - 1, 0), o.width / o.height]; })()`);
  expect('a gradient ends in its second colour, and is solid everywhere', gradient[1].slice(0, 3).every((v, i) => Math.abs(v - [214, 51, 108][i]) <= 2) && gradient.slice(0, 3).every((c) => c[3] === 255) && Math.abs(gradient[3] - 16 / 9) < 0.01, JSON.stringify(gradient));
  const soft = await page(`(() => {
    const halves = make(400, 300, (x) => (x < 200 ? [220, 40, 40] : [40, 40, 220])), o = drawn(halves, { fill: { kind: 'blur' }, pad: 20 }), lit = drawn(halves, { fill: { kind: 'blur' }, pad: 20 }, { exposure: 1 });
    return { left: at(o, 4, 180), right: at(o, 515, 180), top: at(o, 260, 4), lit: at(lit, 4, 180) };
  })()`);
  expect('Blur has the colours of the picture, mixed where they meet, and follows an adjustment', soft.left[0] > 190 && soft.right[2] > 190 && soft.top[0] > 90 && soft.top[2] > 90 && soft.lit[1] > soft.left[1] + 10, JSON.stringify(soft));
  const own = await page(`(async () => {
    const picture = make(200, 100, (x) => (x < 100 ? [10, 200, 30] : [200, 10, 30]));
    D.pictures.set('own', await createImageBitmap(new ImageData(new Uint8ClampedArray(picture.pixels.buffer), 200, 100)));
    const o = drawn(photo, { fill: { kind: 'picture', value: 'own' }, pad: 20, page: '1:1' });
    return [at(o, 5, 5), at(o, o.width - 5, o.height - 5)];
  })()`);
  expect('an image of the user\'s covers the page, the right way up', own[0].slice(0, 3).join() === '10,200,30' && own[1].slice(0, 3).join() === '200,10,30', JSON.stringify(own));

  const moved = await page(`(() => {
    const seen = (more) => { const o = drawn(photo, { fill: { kind: 'picture', value: 'own', ...more }, pad: 20, page: '1:1' }); return [at(o, 5, 5), at(o, o.width - 5, o.height - 5)].map((c) => c.slice(0, 3).join()); };
    return [seen({ zoom: 100, at: [1, 0] }), seen({ zoom: 100, at: [-1, 0] }), seen({ zoom: 300, at: [0, 0] })];
  })()`);
  expect('it is moved with the pointer: to the right shows its left end', moved[0].join('|') === '10,200,30|10,200,30' && moved[1].join('|') === '200,10,30|200,10,30' && moved[2].join('|') === '10,200,30|200,10,30', JSON.stringify(moved));

  console.log('a free page');
  const cut = await page(`(() => {
    const box = { width: 250, height: 380, x: -50, y: 40 }, look = B.freed({ ...B.NONE, fill: colour('#12a0f3') }, 400, 300, box), o = drawn(photo, look); let wrong = 0;
    for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) { const px = x + 50, py = y - 40, inside = py >= 0 && py < 300, want = inside ? at({ width: 400, rgba: photo.pixels }, px, py) : [18, 160, 243, 255]; if (at(o, x, y).join() !== want.join()) wrong++; }
    return { size: [o.width, o.height], wrong };
  })()`);
  expect('it cuts the picture off at one side and gives it room at another, pixel for pixel', cut.size.join() === '250,380' && cut.wrong === 0, JSON.stringify(cut));
  const past = await page(`(() => {
    const picture = { ...white }, canvas = new OffscreenCanvas(500, 400), r = window.editorRender.create(canvas), look = edit(B.freed(B.NONE, 400, 300, { width: 200, height: 300, x: -100, y: 0 }));
    picture.texture = r.upload(picture, []);
    r.draw(picture, { edit: look, zoom: 1, x: 50, y: 50, flip: true });
    const got = { width: 500, rgba: r.read(500, 400) }; r.release();
    return [[60, 200], [149, 200], [150, 200], [349, 200], [350, 200], [440, 200]].map(([x, y]) => at(got, x, y)[3]);
  })()`);
  expect('on the screen nothing is seen of what it cuts off', past.join() === '0,0,255,255,0,0', past.join());
  const ended = await page(`(() => {
    const places = window.editorGeometry.places(M.neutral().geometry, 400, 300), red = { kind: 'rect', size: 4, dash: 'solid', colour: '#ff0000', fill: '#ff0000', strength: 100, corner: 'sharp', flip: false };
    const marks = [window.editorShaping.boxed(red, [0, 0], [400, 300], places)], o = drawn(white, B.freed(B.NONE, 400, 300, { width: 300, height: 340, x: -60, y: 20 }), { marks });
    const canvas = document.createElement('canvas');
    window.editorMarks.show(canvas, [500, 400], marks, places, { x: 50, y: 50, w: 400, h: 300, zoom: 1 }, 0, null, { x: 150, y: 40, w: 200, h: 200 });
    const lit = canvas.getContext('2d').getImageData(0, 0, 500, 400).data;
    return { file: [[0, 10], [299, 19], [0, 30], [299, 310], [0, 320], [299, 330]].map(([x, y]) => at(o, x, y).join()), screen: [[140, 100], [160, 100], [340, 230], [340, 250], [360, 100]].map(([x, y]) => at({ width: 500, rgba: lit }, x, y)[3]) };
  })()`);
  expect('a mark ends where the page does, in the file and on the screen', ended.file.map((c) => (c === '255,0,0,255' ? 'red' : c)).join('|') === '0,0,0,0|0,0,0,0|red|red|0,0,0,0|0,0,0,0' && ended.screen.join() === '0,255,255,0,0', JSON.stringify(ended));

  console.log('the corners and the light on the edge');
  const corners = await page(`(() => {
    // The share of a pixel inside the outline, from 8 by 8 points of it, against the alpha the shader gives it.
    let most = 0;
    for (const v of [6, 20, 50, 80, 100]) {
      const o = drawn(white, { corners: v }), { reach, power } = B.cornerOf(v, 400, 300);
      for (let y = 0; y < Math.ceil(reach); y++) for (let x = 0; x < Math.ceil(reach); x++) {
        let inside = 0;
        for (let i = 0; i < 64; i++) { const dx = Math.max(0, 1 - (x + (i % 8 + 0.5) / 8) / reach), dy = Math.max(0, 1 - (y + ((i >> 3) + 0.5) / 8) / reach); if (dx ** power + dy ** power <= 1) inside++; }
        most = Math.max(most, Math.abs(at(o, x, y)[3] / 255 - inside / 64));
      }
    }
    const square = drawn(make(300, 300, () => [255, 255, 255]), { corners: 100 }); let area = 0; for (let i = 3; i < square.rgba.length; i += 4) area += square.rgba[i] / 255;
    return { most, area: area / (Math.PI * 150 ** 2) };
  })()`);
  expect('they follow their curve, with smooth edges', corners.most < 0.13, String(corners.most));
  expect('and fully round makes a circle of a square', Math.abs(corners.area - 1) < 0.002, String(corners.area));
  const rim = await page(`(() => { const dark = make(400, 300, () => [20, 20, 20]), o = drawn(dark, { edge: 100 }); return [at(o, 200, 0), at(o, 200, 5), at(o, 200, 299), at(drawn(dark, { edge: 50 }), 200, 0)].map((c) => c[0]); })()`);
  expect('Edge is light on the rim alone, strongest at the top, and its strength is the slider\'s', rim[0] > 200 && rim[1] === 20 && rim[2] > 50 && rim[2] < rim[0] && Math.abs((rim[3] - 20) / (rim[0] - 20) - 0.5) < 0.02, rim.join());

  console.log('the shadows');
  const shadow = await page(`(() => {
    // Two shadows of a plain rectangle, from the error function, and what the shader makes of them on white.
    const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); return Math.sign(x) * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
    const look = { fill: colour('#ffffff'), pad: 40, lift: 70, direction: 130 }, o = drawn(photo, look), casts = B.shadows({ ...B.NONE, ...look }, 400, 300), side = (v, length, sigma) => (erf(v / sigma / Math.SQRT2) - erf((v - length) / sigma / Math.SQRT2)) / 2;
    let most = 0;
    for (let y = 0; y < o.height; y += 3) for (let x = 0; x < o.width; x += 3) {
      if (x >= 120 && x < 520 && y >= 120 && y < 420) continue;
      let want = 255;
      for (const c of casts) { const a = c.alpha * side(x + 0.5 - 120 - c.x, 400, c.sigma) * side(y + 0.5 - 120 - c.y, 300, c.sigma); want = want * (1 - a) + 14.025 * a; }
      most = Math.max(most, Math.abs(at(o, x, y)[0] - want));
    }
    // A cut-out that keeps everything has its shadow from a blurred copy, and the picture itself from the formula.
    const all = masked(photo, () => 1), copied = off(drawn(all, look, { cutout: out }), o, (x, y) => x < 118 || x > 522 || y < 118 || y > 422);
    // With rounded corners: the outline itself, blurred row by row and column by column.
    const W = o.width, H = o.height, solid = new Path2D(), ctx = new OffscreenCanvas(W, H).getContext('2d'), round = { ...look, corners: 40 };
    B.outlineOf({ backdrop: { ...B.NONE, ...round }, cutout: null }, 400, 300).forEach(([x, y]) => solid.lineTo(x + 120, y + 120)); ctx.fill(solid);
    const mask = Float32Array.from({ length: W * H }, ((data) => (_, i) => data[i * 4 + 3] / 255)(ctx.getImageData(0, 0, W, H).data));
    const blur = ({ sigma, x: right, y: down }) => {
      const reach = Math.ceil(sigma * 4), half = new Float32Array(W * H), done = new Float32Array(W * H), weigh = (shift) => { const w = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach - shift) ** 2) / 2 / sigma / sigma)), sum = w.reduce((a, b) => a + b); return w.map((v) => v / sum); };
      const across = weigh(right % 1), along = weigh(down % 1), dx = Math.trunc(right), dy = Math.trunc(down);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let sum = 0; for (let i = -reach; i <= reach; i++) { const from = x - dx - i; if (from >= 0 && from < W) sum += across[i + reach] * mask[y * W + from]; } half[y * W + x] = sum; }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let sum = 0; for (let i = -reach; i <= reach; i++) { const from = y - dy - i; if (from >= 0 && from < H) sum += along[i + reach] * half[from * W + x]; } done[y * W + x] = sum; }
      return done;
    };
    const both = casts.map(blur), wrong = (made) => { let far = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (x >= 119 && x < 521 && y >= 119 && y < 421) continue; let want = 255; both.forEach((map, i) => { const a = casts[i].alpha * map[y * W + x]; want = want * (1 - a) + 14.025 * a; }); far = Math.max(far, Math.abs(at(made, x, y)[0] - want)); } return far; };
    return { most, copied, rounded: wrong(drawn(photo, round)), mapped: wrong(drawn({ ...photo, alpha: true }, round)) };
  })()`);
  expect('a rectangle\'s are Gaussian, to two levels', shadow.most <= 2.5, String(shadow.most));
  expect('those from a blurred copy are the same', shadow.copied <= 5, String(shadow.copied));
  expect('with rounded corners too, by either way', shadow.rounded <= 6 && shadow.mapped <= 6, `${shadow.rounded} ${shadow.mapped}`);
  const shape = await page(`(() => {
    const ball = masked(make(400, 300, () => [200, 60, 40]), (x, y) => (Math.hypot(x - 200, y - 150) < 80 ? 1 : 0)), o = drawn(ball, { fill: colour('#ffffff'), lift: 80 }, { cutout: out }), warm = drawn(ball, { fill: colour('#ffffff'), lift: 80, tinted: true }, { cutout: out });
    return { under: at(o, 200, 240), corner: at(o, 4, 4), warm: at(warm, 200, 240) };
  })()`);
  expect('a cut-out\'s follows its outline', shape.under[0] < 200 && shape.corner[0] > 250, JSON.stringify(shape));
  expect('From picture gives it the colour of the subject', shape.warm[0] > shape.warm[2] + 12 && Math.abs(shape.under[0] - shape.under[2]) < 16, JSON.stringify(shape));

  console.log('the screen, the file and a session');
  const session = await page(`(() => {
    const canvas = new OffscreenCanvas(700, 600), r = window.editorRender.create(canvas), subject = masked(photo, (x, y) => (Math.hypot(x - 200, y - 150) < 90 ? 1 : 0)), none = M.neutral().redact, open = { ...subject, texture: r.upload(subject, none) };
    const seen = (backdrop, more) => { const e = { ...edit(backdrop, more), redact: none }, { width, height, x, y } = B.pageOf(e.backdrop, 400, 300); r.draw(open, { edit: e, zoom: 1, x, y, flip: true, size: [width, height] }); return { width, height, rgba: r.read(width, height) }; };
    const looks = [[{ ...B.STYLES[3].set }], [{ ...B.STYLES[5].set }, { cutout: out }], [{ fill: { kind: 'blur' }, pad: 9, lift: 50, corners: 30 }, { exposure: 0.7 }], [{ ...B.STYLES[4].set, page: '1:1' }], [{ ...B.STYLES[3].set }], []];
    return Math.max(...looks.map(([backdrop, more]) => off(seen(backdrop ?? {}, more), drawn(subject, backdrop ?? {}, more))));
  })()`);
  expect('what is on the screen is what is saved, whatever was there before', session === 0, String(session));
  const parts = await page(`(() => {
    // The picture lies across the seam at 8192 pixels, against the right of its page.
    const picture = make(2000, 600, (x, y) => [x >> 8, x & 255, y & 255]), o = drawn(picture, { fill: colour('#abcdef'), page: 15, at: [1, 0] });
    let wrong = 0;
    for (let y = 0; y < o.height; y += 7) for (let x = 6900; x < o.width; x++) if (at(o, x, y).join() !== (x < 7000 ? '171,205,239,255' : [(x - 7000) >> 8, (x - 7000) & 255, y & 255, 255].join())) wrong++;
    return { size: [o.width, o.height], wrong };
  })()`);
  expect('a page larger than one drawing is made of parts without a seam', parts.wrong === 0 && parts.size.join() === '9000,600', JSON.stringify(parts));
  const marked = await page(`(() => {
    const mark = window.editorShaping.boxed({ kind: 'rect', size: 4, dash: 'solid', colour: '#00ff00', fill: '#00ff00', strength: 100, corner: 'sharp', flip: false }, [0, 0], [100, 100], window.editorGeometry.places(M.neutral().geometry, 400, 300)), o = drawn(photo, { fill: colour('#ffffff'), pad: 10, corners: 30 }, { marks: [mark] });
    return [at(o, 10, 10), at(o, 32, 32), at(o, 60, 60)].map((c) => c.slice(0, 3).join());
  })()`);
  expect('marks are on the picture and end at its corners', marked[0] === '255,255,255' && marked[1] === '255,255,255' && marked[2] === '0,255,0', JSON.stringify(marked));

  console.log('no steps, and every style on odd pictures');
  const steps = await page(`(() => {
    const o = drawn(make(1500, 60, () => [0, 0, 0]), { fill: gradient('night'), page: 3 }), y = 20; let longest = 0, run = 0, before = -1;
    for (let x = 0; x < o.width; x++) { const v = at(o, x, y)[1]; run = v === before ? run + 1 : 1; before = v; longest = Math.max(longest, run); }
    let rough = 0; for (let x = 1; x < o.width; x++) rough = Math.max(rough, Math.abs(at(o, x, y)[1] - at(o, x - 1, y)[1]));
    return { longest, rough };
  })()`);
  expect('a wide dark gradient has no bands: a level never runs on, and neighbours are at most two apart', steps.longest < 60 && steps.rough <= 2, JSON.stringify(steps));
  const odd = await page(`(() => {
    const pictures = { light: make(300, 200, () => [250, 250, 250]), dark: make(300, 200, () => [6, 6, 8]), tiny: make(3, 2, () => [200, 100, 50]), dot: make(1, 1, () => [200, 100, 50]), wide: make(1600, 12, () => [200, 100, 50]), tall: make(12, 1600, () => [200, 100, 50]) }, wrong = [], r = window.editorRender.create(new OffscreenCanvas(8, 8)), none = [];
    for (const [name, picture] of Object.entries(pictures)) { const open = { ...picture, texture: r.upload(picture, none) }; for (const style of B.STYLES.slice(1)) for (const page of Object.keys(B.PAGES)) {
      const look = { ...style.set, page }, o = r.sample(open, { ...edit(look), redact: none }, 16384), place = B.pageOf({ ...B.NONE, ...look }, picture.width, picture.height), middle = at(o, place.x + (picture.width >> 1), place.y + (picture.height >> 1));
      let clear = 0; for (let i = 3; i < o.rgba.length; i += 4) if (o.rgba[i] !== 255) clear++;
      if (clear || (Math.min(picture.width, picture.height) > 10 && middle.slice(0, 3).some((v, i) => Math.abs(v - picture.pixels[i]) > 1))) wrong.push([name, style.name, page, clear, middle]);
    } }
    return wrong;
  })()`);
  expect('each is solid, with the picture unchanged in it', odd.length === 0, JSON.stringify(odd.slice(0, 4)));

  finish();
});
