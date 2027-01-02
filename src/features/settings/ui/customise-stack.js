// SPDX-License-Identifier: AGPL-3.0-or-later
// A part of Customise: how the stack looks and how large it is.
(() => {
  const { el } = window.pomeloUi;
  const { PARTS, group, row, radios, mark } = window.pomeloCustomise;
  const LOOKS = [['caption', 'Caption'], ['photo', 'Instant photo'], ['badge', 'Badge'], ['tray', 'Tray']];
  const SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];
  const TURNED = [-9, 8, 0];
  const SCENES = [
    '<rect width="96" height="96" fill="#5a3f8c"/><circle cx="30" cy="34" r="16" fill="#e0608a"/><path d="M0 70 40 44l56 30v22H0z" fill="#3a2763"/>',
    '<rect width="96" height="96" fill="#9fd0b4"/><path d="M0 60 28 30l22 26 16-14 30 30v24H0z" fill="#3f7d58"/><path d="M0 78h96v18H0z" fill="#2c5c40"/>',
    '<rect width="96" height="96" fill="#62b6ec"/><circle cx="68" cy="24" r="10" fill="#ffefb8"/><rect y="48" width="96" height="18" fill="#1f9fb4"/><rect y="64" width="96" height="32" fill="#f3d9a4"/><path d="M12 66 30 50l18 16z" fill="#b8733a"/><path d="M29 64h3v20h-3z" fill="#7a4a24"/>',
  ];

  const wear = (box, look, size) => { box.className = `pile look-${look} ${size}`; };

  function pile() {
    const box = el('span'), sheets = el('span', 'sheets');
    sheets.append(...SCENES.map((scene, i) => {
      const sheet = el('span', 'sheet');
      sheet.style.setProperty('--turn', `${TURNED[i]}deg`);
      sheet.innerHTML = `<svg viewBox="0 0 96 96" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">${scene}</svg>`;
      return sheet;
    }));
    box.append(sheets, el('span', 'number', '3'), el('span', 'grip', '3 files'));
    return box;
  }

  function spot() {
    const box = el('span', 'spot');
    box.setAttribute('aria-hidden', 'true');
    box.append(pile());
    return box;
  }

  PARTS.stack = {
    small({ settings }) {
      const box = pile();
      wear(box, settings.stackLook, settings.stackSize);
      return box;
    },
    fill(pane, { get, save }) {
      const looks = radios('looks', 'Look', LOOKS.map(([id, words]) => [id, words, spot()]), (stackLook) => save({ stackLook }));
      const sizes = radios('seg3', 'Size', SIZES, (stackSize) => save({ stackSize }));
      const piles = [...looks.querySelectorAll('.spot > span')];
      for (const look of looks.children) look.classList.add('tc');
      pane.append(looks, group(row('Size', sizes)));
      pane.dataset.words += ` ${LOOKS.map(([, words]) => words).join(' ')}`;
      return {
        hero: () => looks.querySelector('[aria-checked="true"] .pile'),
        paint() {
          const { stackLook, stackSize } = get().settings;
          piles.forEach((one, i) => wear(one, LOOKS[i][0], stackSize));
          mark(looks, stackLook);
          mark(sizes, stackSize);
        },
      };
    },
  };
})();
