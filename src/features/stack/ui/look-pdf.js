// SPDX-License-Identifier: AGPL-3.0-or-later
// The pages of a PDF in the large view, one below the other. Only those in view are drawn and kept.
window.lookPdf = (() => {
  const { el } = window.pomeloUi;
  let task = null;
  let turn = 0;
  let inView = null;

  function close() {
    turn++;
    inView?.disconnect();
    task?.destroy();
    inView = null;
    task = null;
  }

  async function draw(doc, sheet) {
    const page = await doc.getPage(+sheet.dataset.page);
    if (!sheet.wanted) return;
    const natural = page.getViewport({ scale: 1 });
    sheet.style.aspectRatio = `${natural.width} / ${natural.height}`;
    const viewport = page.getViewport({ scale: (sheet.clientWidth * devicePixelRatio) / natural.width });
    const canvas = el('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    sheet.drawing = page.render({ canvas, viewport });
    await sheet.drawing.promise;
    if (sheet.wanted) sheet.replaceChildren(canvas);
  }

  async function open({ size }, read) {
    close();
    const mine = turn;
    const { library, transport, loadOptions } = window.pomeloPdf;
    const lib = await library();
    const { range } = await transport(lib, size, read);
    if (mine !== turn) return null;
    task = lib.getDocument(loadOptions(range));
    const doc = await task.promise;
    const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
    if (mine !== turn) return null;
    const pages = el('div', 'pages slimbar');
    pages.tabIndex = 0;
    inView = new IntersectionObserver((seen) => {
      for (const { target, isIntersecting } of seen) {
        target.wanted = isIntersecting;
        if (isIntersecting) { draw(doc, target).catch(() => {}); continue; }
        target.drawing?.cancel();
        target.replaceChildren();
      }
    }, { root: pages, rootMargin: '50%' });
    for (let n = 1; n <= doc.numPages; n++) {
      const sheet = pages.appendChild(el('div', 'sheet'));
      sheet.dataset.page = n;
      sheet.style.aspectRatio = `${width} / ${height}`;
      inView.observe(sheet);
    }
    return pages;
  }

  return { open, close };
})();
