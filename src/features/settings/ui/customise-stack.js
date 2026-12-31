// SPDX-License-Identifier: AGPL-3.0-or-later
// A part of Customise: how the stack looks.
(() => {
  const { el } = window.pomeloUi;
  const { PARTS, group, choice, preview } = window.pomeloCustomise;
  const LOOKS = [['caption', 'Caption'], ['photo', 'Instant photo']];
  const TURNED = [-9, 8, 0];
  const SCENES = [
    '<rect width="96" height="96" fill="#5a3f8c"/><circle cx="30" cy="34" r="16" fill="#e0608a"/><path d="M0 70 40 44l56 30v22H0z" fill="#3a2763"/>',
    '<rect width="96" height="96" fill="#9fd0b4"/><path d="M0 60 28 30l22 26 16-14 30 30v24H0z" fill="#3f7d58"/><path d="M0 78h96v18H0z" fill="#2c5c40"/>',
    '<rect width="96" height="96" fill="#62b6ec"/><circle cx="68" cy="24" r="10" fill="#ffefb8"/><rect y="48" width="96" height="18" fill="#1f9fb4"/><rect y="64" width="96" height="32" fill="#f3d9a4"/><path d="M12 66 30 50l18 16z" fill="#b8733a"/><path d="M29 64h3v20h-3z" fill="#7a4a24"/>',
  ];

  function pile({ settings }) {
    const box = el('span', `pile ${settings.stackLook}`), sheets = el('span', 'sheets');
    sheets.append(...SCENES.map((scene, i) => {
      const sheet = el('span', 'sheet');
      sheet.style.setProperty('--turn', `${TURNED[i]}deg`);
      sheet.innerHTML = `<svg viewBox="0 0 96 96" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">${scene}</svg>`;
      return sheet;
    }));
    box.append(sheets, el('span', 'grip', '3 files'));
    return box;
  }

  PARTS.stack = {
    small: pile,
    fill(pane, ctx) {
      const box = preview(), look = choice('Stack', 'stackLook', LOOKS, ctx);
      pane.append(box, group(look.el));
      return { hero: () => box.firstElementChild, paint() { box.replaceChildren(pile(ctx.get())); look.paint(); } };
    },
  };
})();
