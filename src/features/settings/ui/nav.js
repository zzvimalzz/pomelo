// SPDX-License-Identifier: AGPL-3.0-or-later
// The side panel: an entry for each section, the drawer with the pages of the one that has them, and the mark that glides to the chosen entry.
(() => {
  const { el, icon } = window.pomeloUi;

  function create(nav, sections) {
    const entries = new Map(), marker = el('i', 'marker');
    const drawer = el('div', 'drawer'), pages = el('div');
    const owner = sections.find((section) => section.pages);
    const chosen = () => entries.get(nav.dataset.at);

    function entry(item, action) {
      const button = el('button', 'nav');
      Object.assign(button.dataset, { action, v: item.id });
      button.title = item.label;
      if (item.icon) button.innerHTML = icon(item.icon);
      button.append(el('span', '', item.label));
      entries.set(item.id, button);
      return button;
    }

    drawer.id = 'drawer';
    drawer.append(pages);
    pages.append(...owner.pages.map((page) => entry(page, 'nav')));
    sections.forEach((section, i) => {
      if (section.group !== sections[i - 1]?.group) nav.append(el('div', 'navgroup', section.group));
      nav.append(entry(section, section === owner ? 'drawer' : 'nav'));
      if (section !== owner) return;
      entries.get(section.id).append(el('i', 'chev'));
      entries.get(section.id).setAttribute('aria-controls', drawer.id);
      nav.append(drawer);
    });

    function show(current, open) {
      nav.dataset.at = !open && owner.pages.some((page) => page.id === current) ? owner.id : current;
      for (const button of entries.values()) { if (button === chosen()) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); }
      entries.get(owner.id).setAttribute('aria-expanded', String(open));
      drawer.classList.toggle('open', open);
      drawer.inert = !open;

      // offsetTop follows the drawer while it moves, so the mark adds what the drawer has still to grow.
      const below = chosen().offsetTop > drawer.offsetTop && !drawer.contains(chosen());
      const growth = below ? (open ? pages.scrollHeight : 0) - drawer.offsetHeight : 0;
      marker.style.translate = `0 ${chosen().offsetTop + growth + chosen().offsetHeight / 2}px`;
      if (!marker.isConnected) nav.append(marker);
    }

    return { show };
  }

  window.pomeloNav = { create };
})();
