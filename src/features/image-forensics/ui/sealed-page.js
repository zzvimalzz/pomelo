// SPDX-License-Identifier: AGPL-3.0-or-later
// Shows a web page that came out of a picture so that nothing in it runs and nothing is fetched. A classic script that adds
// window.forensicsSealed.
(() => {
  const { el } = window.pomeloUi;
  const GONE = 'script, style, link, meta, base, title, template, iframe, frame, frameset, object, embed, applet, portal, audio, video, source, track, map, svg, math';
  const KEPT = ['class', 'id', 'dir', 'lang', 'title', 'alt', 'width', 'height', 'align', 'valign', 'bgcolor', 'color', 'face', 'size', 'border', 'cellpadding', 'cellspacing', 'colspan', 'rowspan', 'span', 'scope', 'start', 'reversed', 'type', 'value', 'checked', 'disabled', 'open', 'placeholder', 'rows', 'cols', 'label'];
  const PICTURE = /^data:image\/(png|jpeg|gif|webp|bmp|avif)[;,]/i;
  // Without this rule a page can show a picture from the user's disk, or ask another computer for one.
  const RULE = "default-src 'none'; img-src data:";

  function cleaned(from) {
    const styles = [...from.querySelectorAll('style')].map((one) => one.textContent), looks = new Map();
    for (const one of from.querySelectorAll(GONE)) one.remove();
    for (const one of [from.documentElement, ...from.documentElement.querySelectorAll('*')]) {
      if (one.hasAttribute('style')) looks.set(one, one.getAttribute('style'));
      for (const { name, value } of [...one.attributes]) if (!KEPT.includes(name) && !(name === 'src' && one.localName === 'img' && PICTURE.test(value))) one.removeAttribute(name);
    }
    for (const one of from.querySelectorAll('input, button, select, textarea')) one.disabled = true;
    for (const one of from.querySelectorAll('form')) one.replaceWith(...one.childNodes);
    return { styles, looks };
  }

  // Resolves the frame once the page is in it. pressed(e): a key was pressed in it.
  async function create(text, name, pressed) {
    const from = new DOMParser().parseFromString(text, 'text/html'), { styles, looks } = cleaned(from), frame = el('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.title = name;
    frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${RULE}">`;
    // The frame is empty until it is in the page, so what goes in comes with its load event.
    frame.onload = () => {
      const { contentDocument: to, contentWindow } = frame, look = (one, words) => { one.style.cssText = words; };
      to.adoptedStyleSheets = styles.map((words) => { const sheet = new contentWindow.CSSStyleSheet(); sheet.replaceSync(words); return sheet; });
      for (const [one, old] of [[to.documentElement, from.documentElement], [to.body, from.body]]) {
        for (const { name: key, value } of old?.attributes ?? []) one.setAttribute(key, value);
        if (looks.has(old)) look(one, looks.get(old));
      }
      to.body.replaceChildren(...from.body?.childNodes ?? []);
      for (const [one, words] of looks) if (one.ownerDocument === to) look(one, words);
      contentWindow.addEventListener('keydown', pressed);
    };
    return frame;
  }

  window.forensicsSealed = { create };
})();
