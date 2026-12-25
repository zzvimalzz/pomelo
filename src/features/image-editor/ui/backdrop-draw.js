// SPDX-License-Identifier: AGPL-3.0-or-later
// Draws what is behind and round a picture: the part of the picture shader that does it, and the small blurred copies it reads. They are made with the picture shader
// itself, so they hold nothing of what is under a redaction. A classic script that adds window.editorBackdropDraw.
(() => {
  const { NONE, GRADIENTS, laid, cornerOf, shadows, coverOf } = window.editorBackdropModel;
  // Pictures the user added as backgrounds, by the id a fill names. They last as long as the window.
  const pictures = new Map();
  // A blurred copy is made at the size where its blur has this sigma, in pixels: enough that enlarging it shows no steps, and no more work than that. MOST: its longest side.
  const SIGMA = 6, MOST = 320;
  // The sigma as a share of the longer side of the picture, and the factor of the saturation.
  const SOFT = { blur: [0.03, 1.1], glow: [0.12, 1.5] };
  // The light on the edge: its width as a share of the short side.
  const HAIRLINE = 0.0025;
  // From this many sigmas on, a shadow is weaker than one level.
  const REACH = 3;
  const KINDS = { colour: 1, gradient: 1, blur: 2, glow: 2, picture: 2 };
  const FIRST_UNIT = 6;

  // uSheet: the picture's top left corner on its page, then the size of the page. uRim: how far a corner reaches, the power of its curve, and the width and the strength
  // of the light on the edge. uCast: of each shadow, how far it is moved, its sigma and its strength. uMapped: 1 when the outline is not a rounded rectangle, so the
  // shadows are read from uCastMap, with uCastPlace the margin round the picture and the scale of each. uCastTone: the colours of the picture, blurred, for a tinted
  // shadow, and uTint how much of them it takes. Of the fill that goes and the one that comes: uFill (0 none, 1 colours, 2 a texture), uFillColour, uFillSpot (where the
  // glow is, or the middle of what is seen of the texture), uFillCover (how much of the texture the page shows), uFillLevel (its mipmap and its saturation). uShare: how far the second has replaced the first. All
  // lengths are pixels of the picture.
  const glsl = `
uniform vec4 uSheet;
uniform vec4 uRim;
uniform vec4 uCast[2];
uniform float uMapped;
uniform vec3 uCastPlace[2];
uniform sampler2D uCastMap0;
uniform sampler2D uCastMap1;
uniform sampler2D uCastTone;
uniform float uTint;
uniform int uFill[2];
uniform vec3 uFillColour[6];
uniform vec2 uFillSpot[2];
uniform vec2 uFillCover[2];
uniform vec2 uFillLevel[2];
uniform sampler2D uFillMap0;
uniform sampler2D uFillMap1;
uniform float uShare;
// The alpha that is there without a fill is 0. A picture with clear parts lies on white.
vec4 fillAt(int i, sampler2D map, vec2 at) {
  if (uFill[i] == 0) return vec4(0.0);
  if (uFill[i] == 2) {
    vec4 c = textureLod(map, (at - 0.5) * uFillCover[i] + uFillSpot[i], uFillLevel[i].x);
    c.rgb += 1.0 - c.a;
    return vec4(clamp(mix(vec3(dot(c.rgb, LUMA)), c.rgb, uFillLevel[i].y), 0.0, 1.0), 1.0);
  }
  vec2 size = uSheet.zw, along = size * vec2(0.6, 1.0);
  vec3 c = mix(uFillColour[i * 3], uFillColour[i * 3 + 1], dot(at * size, along) / dot(size, along));
  float glow = smoothstep(1.0, 0.0, length((at - uFillSpot[i]) * size) / (max(size.x, size.y) * 0.75));
  return vec4(mix(c, uFillColour[i * 3 + 2], glow), 1.0);
}
// How far a point is outside the rounded outline of the picture; less than 0 inside it.
float outside(vec2 p) {
  vec2 v = abs(p - uOut * 0.5) - uOut * 0.5 + uRim.x;
  if (v.x <= 0.0 || v.y <= 0.0) return max(v.x, v.y) - uRim.x;
  vec2 w = v / uRim.x;
  float far = pow(pow(w.x, uRim.y) + pow(w.y, uRim.y), 1.0 / uRim.y);
  return (far - 1.0) * uRim.x / length(pow(w / far, vec2(uRim.y - 1.0)));
}
vec2 erf2(vec2 x) {
  vec2 a = abs(x);
  vec2 d = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
  d *= d;
  return sign(x) * (1.0 - 1.0 / (d * d));
}
// A rounded rectangle under a Gaussian blur. Across, the blur of a row is a difference of two error functions; down, four rows stand for all of them, which is a few
// levels off at worst.
float shadowOf(vec2 p, float sigma) {
  vec2 middle = uOut * 0.5;
  p -= middle;
  float low = p.y - middle.y, high = p.y + middle.y, first = clamp(-3.0 * sigma, low, high), last = clamp(3.0 * sigma, low, high), apart = (last - first) / 4.0, sum = 0.0;
  if (apart <= 0.0 || abs(p.x) > middle.x + 3.0 * sigma) return 0.0;
  for (int i = 0; i < 4; i++) {
    float y = first + (float(i) + 0.5) * apart, over = max(abs(p.y - y) - middle.y + uRim.x, 0.0) / max(uRim.x, 0.001);
    float reach = middle.x - uRim.x * (1.0 - pow(1.0 - pow(min(over, 1.0), uRim.y), 1.0 / uRim.y));
    vec2 row = erf2((p.x + vec2(-reach, reach)) * 0.70710678 / sigma);
    sum += (row.y - row.x) * 0.5 * exp(-0.5 * y * y / (sigma * sigma)) * apart / (2.50662827 * sigma);
  }
  return sum;
}
float shadeAt(int i, sampler2D map, vec2 p) {
  if (uCast[i].w <= 0.0) return 0.0;
  p -= uCast[i].xy;
  return uCast[i].w * (uMapped > 0.5 ? textureLod(map, (p + uCastPlace[i].x) * uCastPlace[i].yz, 0.0).a : shadowOf(p, uCast[i].z));
}
// The pixel c of the picture, or of the room round it, with its corners cut off and the shadows and the fill under it. p: the point, from the picture's top left corner.
vec4 onPage(vec4 c, vec2 p, bool kept) {
  vec2 at = (p + uSheet.xy) / uSheet.zw;
  if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) return kept ? vec4(0.0) : c;
  if (kept && (uRim.x > 0.0 || uRim.w > 0.0)) {
    float far = outside(p), down = p.y / uOut.y;
    float light = uRim.w * (down < 0.35 ? mix(0.95, 0.4, down / 0.35) : mix(0.4, 0.25, (down - 0.35) / 0.65));
    c.rgb = mix(c.rgb, vec3(1.0), light * clamp(0.5 + (far + uRim.z) * uZoom, 0.0, 1.0));
    c.a *= clamp(0.5 - far * uZoom, 0.0, 1.0);
  }
  if (c.a >= 1.0) return c;
  vec4 under = fillAt(1, uFillMap1, at);
  if (uShare < 1.0) under = mix(fillAt(0, uFillMap0, at), under, uShare);
  float tight = shadeAt(0, uCastMap0, p), wide = shadeAt(1, uCastMap1, p);
  if (tight + wide > 0.0) {
    vec3 shade = vec3(0.055, 0.059, 0.11);
    if (uTint > 0.0) { vec4 tone = textureLod(uCastTone, vec2(0.5), 16.0); shade = mix(shade, tone.rgb / max(tone.a, 0.001) * 0.42, uTint); }
    under = mix(mix(under, vec4(shade, 1.0), tight), vec4(shade, 1.0), wide);
  }
  if (under.a <= 0.0) return c;
  // Less than a level of grain, which breaks up the steps of a slow gradient and leaves a plain colour as it is.
  float grain = speck(ivec2(gl_FragCoord.xy)) * 0.98 / 255.0;
  float whole = c.a + under.a * (1.0 - c.a);
  vec3 mixed = c.rgb * c.a + under.rgb * (1.0 - c.a);
  return vec4(mixed / whole + grain, under.a < 1.0 ? whole + grain : 1.0);
}`;
  const UNIFORMS = ['uSheet', 'uRim', 'uCast', 'uMapped', 'uCastPlace', 'uTint', 'uFill', 'uFillColour', 'uFillSpot', 'uFillCover', 'uFillLevel', 'uShare'];
  const UNITS = { uFillMap0: FIRST_UNIT, uFillMap1: FIRST_UNIT + 1, uCastMap0: FIRST_UNIT + 2, uCastMap1: FIRST_UNIT + 3, uCastTone: FIRST_UNIT + 4 };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

  // copy(picture, edit, width, height, zoom, x, y): a texture of that size with the picture as the edit shows it. smooth(texture, width, height, sigma): a
  // blurred copy of one, its colours multiplied by its alpha. shownSize(edit, picture): the picture after its turn and crop, in pixels.
  function create(gl, { copy, smooth, neutral, shownSize }) {
    const none = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, none);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

    // The textures made so far, by name, with what each was made from.
    const made = new Map();
    function forget(name) {
      gl.deleteTexture(made.get(name).texture);
      made.delete(name);
    }
    function kept(name, parts, make) {
      const had = made.get(name);
      if (had && had.parts.length === parts.length && had.parts.every((part, i) => part === parts[i])) return had;
      const next = { ...make(), parts };
      if (had) forget(name);
      made.set(name, next);
      return next;
    }

    // The picture's colours under a blur of `sigma` of its longer side, without its backdrop.
    function colours(name, picture, edit, sigma) {
      const plain = { ...edit, backdrop: NONE, marks: null, details: null };
      return kept(name, [picture.texture, ...Object.values(plain)], () => {
        const [w, h] = shownSize(edit, picture), k = Math.min(1, SIGMA / sigma / Math.max(w, h)), width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k));
        const zoom = Math.max(width / w, height / h), sharp = copy(picture, plain, width, height, zoom, (width - w * zoom) / 2, (height - h * zoom) / 2);
        const texture = smooth(sharp, width, height, sigma * Math.max(width, height));
        gl.deleteTexture(sharp);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        return { texture, size: [w, h] };
      });
    }

    // The outline of the picture under a blur of `sigma` pixels of it, with room round it for the blur.
    function silhouette(name, picture, { geometry, redact, cutout }, corners, sigma) {
      return kept(name, [picture.texture, geometry, redact, cutout, corners, sigma], () => {
        const plain = { ...neutral(), geometry, redact, cutout, backdrop: { ...NONE, corners } }, [w, h] = shownSize(plain, picture), margin = REACH * sigma;
        const k = Math.min(SIGMA / sigma, MOST / (Math.max(w, h) + 2 * margin)), [width, height] = [w, h].map((side) => Math.ceil((side + 2 * margin) * k));
        const sharp = copy(picture, plain, width, height, k, margin * k, margin * k), texture = smooth(sharp, width, height, sigma * k);
        gl.deleteTexture(sharp);
        return { texture, place: [margin, k / width, k / height] };
      });
    }

    function photo(id) {
      const picture = pictures.get(id);
      return kept(`picture ${id}`, [picture], () => {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return { texture, size: [picture.width, picture.height] };
      });
    }
    function filled(fill, picture, edit) {
      if (fill?.kind === 'picture') return photo(fill.value);
      return fill && KINDS[fill.kind] === 2 ? colours(fill.kind, picture, { ...edit, cutout: null }, SOFT[fill.kind][0]) : null;
    }

    // Everything the backdrop of an edit is drawn from, for a shown picture of w by h pixels. It draws into targets of its own, so it is called
    // before the caller's is bound; a second call for the same edit finds all of it made.
    function prepare(picture, edit, w, h) {
      const look = laid(edit.backdrop, w, h);
      if (edit.cutout) look.corners = look.edge = 0;
      const casts = look.lift > 0 ? shadows(look, w, h) : [], mapped = !!edit.cutout || !!picture.alpha;
      return {
        look, mapped, casts, fills: look.fills, textures: look.fills.map((fill) => filled(fill, picture, edit)),
        maps: mapped ? casts.map(({ sigma }, i) => silhouette(`cast ${i}`, picture, edit, look.corners, sigma)) : [],
        tone: casts.length && look.tint > 0 ? colours('tone', picture, edit, SOFT.glow[0]) : null,
      };
    }

    // Tells the picture shader about the backdrop. uniform: where its values go. zoom: canvas pixels for each picture pixel.
    function set(uniform, picture, edit, w, h, zoom) {
      const { look, mapped, casts, fills, textures, maps, tone } = prepare(picture, edit, w, h), { sheet } = look, { reach, power } = cornerOf(look.corners, w, h);
      [...textures, maps[0], maps[1], tone].forEach((from, i) => { gl.activeTexture(gl.TEXTURE0 + FIRST_UNIT + i); gl.bindTexture(gl.TEXTURE_2D, from?.texture ?? none); });
      gl.uniform4f(uniform.uSheet, sheet.x, sheet.y, sheet.width, sheet.height);
      gl.uniform4f(uniform.uRim, reach, power, Math.max(1, HAIRLINE * Math.min(w, h)), look.edge / 100);
      gl.uniform4fv(uniform.uCast, [0, 1].flatMap((i) => { const c = casts[i]; return c ? [c.x, c.y, c.sigma, c.alpha] : [0, 0, 1, 0]; }));
      gl.uniform1f(uniform.uMapped, mapped ? 1 : 0);
      gl.uniform3fv(uniform.uCastPlace, [0, 1].flatMap((i) => maps[i]?.place ?? [0, 1, 1]));
      gl.uniform1f(uniform.uTint, look.tint);
      gl.uniform1f(uniform.uShare, look.share);
      gl.uniform1iv(uniform.uFill, fills.map((fill) => KINDS[fill?.kind] ?? 0));
      const shades = fills.map((fill) => (fill?.kind === 'gradient' ? GRADIENTS[fill.value] : fill?.kind === 'colour' ? [fill.value, fill.value, fill.value, 0, 0] : ['#000000', '#000000', '#000000', 0, 0]));
      gl.uniform3fv(uniform.uFillColour, shades.flatMap(([from, to, glow]) => [from, to, glow].flatMap(rgb)));
      const covers = textures.map((texture, i) => coverOf(fills[i] ?? {}, sheet, texture?.size ?? [1, 1]));
      gl.uniform2fv(uniform.uFillSpot, shades.flatMap(([, , , x, y], i) => (textures[i] ? covers[i].middle : [x, y])));
      gl.uniform2fv(uniform.uFillCover, covers.flatMap(({ share }) => share));
      gl.uniform2fv(uniform.uFillLevel, fills.flatMap((fill, i) => [fill?.kind === 'picture' ? Math.max(0, -Math.log2(covers[i].scale * zoom)) : 0, SOFT[fill?.kind]?.[1] ?? 1]));
    }

    // Lets go of the added pictures that the edit on the screen does not use: they are as large as photos.
    function trim({ backdrop }) {
      const used = [backdrop.fill, backdrop.from?.fill].filter((fill) => fill?.kind === 'picture').map(({ value }) => `picture ${value}`);
      for (const name of [...made.keys()]) if (name.startsWith('picture ') && !used.includes(name)) forget(name);
    }

    return { prepare, set, trim, drop: () => { for (const name of [...made.keys()]) forget(name); } };
  }

  window.editorBackdropDraw = { glsl, UNIFORMS, UNITS, pictures, create };
})();
