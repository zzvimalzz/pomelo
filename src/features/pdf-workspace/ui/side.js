// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel on the right, with its Search and Links tabs: it slides open and shut, switches between the two views and tells whoever
// asked what changed. Choosing the Search tab opens the find bar, which is search.js's; a search shows its hits here. A classic script
// that adds window.workspaceSide.
(() => {
  const panel = document.getElementById('hitpanel');
  const tabs = { search: document.getElementById('tabsearch'), links: document.getElementById('tablinks') };
  const views = { search: document.getElementById('searchview'), links: document.getElementById('linksview') };
  const listeners = [];
  let tab = 'search';

  // modules: { search, links }, the scripts that fill the two views, each with show(on) for when its view is on show or not.
  function watch(container, modules) {
    const slide = window.pomeloSidePanel.create(panel, { closer: document.getElementById('hitclose'), group: 'right', shut });

    function render() {
      const open = slide.isOpen();
      for (const name of Object.keys(tabs)) {
        tabs[name].setAttribute('aria-checked', String(name === tab));
        views[name].hidden = name !== tab;
        modules[name].show(open && name === tab);
      }
      for (const fn of listeners) fn(open, tab);
    }

    // The Search tab belongs with the find bar: asking for it, by the tab or by a search, opens the bar as well, and the Links tab closes
    // it. The field keeps what was typed, so the Search tab brings the last search back.
    function openTab(name) {
      const order = Object.keys(tabs);
      if (slide.isOpen() && name !== tab) panel.dataset.turn = order.indexOf(name) > order.indexOf(tab) ? 'next' : 'prev';
      else delete panel.dataset.turn;
      tab = name;
      slide.set(true);
      render();
      if (name === 'search') window.workspaceSearch.reveal(); else window.workspaceSearch.conceal();
    }

    function shut() {
      if (!slide.isOpen()) return;
      slide.set(false);
      render();
    }

    for (const name of Object.keys(tabs)) tabs[name].onclick = () => openTab(name);
    for (const b of Object.values(tabs)) b.addEventListener('mousedown', (e) => e.preventDefault());
    window.workspaceKeys.bind('escape', () => slide.escape(container));
    api.state = () => (slide.isOpen() ? tab : null);
    api.open = (name) => { if (api.state() !== name) openTab(name); };
    api.toggle = (name) => (api.state() === name ? shut() : openTab(name));
    api.shutTab = (name) => { if (api.state() === name) shut(); };
    api.pairSearch = () => {
      if (api.state() !== 'links') return false;
      openTab('search');
      return true;
    };
  }

  const api = { watch, state: () => null, open: () => {}, toggle: () => {}, shutTab: () => {}, pairSearch: () => false, onchange: (fn) => listeners.push(fn) };
  window.workspaceSide = api;
})();
