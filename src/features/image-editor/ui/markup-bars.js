// SPDX-License-Identifier: AGPL-3.0-or-later
// The two bars of the Markup tool: the dock with its tools, and above it the options of the tool in use or of the chosen mark, with the menus
// of fonts and emoji. A classic script that adds window.editorMarkupBars.
(() => {
  const { el, icon } = window.pomeloUi;
  const bar = window.pomeloMarkupBar;
  const { FONTS } = window.editorMarks;
  const TOOLS = [['select', 'cursor', 'Select'], [], ['pen', 'pen', 'Pen'], ['marker', 'highlight', 'Highlighter'], ['shapes', 'shapes', 'Shapes'], ['text', 'type', 'Text'], ['emoji', 'smile', 'Emoji'], [], ['eraser', 'eraser', 'Eraser']];
  const SHAPES = [['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse']];
  const EMOJI = ['😀', '😂', '😍', '🥳', '😎', '🤔', '😮', '😢', '👍', '👎', '👏', '🙏', '💪', '👀', '👉', '✌️', '❤️', '🔥', '⭐', '✨', '🎉', '💯', '✅', '❌', '⚠️', '❓', '💡', '📌', '🎯', '🚀', '☀️', '🍊'];
  const EMOJI_COLUMNS = 8;

  // tool(): the tool in use. look(): what the options show, a mark or what the next one will be, or null for none. drawing(): whether that is
  // the next one. pick(tool, again): a tool was chosen, `again` when by a key press on the one in use. pickShape(kind). set(patch): a part of
  // the look was changed. emoji(text): put one on the picture; null to type it. size: the Size slider.
  function create({ tool, look, drawing, pick, pickShape, set, emoji, size }) {
    const dock = document.getElementById('markupdock'), options = document.getElementById('markupopts');
    const sep = () => el('i', 'sep');
    const mini = el('div', 'mini');
    mini.append(size.el);
    let menu = null;
    let drawn = '';

    // anchor: the button it opens from. columns: how many items are beside each other.
    function openMenu(anchor, name, cls, columns, items) {
      const node = el('div', `menu ${cls}`);
      node.setAttribute('role', 'menu');
      node.setAttribute('aria-label', name);
      node.append(...items);
      for (const item of items) { item.type = 'button'; item.setAttribute('role', 'menuitem'); }
      node.addEventListener('keydown', (e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        items[Math.min(Math.max(items.indexOf(document.activeElement) + by, 0), items.length - 1)].focus();
      });
      anchor.after(node);
      anchor.setAttribute('aria-expanded', 'true');
      menu = { node, anchor };
      (items.find((item) => item.classList.contains('on')) ?? items[0]).focus({ preventScroll: true });
    }
    // Closes whatever is open over the bars, and says whether anything was.
    function close() {
      const { node, anchor } = menu ?? {}, open = !!menu || bar.panelUp();
      menu = null;
      if (node?.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      node?.remove();
      anchor?.setAttribute('aria-expanded', 'false');
      bar.closePanel();
      if (open) paint();
      return open;
    }

    function emojiMenu(anchor) {
      const items = EMOJI.map((text) => { const item = el('button', 'face', text); item.onclick = () => { close(); emoji(text); }; return item; });
      const more = el('button', 'more', 'More…');
      more.onclick = () => { close(); emoji(null); };
      openMenu(anchor, 'Emoji', 'emoji', EMOJI_COLUMNS, [...items, more]);
      paint();
    }
    function fontMenu(anchor, current) {
      openMenu(anchor, 'Font', 'fonts', 1, FONTS.map((font) => {
        const item = el('button', font === current ? 'mi on' : 'mi', font);
        item.style.fontFamily = `"${font}"`;
        item.onclick = () => { close(); set({ font }); };
        return item;
      }));
    }

    const tools = {};
    dock.append(...TOOLS.map(([id, glyph, name]) => {
      if (!id) return sep();
      const button = bar.radio('tool', name, false, (e) => {
        if (id !== 'emoji') { close(); pick(id, tool() === id && e.detail === 0); return; }
        if (close()) return;
        pick('select');
        emojiMenu(button);
      });
      button.innerHTML = icon(glyph);
      button.append(el('span', 'lbl', name));
      return (tools[id] = button);
    }));
    tools.emoji.setAttribute('aria-haspopup', 'menu');
    tools.emoji.setAttribute('aria-expanded', 'false');

    const radios = (name, choices, current, choose) => {
      const group = bar.group(name, 'dgroup');
      group.append(...choices.map(([value, glyph, text]) => { const b = bar.radio('ib', text, value === current, () => choose(value)); b.innerHTML = icon(glyph); return b; }));
      return group;
    };
    function parts(now) {
      const marker = now.kind === 'marker', list = [];
      if (drawing() && tool() === 'shapes') list.push(radios('Shape', SHAPES.map(([kind, name]) => [kind, kind, name]), now.kind, pickShape), sep());
      list.push(bar.colours({ set: marker ? bar.HIGHLIGHT : bar.INK, name: marker ? 'marker' : 'ink', label: 'Colour', current: now.colour, pick: (colour) => { bar.closePanel(); set({ colour }); }, redraw: () => paint() }), sep());
      if (now.kind === 'rect' || now.kind === 'ellipse') list.push(radios('Fill', [[false, 'hollow', 'Outline'], [true, 'filled', 'Filled']], now.filled, (filled) => set({ filled })), sep());
      if (now.kind === 'text') {
        const font = bar.option('down', now.font, false, () => { if (!close()) fontMenu(font, now.font); }), holder = el('span', 'holder');
        font.removeAttribute('aria-pressed');
        font.title = 'Font';
        font.setAttribute('aria-label', `Font: ${now.font}`);
        font.setAttribute('aria-haspopup', 'menu');
        font.setAttribute('aria-expanded', 'false');
        holder.append(font);
        const bold = el('button', 'ib');
        bold.type = 'button';
        bold.innerHTML = icon('bold');
        bold.title = 'Bold';
        bold.setAttribute('aria-label', 'Bold');
        bold.setAttribute('aria-pressed', String(now.bold));
        bold.onclick = () => set({ bold: !now.bold });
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
      const { kind, colour, filled, font, bold, align, style } = now;
      const next = JSON.stringify([kind, colour, filled, font, bold, align, style, drawing(), bar.panelUp()]);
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
    document.addEventListener('pointerdown', (e) => { if ((menu || bar.panelUp()) && !e.target.closest('.menu, .sw.more, [aria-expanded="true"]')) close(); }, true);

    return { paint, close };
  }

  window.editorMarkupBars = { create };
})();
