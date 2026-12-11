// SPDX-License-Identifier: AGPL-3.0-or-later
// pdf.js in this page: the options every open uses, the transport that fetches bytes from the main process by range, and the viewer.
// A classic script that adds window.workspaceViewer. pdf.js ships as ES modules only, so it is loaded with import().
(() => {
  const SPAN = 4 * 1048576;
  const WHOLE_LIMIT = 128 * 1048576;
  const MAX_PICTURE_PIXELS = 2 ** 28;
  const PICTURE_PAGE_BYTES = 524288;
  const PRESETS = ['page-fit', 'page-width'];
  const LAYOUTS = { continuous: 0, spread: 1 };
  const root = new URL('../../../../node_modules/pdfjs-dist/', location.href).href;

  const loading = import(`${root}build/pdf.min.mjs`).then(async (lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${root}build/pdf.worker.min.mjs`;
    const viewerLib = await import(`${root}web/pdf_viewer.mjs`);
    performance.mark('pdf.js');
    return { lib, viewerLib };
  });

  // pdf.js answers one request with exactly one onDataRange call, and a request can be the whole file, which the main process
  // serves only 4 MiB at a time, so the pieces are joined here.
  async function readSpan(token, begin, end) {
    const bytes = new Uint8Array(end - begin);
    for (let at = begin; at < end; at += SPAN) bytes.set(await window.workspaceApi.read(token, at, Math.min(end, at + SPAN)), at - begin);
    return bytes;
  }

  // A file whose startxref is missing or points at no cross-reference, such as a download cut short, makes pdf.js rebuild the table by
  // searching the file from the end one 64 KiB request at a time, each slower than the last: a 60 MB file took 58 s to be called damaged,
  // and 1 s when given whole. So a file like that up to WHOLE_LIMIT is read first and handed over whole. `rebuilt` tells the window.
  async function transport(lib, token, size) {
    const latin1 = new TextDecoder('latin1');
    const tail = latin1.decode(size > 0 ? await readSpan(token, Math.max(0, size - 1024), size) : new Uint8Array());
    const offset = Number(/startxref\s+(\d+)\s*%%EOF\s*$/.exec(tail)?.[1] ?? -1);
    const head = offset >= 0 && offset < size ? latin1.decode(await readSpan(token, offset, Math.min(size, offset + 32))) : '';
    const rebuilt = !/^\s*(xref|\d+\s+\d+\s+obj)/.test(head);
    const range = new lib.PDFDataRangeTransport(size, rebuilt && size <= WHOLE_LIMIT ? await readSpan(token, 0, size) : null);
    range.requestDataRange = async (begin, end) => range.onDataRange(begin, await readSpan(token, begin, end));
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

  // A password is asked for until pdf.js accepts one, five wrong ones in all. The main process hears of it only after pdf.js has
  // accepted it, and the page forgets it. pdf.js calls every password wrong when the file's encryption is itself damaged, so after the
  // first wrong one the engine is asked, and a file it cannot read is shown as damaged instead of asking again.
  async function load(lib, doc) {
    const { range, rebuilt } = await transport(lib, doc.token, doc.size);
    doc.rebuilt = rebuilt;
    const task = lib.getDocument(loadOptions(range));
    let password = null;
    let wrong = 0;
    let gaveUp = false;
    let damaged = false;
    const abort = () => { gaveUp = true; password = null; task.destroy(); };
    task.onPassword = async (update, reason) => {
      const again = reason === lib.PasswordResponses.INCORRECT_PASSWORD;
      if (again && !wrong && (await window.workspaceApi.properties(doc.token).catch(() => null))?.stop === 'damaged') { damaged = true; task.destroy(); return; }
      password = !again || ++wrong < 5 ? await window.workspaceDialogs.askPassword(again, abort) : null;
      if (password === null) abort(); else update(password);
    };
    let pdf;
    try {
      pdf = await task.promise;
      // pdf.js draws a picture that has a colour profile with its own JavaScript JPEG decoder, at full size: 8 MB of file a second, so the page
      // of a 144 megapixel photo took 11 s. Without its WebAssembly colour code (useWasm: false, which also takes the profiles and the JPEG 2000
      // and JBIG2 decoders off WebAssembly) it hands the picture to the browser's decoder, which shrinks it as it decodes: 1.2 s. The profiles are
      // then not applied, so only a file whose pages average over half a megabyte, which means pictures, is opened that way, a second time once its
      // page count is known.
      if (doc.size > pdf.numPages * PICTURE_PAGE_BYTES) {
        await task.destroy();
        pdf = await lib.getDocument(loadOptions((await transport(lib, doc.token, doc.size)).range, { useWasm: false, password: password ?? undefined })).promise;
      }
    } catch (e) {
      if (damaged) throw new Error('damaged encryption', { cause: e });
      throw gaveUp ? Object.assign(new Error('password needed'), { name: 'PasswordException' }) : e;
    } finally {
      window.workspaceDialogs.closePassword();
    }
    if (password !== null) await window.workspaceApi.unlock(doc.token, password);
    password = null;
    return pdf;
  }

  async function followLink(url) {
    const address = await window.workspaceApi.checkLink(url);
    if (address && await window.workspaceDialogs.confirmLink(address)) window.workspaceApi.openLink(address);
  }

  // A scroll bar shows while its area scrolls and for 0.9 s after, and while the pointer is over it (workspace.css).
  function restScrollbar(area) {
    let resting = null;
    area.addEventListener('scroll', () => {
      if (window.workspaceViewer.reloading()) return;
      area.classList.add('scrolling');
      clearTimeout(resting);
      resting = setTimeout(() => area.classList.remove('scrolling'), 900);
    }, { passive: true });
  }

  let pending = null;
  let sending = null;
  let saved = {};
  function remember(patch) {
    Object.assign(saved, patch);
    pending = { ...pending, ...patch };
    clearTimeout(sending);
    sending = setTimeout(() => { window.workspaceApi.setView(pending); pending = null; }, 300);
  }

  // One viewer serves every tab. The page of the tab on show is set into it, and each module below keeps its own state in step
  // through pdf.js's pagesdestroy and pagesinit. view: the remembered view the main process sent.
  let session = null;
  let restore = {};
  let restoring = false;

  async function start(container, viewerEl, view) {
    const { lib, viewerLib } = await loading;
    saved = { ...view };
    const eventBus = new viewerLib.EventBus();
    const linkService = new viewerLib.PDFLinkService({ eventBus });
    const findController = new viewerLib.PDFFindController({ linkService, eventBus });
    const colours = saved.pageColours ?? 'original';
    // A highlight with a comment is the comment's own: the comments layer shows, edits and deletes it. An older file may hold one that is
    // fully transparent, and the editor would draw that solid, since its colour has no opacity of 0.
    const editable = lib.AnnotationLayer.prototype.getEditableAnnotations;
    lib.AnnotationLayer.prototype.getEditableAnnotations = function () {
      return [...editable.call(this)].filter((a) => !(a.data.annotationType === lib.AnnotationType.HIGHLIGHT && a.data.contentsObj?.str.trim()));
    };
    const viewer = new viewerLib.PDFViewer({ container, viewer: viewerEl, eventBus, linkService, findController, annotationEditorMode: lib.AnnotationEditorType.NONE, annotationEditorHighlightColors: window.workspaceAnnotate.colours, removePageBorders: true, pageColors: window.workspaceColours.pageColors(colours) });
    window.workspaceColours.watch(viewer, viewerEl, colours, eventBus, lib.OPS);
    linkService.setViewer(viewer);
    // The link never holds the address, so a click, a middle click or a drag takes the page nowhere. pdf.js shows the same for a disabled link.
    linkService.addLinkAttributes = (link, url) => {
      link.href = '';
      link.title = url;
      link.onclick = () => { followLink(url); return false; };
    };
    const history = new viewerLib.PDFHistory({ eventBus, linkService });
    linkService.setHistory(history);
    window.workspaceKeys.bind('back', () => history.back());
    window.workspaceKeys.bind('forward', () => history.forward());
    api.viewer = viewer;
    window.workspaceComments.watch(viewer, eventBus, container);
    window.workspaceDock.watch(viewer, eventBus, container);
    window.workspaceOrganise.watch(viewer, eventBus, container);
    window.workspaceAnnotate.watch(viewer, eventBus, container, lib);
    window.workspaceCommentList.watch(viewer, eventBus, container);
    window.workspaceSidebar.watch(viewer, eventBus, container, linkService, saved.sidebar);
    window.workspaceLinkList.watch(viewer, eventBus, container, followLink);
    window.workspaceSelect.watch(container);
    window.workspaceSearch.watch(viewer, eventBus, container);
    window.workspaceSide.watch(container, { search: window.workspaceResults, links: window.workspaceLinkList });
    // The choices are recorded only after they have been restored, so showing a file does not write what it has just read.
    eventBus.on('pagesinit', () => {
      restoring = true;
      viewer.spreadMode = LAYOUTS[restore.layout ?? saved.layout] ?? 0;
      viewer.currentScaleValue = String(restore.zoom ?? saved.zoom ?? 'page-fit');
      container.scrollTop = restore.top ?? 0;
      restoring = false;
    });
    eventBus.on('pagerendered', () => {
      if (!held) return;
      const area = container.getBoundingClientRect();
      const seen = [...container.querySelectorAll('.page')].filter((p) => { const r = p.getBoundingClientRect(); return r.bottom > area.top && r.top < area.bottom; });
      if (seen.length && seen.every((p) => p.dataset.loaded === 'true')) { clearTimeout(thawing); thawing = setTimeout(thaw, 150); }
    });
    eventBus.on('pagerendered', () => {
      performance.mark('first page');
      window.workspaceApi.timings(window.pomeloUi.times());
    }, { once: true });
    eventBus.on('scalechanging',({ scale, presetValue }) => { if (!restoring) remember({ zoom: PRESETS.includes(presetValue) ? presetValue : Math.round(scale * 1000) / 1000 }); });
    eventBus.on('spreadmodechanged', ({ mode }) => { if (!restoring) remember({ layout: Object.keys(LAYOUTS)[mode] }); });
    // A fit keeps fitting as the window changes size; a zoom the user chose stays as it is. Fitting once the size has settled draws
    // the pages once at the end of a panel's slide instead of on every frame of it.
    let fitting = null;
    new ResizeObserver(() => {
      clearTimeout(fitting);
      fitting = setTimeout(() => { const zoom = viewer.currentScaleValue; if (viewer.pagesCount && PRESETS.includes(zoom)) viewer.currentScaleValue = zoom; }, 120);
    }).observe(container);
    restScrollbar(container);
    session = { viewer, linkService, history, container, viewerEl };
  }

  const openDocument = async (doc) => load((await loading).lib, doc);

  function where() {
    const { viewer, container } = session;
    return { zoom: viewer.currentScaleValue, layout: Object.keys(LAYOUTS)[viewer.spreadMode], top: container.scrollTop };
  }

  // pdf: the document of the tab. tabView: { zoom, layout, top } it was left in, empty for a tab not shown before.
  function show(pdf, tabView) {
    const { viewer, linkService, history } = session;
    restore = tabView;
    viewer.setDocument(pdf);
    linkService.setDocument(pdf, null);
    history.initialize({ fingerprint: pdf.fingerprints[0], resetHistory: true });
  }

  function clear() {
    session.viewer.setDocument(null);
    session.linkService.setDocument(null, null);
  }

  let held = null;
  let thawing = 0;

  function thaw() {
    clearTimeout(thawing);
    held?.remove();
    held = null;
    if (session) session.viewerEl.style.minHeight = '';
  }

  // A new version of the document starts with blank pages. A picture of the pages in view, with their markers, stands in until the new ones
  // are drawn, so a change to the file does not flash.
  function freeze() {
    thaw();
    const { container, viewerEl } = session;
    if (getComputedStyle(container).visibility === 'hidden') return;
    const well = container.parentElement;
    const area = container.getBoundingClientRect();
    const edge = well.getBoundingClientRect();
    const made = window.pomeloUi.el('div', 'held');
    Object.assign(made.style, { left: `${area.left - edge.left}px`, top: `${area.top - edge.top}px`, width: `${container.clientWidth}px`, height: `${container.clientHeight}px` });
    for (const page of container.querySelectorAll('.page')) {
      const r = page.getBoundingClientRect();
      if (r.bottom <= area.top || r.top >= area.bottom || r.right <= area.left || r.left >= area.right) continue;
      const style = getComputedStyle(page);
      const copy = window.pomeloUi.el('div', 'heldpage');
      Object.assign(copy.style, { left: `${r.left - area.left}px`, top: `${r.top - area.top}px`, width: `${r.width}px`, height: `${r.height}px`, background: style.backgroundColor, boxShadow: style.boxShadow });
      for (const canvas of page.querySelectorAll('canvas')) {
        const c = r.width && canvas.width ? window.pomeloUi.el('canvas') : null;
        if (!c) continue;
        const at = canvas.getBoundingClientRect();
        c.width = canvas.width;
        c.height = canvas.height;
        Object.assign(c.style, { left: `${at.left - r.left}px`, top: `${at.top - r.top}px`, width: `${at.width}px`, height: `${at.height}px` });
        c.getContext('2d').drawImage(canvas, 0, 0);
        copy.append(c);
      }
      const marks = page.querySelector('.cmarks');
      if (marks) copy.append(marks.cloneNode(true));
      made.append(copy);
    }
    if (!made.children.length) return;
    viewerEl.style.minHeight = `${viewerEl.offsetHeight}px`;
    held = made;
    well.append(held);
    thawing = setTimeout(thaw, 3000);
  }

  const reloading = () => held !== null;

  const api = { loadOptions, start, openDocument, show, clear, freeze, thaw, reloading, where, remember, restScrollbar, viewer: null };
  window.workspaceViewer = api;
})();
