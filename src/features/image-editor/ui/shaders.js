// SPDX-License-Identifier: AGPL-3.0-or-later
// The shader that draws a picture: one triangle that covers the canvas, and a fragment shader that finds, for every canvas pixel, the
// source pixel under it, through the picture's turn, flips, level and crop. What it puts behind and round the picture is in backdrop-draw.js. A second fragment
// shader blurs a picture, for the adjustments that compare a pixel with the area round it and for a backdrop, and a third pair draws the mask of a cut-out. A
// classic script that adds window.editorShaders.
window.editorShaders = {
  vertex: `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`,
  // One direction of a Gaussian blur. uStep: one pixel of the target in that direction. uTake: what the first pass makes of the picture, 1 for its luminance and
  // 2 for its colours multiplied by its alpha. The second pass reads the first's result as it is (0).
  blur: `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uSize;
uniform vec2 uStep;
uniform float uSigma;
uniform int uTake;
out vec4 colour;
void main() {
  vec2 at = gl_FragCoord.xy / uSize;
  int reach = int(ceil(3.0 * uSigma));
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -reach; i <= reach; i++) {
    float weight = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    vec4 c = texture(uImage, at + float(i) * uStep);
    sum += weight * (uTake == 1 ? vec4(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722))) : uTake == 2 ? vec4(c.rgb * c.a, c.a) : c);
    total += weight;
  }
  colour = sum / total;
}`,
  // The mask of a cut-out, in pixels of the mask. A quad with its middle at uMiddle reaches uHalf.x along uAxis and uHalf.y across it. uWhole: copy the mask the
  // model made. Otherwise the quad is a piece of a stroke: a line of twice uLength, whole up to uReach.x from it and gone at uReach.y. uKeep: 1 to bring back, 0 to
  // take away.
  maskVertex: `#version 300 es
uniform vec2 uSize;
uniform vec2 uMiddle;
uniform vec2 uAxis;
uniform vec2 uHalf;
out vec2 at;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  at = uMiddle + uAxis * corner.x * uHalf.x + vec2(-uAxis.y, uAxis.x) * corner.y * uHalf.y;
  gl_Position = vec4(at / uSize * 2.0 - 1.0, 0.0, 1.0);
}`,
  mask: `#version 300 es
precision highp float;
uniform sampler2D uBase;
uniform highp vec2 uMiddle;
uniform highp vec2 uAxis;
uniform float uWhole;
uniform float uLength;
uniform vec2 uReach;
uniform float uKeep;
in vec2 at;
out vec4 colour;
void main() {
  vec2 from = at - uMiddle;
  float covered = 1.0 - smoothstep(uReach.x, uReach.y, length(from - uAxis * clamp(dot(from, uAxis), -uLength, uLength)));
  colour = vec4(uWhole > 0.5 ? texelFetch(uBase, ivec2(gl_FragCoord.xy), 0).r : uKeep > 0.5 ? covered : 1.0 - covered);
}`,
  // uCanvas: the canvas in pixels. uOrigin: where the shown picture's top-left corner is on it. uOut: the shown picture in pixels, after
  // the turn and crop. uZoom: canvas pixels for each picture pixel. uGeom: from a point of the shown picture to the source's, both from
  // 0 to 1. uFlip: the canvas is read back with readPixels, which starts at the bottom row, so rows are counted from the bottom.
  // uVeil: how much of what lies outside the shown picture is drawn, darkened: 0 for none of it, 1 in the crop view. Inside the shown
  // picture a point may stray a source pixel past the source's edge, so rounding leaves no clear rim on a levelled one; outside it the
  // picture ends at its own edge. The texture is sampled before the bounds tests so the mipmap level comes from every pixel's
  // neighbours.
  // uOn: 1 when any adjustment is off its neutral value; a picture with none goes through untouched, not through a round trip that could
  // move a value by one. uGain: white balance and exposure, a multiplier of the linear light. uTone: the highlights and shadows lift, then
  // the black point and the white point. uContrast, and uColour: the vibrance and the factor of the saturation. uUse: whether the curves,
  // the colour mixer and the colour grading have anything to do. uLut: the curves, 256 values for each of red, green and blue. uMixer:
  // for each of the eight colours, the hue, saturation and luminance moves from -100 to 100. uShade: what the colour grading adds to
  // the shadows, the midtones and the highlights. uBalance: where the shadows end and the highlights begin, from -100 to 100.
  // uLocal: the strength of the clarity, the dehaze, the sharpening and the noise reduction. They add the difference between the source
  // pixel and its surroundings, so Exposure does not leak into them: uWide, a wide blur, for clarity and dehaze, and the pixel's own
  // neighbours for sharpening and noise reduction, whose detail a blurred copy of a large picture cannot hold.
  // uFinish: the fade, the vignette and the grain. The grain is a whole-number hash of the source pixel, so every save of a picture has
  // the same grain.
  // uCut: whether the background is removed, the mipmap level of the mask, and how much of what is removed stays in sight. uMask: red is the mask the model made,
  // green the one with the brush strokes. uEdge: how far the outline moves, as a share of the picture, out when positive. uFront and uBack: the colours of the
  // subject and of the background near each pixel, which the background's share of an edge pixel is taken out with.
  // framed: with what is put behind and round the picture. That is a program of its own because software drawing takes as long for a part it skips as for one it uses.
  picture: (framed) => `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uCanvas;
uniform vec2 uOrigin;
uniform vec2 uOut;
uniform float uZoom;
uniform mat3 uGeom;
uniform float uFlip;
uniform float uVeil;
uniform float uOn;
uniform vec3 uGain;
uniform vec4 uTone;
uniform float uContrast;
uniform vec2 uColour;
uniform vec3 uUse;
uniform sampler2D uLut;
uniform vec3 uMixer[8];
uniform vec3 uShade[3];
uniform float uBalance;
uniform sampler2D uWide;
uniform vec4 uLocal;
uniform vec3 uFinish;
uniform vec3 uCut;
uniform sampler2D uMask;
uniform vec2 uEdge;
uniform sampler2D uFront;
uniform sampler2D uBack;
out vec4 colour;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 toLinear(vec3 s) { return mix(s / 12.92, pow((s + 0.055) / 1.055, vec3(2.4)), step(0.04045, s)); }
vec3 toSrgb(vec3 l) { l = max(l, 0.0); return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l)); }
vec3 rgbToHsl(vec3 c) {
  float high = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b)), l = (high + low) * 0.5, d = high - low, h = 0.0, s = 0.0;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2.0 - high - low) : d / (high + low);
    h = high == c.r ? (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0) : high == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  }
  return vec3(h / 6.0, s, l);
}
float hueToChannel(float p, float q, float t) {
  t = fract(t);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}
vec3 hslToRgb(vec3 c) {
  if (c.y <= 0.0) return vec3(c.z);
  float q = c.z < 0.5 ? c.z * (1.0 + c.y) : c.z + c.y - c.z * c.y, p = 2.0 * c.z - q;
  return vec3(hueToChannel(p, q, c.x + 1.0 / 3.0), hueToChannel(p, q, c.x), hueToChannel(p, q, c.x - 1.0 / 3.0));
}
const float CENTRES[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0);
vec3 curve(vec3 p) {
  vec3 at = (p * 255.0 + 0.5) / 256.0;
  return vec3(texture(uLut, vec2(at.r, 0.5)).r, texture(uLut, vec2(at.g, 0.5)).g, texture(uLut, vec2(at.b, 0.5)).b);
}
// A hue lies between two neighbouring colours and takes the share of each that its distance from them says. Greys have no hue to move.
vec3 mix8(vec3 hsl) {
  float hue = hsl.x * 360.0;
  int a = 7;
  for (int q = 0; q < 7; q++) if (hue >= CENTRES[q] && hue < CENTRES[q + 1]) { a = q; break; }
  float span = a == 7 ? 60.0 : CENTRES[a + 1] - CENTRES[a];
  float wb = (hue - CENTRES[a]) / span, wa = 1.0 - wb, m = smoothstep(0.0, 0.2, hsl.y);
  vec3 move = (wa * uMixer[a] + wb * uMixer[(a + 1) & 7]) * m;
  hsl.x += move.x * 0.3 / 360.0;
  hsl.y = clamp(hsl.y * (1.0 + move.y / 100.0), 0.0, 1.0);
  hsl.z = clamp(hsl.z + move.z / 100.0 * 0.3 * hsl.y, 0.0, 1.0);
  return hsl;
}
vec3 grade(vec3 p) {
  float l = dot(p, LUMA), edge = clamp(0.5 + uBalance / 200.0, 0.05, 0.95);
  float shadows = 1.0 - smoothstep(0.0, edge, l), highlights = smoothstep(edge, 1.0, l);
  return p + uShade[0] * shadows + uShade[1] * max(1.0 - shadows - highlights, 0.0) + uShade[2] * highlights;
}
// A float sine hash loses its precision on large coordinates, so the cell is hashed in whole numbers.
float speck(ivec2 cell) {
  uvec2 q = uvec2(cell) * uvec2(1597334673u, 3812015801u);
  return float((q.x ^ q.y) * 1597334673u) / 4294967295.0 - 0.5;
}
// The brightness round a point: it and its eight neighbours, the nearer counting for more. They are a picture pixel apart, further past
// 3000 pixels so the effect looks alike as a photo grows. The mipmap level is worked out from the zoom: texture() would take it from the
// neighbouring pixels, and software graphics then runs all nine reads for every pixel, even of a picture with no adjustments.
float around(vec2 at) {
  vec2 size = vec2(textureSize(uSource, 0));
  vec2 apart = max(1.0, max(size.x, size.y) / 3000.0) / size;
  float level = max(0.0, -log2(uZoom));
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) sum += float((2 - abs(x)) * (2 - abs(y))) * dot(textureLod(uSource, at + vec2(x, y) * apart, level).rgb, LUMA);
  return sum / 16.0;
}
// share: how much of the subject there is at a point. Moving the outline takes the most or the least of two rings round the point.
float outline(float share, vec2 at) {
  if (uEdge == vec2(0.0)) return share;
  for (int i = 0; i < 24; i++) {
    float turn = float(i) * 6.2831853 / (i < 16 ? 16.0 : 8.0);
    float near = textureLod(uMask, at + vec2(cos(turn), sin(turn)) * abs(uEdge) * (i < 16 ? 1.0 : 0.5), uCut.y).g;
    share = uEdge.x > 0.0 ? max(share, near) : min(share, near);
  }
  return share;
}
// The source pixel c without its background. What the brush or the edge brought back has the picture's own colour.
vec4 cutOut(vec4 c, vec2 at) {
  vec2 mask = textureLod(uMask, at, uCut.y).rg;
  float found = mask.r, share = outline(mask.g, at), left = (1.0 - share) * uCut.z, whole = share + left;
  if (whole == 0.0) return vec4(0.0);
  if (share == 0.0 || found == 1.0) return vec4(c.rgb, c.a * whole);
  vec3 front = textureLod(uFront, at, 0.0).rgb, back = textureLod(uBack, at, 0.0).rgb;
  vec3 own = clamp(front + found * (c.rgb - found * front - (1.0 - found) * back), 0.0, 1.0);
  if (share > found) own = mix(own, c.rgb, (share - found) / (1.0 - found));
  return vec4((own * share + c.rgb * left) / whole, c.a * whole);
}
// s: the pixel's colour. raw: its colour in the source, which its surroundings are compared with. at: where it is on the source. shown: where it is on the
// shown picture, both from 0 to 1.
vec3 adjust(vec3 s, vec3 raw, vec2 at, vec2 shown) {
  vec3 p = toSrgb(toLinear(s) * uGain);
  float l = dot(p, LUMA);
  float mid = 1.0 - pow(2.0 * clamp(l, 0.0, 1.0) - 1.0, 2.0);
  p += uTone.x * smoothstep(0.5, 1.0, l) + uTone.y * (1.0 - smoothstep(0.0, 0.5, l));
  p = (p - uTone.z) / (uTone.w - uTone.z);
  p += uContrast * (p - 0.5) * max(1.0 - abs(2.0 * p - 1.0), 0.0);
  if (uLocal != vec4(0.0)) {
    float own = dot(raw, LUMA), wide = own - texture(uWide, at).r, near = own - around(at);
    p += wide * (uLocal.x * 1.2 + 0.5 * uLocal.y) * mid;
    p = (p - 0.06 * uLocal.y) / (1.0 - 0.06 * uLocal.y);
    p += near * (uLocal.z * 2.0 - uLocal.w * (1.0 - smoothstep(0.02, 0.08, abs(near))));
  }
  p = clamp(p, 0.0, 1.0);
  if (uUse.x > 0.5) p = curve(p);
  if (uUse.y > 0.5 || uColour.x != 0.0 || uColour.y != 1.0) {
    vec3 hsl = rgbToHsl(p);
    if (uUse.y > 0.5) hsl = mix8(hsl);
    hsl.y += uColour.x * (1.0 - hsl.y) * hsl.y * (uColour.x > 0.0 ? 1.0 : 2.0);
    hsl.y = clamp(hsl.y * uColour.y, 0.0, 1.0);
    p = hslToRgb(hsl);
  }
  if (uUse.z > 0.5) p = clamp(grade(p), 0.0, 1.0);
  p = mix(p, p * 0.85 + 0.12, uFinish.x);
  float aspect = uOut.x / uOut.y;
  float reach = length((shown - 0.5) * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);
  p *= 1.0 + uFinish.y * 0.8 * smoothstep(0.35, 1.0, reach) * (uFinish.y < 0.0 ? 1.0 : 0.6);
  if (uFinish.z > 0.0) {
    vec2 size = vec2(textureSize(uSource, 0));
    // A cell grows with the picture past 1500 pixels, so grain looks alike on a small and a large one.
    p += speck(ivec2(floor(at * size / max(1.0, max(size.x, size.y) / 1500.0)))) * uFinish.z * 0.12 * mid;
  }
  return clamp(p, 0.0, 1.0);
}
${framed ? window.editorBackdropDraw.glsl : ''}
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uFlip > 0.5 ? gl_FragCoord.y : uCanvas.y - gl_FragCoord.y);
  vec2 shown = (pixel - uOrigin) / (uZoom * uOut);
  vec2 at = (uGeom * vec3(shown, 1.0)).xy;
  vec4 c = texture(uSource, at);
  vec3 raw = c.rgb;
  if (uCut.x > 0.5) c = cutOut(c, at);
  if (uOn > 0.5) c.rgb = adjust(c.rgb, raw, at, shown);
  bool kept = shown.x >= 0.0 && shown.y >= 0.0 && shown.x <= 1.0 && shown.y <= 1.0;
  vec2 slack = kept ? 1.0 / vec2(textureSize(uSource, 0)) : vec2(0.0);
  bool clear = any(lessThan(at, -slack)) || any(greaterThan(at, 1.0 + slack));
  colour = clear ? vec4(0.0) : kept ? c : vec4(c.rgb * (1.0 - 0.55 * uVeil), c.a * uVeil);
  ${framed ? 'colour = onPage(colour, shown * uOut, kept);' : ''}
}`,
};
