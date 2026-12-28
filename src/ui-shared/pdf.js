// SPDX-License-Identifier: AGPL-3.0-or-later
// pdf.js for the pages that show a PDF: the options every open uses and the transport that fetches the bytes by range.
// pdf.js ships as ES modules only, so it is loaded with import().
window.pomeloPdf = (() => {
  const SPAN = 4 * 1048576;
  const WHOLE_LIMIT = 128 * 1048576;
  const MAX_PICTURE_PIXELS = 2 ** 28;
  const root = new URL('../../../../node_modules/pdfjs-dist/', location.href).href;

  let loading = null;
  const library = () => (loading ??= import(`${root}build/pdf.min.mjs`).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${root}build/pdf.worker.min.mjs`;
    return lib;
  }));

  // pdf.js answers one request with exactly one onDataRange call, and a request can be the whole file, which the main process
  // serves only 4 MiB at a time, so the pieces are joined here.
  async function readSpan(read, begin, end) {
    const bytes = new Uint8Array(end - begin);
    for (let at = begin; at < end; at += SPAN) bytes.set(await read(at, Math.min(end, at + SPAN)), at - begin);
    return bytes;
  }

  // A file whose startxref is missing or points at no cross-reference, such as a download cut short, makes pdf.js rebuild the table by
  // searching the file from the end one 64 KiB request at a time, each slower than the last: a 60 MB file took 58 s to be called damaged,
  // and 1 s when given whole. So a file like that up to WHOLE_LIMIT is read first and handed over whole. `rebuilt` tells the window.
  async function transport(lib, size, read) {
    const latin1 = new TextDecoder('latin1');
    const tail = latin1.decode(size > 0 ? await readSpan(read, Math.max(0, size - 1024), size) : new Uint8Array());
    const offset = Number(/startxref\s+(\d+)\s*%%EOF\s*$/.exec(tail)?.[1] ?? -1);
    const head = offset >= 0 && offset < size ? latin1.decode(await readSpan(read, offset, Math.min(size, offset + 32))) : '';
    const rebuilt = !/^\s*(xref|\d+\s+\d+\s+obj)/.test(head);
    const range = new lib.PDFDataRangeTransport(size, rebuilt && size <= WHOLE_LIMIT ? await readSpan(read, 0, size) : null);
    range.requestDataRange = async (begin, end) => range.onDataRange(begin, await readSpan(read, begin, end));
    return { range, rebuilt };
  }

  // Every getDocument option Pomelo sets, in one place. A file reached by URL would be read whole, so bytes only come through
  // `range`; with the chunk at 64 KiB opening the first page of a 1 GB file reads 7 MB. disableAutoFetch stops the idle worker
  // reading the rest. useWorkerFetch is what lets the worker load the colour profiles and fonts from the local files below. A picture that
  // claims more than maxImageSize pixels is left out, so a small file that says its picture is 60 000 pixels square cannot fill the memory.
  // One over canvasMaxAreaInBytes / 4 pixels (8192 square) is drawn at half size or less: a 12 000 pixel square photo filling an A4 page
  // took this page to 2.9 GB at full size and 1 GB at half, and half is still sharp at 700 % zoom.
  function loadOptions(range, extra) {
    return {
      ...extra,
      range, rangeChunkSize: 65536, disableAutoFetch: true, disableStream: true, disableRange: false,
      enableScripting: false, isEvalSupported: false, useWorkerFetch: true, maxImageSize: MAX_PICTURE_PIXELS, canvasMaxAreaInBytes: 2 ** 28,
      cMapUrl: `${root}cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}standard_fonts/`, wasmUrl: `${root}wasm/`, iccUrl: `${root}iccs/`,
    };
  }

  return { root, library, transport, loadOptions };
})();
