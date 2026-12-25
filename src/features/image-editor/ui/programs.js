// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds the shaders of the picture editor on the graphics card, and says where their values go. A classic script that adds window.editorPrograms.
(() => {
  const { vertex, picture } = window.editorShaders;
  const backdrops = window.editorBackdropDraw;
  // The values of the picture shader, and the texture units it reads. Those of a backdrop are in backdrop-draw.js.
  const NAMES = ['uCanvas', 'uOrigin', 'uOut', 'uZoom', 'uGeom', 'uFlip', 'uVeil', 'uOn', 'uGain', 'uTone', 'uContrast', 'uColour', 'uUse', 'uMixer', 'uShade', 'uBalance', 'uLocal', 'uFinish', 'uCut', 'uEdge'];
  const UNITS = { uSource: 0, uLut: 1, uWide: 2, uMask: 3, uFront: 4, uBack: 5 };

  // Asking for the state of a program waits until it is compiled, so that is left to `linked`.
  function compile(gl, around, source) {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, around], [gl.FRAGMENT_SHADER, source]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
    }
    gl.linkProgram(p);
    return p;
  }
  function linked(gl, p) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error([gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map((shader) => gl.getShaderInfoLog(shader))].join('\n'));
    return p;
  }
  const build = (gl, around, source) => linked(gl, compile(gl, around, source));
  const locate = (gl, p, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(p, name)]));

  // The picture shader, without and with a backdrop, the second made when it is first needed. use(framed): makes one the current program and returns the places of
  // its values. warm(): compiles the one with a backdrop beside the page's own work, which it would hold up for some tenths of a second, and resolves when it is ready.
  function createPicture(gl) {
    const made = [];
    let compiling = null;
    function use(framed) {
      const which = framed ? 1 : 0;
      if (!made[which]) {
        const p = linked(gl, (framed && compiling) || compile(gl, vertex, picture(framed)));
        gl.useProgram(p);
        for (const [name, unit] of Object.entries({ ...UNITS, ...(framed && backdrops.UNITS) })) gl.uniform1i(gl.getUniformLocation(p, name), unit);
        made[which] = { p, places: locate(gl, p, [...NAMES, ...(framed ? backdrops.UNIFORMS : [])]) };
      }
      gl.useProgram(made[which].p);
      return made[which].places;
    }
    async function warm() {
      const { COMPLETION_STATUS_KHR } = gl.getExtension('KHR_parallel_shader_compile') ?? {};
      if (!made[1]) compiling ??= compile(gl, vertex, picture(true));
      while (COMPLETION_STATUS_KHR && !made[1] && !gl.isContextLost() && !gl.getProgramParameter(compiling, COMPLETION_STATUS_KHR)) await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
    return { use, warm };
  }

  window.editorPrograms = { build, locate, createPicture };
})();
