// SPDX-License-Identifier: AGPL-3.0-or-later
// pdf.js in a page: how it is loaded, and the options that every document is opened with. It ships as ES modules only, so it is loaded with
// import(). A classic script that adds window.pomeloPdf.
(() => {
  const MAX_PICTURE_PIXELS = 2 ** 28;
  // One canvas pixel is 4 bytes, so a picture of over 8192 square pixels is drawn at half size or less: at full size one took 2.9 GB.
  const MAX_CANVAS_BYTES = 2 ** 28;
  const root = new URL('../../../../node_modules/pdfjs-dist/', location.href).href;
  let loading = null;

  const load = () => (loading ??= import(`${root}build/pdf.min.mjs`).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${root}build/pdf.worker.min.mjs`;
    return lib;
  }));

  // useWorkerFetch lets the worker load the colour profiles and the fonts, which are local files.
  const options = (more) => ({
    ...more,
    enableScripting: false, isEvalSupported: false, useWorkerFetch: true, maxImageSize: MAX_PICTURE_PIXELS, canvasMaxAreaInBytes: MAX_CANVAS_BYTES,
    cMapUrl: `${root}cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}standard_fonts/`, wasmUrl: `${root}wasm/`, iccUrl: `${root}iccs/`,
  });

  window.pomeloPdf = { root, load, options };
})();
