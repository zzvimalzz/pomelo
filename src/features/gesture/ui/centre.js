// SPDX-License-Identifier: AGPL-3.0-or-later
// The centre of the wheel: the file or the program the wheel is for, and the name of the segment pointed at.
window.pomeloCentre = (() => {
  const { CX, CY, R_IN, svg: el } = window.pomeloWheelShapes;
  const DISC = R_IN - 8, NAME_MAX = 84;
  const centerEl = document.getElementById('center');
  let doc = null, centerName = null, centerText = '';

  // Shrinks a name that would reach past the disc at its height. Below 10 px it is hard to read, so a name of wide letters or emoji that
  // still does not fit loses more of its middle instead, from the longer side of the cut.
  function setName(text) {
    centerName.textContent = text;
    centerName.style.fontSize = '';
    const w = centerName.getComputedTextLength();
    if (w <= NAME_MAX) return;
    centerName.style.fontSize = `${Math.max(10, (11 * NAME_MAX) / w)}px`;
    const chars = [...text];
    while (centerName.getComputedTextLength() > NAME_MAX && chars.length > 5) {
      const cut = chars.indexOf('…');
      if (cut < 0) chars.splice(chars.length >> 1, 1, '…');
      else chars.splice(cut >= chars.length - 1 - cut ? cut - 1 : cut + 1, 1);
      centerName.textContent = chars.join('');
    }
  }

  function drawFile(info) {
    const { x, y } = window.pomeloIcons.draw(el, doc, info, CX, CY);
    if (info.count < 2) return;
    el('circle', { class: 'count', cx: x + 4, cy: y + 6, r: 9.5 }, doc);
    el('text', { class: 'countText', x: x + 4, y: y + 9.5 }, doc).textContent = info.count > 99 ? '99+' : info.count;
  }

  // The disc is opaque so the file's icon reads clearly over whatever is behind the wheel.
  function draw(info) {
    centerEl.replaceChildren();
    el('circle', { class: 'disc', cx: CX, cy: CY, r: DISC }, centerEl);
    el('circle', { cx: CX, cy: CY, r: DISC }, el('clipPath', { id: 'discClip' }, centerEl));
    const content = el('g', { 'clip-path': 'url(#discClip)' }, centerEl);
    doc = el('g', { class: 'doc picon' }, content);
    if (info.ext !== undefined) drawFile(info);
    centerName = el('text', { class: 'name', x: CX, y: CY + 30 }, content);
    setName(centerText = info.count > 1 ? `${info.count} files` : info.name);      // the main process has already shortened a long name
  }

  function setPicture(href) {
    doc.replaceChildren();
    el('image', { href, x: CX - 20, y: CY - 28, width: 40, height: 40 }, doc);
  }

  function say(segment) {
    if (!centerName) return;
    setName(segment || centerText);
    centerName.classList.toggle('to', !!segment);
  }

  return { draw, setPicture, say };
})();
