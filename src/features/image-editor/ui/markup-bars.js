// SPDX-License-Identifier: AGPL-3.0-or-later
// The two bars of the Markup tool: the dock with its tools, and above it the options of the tool in use or of the chosen mark, with the menu
// of fonts and the emoji picker. Shapes have a panel instead (shape-panel.js). A classic script that adds window.editorMarkupBars.
(() => {
  const { el, icon } = window.pomeloUi;
  const bar = window.pomeloMarkupBar, card = window.pomeloColourCard, panels = window.editorPanel;
  const { FONTS } = window.editorMarks;
  const TOOLS = [['select', 'cursor', 'Select'], [], ['pen', 'pen', 'Pen'], ['marker', 'highlight', 'Highlighter'], ['shapes', 'shapes', 'Shapes'], ['text', 'type', 'Text'], ['emoji', 'smile', 'Emoji'], [], ['eraser', 'eraser', 'Eraser']];
  // tool(): the tool in use. look(): what the options show, a mark or what the next one will be, or null for none. pick(tool, again): a tool
  // was chosen, `again` when by a key press on the one in use. set(patch): a part of the look was changed. emoji(one): put it on the picture.
  // flip(way): mirror the chosen picture, 'flipH' or 'flipV'. size: the Size slider.
  // redraw(): something open over the bars or the Shapes panel was closed.
  function create({ tool, look, pick, set, emoji, flip, size, redraw }) {
    const dock = document.getElementById('markupdock'), options = document.getElementById('markupopts');
    const sep = () => el('i', 'sep');
    const mini = el('div', 'mini');
    mini.append(size.el);
    let menu = null;
    let drawn = '';

    // anchor: the button it opens from. first: what a key press on it goes to; after a click the menu itself has the focus, with no ring.
    function openMenu(anchor, node, first, e) {
      node.tabIndex = -1;
      anchor.after(node);
      anchor.setAttribute('aria-expanded', 'true');
      menu = { node, anchor };
      (e.detail ? node : first).focus({ preventScroll: true });
    }
    // Closes whatever is open over the bars, and says whether anything was.
    function close() {
      const { node, anchor } = menu ?? {}, open = !!menu;
      menu = null;
      if (node?.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      node?.remove();
      anchor?.setAttribute('aria-expanded', 'false');
      card.close();
      if (open) redraw();
      return open;
    }

    const picker = window.editorEmojiPicker.create((one) => { close(); emoji(one); });
    function emojiMenu(anchor, e) {
      const node = picker();
      openMenu(anchor, node, node.querySelector('.face'), e);
      paint();
    }
    function fontMenu(anchor, current, e) {
      const node = el('div', 'menu fonts'), items = FONTS.map((font) => {
        const item = el('button', font === current ? 'mi on' : 'mi', font);
        item.type = 'button';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(font === current));
        item.style.fontFamily = `"${font}"`;
        item.onclick = () => { close(); set({ font }); };
        return item;
      });
      node.setAttribute('role', 'menu');
      node.setAttribute('aria-label', 'Font');
      node.append(...items);
      node.addEventListener('keydown', (key) => bar.arrows(key, items, 1));
      openMenu(anchor, node, items[FONTS.indexOf(current)], e);
    }

    const tools = {};
    dock.append(...TOOLS.map(([id, glyph, name]) => {
      if (!id) return sep();
      const button = bar.radio('tool', name, false, (e) => {
        const again = tool() === id, byKey = e.detail === 0;
        if (id === 'shapes' && again && !byKey && panels.shapesOpen()) { close(); panels.setShapes(false); return; }
        if (id !== 'emoji') { close(); pick(id, again && byKey); return; }
        if (close()) return;
        pick('select');
        emojiMenu(button, e);
      });
      button.innerHTML = icon(glyph);
      button.append(el('span', 'lbl', name));
      return (tools[id] = button);
    }));
    tools.emoji.setAttribute('aria-haspopup', 'dialog');
    tools.emoji.setAttribute('aria-expanded', 'false');

    const radios = (name, choices, current, choose) => {
      const group = bar.group(name, 'dgroup');
      group.append(...choices.map(([value, glyph, text]) => { const b = bar.radio('ib', text, value === current, () => choose(value)); b.innerHTML = icon(glyph); return b; }));
      return group;
    };
    const press = (glyph, name, run) => {
      const b = el('button', 'ib');
      b.type = 'button';
      b.innerHTML = icon(glyph);
      b.title = name;
      b.setAttribute('aria-label', name);
      b.onclick = run;
      return b;
    };
    function parts(now) {
      if (now.kind === 'image') return [press('fliph', 'Flip horizontal', () => flip('flipH')), press('flipv', 'Flip vertical', () => flip('flipV'))];
      const marker = now.kind === 'marker', list = [];
      list.push(bar.colours({ set: marker ? bar.HIGHLIGHT : bar.INK, name: marker ? 'marker' : 'ink', label: 'Colour', current: now.colour, pick: (colour) => set({ colour }), redraw: () => paint() }), sep());
      if (now.kind === 'text') {
        const font = bar.option('down', now.font, false, (e) => { if (!close()) fontMenu(font, now.font, e); }), holder = el('span', 'holder');
        font.removeAttribute('aria-pressed');
        font.title = 'Font';
        font.setAttribute('aria-label', `Font: ${now.font}`);
        font.setAttribute('aria-haspopup', 'menu');
        font.setAttribute('aria-expanded', 'false');
        holder.append(font);
        const bold = press('bold', 'Bold', () => set({ bold: !now.bold }));
        bold.setAttribute('aria-pressed', String(now.bold));
        const style = bar.group('Style', 'seg3');
        for (const [value, text] of [['plain', 'Plain'], ['outline', 'Outline'], ['label', 'Label']]) { const b = bar.radio('', text, value === now.style, () => set({ style: value })); b.textContent = text; style.append(b); }
        list.push(holder, bold, sep(), radios('Align', [['left', 'alignleft', 'Left'], ['center', 'aligncenter', 'Centre'], ['right', 'alignright', 'Right']], now.align, (align) => set({ align })), sep(), style, sep());
      }
      return [...list, mini];
    }

    function paint() {
      const emojiOpen = menu?.anchor === tools.emoji, now = emojiOpen ? null : look();
      for (const [id, button] of Object.entries(tools)) {
        const on = id === (emojiOpen ? 'emoji' : tool());
        button.setAttribute('aria-checked', String(on));
        button.classList.toggle('on', on);
      }
      options.hidden = !now || now.kind === 'emoji';
      size.paint();
      if (options.hidden) return;
      // The bar is built again only when it shows something else, so the slider and the open menu outlive a drag.
      const { kind, colour, font, bold, align, style } = now;
      const next = JSON.stringify([kind, colour, font, bold, align, style, card.isOpen()]);
      if (next === drawn) return;
      const focused = options.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
      const same = drawn && JSON.parse(drawn)[0] === kind;
      drawn = next;
      options.replaceChildren(...parts(now));
      if (!same) { options.style.animation = 'none'; void options.offsetWidth; options.style.animation = ''; }
      if (focused !== null) [...options.querySelectorAll('button, [role="slider"]')].find((node) => node.getAttribute('aria-label') === focused || node.matches('.more'))?.focus({ preventScroll: true });
    }

    // A press on the bar leaves the focus where it is, so typing goes on.
    options.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
    // Closing builds the options of a shape again, and a button that is replaced between the press and its click never gets the click.
    for (const type of ['pointerdown', 'click']) {
      document.addEventListener(type, (e) => {
        if (type === 'pointerdown' && e.target.closest('.shapeopts')) return;
        if (menu && !e.target.closest('.menu, .sw, [aria-expanded="true"]')) close();
      }, true);
    }

    return { paint, close };
  }

  window.editorMarkupBars = { create };
})();
