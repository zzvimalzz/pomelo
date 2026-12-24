// SPDX-License-Identifier: AGPL-3.0-or-later
// The WebGL2 side of the editor: a picture becomes a texture, and a frame draws it into the canvas at a zoom and a place. Only the pixels
// on screen are ever computed, whatever the picture's size. Saving draws the same shader at full size into a canvas that is not shown. A classic script that adds window.editorRender.
(() => {
  const { vertex, fragment, blur } = window.editorShaders;
  const geometryOf = window.editorGeometry;
  const MIPMAP_BELOW = 0.5;
  // The wide blur of a picture: the longest side it is made at, and the sigma as a share of that side. It holds no fine detail, so a
  // small copy says as much and costs less.
  const BLUR = { longest: 256, sigma: 0.03 };
  const { BANDS, REGIONS, neutral, adjusted, effective } = window.editorModel;
  const { lut } = window.editorCurves;
  const { changed } = window.editorBurn;
  const { burnIn } = window.editorMarks;
  const PATCH_BYTES = 16 * 1048576;
  const NEUTRAL_CURVE = JSON.stringify(neutral().curve);
  const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const hueColour = (hue) => [5, 3, 1].map((n) => { const k = (n + hue / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); });

  // The outline of a cut-out moves by its edge value in pixels of a picture this long.
  const EDGE_LONGEST = 1600;

  function program(gl, source, around = vertex) {
    const build = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const p = gl.createProgram();
    gl.attachShader(p, build(gl.VERTEX_SHADER, around));
    gl.attachShader(p, build(gl.FRAGMENT_SHADER, source));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  // Null when the page has no WebGL2.
  function create(canvas) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    const prog = program(gl, fragment);
    const blurProg = program(gl, blur);
    const locate = (of, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(of, name)]));
    const uniform = locate(prog, ['uSource', 'uCanvas', 'uOrigin', 'uOut', 'uZoom', 'uGeom', 'uFlip', 'uVeil', 'uOn', 'uGain', 'uTone', 'uContrast', 'uColour', 'uUse', 'uLut', 'uMixer', 'uShade', 'uBalance', 'uWide', 'uLocal', 'uFinish', 'uCut', 'uMask', 'uEdge', 'uFront', 'uBack']);
    const blurUniform = locate(blurProg, ['uSize', 'uStep', 'uSigma', 'uFromPicture']);
    const blurred = new Map();
    const burned = new Map();
    const maxSide = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.useProgram(prog);
    gl.uniform1i(uniform.uSource, 0);
    gl.uniform1i(uniform.uLut, 1);
    gl.uniform1i(uniform.uWide, 2);
    gl.uniform1i(uniform.uMask, 3);
    gl.uniform1i(uniform.uFront, 4);
    gl.uniform1i(uniform.uBack, 5);
    const masks = window.editorMask.create(gl, { program: (around, source) => program(gl, source, around), sample: (picture, redact, longest) => sample(picture, { ...neutral(), redact }, longest) });
    gl.clearColor(0, 0, 0, 0);

    function sheet(width, height) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    }

    // The picture's luminance, blurred along the rows and then down the columns. The picture is read through its mipmaps, so a large
    // one shrinks without aliasing.
    function soften(source, width, height) {
      const { longest, sigma } = BLUR;
      const k = Math.min(1, longest / Math.max(width, height));
      const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
      const half = sheet(w, h), done = sheet(w, h);
      const target = gl.createFramebuffer();
      gl.useProgram(blurProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(blurUniform.uSize, w, h);
      gl.uniform1f(blurUniform.uSigma, sigma * Math.max(w, h));
      for (const [from, to, step, fromPicture] of [[source, half, [1 / w, 0], 1], [half, done, [0, 1 / h], 0]]) {
        gl.bindTexture(gl.TEXTURE_2D, from);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
        gl.uniform2f(blurUniform.uStep, ...step);
        gl.uniform1f(blurUniform.uFromPicture, fromPicture);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteTexture(half);
      gl.useProgram(prog);
      return done;
    }

    // Below 50 % zoom plain linear filtering aliases badly; above it the mipmaps only blur. The mipmaps and the blurred copy depend on the
    // source and its redactions alone, so no slider ever makes them again.
    function derive(texture, width, height) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.deleteTexture(blurred.get(texture) ?? null);
      blurred.set(texture, soften(texture, width, height));
    }

    // Replaces the pixels that change when the redactions go from the ones in the texture to `redact`. Everything the shader reads comes
    // from the texture, so nothing drawn or saved has seen what is under them. Returns whether there was anything to replace.
    function burn(texture, { width, height, pixels }, redact) {
      const boxes = changed(burned.get(texture), redact, width, height);
      burned.set(texture, redact);
      if (!boxes.length) return false;
      const layer = window.editorBurn.create({ width, height, pixels }, redact);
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
    function follow(picture, edit) {
      if (burned.get(picture.texture) !== edit.redact && burn(picture.texture, picture, edit.redact)) derive(picture.texture, picture.width, picture.height);
      if (edit.cutout && masks.follow(picture, edit)) gl.useProgram(prog);
    }

    function upload(picture, redact) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, picture.width, picture.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture.pixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      burned.set(texture, []);
      burn(texture, picture, redact);
      derive(texture, picture.width, picture.height);
      return texture;
    }

    function drop(texture) {
      gl.deleteTexture(blurred.get(texture) ?? null);
      blurred.delete(texture);
      burned.delete(texture);
      masks.drop(texture);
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

    // The adjustments of an edit as the shader wants them. White balance is scaled to keep the luminance, so Temperature and Tint change
    // the colour and not the brightness.
    function adjustments(edit) {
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
    function cutting(picture, { cutout }, zoom, seen) {
      masks.textures(cutout && picture.texture).forEach((texture, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, texture); });
      const reach = cutout ? cutout.edge * Math.max(picture.width, picture.height) / EDGE_LONGEST : 0;
      gl.uniform3f(uniform.uCut, cutout ? 1 : 0, cutout ? Math.max(0, Math.log2(picture.mask.width / picture.width / zoom)) : 0, seen);
      gl.uniform2f(uniform.uEdge, reach / picture.width, reach / picture.height);
    }

    // picture: { texture, width, height, pixels, mask }, the mask as cut-out.js keeps it; edit: the picture's redactions, its cut-out, its turn, flips, level
    // and crop (its geometry) and its adjustments; zoom: target pixels for each picture pixel; x, y: the shown picture's top-left corner on the target; flip: draw the rows
    // from the bottom, for reading the pixels back; veil: how much of what the crop leaves out is drawn round it, darkened (0 to 1); seen: how much of a
    // removed background is drawn (0 to 1); size: the target, the canvas unless given. A null picture clears the canvas.
    function draw(picture, { edit, zoom, x, y, flip = false, veil = 0, seen = 0, size = [canvas.width, canvas.height] }) {
      if (picture) follow(picture, edit);
      gl.viewport(0, 0, size[0], size[1]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!picture) return;
      const { geometry } = edit;
      cutting(picture, edit, zoom, seen);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, blurred.get(picture.texture));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, picture.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, zoom < MIPMAP_BELOW ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.uniform2f(uniform.uCanvas, size[0], size[1]);
      gl.uniform2f(uniform.uOrigin, x, y);
      // In the crop view the frame is not rounded to whole pixels: at a large zoom it would move in steps.
      gl.uniform2f(uniform.uOut, ...(veil ? geometryOf.cutSize : geometryOf.outputSize)(geometry, picture.width, picture.height));
      gl.uniform1f(uniform.uZoom, zoom);
      gl.uniformMatrix3fv(uniform.uGeom, false, geometryOf.matrix(geometry, picture.width, picture.height));
      gl.uniform1f(uniform.uFlip, flip ? 1 : 0);
      gl.uniform1f(uniform.uVeil, veil);
      adjustments(effective(edit));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function read(width, height) {
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }

    // The picture as the edit shows it, as { width, height, rgba } with the top row first. `size` is the most pixels along the long
    // side of a copy of the whole picture, or [width, height] of a box the picture fills, cut about its middle. It is drawn off screen,
    // so the canvas is left as it was.
    function sample(picture, edit, size) {
      // Before the target is bound: the blurred copy and the mask are made with targets of their own.
      follow(picture, edit);
      const [w, h] = geometryOf.outputSize(edit.geometry, picture.width, picture.height);
      const [width, height] = Array.isArray(size) ? size : [w, h].map((side) => Math.max(1, Math.round(side * Math.min(1, size / Math.max(w, h)))));
      const zoom = Math.max(width / w, height / h);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      draw(picture, { edit, zoom, x: (width - w * zoom) / 2, y: (height - h * zoom) / 2, flip: true, size: [width, height] });
      const rgba = read(width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteTexture(texture);
      return { width, height, rgba };
    }

    const release = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { fits: (width, height) => width <= maxSide && height <= maxSide, upload, drop, draw, read, sample, release };
  }

  // picture: { width, height, pixels, mask }. Returns the picture as it is shown, as { width, height, rgba } with the top row first, and as
  // `marked` how many ms its marks took. The pixels are read in the task that draws them, because the browser may clear a canvas after it has
  // been shown.
  function exportPixels(picture, edit) {
    const [width, height] = geometryOf.outputSize(edit.geometry, picture.width, picture.height);
    const renderer = create(new OffscreenCanvas(width, height));
    if (!renderer) throw new Error('no WebGL2');
    try {
      const texture = renderer.upload(picture, edit.redact);
      renderer.draw({ ...picture, texture }, { edit, zoom: 1, x: 0, y: 0, flip: true });
      const shown = { width, height, rgba: renderer.read(width, height) }, started = performance.now();
      burnIn(shown, edit.marks, geometryOf.places(edit.geometry, picture.width, picture.height));
      return { ...shown, marked: Math.round(performance.now() - started) };
    } finally {
      renderer.release();
    }
  }

  window.editorRender = { create, exportPixels };
})();
