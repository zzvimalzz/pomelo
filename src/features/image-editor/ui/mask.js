// SPDX-License-Identifier: AGPL-3.0-or-later
// The mask of a cut-out on the graphics card: what the model found, with the redactions and the brush strokes drawn into it, and the colours of the subject and the
// background near its edge. Nothing here is worked out from a pixel under a redaction. A classic script that adds window.editorMask.
(() => {
  const { GROW, eachRun } = window.editorBurn;
  const { maskVertex, mask: maskFragment } = window.editorShaders;
  // The longer side of the copies the colours are taken from, and how far each of the averages that spread them reaches.
  const SMALL = 512, REACHES = [2, 8, 32, 128, 512];
  const SAMPLES = 4;
  const EVERYWHERE = [1e6, 2e6];
  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

  // Averages along the rows, turned on their side, so that a second go averages the columns and turns them back.
  function averaged(values, width, height, reach) {
    const out = new Float32Array(values.length), sums = new Float64Array(width + 1);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) sums[x + 1] = sums[x] + values[y * width + x];
      for (let x = 0; x < width; x++) {
        const from = Math.max(0, x - reach), to = Math.min(width, x + reach + 1);
        out[x * height + y] = (sums[to] - sums[from]) / (to - from);
      }
    }
    return out;
  }
  const blurred = (values, width, height, reach) => averaged(averaged(values, width, height, reach), height, width, reach);

  // The colours of the pixels whose weight is 1, spread over the others: narrow averages where there is one near, wider ones further out.
  function spread({ width, height, rgba }, weight) {
    const planes = [0, 1, 2].map((n) => weight.map((v, i) => v * rgba[i * 4 + n]));
    const total = new Float32Array(weight.length), sums = planes.map(() => new Float32Array(weight.length));
    for (const reach of REACHES) {
      const near = blurred(weight, width, height, reach), there = planes.map((plane) => blurred(plane, width, height, reach));
      for (let i = 0; i < total.length; i++) {
        if (near[i] < 1e-6) continue;
        const share = Math.min(1, near[i] * 20) * (1 - total[i]);
        for (let n = 0; n < 3; n++) sums[n][i] += there[n][i] / near[i] * share;
        total[i] += share;
      }
    }
    return rgba.map((v, i) => (i % 4 === 3 ? 255 : total[i >> 2] ? sums[i % 4][i >> 2] / total[i >> 2] : v));
  }

  const scaled = (item, k) => (item.kind === 'box' ? { ...item, cx: item.cx * k, cy: item.cy * k, w: item.w * k, h: item.h * k } : { ...item, size: item.size * k, points: item.points.map(([x, y]) => [x * k, y * k]) });

  // The colours of the subject and of the background, spread over a small copy of the picture. k: from pixels of the picture to those of the copy.
  function colours(mask, small, redact, k) {
    const { width, height } = small, front = new Float32Array(width * height), back = new Float32Array(width * height);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
      let sum = 0;
      for (let n = 0; n < SAMPLES * SAMPLES; n++) {
        const across = Math.floor((x + (n % SAMPLES + 0.5) / SAMPLES) * mask.width / width), down = Math.floor((y + (Math.floor(n / SAMPLES) + 0.5) / SAMPLES) * mask.height / height);
        sum += mask.data[down * mask.width + across];
      }
      const share = sum / (255 * SAMPLES * SAMPLES);
      front[i] = share > 0.95 ? 1 : 0;
      back[i] = share < 0.05 ? 1 : 0;
    }
    for (const item of redact) eachRun(scaled(item, k), width, height, (y, first, end) => { for (const weight of [front, back]) weight.fill(0, y * width + first, y * width + end); });
    return { front: spread(small, front), back: spread(small, back) };
  }

  // What has to be drawn when the strokes go from `before` to `after`, when that is only more of them or a longer last one; otherwise null.
  function added(before, after) {
    const last = before.length - 1;
    const goesOn = (was, is) => same({ ...was, points: 0 }, { ...is, points: 0 }) && is.points.length >= was.points.length && same(was.points, is.points.slice(0, was.points.length));
    if (after.length < before.length || !before.every((was, i) => (i < last ? same(was, after[i]) : goesOn(was, after[i])))) return null;
    return after.slice(Math.max(0, last)).map((stroke, i) => (i || last < 0 ? stroke : { ...stroke, points: stroke.points.slice(before[last].points.length - 1) }));
  }

  // program(vertex, fragment): builds one. sample(picture, redact, longest): a small copy of the picture with its redactions, as render.js makes it.
  function create(gl, { program, sample }) {
    const prog = program(maskVertex, maskFragment);
    const uniform = Object.fromEntries(['uSize', 'uMiddle', 'uAxis', 'uHalf', 'uWhole', 'uLength', 'uReach', 'uKeep'].map((name) => [name, gl.getUniformLocation(prog, name)]));
    const cuts = new Map();

    function texture(inside, format, width, height, data, filter = gl.LINEAR) {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, width, height, 0, format, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return made;
    }
    const none = texture(gl.RGBA8, gl.RGBA, 1, 1, new Uint8Array(4));
    const blank = [none, none, none];

    function begin(picture, redact) {
      const { width, height, data } = picture.mask, small = sample(picture, redact, SMALL), { front, back } = colours(picture.mask, small, redact, small.width / picture.width);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const cut = {
        base: texture(gl.R8, gl.RED, width, height, data), made: texture(gl.RG8, gl.RG, width, height, null, gl.LINEAR_MIPMAP_LINEAR),
        front: texture(gl.RGBA8, gl.RGBA, small.width, small.height, front), back: texture(gl.RGBA8, gl.RGBA, small.width, small.height, back), redact: null, strokes: null,
      };
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      cuts.set(picture.texture, cut);
      return cut;
    }

    function quad(middle, axis, half, { length = 0, reach = EVERYWHERE, whole = false }) {
      gl.uniform2f(uniform.uMiddle, ...middle);
      gl.uniform2f(uniform.uAxis, ...axis);
      gl.uniform2f(uniform.uHalf, ...half);
      gl.uniform1f(uniform.uLength, length);
      gl.uniform2f(uniform.uReach, ...reach);
      gl.uniform1f(uniform.uWhole, whole ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // A stroke keeps the most, or the least, of what it finds, so it does not get stronger where it crosses itself.
    function keep(on) {
      gl.blendEquation(on ? gl.MAX : gl.MIN);
      gl.uniform1f(uniform.uKeep, on ? 1 : 0);
    }
    function line(points, radius, softness) {
      const outer = Math.max(radius + 0.5, 1), reach = [Math.min(radius * (1 - softness / 100), outer - 1), outer];
      for (let i = Math.min(1, points.length - 1); i < points.length; i++) {
        const [x0, y0] = points[Math.max(0, i - 1)], [x1, y1] = points[i], long = Math.hypot(x1 - x0, y1 - y0);
        quad([(x0 + x1) / 2, (y0 + y1) / 2], long ? [(x1 - x0) / long, (y1 - y0) / long] : [1, 0], [long / 2 + outer, outer], { length: long / 2, reach });
      }
    }

    // A redaction is kept or removed as a whole, or the outline of what it covers would show in it. It goes only when no part of the subject is under it.
    function drawRedaction(item, { width, height, data }) {
      let subject = false;
      eachRun(item, width, height, (y, first, end) => { subject ||= data.subarray(y * width + first, y * width + end).some((v) => v > 127); });
      keep(subject);
      if (item.kind === 'brush') { line(item.points, item.size / 2 + GROW + 0.5, 0); return; }
      const angle = item.angle * Math.PI / 180;
      quad([item.cx, item.cy], [Math.cos(angle), Math.sin(angle)], [item.w / 2 + GROW, item.h / 2 + GROW], {});
    }

    // Brings the mask of a picture in line with an edit. It leaves another program and target bound, so it says whether it drew anything.
    function follow(picture, { cutout: { strokes }, redact }) {
      const cut = cuts.get(picture.texture) ?? begin(picture, redact), { mask } = picture, k = mask.width / picture.width;
      if (cut.strokes === strokes && cut.redact === redact) return false;
      const more = cut.strokes && same(cut.redact, redact) ? added(cut.strokes, strokes) : null;
      const target = gl.createFramebuffer();
      gl.useProgram(prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cut.made, 0);
      gl.viewport(0, 0, mask.width, mask.height);
      gl.uniform2f(uniform.uSize, mask.width, mask.height);
      if (!more) {
        gl.bindTexture(gl.TEXTURE_2D, cut.base);
        quad([mask.width / 2, mask.height / 2], [1, 0], [mask.width / 2, mask.height / 2], { whole: true });
      }
      gl.enable(gl.BLEND);
      if (!more) for (const item of redact) drawRedaction(scaled(item, k), mask);
      gl.colorMask(false, true, false, false);
      for (const stroke of more ?? strokes) {
        keep(stroke.keep);
        line(stroke.points.map(([x, y]) => [x * k, y * k]), stroke.size * k / 2, stroke.softness);
      }
      gl.colorMask(true, true, true, true);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.bindTexture(gl.TEXTURE_2D, cut.made);
      gl.generateMipmap(gl.TEXTURE_2D);
      Object.assign(cut, { strokes, redact });
      return true;
    }

    function drop(of) {
      const cut = cuts.get(of);
      if (cut) for (const made of [cut.base, cut.made, cut.front, cut.back]) gl.deleteTexture(made);
      cuts.delete(of);
    }

    // textures(of): the mask and the two colours of a picture, for the shader that draws it; of null, stand-ins that hold nothing.
    return { follow, drop, textures: (of) => { const cut = cuts.get(of); return cut ? [cut.made, cut.front, cut.back] : blank; } };
  }

  window.editorMask = { create, spread, added };
})();
