// SPDX-License-Identifier: AGPL-3.0-or-later
// The WebGL2 side of the editor: a picture becomes a texture, and a frame draws it into the canvas at a zoom and a place. Only the pixels
// on screen are ever computed, whatever the picture's size. Saving draws the same shader at full size into a canvas that is not shown. A classic script that adds window.editorRender.
(() => {
  const { vertex, fragment, blur } = window.editorShaders;
  const geometryOf = window.editorGeometry;
  const MIPMAP_BELOW = 0.5;
  // The two blurs of a picture: the longest side they are made at, and the sigma as a share of that side. The wide one holds no fine
  // detail, so a small copy says as much and costs a sixteenth.
  const BLURS = [{ longest: 1024, sigma: 0.006 }, { longest: 256, sigma: 0.03 }];
  const { BANDS, REGIONS, neutral, adjusted, effective } = window.editorModel;
  const { lut } = window.editorCurves;
  const NEUTRAL_CURVE = JSON.stringify(neutral().curve);
  const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const hueColour = (hue) => [5, 3, 1].map((n) => { const k = (n + hue / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); });

  function program(gl, source) {
    const build = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const p = gl.createProgram();
    gl.attachShader(p, build(gl.VERTEX_SHADER, vertex));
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
    const uniform = locate(prog, ['uSource', 'uCanvas', 'uOrigin', 'uOut', 'uZoom', 'uGeom', 'uFlip', 'uVeil', 'uOn', 'uGain', 'uTone', 'uContrast', 'uColour', 'uUse', 'uLut', 'uMixer', 'uShade', 'uBalance', 'uNear', 'uWide', 'uLocal', 'uFinish']);
    const blurUniform = locate(blurProg, ['uSize', 'uStep', 'uSigma', 'uFromPicture']);
    const blurred = new Map();
    const maxSide = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.useProgram(prog);
    gl.uniform1i(uniform.uSource, 0);
    gl.uniform1i(uniform.uLut, 1);
    gl.uniform1i(uniform.uNear, 2);
    gl.uniform1i(uniform.uWide, 3);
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
    function soften(source, width, height, { longest, sigma }) {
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

    // Mipmaps are built once; below 50 % zoom plain linear filtering aliases badly, above it the mipmaps only blur. The blurred copies
    // depend on the source alone, so they are made here and no slider ever blurs again.
    function upload(width, height, pixels) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      blurred.set(texture, BLURS.map((size) => soften(texture, width, height, size)));
      return texture;
    }

    function drop(texture) {
      for (const copy of blurred.get(texture) ?? []) gl.deleteTexture(copy);
      blurred.delete(texture);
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

    // picture: { texture, width, height }; edit: the picture's turn, flips, level and crop (its geometry) and its adjustments; zoom: target
    // pixels for each picture pixel; x, y: the shown picture's top-left corner on the target; flip: draw the rows from the bottom, for
    // reading the pixels back; veil: how much of what the crop leaves out is drawn round it, darkened (0 to 1); size: the target, the
    // canvas unless given. A null picture clears the canvas.
    function draw(picture, { edit, zoom, x, y, flip = false, veil = 0, size = [canvas.width, canvas.height] }) {
      gl.viewport(0, 0, size[0], size[1]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!picture) return;
      const { geometry } = edit;
      blurred.get(picture.texture).forEach((copy, n) => {
        gl.activeTexture(gl.TEXTURE2 + n);
        gl.bindTexture(gl.TEXTURE_2D, copy);
      });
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

  // picture: { width, height, pixels }. Returns the picture as it is shown, as { width, height, rgba } with the top row first. The
  // pixels are read in the task that draws them, because the browser may clear a canvas after it has been shown.
  function exportPixels(picture, edit) {
    const [width, height] = geometryOf.outputSize(edit.geometry, picture.width, picture.height);
    const renderer = create(new OffscreenCanvas(width, height));
    if (!renderer) throw new Error('no WebGL2');
    try {
      const texture = renderer.upload(picture.width, picture.height, picture.pixels);
      renderer.draw({ texture, width: picture.width, height: picture.height }, { edit, zoom: 1, x: 0, y: 0, flip: true });
      return { width, height, rgba: renderer.read(width, height) };
    } finally {
      renderer.release();
    }
  }

  window.editorRender = { create, exportPixels };
})();
