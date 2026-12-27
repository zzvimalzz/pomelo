// SPDX-License-Identifier: AGPL-3.0-or-later
// The WebGL2 side of the editor: a picture becomes a texture, and a frame draws it into the canvas at a zoom and a place. Only the pixels
// on screen are ever computed, whatever the picture's size. Saving draws the same shader at full size into a canvas that is not shown. A classic script that adds window.editorRender.
(() => {
  const { vertex, blur } = window.editorShaders;
  const { build, locate, createPicture } = window.editorPrograms;
  const geometryOf = window.editorGeometry;
  const MIPMAP_BELOW = 0.5;
  // The wide blur of a picture: the longest side it is made at, and the sigma as a share of that side. It holds no fine detail, so a
  // small copy says as much and costs less.
  const BLUR = { longest: 256, sigma: 0.03 };
  const { BANDS, REGIONS, neutral, adjusted, effective } = window.editorModel;
  const { lut } = window.editorCurves;
  const { changed, scaled } = window.editorBurn;
  const { burnIn } = window.editorMarks;
  const backdrops = window.editorBackdropDraw;
  const { isNone, pageOf, outlineOf } = window.editorBackdropModel;
  // A picture to save is drawn in parts of at most this side: with room round it, it can be larger than the graphics card draws at once.
  const PART = 8192;
  const PATCH_BYTES = 16 * 1048576;
  const NEUTRAL_CURVE = JSON.stringify(neutral().curve);
  const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const hueColour = (hue) => [5, 3, 1].map((n) => { const k = (n + hue / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); });

  // The outline of a cut-out moves by its edge value in pixels of a picture this long.
  const EDGE_LONGEST = 1600;

  // Where the pixels of a picture's texture come from: a collage that is being changed has a `draft`, a smaller one, and the shader takes a picture of any size.
  const sourceOf = (picture) => picture.draft ?? picture;
  const shownSize = ({ geometry }, { width, height }) => geometryOf.outputSize(geometry, width, height);

  // Null when the page has no WebGL2.
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    const blurProg = build(gl, vertex, blur), blurUniform = locate(gl, blurProg, ['uSize', 'uStep', 'uSigma', 'uTake']);
    const shader = createPicture(gl);
    const blurred = new Map();
    const burned = new Map();
    const maxSide = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const masks = window.editorMask.create(gl, { program: (around, source) => build(gl, around, source), sample: (picture, redact, longest) => sample(picture, { ...neutral(), redact }, longest) });
    const backs = backdrops.create(gl, { copy, smooth: (texture, width, height, sigma) => smooth(texture, width, height, sigma, 2, gl.RGBA8, gl.RGBA), neutral, shownSize });
    gl.clearColor(0, 0, 0, 0);

    function sheet(width, height, inside = gl.RGBA8, format = gl.RGBA) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, width, height, 0, format, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    }

    // A texture under a blur of `sigma` pixels, along the rows and then down the columns, in w by h pixels. It is read through its mipmaps, so a large one
    // shrinks without aliasing. take: as in the shader.
    function smooth(source, w, h, sigma, take, inside, format) {
      const half = sheet(w, h, inside, format), done = sheet(w, h, inside, format);
      const target = gl.createFramebuffer();
      gl.useProgram(blurProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(blurUniform.uSize, w, h);
      gl.uniform1f(blurUniform.uSigma, sigma);
      for (const [from, to, step, takes] of [[source, half, [1 / w, 0], take], [half, done, [0, 1 / h], 0]]) {
        gl.bindTexture(gl.TEXTURE_2D, from);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
        gl.uniform2f(blurUniform.uStep, ...step);
        gl.uniform1i(blurUniform.uTake, takes);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteTexture(half);
      return done;
    }

    function soften(source, width, height) {
      const k = Math.min(1, BLUR.longest / Math.max(width, height));
      const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
      return smooth(source, w, h, BLUR.sigma * Math.max(w, h), 1, gl.R8, gl.RED);
    }

    // Below 50 % zoom plain linear filtering aliases badly; above it the mipmaps only blur. The mipmaps and the blurred copy depend on the
    // source and its redactions alone, so no slider ever makes them again.
    function derive(texture, { width, height }) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.deleteTexture(blurred.get(texture) ?? null);
      blurred.set(texture, soften(texture, width, height));
    }

    // Replaces the pixels that change when the redactions go from the ones in the texture to `redact`. Everything the shader reads comes
    // from the texture, so nothing drawn or saved has seen what is under them. Returns whether there was anything to replace.
    function burn(texture, picture, redact) {
      const source = sourceOf(picture), { width, height } = source, fit = (items) => (source === picture ? items : items.map((item) => scaled(item, width / picture.width)));
      const boxes = changed(fit(burned.get(texture)), fit(redact), width, height);
      burned.set(texture, redact);
      if (!boxes.length) return false;
      const layer = window.editorBurn.create(source, fit(redact));
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const { x, y, w, h } of boxes) {
        const rows = Math.max(1, Math.floor(PATCH_BYTES / (w * 4)));
        for (let top = y; top < y + h; top += rows) {
          const tall = Math.min(rows, y + h - top);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, x, top, w, tall, gl.RGBA, gl.UNSIGNED_BYTE, layer.patch({ x, y: top, w, h: tall }));
        }
      }
      return true;
    }
    // w, h: the shown picture.
    function follow(picture, edit, [w, h] = shownSize(edit, picture)) {
      if (burned.get(picture.texture) !== edit.redact && burn(picture.texture, picture, edit.redact)) derive(picture.texture, sourceOf(picture));
      if (edit.cutout) masks.follow(picture, edit);
      if (!isNone(edit.backdrop)) backs.prepare(picture, edit, w, h);
    }

    function upload(picture, redact) {
      const texture = gl.createTexture(), source = sourceOf(picture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (source.canvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source.canvas);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.pixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      burned.set(texture, []);
      burn(texture, picture, redact);
      derive(texture, source);
      return texture;
    }

    function drop(texture) {
      gl.deleteTexture(blurred.get(texture) ?? null);
      blurred.delete(texture);
      burned.delete(texture);
      masks.drop(texture);
      backs.drop();
      gl.deleteTexture(texture);
    }

    // The curves live in a texture of their own, on unit 1, which is made again only when a curve changes.
    const lutTexture = gl.createTexture();
    let lutShown = null;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lutTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);

    function curves(curve) {
      const key = JSON.stringify(curve);
      if (key !== lutShown) {
        lutShown = key;
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut(curve));
        gl.activeTexture(gl.TEXTURE0);
      }
      return key !== NEUTRAL_CURVE;
    }

    // The adjustments of an edit as the shader wants them, put in its places (uniform). White balance is scaled to keep the luminance, so Temperature and Tint change
    // the colour and not the brightness.
    function adjustments(uniform, edit) {
      const t = edit.temperature / 100, n = edit.tint / 100;
      const balance = [1 + 0.3 * t, 1 - 0.25 * n, 1 - 0.3 * t];
      const scale = 2 ** edit.exposure / (0.2126 * balance[0] + 0.7152 * balance[1] + 0.0722 * balance[2]);
      const black = -edit.blacks / 100 * 0.15;
      gl.uniform1f(uniform.uOn, adjusted(edit) ? 1 : 0);
      gl.uniform3f(uniform.uGain, ...balance.map((v) => v * scale));
      gl.uniform4f(uniform.uTone, edit.highlights / 100 * 0.35, edit.shadows / 100 * 0.35, black, 1 - edit.whites / 100 * 0.15);
      gl.uniform1f(uniform.uContrast, edit.contrast / 100);
      gl.uniform2f(uniform.uColour, edit.vibrance / 100, 1 + edit.saturation / 100);
      const { grading, mixer } = edit;
      // What each region adds is its colour with the brightness taken out, so grading tints and does not lighten or darken.
      const shade = REGIONS.map((region) => { const c = hueColour(grading[region].hue), l = luma(c); return c.map((v) => (v - l) * grading[region].amount / 100 * 0.25); });
      const moves = BANDS.flatMap((band) => [mixer[band].hue, mixer[band].sat, mixer[band].lum]);
      gl.uniform3f(uniform.uUse, curves(edit.curve) ? 1 : 0, moves.some((v) => v !== 0) ? 1 : 0, REGIONS.some((region) => grading[region].amount > 0) ? 1 : 0);
      gl.uniform3fv(uniform.uMixer, moves);
      gl.uniform3fv(uniform.uShade, shade.flat());
      gl.uniform1f(uniform.uBalance, grading.balance);
      gl.uniform4f(uniform.uLocal, edit.clarity / 100, edit.dehaze / 100, edit.sharpen / 100, edit.noise / 100);
      gl.uniform3f(uniform.uFinish, edit.fade / 100, edit.vignette / 100, edit.grain / 100);
    }

    // How the background is removed. seen: how much of it stays in sight.
    function cutting(uniform, picture, { cutout }, zoom, seen) {
      masks.textures(cutout && picture.texture).forEach((texture, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, texture); });
      const reach = cutout ? cutout.edge * Math.max(picture.width, picture.height) / EDGE_LONGEST : 0;
      gl.uniform3f(uniform.uCut, cutout ? 1 : 0, cutout ? Math.max(0, Math.log2(picture.mask.width / picture.width / zoom)) : 0, seen);
      gl.uniform2f(uniform.uEdge, reach / picture.width, reach / picture.height);
    }

    // picture: { texture, width, height, pixels, mask }, the mask as cut-out.js keeps it; edit: the picture's redactions, its cut-out, its turn, flips, level
    // and crop (its geometry) and its adjustments; zoom: target pixels for each picture pixel; x, y: the shown picture's top-left corner on the target; flip: draw the rows
    // from the bottom, for reading the pixels back; veil: how much of what the crop leaves out is drawn round it, darkened (0 to 1); seen: how much of a
    // removed background is drawn (0 to 1); size: the target, the canvas unless given.
    function draw(picture, { edit, zoom, x, y, flip = false, veil = 0, seen = 0, size = null }) {
      const { geometry } = edit;
      // In the crop view the frame is not rounded to whole pixels: at a large zoom it would move in steps.
      const [w, h] = veil ? geometryOf.cutSize(geometry, picture.width, picture.height) : shownSize(edit, picture);
      follow(picture, edit, [w, h]);
      if (!size) backs.trim(edit);
      size ??= [canvas.width, canvas.height];
      gl.viewport(0, 0, size[0], size[1]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const framed = !isNone(edit.backdrop), uniform = shader.use(framed);
      cutting(uniform, picture, edit, zoom, seen);
      if (framed) backs.set(uniform, picture, edit, w, h, zoom);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, blurred.get(picture.texture));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, picture.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, zoom < MIPMAP_BELOW ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.uniform2f(uniform.uCanvas, size[0], size[1]);
      gl.uniform2f(uniform.uOrigin, x, y);
      gl.uniform2f(uniform.uOut, w, h);
      gl.uniform1f(uniform.uZoom, zoom);
      gl.uniformMatrix3fv(uniform.uGeom, false, geometryOf.matrix(geometry, picture.width, picture.height));
      gl.uniform1f(uniform.uFlip, flip ? 1 : 0);
      gl.uniform1f(uniform.uVeil, veil);
      adjustments(uniform, effective(edit));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // The pixels of what was drawn last, put into those of a wider picture when it is a part of one: `row` is the width of that, and left and top the part's place in it.
    function read(width, height, pixels = new Uint8Array(width * height * 4), row = width, left = 0, top = 0) {
      gl.pixelStorei(gl.PACK_ROW_LENGTH, row);
      gl.pixelStorei(gl.PACK_SKIP_PIXELS, left);
      gl.pixelStorei(gl.PACK_SKIP_ROWS, top);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }

    // Draws the picture as the edit shows it into a texture of its own, so the canvas is left as it was. drawn(): called while that is the target. x, y: as in draw.
    function copy(picture, edit, width, height, zoom, x, y, drawn = () => {}) {
      // Before the target is bound: the blurred copies and the mask are made with targets of their own.
      follow(picture, edit);
      const texture = sheet(width, height), target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      draw(picture, { edit, zoom, x, y, flip: true, size: [width, height] });
      drawn();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      return texture;
    }

    // The picture on its page as the edit shows it, as { width, height, rgba } with the top row first. `size` is the most pixels along the long
    // side of a copy of the whole page, or [width, height] of a box the page fills, cut about its middle.
    function sample(picture, edit, size) {
      const page = pageOf(edit.backdrop, ...shownSize(edit, picture)), sides = [page.width, page.height];
      const [width, height] = Array.isArray(size) ? size : sides.map((side) => Math.max(1, Math.round(side * Math.min(1, size / Math.max(...sides)))));
      const zoom = Math.max(width / page.width, height / page.height);
      let rgba = null;
      gl.deleteTexture(copy(picture, edit, width, height, zoom, (width - page.width * zoom) / 2 + page.x * zoom, (height - page.height * zoom) / 2 + page.y * zoom, () => { rgba = read(width, height); }));
      return { width, height, rgba };
    }

    const release = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { fits: (width, height) => width <= maxSide && height <= maxSide, upload, drop, draw, read, sample, warm: shader.warm, release };
  }

  // picture: { width, height, pixels, mask, alpha }. Returns the picture on its page as it is shown, as { width, height, rgba } with the top row first, and as
  // `marked` how many ms its marks took. Each part is read in the task that draws it, because the browser may clear a canvas after it has been shown.
  function exportPixels(picture, edit) {
    const [w, h] = shownSize(edit, picture), { width, height, x, y } = pageOf(edit.backdrop, w, h);
    const renderer = create(new OffscreenCanvas(Math.min(width, PART), Math.min(height, PART)));
    if (!renderer) throw new Error('no WebGL2');
    try {
      const drawn = { ...picture, texture: renderer.upload(picture, edit.redact) }, shown = { width, height, rgba: new Uint8Array(width * height * 4) };
      for (let top = 0; top < height; top += PART) for (let left = 0; left < width; left += PART) {
        const size = [Math.min(PART, width - left), Math.min(PART, height - top)];
        renderer.draw(drawn, { edit, zoom: 1, x: x - left, y: y - top, flip: true, size });
        renderer.read(...size, shown.rgba, width, left, top);
      }
      const started = performance.now();
      burnIn(shown, edit.marks, geometryOf.places(edit.geometry, picture.width, picture.height), { x, y, w, h, outline: outlineOf(edit, w, h) });
      return { ...shown, marked: Math.round(performance.now() - started) };
    } finally {
      renderer.release();
    }
  }

  window.editorRender = { create, exportPixels };
})();
