// SPDX-License-Identifier: AGPL-3.0-or-later
// The two keys of a drag, in the title row of Files: which one converts and which one opens the tools. A click swaps them.
(() => {
  const { el, icon, reducedMotion } = window.pomeloUi;

  window.pomeloCustomise.dragKeys = ({ get, save }) => {
    const button = el('button', 'btn dragkeys');
    const caps = [['convert', 'Convert'], ['tools', 'Tools']].map(([opens, words]) => {
      const cap = el('kbd');
      cap.dataset.opens = opens;
      button.append(cap, el('span', '', words));
      return cap;
    });
    caps[1].insertAdjacentHTML('beforebegin', icon('swap'));
    button.type = 'button';
    button.title = 'Swap the keys';

    button.onclick = async () => {
      await save({ toolsKey: get().settings.toolsKey === 'ctrl' ? 'shift' : 'ctrl' });
      if (reducedMotion()) return;
      const way = caps[1].offsetLeft - caps[0].offsetLeft;
      caps.forEach((cap, i) => {
        const from = i ? -way : way, lift = i ? 7 : -7;
        cap.animate([{ translate: `${from}px 0` }, { translate: `${from / 2}px ${lift}px` }, { translate: '0 0' }], { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      });
    };

    return {
      el: button,
      paint() {
        window.pomeloHelp.nameKeys(get().settings.toolsKey);
        const [convert, tools] = caps.map((cap) => cap.textContent);
        button.setAttribute('aria-label', `${convert} converts, ${tools} opens the tools. Swap the keys`);
      },
    };
  };
})();
